'use strict';
// The extension's door from any PC (v0.7.48).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createExtApi } = require('../node-red/data/lib/extapi');

const tok = (id) => 'x.' + Buffer.from(JSON.stringify({ id })).toString('base64url') + '.y';
const OLD = 'old000000000001'; // a customer from before the door
const FRIEND = 'frd000000000001';
const STRANGER = 'str000000000001';
const USERS = {
  [OLD]: { email: 'ceo@example.com', created: '2026-12-01 09:31:03.957Z' },
  [FRIEND]: { email: 'Friend@Example.com', created: '2026-12-06 02:00:00.000Z' },
  [STRANGER]: { email: 'nobody@example.com', created: '2026-12-06 03:00:00.000Z' },
};

function fakePb(calls) {
  return async (url, opt = {}) => {
    calls.push({ url, method: opt.method || 'GET', body: opt.body });
    const m = url.match(/\/users\/records\/(\w+)$/);
    if (m) return USERS[m[1]] ? { ok: true, json: async () => ({ id: m[1], ...USERS[m[1]] }) } : { ok: false };
    if (url.includes('auth-with-oauth2')) {
      const who = JSON.parse(opt.body).code;
      return { ok: true, status: 200, text: async () => JSON.stringify({ token: tok(who), record: { id: who, ...USERS[who] } }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ items: [], url }) };
  };
}

test('ext door (v0.7.48): only whitelisted calls, invited people, terms before writes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-'));
  fs.writeFileSync(path.join(dir, 'allowed-emails.json'), JSON.stringify({ emails: ['friend@example.com'] }));
  const calls = [];
  const ext = createExtApi({ dataDir: dir, pbUrl: 'http://pb', version: '0.7.48', fetchImpl: fakePb(calls), now: () => Date.parse('2026-12-06T05:00:00Z') });

  assert.deepEqual(ext.hello(), { app: 'buyee-watch', version: '0.7.48', terms: '1' });

  // Nothing else in PocketBase can be reached through the door.
  for (const [method, p] of [['POST', '/api/collections/_superusers/auth-with-password'], ['GET', '/api/collections/users/records'], ['DELETE', '/api/collections/items/records/abc000000000001'], ['GET', '/_/']]) {
    await assert.rejects(ext.pb({ method, path: p, token: tok(OLD) }), (e) => e.status === 404, method + ' ' + p);
  }

  // Sign-in: the invited friend gets a token; a stranger with a Google account does not.
  const ok = await ext.pb({ method: 'POST', path: '/api/collections/users/auth-with-oauth2', body: { code: FRIEND } });
  assert.equal(ok.status, 200);
  await assert.rejects(ext.pb({ method: 'POST', path: '/api/collections/users/auth-with-oauth2', body: { code: STRANGER } }), (e) => e.status === 403);
  // Customers from before the door need no invitation.
  assert.equal((await ext.pb({ method: 'POST', path: '/api/collections/users/auth-with-oauth2', body: { code: OLD } })).status, 200);

  // Reading own items is fine; adding one needs the terms first.
  assert.equal((await ext.pb({ method: 'GET', path: '/api/collections/items/records', query: 'perPage=1&filter=auction_id%3D%22x1%22', token: tok(FRIEND) })).status, 200);
  assert.ok(calls.some((c) => c.url === 'http://pb/api/collections/items/records?perPage=1&filter=auction_id%3D%22x1%22'));
  const add = { method: 'POST', path: '/api/collections/items/records', token: tok(FRIEND), body: { owner: FRIEND, auction_id: 'x1' } };
  await assert.rejects(ext.pb(add), (e) => e.status === 428 && e.terms === '1');
  assert.equal((await ext.termsStatus({ token: tok(FRIEND) })).accepted, false);

  // The tick box: old terms are refused, the current ones recorded with email and time.
  await assert.rejects(ext.acceptTerms({ token: tok(FRIEND), version: '0' }), (e) => e.status === 409);
  await assert.rejects(ext.acceptTerms({ token: tok(STRANGER), version: '1' }), (e) => e.status === 403);
  const a = await ext.acceptTerms({ token: tok(FRIEND), version: '1', agent: 'Chrome' });
  assert.equal(a.at, '2026-12-06T05:00:00.000Z');
  const line = JSON.parse(fs.readFileSync(path.join(dir, 'terms-accepted.jsonl'), 'utf8').trim());
  assert.deepEqual([line.user, line.email, line.version], [FRIEND, 'friend@example.com', '1']);
  assert.equal((await ext.termsStatus({ token: tok(FRIEND) })).accepted, true);

  assert.equal((await ext.pb(add)).status, 200, 'now it may add');
  await assert.rejects(ext.pb({ ...add, body: { owner: OLD, auction_id: 'x2' } }), (e) => e.status === 403, 'never into someone else\'s list');
  await assert.rejects(ext.pb({ method: 'PATCH', path: '/api/collections/items/records/abc000000000001', body: {} }), (e) => e.status === 401, 'not signed in');
});

test('cross-site rule (v0.7.63): only /ext, only the store extension; the console stays closed', () => {
  const { extCors, STORE_ORIGIN } = require('../node-red/data/lib/extapi');
  const ask = (path) => { let o; extCors({ path }, (e, x) => (o = x)); return o; };
  assert.deepEqual(ask('/ext/pb/api/collections/items/records').origin, [STORE_ORIGIN]);
  assert.deepEqual(ask('/ext/terms').allowedHeaders, ['Authorization', 'Content-Type']);
  assert.equal(ask('/ext/hello').origin, '*');
  for (const p of ['/monitor', '/monitor/person', '/home/x', '/alerts/item', '/extra', '/ext', '/fx/buyee', '']) assert.equal(ask(p).origin, false, p);
  // Read as text: loading settings.js would start the whole server.
  const settings = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'node-red', 'data', 'settings.js'), 'utf8');
  assert.match(settings, /httpNodeCors: require\('\.\/lib\/extapi'\)\.extCors,/);
});
