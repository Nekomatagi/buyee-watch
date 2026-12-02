// Shared by the background worker and the extension pages.

export const SERVER = 'http://127.0.0.1:8090'; // the watch server on this PC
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
export async function signIn() {
  const methods = await fetch(SERVER + '/api/collections/users/auth-methods').then((r) => r.json());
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

  const back = new URL(await chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true }));
  if (back.searchParams.get('error')) throw new Error('Google said: ' + back.searchParams.get('error'));
  if (back.searchParams.get('state') !== google.state) throw new Error('Sign-in check failed. Please try again.');

  const res = await fetch(SERVER + '/api/collections/users/auth-with-oauth2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'google',
      code: back.searchParams.get('code'),
      codeVerifier: google.codeVerifier,
      redirectURL,
    }),
  });
  if (!res.ok) throw new Error('The server did not accept the sign-in (' + res.status + ').');
  const data = await res.json();
  await saveAuth(data.token, data.record);
  return data.record.email;
}

export async function signOut() {
  await chrome.storage.local.remove('auth');
}

export async function getLog() {
  const { log } = await chrome.storage.local.get('log');
  return log || [];
}
