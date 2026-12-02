'use strict';
// Reads one Yahoo Auctions item. Buyee item pages block automated readers,
// so we read the same auction on auctions.yahoo.co.jp (same auction ID).

// Yahoo auction IDs: a letter + 9–11 digits (x1252813999) or 10 digits only (1252679582).
const ID_RE = /^(?:[a-z]\d{9,11}|\d{10})$/;

// Accepts Buyee or Yahoo auction links (or a bare auction ID).
// Returns the auction ID, or throws a plain-English error.
function parseAuctionId(input) {
  const text = String(input || '').trim();
  if (ID_RE.test(text)) return text;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('Not a link: ' + text.slice(0, 80));
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  if (host.endsWith('buyee.jp')) {
    if (parts.includes('mercari')) throw new Error('Mercari items are not supported yet (auctions only).');
    if (parts.includes('auction') && ID_RE.test(last)) return last;
  }
  if (host.endsWith('auctions.yahoo.co.jp') && parts.includes('auction') && ID_RE.test(last)) return last;
  throw new Error('Not a Yahoo auction link: ' + text.slice(0, 80));
}

function yahooUrl(id) {
  return 'https://auctions.yahoo.co.jp/jp/auction/' + id;
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function htmlToText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

// Yahoo asking us to slow down: a CAPTCHA page, "too many requests" or "forbidden".
// The scheduler slows down when it sees one, but never stops reading.
function slowDownError(message, { status = 0, retryAfter = 0 } = {}) {
  const e = new Error(message);
  e.slowDown = true;
  e.status = status;
  e.retryAfter = retryAfter;
  return e;
}
const CAPTCHA_RE = /文字認証|画像認証|captcha|unusual traffic|アクセスが集中|不正なアクセス/i;

// Pulls the item out of the page's __NEXT_DATA__ JSON.
function parseItemHtml(html, now = new Date()) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m && CAPTCHA_RE.test(html)) throw slowDownError('Yahoo showed a CAPTCHA page');
  if (!m) throw new Error('Page format changed: no __NEXT_DATA__ found');
  const data = JSON.parse(m[1]);
  const it =
    data?.props?.pageProps?.initialState?.item?.detail?.item ||
    data?.props?.initialState?.item?.detail?.item;
  if (!it || !it.auctionId) throw new Error('Page format changed: item data not found');

  const end = new Date(it.endTime);
  if (isNaN(end)) throw new Error('Page format changed: bad end time');
  const ended = it.status !== 'open' || end.getTime() <= now.getTime();

  return {
    auctionId: it.auctionId,
    title: String(it.title || '').replace(/　/g, ' ').trim(),
    price: Number(it.price) || 0,
    startPrice: Number(it.initPrice) || 0,
    bids: Number(it.bids) || 0,
    endTime: end.toISOString(),
    status: ended ? 'ended' : 'running',
    autoExtend: Boolean(it.isAutomaticExtension),
    condition: it.conditionName || '',
    imageUrl: (it.img && it.img[0] && it.img[0].image) || '',
    // Links only: photos stay on Yahoo's servers, nothing is downloaded.
    imageUrls: (it.img || []).map((i) => i && i.image).filter(Boolean).slice(0, 12),
    description: htmlToText(it.descriptionHtml).slice(0, 3000),
  };
}

// fetchImpl is injectable for tests.
async function fetchItem(id, { fetchImpl = fetch, now = new Date() } = {}) {
  const res = await fetchImpl(yahooUrl(id), {
    headers: {
      'User-Agent': 'BuyeeSearchBuilder-Watch/0.7 (personal price tracker)',
      'Accept-Language': 'ja,en;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br', // about 5x less data for both sides
    },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 404) {
    return { auctionId: id, removed: true, status: 'ended' };
  }
  if (res.status === 403 || res.status === 429) {
    const retryAfter = Number(res.headers && res.headers.get && res.headers.get('retry-after')) || 0;
    throw slowDownError('Yahoo returned HTTP ' + res.status + ' for ' + id, { status: res.status, retryAfter });
  }
  if (!res.ok) {
    const e = new Error('Yahoo returned HTTP ' + res.status + ' for ' + id);
    e.status = res.status; // jobs.js closes an auction that is past its end time (v0.7.24)
    throw e;
  }
  return parseItemHtml(await res.text(), now);
}

module.exports = { parseAuctionId, yahooUrl, parseItemHtml, fetchItem, htmlToText, slowDownError };
