'use strict';
// A pretend Yahoo Auctions, started from real Buyee samples (a test set in tools/sim/sets/).
// Each auction moves on its own fixed time grid (60 s, then 5 s in the last 10 minutes),
// so its story is the same no matter how often the server reads it.
//
// Bids are quiet early, busier in the last hour, and rush in the last minutes (sniping).
// A bid in the last 5 minutes moves the end 5 minutes later (Yahoo auto-extend).

const { makeRng, hash } = require('./rng');

const MIN = 60e3;
const FAR_STEP = 60e3;
const NEAR_STEP = 5e3;

// Yahoo's minimum raise for a bid at this price (yen).
function increment(price) {
  if (price < 1000) return 10;
  if (price < 5000) return 100;
  if (price < 10000) return 250;
  if (price < 50000) return 500;
  return 1000;
}

// How busy bidding is with m minutes left (1 = normal).
const shape = (m) => 1 + 12 * Math.exp(-m / 60) + 40 * Math.exp(-m / 4);
// The area under shape() over the last L minutes.
const area = (L) => L + 720 * (1 - Math.exp(-L / 60)) + 160 * (1 - Math.exp(-L / 4));

function createMarket({ samples, start, seed = 1 }) {
  const byId = new Map();
  for (const s of samples.searches) {
    for (const [id, price, bids, leftMin] of s.auctions) if (!byId.has(id)) byId.set(id, { id, price, bids, leftMin, label: s.label, capturedAt: Date.parse(s.capturedAt) });
  }
  const live = new Map();
  const startMs = typeof start === 'number' ? start : Date.parse(start);

  function create(id) {
    const s = byId.get(id);
    if (!s) throw new Error('Unknown auction ' + id);
    const r = makeRng(hash(id) ^ seed);
    // Buyee shows "3 hours" or "2 days", so spread the real end inside that range.
    const jitter = s.leftMin < 60 ? 0 : s.leftMin < 1440 ? r.int(0, 59) : r.int(0, 1439);
    const end = s.capturedAt + (s.leftMin + jitter) * MIN;
    const leftAtStart = Math.max(1, (end - startMs) / MIN);
    let target;
    if (s.bids === 0) target = r.chance(0.55) ? 0.15 : 1 + r.next() * 3;
    else target = s.bids * (0.25 + 0.75 * r.next()) + r.next() * 3;
    const a = {
      id,
      label: s.label,
      r,
      price: s.price,
      startPrice: s.bids === 0 ? s.price : Math.max(1, Math.round(s.price * (0.05 + 0.5 * r.next()))),
      bids: s.bids,
      end,
      firstEnd: end,
      rate: target / area(leftAtStart), // bids per "normal" minute
      autoExtend: r.chance(0.9),
      removedAt: r.chance(0.01) ? startMs + r.next() * Math.max(0, end - startMs) : Infinity,
      extensions: 0,
      simT: startMs,
    };
    live.set(id, a);
    return a;
  }

  const get = (id) => live.get(id) || create(id);

  // Move the auction's story forward to time t (never backwards).
  function advance(a, t) {
    while (a.simT < a.end && a.simT < t) {
      const left = a.end - a.simT;
      const step = left <= 10 * MIN ? NEAR_STEP : FAR_STEP;
      if (a.simT + step > t) break;
      const n = a.r.poisson(a.rate * shape((left - step / 2) / MIN) * (step / MIN));
      for (let i = 0; i < n; i++) {
        if (a.bids > 0) a.price += increment(a.price) * (1 + Math.floor(a.r.next() * 3));
        a.bids++;
      }
      a.simT += step;
      if (n > 0 && a.autoExtend && a.end - a.simT <= 5 * MIN && a.end - a.simT >= 0) {
        a.end += 5 * MIN;
        a.extensions++;
      }
    }
  }

  // Play the story up to time t. An auto-extend can move the end again, so keep going
  // until the end is really behind t (or still ahead of it).
  function settle(a, t) {
    advance(a, Math.min(t, a.end));
    while (t >= a.end && a.simT < a.end) advance(a, a.end);
  }

  // What Yahoo's page shows at time t, in the shape yahoo.fetchItem returns.
  function page(id, t) {
    const a = get(id);
    if (t >= a.removedAt) return { removed: true };
    settle(a, t);
    const ended = t >= a.end;
    return {
      title: a.label + ' (sim ' + id + ')',
      price: a.price,
      startPrice: a.startPrice,
      bids: a.bids,
      endTime: new Date(a.end).toISOString(),
      status: ended ? 'ended' : 'running',
      autoExtend: a.autoExtend,
      condition: '中古',
      imageUrl: '',
      imageUrls: [],
    };
  }

  // The real result, for checking the server's numbers afterwards.
  function truth(id, t) {
    const a = get(id);
    settle(a, t);
    return { price: a.price, bids: a.bids, end: a.end, ended: t >= a.end, removed: t >= a.removedAt, extensions: a.extensions, autoExtend: a.autoExtend, firstEnd: a.firstEnd };
  }

  return { page, truth, ids: [...byId.keys()], info: (id) => byId.get(id) };
}

module.exports = { createMarket, increment };
