'use strict';
// Morning and evening summaries + alert levels (v0.7.9).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSummary, buildSummary, parseTimes, windowFor, sign } = require('../node-red/data/lib/summary');
const alerts = require('../node-red/data/lib/alerts');

const times = parseTimes('08:00,16:20');
const bkk = (s) => Date.parse(s + '+07:00');
const iso = (t) => new Date(t).toISOString();
const SECRET = 'x'.repeat(64);
const mai = { id: 'aaaaaaaaaaaaaaa', email: 'mai.shop@example.com', name: 'Mai Shop', alert_level: '' };
const item = (o) => ({ status: 'running', alert_1h: true, alert_5m: true, alert_jump: true, price: 3000, bids: 4, owner: mai.id, ...o });

test('priorities (v0.7.21): Normal = 5 min + price jump; High = everything; item beats customer beats old level', () => {
  const K = ['1h', '15m', '5m', 'extended', 'ended', 'jump'];
  assert.deepEqual(K.filter((k) => alerts.allows('normal', k)), ['5m']);
  assert.deepEqual(K.filter((k) => alerts.allows('high', k)), ['1h', '15m', '5m', 'extended', 'ended'], 'no price-jump emails for now (v0.7.22)');
  assert.equal(alerts.levelOf({ alert_level: '' }, 'normal'), 'normal'); // not chosen yet: the default
  assert.equal(alerts.levelOf({ alert_level: 'low' }, 'normal'), 'normal'); // old Low
  assert.equal(alerts.levelOf({ alert_level: 'all' }, 'normal'), 'high'); // old All
  assert.equal(alerts.levelOf({ priority: 'high', alert_level: 'low' }, 'normal'), 'high');
  assert.equal(alerts.levelOf({ priority: 'high' }, 'normal', { priority: 'normal' }), 'normal', 'the item wins');
  assert.equal(alerts.levelOf(null, 'low'), 'normal'); // old server default "low"
});

test('summary times: 08:00 and 16:20 by default; the evening covers tonight until 08:00', () => {
  assert.deepEqual(parseTimes(''), { morning: '08:00', evening: '16:20' });
  assert.deepEqual(parseTimes('07:30,17:00'), { morning: '07:30', evening: '17:00' });
  const w = windowFor('evening', '2026-12-02', times);
  assert.equal(iso(w.since), iso(bkk('2026-12-02T08:00:00')));
  assert.equal(iso(w.until), iso(bkk('2026-12-03T08:00:00')));
  const m = windowFor('morning', '2026-12-03', times);
  assert.equal(iso(m.since), iso(bkk('2026-12-02T16:20:00')));
  assert.equal(iso(m.until), iso(bkk('2026-12-04T00:00:00')));
});

test('evening summary: what ends tonight (soonest first), what ended today, and the level buttons', () => {
  const t = bkk('2026-12-02T16:20:00');
  const items = [
    item({ auction_id: 'x2', title_en: 'Old Coach bag', end_time: iso(bkk('2026-12-02T21:23:00')) }),
    item({ auction_id: 'x1', title_en: 'PORTER Tanker', end_time: iso(bkk('2026-12-02T17:37:00')), image_url: 'https://img.example/1.jpg' }),
    item({ auction_id: 'x3', title_en: 'Kimono lot', end_time: iso(bkk('2026-12-03T01:10:00')) }),
    item({ auction_id: 'x4', title_en: 'Later item', end_time: iso(bkk('2026-12-04T12:00:00')) }),
    item({ auction_id: 'x5', title_en: 'Un-watched', end_time: iso(bkk('2026-12-02T18:00:00')), alert_1h: false, alert_5m: false, alert_jump: false }),
    item({ auction_id: 'e1', title_en: 'Prada nylon', status: 'ended', final_price: 8400, end_time: iso(bkk('2026-12-02T11:00:00')) }),
    item({ auction_id: 'e0', title_en: 'Ended yesterday', status: 'ended', end_time: iso(bkk('2026-12-01T20:00:00')) }),
  ];
  const m = buildSummary({ slot: 'evening', user: mai, items, t, rate: 0.21, times, linkBase: 'http://127.0.0.1:1880', secret: SECRET });
  assert.equal(m.subject, '🌃 Tonight: 3 auctions end, first at 17:37');
  assert.equal(m.upcoming, 3);
  assert.equal(m.ended, 1);
  assert.ok(m.html.indexOf('PORTER Tanker') < m.html.indexOf('Old Coach bag'));
  assert.ok(m.html.includes('Kimono lot') && m.html.includes('Thu')); // after midnight: the day is shown
  assert.ok(!m.html.includes('Later item') && !m.html.includes('Un-watched') && !m.html.includes('Ended yesterday'));
  assert.match(m.html, /Final ¥8,400 \(฿1,764\)/);
  assert.match(m.html, /🌃 Good evening, Mai\./);
  assert.match(m.html, /YOUR PRIORITY<\/div><div[^>]*>Normal</);
  assert.ok(m.html.indexOf('Ending tonight') < m.html.indexOf('Ended today')); // evening: what's next comes first
  assert.ok(m.html.includes('BEFORE 20:00 · 1') && m.html.includes('20:00–24:00 · 1') && m.html.includes('AFTER MIDNIGHT · 1'));
  assert.ok(m.html.includes('/alerts?u=aaaaaaaaaaaaaaa&amp;l=high&amp;v=2&amp;s=' + sign(SECRET, mai.id, 'high')));
  assert.ok(!m.html.includes('mai.shop@'));
});

test('morning summary: results first, then today in time-of-day groups', () => {
  const t = bkk('2026-12-03T08:00:00');
  const items = [
    item({ auction_id: 'e1', title_en: 'Ended last night', status: 'ended', final_price: 4600, bids: 31, end_time: iso(bkk('2026-12-02T17:37:00')) }),
    item({ auction_id: 'a', title_en: 'Morning item', end_time: iso(bkk('2026-12-03T10:15:00')) }),
    item({ auction_id: 'b', title_en: 'Evening item', end_time: iso(bkk('2026-12-03T19:20:00')) }),
    item({ auction_id: 'c', title_en: 'Tomorrow item', end_time: iso(bkk('2026-12-04T09:00:00')) }),
  ];
  const m = buildSummary({ slot: 'morning', user: { ...mai, priority: 'high' }, items, t, rate: 0.21, times, linkBase: '', secret: SECRET });
  assert.equal(m.subject, '☀️ 1 ended overnight · 2 end today, first at 10:15');
  assert.ok(m.html.indexOf('Ended overnight') < m.html.indexOf('Ending today'));
  assert.ok(m.html.includes('MORNING · UNTIL 12:00 · 1') && m.html.includes('EVENING · AFTER 18:00 · 1') && !m.html.includes('AFTERNOON'));
  assert.ok(!m.html.includes('Tomorrow item'));
  assert.match(m.html, /☀️ Good morning, Mai\./);
  assert.match(m.html, /1 ended overnight\. 2 end today, the first at 10:15\./);
  assert.match(m.html, />High ✓</);
});

test('summary: nothing watched and nothing ended = no email; nothing ending tonight still says so', () => {
  const t = bkk('2026-12-02T16:20:00');
  assert.equal(buildSummary({ slot: 'evening', user: mai, items: [], t, times, linkBase: '', secret: SECRET }), null);
  const m = buildSummary({ slot: 'morning', user: mai, items: [item({ auction_id: 'x', end_time: iso(bkk('2026-12-06T12:00:00')) })], t: bkk('2026-12-03T08:00:00'), times, linkBase: '', secret: SECRET });
  assert.equal(m.subject, '☀️ Nothing ends today · you watch 1 item');
});

function rig(start, { failFirst = false } = {}) {
  const clock = { t: start };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sum-'));
  const sent = [];
  const logs = [];
  let fail = failFirst;
  const users = [mai, { id: 'bbbbbbbbbbbbbbb', email: 'empty@example.com', name: 'Empty' }];
  const items = [item({ auction_id: 'x1', end_time: iso(bkk('2026-12-02T19:00:00')) })];
  const updates = [];
  const pb = {
    list: async (c) => (c === 'users' ? users : items),
    update: async (c, id, d) => (updates.push({ c, id, d }), { id, email: mai.email }),
  };
  const mailer = { send: async (m) => { if (fail) { fail = false; throw new Error('Gmail down'); } sent.push(m); } };
  const logger = { info: (ev, d) => logs.push({ ev, ...d }), warn: () => {}, error: (ev, d) => logs.push({ ev, ...d }) };
  const make = () => createSummary({ pb, mailer, logger, now: () => new Date(clock.t), stateFile: path.join(dir, 'state.json'), times: '08:00,16:20', secret: SECRET });
  return { clock, sent, logs, updates, make };
}

test('schedule: sends at 16:20 once (not again after a restart), skips the morning one when 5 hours late', async () => {
  const r = rig(bkk('2026-12-02T13:10:00'));
  let s = r.make();
  assert.deepEqual(await s.tick(), { idle: true }); // 08:00 was too long ago: skipped, no email
  assert.ok(r.logs.some((l) => l.ev === 'summary.skipped' && l.slot === 'morning'));
  r.clock.t = bkk('2026-12-02T16:19:00');
  await s.tick();
  assert.equal(r.sent.length, 0);
  r.clock.t = bkk('2026-12-02T16:20:30');
  const out = await s.tick();
  assert.equal(out.sent, 1); // Mai only; the user with no items gets nothing
  assert.equal(r.sent[0].to, mai.email);
  assert.match(r.sent[0].subject, /^🌃 Tonight: 1 auction end/);
  assert.ok(r.logs.some((l) => l.ev === 'email.sent' && l.kind === 'summary-evening' && l.owner === mai.id));
  s = r.make(); // restart
  r.clock.t = bkk('2026-12-02T16:40:00');
  await s.tick();
  assert.equal(r.sent.length, 1);
});

test('schedule: a failed send is tried again the next minute', async () => {
  const r = rig(bkk('2026-12-02T16:20:10'), { failFirst: true });
  const s = r.make();
  await s.tick();
  assert.equal(r.sent.length, 0);
  r.clock.t += 60e3;
  await s.tick();
  assert.equal(r.sent.length, 1);
  await s.tick();
  assert.equal(r.sent.length, 1);
});

test('level buttons: a signed link saves the level; a changed link is refused', async () => {
  const r = rig(bkk('2026-12-02T16:30:00'));
  const s = r.make();
  const ok = await s.setLevel({ u: mai.id, l: 'high', v: '2', s: sign(SECRET, mai.id, 'high') });
  assert.match(ok, /Saved: .*High/);
  assert.match(ok, /window\.close\(\)/, 'the tab closes by itself');
  assert.deepEqual(r.updates, [{ c: 'users', id: mai.id, d: { priority: 'high' } }]);
  await s.setLevel({ u: mai.id, l: 'normal', v: '2', s: sign(SECRET, mai.id, 'normal') });
  assert.deepEqual(r.updates[1].d, { priority: 'normal' });
  // Links in summaries from before v0.7.21: Low = Normal, Normal and All = High.
  await s.setLevel({ u: mai.id, l: 'low', s: sign(SECRET, mai.id, 'low') });
  await s.setLevel({ u: mai.id, l: 'normal', s: sign(SECRET, mai.id, 'normal') });
  assert.deepEqual(r.updates.slice(2).map((x) => x.d.priority), ['normal', 'high']);
  const bad = await s.setLevel({ u: mai.id, l: 'high', v: '2', s: sign(SECRET, mai.id, 'normal') });
  assert.match(bad, /doesn't work/);
  assert.equal(r.updates.length, 4);
  assert.match(await s.setLevel({ u: 'x" || 1', l: 'all', s: 'zz' }), /doesn't work/);
});

test('preview: shows the email in the browser without sending it', async () => {
  const r = rig(bkk('2026-12-02T14:00:00'));
  const s = r.make();
  const html = await s.preview(mai.id, 'evening');
  assert.match(html, /Preview, not sent/);
  assert.equal(r.sent.length, 0);
  await assert.rejects(s.preview('nope'), /Unknown customer/);
});

test('summary rows: "No bids" badge, the lead counts them, and a signed "Stop alerts" link', () => {
  const t = bkk('2026-12-02T16:20:00');
  const items = [
    item({ id: 'rec000000000001', auction_id: 'z', title_en: 'Quiet item', bids: 0, end_time: iso(bkk('2026-12-02T18:00:00')) }),
    item({ id: 'rec000000000002', auction_id: 'y', title_en: 'Busy item', bids: 9, end_time: iso(bkk('2026-12-02T19:00:00')) }),
  ];
  const m = buildSummary({ slot: 'evening', user: mai, items, t, times, linkBase: 'http://127.0.0.1:1880', secret: SECRET });
  assert.equal((m.html.match(/>No bids</g) || []).length, 1);
  assert.match(m.html, /2 auctions end tonight, the first at 18:00\. 1 has no bids yet\./);
  assert.ok(m.html.includes('/alerts/item?i=rec000000000001&amp;a=off&amp;s=' + sign(SECRET, 'item:rec000000000001', 'off')));
  // Every running item has the two blue priority buttons; the item's own choice is ticked (v0.7.21).
  assert.equal((m.html.match(/>✓ Normal</g) || []).length, 2);
  assert.ok(m.html.includes('/alerts/item?i=rec000000000002&amp;a=high&amp;s=' + sign(SECRET, 'item:rec000000000002', 'high')));
  const m2 = buildSummary({ slot: 'evening', user: mai, items: [{ ...items[1], priority: 'high' }], t, times, linkBase: 'http://127.0.0.1:1880', secret: SECRET });
  assert.match(m2.html, />✓ High</);
});

test('stop link: turns one item\'s alerts off, undo turns them on; a changed link is refused', async () => {
  const updates = [];
  const pb = { list: async () => [], update: async (c, id, d) => (updates.push({ c, id, d }), { id, title_en: 'Quiet item' }) };
  const s = createSummary({ pb, mailer: { send: async () => {} }, logger: { info() {}, warn() {}, error() {} }, secret: SECRET, now: () => new Date() });
  const off = await s.setItemAlerts({ i: 'rec000000000001', a: 'off', s: sign(SECRET, 'item:rec000000000001', 'off') });
  assert.match(off, /No more alerts for this item/);
  assert.match(off, /Undo/);
  assert.deepEqual(updates[0], { c: 'items', id: 'rec000000000001', d: { alert_1h: false, alert_5m: false, alert_jump: false } });
  const on = await s.setItemAlerts({ i: 'rec000000000001', a: 'on', s: sign(SECRET, 'item:rec000000000001', 'on') });
  assert.match(on, /Alerts are back on/);
  assert.equal(updates[1].d.alert_5m, true);
  assert.match(await s.setItemAlerts({ i: 'rec000000000001', a: 'on', s: sign(SECRET, 'item:rec000000000001', 'off') }), /doesn't work/);
  assert.equal(updates.length, 2);
});

test('send test (v0.7.18): sends one customer\'s summary now, marked [TEST], schedule untouched', async () => {
  const r = rig(bkk('2026-12-02T17:30:00'));
  const s = r.make();
  const out = await s.sendTest(mai.id, 'morning');
  assert.equal(out.sent, true);
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].to, mai.email);
  assert.match(r.sent[0].subject, /^\[TEST\] /);
  assert.equal(out.to, 'm***@example.com');
  assert.ok(r.logs.some((l) => l.ev === 'email.sent' && l.test === true && l.kind === 'summary-morning'));
  assert.deepEqual(await s.sendTest('bbbbbbbbbbbbbbb', 'evening'), { sent: false, why: 'No watched items, so there is nothing to send.' });
  await assert.rejects(s.sendTest('../x', 'evening'), /Unknown customer/);
  // The 16:20 evening summary was not marked as sent by the test.
  const t = await s.tick();
  assert.equal(t.slot, 'evening', 'the real evening summary still goes out');
});

test('summary: an auction that ended with 0 bids says "Not sold", and seller stars are gone (v0.7.19)', () => {
  const t = bkk('2026-12-03T08:00:00');
  const m = buildSummary({ slot: 'morning', user: mai, t, times, linkBase: '', secret: SECRET, items: [
    item({ auction_id: 'a', status: 'ended', bids: 0, price: 2800, end_time: iso(bkk('2026-12-02T22:00:00')), title_en: '★☆Sanrio drawer☆★' }),
    item({ auction_id: 'b', status: 'ended', bids: 5, price: 9000, final_price: 9000, end_time: iso(bkk('2026-12-02T23:00:00')) }),
  ] });
  assert.match(m.html, /Not sold · no bids/);
  assert.match(m.html, /at ¥2,800 · ended 22:00/);
  assert.match(m.html, /Final ¥9,000/);
  assert.match(m.html, /2 ended overnight \(1 not sold\)/);
  assert.match(m.html, />Sanrio drawer</);
});

test('item priority buttons (v0.7.21): signed, save the priority, turn alerts on, page closes itself', async () => {
  const updates = [];
  const pb = { update: async (c, id, d) => (updates.push({ c, id, d }), { id, title_en: 'Busy item' }) };
  const s = createSummary({ pb, mailer: { send: async () => {} }, logger: { info() {}, warn() {}, error() {} }, secret: SECRET, now: () => new Date() });
  const html = await s.setItemAlerts({ i: 'rec000000000002', a: 'high', s: sign(SECRET, 'item:rec000000000002', 'high') });
  assert.match(html, /High<\/span> priority/);
  assert.match(html, /Busy item/);
  assert.match(html, /window\.close\(\)/);
  assert.deepEqual(updates[0].d, { priority: 'high', alert_1h: true, alert_5m: true, alert_jump: true });
  assert.match(await s.setItemAlerts({ i: 'rec000000000002', a: 'high', s: sign(SECRET, 'item:rec000000000002', 'normal') }), /doesn't work/);
  assert.equal(updates.length, 1);
});

test('3 customers with a sent-email store: each gets exactly one summary (bug fixed in v0.7.39)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sum-'));
  const clock = { t: bkk('2026-12-02T16:20:10') };
  const users = ['aaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbb', 'ccccccccccccccc'].map((id, k) => ({ id, email: 'u' + k + '@example.com', name: 'U' + k }));
  const items = users.map((u, k) => item({ owner: u.id, auction_id: 'x' + k, end_time: iso(bkk('2026-12-02T19:00:00')) }));
  const pb = { list: async (c, o = {}) => (c === 'users' ? users : items), update: async (c, id) => ({ id }) };
  const mails = [];
  const copies = [];
  const s = createSummary({
    pb,
    mailer: { send: async (m) => mails.push(m.to) },
    logger: { info() {}, warn() {}, error() {} },
    sent: { save: (m) => copies.push(m.owner) },
    now: () => new Date(clock.t),
    stateFile: path.join(dir, 'state.json'),
    times: '08:00,16:20',
    secret: SECRET,
  });
  await s.tick();
  clock.t += 60e3;
  await s.tick();
  clock.t += 60e3;
  await s.tick();
  assert.deepEqual(mails.sort(), ['u0@example.com', 'u1@example.com', 'u2@example.com']);
  assert.equal(copies.length, 3);
});
