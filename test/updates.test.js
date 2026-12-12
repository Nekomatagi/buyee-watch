'use strict';
// Install updates from the phone (v0.7.45).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createUpdates, firstEntry } = require('../node-red/data/lib/updates');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const data = path.join(root, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.7.44' }));
  return { root, data };
}

test('updates (v0.7.45): shows what waits, asks the Windows task, refuses doubles', () => {
  const { root, data } = setup();
  let t = Date.parse('2026-12-05T05:00:00Z');
  const u = createUpdates({ root, dataDir: data, now: () => t });

  // Nothing waiting, task never seen.
  let i = u.info();
  assert.equal(i.version, '0.7.44');
  assert.equal(i.waiting, null);
  assert.equal(i.runner.ready, false);
  assert.throws(() => u.request('install'), /No update is waiting/);
  assert.throws(() => u.request('format-c'), /Unknown action/);

  // Claude puts an update in; the task looked 20 s ago; PowerShell wrote a status with a BOM.
  fs.mkdirSync(path.join(root, 'update', 'node-red', 'data', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(root, 'update', 'package.json'), JSON.stringify({ version: '0.7.45' }));
  fs.writeFileSync(path.join(root, 'update', 'node-red', 'data', 'lib', 'updates.js'), '// new');
  fs.writeFileSync(path.join(root, 'update', 'CHANGELOG.md'), '# Changelog\n\n## 0.7.45 (5 Dec 2026): Install from the phone\n- **Install** button.\n- Goes back by itself.\n\n## 0.7.44\n- old\n');
  fs.writeFileSync(path.join(data, 'update-runner-seen.txt'), new Date(t - 20e3).toISOString());
  fs.writeFileSync(path.join(data, 'update-status.json'), '﻿{"state":"done","message":"Installed v0.7.44.","at":"2026-12-04T23:43:00Z"}');
  fs.mkdirSync(path.join(root, 'updates-installed', 'v0.7.44_20261205-064252'), { recursive: true });
  fs.mkdirSync(path.join(root, 'updates-installed', 'v0.7.7_20261202-124950'), { recursive: true });
  i = u.info();
  assert.equal(i.waiting.version, '0.7.45');
  assert.equal(i.waiting.files, 3);
  assert.deepEqual(i.waiting.notes, { title: '0.7.45 (5 Dec 2026): Install from the phone', points: ['Install button.', 'Goes back by itself.'], more: 0 });
  assert.equal(i.runner.ready, true);
  assert.equal(i.status.state, 'done', 'reads PowerShell JSON with a BOM');
  assert.deepEqual(i.installed[0], { version: '0.7.44', when: '5 Dec 06:42' });

  // The button writes one request; a second press is refused until the task takes it.
  const r = u.request('install');
  assert.deepEqual([r.action, r.from, r.to], ['install', '0.7.44', '0.7.45']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'update-request.json'), 'utf8')).action, 'install');
  assert.throws(() => u.request('rollback'), /Already working/);

  // The task took it and is running; still refused.
  fs.unlinkSync(path.join(data, 'update-request.json'));
  fs.writeFileSync(path.join(data, 'update-status.json'), JSON.stringify({ state: 'running', at: new Date(t).toISOString() }));
  assert.throws(() => u.request('install'), /Already working/);
  // A run that hung for over 15 minutes no longer blocks the buttons.
  t += 16 * 60e3;
  assert.equal(u.request('rollback').action, 'rollback');

  // Task not seen for 3+ minutes = not ready.
  t += 5 * 60e3;
  assert.equal(u.info().runner.ready, false);
});

test('updates: first changelog entry is short and plain', () => {
  const e = firstEntry('## 1.0\n' + Array.from({ length: 9 }, (_, k) => '- `p' + k + '`').join('\n'));
  assert.equal(e.points.length, 6);
  assert.equal(e.points[0], 'p0');
  assert.equal(e.more, 3);
  assert.equal(firstEntry('no entries'), null);
});

test('updates (v0.7.61): the PC double-click checks the new version and goes back by itself', () => {
  const win = path.join(__dirname, '..', 'windows');
  const common = fs.readFileSync(path.join(win, 'common.ps1'), 'utf8');
  const install = fs.readFileSync(path.join(win, 'install-update.ps1'), 'utf8');
  const runner = fs.readFileSync(path.join(win, 'update-runner.ps1'), 'utf8');
  assert.match(common, /function Wait-Version\(/);
  assert.match(common, /function Go-Back\(/);
  // The interactive path: restart without waiting, then the check, then the go-back to its own snapshot.
  assert.match(install, /restart\.ps1" -Elevated -NoWait \| Out-Null\s+# 4\. Check/);
  assert.match(install, /if \(Wait-Version \$new\)/);
  assert.match(install, /Go-Back \$last\.Name/);
  // One shared check: the runner no longer has its own copy.
  assert.doesNotMatch(runner, /function (Answers|Go-Back|Wait-Version)/);
  assert.match(runner, /if \(Wait-Version \$new\)/);
  // A rollback never replaces common.ps1, so the check stays after going back.
  assert.match(fs.readFileSync(path.join(win, 'rollback.ps1'), 'utf8'), /windows\\\\common\\.ps1/);
});
