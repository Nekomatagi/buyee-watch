'use strict';
// Offline (v0.7.68): "fetch failed" says nothing about an auction. Only a real answer from Yahoo may close it.
const test = require('node:test');
const assert = require('node:assert');
const { createJobs } = require('../node-red/data/lib/jobs');
const { noAnswer } = require('../node-red/data/lib/net');

const M = 60e3;
const WAKE = Date.parse('2026-12-31T08:00:00Z');
const gone = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
const http = (n) => Object.assign(new Error('Yahoo returned HTTP ' + n), { status: n });
const row = (id, over = {}) => ({ id: 'r-' + id, auction_id: id, status: 'running', price: 1000, bids: 1, end_time: '2026-12-31T05:00:00.000Z', next_check_at: '', ...over });

function rig(rows, page) {
  const clock = { t: WAKE };
  const items = rows.map((i) => ({ ...i }));
  const out = { items, reads: [], logs: [], kept: [], writes: 0, dbFails: false };
  const add = (ev, d) => out.logs.push({ ev, ...d });
  const jobs = createJobs({
    pb: {
      list: async (c, o = {}) => (c !== 'items' || /"error"/.test(o.filter) ? [] : items.filter((i) => ['new', 'running'].includes(i.status)).map((i) => ({ ...i }))),
      create: async () => ({}),
      update: async (c, id, d) => {
        if (out.dbFails) throw gone();
        out.writes++;
        return Object.assign(items.find((i) => i.id === id), d);
      },
    },
    archive: { record: async (i, o) => out.kept.push({ id: i.auction_id, price: i.final_price, source: o.source }) },
    readItem: async (id) => {
      out.reads.push(id);
      const p = page(id, clock.t - WAKE);
      if (p instanceof Error) throw p;
      return { title: 'テスト', price: 1000, bids: 1, status: 'running', imageUrls: [], ...p };
    },
    ai: { translateTitle: async () => 'Test', summarizeBoth: async () => ({ en: 'a', ja: 'b' }) },
    mailer: { send: async () => {} },
    sleep: async () => {},
    now: () => new Date(clock.t),
    logger: { info: add, warn: add, error: add },
  });
  out.run = async (ms) => { for (const end = clock.t + ms; clock.t < end; clock.t += 1000) await jobs.tick(); };
  out.count = (ev) => out.logs.filter((l) => l.ev === ev).length;
  return out;
}
const final = { price: 7300, bids: 12, status: 'ended', endTime: '2026-12-31T05:00:00.000Z' };

test('PC wakes without internet, the auction is over, internet is back 2 minutes later: the final price comes from Yahoo', async () => {
  const r = rig([row('x1')], (id, ms) => (ms < 2 * M ? gone() : final));
  await r.run(2 * M);
  assert.equal(r.items[0].status, 'running', 'still open while offline');
  assert.equal(r.kept.length, 0);
  await r.run(M + 1000);
  assert.equal(r.items[0].status, 'ended');
  assert.equal(r.items[0].final_price, 7300);
  assert.deepEqual(r.kept, [{ id: 'x1', price: 7300, source: 'final read' }]);
});

test('offline for 15 hours with 5 auctions: nothing closed or saved, 3 log lines, all read within a minute after', async () => {
  const ids = ['x1', 'x2', 'x3', 'x4', 'x5'];
  const hours = 15 * 60 * M;
  const r = rig(ids.map((i) => row(i)), (id, ms) => (ms < hours ? gone() : final));
  await r.run(hours);
  assert.ok(r.items.every((i) => i.status === 'running'));
  assert.equal(r.writes, 0);
  assert.ok(r.reads.length <= 15 * 60 * 4 + 2, 'at most one try every 15 s: ' + r.reads.length);
  await r.run(M);
  assert.ok(r.items.every((i) => i.status === 'ended' && i.final_price === 7300));
  assert.deepEqual(r.logs.filter((l) => !/^item\.ended$/.test(l.ev) && l.ev !== 'reads.daily').map((l) => l.ev), ['item.error', 'internet.lost', 'internet.back']);
});

test('one auction whose page hangs does not hold up the others', async () => {
  const live = { endTime: '2026-12-31T08:04:00.000Z' };
  const slow = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const r = rig([row('x1'), row('x2', { end_time: live.endTime, priority: 'high' })], (id) => (id === 'x1' ? slow : live));
  await r.run(2 * M);
  assert.ok(r.reads.filter((i) => i === 'x2').length >= 20, 'x2 is still read every 5 s');
  assert.equal(r.count('internet.lost'), 0);
});

test('after being offline, Yahoo\'s passing HTTP 500 does not decide the price either', async () => {
  const r = rig([row('x1')], (id, ms) => (ms < 2 * M ? gone() : ms < 4 * M ? http(500) : final));
  await r.run(10 * M);
  assert.equal(r.items[0].final_price, 7300);
  assert.equal(r.kept[0].source, 'final read');
});

test('a real HTTP 500 still closes it; a page without auction data does not, and is asked only every 30 minutes', async () => {
  const a = rig([row('x1')], () => http(500));
  await a.run(80 * M);
  assert.equal(a.kept.length, 0, 'still trying');
  await a.run(10 * M);
  assert.equal(a.reads.length, 5);
  assert.deepEqual(a.kept, [{ id: 'x1', price: 1000, source: 'last seen' }]);
  const b = rig([row('x1')], () => new Error('Page format changed: no __NEXT_DATA__ found'));
  await b.run(60 * M);
  assert.equal(b.items[0].status, 'running');
  assert.equal(b.reads.length, 2);
});

test('the final price was read but the database did not answer: not closed with the old price', async () => {
  const r = rig([row('x1')], () => final);
  r.dbFails = true;
  await r.run(5000);
  r.dbFails = false;
  assert.equal(r.items[0].status, 'running');
  assert.equal(r.count('internet.lost'), 0, 'a database problem is not "offline"');
  await r.run(M);
  assert.equal(r.items[0].final_price, 7300);
});

test('a new item added while offline stays new and is set up when the internet is back', async () => {
  const r = rig([{ id: 'n1', url: 'https://buyee.jp/item/jdirectitems/auction/x1252813999', auction_id: '', status: 'new' }], (id, ms) => (ms < 2 * M ? gone() : { endTime: '2027-01-02T05:00:00.000Z' }));
  await r.run(2 * M);
  assert.equal(r.items[0].status, 'new');
  await r.run(M + 1000);
  assert.equal(r.items[0].status, 'running');
});

test('noAnswer: real fetch errors from this Node version, and never an HTTP error', async () => {
  const refused = await fetch('http://127.0.0.1:1/').catch((e) => e);
  assert.ok(noAnswer(refused), refused.message);
  const server = require('node:http').createServer(() => {}).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const hung = await fetch('http://127.0.0.1:' + server.address().port, { signal: AbortSignal.timeout(50) }).catch((e) => e);
  server.closeAllConnections();
  server.close();
  assert.ok(noAnswer(hung), hung.name);
  assert.equal(noAnswer(http(500)), false);
  assert.equal(noAnswer(new Error('Gmail send failed: HTTP 401')), false);
  assert.equal(noAnswer(new TypeError('x is not a function')), false);
});
