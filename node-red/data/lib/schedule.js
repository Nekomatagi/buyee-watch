'use strict';
// When to read each auction next (Sprint 2, stories 2 and 3). Pure: no network, easy to test.
//   more than 48 h left : every 30 min, stretching to 2 h while nothing changes
//   48 h to 1 h         : every 5 min, stretching to 15 min while nothing changes
//   last hour           : every 1 min (plus a read exactly at 15 min left, v0.7.15)
//   last 5 min          : every 5 s (also after each auto-extend, because the end moves)
//   after the end       : one final read a few seconds later, then stop
// The numbers live in check-rules.json; DEFAULT_RULES is used when that file is missing.

const DEFAULT_RULES = {
  moreThan48h: { every: 1800, upTo: 7200 },
  from1hTo48h: { every: 300, upTo: 900 },
  lastHour: { every: 60 },
  last5Min: { every: 5 },
  afterEnd: { finalReadAfter: 5 },
  gapBetweenReads: 1,
  slowDown: { gaps: [15, 30, 60, 120], calmMinutes: 30 },
};

const H = 3600 * 1000;
const M = 60 * 1000;

function mergeRules(r = {}) {
  const out = {};
  for (const k of Object.keys(DEFAULT_RULES)) {
    const d = DEFAULT_RULES[k];
    out[k] = typeof d === 'object' ? { ...d, ...(r[k] || {}) } : r[k] ?? d;
  }
  return out;
}

// The gap (seconds) for this phase. Stretches (doubles, up to upTo) only when nothing changed
// and the last gap belongs to the same phase; otherwise starts again at 'every'.
function gapFor(rule, lastEvery, changed) {
  const every = rule.every;
  const upTo = rule.upTo || every;
  if (changed || !lastEvery || lastEvery < every || lastEvery > upTo) return every;
  return Math.min(upTo, lastEvery * 2);
}

// Returns { at: Date, every: seconds }, or null when the auction needs no more reads.
function nextCheck({ endTime, now, changed = true, lastEvery = 0, ended = false, rules = DEFAULT_RULES }) {
  if (ended) return null;
  const end = new Date(endTime).getTime();
  const t = now.getTime();
  if (!Number.isFinite(end)) return { at: new Date(t + rules.from1hTo48h.every * 1000), every: rules.from1hTo48h.every };
  const left = end - t;

  // Past the end but the page did not say "ended" yet (or the end just passed): read again soon.
  if (left <= 0) {
    const s = rules.last5Min.every;
    return { at: new Date(t + s * 1000), every: s };
  }

  let every;
  if (left > 48 * H) every = gapFor(rules.moreThan48h, lastEvery, changed);
  else if (left > H) every = gapFor(rules.from1hTo48h, lastEvery, changed);
  else if (left > 5 * M) every = rules.lastHour.every;
  else every = rules.last5Min.every;

  // Never sleep past a moment that matters: entering a faster phase, the 1-hour, 15-minute and
  // 5-minute alerts, and the final read just after the end.
  let at = t + every * 1000;
  for (const b of [end - 48 * H, end - H, end - 15 * M, end - 5 * M, end + rules.afterEnd.finalReadAfter * 1000]) {
    if (b > t && b < at) at = b;
  }
  return { at: new Date(at), every };
}

module.exports = { nextCheck, gapFor, mergeRules, DEFAULT_RULES };
