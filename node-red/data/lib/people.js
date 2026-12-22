'use strict';
// People who use the server without the extension (v0.7.62, CEO 22 Dec: a friend's emails go to the
// friend's own Gmail). The console makes a normal account with that Gmail and adds items to it.
// Everything else already works per account: digests, reminders, the person's own Home link.
// When they sign in with Google later, PocketBase finds the same email and it is the same account.
//
// The account has a random password nobody knows or sees; the only way in is Google with that email.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { auctionFrom } = require('./bids');

const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const ID_RE = /^[a-z0-9]{15}$/;
const bad = (status, message) => Object.assign(new Error(message), { status });

function createPeople({ pb, dataDir, logger = { info() {}, warn() {} } }) {
  const allowFile = path.join(dataDir, 'allowed-emails.json');

  // The invite list the extension's door reads (extapi.js), so signing in later just works.
  function invite(email) {
    let list = [];
    let text = null;
    try {
      text = fs.readFileSync(allowFile, 'utf8').replace(/^﻿/, '');
    } catch {}
    if (text !== null) {
      // A file we cannot read must never be replaced: that would remove everyone else's invitation.
      try {
        const j = JSON.parse(text);
        list = Array.isArray(j) ? j : j.emails || [];
      } catch {
        throw bad(500, 'The invite list (allowed-emails.json) is damaged. Nothing was changed.');
      }
    }
    if (list.some((e) => String(e).trim().toLowerCase() === email)) return false;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(allowFile + '.tmp', JSON.stringify({ emails: [...list, email] }, null, 2) + '\n');
    fs.renameSync(allowFile + '.tmp', allowFile);
    return true;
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

  return { add, watch };
}

module.exports = { createPeople };
