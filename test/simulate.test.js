'use strict';
// v0.7.2 tester simulator: pretend Yahoo, pretend users, real scheduler.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createMarket, increment } = require('../tools/sim/market');
const { makeScript, run } = require('../tools/sim/world');
const { simulate, loadSet } = require('../tools/simulate');

// Set 1 is frozen, so these numbers never move.
const samples = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tools', 'sim', 'sets', 'set1-2026-12-02-am', 'samples.json'), 'utf8'));
const START = '2026-12-02T01:10:00Z';
const MIN = 60e3;

test('test sets: set 1 loads by name; a set can bring the CEO\'s own picks', async () => {
  assert.equal(loadSet('set1-2026-12-02-am').samples.searches.length, 22);
  assert.throws(() => loadSet('nope'), /No test set/);
  const picks = ['x1254173108', 't1253765629', 'k1253817626'];
  const r = await simulate({ days: 0.1, seed: 3, samples, ceoPicks: picks });
  assert.equal(r.ceoStart, 3);
});

test('samples: 22 real searches, 204 auctions with valid Yahoo IDs', () => {
  assert.equal(samples.searches.length, 22);
  const all = samples.searches.flatMap((s) => s.auctions);
  assert.equal(all.length, 204);
  for (const [id, price, bids, left] of all) {
    assert.match(id, /^(?:[a-z]\d{9,11}|\d{10})$/);
    assert.ok(price > 0 && bids >= 0 && left > 0);
  }
});

test('market: Yahoo bid steps, prices never go down, and the story does not depend on how often we look', () => {
  assert.equal(increment(500), 10);
  assert.equal(increment(3000), 100);
  assert.equal(increment(60000), 1000);
  const t0 = Date.parse(START);
  const a = createMarket({ samples, start: t0, seed: 1 });
  const b = createMarket({ samples, start: t0, seed: 1 });
  const id = 'x1254173108'; // 83 bids in the sample
  let last = 0;
  for (let t = t0; t < t0 + 3 * 24 * 3600e3; t += 7 * MIN) {
    const p = a.page(id, t);
    assert.ok(p.price >= last);
    last = p.price;
  }
  const end = t0 + 3 * 24 * 3600e3;
  assert.deepEqual(a.page(id, end), b.page(id, end)); // b was never looked at in between
});

test('script: random but valid actions', () => {
  const script = makeScript({ samples, start: START, days: 1, seed: 7 });
  const market = createMarket({ samples, start: Date.parse(START), seed: 7 });
  const watching = new Map();
  let adds = 0;
  for (const a of script.actions) {
    const mine = watching.get(a.user) || new Set();
    watching.set(a.user, mine);
    if (a.kind === 'add') {
      adds++;
      assert.ok(!mine.has(a.auction), 'no double watch');
      const x = market.truth(a.auction, a.t);
      assert.ok(!x.ended && !x.removed && x.end - a.t > 10 * MIN, 'only running auctions with 10+ minutes left');
      mine.add(a.auction);
    } else {
      assert.ok(mine.has(a.auction), a.kind + ' only on a watched item');
      if (a.kind === 'remove') mine.delete(a.auction);
    }
  }
  assert.equal(script.actions.filter((a) => a.user === 'ceo' && a.t === script.startMs).length, 77, 'CEO imports 77 items');
  assert.ok(script.users.length === 11 && adds > 77);
});

test('run: the real scheduler gets every final price right, and shared reads are never more', async () => {
  const script = makeScript({ samples, start: START, days: 0.25, seed: 3 });
  const perItem = await run({ samples, script, mode: 'per-item', seed: 3 });
  const again = await run({ samples, script, mode: 'per-item', seed: 3 });
  const shared = await run({ samples, script, mode: 'shared', seed: 3 });
  assert.equal(again.reads, perItem.reads, 'same seed, same result');
  assert.ok(perItem.reads > 0);
  assert.equal(perItem.finalRight, perItem.endedChecked);
  assert.equal(perItem.missedEnd, 0);
  assert.ok(shared.reads <= perItem.reads);
  assert.ok(perItem.last5MinGapSec.worst <= 30, 'reads every few seconds in the last 5 minutes');
});

test('run: a CAPTCHA slows reading down, never stops it, and sends one email', async () => {
  const r = await simulate({ days: 0.25, seed: 3, samples, start: START });
  const c = r.captcha;
  assert.ok(c.captchaHits > 0 && c.slowDowns > 0);
  assert.equal(c.slowDownEmails, 1);
  assert.ok(c.reads > r.perItem.reads * 0.5, 'reading went on');
  assert.equal(c.finalRight, c.endedChecked);
});
