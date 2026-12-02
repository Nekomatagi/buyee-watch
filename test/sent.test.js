'use strict';
// Copies of sent emails for the monitor (v0.7.22).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSentStore } = require('../node-red/data/lib/sent');

test('sent: keeps a copy per email, lists one customer newest first, reads it back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sent-'));
  let t = Date.parse('2026-12-02T12:00:00Z');
  const s = createSentStore({ dir, now: () => new Date(t) });
  const a = s.save({ kind: '5m', owner: 'u1', auction: 'x1', subject: '⏰ 5 min left — A', html: '<p>A</p>' });
  t += 60e3;
  s.save({ kind: '5m', owner: 'u2', auction: 'x2', subject: 'B', html: '<p>B</p>' });
  t += 60e3;
  const c = s.save({ kind: 'summary-evening', owner: 'u1', subject: 'C', html: '<p>C</p>' });
  const list = s.list({ owner: 'u1' });
  assert.deepEqual(list.map((e) => e.id), [c, a]);
  assert.equal(list[1].subject, '⏰ 5 min left — A');
  assert.equal(s.read(list[1].day, a), '<p>A</p>');
  assert.throws(() => s.read('../x', a), /Unknown email/);
  assert.throws(() => s.read(list[1].day, '../../secret'), /Unknown email/);
});

test('sent: copies older than 30 days are removed; a failing disk never stops an email', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sent-'));
  fs.mkdirSync(path.join(dir, '2026-10-01'));
  const s = createSentStore({ dir, now: () => new Date('2026-12-02T12:00:00Z') });
  s.save({ kind: '5m', owner: 'u1', subject: 'x', html: 'x' });
  assert.equal(fs.existsSync(path.join(dir, '2026-10-01')), false);
  const file = path.join(dir, 'a-file');
  fs.writeFileSync(file, 'x');
  const bad = createSentStore({ dir: path.join(file, 'x') }); // a folder inside a file: cannot be made
  assert.equal(bad.save({ kind: '5m', html: 'x' }), '');
});
