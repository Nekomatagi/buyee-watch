'use strict';
// People who use the server without the extension (v0.7.62, CEO 22 Dec: a friend's emails go to the
// friend's own Gmail). The console makes a normal account with that Gmail and adds items to it.
// Everything else already works per account: digests, reminders, the person's own Home link.
// When they sign in with Google later, PocketBase finds the same email and it is the same account.
//
// The account has a random password nobody knows or sees; the only way in is Google with that email.
//
// v0.7.66 (project rule 15): "Delete this person" removes everything the server keeps about someone, and
// "New Home link" closes the links they have. Not here: the event log (masked, gone after 90 days),
// snapshots (gone after 60 days) and the emails in the server Gmail's Sent folder. The server may only
// send email, never delete it, so the console opens Gmail with the right search for the CEO.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { auctionFrom } = require('./bids');

const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const ID_RE = /^[a-z0-9]{15}$/;
const bad = (status, message) => Object.assign(new Error(message), { status });

const norm = (s) => String(s || '').trim().toLowerCase();
const firstOf = (u) => String(u.name || '').trim().split(/\s+/)[0] || String(u.email || '').split('@')[0];

function createPeople({ pb, dataDir, logger = { info() {}, warn() {} }, sent = null, profiles = null, homeLinks = null, isMaster = () => false, gmail = '' }) {
  const allowFile = path.join(dataDir, 'allowed-emails.json');
  const termsFile = path.join(dataDir, 'terms-accepted.jsonl');

  function replaceFile(file, text) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file + '.tmp', text);
    fs.renameSync(file + '.tmp', file);
  }

  // The invite list the extension's door reads (extapi.js), so signing in later just works.
  function invited() {
    let text;
    try {
      text = fs.readFileSync(allowFile, 'utf8').replace(/^\uFEFF/, '');
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw bad(500, 'The invite list (allowed-emails.json) could not be read. Nothing was changed.');
    }
    // A file we cannot read must never be replaced: that would remove everyone else's invitation.
    try {
      const j = JSON.parse(text);
      return Array.isArray(j) ? j : j.emails || [];
    } catch {
      throw bad(500, 'The invite list (allowed-emails.json) is damaged. Nothing was changed.');
    }
  }
  const saveInvited = (emails) => replaceFile(allowFile, JSON.stringify({ emails }, null, 2) + '\n');
  function invite(email) {
    const list = invited();
    if (!list.some((e) => norm(e) === email)) saveInvited([...list, email]);
  }

  // Add a person by Gmail. Adding someone twice is fine: the account they have is used.
  async function add({ email, name } = {}) {
    const e = String(email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(e)) throw bad(400, 'Type their full email address, like name@gmail.com');
    const n = String(name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60);
    invite(e);
    const have = (await pb.list('users', { filter: 'email = "' + e + '"', fields: 'id,name' }))[0];
    if (have) return { ok: true, id: have.id, name: have.name || n, existing: true };
    if (!n) throw bad(400, 'Type their name (it starts their emails)');
    const password = crypto.randomBytes(24).toString('hex');
    const rec = await pb.create('users', { email: e, name: n, emailVisibility: false, password, passwordConfirm: password });
    logger.info('person.added', { owner: rec.id });
    return { ok: true, id: rec.id, name: n, existing: false };
  }

  // Watch an auction for one person: Normal priority, so the 1-hour and 5-minute reminders are on.
  async function watch({ owner, link } = {}) {
    if (!ID_RE.test(String(owner || ''))) throw bad(400, 'Unknown account');
    const auction = auctionFrom(link);
    if (!auction) throw bad(400, 'Paste a Buyee or Yahoo auction link');
    const on = { alert_1h: true, alert_5m: true, alert_jump: true };
    const mine = (await pb.list('items', { filter: 'owner = "' + owner + '" && auction_id = "' + auction + '"', fields: 'id,priority,status' }))[0];
    if (mine) {
      if (mine.status === 'ended') throw bad(409, 'This auction has already ended');
      await pb.update('items', mine.id, { ...on, ...(!mine.priority || mine.priority === 'low' ? { priority: 'normal' } : {}) });
      return { ok: true, id: mine.id, auction, existing: true };
    }
    const rec = await pb.create('items', { owner, auction_id: auction, url: 'https://buyee.jp/item/jdirectitems/auction/' + auction, status: 'new', priority: 'normal', ...on });
    logger.info('person.watch', { owner, auction });
    return { ok: true, id: rec.id, auction, existing: false };
  }

  async function person(id) {
    if (!ID_RE.test(String(id || ''))) throw bad(400, 'Unknown account');
    const u = (await pb.list('users', { filter: 'id = "' + id + '"', fields: 'id,name,email' }))[0];
    if (!u) throw bad(404, 'This account is not here any more');
    return u;
  }

  const theirTerms = (u) => (line) => {
    try {
      const r = JSON.parse(line);
      return r.user === u.id || (Boolean(u.email) && norm(r.email) === norm(u.email));
    } catch {
      return false;
    }
  };
  function terms() {
    try {
      return fs.readFileSync(termsFile, 'utf8').split('\n').filter(Boolean);
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  // What the server keeps about one person, shown before the delete button (v0.7.66).
  async function about(id) {
    const u = await person(id);
    const items = await pb.list('items', { filter: 'owner = "' + u.id + '"', fields: 'id,bid_kind' });
    return {
      id: u.id,
      first: firstOf(u),
      master: isMaster(u),
      items: items.length,
      bids: items.filter((i) => i.bid_kind).length,
      emails: sent ? sent.list({ owner: u.id, days: 31, limit: Infinity }).length : 0,
      picture: Boolean(profiles && profiles.has(u.id)),
      terms: terms().some(theirTerms(u)),
    };
  }

  // Delete a person. `name` is their first name, typed by the CEO, so a wrong card can't be deleted by a
  // slip. The account goes last: if a file is busy, the person is still here and the button works again.
  async function remove({ id, name } = {}) {
    const u = await person(id);
    if (isMaster(u)) throw bad(409, "This is your own master account. It can't be deleted here.");
    if (norm(name) !== norm(firstOf(u))) throw bad(400, 'Type ' + firstOf(u) + ' to confirm');
    const list = invited();
    const rest = list.filter((e) => norm(e) !== norm(u.email));
    if (rest.length !== list.length) saveInvited(rest);
    if (homeLinks) homeLinks.renew(u.id); // every link they have stops working
    const all = terms();
    const others = all.filter((l) => !theirTerms(u)(l));
    if (others.length !== all.length) replaceFile(termsFile, others.map((l) => l + '\n').join(''));
    if (profiles) profiles.remove(u.id);
    if (sent) sent.remove(u.id);
    await pb.remove('users', u.id); // PocketBase deletes their items, bid plans and price history with it
    if (sent) sent.remove(u.id); // an email that went out in this same moment
    logger.info('person.deleted', { owner: u.id });
    // Only the emails this server sent: they all say "Buyee Watch". The CEO's own letters to them stay out of it.
    const search = 'in:sent to:' + norm(u.email) + ' "Buyee Watch"';
    return { ok: true, first: firstOf(u), gmail: u.email ? 'https://mail.google.com/mail/' + (gmail ? '?authuser=' + encodeURIComponent(gmail) : '') + '#search/' + encodeURIComponent(search) : '' };
  }

  // Close every Home link a person has. Their next digest brings the new one.
  async function newHomeLink({ id } = {}) {
    const u = await person(id);
    homeLinks.renew(u.id);
    logger.info('person.new_link', { owner: u.id });
    return { ok: true, first: firstOf(u) };
  }

  return { add, watch, about, remove, newHomeLink };
}

module.exports = { createPeople };
