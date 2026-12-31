'use strict';
// Morning and evening summaries + alert levels (v0.7.9).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSummary, buildSummary, parseTimes, windowFor, sign } = require('../node-red/data/lib/summary');
const alerts = require('../node-red/data/lib/alerts');

const times = parseTimes(''); // 08:00, 11:45, 17:30, 22:30 (v0.7.40)
const bkk = (s) => Date.parse(s + '+07:00');
const iso = (t) => new Date(t).toISOString();
const SECRET = 'x'.repeat(64);
const mai = { id: 'aaaaaaaaaaaaaaa', email: 'mai.shop@example.com', name: 'Mai Shop', alert_level: '' };
const item = (o) => ({ status: 'running', alert_1h: true, alert_5m: true, alert_jump: true, price: 3000, bids: 4, owner: mai.id, ...o });

test('priorities (v0.7.40): Low = digests only; Normal = 1 h + 5 min + jumps; High = every movement', () => {
  const K = ['1h', '15m', '5m', 'extended', 'ended', 'jump', 'move'];
  assert.deepEqual(K.filter((k) => alerts.allows('low', k)), []);
  assert.deepEqual(K.filter((k) => alerts.allows('normal', k)), ['1h', '5m', 'jump']);
  assert.deepEqual(K.filter((k) => alerts.allows('high', k)), K);
  assert.equal(alerts.levelOf({ alert_level: '' }, 'low'), 'low'); // not chosen yet: the server default
  assert.equal(alerts.levelOf({ priority: 'low' }, 'normal'), 'low');
  assert.equal(alerts.levelOf({ alert_level: 'all' }, 'low'), 'high'); // old All
  assert.equal(alerts.levelOf({ priority: 'high' }, 'low', { priority: 'normal' }), 'normal', 'the item wins');
  assert.equal(alerts.levelOf({ priority: 'normal' }, 'low', { priority: 'low' }), 'low');
});

test('digest times (v0.7.40): 08:00, 11:45, 17:30, 22:30; each covers since the last one', () => {
  assert.deepEqual(parseTimes(''), { morning: '08:00', noon: '11:45', evening: '17:30', night: '22:30' });
  assert.deepEqual(parseTimes('08:00,16:20'), parseTimes(''), 'an old 2-time setting is ignored');
  assert.deepEqual(parseTimes('07:30,12:00,17:00,22:00'), { morning: '07:30', noon: '12:00', evening: '17:00', night: '22:00' });
  const w = windowFor('evening', '2026-12-02', times);
  assert.equal(iso(w.since), iso(bkk('2026-12-02T11:45:00')));
  assert.equal(iso(w.until), iso(bkk('2026-12-03T08:00:00')));
  const m = windowFor('morning', '2026-12-03', times);
  assert.equal(iso(m.since), iso(bkk('2026-12-02T22:30:00')));
  assert.equal(iso(m.until), iso(bkk('2026-12-04T00:00:00')));
  const n = windowFor('night', '2026-12-02', times);
  assert.equal(iso(n.since), iso(bkk('2026-12-02T17:30:00')));
});

test('evening summary: what ends tonight (soonest first), what ended today, and the level buttons', () => {
  const t = bkk('2026-12-02T17:30:00');
  const items = [
    item({ auction_id: 'x2', title_en: 'Old Coach bag', end_time: iso(bkk('2026-12-02T21:23:00')) }),
    item({ auction_id: 'x1', title_en: 'PORTER Tanker', end_time: iso(bkk('2026-12-02T17:37:00')), image_url: 'https://img.example/1.jpg' }),
    item({ auction_id: 'x3', title_en: 'Kimono lot', end_time: iso(bkk('2026-12-03T01:10:00')) }),
    item({ auction_id: 'x4', title_en: 'Later item', end_time: iso(bkk('2026-12-04T12:00:00')) }),
    item({ auction_id: 'x5', title_en: 'Un-watched', end_time: iso(bkk('2026-12-02T18:00:00')), alert_1h: false, alert_5m: false, alert_jump: false }),
    item({ auction_id: 'e1', title_en: 'Prada nylon', status: 'ended', final_price: 8400, end_time: iso(bkk('2026-12-02T13:00:00')) }),
    item({ auction_id: 'e0', title_en: 'Ended yesterday', status: 'ended', end_time: iso(bkk('2026-12-01T20:00:00')) }),
  ];
  const m = buildSummary({ slot: 'evening', user: mai, items, t, rate: 0.21, times, linkBase: 'http://127.0.0.1:1880', secret: SECRET });
  assert.equal(m.subject, '🌃 3 auctions end tonight, first at 17:37 · 1 ended');
  assert.equal(m.upcoming, 3);
  assert.equal(m.ended, 1);
  assert.ok(m.html.indexOf('PORTER Tanker') < m.html.indexOf('Old Coach bag'));
  assert.ok(m.html.includes('Kimono lot') && m.html.includes('Thu')); // after midnight: the day is shown
  assert.ok(!m.html.includes('Later item') && !m.html.includes('Un-watched') && !m.html.includes('Ended yesterday'));
  assert.match(m.html, /Final ¥8,400 \(฿1,764\)/);
  assert.match(m.html, /🌃 Good evening, Mai\./);
  assert.match(m.html, /YOUR PRIORITY<\/div><div[^>]*>Low</, 'everyone starts on Low (v0.7.40)');
  assert.ok(m.html.indexOf('Ending tonight') < m.html.indexOf('Ended today')); // what's next comes first
  assert.ok(m.html.includes('BEFORE 20:00 · 1') && m.html.includes('20:00–24:00 · 1') && m.html.includes('AFTER MIDNIGHT · 1'));
  assert.ok(m.html.includes('/alerts?u=aaaaaaaaaaaaaaa&amp;l=high&amp;v=2&amp;s=' + sign(SECRET, mai.id, 'high')));
  assert.ok(!m.html.includes('mai.shop@'));
});

test('morning summary: results first, then today in time-of-day groups', () => {
  const t = bkk('2026-12-03T08:00:00');
  const items = [
    item({ auction_id: 'e1', title_en: 'Ended last night', status: 'ended', final_price: 4600, bids: 31, end_time: iso(bkk('2026-12-02T23:37:00')) }),
    item({ auction_id: 'a', title_en: 'Morning item', end_time: iso(bkk('2026-12-03T10:15:00')) }),
    item({ auction_id: 'b', title_en: 'Evening item', end_time: iso(bkk('2026-12-03T19:20:00')) }),
    item({ auction_id: 'c', title_en: 'Tomorrow item', end_time: iso(bkk('2026-12-04T09:00:00')) }),
  ];
  const m = buildSummary({ slot: 'morning', user: { ...mai, priority: 'high' }, items, t, rate: 0.21, times, linkBase: '', secret: SECRET });
  assert.equal(m.subject, '☀️ 2 auctions end today, first at 10:15 · 1 ended');
  assert.ok(m.html.indexOf('Ending today') < m.html.indexOf('Ended overnight'), 'ending first, always (CEO, 2 Dec)');
  assert.ok(m.html.includes('MORNING · UNTIL 12:00 · 1') && m.html.includes('EVENING · AFTER 18:00 · 1') && !m.html.includes('AFTERNOON'));
  assert.ok(!m.html.includes('Tomorrow item'));
  assert.match(m.html, /☀️ Good morning, Mai\./);
  assert.match(m.html, /2 end today, the first at 10:15\. Still time to bid\. 1 ended\./);
  assert.match(m.html, />High ✓</);
});

test('summary: nothing watched and nothing ended = no email; nothing ending tonight still says so', () => {
  const t = bkk('2026-12-02T17:30:00');
  assert.equal(buildSummary({ slot: 'evening', user: mai, items: [], t, times, linkBase: '', secret: SECRET }), null);
  const m = buildSummary({ slot: 'morning', user: mai, items: [item({ auction_id: 'x', end_time: iso(bkk('2026-12-06T12:00:00')) })], t: bkk('2026-12-03T08:00:00'), times, linkBase: '', secret: SECRET });
  assert.equal(m.subject, '☀️ Nothing ends today');
  assert.match(m.html, /Coming up next/, 'what ends next instead (CEO, 2 Dec)');
});

function rig(start, { failFirst = false, offline = () => false } = {}) {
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
  const mailer = { send: async (m) => { if (offline()) throw new TypeError('fetch failed'); if (fail) { fail = false; throw new Error('Gmail down'); } sent.push(m); } };
  const logger = { info: (ev, d) => logs.push({ ev, ...d }), warn: (ev, d) => logs.push({ ev, ...d }), error: (ev, d) => logs.push({ ev, ...d }) };
  const make = () => createSummary({ pb, mailer, logger, now: () => new Date(clock.t), stateFile: path.join(dir, 'state.json'), times: '', secret: SECRET });
  return { clock, sent, logs, updates, make };
}

test('schedule (v0.7.40): sends each digest once (not again after a restart), skips one more than 2 hours late', async () => {
  const r = rig(bkk('2026-12-02T11:00:00'));
  let s = r.make();
  assert.deepEqual(await s.tick(), { idle: true }); // 08:00 was 3 hours ago: skipped, no email
  assert.ok(r.logs.some((l) => l.ev === 'summary.skipped' && l.slot === 'morning'));
  r.clock.t = bkk('2026-12-02T11:45:30');
  const noon = await s.tick();
  assert.equal(noon.slot, 'noon');
  assert.equal(noon.sent, 1); // Mai only; the user with no items gets nothing
  assert.match(r.sent[0].subject, /^🌤️ Nothing ends this afternoon/);
  r.clock.t = bkk('2026-12-02T17:30:30');
  await s.tick();
  assert.equal(r.sent.length, 2);
  assert.match(r.sent[1].subject, /^🌃 1 auction ends tonight, first at 19:00/);
  assert.ok(r.logs.some((l) => l.ev === 'email.sent' && l.kind === 'summary-evening' && l.owner === mai.id));
  s = r.make(); // restart
  r.clock.t = bkk('2026-12-02T17:50:00');
  await s.tick();
  assert.equal(r.sent.length, 2);
});

test('schedule: a failed send is tried again the next minute', async () => {
  const r = rig(bkk('2026-12-02T17:30:10'), { failFirst: true });
  const s = r.make();
  await s.tick();
  assert.equal(r.sent.length, 0);
  r.clock.t += 60e3;
  await s.tick();
  assert.equal(r.sent.length, 1);
  await s.tick();
  assert.equal(r.sent.length, 1);
});

test('schedule (v0.7.68): no internet = one log line, quiet tries, then every digest goes out once', async () => {
  let off = true;
  const r = rig(bkk('2026-12-02T17:30:10'), { offline: () => off });
  const s = r.make();
  for (let k = 0; k < 30; k++) { await s.tick(); r.clock.t += 60e3; }
  assert.equal(r.sent.length, 0);
  assert.equal(r.logs.filter((l) => l.ev === 'email.waiting').length, 1);
  assert.equal(r.logs.filter((l) => l.ev === 'email.failed').length, 0);
  off = false;
  for (let k = 0; k < 3; k++) { await s.tick(); r.clock.t += 60e3; }
  assert.equal(r.sent.length, 1);
  assert.equal(r.logs.find((l) => l.ev === 'email.back').minutes, 30);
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
  await s.setLevel({ u: mai.id, l: 'low', v: '2', s: sign(SECRET, mai.id, 'low') });
  assert.deepEqual(r.updates[2].d, { priority: 'low' }, 'Low is a level again (v0.7.40)');
  r.updates.splice(2, 1);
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
  assert.match(m.html, /2 end tonight, the first at 18:00\. Still time to bid\. 1 has no bids yet\./);
  assert.ok(m.html.includes('/alerts/item?i=rec000000000001&amp;a=off&amp;s=' + sign(SECRET, 'item:rec000000000001', 'off')));
  // Every running item has the three blue priority buttons; the item's own choice is ticked (v0.7.40).
  assert.equal((m.html.match(/>✓ Low</g) || []).length, 2);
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
  // The 17:30 evening digest was not marked as sent by the test.
  const t = await s.tick();
  assert.equal(t.slot, 'evening', 'the real evening summary still goes out');
});

test('summary: an auction that ended with 0 bids says "Not sold", and seller stars are gone (v0.7.19)', () => {
  const t = bkk('2026-12-03T08:00:00');
  const m = buildSummary({ slot: 'morning', user: mai, t, times, linkBase: '', secret: SECRET, items: [
    item({ auction_id: 'a', status: 'ended', bids: 0, price: 2800, end_time: iso(bkk('2026-12-02T22:40:00')), title_en: '★☆Sanrio drawer☆★' }),
    item({ auction_id: 'b', status: 'ended', bids: 5, price: 9000, final_price: 9000, end_time: iso(bkk('2026-12-02T23:00:00')) }),
  ] });
  assert.match(m.html, /Not sold · no bids/);
  assert.match(m.html, /at ¥2,800 · ended 22:40/);
  assert.match(m.html, /Final ¥9,000/);
  assert.match(m.html, /2 ended \(1 not sold\)/);
  assert.ok(m.html.indexOf('Final ¥9,000') < m.html.indexOf('Not sold · no bids'), 'sold first (CEO, 2 Dec)');
  assert.match(m.html, /color:#9b1c1c[^>]*>Not sold · no bids/, 'dark red (CEO, 2 Dec)');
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
  const clock = { t: bkk('2026-12-02T17:30:10') };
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
    times: '',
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

test('price jumps in the digest (v0.7.40): +30% and +¥1,000 since the last digest, biggest first', () => {
  const t = bkk('2026-12-02T17:30:00');
  const a = item({ id: 'rec00000000000a', auction_id: 'a', title_en: 'Canon IXY 650', price: 9000, end_time: iso(bkk('2026-12-02T21:00:00')) });
  const b = item({ id: 'rec00000000000b', auction_id: 'b', title_en: 'Small mover', price: 1300, end_time: iso(bkk('2026-12-02T21:00:00')) });
  const history = [
    { item: a.id, checked_at: iso(bkk('2026-12-02T10:00:00')), price: 4000 }, // before 11:45: the base
    { item: a.id, checked_at: iso(bkk('2026-12-02T16:00:00')), price: 9000 },
    { item: b.id, checked_at: iso(bkk('2026-12-02T12:00:00')), price: 1000 }, // +30% but only +¥300
  ];
  const m = buildSummary({ slot: 'evening', user: mai, items: [a, b], t, times, linkBase: '', secret: SECRET, history });
  assert.equal(m.jumps, 1);
  assert.match(m.subject, /· 1 price jump/);
  assert.match(m.html, /📈 Price jumps/);
  assert.match(m.html, /¥4,000 → <b[^>]*>¥9,000<\/b> · <span[^>]*>\+125%/);
  assert.ok(m.html.indexOf('Ending tonight') < m.html.indexOf('Price jumps'));
});
