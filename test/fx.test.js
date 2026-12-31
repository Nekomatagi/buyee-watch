'use strict';
// Baht at Buyee's own rate (v0.7.44).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createFx, rateFromPair } = require('../node-red/data/lib/fx');

// A PocketBase-style sign-in token for user rec000000000001 (only the middle part is read).
const TOKEN = 'x.' + Buffer.from(JSON.stringify({ id: 'rec000000000001' })).toString('base64url') + '.y';
const fakeFetch = (market) => async (url) => {
  if (url.includes('open.er-api.com')) return { ok: true, json: async () => ({ rates: { THB: market } }) };
  if (url.includes('/api/collections/users/records/rec000000000001')) return { ok: true };
  return { ok: false };
};

test('fx (v0.7.44): Buyee pair → exact rate; estimate until then; learns the markup; refuses odd reports', async () => {
  assert.equal(rateFromPair(7000, 1566.81), 0.22383, 'Buyee 4 Dec: 7,000 YEN (1,566.81฿)');
  assert.equal(rateFromPair(701000, 156904.83), 0.22383);
  assert.equal(rateFromPair(500, 111.92), null, 'small prices are not exact enough');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-'));
  let t = Date.parse('2026-12-04T08:00:00Z');
  const fx = createFx({ dataDir: dir, pbUrl: 'http://pb', markupPct: 5.8, fetchImpl: fakeFetch(0.211495), now: () => t });

  assert.equal(await fx.rate(), 0.223762, 'no report yet: market + 5.8%');
  assert.equal((await fx.info()).source, 'estimate');

  await assert.rejects(fx.report({ token: 'bad', yen: 7000, baht: 1566.81 }), /Not signed in/);
  await assert.rejects(fx.report({ token: TOKEN, yen: 7000, baht: 2500 }), /too far/);
  const r = await fx.report({ token: TOKEN, yen: 7000, baht: 1566.81 });
  assert.deepEqual([r.rate, r.changed], [0.22383, true]);
  assert.equal(await fx.rate(), 0.22383, 'exactly Buyee');
  assert.equal((await fx.info()).source, 'buyee');
  assert.equal((await fx.report({ token: TOKEN, yen: 20000, baht: 4476.6 })).changed, false, 'same rate again: nothing to save');

  // Kept across a restart.
  const again = createFx({ dataDir: dir, pbUrl: 'http://pb', fetchImpl: fakeFetch(0.211495), now: () => t });
  assert.equal(await again.rate(), 0.22383);

  // No report for 36 hours: back to an estimate, with the markup learned from Buyee (5.8%), not the default.
  t += 37 * 3600e3;
  const later = createFx({ dataDir: dir, pbUrl: 'http://pb', markupPct: 0, fetchImpl: fakeFetch(0.2), now: () => t });
  const i = await later.info();
  assert.deepEqual([i.source, i.markupPct, i.rate], ['estimate', 5.8, 0.21160]);
});
