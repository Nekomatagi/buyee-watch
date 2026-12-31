'use strict';
// The pretend users (CEO + testers A–J) and one simulated run of the real scheduler (lib/jobs.js).
//
// 1. makeScript(): what everyone does, minute by minute. Random but valid:
//    only running auctions with 10+ minutes left are added, nobody watches the same auction twice,
//    only watched items are removed or have their alerts switched.
// 2. run(): plays the script against the real jobs.js with a fake clock, a fake database and the
//    pretend Yahoo (market.js), and measures what the server did.
//
// mode 'per-item': today's design (one database item per user per auction, each read on its own).
// mode 'shared'  : Sprint 2 story 4 (one read per auction, however many people watch it).

const { createJobs } = require('../../node-red/data/lib/jobs');
const { slowDownError } = require('../../node-red/data/lib/yahoo');
const { createMarket } = require('./market');
const { makeRng } = require('./rng');

const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const TESTERS = 'ABCDEFGHIJ'.split('');
const bangkokHour = (t) => new Date(t + 7 * HOUR).getUTCHours();
const bangkokDay = (t) => new Date(t + 7 * HOUR).toISOString().slice(0, 10);

// How active people are at each Bangkok hour (nights are quiet, evenings busiest).
const activity = (t) => {
  const h = bangkokHour(t);
  return h < 7 ? 0.1 : h < 19 ? 1 : 1.4;
};

function makeScript({ samples, start, days = 3, seed = 20261202, ceoItems = 77, ceoPicks = null }) {
  const startMs = Date.parse(start);
  const endMs = startMs + days * DAY;
  const market = createMarket({ samples, start: startMs, seed });
  const r = makeRng(seed);
  const actions = [];
  const searches = samples.searches;
  const ceoSearches = searches.filter((s) => s.who === 'ceo');

  // Valid to add: still running, not removed, at least 10 minutes left.
  const addable = (id, t) => {
    const x = market.truth(id, t);
    return !x.removed && !x.ended && x.end - t > 10 * MIN;
  };

  const users = [{ id: 'ceo', name: 'CEO', perHour: 0.3, style: 'random', pool: ceoSearches, cap: 200 }];
  const styles = ['ending-soon', 'most-bids', 'cheap', 'random'];
  const levels = [0.12, 0.25, 0.5]; // light, normal, heavy
  for (const L of TESTERS) {
    users.push({
      id: 'tester-' + L.toLowerCase(),
      name: 'Tester ' + L,
      perHour: r.pick(levels),
      style: r.pick(styles),
      pool: r.shuffle(searches).slice(0, 3), // favourite quick presets
      joinAt: startMs + r.int(0, 20) * HOUR + r.int(0, 59) * MIN,
      cap: 40,
    });
  }
  const watching = new Map(users.map((u) => [u.id, new Set()]));

  function pickAuction(u, t, anySearch) {
    const s = anySearch ? r.pick(searches) : r.pick(u.pool);
    const mine = watching.get(u.id);
    const ok = s.auctions.filter(([id]) => !mine.has(id) && addable(id, t));
    if (!ok.length) return null;
    if (u.style === 'ending-soon') return ok.reduce((a, b) => (market.truth(b[0], t).end < market.truth(a[0], t).end ? b : a))[0];
    if (u.style === 'most-bids') return ok.reduce((a, b) => (b[2] > a[2] ? b : a))[0];
    if (u.style === 'cheap') return ok.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
    return r.pick(ok)[0];
  }

  const add = (u, t, id) => {
    watching.get(u.id).add(id);
    actions.push({ t, user: u.id, kind: 'add', auction: id });
  };

  // The CEO's watchlist import at the start: his own picks if the set has them,
  // otherwise 77 auctions at random, spread over his searches.
  const ceo = users[0];
  const order = ceoPicks || r.shuffle(ceoSearches.flatMap((s) => s.auctions.map((a) => a[0])));
  for (const id of order) {
    if (!ceoPicks && watching.get('ceo').size >= ceoItems) break;
    if (!watching.get('ceo').has(id) && addable(id, startMs)) add(ceo, startMs, id);
  }

  // Then, hour by hour, everyone does a few random but valid things.
  for (let h = startMs; h < endMs; h += HOUR) {
    for (const u of users) {
      if (u.joinAt && h + HOUR <= u.joinAt) continue;
      if (!r.chance(Math.min(0.95, u.perHour * activity(h)))) continue;
      let t = Math.max(h, u.joinAt || 0) + r.int(0, 50) * MIN;
      const steps = u.joinAt && !u.joined ? 6 : r.int(1, 4); // a new tester adds a few items on day one
      u.joined = true;
      for (let i = 0; i < steps; i++, t += r.int(1, 3) * MIN) {
        if (t >= endMs) break;
        const mine = watching.get(u.id);
        const running = [...mine].filter((id) => !market.truth(id, t).ended);
        const roll = r.next();
        if (roll < 0.6 || !running.length) {
          if (mine.size >= u.cap) continue;
          const id = pickAuction(u, t, r.chance(0.2));
          if (id) add(u, t, id);
        } else if (roll < 0.78) {
          const id = r.pick([...mine]); // cleaning up: ended or not
          mine.delete(id);
          actions.push({ t, user: u.id, kind: 'remove', auction: id });
        } else {
          const id = r.pick(running);
          actions.push({ t, user: u.id, kind: 'toggle', auction: id, field: r.pick(['alert_1h', 'alert_5m', 'alert_jump']) });
        }
      }
    }
  }
  actions.sort((a, b) => a.t - b.t);
  return { actions, users: users.map(({ id, name, perHour, style }) => ({ id, name, perHour, style })), startMs, endMs };
}

// ---- One run of the real scheduler against the script ----
async function run({ samples, script, mode = 'per-item', seed = 20261202, pageKb = 27, readMs = 600, captcha = null, rules }) {
  const { startMs, endMs, actions } = script;
  const market = createMarket({ samples, start: startMs, seed });
  const clock = { t: startMs };
  const db = { items: new Map(), history: [], updates: 0 };
  const keyOf = new Map(); // per-item: user|auction -> record id; shared: auction -> record id
  const addedAt = new Map();
  const firstReadDelays = [];
  let nextId = 0;

  const pb = {
    list: async (c, { expand } = {}) =>
      [...db[c].values()]
        .filter((i) => i.status === 'new' || i.status === 'running')
        .sort((a, b) => String(a.end_time || '').localeCompare(String(b.end_time || '')))
        .map((i) => {
          const copy = JSON.parse(JSON.stringify(i));
          if (expand && i.owner) copy.expand = { owner: { email: i.owner + '@sim.test' } };
          return copy;
        }),
    create: async (c, d) => (db[c].push(d), d),
    update: async (c, id, d) => {
      const rec = db[c].get(id);
      if (!rec) throw new Error('Item was deleted (404)');
      db.updates++;
      if (rec.status === 'new' && d.status && d.status !== 'new' && addedAt.has(id)) firstReadDelays.push(clock.t - addedAt.get(id));
      Object.assign(rec, d);
      return rec;
    },
  };

  function newRecord(owner, auction, alerts) {
    const id = 'r' + ++nextId;
    db.items.set(id, { id, owner, url: 'https://buyee.jp/item/jdirectitems/auction/' + auction, auction_id: '', status: 'new', ...alerts });
    addedAt.set(id, clock.t);
    return id;
  }

  // Shared mode: one record per auction; its alerts are on if any watcher wants them.
  const watchers = new Map(); // auction -> Map(user -> alerts)
  function sharedAlerts(auction) {
    const out = { alert_1h: false, alert_5m: false, alert_jump: false };
    for (const a of watchers.get(auction).values()) for (const k of Object.keys(out)) out[k] = out[k] || a[k];
    return out;
  }

  // Same as the extension: watching turns all alerts on (again); un-watching on Buyee turns them off
  // but keeps the item, so it is still read to the end and its price history is kept.
  const ON = { alert_1h: true, alert_5m: true, alert_jump: true };
  const OFF = { alert_1h: false, alert_5m: false, alert_jump: false };
  function apply(a) {
    if (mode === 'per-item') {
      const key = a.user + '|' + a.auction;
      const rec = keyOf.has(key) && db.items.get(keyOf.get(key));
      if (a.kind === 'add') {
        if (rec) Object.assign(rec, ON);
        else keyOf.set(key, newRecord(a.user, a.auction, ON));
      } else if (a.kind === 'remove') {
        if (rec) Object.assign(rec, OFF);
      } else if (rec) rec[a.field] = !rec[a.field];
      return;
    }
    // shared: one record per auction; an alert is on if any watcher wants it
    if (!watchers.has(a.auction)) watchers.set(a.auction, new Map());
    const w = watchers.get(a.auction);
    if (a.kind === 'add') w.set(a.user, { ...ON });
    else if (a.kind === 'remove') w.set(a.user, { ...OFF });
    else if (w.has(a.user)) w.get(a.user)[a.field] = !w.get(a.user)[a.field];
    const recId = keyOf.get(a.auction);
    if (recId && db.items.has(recId)) Object.assign(db.items.get(recId), sharedAlerts(a.auction));
    else keyOf.set(a.auction, newRecord('', a.auction, sharedAlerts(a.auction)));
  }

  // Measurements
  const m = { reads: 0, perMinute: new Map(), perHour: new Map(), perDay: new Map(), phase: { over48h: 0, h1to48: 0, lastHour: 0, last5min: 0, afterEnd: 0 }, slowDownErrors: 0 };
  const lastNear = new Map(); // auction -> last read time while in the last 5 minutes
  let worstNearGap = 0;
  const nearGaps = [];
  const bump = (map, k) => map.set(k, (map.get(k) || 0) + 1);

  async function readItem(id) {
    clock.t += readMs; // a page takes a moment to download
    const t = clock.t;
    if (captcha && t >= captcha.from && t < captcha.to) {
      m.slowDownErrors++;
      throw slowDownError('Yahoo showed a CAPTCHA (simulated)', { status: 429 });
    }
    m.reads++;
    bump(m.perMinute, Math.floor(t / MIN));
    bump(m.perHour, Math.floor(t / HOUR));
    bump(m.perDay, bangkokDay(t));
    const p = market.page(id, t);
    if (!p.removed) {
      const left = Date.parse(p.endTime) - t;
      if (left <= 0) m.phase.afterEnd++;
      else if (left <= 5 * MIN) m.phase.last5min++;
      else if (left <= HOUR) m.phase.lastHour++;
      else if (left <= 48 * HOUR) m.phase.h1to48++;
      else m.phase.over48h++;
      // Gaps between reads in the last 5 minutes, for the same end time
      // (an auto-extend moves the end 5 minutes later, which starts a new count).
      if (left > 0 && left <= 5 * MIN) {
        const prev = lastNear.get(id);
        if (prev && prev.end === p.endTime) {
          nearGaps.push(t - prev.t);
          worstNearGap = Math.max(worstNearGap, t - prev.t);
        }
        lastNear.set(id, { t, end: p.endTime });
      }
    }
    return p;
  }

  const emails = {};
  const emailsTo = {};
  const events = { daily: [], slowDowns: 0, fasterAgain: 0, errors: 0 };
  const logger = {
    info(ev, d) {
      if (ev === 'email.sent') {
        emails[d.kind] = (emails[d.kind] || 0) + 1;
        emailsTo[d.to] = (emailsTo[d.to] || 0) + 1;
      } else if (ev === 'reads.daily') events.daily.push(d);
      else if (ev === 'yahoo.faster_again') events.fasterAgain++;
    },
    warn(ev) {
      if (ev === 'yahoo.slow_down') events.slowDowns++;
      if (ev === 'item.error') events.errors++;
    },
    error() {},
  };
  let slowEmails = 0;
  const jobs = createJobs({
    pb,
    readItem,
    ai: { translateTitle: async () => 'Sim item', summarizeBoth: async () => ({ en: 'Line 1\nLine 2', ja: '1行\n2行' }) },
    mailer: { send: async (msg) => { if (/slow down/i.test(msg.subject)) slowEmails++; } },
    sleep: async (ms) => { clock.t += ms; },
    now: () => new Date(clock.t),
    config: { rules },
    logger,
  });

  let ai = 0;
  let peakItems = 0;
  let nextTick = startMs;
  while (nextTick < endMs) {
    if (clock.t < nextTick) clock.t = nextTick;
    while (ai < actions.length && actions[ai].t <= clock.t) apply(actions[ai++]);
    const before = clock.t;
    await jobs.tick();
    // Node-RED calls tick() every second; while a tick is still busy (gaps between reads), calls are skipped.
    nextTick = before + Math.max(1000, Math.ceil((clock.t - before) / 1000) * 1000);
    if (clock.t % HOUR < 1000) peakItems = Math.max(peakItems, [...db.items.values()].filter((i) => i.status === 'new' || i.status === 'running').length);
  }

  // Did the server end up with the right final price?
  let endedChecked = 0;
  let finalRight = 0;
  let missedEnd = 0;
  let extensions = 0;
  const seen = new Set();
  for (const rec of db.items.values()) {
    const id = rec.auction_id;
    if (!id) continue;
    const truth = market.truth(id, endMs);
    if (!seen.has(id)) {
      seen.add(id);
      if (truth.end < endMs) extensions += truth.extensions;
    }
    if (truth.removed || !truth.ended || truth.end > endMs - MIN) continue;
    endedChecked++;
    if (rec.status === 'ended' && rec.final_price === truth.price && rec.bids === truth.bids) finalRight++;
    else if (rec.status !== 'ended') missedEnd++;
  }

  const stats = jobs.stats();
  const days = [...events.daily, { reads: stats.reads, changed: stats.changed, unchanged: stats.unchanged }];
  const sum = (k) => days.reduce((s, d) => s + (d[k] || 0), 0);
  const sorted = (arr) => [...arr].sort((a, b) => a - b);
  const pct = (arr, p) => (arr.length ? sorted(arr)[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))] : 0);
  const max = (map) => Math.max(0, ...map.values());
  return {
    mode,
    simDays: (endMs - startMs) / DAY,
    reads: m.reads,
    readsPerDay: Object.fromEntries(m.perDay),
    peakPerMinute: max(m.perMinute),
    peakPerHour: max(m.perHour),
    phase: m.phase,
    unchangedPct: Math.round((100 * sum('unchanged')) / Math.max(1, sum('reads'))),
    history: db.history.length,
    dbUpdates: db.updates,
    emails,
    emailsTo,
    ceoEmailsPerDay: Math.round(((emailsTo['ceo@sim.test'] || 0) / ((endMs - startMs) / DAY)) * 10) / 10,
    testerEmailsPerDay: Math.round((Object.entries(emailsTo).filter(([k]) => k.startsWith('tester')).reduce((a, [, v]) => a + v, 0) / TESTERS.length / ((endMs - startMs) / DAY)) * 10) / 10,
    slowDownEmails: slowEmails,
    slowDowns: events.slowDowns,
    fasterAgain: events.fasterAgain,
    errors: events.errors,
    captchaHits: m.slowDownErrors,
    firstReadDelaySec: { median: Math.round(pct(firstReadDelays, 50) / 1000), worst: Math.round(Math.max(0, ...firstReadDelays) / 1000) },
    last5MinGapSec: { median: Math.round(pct(nearGaps, 50) / 1000), p95: Math.round(pct(nearGaps, 95) / 1000), worst: Math.round(worstNearGap / 1000) },
    endedChecked,
    finalRight,
    missedEnd,
    extensions,
    peakItems,
    records: nextId,
    bandwidthMb: Math.round((m.reads * pageKb) / 1024),
    pageKb,
  };
}

module.exports = { makeScript, run, TESTERS };
