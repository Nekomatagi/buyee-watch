'use strict';
// Checks a release before it goes to the PC (see RELEASE.md). Exit code 1 = something to fix.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const root = path.join(__dirname, '..');
const read = (f) => (fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f), 'utf8') : '');
const problems = [];
const ok = [];

const v = JSON.parse(read('package.json')).version;
const found = {
  'CHANGELOG.md (top entry)': (read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+)/m) || [])[1],
  'README.md': (read('README.md').match(/\(v(\d+\.\d+\.\d+)\)/) || [])[1],
  'CLAUDE.md': (read('CLAUDE.md').match(/\(v(\d+\.\d+\.\d+)\)/) || [])[1],
};
for (const [f, got] of Object.entries(found)) (got === v ? ok : problems).push(f + ': ' + (got || 'no version') + (got === v ? '' : ' (package.json says ' + v + ')'));

const manifest = read('extension/manifest.json');
if (manifest) {
  const ev = JSON.parse(manifest).version;
  const top = (read('extension/CHANGELOG.md').match(/^## (\d+\.\d+\.\d+)/m) || [])[1];
  if (top && top !== ev) problems.push('extension: manifest ' + ev + ' but extension/CHANGELOG.md says ' + top);
  else ok.push('extension ' + ev);
}

try {
  const out = execSync('npm test', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  ok.push('tests: ' + ((out.match(/^# pass (\d+)/m) || [])[1] || '?') + ' pass');
} catch (e) {
  problems.push('tests: ' + ((String(e.stdout).match(/^# fail (\d+)/m) || [])[1] || 'some') + ' failing');
}

console.log('Release check for v' + v);
for (const l of ok) console.log('  ok   ' + l);
for (const l of problems) console.log('  FIX  ' + l);
console.log(problems.length ? '\nNot ready.' : '\nReady. Next: steps 4–10 in RELEASE.md.');
process.exit(problems.length ? 1 : 0);
