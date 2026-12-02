'use strict';
// Storage budget card (v0.7.27).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStorage, folderBytes } = require('../node-red/data/lib/storage');

const MB = 1024 ** 2;

test('storage: learns growth per day, says how long the budget lasts, flags unusual growth', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-'));
  const historyFile = path.join(dir, 'h.json');
  let t = new Date('2026-12-01T05:00:00Z');
  const sizes = { photos: 100 * MB, logs: 10 * MB };
  const s = createStorage({ budgetGB: 1, historyFile, now: () => t, cacheMs: 0, measure: async (d) => sizes[d], parts: [{ key: 'photos', name: 'Photos', dir: 'photos' }, { key: 'logs', name: 'Logs', dir: 'logs' }] });
  let r = await s.status();
  assert.equal(r.perDay, null, 'first day: still learning');
  for (let d = 1; d <= 3; d++) {
    t = new Date(t.getTime() + 86400e3);
    sizes.photos += 12 * MB;
    sizes.logs += d === 3 ? 200 * MB : 1 * MB; // logs jump on day 3
    r = await s.status();
  }
  assert.ok(r.perDay > 12 * MB);
  assert.ok(r.daysLeft > 0);
  assert.equal(r.rows.find((x) => x.key === 'logs').unusual, true);
  assert.equal(r.rows.find((x) => x.key === 'photos').unusual, false);
  assert.ok(r.usedPct > 0 && r.usedPct <= 100);
});

test('storage: folder sizes add up, a missing folder is 0', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-'));
  fs.mkdirSync(path.join(dir, 'a'));
  fs.writeFileSync(path.join(dir, 'a', 'x'), Buffer.alloc(1000));
  fs.writeFileSync(path.join(dir, 'y'), Buffer.alloc(500));
  assert.equal(await folderBytes(dir), 1500);
  assert.equal(await folderBytes(path.join(dir, 'nope')), 0);
});
