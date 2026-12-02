'use strict';
// "Since you added it" numbers for alert emails (v0.7.13), from the change-only price history.
// Pure: item + history rows in, numbers out. The email draws them (mail.js).

const ms = (d) => (d ? new Date(d).getTime() : NaN);
const MIN = 60e3;
const HOUR = 3600e3;

// Price series from when the item was added until `t` (or its end), as change-only points.
function series(item, history, t) {
  const rows = (history || [])
    .map((h) => ({ t: ms(h.checked_at), price: Number(h.price) || 0, bids: Number(h.bids) || 0, end: ms(h.end_time) }))
    .filter((r) => r.t && r.t <= t)
    .sort((a, b) => a.t - b.t);
  const nowPrice = item.status === 'ended' ? Number(item.final_price || item.price) || 0 : Number(item.price) || 0;
  const last = rows[rows.length - 1];
  if (!last || last.price !== nowPrice || last.bids !== (Number(item.bids) || 0)) {
    rows.push({ t, price: nowPrice, bids: Number(item.bids) || 0, end: ms(item.end_time) });
  }
  return rows;
}

// Price at a moment: the last known point at or before it (the first point if none).
function priceAt(rows, x) {
  let p = rows.length ? rows[0].price : 0;
  for (const r of rows) {
    if (r.t <= x) p = r.price;
    else break;
  }
  return p;
}

const change = (from, to) => ({ from, to, diff: to - from, pct: from > 0 ? Math.round(((to - from) / from) * 100) : null });

// Auto-extensions seen in the history: how many times the end moved later, and by how much.
function extensions(rows) {
  const ends = rows.map((r) => r.end).filter((e) => e > 0);
  let count = 0;
  for (let k = 1; k < ends.length; k++) if (ends[k] - ends[k - 1] > 30e3) count++;
  const planned = ends.length ? ends[0] : NaN;
  const final = ends.length ? ends[ends.length - 1] : NaN;
  return { count, planned, extraMin: count && final > planned ? Math.round((final - planned) / MIN) : 0 };
}

// Equal time slices from `from` to `to`, the price at the end of each (step line, like Buyee's chart).
function bars(rows, from, to, n = 28) {
  const out = [];
  if (!(to > from) || !rows.length) return out;
  for (let k = 1; k <= n; k++) {
    const at = from + ((to - from) * k) / n;
    out.push({ at, price: priceAt(rows, at) });
  }
  return out;
}

function computeMetrics({ item, history, t }) {
  const now = typeof t === 'number' ? t : ms(t);
  const ended = item.status === 'ended';
  const rows = series(item, history, now);
  const addedAt = Math.min(ms(item.created) || Infinity, rows.length ? rows[0].t : Infinity);
  if (!rows.length || !isFinite(addedAt)) return null;
  const endAt = ended ? Math.min(ms(item.end_time) || now, now) : now;
  const first = rows[0].price || Number(item.start_price) || 0;
  const current = rows[rows.length - 1].price;
  const ext = extensions(rows);
  const span = bars(rows, addedAt, endAt);
  return {
    addedAt,
    endAt,
    sinceAdded: change(first, current),
    lastHour: change(priceAt(rows, now - HOUR), current),
    last20: ended ? change(priceAt(rows, endAt - 20 * MIN), current) : null,
    watchingMs: endAt - addedAt,
    bids: Number(item.bids) || 0,
    extensions: ext,
    // Share of the whole rise that came in the last 20 minutes (ended auctions).
    lateShare: ended && current > first ? Math.round(((current - priceAt(rows, endAt - 20 * MIN)) / (current - first)) * 100) : null,
    bars: span.map((b) => ({ ...b, extended: ext.count > 0 && b.at > ext.planned })),
    points: rows.length,
  };
}

// "3 h 23 min", "2 d 4 h", "45 min"
function duration(msLeft) {
  const m = Math.max(0, Math.round(msLeft / MIN));
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  const d = Math.floor(h / 24);
  return d + ' d' + (h % 24 ? ' ' + (h % 24) + ' h' : '');
}

module.exports = { computeMetrics, series, priceAt, extensions, bars, duration };
