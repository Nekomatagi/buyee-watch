'use strict';
// Yen → baht, the way Buyee shows it (v0.7.44).
// Buyee sets its own rate once a day (11:00–12:00 Japan time) and does not publish how.
// The extension sees Buyee's own "7,000 YEN (1,566.81฿)" on pages the customer already has open
// and sends the rate here. The server itself never reads Buyee.
// Until the first report (or if none for 36 hours): the market rate + the last markup we learned
// from Buyee (5.8% at the start, set by BUYEE_FX_MARKUP).

const fs = require('node:fs');
const path = require('node:path');
const { verifyUser } = require('./profiles');

const NO_LOG = { info() {}, warn() {}, error() {} };
const MARKET_TTL = 12 * 3600e3;
const FRESH_MS = 36 * 3600e3;

// Buyee's rate from one shown price pair, e.g. 7,000 yen = 1,566.81 baht → 0.223830.
function rateFromPair(yen, baht) {
  const y = Number(yen), b = Number(baht);
  if (!(y >= 1000) || !(b > 0)) return null;
  return Math.round((b / y) * 1e6) / 1e6;
}

function createFx({ dataDir, pbUrl, markupPct = 5.8, fetchImpl = fetch, now = () => Date.now(), logger = NO_LOG } = {}) {
  const file = path.join(dataDir, 'buyee-rate.json');
  let market = { rate: null, at: 0 };
  let saved = load();

  function load() {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  }

  async function marketRate() {
    if (market.rate && now() - market.at < MARKET_TTL) return market.rate;
    const res = await fetchImpl('https://open.er-api.com/v6/latest/JPY', { signal: AbortSignal.timeout(15000) });
    const r = Number((await res.json()).rates.THB);
    if (!(r > 0)) throw new Error('No THB rate');
    market = { rate: r, at: now() };
    return r;
  }

  const fresh = () => saved && saved.rate > 0 && now() - Date.parse(saved.at) < FRESH_MS;
  const markup = () => (saved && Number.isFinite(saved.markupPct) ? saved.markupPct : markupPct);

  // The rate every baht price uses: emails, digests, console, archive.
  async function rate() {
    if (fresh()) return saved.rate;
    return Math.round((await marketRate()) * (1 + markup() / 100) * 1e6) / 1e6;
  }

  // For the console footer: where today's rate comes from.
  async function info() {
    const r = await rate().catch(() => null);
    return fresh() ? { rate: r, source: 'buyee', at: saved.at, markupPct: saved.markupPct } : { rate: r, source: 'estimate', markupPct: markup() };
  }

  // From the extension: one price pair Buyee showed. Signed-in customers only.
  async function report({ token, yen, baht }) {
    await verifyUser({ token, pbUrl, fetchImpl });
    const r = rateFromPair(yen, baht);
    if (!r) throw Object.assign(new Error('Need a price of at least ¥1,000 with its baht'), { status: 400 });
    const m = await marketRate().catch(() => null);
    // A wrong page or a typo must not change every price: stay within 15% of the market rate.
    if (m && Math.abs(r / m - 1) > 0.15) throw Object.assign(new Error('Rate too far from the market'), { status: 400 });
    if (fresh() && saved.rate === r) return { ok: true, rate: r, changed: false };
    saved = { rate: r, at: new Date(now()).toISOString(), markupPct: m ? Math.round((r / m - 1) * 1000) / 10 : markup(), yen: Number(yen), baht: Number(baht) };
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saved));
    logger.info('fx.buyee', { rate: r, markupPct: saved.markupPct });
    return { ok: true, rate: r, changed: true };
  }

  return { rate, info, report, marketRate };
}

module.exports = { createFx, rateFromPair };
