'use strict';
// Google keys (OAuth client secrets) for the watch server.
// Double-click google-keys.cmd, or drag a downloaded client_secret_....json onto it.
//
// What it does:
//   1. Install: tests a newly downloaded key with Google FIRST, then installs it
//      (Gmail key -> .env, sign-in key -> PocketBase). A key Google rejects is never installed.
//   2. Clean up: offers to delete downloaded key files (they should not lie around).
//   3. Status: shows which key is in use (last 4 characters only), if it works, and when to rotate.
// It never prints a whole secret. The key list in data/google-keys.json holds only the last 4
// characters and dates, so it is safe to keep.

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const ROOT = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const INVENTORY = path.join(ROOT, 'data', 'google-keys.json');
const PB = 'http://127.0.0.1:8090';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const EXTENSION_REDIRECT = 'https://mjljijooepfaedjobmihddffcbggfamb.chromiumapp.org/';
const ROTATE_DAYS = 180; // rotate at least twice a year, and at once after any leak

const tail = (s) => (s ? '****' + String(s).slice(-4) : '(none)');
const shortId = (id) => String(id || '').split('-')[1]?.slice(0, 8) || String(id || '').slice(0, 8);

// ---------- files ----------

function readEnv(file = ENV_FILE) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

function setEnv(values, file = ENV_FILE) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  for (const [k, v] of Object.entries(values)) {
    const re = new RegExp('^' + k + '=.*$', 'm');
    text = re.test(text) ? text.replace(re, k + '=' + v) : text.replace(/\s*$/, '\n') + k + '=' + v + '\n';
  }
  fs.writeFileSync(file, text);
}

function readInventory(file = INVENTORY) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function saveInventory(inv, file = INVENTORY) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(inv, null, 2) + '\n');
}

// Reads a Google key file. type: 'gmail' (Desktop client) or 'signin' (Web client).
function readKeyFile(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j.installed && j.installed.client_id && j.installed.client_secret)
      return { file, type: 'gmail', id: j.installed.client_id, secret: j.installed.client_secret };
    if (j.web && j.web.client_id && j.web.client_secret)
      return { file, type: 'signin', id: j.web.client_id, secret: j.web.client_secret };
  } catch {}
  return null;
}

function keyFolders() {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  return [
    path.join(home, 'Downloads'), path.join(home, 'Desktop'), path.join(home, 'Documents'),
    path.join(home, 'OneDrive', 'Downloads'), path.join(home, 'OneDrive', 'Desktop'),
    ROOT, 'D:\\', 'D:\\Downloads',
  ];
}

// All key files lying around, newest first.
function findKeyFiles(dirs = keyFolders()) {
  const out = [];
  const seen = new Set();
  for (const d of dirs) {
    let names = [];
    try {
      names = fs.readdirSync(d);
    } catch {
      continue;
    }
    for (const n of names) {
      if (!/^client_secret.*\.json$/i.test(n)) continue;
      const f = path.resolve(d, n);
      if (seen.has(f.toLowerCase())) continue;
      seen.add(f.toLowerCase());
      const k = readKeyFile(f);
      if (k) out.push({ ...k, mtime: fs.statSync(f).mtimeMs });
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

// ---------- tests with Google (no email is sent, nobody signs in) ----------

// Gmail key: a real token refresh. Works = the key and the Gmail connection are both good.
async function testGmailKey({ id, secret, refreshToken }, fetchImpl = fetch) {
  if (!refreshToken) return { ok: false, why: 'Gmail is not connected yet (no refresh token in .env)' };
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  if (res.ok) return { ok: true };
  const j = await res.json().catch(() => ({}));
  if (j.error === 'invalid_client' || j.error === 'unauthorized_client') return { ok: false, why: 'Google rejected this key' };
  if (j.error === 'invalid_grant') return { ok: false, why: 'The key is fine, but the Gmail connection expired: run connect-gmail.cmd' };
  return { ok: false, why: 'Google said: ' + (j.error || 'HTTP ' + res.status) };
}

// Sign-in key: send a fake one-time code. Google checks the key first:
// "invalid_client" = bad key; "invalid_grant" (bad code) = the key itself is good.
async function testSignInKey({ id, secret }, fetchImpl = fetch) {
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: id, client_secret: secret, code: 'key-check-not-a-real-code',
      redirect_uri: EXTENSION_REDIRECT, grant_type: 'authorization_code',
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (j.error === 'invalid_client' || j.error === 'unauthorized_client')
    return { ok: false, why: 'Google rejected this key. A brand-new key can take a few minutes (sometimes hours) to work: try again later.' };
  if (j.error === 'invalid_grant') return { ok: true };
  if (j.error === 'redirect_uri_mismatch') return { ok: false, why: 'Key OK, but the extension address is missing in Google Cloud' };
  return { ok: false, why: 'Unexpected answer from Google: ' + (j.error || 'HTTP ' + res.status) };
}

// ---------- PocketBase (sign-in key lives here) ----------

async function pbLogin(env, fetchImpl = fetch) {
  const res = await fetchImpl(PB + '/api/collections/_superusers/auth-with-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: env.PB_ADMIN_EMAIL, password: env.PB_ADMIN_PASSWORD }),
  }).catch(() => null);
  if (!res || !res.ok) throw new Error('Cannot log in to PocketBase. Is the server running? (restart-server.cmd)');
  return (await res.json()).token;
}

async function installSignInKey(env, key, fetchImpl = fetch) {
  const token = await pbLogin(env, fetchImpl);
  const res = await fetchImpl(PB + '/api/collections/users', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: token },
    body: JSON.stringify({
      oauth2: {
        enabled: true,
        // Keep the Google name; never download profile photos (no images stored on the server).
        mappedFields: { id: '', name: 'name', username: '', avatarURL: '' },
        providers: [{ name: 'google', clientId: key.id, clientSecret: key.secret }],
      },
    }),
  });
  if (!res.ok) throw new Error('PocketBase refused the change: HTTP ' + res.status);
}

async function signInIsOn(fetchImpl = fetch) {
  const m = await fetchImpl(PB + '/api/collections/users/auth-methods').then((r) => r.json()).catch(() => null);
  return Boolean(m && ((m.oauth2 && m.oauth2.providers) || []).some((p) => p.name === 'google'));
}

// ---------- main ----------

function ask(q) {
  if (!process.stdin.isTTY) return Promise.resolve('y');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => (rl.close(), res(a.trim().toLowerCase()))));
}

const daysAgo = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
const dueDate = (iso) => new Date(new Date(iso).getTime() + ROTATE_DAYS * 86400000).toISOString().slice(0, 10);

async function install(key, env, inv) {
  const label = key.type === 'gmail' ? 'Gmail key' : 'Sign-in key';
  console.log('\nNew ' + label + ' ' + tail(key.secret) + ' (client ' + shortId(key.id) + ') from ' + key.file);

  if (key.type === 'gmail') {
    if (env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_ID !== key.id) {
      console.log('  This key belongs to a different Gmail client. Not installed.');
      console.log('  (A new Gmail client needs connect-gmail.cmd instead.)');
      return false;
    }
    if (env.GMAIL_CLIENT_SECRET === key.secret) {
      console.log('  Already in use. Nothing to install.');
      return true;
    }
    const t = await testGmailKey({ id: key.id, secret: key.secret, refreshToken: env.GMAIL_REFRESH_TOKEN });
    if (!t.ok) return console.log('  NOT installed: ' + t.why), false;
    setEnv({ GMAIL_CLIENT_SECRET: key.secret });
    env.GMAIL_CLIENT_SECRET = key.secret;
    inv.gmail = { clientId: shortId(key.id), keyEnds: key.secret.slice(-4), installed: new Date().toISOString() };
    console.log('  Tested with Google: OK. Installed in .env.');
    console.log('  NEXT: double-click restart-server.cmd, then in Google Cloud > Clients > watch-server');
    console.log('        disable every secret except ' + tail(key.secret) + '.');
  } else {
    const t = await testSignInKey(key);
    if (!t.ok) return console.log('  NOT installed: ' + t.why), false;
    await installSignInKey(env, key);
    inv.signin = { clientId: shortId(key.id), keyEnds: key.secret.slice(-4), installed: new Date().toISOString() };
    console.log('  Tested with Google: OK. Installed in PocketBase (no restart needed).');
    console.log('  NEXT: in Google Cloud > Clients > buyee-watch-extension, disable every secret except ' + tail(key.secret) + '.');
  }
  saveInventory(inv);
  return true;
}

async function status(env, inv) {
  console.log('\n=== Google keys in use ===');
  if (env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET) {
    const t = await testGmailKey({ id: env.GMAIL_CLIENT_ID, secret: env.GMAIL_CLIENT_SECRET, refreshToken: env.GMAIL_REFRESH_TOKEN }).catch((e) => ({ ok: false, why: e.message }));
    console.log('Gmail key   ' + tail(env.GMAIL_CLIENT_SECRET) + '  client ' + shortId(env.GMAIL_CLIENT_ID) + '  ' + (t.ok ? 'works' : 'PROBLEM: ' + t.why));
    if (inv.gmail && inv.gmail.installed) console.log('            installed ' + daysAgo(inv.gmail.installed) + ' days ago, rotate by ' + dueDate(inv.gmail.installed));
  } else console.log('Gmail key   not set up (connect-gmail.cmd)');

  const on = await signInIsOn();
  if (inv.signin) console.log('Sign-in key ****' + inv.signin.keyEnds + '  client ' + inv.signin.clientId + '  ' + (on ? 'Google sign-in is on' : 'PROBLEM: Google sign-in is off'));
  else console.log('Sign-in key ' + (on ? 'on (installed before this tool)' : 'not set up yet'));
  if (inv.signin && inv.signin.installed) console.log('            installed ' + daysAgo(inv.signin.installed) + ' days ago, rotate by ' + dueDate(inv.signin.installed));
}

// Which key files can go: copies of keys in use, and older keys (replaced or leaked).
// Kept: the newest file of a type whose key is not installed yet (it may still be waiting
// for Google to activate it, which can take minutes to hours).
function planCleanup(files, env, inv) {
  const inUse = (f) =>
    f.type === 'gmail' ? f.secret === env.GMAIL_CLIENT_SECRET : Boolean(inv.signin && inv.signin.keyEnds === f.secret.slice(-4));
  const newestOf = {};
  for (const f of files) if (!newestOf[f.type]) newestOf[f.type] = f; // files are newest first
  return files.map((f) => ({ ...f, inUse: inUse(f), keep: !inUse(f) && newestOf[f.type] === f }));
}

async function cleanup(env, inv) {
  const plan = planCleanup(findKeyFiles(), env, inv);
  if (!plan.length) return console.log('\nNo downloaded key files found. Good.');
  console.log('\nDownloaded key files (they should not lie around):');
  for (const f of plan) {
    const what = f.inUse ? 'in use, installed' : f.keep ? 'NEW, not installed yet: keeping' : 'old key';
    console.log('  ' + (f.type === 'gmail' ? 'Gmail  ' : 'Sign-in') + ' ' + tail(f.secret) + '  ' + what + '  ' + f.file);
  }
  const gone = plan.filter((f) => !f.keep);
  if (!gone.length) return;
  const a = await ask('Delete the ' + gone.length + ' file(s) not marked "keeping"? [Y/n] ');
  if (a === 'n') return console.log('Kept. Please delete them yourself soon.');
  for (const f of gone) {
    try {
      fs.unlinkSync(f.file);
      console.log('  deleted ' + f.file);
    } catch (e) {
      console.log('  could not delete ' + f.file + ': ' + e.message);
    }
  }
}

async function main() {
  const env = readEnv();
  const inv = readInventory();
  const given = process.argv[2];

  if (given) {
    const key = readKeyFile(given);
    if (!key) console.log('That file is not a Google key file: ' + given);
    else await install(key, env, inv);
  } else {
    // Install the newest key of each type that is not in use yet.
    const files = findKeyFiles();
    const newestGmail = files.find((f) => f.type === 'gmail');
    const newestSignin = files.find((f) => f.type === 'signin');
    // Found (not dragged) files: ask first, so an old copy can never replace a newer key by accident.
    const offer = async (key, label) => {
      const a = await ask('\nFound a ' + label + ' ' + tail(key.secret) + ' that is not in use (' + key.file + '). Install it? [Y/n] ');
      if (a !== 'n') await install(key, env, inv);
    };
    if (newestGmail && newestGmail.secret !== env.GMAIL_CLIENT_SECRET) await offer(newestGmail, 'Gmail key');
    if (newestSignin && !(inv.signin && inv.signin.keyEnds === newestSignin.secret.slice(-4))) await offer(newestSignin, 'sign-in key');
  }
  await status(env, inv);
  await cleanup(env, inv);
}

if (require.main === module) {
  main().catch((e) => {
    console.log('Error: ' + e.message);
    process.exitCode = 1;
  });
}

module.exports = { main, tail, readKeyFile, findKeyFiles, planCleanup, testGmailKey, testSignInKey, readEnv, setEnv, dueDate };
