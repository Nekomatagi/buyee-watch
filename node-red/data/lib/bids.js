'use strict';
// Your bids (v0.7.58, Sprint 3 story 1). Buyee bids for you on Yahoo (a normal bid with a maximum, or a
// sniper bid that Buyee places a few minutes before the end). We never touch Buyee: the person tells us
// the bid (Home "I bid", or the console), and the server follows the Yahoo price it already reads.
//
// A bid lives on the person's own item record (one item per person per auction), so it needs no new
// table: bid_kind ("bid" or "snipe"), bid_max (yen), bid_at (when the snipe fires), bid_set_at,
// bid_warned (the max we already warned about, so each warning goes out once).
//
// Buyee's own FAQ: a sniper bid is cancelled when someone else bids higher before it fires
// (faq.buyee.jp/article/34). Buyee does not email that, so we do.

const KINDS = ['bid', 'snipe'];
const AUCTION_RE = /(?:^|[^a-z0-9])([a-z]\d{9,11}|\d{10})(?![0-9])/i;

// A Buyee or Yahoo link, or a bare auction ID → the auction ID, or '' when there is none.
function auctionFrom(text) {
  const s = String(text || '').trim();
  const m = /auction\/([a-z]?\d{9,11})/i.exec(s) || /aucview\.aucfan\.com\/yahoo\/([a-z]?\d{9,11})/i.exec(s) || /page\.auctions\.yahoo\.co\.jp\/jp\/auction\/([a-z]?\d{9,11})/i.exec(s) || AUCTION_RE.exec(s);
  return m ? m[1].toLowerCase() : '';
}

const pbTime = (s) => {
  const v = String(s || '').replace(' ', 'T');
  return v ? Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(v) ? v : v + 'Z') : NaN;
};
const yen = (n) => '¥' + Math.round(Number(n) || 0).toLocaleString('en-US');

// What a bid means right now, in plain words. item: the stored record (price, bids, status, end_time,
// final_price, bid_*). Returns null when the item has no bid.
//   st: new | leading | atmax | outbid | waiting | cancel | sent | won | lost
//   tone: good | wait | bad (the colour on Home)
function bidState(item, t = Date.now()) {
  if (!item || !KINDS.includes(item.bid_kind) || !(Number(item.bid_max) > 0)) return null;
  const max = Number(item.bid_max);
  const kind = item.bid_kind;
  const at = pbTime(item.bid_at);
  const ended = item.status === 'ended';
  const price = Number(ended ? item.final_price || item.price : item.price) || 0;
  const out = { k: kind, m: max, at: Number.isFinite(at) ? new Date(at).toISOString() : '' };
  if (item.status === 'new' || !item.end_time) return { ...out, st: 'new', tone: 'wait', say: 'Reading the auction…' };
  if (ended) {
    // Yahoo hides who won, so this is our best reading until Buyee confirms.
    if (kind === 'snipe' && item.bid_warned && Number(item.bid_warned) >= max) return { ...out, st: 'lost', tone: 'bad', say: 'Lost · the price passed your max before your snipe' };
    if ((Number(item.bids) || 0) > 0 && price <= max) return { ...out, st: 'won', tone: 'good', say: 'Likely won at ' + yen(price) + ' · Buyee confirms' };
    return { ...out, st: 'lost', tone: 'bad', say: 'Lost · sold for ' + yen(price) };
  }
  if (kind === 'snipe' && (!Number.isFinite(at) || t < at)) {
    if (price >= max) return { ...out, st: 'cancel', tone: 'bad', say: 'Price ' + yen(price) + ' passed your max. Buyee will cancel your snipe' };
    return { ...out, st: 'waiting', tone: 'wait', say: 'Snipe waits · ' + yen(max - price) + ' below your max now' };
  }
  if (price > max) return { ...out, st: 'outbid', tone: 'bad', say: 'Outbid · price is over your max' };
  if (price === max) return { ...out, st: 'atmax', tone: 'wait', say: 'At your max · one more bid and you are out' };
  if (kind === 'snipe') return { ...out, st: 'sent', tone: 'good', say: 'Snipe sent · price still under your max' };
  return { ...out, st: 'leading', tone: 'good', say: 'Likely highest · ' + yen(max - price) + ' room' };
}

// The one email a bid adds: a sniper bid that Buyee is about to cancel. Once per max (raise it = new warning).
function needsSnipeWarning(item, rec, t = Date.now()) {
  if (!item || item.bid_kind !== 'snipe' || !(Number(item.bid_max) > 0)) return false;
  if (rec.status !== 'running') return false;
  const at = pbTime(item.bid_at);
  if (Number.isFinite(at) && t >= at) return false;
  if (!((Number(rec.price) || 0) >= Number(item.bid_max))) return false;
  return String(item.bid_warned || '') !== String(item.bid_max);
}

const bad = (status, message) => Object.assign(new Error(message), { status });

function createBids({ pb, now = () => new Date(), logger = { info() {}, warn() {} } } = {}) {
  // Add or change a bid for one person. Creates the item when the person does not watch it yet.
  // input: { link, kind, max, at } (at = ISO time of the snipe, only for kind "snipe")
  async function set(owner, input = {}) {
    if (!/^[a-z0-9]{15}$/.test(String(owner || ''))) throw bad(400, 'Unknown account');
    const auction = auctionFrom(input.link || input.auction);
    if (!auction) throw bad(400, 'Paste a Buyee or Yahoo auction link, or its ID (like k1255119019)');
    const kind = String(input.kind || 'bid');
    if (!KINDS.includes(kind)) throw bad(400, 'Bid or snipe?');
    const max = Math.round(Number(String(input.max || '').replace(/[^\d.]/g, '')));
    if (!(max >= 1 && max <= 100000000)) throw bad(400, 'Your maximum bid in yen, like 1500');
    let at = '';
    if (kind === 'snipe') {
      const ms = Date.parse(String(input.at || ''));
      if (!Number.isFinite(ms)) throw bad(400, 'When does Buyee place your snipe? (date and time)');
      at = new Date(ms).toISOString();
    }
    const fields = { bid_kind: kind, bid_max: max, bid_at: at, bid_set_at: now().toISOString(), bid_warned: '', alert_1h: true, alert_5m: true, alert_jump: true };
    const mine = (await pb.list('items', { filter: 'owner = "' + owner + '" && auction_id = "' + auction + '"', fields: 'id,priority' }))[0];
    let id;
    if (mine) {
      // A bid matters more than a watch: read it at least at Normal.
      if (!mine.priority || mine.priority === 'low') fields.priority = 'normal';
      await pb.update('items', mine.id, fields);
      id = mine.id;
    } else {
      const rec = await pb.create('items', { owner, auction_id: auction, url: 'https://buyee.jp/item/jdirectitems/auction/' + auction, status: 'new', priority: 'normal', ...fields });
      id = rec.id;
    }
    logger.info('bid.set', { owner, auction, kind, max, at: at || undefined });
    return { ok: true, id, auction, kind, max, at };
  }

  // Remove the bid (the watch stays).
  async function clear(owner, itemId) {
    if (!/^[a-z0-9]{15}$/.test(String(itemId || ''))) throw bad(400, 'Unknown item');
    const mine = (await pb.list('items', { filter: 'id = "' + itemId + '" && owner = "' + owner + '"', fields: 'id,auction_id' }))[0];
    if (!mine) throw bad(404, 'Not your item');
    await pb.update('items', mine.id, { bid_kind: '', bid_max: 0, bid_at: '', bid_warned: '' });
    logger.info('bid.cleared', { owner, auction: mine.auction_id });
    return { ok: true, id: mine.id };
  }

  return { set, clear };
}

module.exports = { createBids, bidState, needsSnipeWarning, auctionFrom, KINDS };
