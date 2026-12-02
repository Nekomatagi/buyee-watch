'use strict';
// PC status for the monitor's "Server health" section (v0.7.16, CEO 2 Dec): CPU, memory, disks, uptime,
// whether each part of the server answers, and the log files with a link to read them.
// Uses only Node's own system numbers: nothing new to install. Cost: one tiny sample every 10 s.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const SAMPLE_MS = 10000;
const KEEP = 360; // 1 hour of 10-second samples
const LOG_RE = /^[\w.\- ]+\.(txt|log|jsonl)$/i; // plain names only, never a path
const TAIL_BYTES = 256 * 1024;

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

function cpuTimes(cpus = os.cpus()) {
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    for (const v of Object.values(c.times)) total += v;
    idle += c.times.idle;
  }
  return { idle, total };
}

// CPU % used between two readings of os.cpus().
function cpuPct(a, b) {
  const total = b.total - a.total;
  if (!(total > 0)) return null;
  return Math.max(0, Math.min(100, round(100 * (1 - (b.idle - a.idle) / total))));
}

// "3 d 4 h", "5 h 12 min", "8 min".
function since(sec) {
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d) return d + ' d ' + (h % 24) + ' h';
  if (h) return h + ' h ' + (m % 60) + ' min';
  return m + ' min';
}

function disk(p) {
  try {
    const s = fs.statfsSync(p);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { path: p, totalGB: round(total / GB), freeGB: round(free / GB), usedPct: total ? Math.round(100 * (1 - free / total)) : null };
  } catch {
    return null;
  }
}

// Log files in the given folders: name, size, last change. Newest first.
function listLogs(dirs) {
  const out = [];
  for (const [group, dir] of Object.entries(dirs)) {
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!LOG_RE.test(name)) continue;
      try {
        const st = fs.statSync(path.join(dir, name));
        if (st.isFile()) out.push({ group, name, kb: Math.max(1, Math.round(st.size / 1024)), changed: st.mtime.toISOString() });
      } catch {}
    }
  }
  return out.sort((a, b) => b.changed.localeCompare(a.changed));
}

// The last lines of one log file. Only names that listLogs shows can be read.
function tailLog(dirs, group, name, lines = 300) {
  const dir = dirs[group];
  if (!dir || !LOG_RE.test(name || '') || path.basename(name) !== name) {
    const e = new Error('Unknown log');
    e.status = 404;
    throw e;
  }
  const file = path.join(dir, name);
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    const e = new Error('Unknown log');
    e.status = 404;
    throw e;
  }
  const start = Math.max(0, st.size - TAIL_BYTES);
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(st.size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    let text = buf.toString('utf8').replace(/^﻿/, '');
    const all = text.split(/\r?\n/);
    if (start > 0) all.shift(); // first line may be cut
    return all.filter((l, i) => l || i < all.length - 1).slice(-lines).join('\n');
  } finally {
    fs.closeSync(fd);
  }
}

// Is a Windows service running? Read-only: asks Windows (sc query), never starts or stops anything.
// Returns { ok, state } where state is 'running', 'stopped', 'not installed' or 'unknown'.
function serviceState(name, run = runFile) {
  if (!/^[\w.\- ]{1,64}$/.test(name)) return Promise.resolve({ ok: false, state: 'unknown' });
  return run('sc.exe', ['query', name]).then(
    (out) => {
      const m = /STATE\s*:\s*\d+\s+(\w+)/.exec(out);
      const st = m ? m[1].toLowerCase() : 'unknown';
      return { ok: st === 'running', state: st };
    },
    (e) => ({ ok: false, state: /1060/.test(String(e && e.stdout) + String(e && e.message)) ? 'not installed' : 'unknown' })
  );
}
function runFile(cmd, args) {
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout: 3000, windowsHide: true }, (err, stdout) => (err ? reject(Object.assign(err, { stdout })) : resolve(String(stdout))))
  );
}

async function probe(url, fetchImpl, timeoutMs = 2000) {
  const t0 = Date.now();
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    return { ok: r.ok, ms: Date.now() - t0 };
  } catch {
    return { ok: false, ms: null };
  }
}

function createPc({ disks = [], logDirs = {}, probes = {}, services = {}, heartbeatFile = '', fetchImpl = globalThis.fetch, runImpl = runFile, now = () => new Date(), cpus = () => os.cpus(), mem = () => ({ total: os.totalmem(), free: os.freemem() }), cacheMs = 10000 }) {
  const samples = []; // { t, cpu, mem }
  let last = cpuTimes(cpus());
  let cache = null;

  function sample() {
    const cur = cpuTimes(cpus());
    const m = mem();
    samples.push({ t: now().getTime(), cpu: cpuPct(last, cur), mem: m.total ? Math.round(100 * (1 - m.free / m.total)) : null });
    if (samples.length > KEEP) samples.splice(0, samples.length - KEEP);
    last = cur;
  }

  let timer = null;
  function start() {
    if (timer) return;
    timer = setInterval(sample, SAMPLE_MS);
    if (timer.unref) timer.unref();
  }
  function stop() {
    clearInterval(timer);
    timer = null;
  }

  async function status() {
    const t = now().getTime();
    if (cache && t - cache.t < cacheMs) return cache.value;
    const m = mem();
    const cpuNow = samples.length ? samples[samples.length - 1].cpu : null;
    const lastHour = samples.filter((s) => s.cpu != null);
    const avg = lastHour.length ? Math.round(lastHour.reduce((a, s) => a + s.cpu, 0) / lastHour.length) : null;
    const peak = lastHour.length ? Math.round(Math.max(...lastHour.map((s) => s.cpu))) : null;
    const parts = [{ name: 'Node-RED (alerts, emails, this page)', ok: true, ms: 0 }];
    for (const [name, url] of Object.entries(probes)) parts.push({ name, ...(await probe(url, fetchImpl)) });
    for (const [name, svc] of Object.entries(services)) parts.push({ name, service: true, ...(await serviceState(svc, runImpl)) });
    let heartbeat = null;
    try {
      heartbeat = JSON.parse(fs.readFileSync(heartbeatFile, 'utf8')).t;
    } catch {}
    const proc = process.memoryUsage();
    const value = {
      host: os.hostname(),
      os: os.type() + ' ' + os.release(),
      cpu: { model: (cpus()[0] || {}).model || '', cores: cpus().length, now: cpuNow, avgHour: avg, peakHour: peak },
      memory: { totalGB: round(m.total / GB), freeGB: round(m.free / GB), usedPct: m.total ? Math.round(100 * (1 - m.free / m.total)) : null, serverMB: Math.round(proc.rss / MB) },
      uptime: { pc: since(os.uptime()), server: since(process.uptime()) },
      heartbeat,
      disks: disks.map(disk).filter(Boolean),
      parts,
      history: samples.filter((_, i) => (samples.length - 1 - i) % 6 === 0).map((s) => ({ t: new Date(s.t).toISOString(), cpu: s.cpu, mem: s.mem })), // 1 a minute
      logs: listLogs(logDirs).slice(0, 40),
      sampleEverySec: SAMPLE_MS / 1000,
    };
    cache = { t, value };
    return value;
  }

  return { start, stop, sample, status, log: (group, name) => tailLog(logDirs, group, name), _samples: samples };
}

module.exports = { createPc, cpuPct, cpuTimes, since, disk, listLogs, tailLog, serviceState };
