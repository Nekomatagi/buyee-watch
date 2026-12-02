'use strict';
// Storage budget (v0.7.27, CEO 2 Dec 23:15): one card that adds up everything the server keeps,
// against a budget, with growth per day and how long the budget lasts at this rate.
// Folder sizes are measured every 10 minutes (snapshots can hold many files), and one sample
// a day is kept in data/storage-history.json (90 days) to work out growth.

const fs = require('node:fs');
const path = require('node:path');

const DAY = 86400e3;
const GB = 1024 ** 3;

// Async on purpose: snapshots can hold many files, and the scheduler must never wait for this.
async function folderBytes(dir) {
  let total = 0;
  let entries = [];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) total += await folderBytes(p);
      else if (e.isFile()) total += (await fs.promises.stat(p)).size;
    } catch {}
  }
  return total;
}

const dayKey = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

// parts: [{ key, name, dir }]. budgetGB: the CEO's budget for all of it together.
function createStorage({ parts = [], budgetGB = 100, historyFile = '', now = () => new Date(), measure = folderBytes, cacheMs = 10 * 60e3 } = {}) {
  let cache = null;
  let cachedAt = 0;
  let running = null;

  function loadHistory() {
    try {
      const h = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
      return Array.isArray(h) ? h : [];
    } catch {
      return [];
    }
  }
  function saveHistory(h) {
    if (!historyFile) return;
    try {
      fs.mkdirSync(path.dirname(historyFile), { recursive: true });
      fs.writeFileSync(historyFile, JSON.stringify(h));
    } catch {}
  }

  async function status() {
    const t0 = now().getTime();
    if (cache && t0 - cachedAt < cacheMs) return cache;
    if (running) return running; // one measurement at a time
    running = measureAll().finally(() => (running = null));
    return running;
  }

  async function measureAll() {
    const sizes = {};
    for (const p of parts) sizes[p.key] = await measure(p.dir);
    const t = now().getTime();

    // One sample per Thai day (the latest of the day wins), 90 days kept.
    let hist = loadHistory().filter((s) => s && s.day && t - Date.parse(s.t) < 90 * DAY);
    const today = dayKey(t);
    hist = hist.filter((s) => s.day !== today).concat({ day: today, t: new Date(t).toISOString(), sizes });
    saveHistory(hist);

    // Growth per day: against the oldest sample from the last 7 days (needs at least ~1 day of data).
    const week = hist.filter((s) => t - Date.parse(s.t) <= 7.5 * DAY).sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
    const first = week[0];
    const days = first ? (t - Date.parse(first.t)) / DAY : 0;
    const yesterday = hist.filter((s) => s.day !== today).sort((a, b) => Date.parse(b.t) - Date.parse(a.t))[0];

    const rows = parts.map((p) => {
      const bytes = sizes[p.key] || 0;
      const perDay = days >= 0.9 ? Math.max(0, (bytes - ((first.sizes || {})[p.key] || 0)) / days) : null;
      const lastDay = yesterday ? Math.max(0, bytes - ((yesterday.sizes || {})[p.key] || 0)) : null;
      // Unusual: the last day grew more than 3x the days before it (and more than 50 MB).
      const daysBefore = yesterday && first ? (Date.parse(yesterday.t) - Date.parse(first.t)) / DAY : 0;
      const before = daysBefore >= 0.9 ? Math.max(0, (((yesterday.sizes || {})[p.key] || 0) - ((first.sizes || {})[p.key] || 0)) / daysBefore) : null;
      const unusual = before != null && lastDay != null && lastDay > 3 * Math.max(before, 1024 ** 2) && lastDay > 50 * 1024 ** 2;
      return { key: p.key, name: p.name, dir: p.dir, bytes, perDay, unusual };
    });
    const total = rows.reduce((a, r) => a + r.bytes, 0);
    const known = rows.every((r) => r.perDay != null);
    const perDay = known ? rows.reduce((a, r) => a + r.perDay, 0) : null;
    const budget = budgetGB * GB;
    const daysLeft = perDay ? Math.max(0, (budget - total) / perDay) : null;

    cache = {
      at: new Date(t).toISOString(),
      budgetGB,
      total,
      usedPct: Math.min(100, Math.round((1000 * total) / budget) / 10),
      perDay,
      daysLeft,
      learningDays: Math.round(days * 10) / 10,
      rows,
    };
    cachedAt = t;
    return cache;
  }

  return { status };
}

module.exports = { createStorage, folderBytes };
