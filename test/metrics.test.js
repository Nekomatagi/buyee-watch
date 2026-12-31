'use strict';
// "Since you added it" numbers in alert emails (v0.7.13).
const test = require('node:test');
const assert = require('node:assert');
const { computeMetrics, duration, extensions } = require('../node-red/data/lib/metrics');
const mail = require('../node-red/data/lib/mail');

const bkk = (s) => Date.parse(s + '+07:00');
const iso = (t) => new Date(t).toISOString();
const row = (at, price, bids, end) => ({ checked_at: iso(bkk(at)), price, bids, end_time: iso(bkk(end)) });

// The 3DS LL from the CEO's design: added 16:38 at ¥3,110, ¥8,751 at 20:01, extended 3× to 20:20.
const added = '2026-12-01T16:38:00';
const history = [
  row('2026-12-01T16:38:00', 3110, 4, '2026-12-01T20:05:00'),
  row('2026-12-01T18:00:00', 5270, 12, '2026-12-01T20:05:00'),
  row('2026-12-01T19:00:00', 8751, 27, '2026-12-01T20:05:00'),
  row('2026-12-01T20:05:30', 9790, 30, '2026-12-01T20:10:00'),
  row('2026-12-01T20:10:30', 11614, 33, '2026-12-01T20:15:00'),
  row('2026-12-01T20:15:30', 14614, 35, '2026-12-01T20:20:00'),
];
const item = { id: 'r1', auction_id: 'v1254225027', title_en: 'Nintendo New 3DS LL, Metallic Black (system only)', created: iso(bkk(added)), start_price: 1, auto_extend: true };

test('metrics at 20:01 (5 min left): since added, last hour, watching for', () => {
  const m = computeMetrics({ item: { ...item, status: 'running', price: 8751, bids: 27, end_time: iso(bkk('2026-12-01T20:05:00')) }, history: history.slice(0, 3), t: bkk('2026-12-01T20:01:00') });
  assert.deepEqual(m.sinceAdded, { from: 3110, to: 8751, diff: 5641, pct: 181 });
  assert.equal(m.lastHour.diff, 0); // the last change was at 19:00
  assert.equal(duration(m.watchingMs), '3 h 23 min');
  assert.equal(m.extensions.count, 0);
  assert.equal(m.bars.length, 28);
  assert.equal(m.bars[m.bars.length - 1].price, 8751);
  assert.equal(m.bars[0].price, 3110);
});

test('metrics when it ended: final, extensions (3× · +15 min), last 20 minutes and their share of the rise', () => {
  const m = computeMetrics({ item: { ...item, status: 'ended', price: 14614, final_price: 14614, bids: 35, end_time: iso(bkk('2026-12-01T20:20:00')) }, history, t: bkk('2026-12-01T20:21:00') });
  assert.equal(m.sinceAdded.to, 14614);
  assert.equal(m.sinceAdded.pct, 370);
  assert.deepEqual({ count: m.extensions.count, extraMin: m.extensions.extraMin }, { count: 3, extraMin: 15 });
  assert.equal(m.last20.from, 8751); // price at 20:00
  assert.equal(m.lateShare, 51); // half of the rise came in the last 20 minutes
  assert.equal(duration(m.watchingMs), '3 h 42 min');
  assert.ok(m.bars.some((b) => b.extended) && !m.bars[0].extended);
});

test('metrics: nothing known yet = no block; old rows without an end time are fine', () => {
  assert.equal(computeMetrics({ item: { auction_id: 'x', price: 100, bids: 0, end_time: iso(Date.now()) }, history: [], t: NaN }), null);
  assert.equal(extensions([{ end: NaN }, { end: NaN }]).count, 0);
  assert.equal(duration(45 * 60e3), '45 min');
  assert.equal(duration(52 * 3600e3), '2 d 4 h');
});

test('final price email: the design\'s ended screen, in numbers', () => {
  const e = mail.buildEmail('ended', { ...item, status: 'running', price: 14614, final_price: 14614, bids: 35, end_time: iso(bkk('2026-12-01T20:20:00')) }, { rate: 0.2124, history, now: bkk('2026-12-01T20:21:00') });
  assert.equal(e.subject, '🏁 Ended — ¥14,614 · Nintendo New 3DS LL, Metallic Black');
  assert.equal(e.preheader, '฿3,104 final · +370% since you added it · extended 3×');
  assert.match(e.html, /Final price/);
  assert.match(e.html, /35 bids · extended 3× · ended 20:20&nbsp;<span title="Thai time"/);
  assert.match(e.html, /\(planned 20:05\)/);
  assert.match(e.html, /฿661 → ฿3,104/);
  assert.match(e.html, /Half of the whole rise came in the last 20 minutes, during the 3 extensions\./);
  assert.match(e.html, /This is the last email for this auction/);
  assert.doesNotMatch(e.html, /Pause alerts/);
});

test('5 min email: since-added block and the preview line', () => {
  const e = mail.buildEmail('5m', { ...item, status: 'running', price: 8751, bids: 27, end_time: iso(bkk('2026-12-01T20:05:00')), image_urls: ['https://img/1.jpg', 'https://img/2.jpg', 'https://img/3.jpg', 'https://img/4.jpg', 'https://img/5.jpg', 'https://img/6.jpg'] }, { rate: 0.2124, history: history.slice(0, 3), now: bkk('2026-12-01T20:01:00'), level: 'normal', stopUrl: 'http://x/stop', priorityUrl: (p) => 'http://x/prio/' + p });
  assert.equal(e.subject, '⏰ 5 min left — ¥8,751 · Nintendo New 3DS LL, Metallic Black');
  assert.equal(e.preheader, '฿1,859 now · ends 20:05 · +181% since you added it');
  assert.match(e.html, /Since you added it · Tue 1 Dec, 16:38/);
  assert.match(e.html, /Last hour<\/div><div[^>]*>No change/);
  assert.match(e.html, /Watching for<\/div><div[^>]*>3 h 23 min/);
  assert.match(e.html, /<img src="https:\/\/img\/1\.jpg" width="600"/); // the big photo first
  assert.match(e.html, />\+2<\/a>/); // 6 photos: big one, 3 small, "+2"
  assert.match(e.html, /late bids add 5 minutes/);
  assert.match(e.html, /Priority Normal: digests, 1 hour and 5 minutes before the end/);
  assert.match(e.html, /href="http:\/\/x\/prio\/low"[^>]*background:#ffffff[^>]*>Low</, 'Low button too (v0.7.40)');
  assert.match(e.html, /href="http:\/\/x\/prio\/normal"[^>]*background:#48cae4[^>]*>✓ Normal</, 'Normal is ticked, light blue');
  assert.match(e.html, /href="http:\/\/x\/prio\/high"[^>]*background:#ffffff[^>]*>High</);
  assert.match(e.html.replace(/<\/?span[^>]*>/g, ''), /●&nbsp; Buyee Watch · Tue 1 Dec 2026&nbsp;&nbsp; {1,2}20:01/, 'the same header as the summaries, with the year (v0.7.40)');
});
