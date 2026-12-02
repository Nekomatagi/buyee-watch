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

// Should the minute ticker re-read this item now? (Only items close to the end.)
function needsCheck(item, now) {
  if (item.status !== 'running' || !item.end_time) return false;
  const m = minutesLeft(item.end_time, now);
  // "1 hour left" is sent once per auction. Auto-extends get their own "extended" email.
  const due1h = item.alert_1h && m <= 60 && m > 15 && !item.notified_1h_for;
  const due15m = item.alert_5m && m <= 15 && m > 5 && !item.notified_15m_for && !item.notified_5m_for;
  const due5m = item.alert_5m && m <= 5 && !sameTime(item.notified_5m_for, item.end_time);
  const finalWatch = m <= 6; // last minutes and just after the end: catch auto-extend and the result
  return Boolean(due1h || due15m || due5m || finalWatch);
}

// Given the stored item and fresh page data, which emails to send.
// Returns e.g. ['5m'] or ['extended'] or [].
function decideEmails(item, fresh, now) {
  if (fresh.status !== 'running') return [];
  const m = minutesLeft(fresh.endTime, now);
  const out = [];
  if (item.alert_1h && m <= 60 && m > 15 && !item.notified_1h_for) out.push('1h');
  // "15 minutes left" (v0.7.15, Normal and All): once per auction, time to log in to Buyee and bid.
  // It follows the item's "ending soon" switch (alert_5m), so the app and extension need no change.
  // Never after the 5-minute email: an auto-extend back above 5 minutes must not send it late.
  if (item.alert_5m && m <= 15 && m > 5 && !item.notified_15m_for && !item.notified_5m_for) out.push('15m');
  if (item.alert_5m && m <= 5 && m > 0 && !sameTime(item.notified_5m_for, fresh.endTime)) {
    const alreadyWarned = Boolean(item.notified_5m_for);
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

// Two priorities (v0.7.21, CEO 2 Dec): Normal and High. Each customer has a default, and each item
// can have its own. The morning and evening summaries go to everyone, whatever the priority.
const LEVELS = {
  // Price-jump emails are paused (CEO, 2 Dec 19:44: too many). Jumps are only logged ('price.jump')
  // until real data shows how to send them in a batch.
  normal: { kinds: ['5m'], name: 'Normal', says: '5 minutes before the end.' },
  high: { kinds: ['1h', '15m', '5m', 'extended', 'ended'], name: 'High', says: '1 hour, 15 and 5 minutes before the end, when extended, and the final price.' },
};
const LEGACY = { low: 'normal', normal: 'high', all: 'high' }; // users.alert_level from v0.7.9
const own = (v) => (v === 'normal' || v === 'high' ? v : null);
// The item's own priority, else the customer's default, else the old alert level, else the server default.
const levelOf = (owner, fallback = 'high', item = null) => // no setting anywhere (old items without an owner): everything, as before
  own(item && item.priority) || own(owner && owner.priority) || (owner && LEGACY[owner.alert_level]) || own(fallback) || LEGACY[fallback] || 'normal';
const allows = (level, kind) => (LEVELS[level] || LEVELS.normal).kinds.includes(kind);
const JUMP_EVERY_MS = { normal: 24 * 3600e3, high: 0 };

module.exports = { minutesLeft, needsCheck, decideEmails, isJump, sameTime, MAX_EXTENSION_EMAILS, LEVELS, levelOf, allows, JUMP_EVERY_MS };
