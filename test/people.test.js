'use strict';
// People without the extension (v0.7.62): their own account by Gmail, and items added for them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPeople } = require('../node-red/data/lib/people');

const U = 'user00000000009';
function setup(users = [], items = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppl-'));
  const made = [];
  const patched = [];
  const pb = {
    async list(c, { filter }) {
      const v = [...filter.matchAll(/(\w+) = "([^"]*)"/g)];
      return (c === 'users' ? users : items).filter((r) => v.every(([, k, x]) => r[k] === x));
    },
    async create(c, d) { const r = { id: c === 'users' ? U : 'item00000000009', ...d }; made.push([c, d]); (c === 'users' ? users : items).push(r); return r; },
    async update(c, id, d) { patched.push([c, id, d]); return { id }; },
  };
  const file = path.join(dir, 'allowed-emails.json');
  return { people: createPeople({ pb, dataDir: dir }), made, patched, file, list: () => JSON.parse(fs.readFileSync(file, 'utf8')).emails };
}

test('people: adding someone makes one account with their own Gmail and invites them', async () => {
  const s = setup();
  fs.writeFileSync(s.file, '\ufeff{"emails":["first@example.com"]}');
  const r = await s.people.add({ email: ' Non.Watch@Example.com ', name: ' Non <b>' });
  assert.deepEqual(r, { ok: true, id: U, name: 'Non b', existing: false });
  const [c, d] = s.made[0];
  assert.equal(c, 'users');
  assert.equal(d.email, 'non.watch@example.com');
  assert.equal(d.emailVisibility, false);
  assert.ok(d.password.length >= 40 && d.password === d.passwordConfirm, 'a random password nobody knows');
  assert.ok(!JSON.stringify(r).includes(d.password), 'never sent to the page');
  assert.deepEqual(s.list(), ['first@example.com', 'non.watch@example.com'], 'earlier invitations stay');
  const again = await s.people.add({ email: 'non.watch@example.com' });
  assert.equal(again.existing, true);
  assert.equal(s.made.length, 1, 'no second account');
  assert.equal(s.list().length, 2);
});

test('people: bad input and a damaged invite list change nothing', async () => {
  const s = setup();
  for (const email of ['', 'non', 'non@', 'a@b', 'x" || id != "@example.com', 'a b@example.com']) await assert.rejects(s.people.add({ email, name: 'Non' }), { status: 400 });
  assert.equal(fs.existsSync(s.file), false);
  fs.writeFileSync(s.file, '{"emails":[oops');
  await assert.rejects(s.people.add({ email: 'non@example.com', name: 'Non' }), { status: 500 });
  assert.equal(fs.readFileSync(s.file, 'utf8'), '{"emails":[oops');
  assert.equal(s.made.length, 0);
});

test('people: watching for someone puts the item on THEIR list, with reminders on', async () => {
  const s = setup([], []);
  const r = await s.people.watch({ owner: U, link: 'https://buyee.jp/item/jdirectitems/auction/k1255119019?x=1' });
  assert.equal(r.existing, false);
  assert.deepEqual(s.made[0], ['items', { owner: U, auction_id: 'k1255119019', url: 'https://buyee.jp/item/jdirectitems/auction/k1255119019', status: 'new', priority: 'normal', alert_1h: true, alert_5m: true, alert_jump: true }]);
  assert.equal((await s.people.watch({ owner: U, link: 'k1255119019' })).existing, true);
  assert.equal(s.made.length, 1);
  await assert.rejects(s.people.watch({ owner: U, link: 'https://buyee.jp/' }), { status: 400 });
  await assert.rejects(s.people.watch({ owner: 'x" || 1', link: 'k1255119019' }), { status: 400 });
});

test('people: High stays High, Low becomes Normal, ended says so', async () => {
  const s = setup([], [{ id: 'a', owner: U, auction_id: 'k1255119019', priority: 'high', status: 'running' }, { id: 'b', owner: U, auction_id: 'k1255119018', priority: 'low', status: 'running' }, { id: 'c', owner: U, auction_id: 'k1255119017', status: 'ended' }]);
  await s.people.watch({ owner: U, link: 'k1255119019' });
  await s.people.watch({ owner: U, link: 'k1255119018' });
  assert.equal(s.patched[0][2].priority, undefined);
  assert.equal(s.patched[1][2].priority, 'normal');
  await assert.rejects(s.people.watch({ owner: U, link: 'k1255119017' }), { status: 409 });
});

test('people: both console routes refuse calls that are not from the console', () => {
  const flows = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'node-red', 'data', 'flows.json'), 'utf8'));
  for (const url of ['/monitor/person', '/monitor/watch']) {
    const inn = flows.find((n) => n.type === 'http in' && n.url === url);
    assert.equal(inn.method, 'post');
    const fn = flows.find((n) => n.id === inn.wires[0][0]);
    assert.match(fn.func, /X-Buyee-Watch'\) !== 'monitor'/);
  }
});
