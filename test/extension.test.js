'use strict';
// The Chrome extension's "Report a problem" text and package (v0.2.2).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const EXT = path.join(__dirname, '..', 'extension');
const load = () => import('data:text/javascript;base64,' + fs.readFileSync(path.join(EXT, 'report.js')).toString('base64'));

test('report: no email, link, token, server name or item number unless the user agrees', async () => {
  const { scrub, buildReport } = await load();
  const dirty = 'Buyee said no for j1255737409 at https://buyee.jp/item/x?u=1 for ton@example.com eyJhbGciOi.eyJpZCI6.sig-x desktop-1.tail0.ts.net/ext';
  assert.equal(scrub(dirty), 'Buyee said no for [item] at [link] for [email] [token] [server]');
  assert.match(scrub(dirty, true), /j1255737409/);
  assert.doesNotMatch(scrub(dirty, true), /example\.com|https|eyJ/);
  const s = { version: '0.2.2', browser: 'Chrome 143 on Windows', mode: 'Tester mode, 1 item(s)', server: 'not used in Tester mode', items: ['1255551781'], lastError: { at: '2026-12-22T04:00:00.000Z', text: 'failed for 1255551781' } };
  const off = buildReport(s);
  assert.doesNotMatch(off, /1255551781/);
  assert.match(off, /Extension: 0\.2\.2/);
  assert.match(off, /2026-12-22 04:00 UTC, failed for \[item\]/);
  assert.match(buildReport(s, { withItems: true }), /Items: 1255551781/);
  assert.match(buildReport({ ...s, lastError: null }), /Last error: none/);
});

test('report: browser names', async () => {
  const { browserName } = await load();
  const c = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  assert.equal(browserName(c), 'Chrome 143.0.0.0 on Windows');
  assert.equal(browserName(c + ' Edg/143.0.1.2'), 'Edge 143.0.1.2 on Windows');
});

test('extension package: nothing personal, no secrets, no "this PC" address', () => {
  const files = fs.readdirSync(EXT).filter((f) => /\.(js|html|json)$/.test(f));
  const m = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  delete m.key; // left out of the store zip
  for (const f of files) {
    const t = f === 'manifest.json' ? JSON.stringify(m) : fs.readFileSync(path.join(EXT, f), 'utf8');
    assert.doesNotMatch(t, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, f + ': an email address');
    assert.doesNotMatch(t, /AIza|GOCSPX|ghp_|-----BEGIN|eyJhbGci/, f + ': a key or token');
    assert.doesNotMatch(t, /suebsamarn|krengkrai|pliw|Intangible|[CD]:\\/i, f + ': a private name or path');
    assert.doesNotMatch(t, /127\.0\.0\.1|localhost/, f + ': a local address');
  }
  assert.deepEqual(m.permissions, ['webRequest', 'storage', 'identity']);
  assert.deepEqual(m.host_permissions, ['https://buyee.jp/*']); // one site in Chrome's install window (v0.2.3)
});

test('extension: every button on the pages has a click handler (button checklist)', () => {
  for (const [html, js] of [['welcome.html', 'welcome.js'], ['popup.html', 'popup.js']]) {
    const code = fs.readFileSync(path.join(EXT, js), 'utf8') + fs.readFileSync(path.join(EXT, 'report.js'), 'utf8');
    for (const [, tag] of fs.readFileSync(path.join(EXT, html), 'utf8').matchAll(/<button([^>]*)>/g)) {
      const id = /id="(\w+)"/.exec(tag)[1];
      assert.ok(code.includes("$('" + id + "').addEventListener('click'") || (id === 'report' && code.includes('wireReport();')), html + ' #' + id);
    }
  }
});
