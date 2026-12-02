'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createUptime, buildDowntimeEmail, duration } = require('../node-red/data/lib/uptime');

function setup() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'up-')), 'data', 'heartbeat.json');
  let t = new Date('2026-12-01T13:26:00Z');
  const gaps = [];
  const up = createUptime({ file, now: () => t, onGap: (g) => gaps.push(g) });
  return { file, up, gaps, at: (iso) => (t = new Date(iso)) };
}

test('uptime: first start, normal minutes and a short restart send nothing', () => {
  const { file, up, gaps, at } = setup();
  assert.equal(up.beat(), null);
  assert.ok(fs.existsSync(file));
  at('2026-12-01T13:27:00Z');
  up.beat();
  at('2026-12-01T13:35:00Z'); // 8 minutes: a restart, not downtime
  up.beat();
  assert.equal(gaps.length, 0);
});

test('uptime: the real 1 Dec downtime is reported once', () => {
  const { up, gaps, at } = setup();
  up.beat(); // 13:26Z = 20:26 Thai
  at('2026-12-01T15:07:00Z'); // 22:07 Thai
  const gap = up.beat();
  assert.deepEqual(gap, { from: '2026-12-01T13:26:00.000Z', to: '2026-12-01T15:07:00.000Z', minutes: 101 });
  at('2026-12-01T15:08:00Z');
  up.beat();
  assert.equal(gaps.length, 1);
});

test('uptime: a broken heartbeat file or failing email never stops the beat', () => {
  const { file } = setup();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'not json');
  let t = new Date('2026-12-02T00:00:00Z');
  const up = createUptime({ file, now: () => t, onGap: () => { throw new Error('mail down'); } });
  assert.equal(up.beat(), null);
  t = new Date('2026-12-02T02:00:00Z');
  assert.equal(up.beat().minutes, 120);
  const up2 = createUptime({ file, now: () => new Date('2026-12-02T05:00:00Z'), onGap: () => Promise.reject(new Error('x')) });
  assert.equal(up2.beat().minutes, 180);
});

test('downtime email: Thai times and a short subject', () => {
  const mail = buildDowntimeEmail({ from: '2026-12-01T13:26:00.000Z', to: '2026-12-01T15:07:00.000Z', minutes: 101 });
  assert.equal(mail.subject, 'Buyee Watch was offline for 1 h 41 min');
  assert.match(mail.html, /1 Dec 20:26/);
  assert.match(mail.html, /1 Dec 22:07/);
  assert.equal(duration(45), '45 min');
  assert.equal(duration(120), '2 h');
});
