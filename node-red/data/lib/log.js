'use strict';
// Event log for the watch server: one JSON line per event, one file per day,
// in logs/app/ on the SSD. Kept 90 days and at most 500 MB, oldest deleted first.
// Privacy: secrets and tokens are never written; emails are masked (s***@gmail.com).

const fs = require('node:fs');
const path = require('node:path');

const SECRET_KEY = /secret|token|password|passwd|authorization|api_?key|refresh/i;
const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

function maskEmail(text) {
  return String(text).replace(EMAIL, '$1***@$2');
}

// Copy of the data that is safe to write: no secrets, masked emails, short strings.
function redact(value, depth = 0) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return maskEmail(value).slice(0, 500);
  if (value instanceof Error) return maskEmail(value.message).slice(0, 500);
  if (depth > 3) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? '[hidden]' : redact(v, depth + 1);
    return out;
  }
  return String(value);
}

function createLogger({ dir, keepDays = 90, maxBytes = 500 * 1024 * 1024, now = () => new Date(), echo = false } = {}) {
  if (!dir) {
    const noop = () => {};
    return { info: noop, warn: noop, error: noop, prune: noop, dir: null };
  }
  fs.mkdirSync(dir, { recursive: true });
  let lastPrune = 0;

  function fileFor(d) {
    return path.join(dir, d.toISOString().slice(0, 10) + '.jsonl');
  }

  // Delete files older than keepDays, then oldest first until under maxBytes.
  function prune() {
    const files = fs
      .readdirSync(dir)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
      .sort()
      .map((f) => ({ f, p: path.join(dir, f), size: fs.statSync(path.join(dir, f)).size }));
    const oldest = new Date(now().getTime() - keepDays * 86400000).toISOString().slice(0, 10);
    let total = files.reduce((s, x) => s + x.size, 0);
    const deleted = [];
    for (const x of files) {
      const tooOld = x.f.slice(0, 10) < oldest;
      const tooBig = total > maxBytes && x !== files[files.length - 1];
      if (!tooOld && !tooBig) continue;
      try {
        fs.unlinkSync(x.p);
        total -= x.size;
        deleted.push(x.f);
      } catch {}
    }
    lastPrune = now().getTime();
    return deleted;
  }

  function write(lvl, ev, data) {
    const t = now();
    if (t.getTime() - lastPrune > 6 * 3600000) prune();
    const line = JSON.stringify({ t: t.toISOString(), lvl, ev, ...redact(data || {}) });
    try {
      fs.appendFileSync(fileFor(t), line + '\n');
    } catch {}
    if (echo) console.log(line);
  }

  return {
    info: (ev, data) => write('info', ev, data),
    warn: (ev, data) => write('warn', ev, data),
    error: (ev, data) => write('error', ev, data),
    prune,
    dir,
  };
}

module.exports = { createLogger, redact, maskEmail };
