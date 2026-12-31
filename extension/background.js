// Buyee Watch – background worker.
// Listens for Buyee's own watch-list requests (sent when YOU click the watch button)
// and copies the auction ID to your list on the watch server.
// It never calls Buyee itself. From Buyee pages it only learns Buyee's baht rate (v0.1.7, see content.js).

import { base, pb, errorText, ID_RE, getAuth, saveAuth, secondsLeft, signIn, pictureSaved, isTester, rememberError } from './shared.js';

const BUYEE_API = 'https://buyee.jp/api/v1/watch_list/';
const FILTER = { urls: [BUYEE_API + 'add*', BUYEE_API + 'remove*'] };
const pending = new Map(); // requestId -> { action, id }
const seen = new Map(); // auction ID -> time Buyee's request was seen

// First install: open the sign-in page.
chrome.runtime.onInstalled.addListener((d) => {
  if (d.reason === 'install') chrome.tabs.create({ url: 'welcome.html' });
  else backfillPicture();
});
chrome.runtime.onStartup.addListener(() => backfillPicture());

// Accounts that signed in before 0.1.6: get the Google profile picture once, quietly.
// If Google needs a click, the welcome page shows "Add my profile picture" instead.
async function backfillPicture() {
  const a = await getAuth();
  if (!a || (await pictureSaved())) return;
  try {
    await signIn({ interactive: false, expectUserId: a.userId });
  } catch {}
}

function auctionIdFrom(details) {
  const body = details.requestBody;
  if (!body) return null;
  if (body.formData && body.formData.auctionId) return String(body.formData.auctionId[0]);
  if (body.raw && body.raw[0] && body.raw[0].bytes) {
    const text = new TextDecoder().decode(body.raw[0].bytes);
    try {
      const j = JSON.parse(text);
      if (j.auctionId) return String(j.auctionId);
    } catch {}
    const m = /auctionId=([^&]+)/.exec(text);
    if (m) return decodeURIComponent(m[1]);
  }
  return null;
}

chrome.webRequest.onBeforeRequest.addListener(
  (d) => {
    if (d.method !== 'POST') return;
    const action = d.url.includes('/watch_list/add') ? 'add' : d.url.includes('/watch_list/remove') ? 'remove' : null;
    const id = auctionIdFrom(d);
    if (!action || !id) return;
    pending.set(d.requestId, { action, id });
    seen.set(id, Date.now());
  },
  FILTER,
  ['requestBody']
);

chrome.webRequest.onCompleted.addListener((d) => {
  const p = pending.get(d.requestId);
  pending.delete(d.requestId);
  if (!p) return;
  if (d.statusCode !== 200) return note('Buyee did not accept the watch change for ' + p.id + ' (' + d.statusCode + ')', true);
  handle(p).catch((e) => note(e.message, true));
}, FILTER);

async function handle(p) {
  if (await isTester()) return testerItem(p);
  return p.action === 'add' ? addItem(p.id) : stopAlerts(p.id);
}

// Tester mode (v0.2.2): the same clicks, kept only in this browser. Nothing goes to the server.
async function testerItem({ action, id }) {
  if (!ID_RE.test(id)) return note('Skipped ' + id + ' (only Yahoo auctions for now)');
  const { testItems = [] } = await chrome.storage.local.get('testItems');
  const rest = testItems.filter((i) => i.id !== id);
  if (action === 'add') rest.unshift({ id, at: new Date().toISOString() });
  await chrome.storage.local.set({ testItems: rest.slice(0, 100) });
  return note((action === 'add' ? 'Test list: added ' : 'Test list: removed ') + id);
}

chrome.webRequest.onErrorOccurred.addListener((d) => pending.delete(d.requestId), FILTER);

// Backup check: the page script tells us about watch-button clicks.
// If Buyee's request never shows up, Buyee may have changed: warn instead of guessing.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'watchClick' && ID_RE.test(msg.id)) {
    const clickedAt = Date.now();
    setTimeout(() => {
      if ((seen.get(msg.id) || 0) < clickedAt - 1000) {
        note('Saw a watch click on ' + msg.id + ' but no Buyee request. If you are signed in to Buyee and this repeats, Buyee may have changed.', true);
      }
    }, 6000);
  }
});

// Buyee's baht rate (v0.1.7): one yen/baht pair Buyee showed. Sent when it changes, or every 6 hours,
// only while signed in. Buyee changes its rate once a day, so this is a few small messages a day.
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== 'buyeeRate') return;
  sendRate(msg.yen, msg.baht).catch(() => {});
});

async function sendRate(yen, baht) {
  if (!(yen >= 1000) || !(baht > 0)) return;
  const rate = Math.round((baht / yen) * 1e6) / 1e6;
  const { rateSent } = await chrome.storage.local.get('rateSent');
  if (rateSent && rateSent.rate === rate && Date.now() - rateSent.at < 6 * 3600e3) return;
  // Quiet: never opens the sign-in page for this; skips when not signed in or the sign-in is old.
  const a = await getAuth();
  if (!a || secondsLeft(a.token) < 60) return;
  const res = await fetch((await base()) + '/fx/buyee', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: a.token },
    body: JSON.stringify({ yen, baht }),
  });
  if (res.ok) await chrome.storage.local.set({ rateSent: { rate, at: Date.now() } });
}

// ---- watch server ----

async function auth() {
  let a = await getAuth();
  if (!a) {
    chrome.tabs.create({ url: 'welcome.html' });
    throw new Error('Please sign in first. The sign-in page is open.');
  }
  if (secondsLeft(a.token) < 2 * 86400) {
    const res = await fetch((await pb()) + '/api/collections/users/auth-refresh', { method: 'POST', headers: { Authorization: a.token } });
    if (!res.ok) {
      await chrome.storage.local.remove('auth');
      chrome.tabs.create({ url: 'welcome.html' });
      throw new Error('Your sign-in ran out. Please sign in again.');
    }
    const j = await res.json();
    await saveAuth(j.token, j.record);
    a = await getAuth();
  }
  return a;
}

async function api(a, path, method = 'GET', body) {
  let res;
  try {
    res = await fetch((await pb()) + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: a.token },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the watch server. Check your internet.');
  }
  // Terms not accepted yet (v0.2.0): open the page with the tick box.
  if (res.status === 428) {
    chrome.tabs.create({ url: 'welcome.html' });
    throw new Error('Please accept the terms first. The page is open.');
  }
  if (!res.ok) throw new Error(await errorText(res));
  return res.status === 204 ? null : res.json();
}

async function findMine(a, id) {
  const q = '?perPage=1&filter=' + encodeURIComponent('auction_id="' + id + '"');
  const r = await api(a, '/api/collections/items/records' + q);
  return r.items[0] || null;
}

const ALERTS_ON = { alert_1h: true, alert_5m: true, alert_jump: true };
const ALERTS_OFF = { alert_1h: false, alert_5m: false, alert_jump: false };

async function addItem(id) {
  if (!ID_RE.test(id)) return note('Skipped ' + id + ' (only Yahoo auctions for now)');
  const a = await auth();
  const mine = await findMine(a, id);
  if (mine) {
    await api(a, '/api/collections/items/records/' + mine.id, 'PATCH', ALERTS_ON);
    return note('Watching again: ' + id);
  }
  await api(a, '/api/collections/items/records', 'POST', {
    owner: a.userId,
    auction_id: id,
    url: 'https://buyee.jp/item/jdirectitems/auction/' + id,
    status: 'new',
    ...ALERTS_ON,
  });
  note('Added ' + id);
}

// Un-watch on Buyee = stop emails, keep the price history (useful for price prediction later).
async function stopAlerts(id) {
  if (!ID_RE.test(id)) return;
  const a = await auth();
  const mine = await findMine(a, id);
  if (!mine) return note('Removed on Buyee: ' + id + ' (was not on your list)');
  await api(a, '/api/collections/items/records/' + mine.id, 'PATCH', ALERTS_OFF);
  note('Alerts off for ' + id + ' (price history kept)');
}

// ---- small status log + badge ----

async function note(text, isError = false) {
  if (isError) await rememberError(text);
  const { log = [] } = await chrome.storage.local.get('log');
  log.unshift({ at: new Date().toISOString(), text, error: isError });
  await chrome.storage.local.set({ log: log.slice(0, 20) });
  await chrome.action.setBadgeBackgroundColor({ color: isError ? '#D93025' : '#F39200' });
  await chrome.action.setBadgeText({ text: isError ? '!' : '+1' });
  if (!isError) setTimeout(() => chrome.action.setBadgeText({ text: '' }), 4000);
}

// Anything unexpected is kept for "Report a problem" (v0.2.2).
self.addEventListener('unhandledrejection', (e) => rememberError('Unexpected: ' + ((e.reason && e.reason.message) || e.reason)));
self.addEventListener('error', (e) => rememberError('Unexpected: ' + e.message));
