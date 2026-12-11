'use strict';
// Your bids (v0.7.58, Sprint 3 story 1) and the console's look-only "View as this user".
const test = require('node:test');
const assert = require('node:assert');
const { createBids, bidState, needsSnipeWarning, auctionFrom } = require('../node-red/data/lib/bids');
const { createHome, signFor, viewSignFor } = require('../node-red/data/lib/home');
const { buildEmail } = require('../node-red/data/lib/mail');
const alerts = require('../node-red/data/lib/alerts');

const U = 'user00000000001';
const T0 = Date.parse('2026-12-14T10:00:00Z');

test('bids: auction IDs from Buyee links, Yahoo links and bare IDs', () => {
  assert.equal(auctionFrom('https://buyee.jp/item/jdirectitems/auction/k1255119019?_=abc'), 'k1255119019');
  assert.equal(auctionFrom('https://buyee.jp/item/jdirectitems/auction/1255551781'), '1255551781');
  assert.equal(auctionFrom('https://page.auctions.yahoo.co.jp/jp/auction/o1255743858'), 'o1255743858');
  assert.equal(auctionFrom(' J1255737409 '), 'j1255737409');
  assert.equal(auctionFrom('hello'), '');
});

test('bids: plain words for a normal bid, live and ended', () => {
  const item = { bid_kind: 'bid', bid_max: 1500, status: 'running', price: 1200, bids: 2, end_time: '2026-12-15 12:00:00.000Z' };
  assert.equal(bidState({ ...item, status: 'new', end_time: '' }, T0).st, 'new', 'not read yet: no guess');
  assert.equal(bidState(item, T0).st, 'leading');
  assert.match(bidState(item, T0).say, /¥300 room/);
  assert.equal(bidState({ ...item, price: 1500 }, T0).st, 'atmax');
  assert.equal(bidState({ ...item, price: 1600 }, T0).st, 'outbid');
  assert.equal(bidState({ ...item, status: 'ended', final_price: 1400 }, T0).st, 'won');
  assert.equal(bidState({ ...item, status: 'ended', final_price: 2100 }, T0).st, 'lost');
  assert.equal(bidState({ status: 'running', price: 1 }, T0), null, 'no bid, no state');
});

test('bids: a sniper bid waits, is at risk when the price passes the max, and counts as sent after its time', () => {
  const at = '2026-12-14 15:07:00.000Z';
  const item = { bid_kind: 'snipe', bid_max: 2200, bid_at: at, status: 'running', price: 1000, bids: 3, end_time: '2026-12-14 15:12:00.000Z' };
  assert.equal(bidState(item, T0).st, 'waiting');
  assert.equal(bidState({ ...item, price: 2200 }, T0).st, 'cancel');
  assert.equal(bidState(item, Date.parse('2026-12-14T15:08:00Z')).st, 'sent');
  assert.equal(bidState({ ...item, status: 'ended', final_price: 2000 }, T0).st, 'won');
  assert.equal(bidState({ ...item, status: 'ended', final_price: 2500, bid_warned: '2200' }, T0).st, 'lost');
});

test('bids: the snipe warning goes out once per max, only before the snipe time', () => {
  const item = { bid_kind: 'snipe', bid_max: 2200, bid_at: '2026-12-14 15:07:00.000Z', bid_warned: '' };
  assert.equal(needsSnipeWarning(item, { status: 'running', price: 2100 }, T0), false, 'still under the max');
  assert.equal(needsSnipeWarning(item, { status: 'running', price: 2200 }, T0), true);
  assert.equal(needsSnipeWarning({ ...item, bid_warned: '2200' }, { status: 'running', price: 2600 }, T0), false, 'already warned');
  assert.equal(needsSnipeWarning({ ...item, bid_warned: '2200', bid_max: 3000 }, { status: 'running', price: 3100 }, T0), true, 'raised max = new warning');
  assert.equal(needsSnipeWarning(item, { status: 'running', price: 2600 }, Date.parse('2026-12-14T15:10:00Z')), false, 'snipe already fired');
  assert.equal(needsSnipeWarning({ ...item, bid_kind: 'bid' }, { status: 'running', price: 2600 }, T0), false, 'Buyee emails outbid for normal bids itself');
  assert.ok(alerts.allows('low', 'snipe') && alerts.allows('normal', 'snipe') && alerts.allows('high', 'snipe'), 'every priority gets it');
});

test('bids: the snipe email says what happens and what to do', () => {
  const m = buildEmail('snipe', { auction_id: '1255551781', title_en: 'Sony Walkman WM-150', price: 2300, bids: 5, bid_max: 2200, end_time: '2026-12-14T15:12:00Z', status: 'running' }, { now: T0 });
  assert.match(m.subject, /Snipe at risk/);
  assert.match(m.html, /at or over your sniper max ¥2,200/);
  assert.match(m.html, /Buyee cancels a sniper bid/);
});

function fakePb(items = []) {
  const made = [];
  const updates = [];
  return {
    made,
    updates,
    items,
    list: async (col, { filter = '' } = {}) => {
      if (col !== 'items') return col === 'users' ? [{ id: U, name: 'Krit Example', email: 'k@example.com' }] : [];
      const owner = (/owner = "([a-z0-9]+)"/.exec(filter) || [])[1];
      const auction = (/auction_id = "([a-z0-9]+)"/.exec(filter) || [])[1];
      const id = (/(?:^|[^_])id = "([a-z0-9]+)"/.exec(filter) || [])[1];
      return items.filter((i) => (!owner || i.owner === owner) && (!auction || i.auction_id === auction) && (!id || i.id === id));
    },
    create: async (col, data) => {
      const rec = { id: 'new000000000001', ...data };
      made.push(rec);
      items.push(rec);
      return rec;
    },
    update: async (col, id, data) => {
      updates.push({ id, data });
      Object.assign(items.find((i) => i.id === id) || {}, data);
      return { id, ...data };
    },
  };
}

test('bids: set creates the item when you do not watch it yet, and raises Low to Normal', async () => {
  const pb = fakePb([{ id: 'item00000000001', owner: U, auction_id: 'k1255119019', priority: 'low' }]);
  const bids = createBids({ pb, now: () => new Date(T0) });
  const a = await bids.set(U, { link: 'https://buyee.jp/item/jdirectitems/auction/k1255119019', kind: 'bid', max: '1,400' });
  assert.equal(a.id, 'item00000000001');
  assert.equal(pb.updates[0].data.bid_max, 1400);
  assert.equal(pb.updates[0].data.priority, 'normal');
  const b = await bids.set(U, { link: '1255551781', kind: 'snipe', max: 2200, at: '2026-12-14T22:07:00+07:00' });
  assert.equal(pb.made[0].auction_id, '1255551781');
  assert.equal(pb.made[0].bid_at, '2026-12-14T15:07:00.000Z');
  assert.equal(pb.made[0].status, 'new');
  assert.equal(b.kind, 'snipe');
  await assert.rejects(bids.set(U, { link: 'nothing', max: 100 }), (e) => e.status === 400);
  await assert.rejects(bids.set(U, { link: 'k1255119019', kind: 'snipe', max: 100 }), /snipe/);
  await bids.clear(U, 'item00000000001');
  assert.equal(pb.items[0].bid_kind, '');
  await assert.rejects(bids.clear('user00000000002', 'item00000000001'), (e) => e.status === 404, "not someone else's");
});

test('home: the console view link can look but never change anything', async () => {
  const secret = 'x'.repeat(64);
  const pb = fakePb([{ id: 'item00000000001', owner: U, auction_id: 'k1255119019', status: 'running', price: 1200, bids: 2, bid_kind: 'bid', bid_max: 1400, end_time: '2026-12-15 12:00:00.000Z' }]);
  const home = createHome({ pb, secret, now: () => new Date(T0) });
  const link = home.viewLink('https://pc.example.ts.net', U);
  assert.match(link, /\/home\?u=user00000000001&v=[a-f0-9]{32}$/);
  const view = { u: U, v: viewSignFor(secret, U) };
  const d = await home.data(view);
  assert.equal(d.view, true);
  assert.equal(d.items[0].bid.st, 'leading');
  await assert.rejects(home.setBid(view, { link: 'k1255119019', max: 2000 }), (e) => e.status === 403);
  await assert.rejects(home.setPriority(view, { i: 'item00000000001', p: 'high' }), (e) => e.status === 403);
  await assert.rejects(home.data({ u: U, v: signFor(secret, U) }), (e) => e.status === 403, 'the own-link signature is not a view signature');
  const own = await home.data({ u: U, s: signFor(secret, U) });
  assert.equal(own.view, false);
  const r = await home.setBid({ u: U, s: signFor(secret, U) }, { link: 'k1255119019', kind: 'bid', max: 2000 });
  assert.equal(r.max, 2000);
});

test('home: a real 180 px icon for Add to Home Screen, and the page asks for app mode', () => {
  const home = createHome({ pb: fakePb(), secret: 'x'.repeat(64) });
  const png = home.touchIcon();
  assert.equal(png.slice(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 180);
  const html = home.page();
  assert.match(html, /apple-touch-icon" href="\/home\/icon.png"/);
  assert.match(html, /apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /apple-mobile-web-app-title" content="Buyee Watch"/);
});
