'use strict';
// Privacy (v0.7.66): "Delete this person", "New Home link", and nobody uninvited leaves an account behind.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPeople } = require('../node-red/data/lib/people');
const { createHomeLinks } = require('../node-red/data/lib/homelinks');
const { createSentStore } = require('../node-red/data/lib/sent');
const { createProfiles } = require('../node-red/data/lib/profiles');
const { createHome, homeLink, signFor, viewSignFor } = require('../node-red/data/lib/home');
const { buildSummary, parseTimes } = require('../node-red/data/lib/summary');
const { createExtApi } = require('../node-red/data/lib/extapi');

const MAI = 'mai000000000001';
const TON = 'ton000000000002';
const BOSS = 'boss00000000003';
const SECRET = 'k'.repeat(64);
const readLines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'priv-'));
  const db = {
    users: [{ id: MAI, name: 'Mai Shop', email: 'Mai@Example.com' }, { id: TON, name: 'Ton', email: 'ton@example.com' }, { id: BOSS, name: 'Krit', email: 'boss@example.com' }],
    items: [{ id: 'i1', owner: MAI, bid_kind: 'bid' }, { id: 'i2', owner: MAI, bid_kind: '' }, { id: 'i3', owner: TON, bid_kind: '' }],
  };
  const order = [];
  const pb = {
    async list(c, { filter = '' } = {}) {
      const want = [...filter.matchAll(/(\w+) = "([^"]*)"/g)];
      return db[c].filter((r) => want.every(([, k, x]) => r[k] === x)).map((r) => ({ ...r }));
    },
    async remove(c, id) {
      order.push('db');
      assert.equal(c, 'users');
      db.users = db.users.filter((u) => u.id !== id);
      db.items = db.items.filter((i) => i.owner !== id); // what the real database does by itself (cascade)
    },
  };
  fs.writeFileSync(path.join(dir, 'allowed-emails.json'), JSON.stringify({ emails: ['ton@example.com', ' mai@example.com '] }));
  fs.writeFileSync(path.join(dir, 'terms-accepted.jsonl'), [{ user: MAI, email: 'mai@example.com', version: '1' }, { user: TON, email: 'ton@example.com', version: '1' }, { user: 'gone00000000009', email: 'mai@example.com', version: '1' }].map((r) => JSON.stringify(r) + '\n').join('') + 'a damaged line\n');
  const sent = createSentStore({ dir: path.join(dir, 'sent') });
  sent.save({ kind: 'summary-night', owner: MAI, subject: 'M1', html: 'private-m1' });
  sent.save({ kind: '5m', owner: TON, subject: 'T1', html: 'private-t1' });
  sent.save({ kind: '5m', owner: MAI, subject: 'M2', html: 'private-m2' });
  const pics = path.join(dir, 'user-profile');
  fs.mkdirSync(pics);
  for (const id of [MAI, TON]) fs.writeFileSync(path.join(pics, id + '.jpg'), id);
  const profiles = createProfiles({ dir: pics, pbUrl: 'http://pb' });
  const homeLinks = createHomeLinks({ dataDir: dir });
  const logs = [];
  const logger = { info: (ev, d) => logs.push({ ev, ...d }), warn() {} };
  const make = (over = {}) => createPeople({ pb, dataDir: dir, logger, sent, profiles, homeLinks, isMaster: (u) => u.id === BOSS, gmail: 'server@example.com', ...over });
  const everything = () => {
    const out = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(e.name + ' ' + fs.readFileSync(p, 'utf8')); } })(dir);
    return out.join('\n') + JSON.stringify(db);
  };
  return { dir, db, pb, order, sent, profiles, homeLinks, logs, make, everything };
}

test('delete a person: first it says what is kept, counts only', async () => {
  const w = world();
  assert.deepEqual(await w.make().about(MAI), { id: MAI, first: 'Mai', master: false, items: 2, bids: 1, emails: 2, picture: true, terms: true });
  assert.equal((await w.make().about(BOSS)).master, true);
  await assert.rejects(w.make().about('x" || id != "'), { status: 400 });
  await assert.rejects(w.make().about('nobody000000009'), { status: 404 });
});

test('delete a person: a wrong name, no name or the master account changes nothing', async () => {
  const w = world();
  const before = w.everything();
  for (const name of ['', undefined, 'Ma', 'Ton', 'Mai Shop!']) await assert.rejects(w.make().remove({ id: MAI, name }), { status: 400 });
  await assert.rejects(w.make().remove({ id: BOSS, name: 'Krit' }), { status: 409 });
  await assert.rejects(w.make().remove({ id: 'nobody000000009', name: 'x' }), { status: 404 });
  assert.equal(w.everything(), before);
  assert.deepEqual(w.order, []);
});

test('delete a person: everything about them goes, everyone else stays', async () => {
  const w = world();
  const oldHome = homeLink('https://pc.example.ts.net', SECRET, MAI);
  const r = await w.make().remove({ id: MAI, name: ' mai ' });
  assert.deepEqual(r, { ok: true, first: 'Mai', gmail: 'https://mail.google.com/mail/?authuser=server%40example.com#search/in%3Asent%20to%3Amai%40example.com%20%22Buyee%20Watch%22' });

  const left = w.everything();
  assert.ok(!/mai@example\.com/i.test(left), 'their address is nowhere');
  assert.ok(!left.includes('private-m') && !left.includes('"M1"') && !left.includes('Mai Shop'));
  assert.equal(w.profiles.has(MAI), false);
  assert.deepEqual(w.db.items.map((i) => i.id), ['i3']);

  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.dir, 'allowed-emails.json'), 'utf8')).emails, ['ton@example.com']);
  const terms = fs.readFileSync(path.join(w.dir, 'terms-accepted.jsonl'), 'utf8');
  assert.ok(terms.includes(TON) && terms.includes('a damaged line'));
  assert.equal(w.profiles.has(TON), true);
  assert.deepEqual(w.sent.list({ owner: TON }).map((e) => e.subject), ['T1']);
  assert.equal(w.sent.list({ owner: MAI }).length, 0);

  // The link in their old emails is closed by itself, not only because the account is gone.
  const home = createHome({ pb: w.pb, secret: SECRET, linkNo: w.homeLinks.number });
  const q = Object.fromEntries(new URL(oldHome).searchParams);
  await assert.rejects(home.data(q), { status: 403 });
  await assert.rejects(home.lookup(q), { status: 403 });

  assert.deepEqual(w.logs, [{ ev: 'person.deleted', owner: MAI }], 'the log says it was done, without a name or an address');
  await assert.rejects(w.make().remove({ id: MAI, name: 'Mai' }), { status: 404 }, 'a second press');
});

test('delete a person: an account without an email never touches others, and opens no Gmail search', async () => {
  const w = world();
  w.db.users.push({ id: 'noemail00000004', name: 'Noi', email: '' });
  fs.appendFileSync(path.join(w.dir, 'terms-accepted.jsonl'), JSON.stringify({ user: TON, email: '', version: '1' }) + '\n');
  assert.deepEqual(await w.make().remove({ id: 'noemail00000004', name: 'Noi' }), { ok: true, first: 'Noi', gmail: '' });
  assert.equal(fs.readFileSync(path.join(w.dir, 'terms-accepted.jsonl'), 'utf8').split('\n').filter((l) => l.includes(TON)).length, 2, "Ton's lines stay, also the one without an address");
});

test('delete a person: the account goes last, so a busy file only means pressing again', async () => {
  const w = world();
  const busy = { ...w.sent, remove: () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } };
  await assert.rejects(w.make({ sent: busy }).remove({ id: MAI, name: 'Mai' }));
  assert.ok(w.db.users.some((u) => u.id === MAI), 'still in the list, so the button is still there');
  assert.equal((await w.make().remove({ id: MAI, name: 'Mai' })).ok, true);
  assert.ok(!/mai@example\.com/i.test(w.everything()));

  const d = world();
  fs.writeFileSync(path.join(d.dir, 'allowed-emails.json'), '{"emails":[oops');
  const before = d.everything();
  await assert.rejects(d.make().remove({ id: MAI, name: 'Mai' }), { status: 500 });
  assert.equal(d.everything(), before, 'a damaged invite list stops it before anything changes');
});

test('sent copies: removing one person never touches the server Gmail copies', () => {
  const w = world();
  w.sent.save({ kind: 'downtime', owner: '', subject: 'S', html: 'server' });
  assert.throws(() => w.sent.remove(''), /No owner/);
  assert.equal(w.sent.remove(MAI), 2);
  assert.equal(w.sent.remove(MAI), 0);
  assert.equal(w.sent.list({ owner: '' }).length, 1);
});

test('Home links: links already sent keep working after the update', () => {
  const v1 = crypto.createHmac('sha256', SECRET).update('home:' + MAI + ':v1').digest('hex').slice(0, 32); // 0.7.51 to 0.7.65
  assert.equal(signFor(SECRET, MAI), v1);
  assert.equal(signFor(SECRET, MAI, createHomeLinks({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'hl-')) }).number(MAI)), v1);
});

test('New Home link: closes the old links of that person only, and the digest has the new one', async () => {
  const w = world();
  const home = createHome({ pb: { ...w.pb, list: async (c, o) => (c === 'history' ? [] : w.pb.list(c, o)) }, secret: SECRET, linkNo: w.homeLinks.number });
  const old = { u: MAI, s: signFor(SECRET, MAI) };
  const oldView = { u: MAI, v: viewSignFor(SECRET, MAI) };
  const ton = { u: TON, s: signFor(SECRET, TON) };
  assert.equal((await home.data(old)).user.first, 'Mai');

  assert.deepEqual(await w.make().newHomeLink({ id: MAI }), { ok: true, first: 'Mai' });
  await assert.rejects(home.data(old), { status: 403 });
  await assert.rejects(home.setPriority(old, { i: 'item00000000001', p: 'high' }), { status: 403 });
  await assert.rejects(home.data(oldView), { status: 403 });
  assert.equal((await home.data(ton)).user.first, 'Ton', 'nobody else is touched');

  const fresh = home.link('https://pc.example.ts.net', MAI);
  assert.equal((await home.data(Object.fromEntries(new URL(fresh).searchParams))).user.first, 'Mai');
  assert.equal((await home.data(Object.fromEntries(new URL('https://x' + home.viewLink('', MAI)).searchParams))).view, true);

  const t = Date.parse('2026-12-26T15:30:00Z');
  const mail = buildSummary({ slot: 'night', user: { id: MAI, name: 'Mai', email: 'mai@example.com' }, items: [{ id: 'i1', owner: MAI, status: 'running', alert_1h: true, auction_id: 'a1', title_en: 'Obi', price: 1000, end_time: new Date(t + 3600e3).toISOString() }], t, times: parseTimes(''), linkBase: 'https://pc.example.ts.net', secret: SECRET, homeNo: w.homeLinks.number(MAI) });
  assert.ok(mail.html.includes(fresh.replace(/&/g, '&amp;')));
  assert.ok(!mail.html.includes(signFor(SECRET, MAI)));

  await w.make().newHomeLink({ id: MAI });
  await assert.rejects(home.data(Object.fromEntries(new URL(fresh).searchParams)), { status: 403 }, 'and again');
  assert.deepEqual(readLines(path.join(w.dir, 'home-links.jsonl')).map((r) => [r.user, r.n]), [[MAI, 2], [MAI, 3]]);
  await assert.rejects(w.make().newHomeLink({ id: 'nobody000000009' }), { status: 404 });
});

test('Home links: a cut-off line or a file that cannot be read never opens a closed link', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hl-'));
  const h = createHomeLinks({ dataDir: dir });
  h.renew(MAI);
  fs.appendFileSync(path.join(dir, 'home-links.jsonl'), '\n{"user":"mai0000');
  assert.equal(h.number(MAI), 2);
  assert.equal(h.renew(MAI), 3);
  assert.equal(h.number(MAI), 3, 'the cut-off line did not spoil the next one');
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'hl-'));
  fs.mkdirSync(path.join(bad, 'home-links.jsonl')); // reading a folder fails, like a busy file
  assert.throws(() => createHomeLinks({ dataDir: bad }).number(MAI));
});

test('sign-in: someone not invited leaves no account behind; an account that was there is never touched', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-'));
  fs.writeFileSync(path.join(dir, 'allowed-emails.json'), JSON.stringify({ emails: ['friend@example.com'] }));
  const forgotten = [];
  const say = (record, isNew) => async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ token: 't', record, meta: { isNew } }) });
  const door = (record, isNew, forget = async (id) => forgotten.push(id)) => createExtApi({ dataDir: dir, pbUrl: 'http://pb', forget, fetchImpl: say(record, isNew) }).pb({ method: 'POST', path: '/api/collections/users/auth-with-oauth2', body: {} });
  const now = '2026-12-26 01:00:00.000Z';
  await assert.rejects(door({ id: 'str000000000001', email: 'nobody@example.com', created: now }, true), { status: 403 });
  await assert.rejects(door({ id: 'was000000000002', email: 'was@example.com', created: now }, false), { status: 403 });
  assert.equal((await door({ id: 'frd000000000003', email: 'Friend@example.com', created: now }, true)).status, 200);
  assert.deepEqual(forgotten, ['str000000000001']);
  await assert.rejects(door({ id: 'str000000000001', email: 'nobody@example.com', created: now }, true, async () => { throw new Error('busy'); }), { status: 403 }, 'still refused when the clean-up fails');
});

test('the new console routes refuse calls that are not from the console', () => {
  const flows = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'node-red', 'data', 'flows.json'), 'utf8'));
  for (const url of ['/monitor/person/link', '/monitor/person/delete']) {
    const inn = flows.find((n) => n.type === 'http in' && n.url === url);
    assert.equal(inn.method, 'post');
    assert.match(flows.find((n) => n.id === inn.wires[0][0]).func, /X-Buyee-Watch'\) !== 'monitor'/);
  }
});
