'use strict';
// "What it's worth" (v0.7.49, Sprint 2B story 1): search the price archive for a brand + model and
// answer with what those auctions really sold for. Prices only: the archive has no customer data.
//
// lookup(q)      -> { q, n, sold, unsold, stats (yen + baht at today's rate), keywords, items }
// similar(item)  -> the same stats for a watched item (from its brand + model), for alert emails.

const { searchKeyword } = require('./mail');

const CJK = /[぀-ヿ㐀-鿿]/;
const norm = (s) => String(s == null ? '' : s).normalize('NFKC').toLowerCase();
const wordsOf = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Words of a query, split on spaces only: "G-Shock" stays one word ("gshock"), so it is not read as
// "g" + "shock" (which would find "shockproof" cameras). Japanese runs are kept whole (matched as text).
function tokens(q) {
  return norm(q)
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]+/gu, ''))
    .filter((w) => w.length > 1 || /\d/.test(w) || CJK.test(w))
    .slice(0, 8);
}

// Everything one archive line can be found by.
function index(rec) {
  const latin = [rec.product, rec.keyword, rec.title_en, rec.category].join(' '); // category too: "cameras"
  const words = wordsOf(latin);
  const set = new Set(words);
  // ...and "IXY650" is also found as "ixy 650" (letters and digits split apart).
  for (const w of words) for (const part of w.split(/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/u)) if (part !== w) set.add(part);
  // "IXY 650" is also found as "ixy650", and "DMC-TZ7" as "dmctz7".
  for (let i = 0; i + 1 < words.length; i++) set.add(words[i] + words[i + 1]);
  for (let i = 0; i + 2 < words.length; i++) set.add(words[i] + words[i + 1] + words[i + 2]);
  return { set: [...set], ja: norm(rec.title_ja).replace(/\s+/g, '') };
}

function hits(ix, t) {
  if (CJK.test(t)) return ix.ja.includes(t);
  // A word starts with the token: "650" finds "650" and "650f", "coolpix" finds "coolpix".
  return ix.set.some((w) => w.startsWith(t));
}

// Nearest-rank percentile on a sorted list.
function pct(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}
function median(sorted) {
  const n = sorted.length;
  if (!n) return 0;
  return n % 2 ? sorted[(n - 1) / 2] : Math.round((sorted[n / 2 - 1] + sorted[n / 2]) / 2);
}

function statsOf(yens, rate) {
  const s = yens.filter((v) => v > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const y = { median: median(s), low: pct(s, 25), high: pct(s, 75), min: s[0], max: s[s.length - 1] };
  const b = rate ? Object.fromEntries(Object.entries(y).map(([k, v]) => [k, Math.round(v * rate)])) : null;
  return { n: s.length, yen: y, thb: b };
}

function createWorth({ archive, fx = null, now = () => new Date(), months = 24, cacheMs = 60 * 1000 } = {}) {
  let cache = null;
  let cachedAt = 0;

  function rows() {
    const t = now().getTime();
    if (cache && t - cachedAt < cacheMs) return cache;
    const items = (archive.list({ months }).items || []).filter((r) => r && r.auction_id);
    cache = items.map((r) => ({ r, ix: index(r) }));
    cachedAt = t;
    return cache;
  }

  async function rateNow() {
    if (!fx) return null;
    try {
      return (await fx()) || null;
    } catch {
      return null;
    }
  }

  function find(q, { exclude = '' } = {}) {
    const tk = tokens(q);
    if (!tk.length) return [];
    return rows()
      .filter(({ r, ix }) => r.auction_id !== exclude && tk.every((t) => hits(ix, t)))
      .map(({ r }) => r);
  }

  const photo = (r) => {
    const m = /^images\/(\d{4}-\d{2})\/([A-Za-z0-9_-]{1,40}\.(?:jpg|png))$/.exec(String(r.image_file || ''));
    return m ? '/monitor/archive/img/' + m[1] + '/' + m[2] : '';
  };

  async function lookup(q, { limit = 60 } = {}) {
    const query = String(q || '').trim().slice(0, 80);
    const rate = await rateNow();
    const found = find(query);
    const sold = found.filter((r) => r.sold && Number(r.final_yen) > 0);
    // Which brand + model the matches are, so a broad search ("canon") can be narrowed with one tap.
    const counts = new Map();
    for (const r of found) {
      const k = String(r.keyword || '').trim();
      if (k && /[\p{L}]/u.test(k)) counts.set(k, (counts.get(k) || 0) + 1);
    }
    const keywords = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([k, n]) => ({ k, n }));
    const lowStart = sold.filter((r) => Number(r.start_yen) > 0 && Number(r.start_yen) <= 1000);
    return {
      q: query,
      rate,
      n: found.length,
      sold: sold.length,
      unsold: found.length - sold.length,
      stats: statsOf(sold.map((r) => Number(r.final_yen)), rate),
      lowStart: lowStart.length ? statsOf(lowStart.map((r) => Number(r.final_yen)), rate) : null,
      keywords,
      items: found.slice(0, limit).map((r) => ({
        ended_at: r.ended_at,
        auction_id: r.auction_id,
        product: r.product || r.title_en || r.title_ja || '',
        keyword: r.keyword || '',
        category: r.category || '',
        start_yen: Number(r.start_yen) || 0,
        final_yen: Number(r.final_yen) || 0,
        final_thb: rate ? Math.round((Number(r.final_yen) || 0) * rate) : null,
        bids: Number(r.bids) || 0,
        sold: !!r.sold,
        img: photo(r),
        buyee_url: r.buyee_url || 'https://buyee.jp/item/jdirectitems/auction/' + r.auction_id,
      })),
    };
  }

  // For a watched item: what auctions with the same brand + model sold for. Needs a model number
  // (a word with a digit), so "Canon camera" never pretends to be a price. At least 2 sold.
  async function similar(item, { min = 2 } = {}) {
    try {
      const q = searchKeyword(item.title_en || item.title_ja || '');
      if (!q || !/\d/.test(q)) return null;
      const sold = find(q, { exclude: String(item.auction_id || '') }).filter((r) => r.sold && Number(r.final_yen) > 0);
      if (sold.length < min) return null;
      const rate = await rateNow();
      return { q, ...statsOf(sold.map((r) => Number(r.final_yen)), rate), rate };
    } catch {
      return null;
    }
  }

  return { lookup, similar, refresh: () => (cache = null) };
}

module.exports = { createWorth, tokens, statsOf, median, pct };
