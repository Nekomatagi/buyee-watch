'use strict';
// Price archive (v0.7.24): the long-term record of what things really sold for.
// One line per ended auction, written once. A line changes only when its auction is reopened to correct a
// wrong price (v0.7.68): the old line stays in corrections.jsonl. Kept outside PocketBase, so
// deleting an item, a user, or old data never deletes the price history.
//
// Folder (default C:\BuyeeWatchData on Windows):
//   prices/2026/2026-12.jsonl   one JSON line per ended auction (the master copy)
//   prices/2026/2026-12.csv     the same, for Excel
//   images/2026-12/<auction>.jpg  one main product photo (kept small; optimize later)
//   archived.txt                auction IDs already written, so nothing is written twice
//   prices/corrections.jsonl    every correction: what was asked, the old line and the new one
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
const COLUMNS = ['ended_at', 'auction_id', 'product', 'category', 'title_en', 'title_ja', 'summary_en', 'summary_ja', 'condition', 'start_yen', 'final_yen', 'final_thb', 'yen_to_thb', 'bids', 'sold', 'price_source', 'ended_early', 'price_1d_before', 'price_1h_before', 'price_5m_before', 'buyee_url', 'image_url', 'image_file'];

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

// How the price climbed (v0.7.43, Sprint 2A story 6): the price 1 day, 1 hour and 5 minutes before the
// end, from the change-only price history. null when we started watching later than that moment.
function pathFrom(history, endIso) {
  const end = Date.parse(endIso);
  if (!Array.isArray(history) || !history.length || isNaN(end)) return null;
  const rows = history.filter((h) => h && h.checked_at).sort((a, b) => Date.parse(a.checked_at) - Date.parse(b.checked_at));
  const at = (ms) => {
    let v = null;
    for (const r of rows) if (Date.parse(r.checked_at) <= end - ms) v = Number(r.price) || 0;
    return v;
  };
  const p = { p1d: at(86400e3), p1h: at(3600e3), p5m: at(300e3) };
  return p.p1d == null && p.p1h == null && p.p5m == null ? null : p;
}

// Bid steps as we saw them (v0.7.50, Sprint 2B story 3). Yahoo's own bid list is on /jp/show/, which
// Yahoo's robots.txt asks visitors not to read, so we use our own change-only reads instead: in the last
// hour we read every minute, in the last 5 minutes every 5 seconds (for Normal and High items).
// Each step: [seconds before the end (negative), price, bids]. The last 2 days, at most 300 steps.
function stepsFrom(history, endIso) {
  const end = Date.parse(endIso);
  if (!Array.isArray(history) || !history.length || isNaN(end)) return null;
  const rows = history.filter((h) => h && h.checked_at && !isNaN(Date.parse(h.checked_at))).sort((a, b) => Date.parse(a.checked_at) - Date.parse(b.checked_at));
  const out = [];
  for (const r of rows) {
    const t = Math.round((Date.parse(r.checked_at) - end) / 1000);
    if (t < -2 * 86400 || t > 15 * 60) continue;
    const price = Number(r.price) || 0;
    const bids = r.bids == null || r.bids === '' ? null : Number(r.bids) || 0;
    const last = out[out.length - 1];
    if (last && last[1] === price && last[2] === bids) continue; // change-only
    out.push([Math.min(t, 0), price, bids]);
  }
  return out.length ? out.slice(-300) : null;
}

// What happened near the end, from the steps: price added and bids in the last hour / last 5 minutes.
// null for a window we did not see from its start (we started watching later).
function lateFrom(steps, finalYen, finalBids) {
  if (!Array.isArray(steps) || !steps.length) return null;
  const at = (sec) => {
    let v = null;
    for (const s of steps) if (s[0] <= -sec) v = s;
    return v;
  };
  const win = (sec) => {
    const s = at(sec);
    if (!s) return null;
    return { add: Math.max(0, (Number(finalYen) || 0) - s[1]), bids: s[2] == null || finalBids == null ? null : Math.max(0, finalBids - s[2]) };
  };
  return { steps: steps.length, h1: win(3600), m5: win(300) };
}

// A small line for the console: at most 40 points over the last day, always ending at the final price.
function sparkFrom(steps, finalYen) {
  if (!Array.isArray(steps) || steps.length < 2) return null;
  const day = steps.filter((s) => s[0] >= -86400);
  const pts = (day.length >= 2 ? day : steps).map((s) => [s[0], s[1]]);
  const step = Math.max(1, Math.ceil(pts.length / 40));
  const out = pts.filter((p, i) => i % step === 0 || i === pts.length - 1);
  if (finalYen && out[out.length - 1][1] !== Number(finalYen)) out.push([0, Number(finalYen)]);
  return out;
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

  // Corrections (v0.7.68). reopen(id) = "this line may be wrong": the next record() of that auction replaces it.
  // Until then the old line stays, so nothing is ever lost.
  const fixesFile = path.join(dir, 'prices', 'corrections.jsonl');
  let reopened = null;
  function loadReopened() {
    if (reopened) return reopened;
    reopened = new Set();
    let text = '';
    try {
      text = fs.readFileSync(fixesFile, 'utf8');
    } catch {}
    for (const line of text.split(/\r?\n/)) {
      try {
        const r = JSON.parse(line);
        if (r.op === 'reopen') reopened.add(r.auction_id);
        if (r.op === 'replaced') reopened.delete(r.auction_id);
      } catch {}
    }
    return reopened;
  }
  function logFix(op, auction, more = {}) {
    fs.mkdirSync(path.dirname(fixesFile), { recursive: true });
    fs.appendFileSync(fixesFile, JSON.stringify({ at: now().toISOString(), op, auction_id: auction, ...more }) + '\n');
  }
  function reopen(auction) {
    if (!loadDone().has(auction) || loadReopened().has(auction)) return false;
    logFix('reopen', auction);
    reopened.add(auction);
    return true;
  }
  const monthFile = (m, ext) => path.join(dir, 'prices', m.slice(0, 4), m + ext);
  const csvHead = (csv) => fs.readFileSync(csv, 'utf8').split(/\r?\n/)[0].replace(/^\uFEFF/, '').split(',');
  const parse = (line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  };
  function findLine(auction) {
    const root = path.join(dir, 'prices');
    for (const y of fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^\d{4}$/.test(d)) : []) {
      for (const f of fs.readdirSync(path.join(root, y))) {
        if (!/^\d{4}-\d{2}\.jsonl$/.test(f)) continue;
        const old = fs.readFileSync(path.join(root, y, f), 'utf8').split('\n').map(parse).find((r) => r && r.auction_id === auction);
        if (old) return { m: f.slice(0, 7), old };
      }
    }
    return null;
  }
  // Writes a whole file beside the old one, then swaps: a power cut never leaves half a file.
  function swap(file, text) {
    fs.writeFileSync(file + '.tmp', text);
    fs.renameSync(file + '.tmp', file);
  }
  // The old line becomes the new one (same month), or goes away (the new one is added to its own month).
  function replaceLine({ m, old }, rec) {
    const file = monthFile(m, '.jsonl');
    const text = fs.readFileSync(file, 'utf8');
    if (!fs.existsSync(file + '.before-fix')) fs.writeFileSync(file + '.before-fix', text);
    const out = text.split('\n').flatMap((line) => {
      const r = parse(line);
      return !r || r.auction_id !== old.auction_id ? [line] : rec ? [JSON.stringify(rec)] : [];
    }).join('\n');
    swap(file, out);
    // The Excel copy is made again from the lines, with the columns it already has. Open in Excel? Then
    // Windows refuses: the .jsonl is right, and the .csv catches up at the next correction.
    const csv = monthFile(m, '.csv');
    try {
      if (!fs.existsSync(csv)) return;
      if (!fs.existsSync(csv + '.before-fix')) fs.copyFileSync(csv, csv + '.before-fix');
      const head = csvHead(csv);
      swap(csv, '\uFEFF' + head.join(',') + '\r\n' + out.split('\n').map(parse).filter(Boolean).map((r) => head.map((c) => csvCell(r[c])).join(',') + '\r\n').join(''));
    } catch (e) {
      logger.warn('archive.csv_failed', { auction: old.auction_id, error: e });
    }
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
    if (!auction || (loadDone().has(auction) && !loadReopened().has(auction))) return null;
    const was = loadDone().has(auction) ? findLine(auction) : null; // a line to correct (v0.7.68)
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
      price_1d_before: item.path ? item.path.p1d : null,
      price_1h_before: item.path ? item.path.p1h : null,
      price_5m_before: item.path ? item.path.p5m : null,
      ended_early: endedEarly,
      buyee_url: 'https://buyee.jp/item/jdirectitems/auction/' + auction,
      image_url: item.image_url || (item.image_urls || [])[0] || '',
      image_file: '',
    };
    if (was && was.old.ended_at === rec.ended_at && was.old.yen_to_thb) {
      rec.yen_to_thb = was.old.yen_to_thb; // the baht rate of that day, not of today
      rec.final_thb = Math.round(finalYen * rec.yen_to_thb);
    }
    rec.image_file = await saveImage(auction, rec.image_url, m);
    if (was) {
      logFix('replacing', auction, { old: was.old, new: rec }); // both lines are safe before a file changes
      replaceLine(was, was.m === m ? rec : null);
    }
    if (loadReopened().has(auction)) {
      logFix('replaced', auction);
      reopened.delete(auction);
      logger.info('archive.corrected', { auction, from_yen: was && was.old.final_yen, to_yen: finalYen, bids: rec.bids, source, image: !!rec.image_file });
    }
    if (was && was.m === m) {
      if (Array.isArray(item.steps) && item.steps.length) saveSteps(auction, m, item.steps); // the last line counts
      return rec;
    }

    const year = m.slice(0, 4);
    const folder = path.join(dir, 'prices', year);
    fs.mkdirSync(folder, { recursive: true });
    fs.appendFileSync(path.join(folder, m + '.jsonl'), JSON.stringify(rec) + '\n');
    const csv = path.join(folder, m + '.csv');
    if (!fs.existsSync(csv)) fs.writeFileSync(csv, '\uFEFF' + COLUMNS.join(',') + '\r\n'); // BOM so Excel shows Japanese
    // Rows follow the header already in the file, so a new column never shifts Excel's columns
    // mid-month; it appears from the next month's file. The .jsonl always has everything.
    const head = csvHead(csv);
    fs.appendFileSync(csv, head.map((c) => csvCell(rec[c])).join(',') + '\r\n');
    if (!done.has(auction)) fs.appendFileSync(idsFile, auction + '\n');
    done.add(auction);
    if (Array.isArray(item.steps) && item.steps.length) saveSteps(auction, m, item.steps);
    logger.info('archive.saved', { auction, final_yen: finalYen, bids: rec.bids, source, image: !!rec.image_file });
    return rec;
  }

  // First run: every ended auction still in PocketBase goes in, so no history is lost.
  async function backfill(pb) {
    const ended = await pb.list('items', { filter: 'status = "ended"', sort: 'end_time' });
    let added = 0;
    for (const item of ended) {
      if (item.status !== 'ended' || loadDone().has(item.auction_id)) continue; // a reopened line waits for its new read
      try {
        if (await record(item, { source: item.final_price ? 'final read' : 'last seen' })) added++;
      } catch (e) {
        logger.warn('archive.failed', { auction: item.auction_id, error: e });
      }
    }
    if (added) logger.info('archive.backfill', { added });
    return added;
  }

  // Price paths for lines saved before v0.7.43, in a small side file (archive lines are never changed).
  const pathsFile = path.join(dir, 'prices', 'paths.json');
  function loadPaths() {
    try {
      return JSON.parse(fs.readFileSync(pathsFile, 'utf8'));
    } catch {
      return {};
    }
  }
  async function backfillPaths(pb, { limit = 400 } = {}) {
    const have = loadPaths();
    const noPath = (r) => r.price_1d_before == null && r.price_1h_before == null && r.price_5m_before == null;
    const lines = list({ months: 3 }).items.filter((r) => noPath(r) && !(r.auction_id in have)).slice(0, limit);
    let added = 0;
    for (const r of lines) {
      try {
        const it = (await pb.list('items', { filter: 'auction_id = "' + String(r.auction_id).replace(/"/g, '') + '"', fields: 'id,end_time' }))[0];
        if (!it) {
          have[r.auction_id] = null;
          continue;
        }
        const hist = await pb.list('history', { filter: 'item = "' + it.id + '"', sort: 'checked_at', fields: 'checked_at,price' });
        have[r.auction_id] = pathFrom(hist, it.end_time || r.ended_at);
        added++;
      } catch (e) {
        logger.warn('archive.path_failed', { auction: r.auction_id, error: e });
      }
    }
    if (lines.length) {
      fs.mkdirSync(path.dirname(pathsFile), { recursive: true });
      fs.writeFileSync(pathsFile, JSON.stringify(have));
      logger.info('archive.paths', { added });
    }
    return added;
  }

  // Bid steps (v0.7.50) live beside the month's prices: prices/2026/2026-12.steps.jsonl, one line per
  // auction ({ auction_id, steps }). The price lines themselves are never changed.
  const stepsFile = (m) => path.join(dir, 'prices', m.slice(0, 4), m + '.steps.jsonl');
  function saveSteps(auction, m, steps) {
    try {
      fs.mkdirSync(path.dirname(stepsFile(m)), { recursive: true });
      fs.appendFileSync(stepsFile(m), JSON.stringify({ auction_id: auction, steps }) + '\n');
    } catch (e) {
      logger.warn('archive.steps_failed', { auction, error: e });
    }
  }
  function loadSteps(m) {
    const map = {};
    let text = '';
    try {
      text = fs.readFileSync(stepsFile(m), 'utf8');
    } catch {
      return map;
    }
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line);
        if (r && r.auction_id) map[r.auction_id] = r.steps;
      } catch {}
    }
    return map;
  }
  // One time: steps for auctions archived before v0.7.50, while their reads are still in PocketBase.
  async function backfillSteps(pb, { limit = 400 } = {}) {
    const months = new Map();
    for (const r of list({ months: 2 }).items) {
      const m = month(r.ended_at);
      if (!months.has(m)) months.set(m, loadSteps(m));
    }
    const todo = list({ months: 2 }).items.filter((r) => !(r.auction_id in (months.get(month(r.ended_at)) || {}))).slice(0, limit);
    let added = 0;
    for (const r of todo) {
      try {
        const it = (await pb.list('items', { filter: 'auction_id = "' + String(r.auction_id).replace(/"/g, '') + '"', fields: 'id,end_time' }))[0];
        const hist = it ? await pb.list('history', { filter: 'item = "' + it.id + '"', sort: 'checked_at', fields: 'checked_at,price,bids' }) : [];
        const steps = stepsFrom(hist, (it && it.end_time && Date.parse(it.end_time) <= now().getTime() ? it.end_time : r.ended_at));
        saveSteps(r.auction_id, month(r.ended_at), steps || []); // [] = looked, nothing to keep (not asked again)
        if (steps) added++;
      } catch (e) {
        logger.warn('archive.steps_failed', { auction: r.auction_id, error: e });
      }
    }
    if (todo.length) logger.info('archive.steps', { looked: todo.length, added });
    return added;
  }

  // For the console's "Ended auctions" section (v0.7.25): the last few months, newest first.
  function list({ months = 3 } = {}) {
    const out = [];
    const paths = loadPaths();
    const d = now();
    for (let i = 0; i < months; i++) {
      const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 15)).toISOString().slice(0, 7);
      let text = '';
      try {
        text = fs.readFileSync(path.join(dir, 'prices', m.slice(0, 4), m + '.jsonl'), 'utf8');
      } catch {
        continue;
      }
      const steps = loadSteps(m);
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
          if (r.price_1d_before == null && r.price_1h_before == null && r.price_5m_before == null && paths && paths[r.auction_id]) {
            const q = paths[r.auction_id];
            Object.assign(r, { price_1d_before: q.p1d, price_1h_before: q.p1h, price_5m_before: q.p5m });
          }
          if (String(r.product || '').replace(/[^\p{L}\p{N}]/gu, '').length < 3) r.product = productName(r.title_en || r.title_ja || '') || r.title_en || r.title_ja || '';
          // Bid steps we saw (v0.7.50): the near-end summary and a small line, not every step.
          const st = steps[r.auction_id];
          if (st && st.length) {
            r.late = lateFrom(st, r.final_yen, Number(r.bids));
            r.spark = sparkFrom(st, r.final_yen);
          }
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

  return { record, reopen, backfill, backfillPaths, backfillSteps, list, image, dir };
}

module.exports = { createArchive, COLUMNS, summaries, guessCategory, pathFrom, stepsFrom, lateFrom, sparkFrom };
