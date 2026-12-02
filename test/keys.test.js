'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const keys = require('../tools/google-keys');

const fakeGoogle = (status, body) => async () => ({ ok: status === 200, status, json: async () => body });

test('tail: shows only the last 4 characters', () => {
  assert.equal(keys.tail('GOCSPX-abcdefghijWXYZ'), '****WXYZ');
  assert.equal(keys.tail(''), '(none)');
});

test('readKeyFile: tells Gmail (Desktop) and sign-in (Web) keys apart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keys-'));
  const g = path.join(dir, 'client_secret_g.json');
  const w = path.join(dir, 'client_secret_w.json');
  fs.writeFileSync(g, JSON.stringify({ installed: { client_id: '1-a.apps', client_secret: 'S-gmail-1111' } }));
  fs.writeFileSync(w, JSON.stringify({ web: { client_id: '1-b.apps', client_secret: 'S-web-2222' } }));
  assert.equal(keys.readKeyFile(g).type, 'gmail');
  assert.equal(keys.readKeyFile(w).type, 'signin');
  assert.equal(keys.findKeyFiles([dir]).length, 2);
});

test('testSignInKey: bad code but good key = OK; bad key = rejected', async () => {
  assert.equal((await keys.testSignInKey({ id: 'x', secret: 'y' }, fakeGoogle(400, { error: 'invalid_grant' }))).ok, true);
  const bad = await keys.testSignInKey({ id: 'x', secret: 'y' }, fakeGoogle(401, { error: 'invalid_client' }));
  assert.equal(bad.ok, false);
  assert.match(bad.why, /rejected/);
});

test('testGmailKey: token refresh decides', async () => {
  assert.equal((await keys.testGmailKey({ id: 'x', secret: 'y', refreshToken: 'r' }, fakeGoogle(200, {}))).ok, true);
  assert.match((await keys.testGmailKey({ id: 'x', secret: 'y', refreshToken: 'r' }, fakeGoogle(401, { error: 'invalid_client' }))).why, /rejected/);
  assert.match((await keys.testGmailKey({ id: 'x', secret: 'y', refreshToken: 'r' }, fakeGoogle(400, { error: 'invalid_grant' }))).why, /connect-gmail/);
  assert.equal((await keys.testGmailKey({ id: 'x', secret: 'y' })).ok, false); // not connected yet
});

test('planCleanup: deletes copies and old keys, keeps a new key not installed yet', () => {
  const files = [
    { type: 'signin', secret: 'new-key-NEW1', file: 'a' }, // newest, not installed yet
    { type: 'signin', secret: 'leaked-OLD1', file: 'b' }, // older sign-in key
    { type: 'gmail', secret: 'gmail-USE1', file: 'c' }, // in use
    { type: 'gmail', secret: 'gmail-OLD2', file: 'd' }, // replaced
  ];
  const plan = keys.planCleanup(files, { GMAIL_CLIENT_SECRET: 'gmail-USE1' }, {});
  const keep = plan.filter((f) => f.keep).map((f) => f.file);
  assert.deepEqual(keep, ['a']);
  assert.equal(plan.find((f) => f.file === 'c').inUse, true);
});

test('planCleanup: once the new sign-in key is installed, every file can go', () => {
  const files = [{ type: 'signin', secret: 'new-key-NEW1', file: 'a' }, { type: 'signin', secret: 'leaked-OLD1', file: 'b' }];
  const plan = keys.planCleanup(files, {}, { signin: { keyEnds: 'NEW1' } });
  assert.equal(plan.filter((f) => f.keep).length, 0);
});

test('setEnv: replaces one line, keeps the rest', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'env-')), '.env');
  fs.writeFileSync(f, 'A=1\nGMAIL_CLIENT_SECRET=old\nB=2\n');
  keys.setEnv({ GMAIL_CLIENT_SECRET: 'new' }, f);
  assert.equal(fs.readFileSync(f, 'utf8'), 'A=1\nGMAIL_CLIENT_SECRET=new\nB=2\n');
});
