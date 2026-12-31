'use strict';
// Morning and evening summaries (v0.7.9): one email per customer, by default at 08:00 and 16:20
// Thai time. What ends next, what ended since the last summary, and the customer's alert level
// with buttons to change it. Everyone gets the summaries, whatever their alert level.

// Our orange-handle icon for browser tabs (v0.7.34), same as the extension and the app.
const FAVICON = '<link rel="icon" type="image/png" href="data:image/png;base64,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">';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { cleanTitle, productName, rateLine } = require('./mail');
const { noAnswer } = require('./net');
const { LEVELS, levelOf } = require('./alerts');
const { pastEnds, markRelisted } = require('./relist');
const look = require('./look');
const { maskEmail } = require('./log');

const TZ = 'Asia/Bangkok';
const OFFSET = '+07:00'; // Thailand has no daylight saving
const DAY = 86400000;
const GRACE_MS = 2 * 3600e3; // a summary missed by more than 2 hours (PC was off) is skipped
const MAX_ROWS = 30;
const ID_RE = /^[a-z0-9]{15}$/;
const ORANGE = '#f39200';
const ITEM_FIELDS = 'id,owner,auction_id,status,alert_1h,alert_5m,alert_jump,priority,title_en,title_ja,price,final_price,bids,end_time,image_url';

const thaiDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });
const at = (day, hm) => Date.parse(day + 'T' + hm + ':00' + OFFSET);
const addDays = (day, n) => thaiDay(at(day, '12:00') + n * DAY);
const ms = (d) => (d ? new Date(d).getTime() : NaN);
const pbDate = (t) => new Date(t).toISOString().replace('T', ' ');
const alertsOn = (i) => Boolean(i.alert_1h || i.alert_5m || i.alert_jump);
const live = (i) => i.status === 'new' || i.status === 'running';
const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const longDay = (t) => new Date(t).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const yen = (n) => '¥' + Math.round(n || 0).toLocaleString('en-US');
const baht = (n, rate) => (rate ? ' (฿' + Math.round(n * rate).toLocaleString('en-US') + ')' : '');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const buyee = (id) => 'https://buyee.jp/item/jdirectitems/auction/' + encodeURIComponent(id);

// 4 digests a day (v0.7.40, Sprint 2A): "08:00,11:45,17:30,22:30" -> morning, noon, evening, night.
// Times chosen from 1–4 Dec data: price jumps peak 19:00–20:59 and most auctions end in the evening,
// so 17:30 comes just before the rush and 22:30 brings tonight's results.
const SLOT_KEYS = ['morning', 'noon', 'evening', 'night'];
const DEFAULT_TIMES = { morning: '08:00', noon: '11:45', evening: '17:30', night: '22:30' };
function parseTimes(text) {
  const parts = String(text || '').split(',').map((x) => x.trim());
  const ok = (x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x || '');
  // An old 2-time setting ("08:00,16:20") is ignored: the 4 new times are used.
  if (parts.length !== 4 || !parts.every(ok)) return { ...DEFAULT_TIMES };
  return { morning: parts[0], noon: parts[1], evening: parts[2], night: parts[3] };
}
const SLOT = {
  morning: { emoji: '☀️', hello: 'Good morning', when: 'today', ended: 'Ended overnight' },
  noon: { emoji: '🌤️', hello: 'Midday update', when: 'this afternoon', ended: 'Ended this morning' },
  evening: { emoji: '🌃', hello: 'Good evening', when: 'tonight', ended: 'Ended today' },
  night: { emoji: '🌙', hello: "Tonight's results", when: 'overnight', ended: 'Ended this evening' },
};

// The time window each digest covers: results since the last digest, auctions ending before the next one
// (the morning one covers the whole day).
function windowFor(slot, day, times) {
  if (slot === 'morning') return { since: at(addDays(day, -1), times.night), until: at(addDays(day, 1), '00:00') };
  if (slot === 'noon') return { since: at(day, times.morning), until: at(day, times.evening) };
  if (slot === 'evening') return { since: at(day, times.noon), until: at(addDays(day, 1), times.morning) };
  return { since: at(day, times.evening), until: at(addDays(day, 1), times.noon) };
}

// Big price moves since the last digest (the price-jump summary, 4 times a day). history = change-only rows.
function moversFor(items, history, since, { pct = 30, minYen = 1000 } = {}) {
  const byItem = new Map();
  for (const h of history) {
    if (!h || !h.item || !h.checked_at) continue;
    if (!byItem.has(h.item)) byItem.set(h.item, []);
    byItem.get(h.item).push(h);
  }
  const out = [];
  for (const i of items) {
    const rows = (byItem.get(i.id) || []).sort((a, b) => ms(a.checked_at) - ms(b.checked_at));
    if (!rows.length) continue;
    const before = rows.filter((r) => ms(r.checked_at) < since);
    const base = (before.length ? before[before.length - 1] : rows[0]).price || 0;
    const now = Number(i.price) || 0;
    if (base > 0 && now - base >= minYen && now >= base * (1 + pct / 100)) out.push({ item: i, from: base, to: now, pct: Math.round((100 * (now - base)) / base) });
  }
  return out.sort((a, b) => b.pct - a.pct);
}

function sign(secret, user, level) {
  return crypto.createHmac('sha256', secret).update(user + ':' + level).digest('hex').slice(0, 32);
}

// Signed link that turns one item's alerts off (or back on) (v0.7.12).
function itemLink(linkBase, secret, id, on = false) {
  const a = on ? 'on' : 'off';
  return linkBase + '/alerts/item?i=' + encodeURIComponent(id) + '&a=' + a + '&s=' + sign(secret, 'item:' + id, a);
}

// Signed link that sets one item's priority, Normal or High (v0.7.21). It also turns its alerts on.
function priorityLink(linkBase, secret, id, p) {
  return linkBase + '/alerts/item?i=' + encodeURIComponent(id) + '&a=' + p + '&s=' + sign(secret, 'item:' + id, p);
}

// ---- Email layout (v0.7.10, from the Figma design "Buyee Watch · Emails") ----
// Email clients ignore <style>, so everything is inline and laid out with tables.
const INK = '#1d1d1f';
const GRAY = '#86868b';
const SOFT = '#f5f5f7';
const LINE = '#e8e8ec';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const hourOf = (t) => Number(new Date(t).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).slice(0, 2));

function pill(href, label, on) {
  const style = on
    ? 'background:' + ORANGE + ';color:#fff;border:1.5px solid ' + ORANGE
    : 'background:#fff;color:' + ORANGE + ';border:1.5px solid ' + ORANGE;
  return '<a href="' + esc(href) + '" style="display:inline-block;min-width:72px;text-align:center;padding:8px 14px;border-radius:999px;font-weight:600;font-size:15px;text-decoration:none;' + style + '">' + esc(label) + '</a>';
}

function tiles(list) {
  const cells = list
    .map(([n, label], k) =>
      // The colour is on the cell itself, so all boxes are as tall as the tallest one (v0.7.64).
      (k ? '<td width="8" style="width:8px;font-size:0;line-height:0">&nbsp;</td>' : '') +
      '<td width="' + Math.floor(97 / list.length) + '%" style="background:' + SOFT + ';border-radius:' + look.R.box + ';padding:12px 10px;vertical-align:top">' +
      '<div style="font-size:28px;line-height:34px;font-weight:600;letter-spacing:-0.5px;color:' + INK + '">' + n + '</div>' +
      '<div style="font-size:13px;line-height:18px;color:' + GRAY + '">' + esc(label) + '</div></td>'
    )
    .join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:20px 0 4px"><tr>' + cells + '</tr></table>';
}

const NO_BIDS = '<span style="display:inline-block;background:' + ORANGE + ';color:#fff;border-radius:999px;padding:0 8px;font-size:12px;line-height:18px;font-weight:600;margin-left:6px">No bids</span>';

// A comeback (relist.js). relisted_at = when the last round ended.
const AGAIN = '<span style="display:inline-block;background:' + SOFT + ';color:' + INK + ';border:1px solid #c7c7cc;border-radius:999px;padding:0 8px;font-size:12px;line-height:18px;font-weight:600;margin-left:6px;white-space:nowrap">Comeback</span>';

function row(i, { rate, ended, today, stop, prio, prioOf = () => 'normal', inComeback = false }) {
  const end = ms(i.end_time);
  const price = ended ? i.final_price || i.price : i.price;
  const unsold = ended && !i.bids; // 0 bids: nobody bought it, so there is no final price (v0.7.19)
  const top = unsold
    ? '<span style="color:#9b1c1c;font-weight:600">Not sold · no bids</span>'
    : ended
    ? '<span style="color:' + INK + '">Final ' + yen(price) + baht(price, rate) + '</span>'
    : hm(end) + (thaiDay(end) !== today ? ' <span style="color:' + GRAY + ';font-weight:400">· ' + longDay(end) + '</span>' : '') +
      (i.relisted_at && !inComeback ? AGAIN : '') + (!i.bids && (!i.relisted_at || thaiDay(end) === today) ? NO_BIDS : '');
  const meta = unsold
    ? 'at ' + yen(price) + ' · ended ' + hm(end)
    : ended
    ? plural(i.bids || 0, 'bid') + ' · ended ' + hm(end)
    : yen(price) + baht(price, rate) + ' · ' + plural(i.bids || 0, 'bid');
  const img = i.image_url
    ? '<img src="' + esc(i.image_url) + '" width="56" height="56" alt="" style="width:56px;height:56px;object-fit:cover;box-sizing:border-box;border:' + look.R.edge + ';border-radius:' + look.R.box + ';display:block">'
    : '<div style="width:56px;height:56px;border-radius:' + look.R.box + ';background:' + SOFT + '"></div>';
  return (
    '<tr><td style="padding:12px 14px 12px 0;vertical-align:top;width:56px;border-top:1px solid ' + LINE + '">' + img + '</td>' +
    '<td style="padding:12px 0;vertical-align:top;border-top:1px solid ' + LINE + '">' +
    '<div style="font-size:14px;line-height:19px;font-weight:600;color:' + ORANGE + '">' + top + '</div>' +
    '<div style="font-size:15px;line-height:20px;color:' + INK + '">' + esc(cleanTitle(i.title_en || i.title_ja) || i.auction_id) + '</div>' +
    '<div style="font-size:13px;line-height:18px;color:' + GRAY + '">' + meta + '<br><a href="' + buyee(i.auction_id) + '" style="color:' + ORANGE + ';text-decoration:none">Open on Buyee</a>' +
    (!ended && stop && i.id ? ' · <a href="' + esc(stop(i.id)) + '" style="color:' + GRAY + ';text-decoration:underline">Stop alerts</a>' : '') +
    (!ended && prio && i.id ? '<div style="margin-top:7px">' + look.prioButtons(prioOf(i), (p) => prio(i.id, p)) + '</div>' : '') + '</div>' +
    '</td></tr>'
  );
}

function rows(list, opts) {
  const shown = list.slice(0, MAX_ROWS);
  const more = list.length > MAX_ROWS ? '<p style="color:' + GRAY + ';font-size:13px;margin:6px 0 0">and ' + (list.length - MAX_ROWS) + ' more.</p>' : '';
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' + shown.map((i) => row(i, opts)).join('') + '</table>' + more;
}

function groupLabel(text, n) {
  return '<div style="font-size:12px;line-height:16px;font-weight:600;letter-spacing:0.7px;color:' + GRAY + ';padding:18px 0 4px">' + esc(text.toUpperCase()) + ' · ' + n + '</div>';
}

// Upcoming auctions in time-of-day groups (only groups that have items).
function grouped(list, slot, day, opts) {
  const h = (i) => hourOf(ms(i.end_time));
  const groups =
    slot === 'morning'
      ? [
          ['Morning · until 12:00', (i) => h(i) < 12],
          ['Afternoon · 12:00–18:00', (i) => h(i) >= 12 && h(i) < 18],
          ['Evening · after 18:00', (i) => h(i) >= 18],
        ]
      : slot === 'noon'
      ? [
          ['Until 15:00', (i) => h(i) < 15],
          ['15:00 onwards', (i) => h(i) >= 15],
        ]
      : [
          ['Before 20:00', (i) => thaiDay(ms(i.end_time)) === day && h(i) < 20],
          ['20:00–24:00', (i) => thaiDay(ms(i.end_time)) === day && h(i) >= 20],
          ['After midnight', (i) => thaiDay(ms(i.end_time)) !== day],
        ];
  let html = '';
  let budget = MAX_ROWS;
  for (const [label, test] of groups) {
    const part = list.filter(test);
    if (!part.length) continue;
    html += groupLabel(label, part.length) + rows(part.slice(0, Math.max(budget, 0)), opts);
    budget -= part.length;
  }
  if (list.length > MAX_ROWS) html += '<p style="color:' + GRAY + ';font-size:13px;margin:6px 0 0">Showing the first ' + MAX_ROWS + ' of ' + list.length + '.</p>';
  return html;
}

// The platinum section (v0.7.65, CEO 24 Dec). Gmail's dark mode turns plain colours round but leaves
// gradients alone, so the shine is only in the bar without text: the words stay readable in both.
const PLATINUM = 'linear-gradient(90deg,#aab2bc 0%,#f3f5f7 22%,#c3cad2 45%,#ffffff 62%,#b4bcc6 82%,#e3e7eb 100%)';
function comeback(note, body) {
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:28px 0 0;border:1px solid #b9c0c9;border-radius:' + look.R.card + ';background:#f7f8fa">' +
    '<tr><td height="10" style="height:10px;font-size:0;line-height:0;border-radius:19px 19px 0 0;background-color:#c3cad2;background-image:' + PLATINUM + '">&nbsp;</td></tr>' +
    '<tr><td style="padding:16px 16px 6px">' +
    '<div style="font-size:20px;line-height:26px;font-weight:600;letter-spacing:-0.3px;color:' + INK + '">Comeback</div>' +
    '<div style="font-size:14px;line-height:20px;color:#6b7078;margin:2px 0 8px">' + esc(note) + '</div>' +
    body +
    '</td></tr></table>'
  );
}

function section(title, note, body) {
  return (
    '<div style="padding-top:28px">' +
    '<div style="font-size:20px;line-height:26px;font-weight:600;letter-spacing:-0.3px;color:' + INK + '">' + esc(title) + '</div>' +
    (note ? '<div style="font-size:14px;line-height:20px;color:' + GRAY + ';margin:2px 0 4px">' + esc(note) + '</div>' : '') +
    body +
    '</div>'
  );
}

// The customer's default priority for all their items, with two big blue buttons (v0.7.21).
function bluePill(href, label, p, on) {
  const c = look.PRIO[p] || look.PRIO.low;
  return '<a href="' + esc(href) + '" style="display:inline-block;min-width:76px;text-align:center;padding:7px 12px;border-radius:' + look.R.pill + ';font-weight:600;font-size:15px;text-decoration:none;border:1.5px solid ' + c.line + ';background:' + (on ? c.fill : '#ffffff') + ';color:' + (on ? c.ink : c.off) + '">' + esc(label) + '</a>';
}

function alertBox(user, level, linkBase, secret) {
  const L = LEVELS[level];
  const link = (l) => linkBase + '/alerts?u=' + encodeURIComponent(user.id) + '&l=' + l + '&v=2&s=' + sign(secret, user.id, l);
  const options = Object.keys(LEVELS)
    .map((k) =>
      '<tr><td style="padding:5px 14px 5px 0;width:100px;vertical-align:middle">' + bluePill(link(k), LEVELS[k].name + (k === level ? ' ✓' : ''), k, k === level) + '</td>' +
      '<td style="padding:5px 0;vertical-align:middle;font-size:14px;line-height:19px;color:' + (k === level ? INK : GRAY) + '">' + esc(LEVELS[k].says) + '</td></tr>'
    )
    .join('');
  return (
    '<div style="background:' + SOFT + ';border-radius:' + look.R.card + ';padding:20px 20px 18px;margin-top:28px">' +
    '<div style="font-size:12px;line-height:16px;font-weight:600;letter-spacing:0.7px;color:' + GRAY + '">YOUR PRIORITY</div>' +
    '<div style="font-size:24px;line-height:30px;font-weight:600;letter-spacing:-0.5px;color:' + INK + ';margin:2px 0 4px">' + L.name + '</div>' +
    '<div style="font-size:15px;line-height:21px;color:' + INK + '">For all your items. Each item can have its own: use the small blue buttons next to it.</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:10px 0 6px">' + options + '</table>' +
    '<div style="font-size:12px;line-height:17px;color:' + GRAY + '">Change it any time, from any phone or computer.</div>' +
    '</div>'
  );
}

const ends = (n) => (n === 1 ? '1 auction ends' : n + ' auctions end');

// One customer's summary, or null when there is nothing to say.
// Morning: results first (what ended overnight), then what ends today.
// Evening: what ends tonight first, then what ended today.
// "Open Home" in every digest (v0.7.51): the person's own page, with a signed link. Only when the
// server has a public address (PUBLIC_URL), so the button works on the phone too.
function homeButton(linkBase, secret, user, homeNo) {
  if (!secret || !user || !user.id || !/^https:\/\//.test(String(linkBase || ''))) return '';
  const url = require('./home').homeLink(linkBase, secret, user.id, homeNo);
  return '<a href="' + esc(url) + '" style="display:block;margin-top:18px;text-align:center;background:#f39200;color:#141414;text-decoration:none;font-weight:700;font-size:16px;line-height:48px;border-radius:999px">Open your Home page ↗</a>' +
    '<div style="text-align:center;font-size:12px;line-height:17px;color:' + GRAY + ';margin-top:6px">Your next 24 hours, all you watch, your results and what things are worth.</div>';
}

function buildSummary({ slot, user, items, t, rate = null, times, linkBase, secret, homeNo = 1, defaultLevel = 'low', history = [] }) {
  const day = thaiDay(t);
  const win = windowFor(slot, day, times);
  const S = SLOT[slot] || SLOT.morning;
  const watching = items.filter((i) => live(i) && alertsOn(i));
  const upcoming = watching.filter((i) => ms(i.end_time) > t && ms(i.end_time) <= win.until).sort((a, b) => ms(a.end_time) - ms(b.end_time));
  // Results: sold ones first (highest price first), then the ones nobody bid on (CEO, 2 Dec).
  const ended = items
    .filter((i) => i.status === 'ended' && ms(i.end_time) >= win.since && ms(i.end_time) <= t)
    .sort((a, b) => (b.bids > 0) - (a.bids > 0) || (b.final_price || b.price || 0) - (a.final_price || a.price || 0));
  const movers = moversFor(watching, history, win.since);
  if (!watching.length && !ended.length) return null;
  // Did not sell since the last digest, and is back for a new round (CEO, 24 Dec, v0.7.64).
  const back = watching.filter((i) => i.relisted_at >= win.since && i.relisted_at <= t && !upcoming.includes(i)).sort((a, b) => ms(a.end_time) - ms(b.end_time));
  // Nothing ends before the next digest: show what comes next instead (CEO, 2 Dec).
  const later = upcoming.length ? [] : watching.filter((i) => ms(i.end_time) > t && !back.includes(i)).sort((a, b) => ms(a.end_time) - ms(b.end_time)).slice(0, 5);

  const U = upcoming.length;
  const E = ended.length;
  const J = movers.length;
  const B = back.length;
  const N = ended.filter((i) => !i.bids).length; // ended with no bids: not sold
  const notSold = N ? ' (' + (N === E ? (E === 1 ? 'not sold' : 'none sold') : N + ' not sold') + ')' : '';
  const first = U ? hm(ms(upcoming[0].end_time)) : '';
  // Encouraging, a little urgent: what can you still do before the next digest? (CEO, 2 Dec)
  const subject = S.emoji + ' ' + [
    U ? (U === 1 ? '1 auction ends ' : U + ' auctions end ') + S.when + ', first at ' + first : 'Nothing ends ' + S.when,
    J ? (J === 1 ? '1 price jump' : J + ' price jumps') : '',
    B ? B + ' came back' : '',
    E ? E + ' ended' : '',
  ].filter(Boolean).join(' · ');
  const name = String(user.name || '').split(' ')[0];
  const hello = S.emoji + ' ' + S.hello + (name ? ', ' + name : '') + '.';
  const lead =
    (U ? (U === 1 ? '1 ends ' + S.when + ', at ' : U + ' end ' + S.when + ', the first at ') + first + '. Still time to bid.' : 'Nothing ends ' + S.when + '.') +
    (J ? ' ' + (J === 1 ? '1 item jumped' : J + ' items jumped') + ' in price.' : '') +
    (B ? ' ' + B + ' did not sell and came back.' : '') +
    (E ? ' ' + E + ' ended' + notSold + '.' : '');
  const level = levelOf(user, defaultLevel); // the customer's default (v0.7.21)
  const opts = {
    rate,
    today: day,
    stop: linkBase && secret ? (id) => itemLink(linkBase, secret, id) : null,
    prio: linkBase && secret ? (id, p) => priorityLink(linkBase, secret, id, p) : null,
    prioOf: (i) => levelOf(user, defaultLevel, i),
  };
  const zero = upcoming.filter((i) => !i.bids).length;
  const leadAll = lead + (zero ? ' ' + (zero === 1 ? '1 has' : zero + ' have') + ' no bids yet.' : '');

  const endingPart = U
    ? section('⏰ Ending ' + S.when, '', grouped(upcoming, slot, day, opts))
    : later.length
    ? section('Coming up next', 'Nothing ends before the next digest. These end first:', rows(later, opts))
    : '';
  const moversPart = J
    ? section('📈 Price jumps', 'Since the last digest, ' + hm(win.since) + '.', '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' +
        movers.slice(0, 8).map((x) => '<tr><td style="padding:8px 0;border-top:1px solid #ececec;font-size:15px;line-height:21px"><a href="https://buyee.jp/item/jdirectitems/auction/' + esc(x.item.auction_id) + '" style="color:' + INK + ';text-decoration:none;font-weight:600">' + esc(productName(x.item.title_en || x.item.title_ja || x.item.auction_id)) + '</a>' +
          '<div style="color:' + GRAY + ';font-size:13px">' + yen(x.from) + ' → <b style="color:' + INK + '">' + yen(x.to) + '</b> · <span style="color:#0077b6;font-weight:600">+' + x.pct + '%</span> · ends ' + hm(ms(x.item.end_time)) + '</div></td></tr>').join('') +
        '</table>' + (J > 8 ? '<p style="color:' + GRAY + ';font-size:13px;margin:6px 0 0">and ' + (J - 8) + ' more.</p>' : ''))
    : '';
  const backPart = B ? comeback((B === 1 ? 'Nobody bought it, so the seller listed it again.' : 'Nobody bought these, so the sellers listed them again.') + ' No rush: you may be the only one bidding.', rows(back, { ...opts, inComeback: true })) : '';
  const endedPart = E ? section('🏁 ' + S.ended, 'Final prices, sold first. Open Buyee to see which ones you won.', rows(ended, { ...opts, ended: true })) : '';
  const tileList = [[U, 'ending ' + S.when], [J, J === 1 ? 'price jump' : 'price jumps'], [B, 'came back'], [E, 'ended']];

  const html = [
    '<div style="font-family:' + FONT + ';max-width:600px;margin:0 auto;padding:4px 0;color:' + INK + '">',
    look.header(t),
    '<div style="font-size:30px;line-height:36px;font-weight:700;letter-spacing:-0.6px;margin:14px 0 4px">' + esc(hello) + '</div>',
    '<div style="font-size:17px;line-height:24px;color:' + GRAY + '">' + esc(leadAll) + '</div>',
    tiles(tileList),
    homeButton(linkBase, secret, user, homeNo),
    endingPart + moversPart + backPart + endedPart, // what you can still do comes first (CEO, 2 Dec)
    alertBox(user, level, linkBase, secret),
    '<p style="color:' + GRAY + ';font-size:12px;line-height:17px;margin:24px 0 0">Digests at ' + SLOT_KEYS.map((k) => times[k]).join(', ') + ' Thai time, for the items on your Buyee watch list.' + (rate ? ' ' + rateLine(rate) : '') + '</p>',
    '</div>',
  ].join('\n');
  return { subject, html, upcoming: U, ended: E, jumps: J, relisted: B };
}

// The small page that opens when a button in an email is clicked. It says what the server saved.
// With close = true it closes itself after a moment (CEO, 2 Dec, v0.7.21); if the browser does not
// allow that, it says the tab can be closed.
// "Dismiss" on every page opened from an email (v0.7.36, CEO 3 Dec 01:11): on a PC it closes the tab;
// on an iPhone it switches back to the Gmail app (googlegmail://), since a page can't close itself there.
const DISMISS = '<button type="button" class="btn ghost" data-dismiss onclick="bwDismiss()">Dismiss</button>';
const DISMISS_JS = '<script>function bwDismiss(){var ios=/iPhone|iPad|iPod/.test(navigator.userAgent);' +
  'if(ios){location.href="googlegmail://";}else{window.close();}' +
  'setTimeout(function(){var b=document.getElementById("bye")||document.createElement("p");b.id="bye";b.className="m";b.textContent=ios?"Open Gmail again to go back.":"You can close this tab now.";document.querySelector("main").appendChild(b);},500);}</script>';

function page(body, { close = false } = {}) {
  const auto = close
    ? '<p class="m" id="bye">This tab closes by itself.</p><script>setTimeout(function(){window.close();setTimeout(function(){var b=document.getElementById("bye");if(b)b.textContent="Saved. You can close this tab.";},400);},2500);</script>'
    : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Buyee Watch</title>' + FAVICON +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f5f7;color:#1d1d1f;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}' +
    'main{background:#fff;border-radius:20px;padding:36px 28px;max-width:420px;margin:24px;text-align:center}h1{text-wrap:balance}a,button{-webkit-tap-highlight-color:transparent}.btn:active{opacity:.6}.big{font-size:44px;color:' + ORANGE + ';line-height:1}' +
    'h1{font-size:28px;margin:12px 0 8px;letter-spacing:-.02em}.btn{display:inline-flex;box-sizing:border-box;align-items:center;justify-content:center;height:44px;margin-top:8px;padding:0 24px;border-radius:999px;border:1px solid ' + ORANGE + ';background:#fff;color:' + ORANGE + ';font-family:inherit;font-size:16px;font-weight:600;line-height:1.2;text-decoration:none;cursor:pointer}.btn.ghost{border-color:#d2d2d7;color:#1d1d1f}.row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}.m{color:#86868b;font-size:13px}.brand{font-size:13px;color:#86868b;font-weight:600;margin-bottom:18px}.brand b{color:' + ORANGE + '}' +
    '.tag{display:inline-block;padding:0 14px;border-radius:999px;font-weight:600;font-size:20px;line-height:34px;letter-spacing:0;vertical-align:2px}</style></head>' +
    '<body><main><div class="brand"><b>●</b> Buyee Watch</div>' + body + (body.includes('data-dismiss') ? '' : '<p class="row">' + DISMISS + '</p>') + auto + '</main>' + DISMISS_JS + '</body></html>';
}
const BAD = '<div class="big" style="color:#86868b">?</div><h1>This link doesn\'t work</h1><p>Open your newest Buyee Watch email and try again.</p>';
const tag = (p) => '<span class="tag" style="background:' + (look.PRIO[p] || look.PRIO.low).fill + ';color:' + (look.PRIO[p] || look.PRIO.low).ink + '">' + esc(LEVELS[p].name) + '</span>';

function levelPage(ok, level, who) {
  if (!ok) return page(BAD);
  return page('<div class="big">✓</div><h1>Saved: ' + tag(level) + '</h1><p>' + esc(LEVELS[level].says) + '</p><p class="m">For all items of ' + esc(who) + ', except items you set one by one. Your next summary shows it.</p>', { close: true });
}

function itemPage(a, title, undo) {
  if (a === 'low' || a === 'normal' || a === 'high') {
    return page('<div class="big">✓</div><h1>' + tag(a) + ' priority</h1><p>' + esc(title) + '</p><p class="m">The server saved it. Your next summary shows it next to this item.</p>', { close: true });
  }
  return a === 'on'
    ? page('<div class="big">✓</div><h1>Alerts are back on</h1><p>' + esc(title) + '</p><p class="m">Emails follow this item\'s priority.</p><p class="row"><a class="btn" href="' + esc(undo) + '">Stop them again</a>' + DISMISS + '</p>')
    : page('<div class="big">✓</div><h1>No more alerts for this item</h1><p>' + esc(title) + '</p><p class="m">It stays on your Buyee watch list. Summaries won\'t list it either.</p><p class="row"><a class="btn" href="' + esc(undo) + '">Undo</a>' + DISMISS + '</p>');
}

function createSummary({ pb, mailer, fx, logger, sent = null, now = () => new Date(), stateFile, times: timesText, linkBase = 'http://127.0.0.1:1880', secret, linkNo = () => 1, defaultLevel = 'low' }) {
  const times = parseTimes(timesText);
  const slots = SLOT_KEYS.map((key) => ({ key, hm: times[key] }));
  let state = { done: {}, sent: {} };
  try {
    state = { done: {}, sent: {}, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) };
  } catch {}
  let busy = false;
  let offlineSince = 0; // digests wait quietly while there is no internet (v0.7.68)

  function save() {
    if (!stateFile) return;
    try {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify(state));
    } catch {}
  }

  async function load(t, since) {
    const [users, items, history, past] = await Promise.all([
      pb.list('users', { sort: 'created' }),
      pb.list('items', { filter: 'owner != "" && (status = "new" || status = "running" || end_time >= "' + pbDate(since) + '")', sort: 'end_time', fields: ITEM_FIELDS }),
      // Price changes from a day before the window: the "price jumps" summary (v0.7.40). Never blocks a digest.
      pb.list('history', { filter: 'checked_at >= "' + pbDate(since - 24 * 3600e3) + '"', sort: 'checked_at', fields: 'item,checked_at,price' }).catch(() => []),
      pastEnds(pb, t),
    ]);
    markRelisted(items, past);
    return { users, items, history };
  }

  async function sendSlot(slot, day, t) {
    const win = windowFor(slot.key, day, times);
    const { users, items, history } = await load(t, win.since);
    const rate = fx ? await fx().catch(() => null) : null;
    const key = slot.key + '|' + day;
    const done = new Set(state.sent[key] || []);
    let count = 0; // not "sent": that name is the sent-email store (bug until v0.7.39: duplicate summaries)
    for (const u of users) {
      if (done.has(u.id)) continue;
      const mine = items.filter((i) => i.owner === u.id);
      const ids = new Set(mine.map((i) => i.id));
      const mail = buildSummary({ slot: slot.key, user: u, items: mine, t, rate, times, linkBase, secret, homeNo: linkNo(u.id), defaultLevel, history: history.filter((h) => h && ids.has(h.item)) });
      if (!mail) {
        done.add(u.id);
        continue;
      }
      try {
        await mailer.send({ subject: mail.subject, html: mail.html, to: u.email });
        // Mark it sent first: nothing after the send may cause a second email to the same person.
        done.add(u.id);
        count++;
        if (offlineSince) {
          logger.info('email.back', { minutes: Math.round((now().getTime() - offlineSince) / 60000) });
          offlineSince = 0;
        }
        try {
          if (sent) sent.save({ kind: 'summary-' + slot.key, owner: u.id, subject: mail.subject, html: mail.html });
        } catch (e) {
          logger.warn('sent.copy_failed', { kind: 'summary-' + slot.key, owner: u.id, error: e });
        }
        logger.info('email.sent', { kind: 'summary-' + slot.key, owner: u.id, to: u.email, upcoming: mail.upcoming, ended: mail.ended, jumps: mail.jumps, relisted: mail.relisted });
      } catch (e) {
        if (noAnswer(e)) {
          // No internet: the others would fail too. One log line, then one quiet try a minute.
          if (!offlineSince) {
            offlineSince = now().getTime();
            logger.warn('email.waiting', { kind: 'summary-' + slot.key, why: 'no internet', error: e });
          }
          break;
        }
        logger.error('email.failed', { kind: 'summary-' + slot.key, owner: u.id, to: u.email, error: e });
      }
    }
    state.sent = { [key]: [...done] }; // only today's slot is kept
    const allDone = users.every((u) => done.has(u.id));
    return { slot: slot.key, sent: count, allDone };
  }

  // Called every minute. Sends a summary when its time has come (at most 2 hours late).
  async function tick() {
    if (busy) return { busy: true };
    busy = true;
    try {
      const t = now().getTime();
      const day = thaiDay(t);
      for (const slot of slots) {
        const due = at(day, slot.hm);
        if (t < due || state.done[slot.key] === day) continue;
        if (t - due > GRACE_MS) {
          state.done[slot.key] = day;
          save();
          logger.info('summary.skipped', { slot: slot.key, day, why: 'more than 2 hours late' });
          continue;
        }
        const r = await sendSlot(slot, day, t);
        if (r.allDone) state.done[slot.key] = day;
        save();
        return r;
      }
      return { idle: true };
    } catch (e) {
      logger.error('job.crash', { job: 'summary', error: e });
      return { error: e.message };
    } finally {
      busy = false;
    }
  }

  // The email a customer would get now (shown in the browser, not sent).
  async function preview(userId, slotKey) {
    const slot = SLOT_KEYS.includes(slotKey) ? slotKey : 'morning';
    if (!ID_RE.test(String(userId || ''))) throw Object.assign(new Error('Unknown customer'), { status: 404 });
    const t = now().getTime();
    const { users, items, history } = await load(t, windowFor(slot, thaiDay(t), times).since);
    const u = users.find((x) => x.id === userId);
    if (!u) throw Object.assign(new Error('Unknown customer'), { status: 404 });
    const rate = fx ? await fx().catch(() => null) : null;
    const mine = items.filter((i) => i.owner === u.id);
    const ids = new Set(mine.map((i) => i.id));
    const mail = buildSummary({ slot, user: u, items: mine, t, rate, times, linkBase, secret, homeNo: linkNo(u.id), defaultLevel, history: history.filter((h) => h && ids.has(h.item)) });
    if (!mail) return '<p style="font-family:system-ui;padding:40px">Nothing to send to this customer: no watched items.</p>';
    return '<!doctype html><meta charset="utf-8">' + FAVICON + '<title>' + esc(mail.subject) + '</title><div style="padding:24px 16px;background:#fff">' +
      '<p style="font:13px system-ui;color:#86868b;max-width:600px;margin:0 auto 18px">Preview, not sent · Subject: <b style="color:#1d1d1f">' + esc(mail.subject) + '</b></p>' + mail.html + '</div>';
  }

  // "Send test" from the monitor (v0.7.18): this customer's summary as it would be now, sent at once,
  // subject marked [TEST]. Does not change the 08:00 / 16:20 schedule or what was already sent.
  async function sendTest(userId, slotKey) {
    const slot = SLOT_KEYS.includes(slotKey) ? slotKey : 'morning';
    if (!ID_RE.test(String(userId || ''))) throw Object.assign(new Error('Unknown customer'), { status: 404 });
    const t = now().getTime();
    const { users, items, history } = await load(t, windowFor(slot, thaiDay(t), times).since);
    const u = users.find((x) => x.id === userId);
    if (!u) throw Object.assign(new Error('Unknown customer'), { status: 404 });
    const rate = fx ? await fx().catch(() => null) : null;
    const mine = items.filter((i) => i.owner === u.id);
    const ids = new Set(mine.map((i) => i.id));
    const mail = buildSummary({ slot, user: u, items: mine, t, rate, times, linkBase, secret, homeNo: linkNo(u.id), defaultLevel, history: history.filter((h) => h && ids.has(h.item)) });
    if (!mail) return { sent: false, why: 'No watched items, so there is nothing to send.' };
    await mailer.send({ subject: '[TEST] ' + mail.subject, html: mail.html, to: u.email });
    if (sent) sent.save({ kind: 'summary-' + slot, owner: u.id, subject: '[TEST] ' + mail.subject, html: mail.html });
    logger.info('email.sent', { kind: 'summary-' + slot, test: true, owner: u.id, to: u.email, upcoming: mail.upcoming, ended: mail.ended });
    return { sent: true, slot, to: maskEmail(u.email), subject: '[TEST] ' + mail.subject };
  }

  // A priority button in the summary's box: check the signature, save the customer's default.
  // Links in older emails (Low / Normal / All, before v0.7.21) still work: Low = Normal, the others = High.
  async function setLevel(q = {}) {
    const u = String(q.u || '');
    const l = String(q.l || '');
    const s = String(q.s || '');
    const OLD = { low: 'normal', normal: 'high', all: 'high' };
    const signed = ID_RE.test(u) && /^[a-f0-9]{32}$/.test(s) && (LEVELS[l] || OLD[l]) && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(sign(secret, u, l)));
    if (!signed) return levelPage(false);
    // "normal" means Normal in new links; a link from before v0.7.21 can't say "high", so "normal"
    // there meant the old middle level. Old links are told apart by having been signed for the old words.
    // v0.7.40: "low" is a real level again; links without v= are from before v0.7.21 and use the old words.
    const p = q.v && LEVELS[l] ? l : OLD[l] || l;
    const rec = await pb.update('users', u, { priority: p });
    logger.info('alerts.priority', { owner: u, priority: p });
    return levelPage(true, p, maskEmail((rec && rec.email) || ''));
  }

  // Buttons next to an item: Stop alerts / Undo (v0.7.12), and Normal / High (v0.7.21).
  async function setItemAlerts(q = {}) {
    const i = String(q.i || '');
    const a = String(q.a || '');
    const s = String(q.s || '');
    const good = ID_RE.test(i) && ['on', 'off', 'low', 'normal', 'high'].includes(a) && /^[a-f0-9]{32}$/.test(s) && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(sign(secret, 'item:' + i, a)));
    if (!good) return page(BAD);
    const prio = a === 'low' || a === 'normal' || a === 'high';
    const on = prio || a === 'on';
    const rec = await pb.update('items', i, prio ? { priority: a, alert_1h: true, alert_5m: true, alert_jump: true } : { alert_1h: on, alert_5m: on, alert_jump: on });
    logger.info(prio ? 'alerts.item_priority' : 'alerts.item', { record: i, auction: rec && rec.auction_id, ...(prio ? { priority: a } : { on }) });
    return itemPage(a, (rec && (rec.title_en || rec.title_ja || rec.auction_id)) || 'This item', itemLink(linkBase, secret, i, !on));
  }

  return { tick, preview, sendTest, setLevel, setItemAlerts, times };
}

module.exports = { FAVICON, createSummary, buildSummary, parseTimes, windowFor, moversFor, SLOT_KEYS, sign, itemLink, priorityLink, thaiDay, at, itemPage };
