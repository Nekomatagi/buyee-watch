'use strict';
// Makes the Chrome Web Store upload (v0.7.48): out/buyee-watch-extension-<version>.zip.
// The store gives the extension its own ID, so the "key" line (which pins the ID for the unpacked
// copy on the server PC) is left out of the zip. Nothing else changes.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const src = path.join(__dirname, '..', 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bw-ext-'));
const SKIP = new Set(['CHANGELOG.md']);
for (const f of fs.readdirSync(src, { recursive: true })) {
  const from = path.join(src, f);
  if (fs.statSync(from).isDirectory() || SKIP.has(f)) continue;
  fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
  fs.copyFileSync(from, path.join(tmp, f));
}
const m = { ...manifest };
delete m.key;
fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');
const outDir = path.join(__dirname, '..', 'out');
fs.mkdirSync(outDir, { recursive: true });
const zip = path.join(outDir, 'buyee-watch-extension-' + manifest.version + '.zip');
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-q', '-r', '-X', zip, '.'], { cwd: tmp });
console.log('wrote ' + zip + ' (' + Math.round(fs.statSync(zip).size / 1024) + ' KB, no "key")');
