'use strict';
// The door for the Chrome extension from any PC (v0.7.48). Tailscale Funnel puts /ext on the internet;
// the console, PocketBase and the Node-RED editor stay private. Only these few calls pass to PocketBase:
// Google sign-in, refreshing it, and the signed-in person's own items. Everything else is refused.
//   - Only invited emails (data/allowed-emails.json, plus everyone who was already a customer) get in.
//   - Adding or changing items needs the current terms accepted (data/terms-accepted.jsonl keeps each
//     acceptance: who, email, terms version, when). The extension shows the terms and a tick box.

const fs = require('node:fs');
const path = require('node:path');
const { tokenUserId } = require('./profiles');

const NO_LOG = { info() {}, warn() {}, error() {} };
const TERMS_VERSION = '1';
const ID = '[a-z0-9]{15}';
const RULES = [
  { method: 'GET', re: /^\/api\/collections\/users\/auth-methods$/, open: true },
  { method: 'POST', re: /^\/api\/collections\/users\/auth-with-oauth2$/, open: true, signIn: true },
  { method: 'POST', re: /^\/api\/collections\/users\/auth-refresh$/, signIn: true },
  { method: 'GET', re: /^\/api\/collections\/items\/records$/ },
  { method: 'POST', re: /^\/api\/collections\/items\/records$/, terms: true },
  { method: 'PATCH', re: new RegExp('^/api/collections/items/records/' + ID + '$'), terms: true },
];
const err = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const normEmail = (e) => String(e || '').trim().toLowerCase();

function createExtApi({ dataDir, pbUrl, version = '', forget = null, fetchImpl = fetch, now = () => Date.now(), logger = NO_LOG } = {}) {
  const allowFile = path.join(dataDir, 'allowed-emails.json');
  const termsFile = path.join(dataDir, 'terms-accepted.jsonl');

  // Read fresh each time: Claude or the CEO can add an email without a restart.
  function allowed() {
    try {
      const j = JSON.parse(fs.readFileSync(allowFile, 'utf8').replace(/^﻿/, ''));
      return new Set((Array.isArray(j) ? j : j.emails || []).map(normEmail));
    } catch {
      return new Set();
    }
  }
  function accepted() {
    const map = {};
    try {
      for (const line of fs.readFileSync(termsFile, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const r = JSON.parse(line);
          if (r.user) map[r.user] = r;
        } catch {}
      }
    } catch {}
    return map;
  }
  const hasTerms = (userId) => (accepted()[userId] || {}).version === TERMS_VERSION;

  async function me(token) {
    const id = tokenUserId(token);
    if (!id) throw err(401, 'Not signed in');
    const r = await fetchImpl(pbUrl + '/api/collections/users/records/' + id, { headers: { Authorization: token }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw err(401, 'Sign-in not accepted');
    const rec = await r.json();
    return { id, email: normEmail(rec.email), created: rec.created };
  }
  // Customers from before the door (created before v0.7.48) are always in; new ones need an invitation.
  const invited = (who, list = allowed()) => list.has(who.email) || (who.created && Date.parse(who.created.replace(' ', 'T')) < Date.parse('2026-12-05T07:00:00Z'));

  function hello() {
    return { app: 'buyee-watch', version, terms: TERMS_VERSION };
  }

  async function acceptTerms({ token, version: v, agent = '' }) {
    if (String(v) !== TERMS_VERSION) throw err(409, 'These terms are old. Update the extension.', { terms: TERMS_VERSION });
    const who = await me(token);
    if (!invited(who)) throw err(403, 'This Google account is not invited yet. Ask the owner.');
    const row = { user: who.id, email: who.email, version: TERMS_VERSION, at: new Date(now()).toISOString(), agent: String(agent).slice(0, 160) };
    fs.mkdirSync(dataDir, { recursive: true });
    fs.appendFileSync(termsFile, JSON.stringify(row) + '\n');
    logger.info('terms.accepted', { owner: who.id, version: TERMS_VERSION });
    return { ok: true, terms: TERMS_VERSION, at: row.at };
  }

  async function termsStatus({ token }) {
    const who = await me(token);
    const a = accepted()[who.id];
    return { terms: TERMS_VERSION, accepted: !!a && a.version === TERMS_VERSION, at: a ? a.at : null, invited: !!invited(who) };
  }

  // The PocketBase part of the door: { method, path, query, token, body } → { status, body }.
  async function pb({ method, path: p, query = '', token = '', body }) {
    const rule = RULES.find((r) => r.method === method && r.re.test(p));
    if (!rule) throw err(404, 'Not available');
    if (!rule.open && !token) throw err(401, 'Not signed in');
    let who = null;
    if (rule.terms) {
      who = await me(token);
      if (!invited(who)) throw err(403, 'This Google account is not invited yet. Ask the owner.');
      if (!hasTerms(who.id)) throw err(428, 'Please accept the terms first.', { terms: TERMS_VERSION });
      if (body && body.owner !== undefined && body.owner !== who.id) throw err(403, 'Not your list');
    }
    const q = query && /^[\w%=&.:~,()'"!<>@* +-]*$/.test(query) ? '?' + query : '';
    const res = await fetchImpl(pbUrl + p + q, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) },
      body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let out;
    try {
      out = text ? JSON.parse(text) : null;
    } catch {
      out = { error: text.slice(0, 200) };
    }
    // A Google account that is not invited does not get a sign-in, even if Google said yes.
    if (rule.signIn && res.ok && out && out.record) {
      const email = normEmail(out.record.email);
      if (!invited({ email, created: out.record.created })) {
        logger.warn('ext.not_invited', { email });
        // Google said yes, so PocketBase has just made an account. A stranger, or someone who was deleted,
        // must leave nothing behind (v0.7.66). An account that was already there is never touched.
        if (forget && out.meta && out.meta.isNew) await forget(out.record.id).catch((e) => logger.warn('ext.forget_failed', { error: e }));
        throw err(403, 'This Google account is not invited yet. Ask the owner.');
      }
    }
    return { status: res.status, body: out };
  }

  return { hello, acceptTerms, termsStatus, pb, allowed, accepted, TERMS_VERSION };
}

// Cross-site rule (v0.7.63): lets the store extension call the door without asking Chrome for permission
// to our server's address, so the install window names only buyee.jp. Only /ext/, only our store ID.
// /ext/hello (name and version, nothing private) may be read by any copy. Everything else on this
// server, the console first of all, sends no cross-site headers: other web pages stay locked out.
const STORE_ORIGIN = 'chrome-extension://bocmdppnhcpncgpjiejidkofpclinoon';
function extCors(req, done) {
  const p = String(req.path || '');
  if (!p.startsWith('/ext/')) return done(null, { origin: false });
  done(null, {
    origin: p === '/ext/hello' ? '*' : [STORE_ORIGIN],
    methods: ['GET', 'POST', 'PATCH'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  });
}

module.exports = { createExtApi, RULES, TERMS_VERSION, extCors, STORE_ORIGIN };
