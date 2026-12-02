'use strict';
// PC section of the monitor (v0.7.16).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPc, cpuPct, since, tailLog, listLogs } = require('../node-red/data/lib/pc');

test('pc: CPU % from two readings, uptime in words', () => {
  assert.equal(cpuPct({ idle: 100, total: 200 }, { idle: 150, total: 400 }), 75);
  assert.equal(cpuPct({ idle: 1, total: 1 }, { idle: 1, total: 1 }), null);
  assert.equal(since(8 * 60), '8 min');
  assert.equal(since(5 * 3600 + 12 * 60), '5 h 12 min');
  assert.equal(since(3 * 86400 + 4 * 3600), '3 d 4 h');
});

test('pc: status has CPU history, memory, disks, parts and logs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
  fs.writeFileSync(path.join(dir, 'watchdog.txt'), 'line 1\nline 2\n');
  fs.writeFileSync(path.join(dir, 'secret.env'), 'X=1');
  let busy = 0;
  const cpus = () => [{ model: 'Test CPU', times: { user: 100 + busy, nice: 0, sys: 0, idle: 1000 + (100 - busy) * 0, irq: 0 } }];
  const pc = createPc({
    disks: [dir],
    logDirs: { server: dir },
    probes: { 'PocketBase (database)': 'http://pb/api/health', 'Ollama (AI summaries)': 'http://ollama/api/tags' },
    fetchImpl: async (url) => { if (url.includes('ollama')) throw new Error('down'); return { ok: true }; },
    cpus,
    mem: () => ({ total: 16 * 1024 ** 3, free: 4 * 1024 ** 3 }),
    cacheMs: 0,
  });
  busy = 50; pc.sample();
  const s = await pc.status();
  assert.equal(s.cpu.now, 100); // only busy time was added between the two readings
  assert.equal(s.memory.usedPct, 75);
  assert.equal(s.memory.totalGB, 16);
  assert.equal(s.disks.length, 1);
  assert.deepEqual(s.parts.map((p) => [p.name, p.ok]), [['Node-RED (alerts, emails, this page)', true], ['PocketBase (database)', true], ['Ollama (AI summaries)', false]]);
  assert.deepEqual(s.logs.map((l) => l.name), ['watchdog.txt'], 'only .txt/.log/.jsonl files are listed');
  assert.equal(s.history.length, 1);
  pc.stop();
});

test('pc: a log can be read only by its plain name in a known folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
  fs.writeFileSync(path.join(dir, 'app.log'), Array.from({ length: 500 }, (_, i) => 'line ' + i).join('\n') + '\n');
  const dirs = { server: dir };
  const text = tailLog(dirs, 'server', 'app.log');
  assert.equal(text.split('\n').length, 300);
  assert.match(text, /line 499$/);
  for (const [g, n] of [['server', '../secret.log'], ['server', '..\\x.log'], ['nope', 'app.log'], ['server', 'missing.log'], ['server', '.env']]) {
    assert.throws(() => tailLog(dirs, g, n), /Unknown log/);
  }
  assert.equal(listLogs({ gone: path.join(dir, 'nothing') }).length, 0);
});

test('pc: Windows service light (RustDesk), read-only', async () => {
  const { serviceState } = require('../node-red/data/lib/pc');
  const asked = [];
  const run = (out, fail) => async (cmd, args) => { asked.push([cmd, ...args]); if (fail) throw Object.assign(new Error('exit 1060'), { stdout: out }); return out; };
  assert.deepEqual(await serviceState('RustDesk', run('SERVICE_NAME: RustDesk\n        STATE              : 4  RUNNING\n')), { ok: true, state: 'running' });
  assert.deepEqual(await serviceState('RustDesk', run('        STATE              : 1  STOPPED\n')), { ok: false, state: 'stopped' });
  assert.deepEqual(await serviceState('RustDesk', run('[SC] OpenService FAILED 1060:', true)), { ok: false, state: 'not installed' });
  assert.deepEqual(asked[0], ['sc.exe', 'query', 'RustDesk'], 'only "query", never start or stop');
  assert.deepEqual(await serviceState('x & del *', run('')), { ok: false, state: 'unknown' }, 'odd names are never run');
  const pc = createPc({ services: { 'RustDesk (remote desktop)': 'RustDesk' }, runImpl: run('STATE : 4 RUNNING'), cacheMs: 0, fetchImpl: async () => ({ ok: true }) });
  const s = await pc.status();
  assert.deepEqual(s.parts.at(-1), { name: 'RustDesk (remote desktop)', service: true, ok: true, state: 'running' });
});

test('pc: reads network bytes from netstat -e and the graphics card from nvidia-smi (v0.7.29)', () => {
  const { parseNetstat, parseGpu } = require('../node-red/data/lib/pc');
  const net = 'Interface Statistics\r\n\r\n                           Received            Sent\r\n\r\nBytes                    2193049012       184392001\r\nUnicast packets             1700000          900000\r\n';
  assert.deepEqual(parseNetstat(net), { rx: 2193049012, tx: 184392001 });
  assert.equal(parseNetstat('nothing'), null);
  assert.deepEqual(parseGpu('NVIDIA GeForce RTX 3050, 2, 44, 512, 8192\r\n'), { name: 'NVIDIA GeForce RTX 3050', util: 2, temp: 44, memUsedMB: 512, memTotalMB: 8192 });
  assert.equal(parseGpu(''), null);
});
