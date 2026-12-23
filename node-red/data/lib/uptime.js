'use strict';
// Notices when the server was off: PC asleep, power cut, Windows restart or a crash.
// beat() runs at start and every minute. It compares the last heartbeat on disk with now;
// a gap longer than gapMs means the server was not running, and onGap is told once.

const fs = require('node:fs');
const path = require('node:path');

function createUptime({ file, gapMs = 10 * 60 * 1000, now = () => new Date(), onGap = () => {} }) {
  function last() {
    try {
      const t = new Date(JSON.parse(fs.readFileSync(file, 'utf8')).t);
      return isNaN(t) ? null : t;
    } catch {
      return null;
    }
  }

  function beat() {
    const t = now();
    const prev = last();
    const gap = prev && t - prev > gapMs
      ? { from: prev.toISOString(), to: t.toISOString(), minutes: Math.round((t - prev) / 60000) }
      : null;
    // Save first, so a failing email can never repeat the alert.
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify({ t: t.toISOString() }));
    fs.renameSync(file + '.tmp', file);
    if (gap) {
      try {
        const p = onGap(gap);
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
    return gap;
  }

  return { beat, last };
}

// Right after a PC start the network may not be up yet (seen 24 Dec 05:06: the note was lost).
// Try again after 1, 3 and 10 minutes, then give up.
async function sendLater(send, { waits = [60e3, 180e3, 600e3], sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await send();
    } catch (e) {
      if (i >= waits.length) throw e;
      await sleep(waits[i]);
    }
  }
}

const thai = (iso) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');

function duration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// A short email for the owner.
function buildDowntimeEmail(gap) {
  const d = duration(gap.minutes);
  return {
    subject: `Buyee Watch was offline for ${d}`,
    html: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;color:#141414">
  <p style="font-size:20px;font-weight:600;margin:0 0 12px">Offline for ${d}</p>
  <p style="font-size:15px;line-height:1.5;margin:0 0 12px">From <b>${thai(gap.from)}</b> to <b>${thai(gap.to)}</b> (Thai time). It's running again.</p>
  <p style="font-size:15px;line-height:1.5;margin:0;color:#555">Alerts due in that time may have been missed. If an item was ending, check it on Buyee.</p>
</div>`,
  };
}

module.exports = { createUptime, buildDowntimeEmail, duration, sendLater };
