'use strict';
// A copy of every email the server sends (v0.7.22, CEO 2 Dec), so the monitor can show exactly what a
// customer received. Kept on this PC only, 30 days:
//   <dir>/2026-12-02/index.jsonl          one line per email: id, time, kind, owner, auction, subject
//   <dir>/2026-12-02/<id>.html            the email as sent
// Addresses are not stored in the index (the owner id is enough for the monitor).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[0-9]{13}-[a-z0-9]{6}$/;
const KEEP_DAYS = 30;
const thaiDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

function createSentStore({ dir, now = () => new Date(), keepDays = KEEP_DAYS }) {
  let prunedOn = '';

  function prune(today) {
    if (prunedOn === today) return;
    prunedOn = today;
    const cutoff = thaiDay(now().getTime() - keepDays * 86400e3);
    let days = [];
    try {
      days = fs.readdirSync(dir).filter((d) => DAY_RE.test(d));
    } catch {
      return;
    }
    for (const d of days) if (d < cutoff) fs.rmSync(path.join(dir, d), { recursive: true, force: true });
  }

  // Never throws: keeping a copy must not stop an email.
  function save({ kind, owner = '', auction = '', subject = '', html = '' }) {
    try {
      const t = now().getTime();
      const day = thaiDay(t);
      const id = t + '-' + crypto.randomBytes(4).toString('hex').slice(0, 6).replace(/[^a-z0-9]/g, '0');
      const folder = path.join(dir, day);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, id + '.html'), String(html));
      fs.appendFileSync(path.join(folder, 'index.jsonl'), JSON.stringify({ id, t: new Date(t).toISOString(), kind, owner, auction, subject }) + '\n');
      prune(day);
      return id;
    } catch {
      return '';
    }
  }

  // Newest first. Only this owner's emails ('' = emails to the server Gmail).
  function list({ owner, days = 7, limit = 200 }) {
    const out = [];
    for (let k = 0; k < days; k++) {
      const day = thaiDay(now().getTime() - k * 86400e3);
      let text = '';
      try {
        text = fs.readFileSync(path.join(dir, day, 'index.jsonl'), 'utf8');
      } catch {
        continue;
      }
      for (const line of text.split('\n')) {
        if (!line) continue;
        try {
          const e = JSON.parse(line);
          if ((e.owner || '') === (owner || '')) out.push({ ...e, day });
        } catch {}
      }
    }
    return out.sort((a, b) => b.t.localeCompare(a.t)).slice(0, limit);
  }

  // One saved email, as a page. Only names this store made can be read.
  function read(day, id) {
    if (!DAY_RE.test(String(day)) || !ID_RE.test(String(id))) throw Object.assign(new Error('Unknown email'), { status: 404 });
    try {
      return fs.readFileSync(path.join(dir, day, id + '.html'), 'utf8');
    } catch {
      throw Object.assign(new Error('Unknown email'), { status: 404 });
    }
  }

  // Deletes every copy of one person's emails ("Delete this person", v0.7.66). Other people's stay.
  function remove(owner) {
    if (!owner) throw new Error('No owner'); // '' = emails to the server Gmail, never by mistake
    let days = [];
    try {
      days = fs.readdirSync(dir).filter((d) => DAY_RE.test(d));
    } catch {}
    let gone = 0;
    for (const day of days) {
      const file = path.join(dir, day, 'index.jsonl');
      let lines = [];
      try {
        lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      } catch {
        continue;
      }
      const keep = lines.filter((line) => {
        try {
          const e = JSON.parse(line);
          if (e.owner !== owner) return true;
          if (ID_RE.test(String(e.id))) fs.rmSync(path.join(dir, day, e.id + '.html'), { force: true });
          gone++;
          return false;
        } catch (err) {
          if (err instanceof SyntaxError) return true; // a damaged line is not theirs to judge
          throw err; // a file is busy: say so, the button can be pressed again
        }
      });
      if (keep.length !== lines.length) fs.writeFileSync(file, keep.map((l) => l + '\n').join(''));
    }
    return gone;
  }

  return { save, list, read, remove };
}

module.exports = { createSentStore };
