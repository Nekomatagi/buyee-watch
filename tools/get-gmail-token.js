'use strict';
// One-time helper: connects your Gmail for the alert emails.
// Run on the server PC:
//   node D:\buyee-watch\tools\get-gmail-token.js "C:\path\to\client_secret_xxx.json"
// (the JSON file you downloaded from Google Cloud → Clients → watch-server)
// Your browser opens; sign in, click Advanced → Go to Buyee Watch Alerts → Allow.
// The script then writes the 4 GMAIL_ lines into D:\buyee-watch\.env for you.
// Nothing is printed or sent anywhere else.

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const readline = require('node:readline');
const { execFile } = require('node:child_process');

const ENV_FILE = path.join(__dirname, '..', '.env');
const SCOPE = 'https://www.googleapis.com/auth/gmail.send';

function findClientFile() {
  // No file given: look for the newest client_secret_*.json in the usual places.
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const dirs = [
    path.join(home, 'Downloads'), path.join(home, 'Desktop'), path.join(home, 'Documents'),
    path.join(home, 'OneDrive', 'Downloads'), path.join(home, 'OneDrive', 'Desktop'),
    path.join(__dirname, '..'), 'D:\\', 'D:\\Downloads',
  ];
  const hits = [];
  for (const d of dirs) {
    try {
      for (const f of fs.readdirSync(d)) {
        if (!/^client_secret.*\.json$/i.test(f)) continue;
        // Gmail uses the Desktop client ("installed"); skip the sign-in (Web) key files.
        try {
          if (JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')).installed) hits.push(path.join(d, f));
        } catch {}
      }
    } catch {}
  }
  hits.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (hits[0]) console.log('Using Google file: ' + hits[0]);
  return hits[0] || null;
}

function envClient() {
  // Key files are deleted after install (google-keys.cmd), so reuse the key already in .env.
  if (!fs.existsSync(ENV_FILE)) return null;
  const text = fs.readFileSync(ENV_FILE, 'utf8');
  const get = (k) => ((new RegExp('^' + k + '=(.*)$', 'm').exec(text) || [])[1] || '').trim();
  const id = get('GMAIL_CLIENT_ID');
  const secret = get('GMAIL_CLIENT_SECRET');
  return id && secret ? { id, secret } : null;
}

function readClient(file) {
  file = file || findClientFile();
  if (!file && envClient()) {
    console.log('Using the Gmail key already saved in .env.');
    return envClient();
  }
  if (!file || !fs.existsSync(file)) {
    console.log('Could not find the Google file (client_secret_....json).');
    console.log('Fix: drag the file from Google Cloud onto connect-gmail.cmd, or move it to your Downloads folder.');
    process.exit(1);
  }
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const c = j.installed;
  if (!c || !c.client_id || !c.client_secret) throw new Error('This is not the Gmail (Desktop) key file. For the sign-in key use google-keys.cmd.');
  return { id: c.client_id, secret: c.client_secret };
}

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => (rl.close(), res(a.trim()))));
}

function setEnv(values) {
  let text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  for (const [k, v] of Object.entries(values)) {
    const re = new RegExp('^' + k + '=.*$', 'm');
    text = re.test(text) ? text.replace(re, k + '=' + v) : text.replace(/\s*$/, '\n') + k + '=' + v + '\n';
  }
  fs.writeFileSync(ENV_FILE, text);
}

function openBrowser(url) {
  if (process.platform === 'win32') execFile('rundll32', ['url.dll,FileProtocolHandler', url], () => {});
  else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], () => {});
}

async function main() {
  const client = readClient(process.argv[2]);
  const address = process.argv[3] || (await ask('Your Gmail address (alerts are sent from and to it): '));
  if (!address.includes('@')) throw new Error('That is not an email address.');

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const code = url.searchParams.get('code');
    if (!code) return res.end('Waiting for Google...');
    const redirect = 'http://127.0.0.1:' + server.address().port;
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: client.id, client_secret: client.secret, redirect_uri: redirect, grant_type: 'authorization_code' }),
    });
    const data = await r.json();
    if (data.refresh_token) {
      setEnv({
        GMAIL_ADDRESS: address,
        GMAIL_CLIENT_ID: client.id,
        GMAIL_CLIENT_SECRET: client.secret,
        GMAIL_REFRESH_TOKEN: data.refresh_token,
      });
      res.end('Done. Gmail is connected. You can close this tab.');
      console.log('\nDone: Gmail settings saved in ' + ENV_FILE);
      console.log('Now restart the server: windows\\stop.ps1 then windows\\start.ps1');
    } else {
      res.end('Something went wrong. See the PowerShell window.');
      console.log('Google said:', data.error, data.error_description || '');
    }
    server.close();
  });

  server.listen(53682, '127.0.0.1', () => {
    const redirect = 'http://127.0.0.1:' + server.address().port;
    const auth =
      'https://accounts.google.com/o/oauth2/v2/auth?' +
      new URLSearchParams({ client_id: client.id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', login_hint: address });
    try {
      fs.mkdirSync(path.join(__dirname, '..', 'logs'), { recursive: true });
      fs.writeFileSync(path.join(__dirname, '..', 'logs', 'gmail-link.txt'), auth + '\n');
    } catch {}
    console.log('\nWaiting for Google sign-in (keep this window open)...');
    console.log('Opening Google sign-in in your browser...');
    console.log('If nothing opens, copy this whole link into your browser:\n\n' + auth + '\n');
    openBrowser(auth);
  });
}

main().catch((e) => {
  console.log('Error: ' + e.message);
  process.exit(1);
});
