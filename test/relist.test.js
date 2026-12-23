'use strict';
// Nobody bought it, so Yahoo lists the same auction again for another week (v0.7.64).
const test = require('node:test');
const assert = require('node:assert');
const alerts = require('../node-red/data/lib/alerts');
const { createJobs } = require('../node-red/data/lib/jobs');
const { buildSummary, markRelisted, parseTimes } = require('../node-red/data/lib/summary');
const { sendLater } = require('../node-red/data/lib/uptime');

const WEEK1 = '2026-12-23T11:49:54.000Z';
const WEEK2 = '2026-12-30T11:49:54.000Z';
const M = 60e3;

test('12 hours tells a new round from an auto-extend', () => {
  assert.equal(alerts.isRelisted(WEEK1, WEEK2), true);
  assert.equal(alerts.isRelisted(WEEK1, '2026-12-23T11:59:54.000Z'), false);
  assert.equal(alerts.isRelisted('', WEEK2), false);
  assert.equal(alerts.sentThisRound(WEEK1, WEEK2), false);
  assert.equal(alerts.sentThisRound(WEEK1, '2026-12-23T11:54:54.000Z'), true);
  assert.equal(alerts.sentThisRound('', WEEK2), false);
});

// One auction, read by the real scheduler every minute for two weeks around both ends.
async function twoWeeks(priority) {
  const owner = { id: 'aaaaaaaaaaaaaaa', email: 'non@example.com', priority };
  const clock = { t: new Date(Date.parse(WEEK1) - 90 * M) };
  const db = { items: [{ id: 'r1', auction_id: 'x1', owner: owner.id, status: 'running', price: 1980, bids: 0, end_time: WEEK1, alert_1h: true, alert_5m: true, alert_jump: true, title_en: 'Watch', summary_en: 'a', summary_ja: 'b', expand: { owner } }], history: [] };
  const mails = [];
  const logs = [];
  const log = (ev, d) => logs.push({ ev, ...d });
  const jobs = createJobs({
    pb: {
      list: async (c, o = {}) => (/status = "error"/.test(o.filter || '') || c !== 'items' ? [] : db.items.filter((i) => i.status === 'running').map((i) => JSON.parse(JSON.stringify(i)))),
      create: async (c, d) => (db[c].push(d), d),
      update: async (c, id, d) => Object.assign(db[c].find((i) => i.id === id), d),
    },
    readItem: async () => ({ title: 'T', price: 1980, bids: 0, status: 'running', imageUrls: [], endTime: clock.t < new Date(WEEK1) ? WEEK1 : WEEK2 }),
    ai: { translateTitle: async () => 'T', summarizeBoth: async () => ({ en: 'a', ja: 'b' }) },
    mailer: { send: async (m) => mails.push({ at: clock.t.toISOString(), to: m.to, subject: m.subject }) },
    sleep: async () => {},
    now: () => clock.t,
    logger: { info: log, warn: log, error: log },
  });
  const run = async (minutes) => { for (let k = 0; k < minutes; k++) { await jobs.tick(); clock.t = new Date(clock.t.getTime() + M); } };
  await run(120); // through the first end
  clock.t = new Date(Date.parse(WEEK2) - 90 * M);
  await run(89); // up to one minute before the second end
  return { mails, logs, db };
}

test('Normal: 1 hour and 5 minutes before the end, in BOTH weeks', async () => {
  const { mails, logs, db } = await twoWeeks('normal');
  assert.equal(mails.length, 4, JSON.stringify(mails));
  assert.equal(mails.filter((m) => m.at < WEEK1).length, 2);
  assert.equal(mails.filter((m) => m.at > WEEK1).length, 2);
  assert.ok(mails.every((m) => m.to === 'non@example.com'));
  assert.deepEqual(logs.filter((l) => l.ev === 'item.relisted').map((l) => [l.auction, l.from, l.to]), [['x1', WEEK1, WEEK2]], 'logged once');
  assert.equal(db.items[0].notified_5m_for, WEEK2);
});

test('High: 1 hour, 15 and 5 minutes in both weeks; Low: none', async () => {
  assert.equal((await twoWeeks('high')).mails.length, 6);
  assert.equal((await twoWeeks('low')).mails.length, 0);
});

const user = { id: 'aaaaaaaaaaaaaaa', email: 'mai@example.com', name: 'Mai Shop' };
const it = (o) => ({ status: 'running', alert_1h: true, alert_5m: true, alert_jump: true, price: 1980, bids: 0, owner: user.id, ...o });
const night = Date.parse('2026-12-23T22:30:00+07:00');
const digest = (items, t = night, slot = 'night') => buildSummary({ slot, user, items, t, times: parseTimes(''), secret: 'x'.repeat(64), linkBase: 'https://example.ts.net' });

test('digest: listed again is said in the subject and the first line, once per item, with the full date', () => {
  const items = markRelisted([it({ id: 'i1', auction_id: 'a1', title_en: 'Obi', end_time: WEEK2 }), it({ id: 'i2', auction_id: 'a2', title_en: 'Bag', end_time: '2026-12-25T23:42:27.000Z' })],
    [{ item: 'i1', end_time: WEEK1 }, { item: 'gone', end_time: WEEK1 }]);
  assert.equal(items[0].relisted_at, Date.parse(WEEK1));
  assert.equal(items[1].relisted_at, undefined);
  const m = digest(items);
  assert.equal(m.subject, '🌙 Nothing ends overnight · 1 listed again');
  assert.match(m.html, /Nothing ends overnight\. 1 did not sell and is listed again\./);
  assert.match(m.html, /18:49 <span[^>]*>· Wed 30 Dec<\/span>/);
  assert.match(m.html, /06:42 <span[^>]*>· Sat 26 Dec<\/span>/);
  assert.equal(m.html.split('auction/a1"').length - 1, 1, 'shown once');
  assert.equal(m.html.split('>Listed again<').length - 1, 1);
  assert.equal(m.relisted, 1);
});

test('digest: next morning it is no longer news, but the label stays; an auto-extend is not a new round', () => {
  const items = markRelisted([it({ id: 'i1', auction_id: 'a1', end_time: WEEK2 })], [{ item: 'i1', end_time: WEEK1 }]);
  const m = digest(items, Date.parse('2026-12-24T08:00:00+07:00'), 'morning');
  assert.equal(m.subject, '☀️ Nothing ends today');
  assert.match(m.html, /Listed again/);
  const ext = markRelisted([it({ id: 'i1', auction_id: 'a1', bids: 3, end_time: '2026-12-23T15:50:00.000Z' })], [{ item: 'i1', end_time: '2026-12-23T15:40:00.000Z' }]);
  assert.equal(ext[0].relisted_at, undefined);
});

test('digest: on the day it ends again, both labels show', () => {
  const items = markRelisted([it({ id: 'i1', auction_id: 'a1', end_time: WEEK2 })], [{ item: 'i1', end_time: WEEK1 }]);
  const m = digest(items, Date.parse('2026-12-30T17:30:00+07:00'), 'evening');
  assert.match(m.subject, /1 auction ends tonight, first at 18:49$/);
  assert.match(m.html, /Listed again<\/span><span[^>]*>No bids</);
});

test('the offline note is tried again when the network is not up yet, then given up', async () => {
  let n = 0;
  const waited = [];
  const sleep = async (ms) => waited.push(ms);
  assert.equal(await sendLater(async () => { if (++n < 3) throw new Error('fetch failed'); return 'ok'; }, { sleep }), 'ok');
  assert.deepEqual(waited, [60e3, 180e3]);
  n = 0;
  await assert.rejects(sendLater(async () => { n++; throw new Error('fetch failed'); }, { sleep }), /fetch failed/);
  assert.equal(n, 4);
});
