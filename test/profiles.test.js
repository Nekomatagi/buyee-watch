'use strict';
// Customer profile pictures (v0.7.29).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createProfiles, tokenUserId, biggerPicture } = require('../node-red/data/lib/profiles');

const tok = (id) => 'h.' + Buffer.from(JSON.stringify({ id, type: 'auth' })).toString('base64url') + '.s';
const pic = { ok: true, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };

test('profiles: a real sign-in saves the Google picture (256 px) once per user', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
  const calls = [];
  const p = createProfiles({ dir, pbUrl: 'http://pb', fetchImpl: async (u, o) => (calls.push(u), u.startsWith('http://pb') ? { ok: o.headers.Authorization === tok('abcdefghijklmno') } : pic) });
  const r = await p.save({ token: tok('abcdefghijklmno'), url: 'https://lh3.googleusercontent.com/a/xyz=s96-c' });
  assert.equal(r.ok, true);
  assert.equal(calls[1], 'https://lh3.googleusercontent.com/a/xyz=s256-c');
  assert.ok(p.has('abcdefghijklmno'));
  assert.equal(p.image('abcdefghijklmno').type, 'image/jpeg');
});

test('profiles: refuses fake sign-ins, other websites and odd ids', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
  const p = createProfiles({ dir, pbUrl: 'http://pb', fetchImpl: async (u) => (u.startsWith('http://pb') ? { ok: false } : pic) });
  await assert.rejects(p.save({ token: tok('abcdefghijklmno'), url: 'https://lh3.googleusercontent.com/a/x' }), /not accepted/);
  await assert.rejects(p.save({ token: 'junk', url: 'https://lh3.googleusercontent.com/a/x' }), /Not signed in/);
  const ok = createProfiles({ dir, pbUrl: 'http://pb', fetchImpl: async () => ({ ok: true }) });
  await assert.rejects(ok.save({ token: tok('abcdefghijklmno'), url: 'http://127.0.0.1:8090/secret' }), /Only Google/);
  assert.throws(() => p.image('../x'), /Unknown/);
  assert.equal(tokenUserId(tok('bad')), '');
  assert.equal(biggerPicture('https://lh3.googleusercontent.com/a/x=s96-c'), 'https://lh3.googleusercontent.com/a/x=s256-c');
});
