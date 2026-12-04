'use strict';
// Price archive (v0.7.24): the long-term record of what things really sold for.
// One line per ended auction, written once, never changed. Kept outside PocketBase, so
// deleting an item, a user, or old data never deletes the price history.
//
// Folder (default C:\BuyeeWatchData on Windows):
//   prices/2026/2026-12.jsonl   one JSON line per ended auction (the master copy)
//   prices/2026/2026-12.csv     the same, for Excel
//   images/2026-12/<auction>.jpg  one main product photo (kept small; optimize later)
//   archived.txt                auction IDs already written, so nothing is written twice
//
// No customer data: no owner, no email, no "who watched it". Only facts about the product.

const fs = require('node:fs');
const path = require('node:path');
const { productName, searchKeyword } = require('./mail');
const { cleanSummary, CJK, KANA } = require('./ai');

// Old summaries can carry 'Line 1:' labels or be in the wrong language: tidy them for the archive.
function summaries(item) {
  let en = cleanSummary(item.summary_en);
  let ja = cleanSummary(item.summary_ja);
  if (CJK.test(en)) {
    if (!ja && KANA.test(en)) ja = en;
    en = '';
  }
  if (ja && !KANA.test(ja)) ja = '';
  return { en, ja };
}

const NO_LOG = { info() {}, warn() {}, error() {} };
// One full photo per ended auction (Yahoo's own 1200 px copy, usually 50–200 KB).
// Safety limit: anything over 3 MB is not saved (logged instead), so the disk can't fill up by surprise.
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const COLUMNS = ['ended_at', 'auction_id', 'product', 'category', 'title_en', 'title_ja', 'summary_en', 'summary_ja', 'condition', 'start_yen', 'final_yen', 'final_thb', 'yen_to_thb', 'bids', 'sold', 'price_source', 'ended_early', 'buyee_url', 'image_url', 'image_file'];

// A first guess at the category from the English title (v0.7.25). The extension will register
// real category/brand metadata later (0.9.x catalog); this keeps the archive sortable until then.
const CATEGORIES = [
  ['Cameras', /camera|\bixy\b|cyber-?shot|fujifilm|\beos\b|nikon|pentax|olympus|lumix|\blens\b/i],
  ['Watches', /watch|seiko|citizen|timex|casio|g-shock|orient|cdp-/i],
  ['Game consoles', /\b3ds\b|game ?boy|\bgba\b|nintendo|famicom|playstation|\bpsp\b|sega/i],
  ['Bags', /\bbag\b|coach|prada|tote|handbag|wallet|louis vuitton|gucci/i],
  ['Music gear', /guitar|\bbass\b|synth|keyboard|pedal|effects|\bboss\b|\bmxr\b|roland|yamaha|tascam|\bmtr\b|equalizer|cassette|walkman/i],
  ['Kimono & books', /kimono|tsumugi|komon|\bobi\b|yukata|picture book|textbook/i],
  ['Pottery & craft', /arita|kiln|teacup|vase|incense|tea caddy|\bplate\b|lacquer|imari/i],
  ['Toys & cards', /pok[eé]mon|\blego\b|sanrio|figure|sofubi|piggy|tora-san|ultraman|gundam/i],
  ['Fishing', /daiwa|shimano|\breel\b|spool|\brod\b|lure/i],
];
function guessCategory(text) {
  const hit = CATEGORIES.find(([, re]) => re.test(String(text || '')));
  return hit ? hit[0] : 'Other';
}

const month = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? 'unknown' : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }).slice(0, 7);
};
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

function createArchive({ dir, fx = null, fetchImpl = fetch, logger = NO_LOG, now = () => new Date() } = {}) {
  const idsFile = path.join(dir, 'archived.txt');
  let done = null;

  function loadDone() {
    if (done) return done;
    done = new Set();
    try {
      for (const line of fs.readFileSync(idsFile, 'utf8').split(/\r?\n/)) if (line.trim()) done.add(line.trim());
    } catch {}
    return done;
  }

  // One small main photo. A failed download never blocks the price record.
  async function saveImage(auction, url, m) {
    if (!url || !/^https:\/\//.test(url)) return '';
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': 'BuyeeSearchBuilder-Watch/0.7 (personal price tracker)' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > MAX_IMAGE_BYTES) throw new Error('image size ' + buf.length);
      const ext = /png/i.test((res.headers && res.headers.get && res.headers.get('content-type')) || '') ? '.png' : '.jpg';
      const rel = path.join('images', m, auction + ext);
      fs.mkdirSync(path.join(dir, 'images', m), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), buf);
      return rel.split(path.sep).join('/');
    } catch (e) {
      logger.warn('archive.image_failed', { auction, error: e });
      return '';
    }
  }

  // item: a PocketBase item row (after the end). source: 'final read' or 'last seen'.
  // Returns the record, or null when it was already archived.
  async function record(item, { source = 'final read' } = {}) {
    const sum = summaries(item);
    const auction = String(item.auction_id || '').trim();
    if (!auction || loadDone().has(auction)) return null;
    // An auction closed early (seller ended it, or it was removed) has a planned end time in the future:
    // then the real end is when we last saw it (v0.7.28).
    const planned = item.end_time ? Date.parse(item.end_time) : NaN;
    const seen = item.last_checked ? Date.parse(item.last_checked) : NaN;
    const endedEarly = !isNaN(planned) && planned > now().getTime();
    const endedAt = endedEarly ? (!isNaN(seen) ? new Date(seen).toISOString() : now().toISOString()) : item.end_time || now().toISOString();
    const m = month(endedAt);
    const finalYen = Number(item.final_price || item.price) || 0;
    const rate = fx ? await fx().catch(() => null) : null;
    const rec = {
      ended_at: new Date(endedAt).toISOString(),
      auction_id: auction,
      product: productName(item.title_en || item.title_ja || ''),
      category: guessCategory(item.title_en || item.title_ja || ''),
      keyword: searchKeyword(item.title_en || item.title_ja || ''), // brand + model, to search it again (v0.7.36)
      title_en: item.title_en || '',
      title_ja: item.title_ja || '',
      summary_en: sum.en,
      summary_ja: sum.ja,
      condition: item.condition || '',
      start_yen: Number(item.start_price) || 0,
      final_yen: finalYen,
      final_thb: rate ? Math.round(finalYen * rate) : '',
      yen_to_thb: rate || '',
      bids: Number(item.bids) || 0,
      sold: (Number(item.bids) || 0) > 0,
      price_source: source,
      ended_early: endedEarly,
      buyee_url: 'https://buyee.jp/item/jdirectitems/auction/' + auction,
      image_url: item.image_url || (item.image_urls || [])[0] || '',
      image_file: '',
    };
    rec.image_file = await saveImage(auction, rec.image_url, m);

    const year = m.slice(0, 4);
    const folder = path.join(dir, 'prices', year);
    fs.mkdirSync(folder, { recursive: true });
    fs.appendFileSync(path.join(folder, m + '.jsonl'), JSON.stringify(rec) + '\n');
    const csv = path.join(folder, m + '.csv');
    if (!fs.existsSync(csv)) fs.writeFileSync(csv, '\uFEFF' + COLUMNS.join(',') + '\r\n'); // BOM so Excel shows Japanese
    // Rows follow the header already in the file, so a new column never shifts Excel's columns
    // mid-month; it appears from the next month's file. The .jsonl always has everything.
    const head = fs.readFileSync(csv, 'utf8').split(/\r?\n/)[0].replace(/^\uFEFF/, '').split(',');
    fs.appendFileSync(csv, head.map((c) => csvCell(rec[c])).join(',') + '\r\n');
    fs.appendFileSync(idsFile, auction + '\n');
    done.add(auction);
    logger.info('archive.saved', { auction, final_yen: finalYen, bids: rec.bids, source, image: !!rec.image_file });
    return rec;
  }

  // First run: every ended auction still in PocketBase goes in, so no history is lost.
  async function backfill(pb) {
    const ended = await pb.list('items', { filter: 'status = "ended"', sort: 'end_time' });
    let added = 0;
    for (const item of ended) {
      if (item.status !== 'ended') continue;
      try {
        if (await record(item, { source: item.final_price ? 'final read' : 'last seen' })) added++;
      } catch (e) {
        logger.warn('archive.failed', { auction: item.auction_id, error: e });
      }
    }
    if (added) logger.info('archive.backfill', { added });
    return added;
  }

  // For the console's "Ended auctions" section (v0.7.25): the last few months, newest first.
  function list({ months = 3 } = {}) {
    const out = [];
    const d = now();
    for (let i = 0; i < months; i++) {
      const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 15)).toISOString().slice(0, 7);
      let text = '';
      try {
        text = fs.readFileSync(path.join(dir, 'prices', m.slice(0, 4), m + '.jsonl'), 'utf8');
      } catch {
        continue;
      }
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const r = JSON.parse(line);
          // Saved before 0.7.28 with a planned end in the future (closed early): show it like any
          // ended auction, at the time it was archived (its photo's save time). The file is not changed.
          if (Date.parse(r.ended_at) > d.getTime()) {
            let at = d.getTime();
            try {
              at = fs.statSync(path.join(dir, r.image_file)).mtimeMs;
            } catch {}
            r.ended_at = new Date(Math.min(at, d.getTime())).toISOString();
          }
          // Older lines: add the search words, and fix a product name that came out as junk (e.g. "]").
          if (!r.keyword) r.keyword = searchKeyword(r.title_en || r.product || r.title_ja || '');
          if (String(r.product || '').replace(/[^\p{L}\p{N}]/gu, '').length < 3) r.product = productName(r.title_en || r.title_ja || '') || r.title_en || r.title_ja || '';
          out.push(r);
        } catch {}
      }
    }
    out.sort((a, b) => String(b.ended_at).localeCompare(String(a.ended_at)));
    // Size of all saved photos, so the console shows how big the collection is getting.
    let photoBytes = 0;
    try {
      for (const m of fs.readdirSync(path.join(dir, 'images'))) {
        for (const f of fs.readdirSync(path.join(dir, 'images', m))) photoBytes += fs.statSync(path.join(dir, 'images', m, f)).size;
      }
    } catch {}
    return { dir, items: out, photoMB: Math.round(photoBytes / 1048576 * 10) / 10 };
  }

  // One saved photo, for the console. Only names this archive makes are accepted.
  function image(m, file) {
    if (!/^\d{4}-\d{2}$/.test(m) || !/^[A-Za-z0-9_-]{1,40}\.(jpg|png)$/.test(file)) throw Object.assign(new Error('Unknown photo'), { status: 404 });
    try {
      return { type: file.endsWith('.png') ? 'image/png' : 'image/jpeg', body: fs.readFileSync(path.join(dir, 'images', m, file)) };
    } catch {
      throw Object.assign(new Error('Unknown photo'), { status: 404 });
    }
  }

  return { record, backfill, list, image, dir };
}

module.exports = { createArchive, COLUMNS, summaries, guessCategory };
