'use strict';
// Alert emails sent through the Gmail API with OAuth (scope: gmail.send).
// The refresh token lives only in the server's .env file.

const KIND_LABEL = {
  '1h': '⏳ 1 hour left',
  '15m': '⏰ 15 min left',
  '5m': '⏰ 5 min left',
  extended: '🔁 Extended',
  jump: '📈 Price jump',
  move: '🔨 New bid',
};

function fmtTime(iso, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

function yen(n) {
  return '¥' + Math.round(n).toLocaleString('en-US');
}

// One line under every email with baht in it, so nobody wonders which rate it is.
function rateLine(rate) {
  return rate ? 'Baht at Buyee’s rate, ¥1 = ฿' + rate.toFixed(5) + '.' : '';
}

function baht(n, rate) {
  return rate ? ' (฿' + Math.round(n * rate).toLocaleString('en-US') + ')' : '';
}

function esc(s) {
  return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

const { computeMetrics, duration } = require('./metrics');
const look = require('./look');

// "Line 1: ..." labels from the AI are not for people (v0.7.12).
const cleanLines = (s) => String(s || '').split('\n').map((l) => l.replace(/^\s*line\s*\d+\s*[:：.\-–]\s*/i, '').trim()).filter(Boolean);

// ---- Alert email layout (v0.7.13, from the CEO's "mobile email redesign" artifact) ----
// Mobile first. Email clients ignore <style> and SVG, so: inline styles, tables, and the
// price chart as a row of bars.
const ORANGE = '#f39200';
const INK = '#1c1c1c';
const MUTE = '#6b6b6b';
const LINE = '#ececE8';
const SOFT = '#f6f6f3';
const PEACH = '#fdebd0';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const bidsText = (n) => (n === 1 ? '1 bid' : (n || 0) + ' bids');
const HEAD = { '1h': '1 hour left', '15m': '15 minutes left', '5m': '5 minutes left', extended: 'Extended', jump: 'Price jump', move: 'New bid', ended: 'Ended' };
// Subjects start with the emoji and the time left, like "⏰ 5 min left — …" (CEO, 2 Dec, v0.7.21).
const SHORT = { '1h': '⏰ 1 hour left', '15m': '⏰ 15 min left', '5m': '⏰ 5 min left', extended: '⏳ Extended', jump: '📈 Price jump', move: '🔨 New bid', ended: '🏁 Ended', snipe: '⚠️ Snipe at risk' };
const LEVEL_SAYS = {
  low: 'Low: only the 4 daily digests',
  normal: 'Normal: digests, 1 hour and 5 minutes before the end, big price jumps',
  high: 'High: every movement, from each new bid to the final price',
};

function hm(t) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(t));
}
function dayHm(t) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(t));
}
// Sellers decorate titles with stars and boxes (★☆Tested…☆★). They take up the subject on a phone, so they go.
const DECOR = /[★☆◆◇■□●○◎◉※♪♫♡♥❤✨✿❀◢◣◤◥▲△▼▽►◄☞☆]+/g;
function cleanTitle(t) {
  return String(t || '').replace(DECOR, ' ').replace(/\*{2,}/g, ' ').replace(/\s+/g, ' ').replace(/^[\s:：\-–—|]+|[\s:：\-–—|]+$/g, '').trim();
}
// The product's name, so every subject starts with what the item is (CEO, 2 Dec, v0.7.23):
// "Starting at 1 yen [New Batteries] SEIKO 8F56-0040 Perpetual Calendar…" → "SEIKO 8F56-0040 Perpetual Calendar…".
// Seller codes, [tags] and sales words go; brand + model come first. No AI: the same item always gets the same name.
const BRANDS = ['grand seiko', 'seiko', 'credor', 'citizen', 'casio', 'g-shock', 'orient', 'hamilton', 'canon', 'nikon', 'sony', 'panasonic', 'olympus', 'pentax', 'fujifilm', 'fuji', 'ricoh', 'minolta', 'konica', 'leica', 'mamiya', 'nintendo', 'sega', 'lego', 'bandai', 'sanrio', 'daiwa', 'shimano', 'roland', 'yamaha', 'korg', 'technics', 'pioneer', 'kenwood', 'aiwa', 'sharp', 'tascam', 'teac', 'coach', 'prada', 'porter', 'louis vuitton', 'gucci', 'hermes', 'chanel', 'zippo'];
const SALES = [
  /starting at (?:just )?(?:1|one) yen[!.,:;\-–—\s]*/gi, /\b1[ -]?yen\b(?: start)?[!.,:;\-–—\s]*/gi, /1円(?:スタート|～|〜)?/g,
  /\b(?:extremely |very )?rare\b[!♪:,\s]*/gi, /\blike[- ]new(?: condition)?\b[:,\s]*/gi, /\bnew arrival\b[:,\s]*/gi,
  /\bworks fine, guaranteed to work\b[:,\s]*/gi, /\bplease read the description[^,.\]]*[.,]?/gi, /\bno in-person pickup\.?/gi,
];
function productName(t) {
  let s = cleanTitle(t);
  for (const re of SALES) s = s.replace(re, ' ');
  s = s.replace(/[\[(【][^\])】]*[\])】]/g, ' ').replace(/\s+/g, ' ').trim(); // [tags] and (notes) anywhere
  // Seller codes at the start: HH11, K-11292SS, W261201-47, SN1107:, 407 (letters + digits, or 3+ digits).
  // A small number like "60 Game Boy Games" is a quantity and stays.
  s = s.replace(/^\s*(?=[\w./-]*\d)(?=[\w./-]*[A-Za-z]|\d{3,})[A-Za-z0-9][\w./-]{1,11}(?::\s+|\s+(?=[A-Z\d]))/, '');
  s = s.replace(/^[\s:;,.\-–—·|×]+/, '').replace(/[\s:;,.\-–—·|]+$/, '').replace(/\s+/g, ' ').trim();
  // Brand + model to the front: a known brand, then within 3 words a word with a digit (the model).
  const words = s.split(' ');
  for (let i = 0; i < words.length; i++) {
    const two = (words[i] + ' ' + (words[i + 1] || '')).toLowerCase();
    const isBrand = BRANDS.includes(words[i].toLowerCase().replace(/[^a-z-]/g, '')) || BRANDS.includes(two.replace(/[^a-z -]/g, ''));
    if (!isBrand) continue;
    for (let j = i + 1; j <= i + 4 && j < words.length; j++) {
      if (/[,;:]$/.test(words[j - 1])) break;
      if (/\d/.test(words[j]) && /[A-Za-z0-9]/.test(words[j])) {
        let head = words.slice(i, j + 1);
        head = head.filter((w, k) => k === 0 || w.toLowerCase() !== head[0].toLowerCase()); // "Pentax PENTAX Q10" → "PENTAX Q10"
        if (head.length > 1 && head[1].toLowerCase() === head[0].toLowerCase()) head.shift();
        const before = words.slice(0, i).join(' ');
        // A label before the brand ("Tested and Working: Canon …") is dropped; other words go after the model.
        const rest = (/[:：]\s*$/.test(before) ? [] : words.slice(0, i)).concat(words.slice(j + 1)).join(' ').replace(/^[\s,;:—–-]+/, '');
        return (head.join(' ').replace(/[,;:]+$/, '') + (rest ? ' ' + rest : '')).trim();
      }
    }
    break;
  }
  // Too little left (e.g. a title that is one big [tag]): keep the cleaned title (v0.7.36).
  return (s.replace(/[^\p{L}\p{N}]/gu, '').length >= 3 ? s : '') || cleanTitle(t).replace(/^[\s\[\]【】()]+/, '');
}

// Search words to find the same product again: brand + model ("YAMAHA GB-100"), else the first
// 3 words of the product name (v0.7.36, CEO: a library of unsold items to search again).
function searchKeyword(t) {
  const NOISE = /^(used|new|junk|shipping|information|immediate|sale|starting|tested|working|rare|vintage|retro|showa|set|bulk|lot|this|these|is|are|a|an|the|of|item|items|bundle)$/i;
  // A title written as a sentence ("This is a bundle of four Dragon Ball figures"): start at the thing.
  const plain = productName(t).replace(/^(this|these|it)\s+(is|are)\s+(an?\s+|the\s+)?((bundle|set|lot|collection|pair)\s+of\s+)?((\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+)?/i, '');
  const tok = plain.split(/[\s/|]+/).map((w) => w.replace(/^[\[\]【】()"'!*#:;,.]+|[\[\]【】()"'!*#:;,.]+$/g, '')).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const isBrand = (w, nx) => BRANDS.includes(w.toLowerCase()) || BRANDS.includes((w + ' ' + (nx || '')).toLowerCase()) || /^[A-Z][A-Z&-]{2,}$/.test(w);
  const isModel = (w, k) => /\d/.test(w) && !/^\d+-?[a-z]+$/i.test(w) && (/[A-Za-z]/.test(w) || k > 1); // "GB-100", "Q10"; not "61-Key"
  for (let i = 0; i < Math.min(tok.length, 8); i++) {
    if (NOISE.test(tok[i]) || !isBrand(tok[i], tok[i + 1])) continue;
    for (let j = i + 1; j <= i + 3 && j < tok.length; j++) {
      if (/^(with|and|for|of|the|in|from)$/i.test(tok[j])) break; // "CMX II with YMC2": stop at "with"
      if (isModel(tok[j], j - i)) return tok.slice(i, j + 1).filter((w, k, all) => k === 0 || w.toLowerCase() !== all[0].toLowerCase()).join(' ');
    }
  }
  // No model number: the first brand and the 2 words after it, else the first 3 real words.
  const i = tok.findIndex((w, k) => !NOISE.test(w) && BRANDS.includes(w.toLowerCase()));
  const from = i >= 0 ? i : Math.max(0, tok.findIndex((w) => !NOISE.test(w)));
  return tok.slice(from, from + 3).join(' ');
}
function shortTitle(t, max = 48) {
  const s = productName(t);
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 12)).replace(/[\s,·/–-]+$/, '') + '…';
}
// Money in baht when we have a rate (the metrics), with a sign for changes.
function thb(n, rate) {
  return rate ? '฿' + Math.round(n * rate).toLocaleString('en-US') : yen(n);
}
function signed(n, rate) {
  const v = rate ? Math.round(n * rate) : Math.round(n);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + (rate ? '฿' : '¥') + Math.abs(v).toLocaleString('en-US');
}
function changeText(c, rate) {
  if (!c || c.diff === 0) return 'No change';
  return signed(c.diff, rate) + (c.pct != null ? ' · ' + (c.pct > 0 ? '+' : '') + c.pct + '%' : '');
}
const pctOnly = (c) => (!c || c.diff === 0 || c.pct == null ? 'no change' : (c.pct > 0 ? '+' : '') + c.pct + '%');

function photos(item) {
  let urls = Array.isArray(item.image_urls) ? item.image_urls : [];
  if (!urls.length && item.image_url) urls = [item.image_url];
  return urls;
}

function chart(m) {
  if (!m || m.bars.length < 2) return '';
  const vals = m.bars.map((b) => b.price);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const H = 84;
  const cells = m.bars
    .map((b, k) => {
      const h = hi > lo ? Math.round(8 + ((b.price - lo) / (hi - lo)) * (H - 8)) : Math.round(H / 2);
      const last = k === m.bars.length - 1;
      const color = last ? ORANGE : INK;
      const bg = b.extended ? PEACH : 'transparent';
      return '<td style="vertical-align:bottom;padding:0 1px;background:' + bg + '"><div style="height:' + h + 'px;background:' + color + ';border-radius:2px 2px 0 0;font-size:0;line-height:0">&nbsp;</div></td>';
    })
    .join('');
  const mid = m.addedAt + (m.endAt - m.addedAt) / 2;
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;table-layout:fixed;border-bottom:1px solid ' + LINE + ';margin-top:12px"><tr style="height:' + H + 'px">' + cells + '</tr></table>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:12px;color:' + MUTE + ';margin-top:4px"><tr>' +
    '<td align="left">' + hm(m.addedAt) + '</td><td align="center">' + hm(mid) + '</td><td align="right">' + hm(m.endAt) + '</td></tr></table>' +
    (m.extensions.count ? '<div style="font-size:12px;color:' + MUTE + ';margin-top:4px"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + PEACH + ';vertical-align:-1px"></span>&nbsp; Extensions (' + hm(m.extensions.planned) + '–' + hm(m.endAt) + ')</div>' : '')
  );
}

function tiles(list) {
  const rows = [];
  for (let k = 0; k < list.length; k += 2) rows.push(list.slice(k, k + 2));
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0 10px;margin-top:4px">' +
    rows
      .map(
        (r) =>
          '<tr>' +
          r.map((x, k) => '<td width="50%" style="padding:' + (k === 0 ? '0 5px 0 0' : '0 0 0 5px') + '"><div style="padding:12px 14px;border-radius:' + look.R.box + ';background:' + SOFT + '"><div style="font-size:12px;color:' + MUTE + '">' + esc(x[0]) + '</div><div style="font-size:17px;font-weight:700;color:' + INK + '">' + esc(x[1]) + '</div></div></td>').join('') +
          (r.length === 1 ? '<td width="50%"></td>' : '') +
          '</tr>'
      )
      .join('') +
    '</table>'
  );
}

function metricsBlock(kind, m, rate) {
  if (!m) return '';
  const ended = kind === 'ended';
  const list = ended
    ? [['Last 20 minutes', changeText(m.last20, rate)], ['Extra time', m.extensions.count ? m.extensions.count + '× · +' + m.extensions.extraMin + ' min' : 'None'], ['Bids', String(m.bids)], ['Watched for', duration(m.watchingMs)]]
    : [['Last hour', changeText(m.lastHour, rate)], ['Watching for', duration(m.watchingMs)]].concat(m.extensions.count ? [['Extended', m.extensions.count + '× · +' + m.extensions.extraMin + ' min']] : []);
  const insight =
    ended && m.lateShare != null && m.lateShare >= 30
      ? '<div style="font-size:14px;line-height:20px;color:' + INK + ';margin-top:4px">' + (m.lateShare >= 45 && m.lateShare <= 55 ? 'Half' : m.lateShare + '%') + ' of the whole rise came in the last 20 minutes' + (m.extensions.count ? ', during the ' + (m.extensions.count === 1 ? 'extension' : m.extensions.count + ' extensions') : '') + '.</div>'
      : '';
  return (
    '<div style="margin-top:26px;padding-top:20px;border-top:1px solid ' + LINE + '">' +
    '<div style="font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:' + MUTE + '">Since you added it · ' + esc(dayHm(m.addedAt)) + '</div>' +
    '<div style="margin-top:10px"><span style="font-size:22px;font-weight:700;color:' + INK + '">' + thb(m.sinceAdded.from, rate) + ' → ' + thb(m.sinceAdded.to, rate) + '</span>' +
    '&nbsp;&nbsp;<span style="font-size:16px;font-weight:700;color:' + INK + ';white-space:nowrap">' + changeText(m.sinceAdded, rate) + '</span></div>' +
    chart(m) +
    tiles(list) +
    insight +
    '</div>'
  );
}

// item: stored record merged with fresh data.
// opts: rate (yen→baht), prevPrice (jumps), stopUrl (pause link), history (price rows), now, level.
function buildEmail(kind, item, { rate = null, prevPrice = null, stopUrl = '', priorityUrl = null, history = null, now = Date.now(), level = '', similar = null } = {}) {
  const title = cleanTitle(item.title_en || item.title_ja) || item.auction_id;
  const ended = kind === 'ended';
  const price = ended ? Number(item.final_price || item.price) || 0 : Number(item.price) || 0;
  const noBids = !ended && !item.bids && kind !== 'jump' && kind !== 'move';
  const unsold = ended && !item.bids; // ended with 0 bids: nobody bought it (v0.7.19)
  const endMs = new Date(item.end_time).getTime();
  const t = typeof now === 'number' ? now : new Date(now).getTime();
  const m = computeMetrics({ item: { ...item, status: ended ? 'ended' : item.status }, history: history || [], t });
  const subject = SHORT[kind] + ' — ' + (noBids ? 'No bids · ' : '') + (unsold ? 'Not sold · ' : '') + yen(price) + ' · ' + shortTitle(title);
  const since = m && m.points > 1 ? pctOnly(m.sinceAdded) + ' since you added it' : '';
  const preheader = unsold
    ? 'Not sold: nobody bid · it may be listed again'
    : ended
    ? [thb(price, rate) + ' final', since, m && m.extensions.count ? 'extended ' + m.extensions.count + '×' : bidsText(item.bids)].filter(Boolean).join(' · ')
    : [thb(price, rate) + ' now', 'ends ' + hm(endMs), noBids ? 'no bids yet' : since].filter(Boolean).join(' · ');
  const buyee = 'https://buyee.jp/item/jdirectitems/auction/' + item.auction_id;
  const pics = photos(item);
  const lines = cleanLines(item.summary_en);
  const minsLeft = Math.max(0, Math.round((endMs - t) / 60000));

  const html = [
    // Hidden preview line: what the inbox shows under the subject.
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">' + esc(preheader) + '&#847;&zwnj;&nbsp;'.repeat(90) + '</div>', // padding: the preview stops here (v0.7.22)
    '<div style="font-family:' + FONT + ';max-width:600px;margin:0 auto;color:' + INK + '">',
    look.header(t), // same header as the summaries (v0.7.21)
    pics[0]
      ? '<a href="' + buyee + '" style="display:block;margin-top:14px"><img src="' + esc(pics[0]) + '" width="600" alt="" style="width:100%;max-width:600px;height:auto;box-sizing:border-box;border:' + look.R.edge + ';border-radius:' + look.R.card + ';display:block;background:' + SOFT + '"></a>'
      : '',
    // Orange text only, centred, italic (CEO, 2 Dec, v0.7.21).
    noBids ? '<div style="margin-top:16px;text-align:center;color:' + ORANGE + ';font-style:italic;font-size:15px;line-height:21px;font-weight:600">No bids yet · you could win it at ' + esc(yen(price) + baht(price, rate)) + '</div>' : '',
    kind === 'snipe'
      ? '<div style="margin-top:16px;padding:14px 18px;border-radius:' + look.R.card + ';background:#fdecea;color:#7a1a12;font-size:15px;line-height:22px"><b>The price is ' + esc(yen(price)) + ', at or over your sniper max ' + esc(yen(item.bid_max)) + '.</b><br>Buyee cancels a sniper bid when someone bids higher before it fires. Raise your max on Buyee (then on your Home page), or let it go.</div>'
      : '',
    '<div style="font-size:21px;line-height:26px;font-weight:700;letter-spacing:-0.2px;margin-top:16px">' + esc(title) + '</div>',
    lines[0] && !ended ? '<div style="font-size:15px;line-height:21px;color:' + MUTE + ';margin-top:4px">' + esc(lines[0]) + '</div>' : '',
    ended ? '<div style="font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:' + MUTE + ';margin-top:16px">' + (unsold ? 'Not sold · no bids' : 'Final price') + '</div>' : '',
    '<div style="margin-top:' + (ended ? '2' : '14') + 'px"><span style="font-size:36px;line-height:40px;font-weight:800;letter-spacing:-0.5px">' + yen(price) + '</span>' +
      (rate ? '&nbsp;&nbsp;<span style="font-size:20px;font-weight:600;color:' + MUTE + '">฿' + Math.round(price * rate).toLocaleString('en-US') + '</span>' : '') + '</div>',
    '<div style="font-size:15px;line-height:22px;color:' + MUTE + ';margin-top:4px">' +
      (ended
        ? bidsText(item.bids) + (m && m.extensions.count ? ' · extended ' + m.extensions.count + '×' : '') + ' · ended ' + look.timePair(endMs) + (m && m.extensions.count ? ' <span style="color:' + MUTE + '">(planned ' + hm(m.extensions.planned) + ')</span>' : '')
        : bidsText(item.bids) + (prevPrice != null ? ' · was ' + yen(prevPrice) + (kind === 'move' ? ' before this bid' : ' an hour ago') : '')) +
      '</div>',
    ended ? '' : worthBlock(similar, price, rate),
    ended
      ? ''
      : '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;background:' + SOFT + ';border-radius:' + look.R.card + '"><tr><td style="padding:14px 18px">' +
        '<div style="font-size:16px;font-weight:700">Ends in ' + duration(minsLeft * 60000) + ' · ' + look.timePair(endMs) + '</div>' +
        '<div style="font-size:13px;color:' + MUTE + ';margin-top:2px">' + look.dayIn(endMs, 'Asia/Bangkok') + (item.auto_extend ? ' · late bids add 5 minutes' : '') +
        (kind === 'extended' ? '<br>The auction was extended (自動延長).' : '') + '</div></td></tr></table>',
    '<a href="' + buyee + '" style="display:block;margin-top:20px;text-align:center;background:' + ORANGE + ';color:#141414;text-decoration:none;font-weight:700;font-size:17px;line-height:52px;border-radius:999px">' + (ended ? 'See the result on Buyee ↗' : 'Open on Buyee ↗') + '</a>',
    !ended && stopUrl
      ? '<a href="' + esc(stopUrl) + '" style="display:block;margin-top:10px;text-align:center;border:1px solid ' + LINE + ';color:' + INK + ';text-decoration:none;font-weight:600;font-size:15px;line-height:46px;border-radius:999px">Pause alerts until it ends</a>'
      : '',
    !ended && priorityUrl
      ? '<div style="margin-top:12px;text-align:center;font-size:13px;line-height:20px;color:' + MUTE + '">Priority for this item&nbsp; ' + look.prioButtons(level, priorityUrl) + '</div>'
      : '',
    !ended && pics.length > 1
      ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;table-layout:fixed"><tr>' +
        pics.slice(1, 4).map((u) => '<td style="padding:0 3px 0 0"><a href="' + esc(u) + '"><img src="' + esc(u) + '" width="100%" alt="" style="width:100%;height:78px;object-fit:cover;box-sizing:border-box;border:' + look.R.edge + ';border-radius:' + look.R.box + ';display:block"></a></td>').join('') +
        (pics.length > 4 ? '<td style="padding:0"><a href="' + buyee + '" style="display:block;height:78px;line-height:78px;text-align:center;border-radius:' + look.R.box + ';background:#e4e4de;color:' + INK + ';font-weight:700;text-decoration:none">+' + (pics.length - 4) + '</a></td>' : '') +
        '</tr></table>'
      : '',
    metricsBlock(kind, m && m.points > 1 ? m : null, rate),
    !ended && (lines.length || item.condition)
      ? '<div style="margin-top:26px;padding-top:20px;border-top:1px solid ' + LINE + '">' +
        '<div style="font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:' + MUTE + '">About this item</div>' +
        lines.map((l) => '<div style="font-size:15px;line-height:22px;margin-top:8px">' + esc(l) + '</div>').join('') +
        '<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px;font-size:14px;line-height:22px">' +
        (item.condition ? '<tr><td style="color:' + MUTE + ';padding-right:16px">Condition</td><td>' + esc(item.condition) + '</td></tr>' : '') +
        (item.start_price ? '<tr><td style="color:' + MUTE + ';padding-right:16px">Start price</td><td>' + yen(item.start_price) + '</td></tr>' : '') +
        '<tr><td style="color:' + MUTE + ';padding-right:16px">Auto-extend</td><td>' + (item.auto_extend ? 'Yes, late bids add 5 minutes' : 'No') + '</td></tr>' +
        '</table></div>'
      : '',
    '<div style="margin-top:28px;padding:16px 0 8px;border-top:1px solid ' + LINE + ';font-size:13px;line-height:20px;color:' + MUTE + '">' +
      (ended ? 'This is the last email for this auction.' : (level && LEVEL_SAYS[level] ? 'Priority ' + LEVEL_SAYS[level] + '. Change it with the blue buttons, here or in your summary email.' : '')) +
      (rate ? '<br>' + rateLine(rate) : '') +
      '<br>You get this because you watch this item on Buyee. Auction ' + esc(item.auction_id) + '.</div>',
    '</div>',
  ];
  return { subject, html: html.filter(Boolean).join('\n'), preheader };
}

// "What it's worth" (v0.7.49): what the same brand + model sold for before, from the price archive.
// Shown only with 2+ sold auctions that share the model number, so it is a real price, not a guess.
function worthBlock(sim, price, rate) {
  if (!sim || !sim.n || !sim.yen) return '';
  const money = (v) => (rate ? '฿' + Math.round(v * rate).toLocaleString('en-US') : yen(v));
  const now = Number(price) || 0;
  const where = now < sim.yen.low ? 'Now below the usual range' : now > sim.yen.high ? 'Now above the usual range' : 'Now inside the usual range';
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;border:1px solid ' + LINE + ';border-radius:' + look.R.card + '"><tr><td style="padding:14px 18px">' +
    '<div style="font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:' + MUTE + '">What it\'s worth</div>' +
    '<div style="font-size:17px;line-height:24px;font-weight:700;margin-top:4px">Similar sold for ' + money(sim.yen.median) + '</div>' +
    '<div style="font-size:14px;line-height:21px;color:' + MUTE + ';margin-top:2px">Usual range ' + money(sim.yen.low) + '–' + money(sim.yen.high) +
    ' · ' + sim.n + ' sold · ' + esc(sim.q) + '<br>' + where + (sim.n < 5 ? ' (few sales so far)' : '') + '</div>' +
    '</td></tr></table>'
  );
}

function encodeHeader(s) {
  return '=?UTF-8?B?' + Buffer.from(s, 'utf8').toString('base64') + '?=';
}

// Sender name shown in every inbox, so customers (and mail filters) see "Buyee Watch".
const FROM_NAME = 'Buyee Watch';

function buildRaw({ from, to, subject, html }) {
  const mime = [
    'From: ' + FROM_NAME + ' <' + (from || to) + '>',
    'To: ' + to,
    'Subject: ' + encodeHeader(subject),
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(html, 'utf8').toString('base64'),
  ].join('\r\n');
  return Buffer.from(mime, 'utf8').toString('base64url');
}

function createMailer({ clientId, clientSecret, refreshToken, address, fetchImpl = fetch }) {
  let access = null;
  let accessUntil = 0;

  async function token() {
    if (access && Date.now() < accessUntil) return access;
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error('Gmail token refresh failed: HTTP ' + res.status);
    const data = await res.json();
    access = data.access_token;
    accessUntil = Date.now() + (data.expires_in - 60) * 1000;
    return access;
  }

  // `to` = the item owner's email; without one, the alert goes to the server's own Gmail.
  async function send({ subject, html, to }) {
    if (!clientId || !refreshToken || !address) throw new Error('Gmail is not set up in .env');
    const res = await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: buildRaw({ from: address, to: to || address, subject, html }) }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error('Gmail send failed: HTTP ' + res.status);
    return true;
  }

  return { send };
}

module.exports = { searchKeyword, buildEmail, buildRaw, createMailer, fmtTime, cleanTitle, productName, rateLine };
