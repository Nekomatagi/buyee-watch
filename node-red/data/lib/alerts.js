'use strict';
// Pure decision rules for alerts. No network here, so it's easy to test.

const MAX_EXTENSION_EMAILS = 3;

function minutesLeft(endTime, now) {
  return (new Date(endTime).getTime() - now.getTime()) / 60000;
}

function sameTime(a, b) {
  if (!a || !b) return false;
  return new Date(a).getTime() === new Date(b).getTime();
}

// Yahoo lists an unsold auction again by itself: same number, new end time (usually 7 days later).
// That is a new round (v0.7.64). An auto-extend only adds minutes, so 12 hours tells them apart.
const ROUND_MS = 12 * 3600e3;
const isRelisted = (oldEnd, newEnd) => new Date(newEnd).getTime() - new Date(oldEnd).getTime() >= ROUND_MS;
// Was this reminder already sent in the round that ends at endTime? One from the last round does not count.
const sentThisRound = (sentFor, endTime) =>
  Boolean(sentFor && endTime) && Math.abs(new Date(endTime).getTime() - new Date(sentFor).getTime()) < ROUND_MS;

// Should the minute ticker re-read this item now? (Only items close to the end.)
function needsCheck(item, now) {
  if (item.status !== 'running' || !item.end_time) return false;
  const m = minutesLeft(item.end_time, now);
  // "1 hour left" is sent once per round. Auto-extends get their own "extended" email.
  const sent = (sentFor) => sentThisRound(sentFor, item.end_time);
  const due1h = item.alert_1h && m <= 60 && m > 15 && !sent(item.notified_1h_for);
  const due15m = item.alert_5m && m <= 15 && m > 5 && !sent(item.notified_15m_for) && !sent(item.notified_5m_for);
  const due5m = item.alert_5m && m <= 5 && !sameTime(item.notified_5m_for, item.end_time);
  const finalWatch = m <= 6; // last minutes and just after the end: catch auto-extend and the result
  return Boolean(due1h || due15m || due5m || finalWatch);
}

// Given the stored item and fresh page data, which emails to send.
// Returns e.g. ['5m'] or ['extended'] or [].
function decideEmails(item, fresh, now) {
  if (fresh.status !== 'running') return [];
  const m = minutesLeft(fresh.endTime, now);
  const sent = (sentFor) => sentThisRound(sentFor, fresh.endTime);
  const out = [];
  if (item.alert_1h && m <= 60 && m > 15 && !sent(item.notified_1h_for)) out.push('1h');
  // "15 minutes left" (v0.7.15, Normal and All): once per round, time to log in to Buyee and bid.
  // It follows the item's "ending soon" switch (alert_5m), so the app and extension need no change.
  // Never after the 5-minute email: an auto-extend back above 5 minutes must not send it late.
  if (item.alert_5m && m <= 15 && m > 5 && !sent(item.notified_15m_for) && !sent(item.notified_5m_for)) out.push('15m');
  if (item.alert_5m && m <= 5 && m > 0 && !sameTime(item.notified_5m_for, fresh.endTime)) {
    const alreadyWarned = sent(item.notified_5m_for);
    if (!alreadyWarned) out.push('5m');
    else if ((item.extension_emails || 0) < MAX_EXTENSION_EMAILS) out.push('extended');
  }
  return out;
}

// Big price jump between two hourly readings.
function isJump(prevPrice, newPrice, { pct = 30, minYen = 1000 } = {}) {
  if (!(prevPrice > 0)) return false;
  const rise = newPrice - prevPrice;
  return rise >= minYen && newPrice >= prevPrice * (1 + pct / 100);
}

// Three priorities (v0.7.40, CEO 4 Dec, Sprint 2A "less noise"). Everyone also gets the 4 daily digests.
//   Low    = the digests only (new customers and items start here)
//   Normal = Low + 1 hour and 5 minutes before the end + real-time price jumps (at most 1 per item per 6 h)
//   (all)  = a warning when your sniper bid is about to be cancelled (v0.7.58)
//   High   = every movement we see: new bids, 1 hour, 15 and 5 minutes, extensions, jumps, the final price
const LEVELS = {
  low: { kinds: ['snipe'], name: 'Low', says: 'Only the 4 daily digests: 08:00, 11:45, 17:30 and 22:30.' },
  normal: { kinds: ['1h', '5m', 'jump', 'snipe'], name: 'Normal', says: 'Digests + 1 hour and 5 minutes before the end + big price jumps.' },
  high: { kinds: ['1h', '15m', '5m', 'extended', 'jump', 'move', 'ended', 'snipe'], name: 'High', says: 'Every movement: each new bid, 1 hour, 15 and 5 minutes, extensions and the final price.' },
};
const LEGACY = { low: 'normal', normal: 'high', all: 'high' }; // users.alert_level from v0.7.9
const own = (v) => (v === 'low' || v === 'normal' || v === 'high' ? v : null);
// The item's own priority, else the customer's default, else the old alert level, else the server default.
const levelOf = (owner, fallback = 'high', item = null) => // no setting anywhere (old items without an owner): everything, as before
  own(item && item.priority) || own(owner && owner.priority) || (owner && LEGACY[owner.alert_level]) || own(fallback) || LEGACY[fallback] || 'low';
const allows = (level, kind) => (LEVELS[level] || LEVELS.low).kinds.includes(kind);
// Least time between two emails of one kind for one item, by priority.
const JUMP_EVERY_MS = { low: Infinity, normal: 6 * 3600e3, high: 0 };
const MOVE_EVERY_MS = 30 * 60e3; // High: "new bid" at most every 30 minutes per item

module.exports = { isRelisted, sentThisRound, minutesLeft, needsCheck, decideEmails, isJump, sameTime, MAX_EXTENSION_EMAILS, LEVELS, levelOf, allows, JUMP_EVERY_MS, MOVE_EVERY_MS };
