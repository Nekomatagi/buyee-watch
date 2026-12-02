'use strict';
// Tester simulator (v0.7.2). Plays 3 days of the CEO (77 watched items) + testers A–J
// against the real scheduler (lib/jobs.js), with a pretend Yahoo built from real Buyee
// auctions. Nothing is read from Yahoo, nothing is written to the real database.
//
// Test sets live in tools/sim/sets/<name>/ (frozen, so a run can always be repeated):
//   samples.json     real searches and auctions [id, price, bids, minutes left]
//   ceo-picks.json   optional: the auction IDs the CEO picked himself (else 77 at random)
//   picks.json, report.txt   what a run did and found (written when a set is frozen)
//
//   node tools/simulate.js                         newest set, 3 days, seed 20261202
//   node tools/simulate.js --set set1-2026-12-02-am --days 1 --seed 7 --json
//
// A Yahoo item page is about 27 KB compressed (155 KB of HTML), measured on 2 Dec 2026.
// Each read is assumed to take 0.6 s.
//
// It runs three times:
//   1. today's design (one read per user per auction)
//   2. shared auctions (Sprint 2 story 4: one read per auction)
//   3. today's design with a 10-minute CAPTCHA half-way (30 h in a 3-day run): the never-stop slow-down

const fs = require('fs');
const path = require('path');
const { makeScript, run } = require('./sim/world');

const DAY = 24 * 3600e3;
const SETS = path.join(__dirname, 'sim', 'sets');

// The newest set unless one is named. Returns { name, samples, ceoPicks }.
function loadSet(name) {
  const names = fs.readdirSync(SETS).filter((n) => fs.existsSync(path.join(SETS, n, 'samples.json'))).sort();
  const pick = name || names[names.length - 1];
  if (!names.includes(pick)) throw new Error('No test set "' + pick + '". Sets: ' + names.join(', '));
  const dir = path.join(SETS, pick);
  const picksFile = path.join(dir, 'ceo-picks.json');
  return {
    name: pick,
    samples: JSON.parse(fs.readFileSync(path.join(dir, 'samples.json'), 'utf8')),
    ceoPicks: fs.existsSync(picksFile) ? JSON.parse(fs.readFileSync(picksFile, 'utf8')).auctions : null,
  };
}

function args(argv) {
  const out = { days: 3, seed: 20261202, pageKb: 27, json: false, rules: path.join(__dirname, '..', 'check-rules.json') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--days') out.days = Number(argv[++i]);
    else if (a === '--seed') out.seed = Number(argv[++i]);
    else if (a === '--page-kb') out.pageKb = Number(argv[++i]);
    else if (a === '--set') out.set = argv[++i];
    else if (a === '--rules') out.rules = argv[++i]; // try other read timings before changing check-rules.json
  }
  return out;
}

async function simulate({ days = 3, seed = 20261202, pageKb = 27, start, set, samples, ceoPicks, rules } = {}) {
  let setName = 'custom';
  if (!samples) ({ name: setName, samples, ceoPicks } = loadSet(set));
  // Start just after the newest capture, so every auction is as fresh as when it was picked.
  start = start || new Date(Math.max(...samples.searches.map((x) => Date.parse(x.capturedAt))) + 5 * 60e3).toISOString();
  if (typeof rules === 'string') rules = JSON.parse(fs.readFileSync(rules, 'utf8'));
  const script = makeScript({ samples, start, days, seed, ceoPicks });
  const perItem = await run({ samples, script, mode: 'per-item', seed, pageKb, rules });
  const shared = await run({ samples, script, mode: 'shared', seed, pageKb, rules });
  const from = script.startMs + Math.min(30 * 3600e3, (days * DAY) / 2);
  const captcha = await run({ samples, script, mode: 'per-item', seed, pageKb, rules, captcha: { from, to: from + 10 * 60e3 } });
  captcha.captchaAfterHours = Math.round((from - script.startMs) / 3600e3);
  const count = (k) => script.actions.filter((a) => a.kind === k).length;
  return {
    set: setName,
    days,
    seed,
    users: script.users,
    actions: { add: count('add'), remove: count('remove'), toggle: count('toggle') },
    ceoStart: script.actions.filter((x) => x.user === 'ceo' && x.t === script.startMs).length,
    perItem,
    shared,
    captcha,
  };
}

const n = (x) => Number(x).toLocaleString('en-US');

function report(r) {
  const p = r.perItem;
  const s = r.shared;
  const c = r.captcha;
  const saved = Math.round((100 * (p.reads - s.reads)) / Math.max(1, p.reads));
  const lines = [
    `Buyee Watch simulator: test set ${r.set}, ${r.days} days, seed ${r.seed}`,
    `People: CEO (${r.ceoStart} items at the start) + ${r.users.length - 1} testers. Actions: ${n(r.actions.add)} adds, ${n(r.actions.remove)} removes, ${n(r.actions.toggle)} alert switches.`,
    '',
    'TODAY\'S DESIGN (one read per user per auction)',
    `  Reads: ${n(p.reads)} in total, about ${n(Math.round(p.reads / r.days))} a day. Busiest minute: ${p.peakPerMinute}. Busiest hour: ${n(p.peakPerHour)}.`,
    `  Reads by phase: >48 h ${n(p.phase.over48h)} · 1–48 h ${n(p.phase.h1to48)} · last hour ${n(p.phase.lastHour)} · last 5 min ${n(p.phase.last5min)} · after end ${n(p.phase.afterEnd)}`,
    `  Nothing changed on ${p.unchangedPct}% of reads.`,
    `  New item to first read: ${p.firstReadDelaySec.median} s typical, ${p.firstReadDelaySec.worst} s worst.`,
    `  Last 5 minutes, gap between reads: ${p.last5MinGapSec.median} s typical, ${p.last5MinGapSec.p95} s (95%), ${p.last5MinGapSec.worst} s worst.`,
    `  Final price right: ${p.finalRight} of ${p.endedChecked} watched items that ended (${p.missedEnd} missed the end). Auto-extends seen: ${p.extensions}.`,
    `  Database: ${n(p.history)} history rows, ${n(p.dbUpdates)} item saves.`,
    `  Emails: ${Object.entries(p.emails).map(([k, v]) => k + ' ' + v).join(', ')}. That is ${p.ceoEmailsPerDay} a day for the CEO, ${p.testerEmailsPerDay} for a tester.`,
    `  Download: about ${n(p.bandwidthMb)} MB (${p.pageKb} KB per page, measured).`,
    '',
    'SHARED AUCTIONS (story 4: one read per auction)',
    `  Reads: ${n(s.reads)} (${saved}% fewer). Busiest minute: ${s.peakPerMinute}. History rows: ${n(s.history)}. Item saves: ${n(s.dbUpdates)}.`,
    `  Final price right: ${s.finalRight} of ${s.endedChecked} auctions that ended. Last 5 min gap: ${s.last5MinGapSec.median} s typical, ${s.last5MinGapSec.worst} s worst.`,
    '',
    `YAHOO PUSHBACK (a 10-minute CAPTCHA after ${c.captchaAfterHours} hours)`,
    `  Reads never stopped: ${n(c.captchaHits)} tries hit the CAPTCHA, then reading went on slower. ${n(c.reads)} reads in total (${n(p.reads - c.reads)} fewer than normal).`,
    `  Slow-down steps: ${c.slowDowns}, faster again: ${c.fasterAgain}, emails to you: ${c.slowDownEmails}.`,
    `  Final price right: ${c.finalRight} of ${c.endedChecked} (${c.missedEnd} missed). Last 5 min worst gap: ${c.last5MinGapSec.worst} s.`,
  ];
  return lines.join('\n');
}

if (require.main === module) {
  const a = args(process.argv.slice(2));
  const t0 = Date.now();
  simulate(a)
    .then((r) => {
      if (a.json) console.log(JSON.stringify(r, null, 2));
      else console.log(report(r) + `\n\n(ran in ${Math.round((Date.now() - t0) / 1000)} s)`);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}

module.exports = { simulate, report, loadSet };
