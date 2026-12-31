'use strict';
// Customer profile pictures (v0.7.29, Sprint 3 decision 2 Dec): at Google sign-in the extension sends
// the Google picture link; the server checks the sign-in is real, downloads the picture once and keeps it
// in C:\BuyeeWatchData\user-profile\<user id>.jpg. The monitor shows it on the customer's card.

const fs = require('node:fs');
const path = require('node:path');

const NO_LOG = { info() {}, warn() {}, error() {} };
const MAX_BYTES = 2 * 1024 * 1024;
const ID_RE = /^[a-z0-9]{15}$/; // PocketBase record ids
// Only Google's own picture servers: the server never fetches an address someone else chose.
const HOST_RE = /^lh\d*\.googleusercontent\.com$/i;

function tokenUserId(token) {
  try {
    const body = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    return ID_RE.test(body.id || '') ? body.id : '';
  } catch {
    return '';
  }
}

// The sign-in must be real: PocketBase only shows this user's record to this user's token.
// Also used by fx.js for the extension's Buyee-rate reports (v0.7.44).
async function verifyUser({ token, pbUrl, fetchImpl = fetch }) {
  const id = tokenUserId(token);
  if (!id) throw Object.assign(new Error('Not signed in'), { status: 401 });
  const who = await fetchImpl(pbUrl + '/api/collections/users/records/' + id, { headers: { Authorization: token }, signal: AbortSignal.timeout(8000) });
  if (!who.ok) throw Object.assign(new Error('Sign-in not accepted'), { status: 401 });
  return id;
}

// Google gives a 96 px picture ("=s96-c"); ask for 256 px instead.
function biggerPicture(url) {
  return String(url).replace(/=s\d+(-c)?$/, '=s256-c');
}

function createProfiles({ dir, pbUrl, fetchImpl = fetch, logger = NO_LOG } = {}) {
  const file = (id) => path.join(dir, id + '.jpg');

  async function save({ token, url }) {
    const id = await verifyUser({ token, pbUrl, fetchImpl });
    let u;
    try {
      u = new URL(url);
    } catch {
      throw Object.assign(new Error('Not a picture link'), { status: 400 });
    }
    if (u.protocol !== 'https:' || !HOST_RE.test(u.hostname)) throw Object.assign(new Error('Only Google profile pictures'), { status: 400 });
    const res = await fetchImpl(biggerPicture(u.toString()), { signal: AbortSignal.timeout(15000) });
    const type = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    if (!res.ok || !/^image\//.test(type)) throw Object.assign(new Error('Could not download the picture'), { status: 502 });
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) throw Object.assign(new Error('Picture too big'), { status: 400 });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file(id), buf);
    logger.info('profile.picture', { owner: id, kb: Math.round(buf.length / 1024) });
    return { ok: true, id };
  }

  function image(id) {
    if (!ID_RE.test(id || '')) throw Object.assign(new Error('Unknown picture'), { status: 404 });
    try {
      return { type: 'image/jpeg', body: fs.readFileSync(file(id)) };
    } catch {
      throw Object.assign(new Error('Unknown picture'), { status: 404 });
    }
  }

  function has(id) {
    return ID_RE.test(id || '') && fs.existsSync(file(id));
  }

  function remove(id) {
    if (ID_RE.test(id || '')) fs.rmSync(file(id), { force: true });
  }

  return { save, image, has, remove, dir };
}

module.exports = { createProfiles, tokenUserId, biggerPicture, verifyUser };
