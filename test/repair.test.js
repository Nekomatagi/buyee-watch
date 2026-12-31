'use strict';
// Wrong final prices are corrected (v0.7.68): repair opens the items, the normal scheduler reads them again,
// the archive swaps only those lines and keeps the old ones.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createArchive } = require('../node-red/data/lib/archive');
const { createJobs } = require('../node-red/data/lib/jobs');
const { createRepair, WRONG } = require('../node-red/data/lib/repair');

const M = 60e3;
const okImage = async () => ({ ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
const END = '2026-12-30T12:12:55.000Z';
const old = (id, over = {}) => ({ id: 'r-' + id, auction_id: id, status: 'ended', title_en: 'Red "Obi", kimono', title_ja: '帯', summary_en: 'one\ntwo', summary_ja: 'です\nます', summary_tries: 1, price: 1980, final_price: 1980, start_price: 1980, bids: 1, end_time: END, next_check_at: '', image_url: 'https://img/' + id + '.jpg', owner: 'u1', alert_1h: true, priority: 'high', expand: { owner: { email: 'a@example.com' } }, ...over });

async function rig(rows, page) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-'));
  const clock = { t: Date.parse('2026-12-30T16:33:00Z') };
  const now = () => new Date(clock.t);
  const fx = { rate: null };
  const logs = [];
  const mails = [];
  const add = (ev, d) => logs.push({ ev, ...d });
  const logger = { info: add, warn: add, error: add };
  const net = { image: async () => { throw new TypeError('fetch failed'); } };
  const mk = () => createArchive({ dir, fx: async () => fx.rate, fetchImpl: (...a) => net.image(...a), logger, now });
  let archive = mk();
  // The wrong lines as they are today, between two right ones.
  await archive.record(old('a1', { price: 500, final_price: 500 }), { source: 'final read' });
  for (const r of rows) await archive.record(r, { source: 'last seen' });
  await archive.record(old('z9', { price: 900, final_price: 900 }), { source: 'final read' });
  const file = path.join(dir, 'prices/2026/2026-12.jsonl');
  const before = fs.readFileSync(file, 'utf8');
  const csvBefore = fs.readFileSync(file.replace('.jsonl', '.csv'), 'utf8');
  clock.t = Date.parse('2027-01-02T03:00:00Z');
  net.image = okImage;
  fx.rate = 0.25;
  archive = mk(); // the server restarts with the new version
  const items = rows.map((r) => ({ ...r }));
  const db = { down: 0 };
  const reads = [];
  const pb = {
    list: async (c, o = {}) => {
      if (db.down > 0) { db.down--; throw new Error('PocketBase is down'); }
      if (c !== 'items' || /"error"/.test(o.filter)) return [];
      return items.filter((i) => (/"ended"/.test(o.filter) ? i.status === 'ended' : ['new', 'running'].includes(i.status))).map((i) => JSON.parse(JSON.stringify(i)));
    },
    create: async () => ({}),
    update: async (c, id, d) => Object.assign(items.find((i) => i.id === id), d),
  };
  const jobs = createJobs({
    pb, archive, logger, now, sleep: async () => {},
    readItem: async (id) => {
      reads.push(id);
      const p = page(id, clock.t);
      if (p instanceof Error) throw p;
      return { title: '帯', price: 1980, bids: 0, status: 'running', imageUrl: 'https://img/' + id + '.jpg', imageUrls: [], ...p };
    },
    ai: { translateTitle: async () => 'T', summarizeBoth: async () => ({ en: 'a', ja: 'b' }) },
    mailer: { send: async (m) => mails.push(m) },
  });
  const repair = createRepair({ pb, archive, ids: rows.map((r) => r.auction_id).concat('gone1'), file: path.join(dir, 'done.json'), logger, now, retryMs: 20 });
  const lines = () => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const run = async (ms) => { for (const end = clock.t + ms; clock.t < end; clock.t += 1000) await jobs.tick(); };
  return { dir, file, before, csvBefore, items, reads, logs, mails, repair, archive, lines, run, clock, db, pb };
}

test('repair: sold for more, listed again, and Yahoo error: each ends up right, and nothing else changes', async () => {
  const again = '2027-01-06T12:12:55.000Z';
  let over = false;
  const r = await rig([old('sold1'), old('again1', { bids: 0 }), old('err1')], (id) =>
    id === 'sold1' ? { price: 6200, bids: 9, status: 'ended', endTime: END }
      : id === 'again1' ? (over ? { price: 3000, bids: 2, status: 'ended', endTime: again } : { endTime: again })
        : Object.assign(new Error('Yahoo returned HTTP 500'), { status: 500 }));
  assert.equal(await r.repair.run(), 3);
  assert.equal(await r.repair.run(), 0, 'one time only');
  await r.run(M);
  await r.archive.backfill(r.pb); // a restart in between must not "correct" with the old price
  await r.run(90 * M);

  assert.deepEqual(r.lines().map((l) => l.auction_id), ['a1', 'sold1', 'again1', 'err1', 'z9'], 'same order, no line twice');
  const by = Object.fromEntries(r.lines().map((l) => [l.auction_id, l]));
  assert.deepEqual([by.sold1.final_yen, by.sold1.bids, by.sold1.price_source, by.sold1.image_file], [6200, 9, 'final read', 'images/2026-12/sold1.jpg']);
  assert.deepEqual([by.err1.final_yen, by.err1.price_source, by.err1.image_file], [1980, 'last seen', 'images/2026-12/err1.jpg']);
  assert.equal(r.reads.filter((i) => i === 'err1').length, 5);
  const was = r.before.split('\n');
  const is = fs.readFileSync(r.file, 'utf8').split('\n');
  for (const k of [0, 2, 4]) assert.equal(is[k], was[k], 'line ' + k + ' is the same, letter by letter');
  assert.equal(r.items[1].status, 'running', 'watched again');
  assert.equal(r.items[1].end_time, again);
  assert.equal(r.mails.filter((m) => /Ended/.test(m.subject)).length, 0, 'no late "ended" email');

  // The Excel copy: same columns, the untouched rows are the same.
  const csv = fs.readFileSync(r.file.replace('.jsonl', '.csv'), 'utf8');
  assert.equal(csv.split('\r\n').length, r.csvBefore.split('\r\n').length);
  assert.equal(csv.split('\r\n')[1], r.csvBefore.split('\r\n')[1]);
  assert.match(csv, /,6200,/);
  // The old line and an untouched copy of the file are kept.
  const fixes = fs.readFileSync(path.join(r.dir, 'prices/corrections.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(fixes.find((f) => f.op === 'replacing' && f.auction_id === 'sold1').old.final_yen, 1980);
  assert.equal(fs.readFileSync(r.file + '.before-fix', 'utf8'), r.before);

  // The new round ends in January: the December line goes, the real end is in January's file.
  over = true;
  r.clock.t = Date.parse(again) - 2000;
  await r.run(2 * M + 3000);
  assert.ok(!r.lines().some((l) => l.auction_id === 'again1'));
  const jan = JSON.parse(fs.readFileSync(path.join(r.dir, 'prices/2027/2027-01.jsonl'), 'utf8').trim());
  assert.deepEqual([jan.auction_id, jan.final_yen, jan.price_source], ['again1', 3000, 'final read']);
  assert.equal(fs.readFileSync(path.join(r.dir, 'archived.txt'), 'utf8').split('\n').filter((l) => l === 'again1').length, 1);
});

test('repair: the baht rate of the day stays; an empty one is filled', async () => {
  const r = await rig([old('sold1')], () => ({ price: 6200, bids: 9, status: 'ended', endTime: END }));
  await r.repair.run();
  await r.run(M);
  const l = r.lines()[1];
  assert.deepEqual([l.yen_to_thb, l.final_thb], [0.25, 1550], 'the old line had no rate (offline)');
  r.archive.reopen('sold1');
  const again = await r.archive.record({ ...old('sold1'), final_price: 8000 }, { source: 'final read' });
  assert.deepEqual([again.yen_to_thb, again.final_thb], [0.25, 2000]);
  assert.equal(await r.archive.record({ ...old('sold1'), final_price: 1 }), null, 'closed again after the correction');
});

test('repair: waits for the database, and knows the 12 auctions', async () => {
  assert.equal(new Set(WRONG).size, 12);
  const r = await rig([old('sold1')], () => ({ price: 6200, bids: 9, status: 'ended', endTime: END }));
  r.db.down = 1;
  assert.equal(await r.repair.run(), 0);
  await new Promise((ok) => setTimeout(ok, 60).ref());
  assert.equal(r.items[0].status, 'running');
  assert.ok(r.logs.some((l) => l.ev === 'repair.waiting'));
});
