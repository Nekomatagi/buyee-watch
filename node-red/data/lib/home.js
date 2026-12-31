'use strict';
// Home page for each account (v0.7.51, Sprint 2B story 2). One page per person, opened from a personal
// signed link in every digest email: Now (the next 24 hours), Watching, Results, What it's worth.
// Public through Tailscale Funnel (/home), like the email buttons. The link is the key: it shows only
// that person's own items, and the price lookup (prices only, no names).

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { levelOf } = require('./alerts');
const { productName } = require('./mail');
const { guessCategory } = require('./archive');
const { bidState, createBids } = require('./bids');
const { pastEnds, markRelisted } = require('./relist');

const ID_RE = /^[a-z0-9]{15}$/;
const PRIOS = ['low', 'normal', 'high'];
const FIELDS = 'id,owner,auction_id,status,priority,title_en,title_ja,price,final_price,bids,start_price,end_time,image_url,image_urls,bid_kind,bid_max,bid_at,bid_warned';

// n = the person's link number (homelinks.js, v0.7.66): "New Home link" adds 1 and closes the older links.
const signFor = (secret, user, n = 1) => crypto.createHmac('sha256', secret).update('home:' + user + ':v' + n).digest('hex').slice(0, 32);
// "View as this user" from the console (v0.7.58): a different signature that can only look, never change.
const viewSignFor = (secret, user, n = 1) => crypto.createHmac('sha256', secret).update('view:' + user + ':v' + n).digest('hex').slice(0, 32);
function homeLink(linkBase, secret, user, n = 1) {
  return linkBase + '/home?u=' + encodeURIComponent(user) + '&s=' + signFor(secret, user, n);
}

const pbDate = (ms) => new Date(ms).toISOString().replace('T', ' ');
const viewOnly = () => Object.assign(new Error('View only: this page is open as another account from the console.'), { status: 403 });
const notFound = () => Object.assign(new Error('This link is not valid. Open Home from your latest digest email.'), { status: 403 });

function createHome({ pb, worth = null, archive = null, fx = null, secret, linkNo = () => 1, defaultLevel = 'low', dir = __dirname, dataDir = null, now = () => new Date(), logger = undefined }) {
  if (!secret) throw new Error('home needs the link secret');

  // MASTER (v0.7.53, CEO 8 Dec): the owner's own account sees every account's watched auctions.
  // Who is master lives in data/roles.json ({"master": ["email or user id"]}), on the server PC only.
  function masters() {
    if (!dataDir) return [];
    try {
      const r = JSON.parse(fs.readFileSync(path.join(dataDir, 'roles.json'), 'utf8').replace(/^\uFEFF/, ''));
      return (Array.isArray(r.master) ? r.master : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
    } catch {
      return [];
    }
  }
  const isMaster = (user) => {
    const m = masters();
    return !!user && (m.includes(String(user.id || '').toLowerCase()) || m.includes(String(user.email || '').toLowerCase()));
  };
  const firstName = (x) => String((x && x.name) || '').trim().split(/\s+/)[0] || String((x && x.email) || '').split('@')[0] || 'Someone';

  // The signed link decides who this is. Nothing else is trusted.
  // ?u=&s= = the person's own link; ?u=&v= = the console's look-only link (v0.7.58).
  function who(q = {}) {
    const u = String(q.u || '');
    const view = !q.s && !!q.v;
    const s = String(view ? q.v : q.s || '');
    if (!ID_RE.test(u) || !/^[a-f0-9]{32}$/.test(s)) throw notFound();
    const good = view ? viewSignFor(secret, u, linkNo(u)) : signFor(secret, u, linkNo(u));
    if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) throw notFound();
    return { u, view, auth: 'u=' + u + (view ? '&v=' : '&s=') + s };
  }
  const writer = (q) => {
    const w = who(q);
    if (w.view) throw viewOnly();
    return w;
  };
  const bids = createBids({ pb, now, ...(logger ? { logger } : {}) });

  // The app icon is kept once, in the console page; Home borrows it.
  let icon = null;
  function page() {
    if (icon == null) {
      try {
        icon = (/const APP_ICON = '(data:image\/png;base64,[A-Za-z0-9+/=]+)'/.exec(fs.readFileSync(path.join(dir, 'monitor.html'), 'utf8')) || [])[1] || '';
      } catch {
        icon = '';
      }
    }
    return fs.readFileSync(path.join(dir, 'home.html'), 'utf8').split('__APP_ICON__').join(icon);
  }

  const archImg = (file, auth) => {
    const m = /^images\/(\d{4}-\d{2})\/([A-Za-z0-9_-]{1,40}\.(?:jpg|png))$/.exec(String(file || ''));
    return m ? '/home/img/' + m[1] + '/' + m[2] + '?' + auth : '';
  };

  async function data(q) {
    const { u, auth, view } = who(q);
    const t = now().getTime();
    const me = (await pb.list('users', { filter: 'id = "' + u + '"' }))[0];
    if (!me) throw notFound();
    const master = isMaster(me);
    const recent = '(status = "new" || status = "running" || end_time >= "' + pbDate(t - 30 * 864e5) + '")';
    const [users, items, past] = await Promise.all([
      master ? pb.list('users', { sort: 'created' }) : [me],
      pb.list('items', { filter: (master ? 'owner != "" && ' : 'owner = "' + u + '" && ') + recent, sort: 'end_time', fields: FIELDS }),
      pastEnds(pb, t, master ? '' : u),
    ]);
    markRelisted(items, past);
    const user = me;
    const owners = new Map(users.map((x) => [x.id, x]));
    const rate = fx ? await fx().catch(() => null) : null;
    // The archive knows the price path, the bid steps and a saved photo of each ended auction.
    const arc = archive ? archive.list({ months: 3 }).items : [];
    const byId = new Map(arc.map((r) => [r.auction_id, r]));
    const out = [];
    for (const i of items) {
      const ended = i.status === 'ended';
      const r = byId.get(i.auction_id);
      const name = productName(i.title_en || i.title_ja || '') || i.title_en || i.title_ja || i.auction_id;
      const row = {
        id: i.id,
        a: i.auction_id,
        s: ended ? 'e' : 'r',
        e: i.end_time || '',
        p: Number(i.price) || 0,
        b: Number(i.bids) || 0,
        f: Number(i.final_price || (ended ? i.price : 0)) || 0,
        st: Number(i.start_price) || 0,
        n: name,
        c: (r && r.category) || guessCategory(i.title_en || i.title_ja || ''),
        pr: levelOf(owners.get(i.owner) || user, defaultLevel, i),
        mine: i.owner === u,
        img: (r && archImg(r.image_file, auth)) || i.image_url || (Array.isArray(i.image_urls) && i.image_urls[0]) || '',
      };
      if (i.relisted_at) row.bk = new Date(i.relisted_at).toISOString(); // a comeback: when the last round ended (v0.7.65)
      const bid = row.mine === false ? null : bidState(i, t);
      if (bid) row.bid = bid;
      if (r && r.price_1h_before != null) row.pt = [r.price_1d_before, r.price_1h_before, r.price_5m_before];
      if (r && r.late) row.late = r.late;
      if (!ended && worth) {
        const sim = await worth.similar(i);
        if (sim) Object.assign(row, { est: sim.yen.median, lo: sim.yen.low, hi: sim.yen.high, en: sim.n, eb: sim.q });
      }
      if (master) row.who = [i.owner]; // account ids; names come with `accounts`
      out.push(row);
    }
    // Master: one row per auction. When several accounts watch it, it shows once with all their names;
    // your own item (with your priority buttons) wins.
    const liveBy = new Map();
    for (const r of out) if (r.s === 'r') liveBy.set(r.who ? r.who[0] : u, (liveBy.get(r.who ? r.who[0] : u) || 0) + 1);
    let rows = out;
    if (master) {
      const by = new Map();
      for (const r of out) {
        const had = by.get(r.a);
        if (!had) by.set(r.a, r);
        else {
          const keep = had.mine || !r.mine ? had : r;
          keep.who = [...new Set([...(keep === had ? had.who : r.who), ...(keep === had ? r.who : had.who)])]; // the kept row's owner first
          by.set(r.a, keep);
        }
      }
      rows = [...by.values()];
    }
    // By category: what sold auctions of each kind went for (everyone's, prices only).
    const cats = {};
    for (const r of arc) {
      const c = r.category || 'Other';
      (cats[c] = cats[c] || { c, all: 0, sold: [] }).all++;
      if (r.sold && r.final_yen > 0) cats[c].sold.push(Number(r.final_yen));
    }
    const med = (s) => (s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2));
    const catList = Object.values(cats)
      .filter((x) => x.sold.length)
      .map((x) => {
        const s = x.sold.sort((a, b) => a - b);
        return { c: x.c, all: x.all, n: s.length, median: med(s), min: s[0], max: s[s.length - 1] };
      })
      .sort((a, b) => b.median - a.median);
    const first = String(user.name || '').trim().split(/\s+/)[0] || String(user.email || '').split('@')[0] || 'there';
    // Two accounts with the same first name (two Google accounts of one person): add the email name.
    const dupe = (x) => users.filter((y) => firstName(y) === firstName(x)).length > 1;
    const label = (x) => (dupe(x) ? firstName(x) + ' · ' + String(x.email || '').split('@')[0] : firstName(x));
    const accounts = master ? users.map((x) => ({ id: x.id, first: label(x), me: x.id === u, live: liveBy.get(x.id) || 0 })) : null;
    return { asOf: new Date(t).toISOString(), rate, view, user: { first, level: levelOf(user, defaultLevel), master }, accounts, items: rows, cats: catList };
  }

  // The price lookup, with photos through this page's own signed path.
  async function lookup(q) {
    const { auth } = who(q);
    if (!worth) return { q: '', n: 0, items: [] };
    const d = await worth.lookup(String(q.q || ''), { limit: 24 });
    for (const it of d.items) it.img = it.img ? it.img.replace(/^\/monitor\/archive\/img\//, '/home/img/') + '?' + auth : '';
    return d;
  }

  // Your bid (v0.7.58): "I bid" on Home. body: { link, kind, max, at }.
  async function setBid(q, body = {}) {
    const { u } = writer(q);
    return bids.set(u, body || {});
  }
  async function clearBid(q, body = {}) {
    const { u } = writer(q);
    return bids.clear(u, String((body && body.i) || ''));
  }

  // Low / Normal / High for one of this person's own items.
  async function setPriority(q, body = {}) {
    const { u } = writer(q);
    const id = String(body.i || '');
    const p = String(body.p || '');
    if (!ID_RE.test(id) || !PRIOS.includes(p)) throw Object.assign(new Error('Unknown item or priority'), { status: 400 });
    const mine = await pb.list('items', { filter: 'id = "' + id + '" && owner = "' + u + '"', fields: 'id' });
    if (!mine.length) throw Object.assign(new Error('Not your item'), { status: 404 });
    await pb.update('items', id, { priority: p, alert_1h: true, alert_5m: true, alert_jump: true });
    return { ok: true, id, p };
  }

  function image(q, month, file) {
    who(q);
    if (!archive) throw Object.assign(new Error('Unknown photo'), { status: 404 });
    return archive.image(month, file);
  }

  // The console's "View as this user" link (v0.7.58). Relative when there is no public address.
  function viewLink(linkBase, user) {
    if (!ID_RE.test(String(user || ''))) throw Object.assign(new Error('Unknown account'), { status: 400 });
    return (linkBase || '') + '/home?u=' + encodeURIComponent(user) + '&v=' + viewSignFor(secret, user, linkNo(user));
  }

  // The home-screen icon for "Add to Home Screen" (v0.7.60): 180 px, no corners, iPhone rounds it.
  let touch = null;
  function touchIcon() {
    if (!touch) touch = fs.readFileSync(path.join(dir, 'home-icon.png'));
    return touch;
  }

  return { page, data, lookup, setPriority, setBid, clearBid, image, viewLink, bids, touchIcon, isMaster, link: (linkBase, user) => homeLink(linkBase, secret, user, linkNo(user)) };
}

module.exports = { createHome, homeLink, signFor, viewSignFor };
