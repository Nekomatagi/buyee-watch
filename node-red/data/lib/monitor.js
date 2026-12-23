'use strict';
// Customer monitor: one page on this PC, http://127.0.0.1:1880/monitor
// Shows each signed-in user (customer), what they watch, shared auctions, recent activity
// and server health. Read-only. Emails are masked. Nothing leaves the PC.
//
// Built to stay light with much more data (v0.7.8):
// - the overview asks the database only for live items and items that ended in the last 7 days,
//   and only for the fields it shows; the answer is kept 15 s (several open tabs = one query)
// - one customer's full list is loaded only when you open their card (/monitor/customer/<id>)
// - the log is read incrementally (only new lines), and only the events the page needs are kept
// - long lists are capped; the page searches, sorts and shows more on demand

const fs = require('node:fs');
const path = require('node:path');
const { maskEmail } = require('./log');
const { LEVELS, levelOf } = require('./alerts');

const MB = 1024 * 1024;
const DAY = 86400000;
const RECENT_DAYS = 7;
const ACTIVE = new Set(['new', 'running']);
const FEED_EVENTS = new Set(['item.added', 'email.sent', 'item.ended', 'item.relisted']);
const DIGEST_NAME = { 'summary-morning': 'Morning', 'summary-noon': 'Midday', 'summary-evening': 'Evening', 'summary-night': 'Night' };
const ITEM_FIELDS = 'id,owner,auction_id,status,alert_1h,alert_5m,alert_jump,priority,title_en,title_ja,price,bids,end_time,created';
const USER_FIELDS = 'id,email,name,created,alert_level,priority';
const MAX_SHARED = 200;
const MAX_FEED = 40;
const ID_RE = /^[a-z0-9]{15}$/;

const alertsOn = (i) => Boolean(i.alert_1h || i.alert_5m || i.alert_jump);
const { cleanTitle } = require('./mail');
const { pastEnds, markRelisted } = require('./relist');
const titleOf = (i) => cleanTitle(i.title_en || i.title_ja) || i.auction_id; // no seller stars (v0.7.22)
const ms = (d) => (d ? new Date(d).getTime() : NaN);
// PocketBase stores dates as "2026-12-02 06:00:00.000Z"; filters compare them as text.
const pbDate = (t) => new Date(t).toISOString().replace('T', ' ');

// Total size of a folder in bytes (0 if it can't be read).
function folderBytes(dir) {
  let total = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) total += folderBytes(p);
      else if (e.isFile()) total += fs.statSync(p).size;
    } catch {}
  }
  return total;
}

// Keeps the last `hours` of the events the page needs, reading only new log lines each time.
// Log files are named by UTC day (logs/app/2026-12-02.jsonl).
function createEventTail(logDir, hours = 24) {
  const files = new Map(); // file name -> { pos, rest: Buffer }
  let events = [];

  function keep(e) {
    if (FEED_EVENTS.has(e.ev)) return { t: e.t, lvl: e.lvl, ev: e.ev, kind: e.kind, auction: e.auction, owner: e.owner, to: e.to, title: e.title, price: e.price, final_price: e.final_price, upcoming: e.upcoming, ended: e.ended, relisted: e.relisted };
    if (e.lvl === 'error') return { t: e.t, lvl: e.lvl, ev: e.ev };
    return null;
  }

  return function read(t) {
    if (!logDir) return [];
    const from = t - hours * 3600000;
    const names = [...new Set([new Date(from).toISOString().slice(0, 10), new Date(t).toISOString().slice(0, 10)])].sort().map((d) => d + '.jsonl');
    for (const name of names) {
      const p = path.join(logDir, name);
      let size;
      try {
        size = fs.statSync(p).size;
      } catch {
        continue;
      }
      const f = files.get(name) || { pos: 0, rest: Buffer.alloc(0) };
      if (size < f.pos) Object.assign(f, { pos: 0, rest: Buffer.alloc(0) }); // file was replaced
      if (size > f.pos) {
        const buf = Buffer.alloc(size - f.pos);
        const fd = fs.openSync(p, 'r');
        try {
          fs.readSync(fd, buf, 0, buf.length, f.pos);
        } finally {
          fs.closeSync(fd);
        }
        f.pos = size;
        const all = Buffer.concat([f.rest, buf]);
        const cut = all.lastIndexOf(0x0a); // only whole lines; a half-written line waits for the next read
        f.rest = cut < 0 ? all : all.subarray(cut + 1);
        if (cut >= 0) {
          for (const line of all.subarray(0, cut).toString('utf8').split('\n')) {
            if (!line) continue;
            try {
              const e = keep(JSON.parse(line));
              if (e) events.push(e);
            } catch {}
          }
        }
      }
      files.set(name, f);
    }
    for (const k of [...files.keys()]) if (!names.includes(k)) files.delete(k);
    events = events.filter((e) => ms(e.t) >= from);
    return events;
  };
}

// Who an email went to. Since v0.7.7 the log says (owner). Older lines: the only customer
// watching that auction, or the only customer whose masked address matches.
function emailOwner(e, ownersOf, maskOwners) {
  if (e.owner !== undefined) return e.owner;
  const byAuction = ownersOf.get(e.auction);
  if (byAuction && byAuction.size === 1) return [...byAuction][0];
  if (e.to === 'server Gmail') return '';
  const byMask = maskOwners.get(e.to);
  return byMask && byMask.length === 1 ? byMask[0] : null;
}

// Builds everything the overview shows. Pure: data in, summary out (easy to test).
function summarize({ users, items, events, stats, storage, version, uptimeSec, t, terms = {} }) {
  // Two Google accounts can have the same name: then the masked address tells them apart.
  const nameCount = new Map();
  for (const u of users) if (u.name) nameCount.set(u.name, (nameCount.get(u.name) || 0) + 1);
  const label = (u) => {
    if (!u) return 'No owner';
    const m = maskEmail(u.email || '');
    if (!u.name) return m || 'User';
    return nameCount.get(u.name) > 1 && m ? u.name + ' · ' + m.split('@')[0] : u.name;
  };
  const byId = new Map(users.map((u) => [u.id, u]));
  const byAuction = new Map();
  const ownersOf = new Map();
  for (const i of items) {
    if (!byAuction.has(i.auction_id)) byAuction.set(i.auction_id, []);
    byAuction.get(i.auction_id).push(i);
    if (!ownersOf.has(i.auction_id)) ownersOf.set(i.auction_id, new Set());
    ownersOf.get(i.auction_id).add(i.owner || '');
  }
  const maskOwners = new Map();
  for (const u of users) {
    const m = maskEmail(u.email || '');
    if (!maskOwners.has(m)) maskOwners.set(m, []);
    maskOwners.get(m).push(u.id);
  }
  const sentBy = new Map();
  for (const e of events) {
    if (e.ev !== 'email.sent') continue;
    const o = emailOwner(e, ownersOf, maskOwners);
    if (o !== null) sentBy.set(o, (sentBy.get(o) || 0) + 1);
  }

  const card = (u, mine) => {
    const active = mine.filter((i) => ACTIVE.has(i.status));
    const watching = active.filter(alertsOn);
    const next = watching.filter((i) => ms(i.end_time) > t).sort((a, b) => ms(a.end_time) - ms(b.end_time))[0];
    const lastAdded = mine.reduce((m, i) => (!m || ms(i.created) > ms(m) ? i.created : m), '');
    return {
      id: u.id,
      name: label(u.id ? u : null),
      email: u.email ? maskEmail(u.email) : '',
      joined: u.created || '',
      watching: watching.length,
      alertsOff: active.length - watching.length,
      low: watching.filter((i) => levelOf(u, 'low', i) === 'low').length, // v0.7.40
      normal: watching.filter((i) => levelOf(u, 'low', i) === 'normal').length, // v0.7.31
      high: watching.filter((i) => levelOf(u, 'low', i) === 'high').length,
      back: watching.filter((i) => i.relisted_at).length, // comebacks (v0.7.65)
      ended7d: mine.filter((i) => i.status === 'ended').length,
      errors: mine.filter((i) => i.status === 'error').length,
      shared: watching.filter((i) => ownersOf.get(i.auction_id).size > 1).length,
      emails24h: sentBy.get(u.id) || 0,
      level: u.id ? LEVELS[levelOf(u, 'low')].name : '', // the customer's default priority (v0.7.21)
      lastAdded,
      terms: u.id && terms[u.id] ? { version: terms[u.id].version, at: terms[u.id].at } : null, // accepted terms (v0.7.48)
      next: next ? { auction: next.auction_id, title: titleOf(next), price: next.price || 0, bids: next.bids || 0, end: next.end_time } : null,
    };
  };
  const mineOf = new Map();
  for (const i of items) {
    const k = i.owner || '';
    if (!mineOf.has(k)) mineOf.set(k, []);
    mineOf.get(k).push(i);
  }
  const customers = users.map((u) => card(u, mineOf.get(u.id) || []));
  // Items from before sign-in existed: a small note, not a customer.
  const orphans = mineOf.has('') ? card({ id: '', email: '', name: '' }, mineOf.get('')) : null;

  // Auctions on more than one customer's list (the overlap test). Ended ones stay a few days.
  const shared = [];
  for (const [auction, list] of byAuction) {
    if (ownersOf.get(auction).size < 2) continue;
    const i = list.find((x) => ACTIVE.has(x.status)) || list[0];
    if (!ACTIVE.has(i.status) && t - ms(i.end_time) > 3 * DAY) continue;
    shared.push({
      auction,
      title: titleOf(i),
      price: i.price || 0,
      bids: i.bids || 0,
      end: i.end_time,
      status: i.status,
      owners: [...ownersOf.get(auction)].map((id) => ({ name: label(byId.get(id)), alerts: list.some((x) => (x.owner || '') === id && alertsOn(x)) })),
    });
  }
  shared.sort((a, b) => (ACTIVE.has(b.status) - ACTIVE.has(a.status)) || ms(a.end) - ms(b.end));

  // Next auctions to end (one row per auction, with who is watching).
  const endingNext = [];
  for (const [auction, list] of byAuction) {
    const live = list.filter((i) => ACTIVE.has(i.status) && alertsOn(i) && ms(i.end_time) > t);
    if (!live.length) continue;
    const i = live[0];
    endingNext.push({ auction, title: titleOf(i), price: i.price || 0, bids: i.bids || 0, end: i.end_time, back: Boolean(i.relisted_at), owners: live.map((x) => label(byId.get(x.owner))) });
  }
  endingNext.sort((a, b) => ms(a.end) - ms(b.end));

  // Recent activity, newest first.
  const feed = events
    .filter((e) => FEED_EVENTS.has(e.ev))
    .slice(-MAX_FEED)
    .reverse()
    .map((e) => {
      const list = byAuction.get(e.auction) || [];
      const o = e.ev === 'email.sent' ? emailOwner(e, ownersOf, maskOwners) : e.owner;
      const who = o != null ? label(byId.get(o)) : [...(ownersOf.get(e.auction) || [])].map((id) => label(byId.get(id))).join(', ') || '–';
      const summary = /^summary-/.test(e.kind || '');
      const title = summary ? (DIGEST_NAME[e.kind] || 'Digest') + (DIGEST_NAME[e.kind] ? ' digest' : '') + ' · ' + (e.upcoming || 0) + ' ending, ' + (e.ended || 0) + ' ended' + (e.relisted ? ', ' + e.relisted + ' came back' : '') : list[0] ? titleOf(list[0]) : e.title || e.auction || '';
      return { t: e.t, ev: e.ev, kind: e.kind || '', auction: e.auction || '', title, who, price: e.final_price || e.price || 0 };
    });

  const active = items.filter((i) => ACTIVE.has(i.status));
  return {
    at: new Date(t).toISOString(),
    version,
    uptimeSec,
    today: stats || {},
    totals: {
      customers: users.length,
      watching: active.filter(alertsOn).length,
      auctions: new Set(active.map((i) => i.auction_id)).size,
      back: active.filter((i) => alertsOn(i) && i.relisted_at).length,
      shared: shared.filter((s) => ACTIVE.has(s.status)).length,
      emails24h: events.filter((e) => e.ev === 'email.sent').length,
      errors24h: events.filter((e) => e.lvl === 'error').length,
      lastError: (events.filter((e) => e.lvl === 'error').pop() || {}).t || '',
    },
    storage,
    customers,
    orphans,
    shared: shared.slice(0, MAX_SHARED),
    sharedTotal: shared.length,
    endingNext: endingNext.slice(0, 10),
    feed,
  };
}

function createMonitor({ pb, jobs, fx, sent = null, terms = () => ({}), logDir, dataDir, diskPath, version = '?', now = () => new Date(), uptime = () => process.uptime(), cacheMs = 5000 }) { // 5 s: near real time (v0.7.41)
  const tail = createEventTail(logDir);
  let sizes = { at: 0, value: null };
  let cache = { at: 0, value: null, pending: null };

  // Folder sizes change slowly: measured at most every 10 minutes.
  function storage(t) {
    if (sizes.value && t - sizes.at < 10 * 60000) return sizes.value;
    const v = { dataMB: Math.round((folderBytes(dataDir) / MB) * 10) / 10, logsMB: Math.round((folderBytes(logDir) / MB) * 10) / 10, freeGB: null, totalGB: null };
    try {
      const s = fs.statfsSync(diskPath || dataDir);
      v.freeGB = Math.round((s.bavail * s.bsize) / 1e8) / 10;
      v.totalGB = Math.round((s.blocks * s.bsize) / 1e8) / 10;
    } catch {}
    sizes = { at: t, value: v };
    return v;
  }

  async function build(t) {
    const since = pbDate(t - RECENT_DAYS * DAY);
    const [users, items, past] = await Promise.all([
      pb.list('users', { sort: 'created', fields: USER_FIELDS }),
      pb.list('items', { filter: 'status = "new" || status = "running" || status = "error" || end_time >= "' + since + '"', sort: 'end_time', fields: ITEM_FIELDS }),
      pastEnds(pb, t),
    ]);
    markRelisted(items, past);
    const rate = fx ? await fx().catch(() => null) : null; // JPY -> THB at Buyee's rate (fx.js)
    const out = summarize({
      users,
      items,
      events: tail(t),
      stats: jobs && jobs.stats ? jobs.stats() : {},
      storage: storage(t),
      version,
      uptimeSec: Math.round(uptime()),
      t,
      terms: (() => { try { return terms() || {}; } catch { return {}; } })(),
    });
    out.rate = rate;
    out.rateInfo = fx && fx.info ? await fx.info().catch(() => null) : null; // from Buyee, or an estimate (v0.7.44)
    return out;
  }

  // The overview. Kept cacheMs, and one database query at a time.
  async function data() {
    const t = now().getTime();
    if (cache.value && t - cache.at < cacheMs) return cache.value;
    if (!cache.pending) {
      cache.pending = build(t).then(
        (value) => {
          cache = { at: t, value, pending: null };
          return value;
        },
        (e) => {
          cache.pending = null;
          throw e;
        }
      );
    }
    return cache.pending;
  }

  // One customer's items (live + ended in the last 7 days), loaded when their card is opened.
  async function customer(id) {
    const owner = id === 'none' ? '' : String(id || '');
    if (owner && !ID_RE.test(owner)) throw Object.assign(new Error('Unknown customer'), { status: 404 });
    const t = now().getTime();
    const items = await pb.list('items', {
      filter: 'owner = "' + owner + '" && (status != "ended" || end_time >= "' + pbDate(t - RECENT_DAYS * DAY) + '")',
      sort: 'end_time',
      fields: ITEM_FIELDS + ',image_url',
    });
    if (owner) markRelisted(items, await pastEnds(pb, t, owner));
    const user = owner ? (await pb.list('users', { filter: 'id = "' + owner + '"', fields: USER_FIELDS }).catch(() => []))[0] : null;
    return {
      id: owner,
      // What we emailed this customer, last 7 days (copies kept since v0.7.22).
      emails: sent ? sent.list({ owner, days: 7 }).map((e) => ({ day: e.day, id: e.id, t: e.t, kind: e.kind, subject: e.subject, auction: e.auction })) : [],
      items: items.map((i) => ({ id: i.id, auction: i.auction_id, title: titleOf(i), price: i.price || 0, bids: i.bids || 0, end: i.end_time, status: i.status, back: Boolean(i.relisted_at), alerts: alertsOn(i), prio: levelOf(user, 'low', i), added: i.created, img: /^https:\/\//.test(i.image_url || '') ? i.image_url : '' })),
    };
  }

  // The blue Low / Normal / High buttons in a customer's sheet (v0.7.21, Low since v0.7.40). Choosing one also turns alerts on.
  async function setPriority(id, p) {
    if (!ID_RE.test(String(id || '')) || !LEVELS[p]) throw Object.assign(new Error('Unknown item or priority'), { status: 400 });
    await pb.update('items', id, { priority: p, alert_1h: true, alert_5m: true, alert_jump: true });
    cache.at = 0; // the overview shows it on its next refresh
    return { ok: true, id, prio: p };
  }

  // Read from disk each time, so a new page design needs no restart.
  function page() {
    return fs.readFileSync(path.join(__dirname, 'monitor.html'), 'utf8');
  }

  return { data, customer, setPriority, sentEmail: (day, id) => {
      if (!sent) throw Object.assign(new Error('Unknown email'), { status: 404 });
      // Shown in a browser tab with a small note on top; the email itself is unchanged.
      return '<!doctype html><meta charset="utf-8">' + require('./summary').FAVICON + '<title>Sent email · Buyee Watch</title><div style="padding:24px 16px;background:#fff"><p style="font:13px system-ui;color:#86868b;max-width:600px;margin:0 auto 18px">Copy of an email the server sent · ' + day + '</p>' + sent.read(day, id) + '</div>';
    }, page };
}

module.exports = { createMonitor, summarize, createEventTail, emailOwner, folderBytes };
