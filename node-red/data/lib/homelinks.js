'use strict';
// New Home link (v0.7.66). The Home link in a digest is a key and never runs out. When one gets into the
// wrong hands (a forwarded email), "New Home link" in the console closes it.
// Every link is signed with the person's link number. The button adds 1, so all older links stop working
// at once and the next digest brings the new one. Each press is one line in data/home-links.jsonl:
// { user, n, at }. No line = number 1, the number every link had before this version.

const fs = require('node:fs');
const path = require('node:path');

function createHomeLinks({ dataDir, now = () => Date.now() }) {
  const file = path.join(dataDir, 'home-links.jsonl');

  function number(user) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e; // busy or not readable: never fall back to a closed link
    }
    let n = 1;
    for (const line of text.split('\n')) {
      try {
        const r = JSON.parse(line);
        if (r.user === user && r.n > n) n = r.n;
      } catch {}
    }
    return n;
  }

  function renew(user) {
    const n = number(user) + 1;
    fs.mkdirSync(dataDir, { recursive: true });
    // The line break comes first, so a line cut off by a power loss can't spoil this one.
    fs.appendFileSync(file, '\n' + JSON.stringify({ user, n, at: new Date(now()).toISOString() }));
    return n;
  }

  return { number, renew };
}

module.exports = { createHomeLinks };
