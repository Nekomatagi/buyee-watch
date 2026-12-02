'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLogger, redact, maskEmail } = require('../node-red/data/lib/log');
const { createJobs } = require('../node-red/data/lib/jobs');

test('redact: hides secrets and tokens, masks emails', () => {
  const out = redact({ clientSecret: 'GOCSPX-x', refresh_token: 'r', Authorization: 'a', to: 'someone@gmail.com', note: 'mail buyer@example.com now' });
  assert.equal(out.clientSecret, '[hidden]');
  assert.equal(out.refresh_token, '[hidden]');
  assert.equal(out.Authorization, '[hidden]');
  assert.equal(out.to, 's***@gmail.com');
  assert.equal(out.note, 'mail b***@example.com now');
  assert.equal(maskEmail('no email here'), 'no email here');
});

test('logger: one JSON line per event in a daily file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-'));
  const log = createLogger({ dir, now: () => new Date('2026-12-02T12:00:00Z') });
  log.info('email.sent', { kind: '5m', to: 'a.person@example.com' });
  log.error('email.failed', { error: new Error('Gmail send failed: HTTP 401') });
  const lines = fs.readFileSync(path.join(dir, '2026-12-02.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].ev, 'email.sent');
  assert.equal(lines[0].to, 'a***@example.com');
  assert.equal(lines[1].lvl, 'error');
  assert.match(lines[1].error, /HTTP 401/);
});

test('logger: deletes files older than keepDays and keeps size under the cap', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-'));
  fs.writeFileSync(path.join(dir, '2026-08-01.jsonl'), 'x\n'); // too old
  fs.writeFileSync(path.join(dir, '2026-11-30.jsonl'), 'y'.repeat(600));
  fs.writeFileSync(path.join(dir, '2026-12-01.jsonl'), 'z'.repeat(600)); // today, never deleted
  const log = createLogger({ dir, keepDays: 90, maxBytes: 1000, now: () => new Date('2026-12-01T12:00:00Z') });
  const deleted = log.prune();
  assert.deepEqual(deleted.sort(), ['2026-08-01.jsonl', '2026-11-30.jsonl']);
  assert.ok(fs.existsSync(path.join(dir, '2026-12-01.jsonl')));
});

test('jobs: alert email is written to the event log', async () => {
  const now = new Date('2026-12-02T13:00:00Z');
  const end = new Date(now.getTime() + 4 * 60000).toISOString();
  const events = [];
  const logger = { info: (ev, d) => events.push({ ev, ...d }), warn: (ev, d) => events.push({ ev, ...d }), error: (ev, d) => events.push({ ev, ...d }) };
  const db = { items: [{ id: 'r1', auction_id: 'x1', status: 'running', end_time: end, alert_5m: true, notified_5m_for: '' }], history: [] };
  const pb = {
    list: async () => db.items.filter((i) => i.status === 'running').map((i) => ({ ...i })),
    create: async (c, d) => db[c].push(d),
    update: async (c, id, d) => Object.assign(db[c].find((i) => i.id === id), d),
  };
  const jobs = createJobs({
    pb, logger, ai: { translateTitle: async () => 't', summarize: async () => 's' }, sleep: async () => {}, now: () => now,
    readItem: async () => ({ status: 'running', endTime: end, price: 3000, bids: 5, title: 't' }),
    mailer: { send: async () => {} },
  });
  await jobs.tick();
  assert.ok(events.find((e) => e.ev === 'email.sent' && e.kind === '5m' && e.auction === 'x1'));
});
