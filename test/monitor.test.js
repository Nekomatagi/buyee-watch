'use strict';
// Customer monitor (v0.7.7): the summary behind http://127.0.0.1:1880/monitor
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMonitor, summarize, createEventTail } = require('../node-red/data/lib/monitor');

const T = Date.parse('2026-12-02T06:00:00Z');
const H = 3600e3;
const iso = (ms) => new Date(ms).toISOString();

const users = [
  { id: 'u1', email: 'mai.shop@example.com', name: 'Mai', created: '2026-12-01T03:00:00Z' },
  { id: 'u2', email: 'ton.toys@example.com', name: '', created: '2026-12-02T05:30:00Z' },
];
const item = (o) => ({ status: 'running', alert_1h: true, alert_5m: true, alert_jump: true, price: 1000, bids: 1, end_time: iso(T + 5 * H), created: iso(T - H), ...o });
const items = [
  item({ id: 'a', owner: 'u1', auction_id: 'x1', title_en: 'Old Coach bag', end_time: iso(T + 2 * H) }),
  item({ id: 'b', owner: 'u1', auction_id: 's1', title_en: 'Sanrio tote', end_time: iso(T + 30 * H) }),
  item({ id: 'c', owner: 'u2', auction_id: 's1', title_en: 'Sanrio tote', end_time: iso(T + 30 * H), alert_1h: false, alert_5m: false, alert_jump: false }),
  item({ id: 'd', owner: 'u2', auction_id: 'x2', status: 'ended', end_time: iso(T - 2 * H) }),
  item({ id: 'e', owner: '', auction_id: 'x3', title_ja: '古いアイテム' }),
];
const events = [
  { t: iso(T - 3 * H), lvl: 'info', ev: 'item.added', auction: 'x1', owner: 'u1' },
  { t: iso(T - 2 * H), lvl: 'info', ev: 'email.sent', kind: '1h', auction: 'x1', owner: 'u1' },
  { t: iso(T - H), lvl: 'info', ev: 'email.sent', kind: 'jump', auction: 'x3', owner: '' },
  { t: iso(T - H), lvl: 'error', ev: 'job.crash' },
  { t: iso(T - 30 * 60e3), lvl: 'info', ev: 'item.ended', auction: 'x2', final_price: 4200 },
];

test('monitor: one card per customer, emails masked, counts right', () => {
  const s = summarize({ users, items, events, stats: { reads: 12 }, storage: {}, version: '0.7.7', uptimeSec: 60, t: T });
  assert.equal(s.customers.length, 2); // items from before sign-in are a note, not a customer
  const [mai, ton] = s.customers;
  const old = s.orphans;
  assert.equal(mai.name, 'Mai');
  assert.equal(mai.email, 'm***@example.com');
  assert.equal(ton.name, 't***@example.com'); // no Google name: masked email
  assert.ok(!JSON.stringify(s).includes('mai.shop@'));
  assert.equal(mai.watching, 2);
  assert.equal(mai.emails24h, 1);
  assert.equal(mai.shared, 1);
  assert.equal(ton.shared, 0); // Ton's copy of the shared item has alerts off
  assert.equal(mai.next.auction, 'x1');
  assert.equal(ton.watching, 0);
  assert.equal(ton.alertsOff, 1);
  assert.equal(ton.ended7d, 1);
  assert.equal(old.name, 'No owner');
  assert.equal(old.watching, 1);
  assert.equal(s.totals.customers, 2);
  assert.equal(s.totals.emails24h, 2);
  assert.equal(s.totals.errors24h, 1);
});

test('monitor: shared auctions list every customer, alerts on or off', () => {
  const s = summarize({ users, items, events: [], t: T });
  assert.equal(s.shared.length, 1);
  assert.equal(s.shared[0].auction, 's1');
  assert.deepEqual(s.shared[0].owners, [{ name: 'Mai', alerts: true }, { name: 't***@example.com', alerts: false }]);
  assert.equal(s.totals.shared, 1);
});

test('monitor: ending next is one row per auction, soonest first, only with alerts on', () => {
  const s = summarize({ users, items, events: [], t: T });
  assert.deepEqual(s.endingNext.map((e) => e.auction), ['x1', 'x3', 's1']);
  const tote = s.endingNext.find((e) => e.auction === 's1');
  assert.deepEqual(tote.owners, ['Mai']); // Ton's alerts are off
});

test('monitor: activity is newest first and names the customer', () => {
  const s = summarize({ users, items, events, t: T });
  assert.deepEqual(s.feed.map((f) => f.ev), ['item.ended', 'email.sent', 'email.sent', 'item.added']);
  assert.equal(s.feed[0].who, 't***@example.com');
  assert.equal(s.feed[0].price, 4200);
  assert.equal(s.feed[2].who, 'Mai');
});

test('monitor: reads the last 24 hours of the log, across the UTC day change, only new lines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-'));
  const t = Date.parse('2026-12-02T03:00:00Z');
  const line = (o) => JSON.stringify(o) + '\n';
  fs.writeFileSync(path.join(dir, '2026-12-01.jsonl'), line({ t: '2026-12-01T02:00:00Z', lvl: 'info', ev: 'item.added' }) + line({ t: '2026-12-01T20:00:00Z', lvl: 'info', ev: 'item.added', auction: 'y' }));
  const today = path.join(dir, '2026-12-02.jsonl');
  fs.writeFileSync(today, line({ t: '2026-12-02T01:00:00Z', lvl: 'info', ev: 'email.sent', auction: 't' }) + 'not json\n' + line({ t: '2026-12-02T01:00:00Z', lvl: 'info', ev: 'reads.daily' }));
  const tail = createEventTail(dir);
  assert.deepEqual(tail(t).map((e) => e.auction), ['y', 't']); // too old and unneeded events are dropped
  // A half-written line (with a Thai character cut in two) waits for the rest.
  const half = Buffer.from(line({ t: '2026-12-02T02:00:00Z', lvl: 'info', ev: 'item.added', title: 'ไทย' }));
  fs.appendFileSync(today, half.subarray(0, half.length - 8));
  assert.equal(tail(t).length, 2);
  fs.appendFileSync(today, half.subarray(half.length - 8));
  const got = tail(t);
  assert.equal(got.length, 3);
  assert.equal(got[2].title, 'ไทย');
  // 18 hours later the line from yesterday 20:00 is more than 24 hours old.
  assert.equal(tail(t + 18 * H).length, 2);
});

test('monitor: emails from before v0.7.7 are matched to a customer by auction or masked address', () => {
  const s = summarize({
    users,
    items,
    events: [
      { t: iso(T - H), ev: 'email.sent', auction: 'x1', to: 'm***@example.com' }, // only Mai watches x1
      { t: iso(T - H), ev: 'email.sent', auction: 'gone', to: 't***@example.com' }, // unknown auction: by address
      { t: iso(T - H), ev: 'email.sent', auction: 's1', to: 'server Gmail' }, // shared auction, no address: not counted
    ],
    t: T,
  });
  assert.equal(s.customers[0].emails24h, 1);
  assert.equal(s.customers[1].emails24h, 1);
  assert.equal(s.totals.emails24h, 3);
});

test('monitor: data() asks the database and adds storage; page() serves the HTML', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-'));
  fs.writeFileSync(path.join(dir, 'x.bin'), Buffer.alloc(2048));
  const asked = [];
  const pb = { list: async (c, o) => (asked.push({ c, ...o }), c === 'users' ? users : items) };
  const m = createMonitor({ pb, jobs: { stats: () => ({ reads: 5 }) }, fx: async () => 0.2116, logDir: dir, dataDir: dir, version: '0.7.7', now: () => new Date(T), uptime: () => 90 });
  const d = await m.data();
  assert.equal(d.rate, 0.2116); // for the baht / yen toggle
  // Only live items and the last 7 days, only the fields shown; a second call within 15 s uses the cache.
  assert.match(asked[1].filter, /end_time >= "2026-11-25 06:00:00.000Z"/);
  assert.ok(!asked[1].fields.includes('summary_en'));
  await m.data();
  assert.equal(asked.length, 2);
  assert.equal(d.version, '0.7.7');
  assert.equal(d.today.reads, 5);
  assert.equal(d.uptimeSec, 90);
  assert.ok(d.storage.dataMB >= 0);
  assert.ok(d.storage.freeGB > 0);
  assert.match(m.page(), /<title>Buyee Watch · Customers<\/title>/);
});

test('monitor: one customer\'s items load on demand; a bad id is refused', async () => {
  const asked = [];
  const pb = { list: async (c, o) => (c === 'items' ? (asked.push(o), items.filter((i) => i.owner === 'u1')) : [{ id: 'abcdefghij12345', priority: 'high' }]) };
  const m = createMonitor({ pb, now: () => new Date(T) });
  const r = await m.customer('abcdefghij12345');
  assert.match(asked[0].filter, /^owner = "abcdefghij12345" && \(status != "ended" \|\| end_time >= "2026-11-25/);
  assert.deepEqual(r.items.map((i) => i.auction), ['x1', 's1']);
  assert.equal(r.items[0].alerts, true);
  assert.equal(r.items[0].prio, 'high', "the customer's default priority (v0.7.21)");
  await m.customer('none');
  assert.match(asked[1].filter, /^owner = "" /);
  await assert.rejects(m.customer('x" || owner != "'), /Unknown customer/);
});

test('monitor: two accounts with the same Google name are told apart', () => {
  const twins = [
    { id: 'a', email: 'shop.main@example.com', name: 'Sam S', created: '' },
    { id: 'b', email: 'kim.k@example.com', name: 'Sam S', created: '' },
  ];
  const s = summarize({ users: twins, items: [], events: [{ t: iso(T - H), lvl: 'error', ev: 'job.crash' }], t: T });
  assert.deepEqual(s.customers.map((c) => c.name), ['Sam S · s***', 'Sam S · k***']);
  assert.equal(s.totals.lastError, iso(T - H));
});

test('monitor: blue priority buttons save one item (v0.7.21)', async () => {
  const updates = [];
  const m = createMonitor({ pb: { list: async () => [], update: async (c, id, d) => updates.push({ c, id, d }) }, now: () => new Date(T) });
  assert.deepEqual(await m.setPriority('abcdefghij12345', 'high'), { ok: true, id: 'abcdefghij12345', prio: 'high' });
  assert.deepEqual(updates[0], { c: 'items', id: 'abcdefghij12345', d: { priority: 'high', alert_1h: true, alert_5m: true, alert_jump: true } });
  await assert.rejects(m.setPriority('abcdefghij12345', 'all'), /Unknown/);
  await assert.rejects(m.setPriority('x" || 1', 'high'), /Unknown/);
});
