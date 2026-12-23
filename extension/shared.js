// Shared by the background worker and the extension pages.

// Where the watch server is: always its public door (Tailscale Funnel, /ext only). Since v0.2.1 there is
// no "this PC" address any more. Since v0.2.3 the server lets this extension in by its store ID, so
// Chrome asks for buyee.jp only (needs watch server 0.7.63 or newer).
export const PUBLIC_BASE = 'https://desktop-00996mg.tail002cf1.ts.net/ext';
export const TERMS_VERSION = '1';
export const PRIVACY_URL = 'https://nekomatagi.github.io/privacy.html';

// Google accepts sign-in only from the store copy. A copy loaded from a zip has another ID: Tester mode only.
export const STORE_ID = 'bocmdppnhcpncgpjiejidkofpclinoon';
export const isStoreCopy = () => chrome.runtime.id === STORE_ID;

export async function base() {
  return PUBLIC_BASE;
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

  let back;
  try {
    back = new URL(await chrome.identity.launchWebAuthFlow({ url: authUrl, interactive }));
  } catch (e) {
    // Chrome says this when the Google window is closed, or Google could not finish (v0.2.1: plain words).
    throw new Error(interactive ? 'Sign-in did not finish. If the Google window showed an error, please tell the owner; otherwise try again.' : 'Not signed in.');
  }
  const gErr = back.searchParams.get('error');
  if (gErr === 'access_denied') throw new Error('You chose not to sign in. Nothing was changed.');
  if (gErr) throw new Error('Google could not sign you in (' + gErr + '). Please tell the owner.');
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
  await stopTester(); // a real account replaces Tester mode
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

// Tester mode (v0.2.2): try the extension with no account and no server. The list lives only in this browser.
export async function isTester() {
  const { tester } = await chrome.storage.local.get('tester');
  return Boolean(tester);
}
export async function startTester() {
  await chrome.storage.local.set({ tester: { since: new Date().toISOString() }, testItems: [] });
}
export async function stopTester() {
  await chrome.storage.local.remove(['tester', 'testItems']);
}

// The last thing that went wrong, for "Report a problem".
export async function rememberError(text) {
  await chrome.storage.local.set({ lastError: { at: new Date().toISOString(), text: String(text || '').slice(0, 500) } });
}

export async function getLog() {
  const { log } = await chrome.storage.local.get('log');
  return log || [];
}
