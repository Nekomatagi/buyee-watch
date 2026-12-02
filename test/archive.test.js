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
