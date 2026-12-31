'use strict';
// What it's worth (v0.7.49, Sprint 2B story 1).
const test = require('node:test');
const assert = require('node:assert');
const { createWorth, tokens, statsOf } = require('../node-red/data/lib/worth');
const { buildEmail } = require('../node-red/data/lib/mail');

const rec = (id, title_en, final_yen, bids, extra = {}) => ({
  auction_id: id,
  ended_at: '2026-12-0' + ((id.charCodeAt(id.length - 1) % 6) + 1) + 'T12:00:00Z',
  product: title_en,
  keyword: '',
  title_en,
  title_ja: '',
  category: 'Cameras',
  start_yen: 1,
  final_yen,
  bids,
  sold: bids > 0,
  image_file: 'images/2026-12/' + id + '.jpg',
  ...extra,
});

const ROWS = [
  rec('a1', 'Canon IXY 650 Compact Digital Camera Silver', 8000, 20, { keyword: 'Canon IXY 650' }),
  rec('a2', 'CANON IXY650 black, battery included', 10000, 31, { keyword: 'CANON IXY650' }),
  rec('a3', 'Canon IXY 650 with box', 12000, 12, { keyword: 'Canon IXY 650' }),
  rec('a4', 'Canon IXY 650 junk', 3000, 0, { keyword: 'Canon IXY 650' }),
  rec('a5', 'Canon IXY 200 red', 5000, 8, { keyword: 'Canon IXY 200' }),
  rec('a6', 'Panasonic LUMIX DMC-TZ7 12x zoom', 4400, 9, { keyword: 'Panasonic LUMIX DMC-TZ7' }),
  rec('a7', 'Nikon COOLPIX AW100', 6000, 5, { title_ja: 'ニコン クールピクス AW100 防水', keyword: 'Nikon COOLPIX AW100' }),
];
const archive = { list: () => ({ items: ROWS }) };

test('worth: tokens and stats', () => {
  assert.deepEqual(tokens('  Canon  IXY-650 '), ['canon', 'ixy650']);
  assert.deepEqual(tokens('G-Shock'), ['gshock'], 'one word, not g + shock');
  assert.deepEqual(tokens('ニコン'), ['ニコン']);
  const s = statsOf([8000, 10000, 12000, 0], 0.2);
  assert.equal(s.n, 3, 'zero prices are left out');
  assert.deepEqual(s.yen, { median: 10000, low: 8000, high: 12000, min: 8000, max: 12000 });
  assert.equal(s.thb.median, 2000);
  assert.equal(statsOf([], 0.2), null);
});

test('worth: lookup finds the same model however it is written, stats only from sold', async () => {
  const w = createWorth({ archive, fx: async () => 0.22 });
  const d = await w.lookup('canon ixy 650');
  assert.deepEqual(d.items.map((i) => i.auction_id).sort(), ['a1', 'a2', 'a3', 'a4'], '"IXY650" is found too; IXY 200 is not');
  assert.equal(d.sold, 3);
  assert.equal(d.unsold, 1);
  assert.equal(d.stats.yen.median, 10000);
  assert.equal(d.stats.thb.median, 2200);
  assert.equal(d.items.find((i) => i.auction_id === 'a1').img, '/monitor/archive/img/2026-12/a1.jpg');

  assert.equal((await w.lookup('ixy650')).n, 4, 'no space works too');
  assert.equal((await w.lookup('DMC-TZ7')).n, 1, 'model with a dash');
  assert.equal((await w.lookup('dmctz7')).n, 1);
  assert.equal((await w.lookup('クールピクス')).n, 1, 'Japanese words match the Japanese title');
  const broad = await w.lookup('canon');
  assert.equal(broad.n, 5);
  assert.ok(broad.keywords.some((k) => k.k === 'Canon IXY 650' && k.n === 3), 'chips to narrow a broad search');
  assert.equal((await w.lookup('')).n, 0);
  assert.equal((await w.lookup('leica m6')).stats, null);
});

test('worth: similar() for a watched item needs a model number and 2+ sold, and skips the item itself', async () => {
  const w = createWorth({ archive, fx: async () => 0.22 });
  const sim = await w.similar({ auction_id: 'a1', title_en: 'Canon IXY 650 Compact Digital Camera Silver' });
  assert.ok(sim, 'found');
  assert.equal(sim.n, 2, 'a2 + a3 (a1 is the item itself, a4 did not sell)');
  assert.equal(sim.yen.median, 11000);
  assert.equal(await w.similar({ auction_id: 'z', title_en: 'Nikon COOLPIX AW100 waterproof' }), null, 'only 1 sold');
  assert.equal(await w.similar({ auction_id: 'z', title_en: 'Old kimono obi set' }), null, 'no model number: no price claim');
});

test('worth: alert emails show "What it\'s worth" only when there is a similar price', () => {
  const item = { auction_id: 'x1', title_en: 'Canon IXY 650', price: 7000, bids: 3, end_time: '2026-12-08T13:00:00Z', status: 'running' };
  const sim = { q: 'Canon IXY 650', n: 3, yen: { median: 10000, low: 8000, high: 12000, min: 8000, max: 12000 } };
  const withIt = buildEmail('1h', item, { rate: 0.2, similar: sim, now: Date.parse('2026-12-08T12:00:00Z') });
  assert.match(withIt.html, /What it&#39;s worth|What it's worth/);
  assert.match(withIt.html, /Similar sold for ฿2,000/);
  assert.match(withIt.html, /Usual range ฿1,600–฿2,400 · 3 sold · Canon IXY 650/);
  assert.match(withIt.html, /Now below the usual range \(few sales so far\)/);
  const without = buildEmail('1h', item, { rate: 0.2, now: Date.parse('2026-12-08T12:00:00Z') });
  assert.doesNotMatch(without.html, /Similar sold for/);
  const ended = buildEmail('ended', { ...item, status: 'ended', final_price: 9000 }, { rate: 0.2, similar: sim, now: Date.parse('2026-12-08T14:00:00Z') });
  assert.doesNotMatch(ended.html, /Similar sold for/, 'not in the last email');
});

test('searchKeyword (v0.7.55): a title written as a sentence starts at the thing', () => {
  const { searchKeyword } = require('../node-red/data/lib/mail');
  assert.equal(searchKeyword('This is a bundle of four Dragon Ball figures. Goku, Super Saiyan, Gogeta, and Vegeta Set'), 'Dragon Ball figures');
  assert.equal(searchKeyword('Canon IXY 650 Compact Digital Camera'), 'Canon IXY 650');
});
