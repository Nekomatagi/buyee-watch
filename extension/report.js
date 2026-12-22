// "Report a problem" (v0.2.2): one click copies a small text the user can paste to the owner.
// It never holds an email, name, link or sign-in token. Auction numbers only when the user ticks the box.
// The first part is plain logic (tested in test/extension.test.js); the rest touches the page.

const ITEM = /\b(?:[a-z]\d{9,11}|\d{10})\b/gi;

export function scrub(text, withItems = false) {
  let t = String(text || '')
    .replace(/\b(?:https?|wss?|chrome-extension):\/\/\S+/gi, '[link]')
    .replace(/[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}/gi, '[email]')
    .replace(/\beyJ[\w-]+(?:\.[\w-]+){1,2}/g, '[token]')
    .replace(/\b[\w.-]+\.ts\.net\b\S*/gi, '[server]');
  if (!withItems) t = t.replace(ITEM, '[item]');
  return t.slice(0, 300);
}

export function browserName(ua) {
  const s = String(ua || '');
  const m = /(Edg|OPR|Chrome)\/([\d.]+)/.exec(s.replace(/Chrome(?=.*(?:Edg|OPR)\/)/, 'x'));
  const name = m ? ({ Edg: 'Edge', OPR: 'Opera', Chrome: 'Chrome' }[m[1]] + ' ' + m[2]) : 'unknown';
  const os = /Windows/.test(s) ? 'Windows' : /Mac OS/.test(s) ? 'Mac' : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : 'other';
  return name + ' on ' + os;
}

// s = { version, browser, mode, server, items: [ids], lastError: {at, text} }
export function buildReport(s, { withItems = false } = {}) {
  const e = s.lastError;
  const lines = [
    'Buyee Watch problem report',
    'Extension: ' + s.version,
    'Browser: ' + s.browser,
    'Mode: ' + s.mode,
    'Server: ' + s.server,
    'Last error: ' + (e ? e.at.slice(0, 16).replace('T', ' ') + ' UTC, ' + scrub(e.text, withItems) : 'none'),
  ];
  if (withItems) lines.push('Items: ' + (s.items.length ? s.items.slice(0, 10).join(', ') : 'none'));
  lines.push('What I did and what happened: ');
  return lines.join('\n');
}

// ---- page part ----

async function state() {
  const { auth, tester, testItems = [], lastError, log = [] } = await chrome.storage.local.get(['auth', 'tester', 'testItems', 'lastError', 'log']);
  let version = '';
  // The full Chrome version; the plain browser text only says "158.0.0.0".
  let browser = browserName(navigator.userAgent);
  try {
    const { fullVersionList } = await navigator.userAgentData.getHighEntropyValues(['fullVersionList']);
    const full = fullVersionList.find((b) => /Edge|Opera|Google Chrome/.test(b.brand)) || fullVersionList.find((b) => b.brand === 'Chromium');
    if (full) browser = browser.replace(/[\d.]+/, full.version);
  } catch {}
  version = chrome.runtime.getManifest().version;
  let server = 'not used in Tester mode';
  if (!tester) {
    const { PUBLIC_BASE } = await import('./shared.js');
    server = await fetch(PUBLIC_BASE + '/hello', { signal: AbortSignal.timeout(2500), cache: 'no-store' })
      .then((r) => (r.ok ? 'answers' : 'error ' + r.status), () => 'does not answer');
  }
  const seen = [...new Set(log.flatMap((l) => String(l.text).match(ITEM) || []))];
  return {
    version, browser, server, lastError,
    mode: tester ? 'Tester mode, ' + testItems.length + ' item(s)' : auth ? 'signed in' : 'not signed in',
    items: tester ? testItems.map((i) => i.id) : seen,
  };
}

// Wires the button, the tick box and the preview. Any element ids are the same on both pages.
export function wireReport() {
  const btn = document.getElementById('report');
  const box = document.getElementById('withItems');
  const out = document.getElementById('reportText');
  const label = btn.textContent;
  btn.addEventListener('click', async () => {
    if (btn.classList.contains('blink')) return;
    btn.classList.add('blink');
    const text = buildReport(await state(), { withItems: box.checked });
    out.value = text;
    out.hidden = false;
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      out.select();
      ok = document.execCommand('copy');
    }
    btn.classList.remove('blink');
    btn.textContent = ok ? 'Copied ✓ Now paste it in a message' : 'Please copy the text below';
    setTimeout(() => (btn.textContent = label), 4000);
  });
}
