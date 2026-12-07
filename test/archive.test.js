'use strict';
// Long-term price archive (v0.7.24).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createArchive } = require('../node-red/data/lib/archive');

const item = { auction_id: 'x123', title_en: '[Starting at 1 Yen!!] Seiko Mechanical 4R35-03X0 Automatic', title_ja: 'セイコー', price: 30500, final_price: 30500, bids: 46, start_price: 1, end_time: '2026-12-02T12:16:00Z', image_url: 'https://auctions.c.yimg.jp/a.jpg', owner: 'u1', expand: { owner: { email: 'a@example.com' } } };
const okImage = async () => ({ ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });

test('archive: one JSON line + CSV row + small photo, no customer data, never twice', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const a = createArchive({ dir, fx: async () => 0.2117, fetchImpl: okImage });
  const r = await a.record(item);
  assert.equal(r.final_yen, 30500);
  assert.equal(r.final_thb, 6457);
  assert.equal(r.sold, true);
  assert.equal(r.image_file, 'images/2026-12/x123.jpg');
  assert.ok(fs.existsSync(path.join(dir, 'images/2026-12/x123.jpg')));
  const lines = fs.readFileSync(path.join(dir, 'prices/2026/2026-12.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.ok(!/example\.com|u1/.test(lines[0]), 'no owner or email');
  const csv = fs.readFileSync(path.join(dir, 'prices/2026/2026-12.csv'), 'utf8');
  assert.equal(csv.trim().split('\r\n').length, 2);
  assert.equal(await a.record(item), null, 'already archived');
  // Even after a restart (new archive object), not written twice.
  const b = createArchive({ dir, fetchImpl: okImage });
  assert.equal(await b.record(item), null);
});

test('archive: a failed photo download still saves the price', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const a = createArchive({ dir, fetchImpl: async () => ({ ok: false, status: 404 }) });
  const r = await a.record({ ...item, bids: 0 }, { source: 'last seen' });
  assert.equal(r.image_file, '');
  assert.equal(r.sold, false);
  assert.equal(r.price_source, 'last seen');
});

test('archive: backfill adds every ended item once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const a = createArchive({ dir, fetchImpl: okImage });
  const pb = { list: async () => [{ ...item, status: 'ended' }, { ...item, auction_id: 'x9', status: 'ended' }, { ...item, auction_id: 'x8', status: 'running' }] };
  assert.equal(await a.backfill(pb), 2);
  assert.equal(await a.backfill(pb), 0);
});

test('archive: summaries lose "Line 1:" labels; a Japanese "English" summary moves to Japanese; Chinese is dropped', () => {
  const { summaries } = require('../node-red/data/lib/archive');
  assert.deepEqual(summaries({ summary_en: 'Line 1: Works.\nLine 2: No returns.' }), { en: 'Works.\nNo returns.', ja: '' });
  assert.deepEqual(summaries({ summary_en: 'Line 1: 動作未確認です。\nLine 2: 返品不可。' }), { en: '', ja: '動作未確認です。\n返品不可。' });
  assert.deepEqual(summaries({ summary_en: '这是一枚手表' }), { en: '', ja: '' });
});
test('ai: a summary in the wrong language is refused', () => {
  const { rightLanguage } = require('../node-red/data/lib/ai');
  assert.equal(rightLanguage('A Seiko watch.', 'en'), true);
  assert.equal(rightLanguage('腕時計です。', 'en'), false);
  assert.equal(rightLanguage('腕時計です。', 'ja'), true);
  assert.equal(rightLanguage('这是手表', 'ja'), false);
});

test('archive: list for the console (newest first), photos only by safe names, category guess (v0.7.25)', async () => {
  const { guessCategory } = require('../node-red/data/lib/archive');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const a = createArchive({ dir, fetchImpl: okImage, now: () => new Date('2026-12-02T15:00:00Z') });
  await a.record(item);
  await a.record({ ...item, auction_id: 'x124', end_time: '2026-12-02T14:00:00Z', title_en: 'Canon IXY 650 Compact Digital Camera' });
  const l = a.list();
  assert.deepEqual(l.items.map((i) => i.auction_id), ['x124', 'x123']);
  assert.equal(l.items[0].category, 'Cameras');
  assert.equal(typeof l.photoMB, 'number');
  assert.equal(a.image('2026-12', 'x123.jpg').type, 'image/jpeg');
  assert.throws(() => a.image('2026-12', '../archived.txt'), /Unknown photo/);
  assert.throws(() => a.image('..', 'x123.jpg'), /Unknown photo/);
  assert.equal(guessCategory('Daiwa 16 Tri-So 2500LBD reel'), 'Fishing');
  assert.equal(guessCategory('Something else'), 'Other');
});

test('archive: an auction closed early gets its real end time, not the planned one (v0.7.28)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const a = createArchive({ dir, fetchImpl: okImage, now: () => new Date('2026-12-02T16:00:00Z') });
  const r = await a.record({ ...item, auction_id: 'e1', bids: 0, end_time: '2026-12-03T12:30:00Z', last_checked: '2026-12-02T15:10:00Z' });
  assert.equal(r.ended_at, '2026-12-02T15:10:00.000Z');
  assert.equal(r.ended_early, true);
});

test('archive: rows follow the header already in this month\'s CSV', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  fs.mkdirSync(path.join(dir, 'prices/2026'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'prices/2026/2026-12.csv'), '\uFEFFended_at,auction_id,final_yen\r\n');
  const a = createArchive({ dir, fetchImpl: okImage });
  await a.record(item);
  const lines = fs.readFileSync(path.join(dir, 'prices/2026/2026-12.csv'), 'utf8').trim().split('\r\n');
  assert.equal(lines[1], '2026-12-02T12:16:00.000Z,x123,30500');
});

test('price path (v0.7.43): price 1 day, 1 hour and 5 min before the end; side file for old lines', async () => {
  const { pathFrom } = require('../node-red/data/lib/archive');
  const end = '2026-12-03T12:00:00.000Z';
  const h = (iso, price) => ({ checked_at: iso, price });
  const hist = [h('2026-12-01T10:00:00Z', 1), h('2026-12-02T08:00:00Z', 3200), h('2026-12-03T10:30:00Z', 7800), h('2026-12-03T11:50:00Z', 9000), h('2026-12-03T11:59:00Z', 9100)];
  assert.deepEqual(pathFrom(hist, end), { p1d: 3200, p1h: 7800, p5m: 9000 });
  assert.deepEqual(pathFrom([h('2026-12-03T11:58:00Z', 500)], end), null, 'added in the last 5 min: no path');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const a = createArchive({ dir, fetchImpl: okImage, now: () => new Date('2026-12-04T00:00:00Z') });
  await a.record({ ...item, auction_id: 'old1', end_time: end }); // saved without a path (like before v0.7.43)
  await a.record({ ...item, auction_id: 'new1', end_time: end, path: { p1d: 1, p1h: 2, p5m: 3 } });
  const pb = { list: async (c) => (c === 'items' ? [{ id: 'rec000000000001', end_time: end }] : hist) };
  assert.equal(await a.backfillPaths(pb), 1, 'only the old line needs it');
  const byId = Object.fromEntries(a.list().items.map((r) => [r.auction_id, r]));
  assert.equal(byId.old1.price_1h_before, 7800);
  assert.equal(byId.new1.price_1h_before, 2);
  assert.equal(await a.backfillPaths(pb), 0, 'one time');
});

test('archive: bid steps we saw (v0.7.50): change-only, near-end summary, small line, kept beside the price', async () => {
  const { stepsFrom, lateFrom, sparkFrom } = require('../node-red/data/lib/archive');
  const end = '2026-12-03T12:00:00Z';
  const h = (t, price, bids) => ({ checked_at: t, price, bids });
  const hist = [
    h('2026-12-01T08:00:00Z', 1, 0), // more than 2 days before: left out
    h('2026-12-02T12:00:00Z', 3000, 5),
    h('2026-12-02T18:00:00Z', 3000, 5), // no change: left out
    h('2026-12-03T10:30:00Z', 6000, 12),
    h('2026-12-03T11:56:00Z', 7000, 14),
    h('2026-12-03T11:59:30Z', 9000, 19),
    h('2026-12-03T12:00:04Z', 9500, 20), // a last-second bid seen just after the end
  ];
  const st = stepsFrom(hist, end);
  assert.deepEqual(st, [[-86400, 3000, 5], [-5400, 6000, 12], [-240, 7000, 14], [-30, 9000, 19], [0, 9500, 20]]);
  assert.deepEqual(lateFrom(st, 9500, 20), { steps: 5, h1: { add: 3500, bids: 8 }, m5: { add: 3500, bids: 8 } });
  assert.deepEqual(lateFrom(st.slice(2), 9500, 20).h1, null, 'started watching in the last hour: no "last hour" number');
  assert.deepEqual(sparkFrom(st, 9500)[0], [-86400, 3000]);
  assert.equal(stepsFrom([], end), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-'));
  const a = createArchive({ dir, fetchImpl: okImage, now: () => new Date('2026-12-03T13:00:00Z') });
  await a.record({ ...item, auction_id: 's1', end_time: end, final_price: 9500, bids: 20, steps: st });
  assert.ok(fs.existsSync(path.join(dir, 'prices/2026/2026-12.steps.jsonl')), 'side file, the price line is unchanged');
  const line = JSON.parse(fs.readFileSync(path.join(dir, 'prices/2026/2026-12.jsonl'), 'utf8').trim());
  assert.equal(line.steps, undefined);
  const r = a.list().items[0];
  assert.equal(r.late.m5.bids, 8);
  assert.equal(r.spark.length, 5);

  // One-time backfill for older lines, from PocketBase's reads; asks each auction once.
  await a.record({ ...item, auction_id: 's2', end_time: end, final_price: 9500, bids: 20 });
  let asked = 0;
  const pb = { list: async (col) => { asked++; return col === 'items' ? [{ id: 'i2', end_time: end }] : hist; } };
  assert.equal(await a.backfillSteps(pb), 1);
  assert.equal(a.list().items.find((x) => x.auction_id === 's2').late.h1.add, 3500);
  const before = asked;
  assert.equal(await a.backfillSteps(pb), 0, 'one time');
  assert.equal(asked, before);
});
