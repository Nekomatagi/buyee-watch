// Shared by the background worker and the extension pages.

// Where the watch server is (v0.2.0): on this PC when it runs here, otherwise through its public door
// (Tailscale Funnel, /ext only). Checked once a day and remembered.
export const LOCAL_BASE = 'http://127.0.0.1:1880/ext';
export const PUBLIC_BASE = 'https://desktop-00996mg.tail002cf1.ts.net/ext';
export const TERMS_VERSION = '1';
export const PRIVACY_URL = 'https://nekomatagi.github.io/privacy.html';

async function answers(url) {
  try {
    const r = await fetch(url + '/hello', { signal: AbortSignal.timeout(2500), cache: 'no-store' });
    return r.ok && (await r.json()).app === 'buyee-watch';
  } catch {
    return false;
  }
}

export async function base({ fresh = false } = {}) {
  const { base: b } = await chrome.storage.local.get('base');
  if (!fresh && b && Date.now() - b.at < 86400e3) return b.url;
  const url = (await answers(LOCAL_BASE)) ? LOCAL_BASE : PUBLIC_BASE;
  await chrome.storage.local.set({ base: { url, at: Date.now() } });
  return url;
}
// PocketBase, through the door: sign-in and your own items only.
export const pb = async () => (await base()) + '/pb';

// The server's error text, e.g. "This Google account is not invited yet. Ask the owner."
export async function errorText(res) {
  try {
    const j = await res.clone().json();
    if (j && (j.error || j.message)) return j.error || j.message;
  } catch {}
  return 'The watch server said ' + res.status + '.';
}

export const ID_RE = /^(?:[a-z]\d{9,11}|\d{10})$/; // Yahoo auction IDs

export async function getAuth() {
  const { auth } = await chrome.storage.local.get('auth');
  return auth || null;
}

export async function saveAuth(token, record) {
  await chrome.storage.local.set({ auth: { token, userId: record.id, email: record.email } });
}

// Seconds until the sign-in token expires (read from the token itself).
export function secondsLeft(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.exp - Date.now() / 1000;
  } catch {
    return 0;
  }
}

// "Sign in with Google" through the watch server (PocketBase OAuth2 with PKCE).
// interactive false = try quietly with the Google account already signed in (used once after updating,
// to fetch the profile picture). A quiet sign-in must be the same user, or nothing changes.
export async function signIn({ interactive = true, expectUserId = '' } = {}) {
  const PB = await pb();
  let methods;
  try {
    methods = await fetch(PB + '/api/collections/users/auth-methods').then((r) => r.json());
  } catch {
    throw new Error('Cannot reach the watch server. Check your internet, then try again.');
  }
  const google = ((methods.oauth2 && methods.oauth2.providers) || []).find((p) => p.name === 'google');
  if (!google) throw new Error('Google sign-in is not set up on the server yet.');

  const redirectURL = chrome.identity.getRedirectURL();
  let authUrl = google.authURL;
  if (authUrl.endsWith('redirect_uri=')) authUrl += encodeURIComponent(redirectURL);
  else {
    const u = new URL(authUrl);
    u.searchParams.set('redirect_uri', redirectURL);
    authUrl = u.toString();
  }

  const back = new URL(await chrome.identity.launchWebAuthFlow({ url: authUrl, interactive }));
  if (back.searchParams.get('error')) throw new Error('Google said: ' + back.searchParams.get('error'));
  if (back.searchParams.get('state') !== google.state) throw new Error('Sign-in check failed. Please try again.');

  const res = await fetch(PB + '/api/collections/users/auth-with-oauth2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'google',
      code: back.searchParams.get('code'),
      codeVerifier: google.codeVerifier,
      redirectURL,
    }),
  });
  if (!res.ok) throw new Error(await errorText(res));
  const data = await res.json();
  if (expectUserId && data.record.id !== expectUserId) throw new Error('A different Google account answered; nothing changed.');
  await saveAuth(data.token, data.record);
  await sendPicture(data.token, data.meta && data.meta.avatarURL).catch(() => false);
  return data.record.email;
}

// Google profile picture (v0.1.6): the server PC saves it once, for the console's customer cards.
export async function sendPicture(token, url) {
  if (!url) return false;
  const res = await fetch((await base()) + '/profile/picture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: token },
    body: JSON.stringify({ url }),
  });
  if (res.ok) await chrome.storage.local.set({ pictureSaved: true });
  return res.ok;
}

export async function pictureSaved() {
  const { pictureSaved: v } = await chrome.storage.local.get('pictureSaved');
  return Boolean(v);
}

export async function signOut() {
  await chrome.storage.local.remove(['auth', 'pictureSaved', 'terms']);
}

// Terms (v0.2.0): the tick box before sign-in. The server keeps who accepted which version, and when.
export async function termsAccepted() {
  const { terms } = await chrome.storage.local.get('terms');
  return Boolean(terms && terms.version === TERMS_VERSION);
}
export async function acceptTerms(token) {
  const res = await fetch((await base()) + '/terms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: token },
    body: JSON.stringify({ version: TERMS_VERSION }),
  });
  if (!res.ok) throw new Error(await errorText(res));
  const j = await res.json();
  await chrome.storage.local.set({ terms: { version: TERMS_VERSION, at: j.at } });
  return j.at;
}
// What the server says (an account may have accepted on another PC).
export async function serverTerms(token) {
  try {
    const res = await fetch((await base()) + '/terms', { headers: { Authorization: token } });
    if (!res.ok) return null;
    const j = await res.json();
    if (j.accepted) await chrome.storage.local.set({ terms: { version: j.terms, at: j.at } });
    return j;
  } catch {
    return null;
  }
}

export async function getLog() {
  const { log } = await chrome.storage.local.get('log');
  return log || [];
}
