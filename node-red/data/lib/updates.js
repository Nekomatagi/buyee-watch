'use strict';
// Install updates from the phone (v0.7.45). The console shows what waits in the update folder and
// has an Install button. The button only writes data\update-request.json. A Windows task
// ("Buyee Watch update", set up once with remote-update.cmd) looks for that file every minute and runs
// the same steps as install-update.cmd: snapshot, copy, restart, check. If the new version does not
// start, it goes back to the snapshot by itself. Progress is in data\update-status.json.

const fs = require('node:fs');
const path = require('node:path');

const NO_LOG = { info() {}, warn() {}, error() {} };
const ACTIONS = ['install', 'rollback'];
const RUNNER_OK_MS = 3 * 60e3; // the task looks every minute; 3 minutes without a look = not set up or stopped

const readJson = (file) => {
  try {
    // Windows PowerShell writes UTF-8 with a BOM.
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
};

// The first "## " section of a changelog: its title and up to 6 lines, without markdown marks.
function firstEntry(text) {
  const lines = String(text || '').split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('## '));
  if (start < 0) return null;
  const out = [];
  for (const l of lines.slice(start + 1)) {
    if (l.startsWith('## ')) break;
    if (/^- /.test(l)) out.push(l.slice(2).replace(/\*\*|`/g, '').trim());
  }
  return { title: lines[start].slice(3).trim(), points: out.slice(0, 6), more: Math.max(0, out.length - 6) };
}

function listFiles(dir, base = dir) {
  let out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(listFiles(full, base));
    else if (e.isFile()) out.push({ rel: path.relative(base, full).split(path.sep).join('/'), bytes: fs.statSync(full).size });
  }
  return out;
}

function createUpdates({ root, dataDir, logger = NO_LOG, now = () => Date.now() } = {}) {
  const updateDir = path.join(root, 'update');
  const reqFile = path.join(dataDir, 'update-request.json');
  const statusFile = path.join(dataDir, 'update-status.json');
  const seenFile = path.join(dataDir, 'update-runner-seen.txt');

  const version = () => (readJson(path.join(root, 'package.json')) || {}).version || '';

  function waiting() {
    const files = listFiles(updateDir);
    if (!files.length) return null;
    const pkg = readJson(path.join(updateDir, 'package.json'));
    let notes = null;
    try {
      notes = firstEntry(fs.readFileSync(path.join(updateDir, 'CHANGELOG.md'), 'utf8'));
    } catch {}
    return { version: (pkg && pkg.version) || version(), files: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0), names: files.map((f) => f.rel).slice(0, 40), notes };
  }

  function runner() {
    let seen = null;
    try {
      seen = fs.readFileSync(seenFile, 'utf8').trim();
    } catch {}
    const ms = seen ? now() - Date.parse(seen) : null;
    return { seen, ready: ms != null && ms >= 0 && ms < RUNNER_OK_MS };
  }

  // Past installs, newest first, from the folder names install-update keeps: v0.7.44_20261205-064252.
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function installed() {
    let names = [];
    try {
      names = fs.readdirSync(path.join(root, 'updates-installed'));
    } catch {}
    return names
      .map((n) => n.match(/^v([\d.]+)_(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/))
      .filter(Boolean)
      .map((m) => ({ version: m[1], stamp: m.slice(2, 7).join(''), when: Number(m[4]) + ' ' + MON[Number(m[3]) - 1] + ' ' + m[5] + ':' + m[6] }))
      .sort((a, b) => b.stamp.localeCompare(a.stamp))
      .slice(0, 5)
      .map(({ version, when }) => ({ version, when }));
  }

  // Everything the console card needs.
  function info() {
    return { version: version(), waiting: waiting(), requested: readJson(reqFile), status: readJson(statusFile), runner: runner(), installed: installed() };
  }

  // The Install / Roll back buttons.
  function request(action) {
    if (!ACTIONS.includes(action)) throw Object.assign(new Error('Unknown action'), { status: 400 });
    const st = readJson(statusFile);
    if (fs.existsSync(reqFile) || (st && st.state === 'running' && now() - Date.parse(st.at) < 15 * 60e3)) {
      throw Object.assign(new Error('Already working on one. Wait for it to finish.'), { status: 409 });
    }
    const w = waiting();
    if (action === 'install' && !w) throw Object.assign(new Error('No update is waiting.'), { status: 409 });
    const req = { action, at: new Date(now()).toISOString(), from: version(), to: action === 'install' ? w.version : '' };
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(reqFile, JSON.stringify(req));
    logger.info('update.requested', req);
    return { ok: true, ...req, runner: runner() };
  }

  return { info, request, waiting, version };
}

module.exports = { createUpdates, firstEntry };
