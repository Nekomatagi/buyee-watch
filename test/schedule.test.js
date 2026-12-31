'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { nextCheck, mergeRules } = require('../node-red/data/lib/schedule');
const rules = require('../check-rules.json');

const END = new Date('2026-12-05T13:00:00Z');
const at = (msBeforeEnd) => new Date(END.getTime() - msBeforeEnd);
const H = 3600e3;
const M = 60e3;
const S = 1e3;
const gap = (r, now) => (r.at.getTime() - now.getTime()) / 1000;

test('rules file loads and matches the agreed plan', () => {
  const r = mergeRules(rules);
  assert.equal(r.moreThan48h.every, 1800);
  assert.equal(r.moreThan48h.upTo, 7200);
  assert.equal(r.from1hTo48h.every, 300);
  assert.equal(r.from1hTo48h.upTo, 900);
  assert.equal(r.lastHour.every, 60);
  assert.equal(r.last5Min.every, 5);
});

test('more than 48 h left: 30 min, stretching to 2 h while nothing changes', () => {
  const now = at(100 * H);
  let r = nextCheck({ endTime: END, now, changed: true });
  assert.equal(r.every, 1800);
  r = nextCheck({ endTime: END, now, changed: false, lastEvery: 1800 });
  assert.equal(r.every, 3600);
  r = nextCheck({ endTime: END, now, changed: false, lastEvery: 3600 });
  assert.equal(r.every, 7200);
  r = nextCheck({ endTime: END, now, changed: false, lastEvery: 7200 });
  assert.equal(r.every, 7200, 'never more than 2 h');
  r = nextCheck({ endTime: END, now, changed: true, lastEvery: 7200 });
  assert.equal(r.every, 1800, 'a change goes back to 30 min');
});

test('48 h to 1 h: 5 min, stretching to 15 min, back to 5 on a change', () => {
  const now = at(10 * H);
  assert.equal(nextCheck({ endTime: END, now, changed: false, lastEvery: 300 }).every, 600);
  assert.equal(nextCheck({ endTime: END, now, changed: false, lastEvery: 600 }).every, 900);
  assert.equal(nextCheck({ endTime: END, now, changed: false, lastEvery: 900 }).every, 900);
  assert.equal(nextCheck({ endTime: END, now, changed: true, lastEvery: 900 }).every, 300);
  // Coming from the slow phase (2 h gap) starts again at 5 min.
  assert.equal(nextCheck({ endTime: END, now, changed: false, lastEvery: 7200 }).every, 300);
});

test('last hour every minute, last 5 minutes every 5 seconds', () => {
  assert.equal(nextCheck({ endTime: END, now: at(30 * M) }).every, 60);
  assert.equal(nextCheck({ endTime: END, now: at(4 * M) }).every, 5);
  assert.equal(gap(nextCheck({ endTime: END, now: at(4 * M) }), at(4 * M)), 5);
});

test('never sleeps past a moment that matters', () => {
  // 49 h left with a 2 h gap: wakes exactly when 48 h are left.
  let now = at(49 * H);
  let r = nextCheck({ endTime: END, now, changed: false, lastEvery: 3600 });
  assert.equal(r.at.getTime(), at(48 * H).getTime());
  // 1 h 3 min left with a 15 min gap: wakes at exactly 1 h left (for the "1 hour left" email).
  now = at(63 * M);
  r = nextCheck({ endTime: END, now, changed: false, lastEvery: 900 });
  assert.equal(r.at.getTime(), at(H).getTime());
  // 5 min 30 s left: wakes at exactly 5 min left (for the "5 min left" email).
  now = at(5 * M + 30 * S);
  r = nextCheck({ endTime: END, now });
  assert.equal(r.at.getTime(), at(5 * M).getTime());
  // 3 s left: the next read lands just after the end (at most 5 s after it).
  now = at(3 * S);
  r = nextCheck({ endTime: END, now });
  assert.ok(r.at > END && r.at.getTime() <= END.getTime() + 5 * S);
});

test('after the end: read again in 5 s until the page says ended, then stop', () => {
  const now = new Date(END.getTime() + 10 * S);
  assert.equal(gap(nextCheck({ endTime: END, now }), now), 5);
  assert.equal(nextCheck({ endTime: END, now, ended: true }), null);
});

test('an auto-extend moves the end, so the 5-second checks keep going', () => {
  const now = at(-2 * S); // 2 s after the old end
  const newEnd = new Date(END.getTime() + 5 * M); // Yahoo added 5 minutes
  const r = nextCheck({ endTime: newEnd, now });
  assert.equal(r.every, 5);
});

test('a whole auction from 3 days out costs about 300 reads, not 17,000', () => {
  // Walk the clock forward exactly as the scheduler would, with no price changes until the last hour.
  let now = at(72 * H);
  let lastEvery = 0;
  let reads = 0;
  for (;;) {
    const left = END.getTime() - now.getTime();
    const changed = left < H; // bidding starts in the last hour
    const r = nextCheck({ endTime: END, now, changed, lastEvery, ended: left < -5 * S });
    reads++;
    if (!r) break;
    now = r.at;
    lastEvery = r.every;
  }
  // Every 5 s for 3 days would be about 52,000 reads, and every 15 s about 17,000.
  assert.ok(reads < 400, 'reads: ' + reads);
  assert.ok(reads > 100, 'reads: ' + reads);
});

test('schedule: a read is booked exactly at 15 minutes left (v0.7.15)', () => {
  const end = new Date('2026-12-02T11:15:00Z');
  // 20 min left, last-hour phase reads every minute; at 15:30 left the next read is the 15:00 mark.
  const n = nextCheck({ endTime: end.toISOString(), now: new Date(end - 15.5 * 60e3) });
  assert.equal(n.at.toISOString(), new Date(end - 15 * 60e3).toISOString());
});

test('reading by priority (v0.7.42): Low and Normal read less, but all keep the key marks and the final read', () => {
  const { nextCheck } = require('../node-red/data/lib/schedule');
  const now = new Date('2026-12-04T10:00:00Z');
  const endIn = (min) => new Date(now.getTime() + min * 60e3).toISOString();
  const gap = (level, min, o = {}) => (nextCheck({ endTime: endIn(min), now, level, ...o }).at - now) / 1000;
  assert.equal(gap('high', 40), 60);
  assert.equal(gap('normal', 40), 300);
  assert.equal(gap('low', 40), 900, 'Low: every 15 min in the last hour');
  assert.equal(gap('low', 20), 300, 'never past the 15-minute mark (5 min away)');
  assert.equal(gap('low', 3), 120);
  assert.equal(gap('high', 3), 5);
  assert.equal(gap('low', 600), 3600);
  assert.equal(gap('low', 1), 65, 'the final read 5 s after the end is never skipped');
  assert.equal(gap('normal', 70), 600, 'the 1-hour mark is kept');
});
