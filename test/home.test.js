'use strict';
// Home page for each account (v0.7.51, Sprint 2B story 2).
const test = require('node:test');
const assert = require('node:assert');
const { createHome, homeLink, signFor } = require('../node-red/data/lib/home');
const { buildSummary, parseTimes } = require('../node-red/data/lib/summary');

const SECRET = 'x'.repeat(64);
const U = 'user00000000001';
const OTHER = 'user00000000002';
const NOW = new Date('2026-12-08T03:00:00Z');

function fakePb() {
  const updates = [];
  const items = [
    { id: 'item00000000001', owner: U, auction_id: 'a1', status: 'running', priority: '', title_en: 'Canon IXY 650 silver', price: 7000, bids: 3, start_price: 1, end_time: '2026-12-08 12:00:00.000Z', image_url: 'https://auctions.c.yimg.jp/a1.jpg' },
    { id: 'item00000000002', owner: U, auction_id: 'a2', status: 'ended', priority: 'high', title_en: 'Nintendo 3DS LL', price: 9000, final_price: 9000, bids: 12, start_price: 1, end_time: '2026-12-07 13:00:00.000Z', image_url: '' },
    { id: 'item00000000003', owner: OTHER, auction_id: 'a3', status: 'running', title_en: 'Other person item', price: 1, end_time: '2026-12-09 12:00:00.000Z' },
  ];
  return {
    updates,
    list: async (col, { filter = '' } = {}) => {
      if (col === 'users') return filter.includes(U) ? [{ id: U, name: 'Krit Example', email: 'k@example.com', priority: 'normal' }] : [];
      if (col === 'items') {
        const id = /id = "([a-z0-9]+)"/.exec(filter);
        const owner = /owner = "([a-z0-9]+)"/.exec(filter)[1];
        return items.filter((i) => i.owner === owner && (!id || i.id === id[1]));
      }
      return [];
    },
    update: async (col, id, data) => {
      updates.push({ col, id, data });
      return { id, ...data };
    },
  };
}
const archive = {
  list: () => ({ items: [{ auction_id: 'a2', category: 'Game consoles', sold: true, final_yen: 9000, image_file: 'images/2026-12/a2.jpg', price_1d_before: 2000, price_1h_before: 6000, price_5m_before: 8000, late: { steps: 4, h1: { add: 3000, bids: 5 }, m5: { add: 1000, bids: 2 } } }] }),
  image: (m, f) => ({ type: 'image/jpeg', body: Buffer.from(m + '/' + f) }),
};
const worth = {
  similar: async (i) => (i.auction_id === 'a1' ? { q: 'Canon IXY 650', n: 4, yen: { median: 29000, low: 28000, high: 35000 } } : null),
  lookup: async (q) => ({ q, n: 1, items: [{ img: '/monitor/archive/img/2026-12/a9.jpg' }, { img: '' }] }),
};
const good = { u: U, s: signFor(SECRET, U) };

test('home: the signed link is the key; anything else is refused', async () => {
  const home = createHome({ pb: fakePb(), worth, archive, fx: async () => 0.22, secret: SECRET, now: () => NOW });
  assert.match(homeLink('https://pc.example.ts.net', SECRET, U), /^https:\/\/pc\.example\.ts\.net\/home\?u=user00000000001&s=[a-f0-9]{32}$/);
  await assert.rejects(home.data({ u: U, s: '0'.repeat(32) }), (e) => e.status === 403);
  await assert.rejects(home.data({ u: OTHER, s: good.s }), (e) => e.status === 403, "someone else's id with my signature");
  await assert.rejects(home.data({ u: U }), (e) => e.status === 403);
  assert.throws(() => home.image({}, '2026-12', 'a2.jpg'), (e) => e.status === 403);
});

test("home: data has only this person's items, with similar prices, the path and the archive photo", async () => {
  const home = createHome({ pb: fakePb(), worth, archive, fx: async () => 0.22, secret: SECRET, now: () => NOW });
  const d = await home.data(good);
  assert.equal(d.user.first, 'Krit');
  assert.equal(d.user.level, 'normal');
  assert.deepEqual(d.items.map((i) => i.a), ['a1', 'a2'], 'not the other person');
  const live = d.items[0];
  assert.equal(live.s, 'r');
  assert.equal(live.pr, 'normal', "the person's default");
  assert.equal(live.est, 29000);
  assert.equal(live.img, 'https://auctions.c.yimg.jp/a1.jpg');
  const ended = d.items[1];
  assert.equal(ended.s, 'e');
  assert.equal(ended.pr, 'high');
  assert.deepEqual(ended.pt, [2000, 6000, 8000]);
  assert.equal(ended.late.m5.bids, 2);
  assert.equal(ended.img, '/home/img/2026-12/a2.jpg?u=' + U + '&s=' + good.s, 'saved photo through the signed path');
  assert.equal(d.cats[0].c, 'Game consoles');
  assert.equal(d.rate, 0.22);
});

test('home: priority only for own items; lookup photos go through the signed path; the page carries the icon', async () => {
  const pb = fakePb();
  const home = createHome({ pb, worth, archive, secret: SECRET, now: () => NOW });
  assert.deepEqual(await home.setPriority(good, { i: 'item00000000001', p: 'high' }), { ok: true, id: 'item00000000001', p: 'high' });
  assert.equal(pb.updates[0].data.priority, 'high');
  await assert.rejects(home.setPriority(good, { i: 'item00000000003', p: 'high' }), (e) => e.status === 404, 'not mine');
  await assert.rejects(home.setPriority(good, { i: 'item00000000001', p: 'all' }), (e) => e.status === 400);
  assert.equal(pb.updates.length, 1);
  const w = await home.lookup({ ...good, q: 'ixy' });
  assert.equal(w.items[0].img, '/home/img/2026-12/a9.jpg?u=' + U + '&s=' + good.s);
  assert.equal(w.items[1].img, '');
  const html = home.page();
  assert.ok(!html.includes('__APP_ICON__'));
  assert.match(html, /data:image\/png;base64,/);
  assert.equal(home.image(good, '2026-12', 'a2.jpg').type, 'image/jpeg');
});

test('digest: "Open your Home page" button only with a public https address', () => {
  const times = parseTimes('');
  const user = { id: U, name: 'Krit', email: 'k@example.com' };
  const items = [{ id: 'item00000000001', owner: U, auction_id: 'a1', status: 'running', alert_1h: true, alert_5m: true, alert_jump: true, title_en: 'Canon IXY 650', price: 7000, bids: 0, end_time: '2026-12-08T05:00:00Z' }];
  const t = Date.parse('2026-12-08T01:00:00Z');
  const pub = buildSummary({ slot: 'morning', user, items, t, times, linkBase: 'https://pc.example.ts.net', secret: SECRET });
  assert.match(pub.html, /Open your Home page/);
  assert.ok(pub.html.includes(homeLink('https://pc.example.ts.net', SECRET, U).replace(/&/g, '&amp;')));
  const local = buildSummary({ slot: 'morning', user, items, t, times, linkBase: 'http://127.0.0.1:1880', secret: SECRET });
  assert.doesNotMatch(local.html, /Open your Home page/);
});

test('home MASTER (v0.7.53): only the account in data/roles.json sees every account, one row per auction', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'roles-'));
  const pb = fakePb();
  const all = [
    { id: 'item00000000001', owner: U, auction_id: 'a1', status: 'running', title_en: 'Canon IXY 650', price: 7000, bids: 3, end_time: '2026-12-08 12:00:00.000Z' },
    { id: 'item00000000003', owner: OTHER, auction_id: 'a3', status: 'running', priority: 'high', title_en: 'Seiko watch', price: 1, end_time: '2026-12-09 12:00:00.000Z' },
    { id: 'item00000000004', owner: OTHER, auction_id: 'a1', status: 'running', title_en: 'Canon IXY 650', price: 7000, bids: 3, end_time: '2026-12-08 12:00:00.000Z' },
  ];
  pb.list = async (col, { filter = '' } = {}) => {
    if (col === 'users') {
      const us = [{ id: U, name: 'Krit Example', email: 'Boss@Example.com' }, { id: OTHER, name: 'Dea Ca', email: 'd@example.com' }];
      return filter ? us.filter((x) => filter.includes(x.id)) : us;
    }
    const owner = /owner = "([a-z0-9]+)"/.exec(filter);
    const id = /id = "([a-z0-9]+)"/.exec(filter);
    return all.filter((i) => (!owner || i.owner === owner[1]) && (!id || i.id === id[1]));
  };
  const home = createHome({ pb, worth, archive, secret: SECRET, dataDir, now: () => NOW });
  let d = await home.data(good);
  assert.equal(d.user.master, false, 'no roles file: nobody is master');
  assert.deepEqual(d.items.map((i) => i.a), ['a1']);
  fs.writeFileSync(path.join(dataDir, 'roles.json'), JSON.stringify({ master: ['boss@example.com'] }));
  d = await home.data(good);
  assert.equal(d.user.master, true, 'email match, any case');
  assert.deepEqual(d.items.map((i) => i.a).sort(), ['a1', 'a3'], 'a1 once, although 2 accounts watch it');
  const a1 = d.items.find((i) => i.a === 'a1');
  assert.equal(a1.mine, true, 'my own copy wins (my priority buttons)');
  assert.deepEqual(a1.who, [U, OTHER]);
  const a3 = d.items.find((i) => i.a === 'a3');
  assert.equal(a3.mine, false);
  assert.equal(a3.pr, 'high');
  assert.deepEqual(d.accounts.map((a) => [a.first, a.me, a.live]), [['Krit', true, 1], ['Dea', false, 2]]);
  // Same first name on two accounts: the email name tells them apart.
  const sameName = createHome({ pb: { ...pb, list: async (col, o) => (col === 'users' && !o.filter ? [{ id: U, name: 'Krit A', email: 'boss@example.com' }, { id: OTHER, name: 'Krit B', email: 'krit.two@example.com' }] : pb.list(col, o)) }, worth, archive, secret: SECRET, dataDir, now: () => NOW });
  assert.deepEqual((await sameName.data(good)).accounts.map((a) => a.first), ['Krit · boss', 'Krit · krit.two']);
  // Still only own items for priority changes.
  await assert.rejects(home.setPriority(good, { i: 'item00000000003', p: 'low' }), (e) => e.status === 404);
  // The other account is not master: sees only its own.
  const otherQ = { u: OTHER, s: signFor(SECRET, OTHER) };
  d = await home.data(otherQ);
  assert.equal(d.user.master, false);
  assert.ok(d.items.every((i) => i.mine));
});
