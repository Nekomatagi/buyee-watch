'use strict';
// One scheduler (Sprint 2). Node-RED calls tick() every second.
// Every auction has its own "next check" time (see schedule.js and check-rules.json).
// One read does everything for that auction: new-item setup (English title, summary),
// price and bids, alert emails, change-only history, and the next check time.
//
// Kind to Yahoo and to the disk (v0.7.1):
// - the item list comes from the database every 30 s, not every second; due times live in memory
// - a quiet read (nothing changed) writes nothing, except a "still alive" save every 30 min
// - if Yahoo asks us to slow down, reads continue one at a time with longer gaps; never a full stop

const { parseAuctionId } = require('./yahoo');
const { pathFrom, stepsFrom } = require('./archive');
const alerts = require('./alerts');
const schedule = require('./schedule');
const { buildEmail } = require('./mail');
const { needsSnipeWarning } = require('./bids');
const { noAnswer } = require('./net');

const NO_LOG = { info() {}, warn() {}, error() {} };
const LIST_EVERY_MS = 30 * 1000;
const SAVE_QUIET_EVERY_MS = 30 * 60 * 1000;
const OFFLINE_ITEM_MS = 60 * 1000; // no answer: this auction waits a minute...
const OFFLINE_GAP_MS = 15 * 1000; // ...and after 2 in a row, one try every 15 s for all of them
const FINAL_WAITS_S = [60, 300, 1200, 3600]; // waits between tries for a final price while Yahoo gives errors
const thaiDay = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
const sameTime = (a, b) => (!a && !b) || (a && b && new Date(a).getTime() === new Date(b).getTime());

function createJobs({ pb, readItem, ai, mailer, fx, links = null, sent = null, archive = null, worth = null, config = {}, log = () => {}, logger = NO_LOG, sleep, now = () => new Date(), initialDay = null }) {
  const pause = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const rules = schedule.mergeRules(config.rules);
  const gapMs = (config.gapMs ?? rules.gapBetweenReads * 1000) | 0;
  const day = { key: thaiDay(now()), reads: 0, changed: 0, unchanged: 0, emails: 0, errors: 0, slowDowns: 0 };
  // Today's counts survive a restart (v0.7.8): index.js saves them every minute in data/day-stats.json.
  if (initialDay && initialDay.key === day.key) {
    for (const k of ['reads', 'changed', 'unchanged', 'emails', 'errors', 'slowDowns']) day[k] = Number(initialDay[k]) || 0;
  }
  const due = new Map(); // item id -> { at: ms, every: s }, kept in memory so quiet reads need no database write
  const slow = { level: 0, lastWarnAt: 0, lastReadAt: 0, until: 0, emailed: false };
  let items = [];
  let listedAt = 0;
  let lastCrashLog = 0;
  let busy = false;
  const moveAt = new Map(); // item id -> last "new bid" email (High), kept in memory
  const finalTries = new Map(); // item id -> tries to read the final price after Yahoo said 500
  const fiveHundreds = []; // times of recent HTTP 5xx answers (evening-rush detector)
  let rushSlowAt = 0;
  // No answer from Yahoo at all = we are offline (v0.7.68). Kept in memory only: nothing is known, so nothing is saved.
  const offline = { fails: 0, since: 0, until: 0, waiting: new Map() }; // waiting: item id -> try again at (ms)
  let aiDownUntil = 0; // Ollama not reachable: wait before asking again (v0.7.56)

  const nowMs = () => now().getTime();

  function problem(item, e) {
    day.errors++;
    log('read ' + (item.auction_id || item.id) + ': ' + e.message);
    logger.warn('item.error', { auction: item.auction_id || '', record: item.id, error: e });
  }

  // Text longer than the database allows made the whole save fail (v0.7.13 fix): a long English
  // title meant no photos, price or end time at all. Cut each text field to its limit instead.
  let requeued = false;
  const LIMITS = { title_ja: 300, title_en: 300, summary_en: 600, summary_ja: 600, condition: 100, error: 300 };
  function fit(rec) {
    for (const [k, max] of Object.entries(LIMITS)) {
      if (typeof rec[k] === 'string' && rec[k].length > max) rec[k] = rec[k].slice(0, max - 1) + '…';
    }
    return rec;
  }

  function fromFresh(fresh) {
    const t = now().toISOString();
    if (fresh.removed) return { status: 'ended', error: 'Removed from Yahoo', last_checked: t };
    const rec = {
      title_ja: fresh.title,
      price: fresh.price,
      start_price: fresh.startPrice,
      bids: fresh.bids,
      end_time: fresh.endTime,
      status: fresh.status,
      auto_extend: fresh.autoExtend,
      condition: fresh.condition,
      image_url: fresh.imageUrl,
      image_urls: fresh.imageUrls || [],
      last_checked: t,
      error: '',
    };
    if (fresh.status === 'ended') rec.final_price = fresh.price;
    return rec;
  }

  // Alerts go to the item's owner (the signed-in extension user); old items without an owner go to the server Gmail.
  // Returns true when sent. A failed email is not marked as sent, so the next read tries again.
  async function email(kind, merged, extra) {
    const owner = merged.expand && merged.expand.owner;
    // The item's priority (else the customer's default) decides which emails go out (v0.7.21).
    // A skipped email is not marked as sent, so it still goes out if they raise the priority in time.
    const level = alerts.levelOf(owner, config.defaultLevel, merged);
    if (!alerts.allows(level, kind)) return false;
    // Normal: at most one price-jump email per item every 6 hours (v0.7.40).
    if (kind === 'jump' && alerts.JUMP_EVERY_MS[level] && merged.jump_email_at && nowMs() - new Date(merged.jump_email_at).getTime() < alerts.JUMP_EVERY_MS[level]) return false;
    // High: "new bid" at most every 30 minutes per item.
    if (kind === 'move' && moveAt.has(merged.id) && nowMs() - moveAt.get(merged.id) < alerts.MOVE_EVERY_MS) return false;
    const rate = fx ? await fx().catch(() => null) : null;
    const to = (owner && owner.email) || undefined;
    try {
      const stopUrl = links && merged.id ? links.stopItem(merged.id) : '';
      const priorityUrl = links && links.priority && merged.id ? (p) => links.priority(merged.id, p) : null;
      // Price history for the "since you added it" numbers (v0.7.13). Never blocks the email.
      const history = merged.id
        ? await pb.list('history', { filter: 'item = "' + merged.id + '"', sort: 'checked_at', fields: 'checked_at,price,bids,end_time' }).catch(() => [])
        : [];
      // What the same brand + model sold for before (v0.7.49). Never blocks the email.
      const similar = worth && kind !== 'ended' ? await worth.similar(merged).catch(() => null) : null;
      const mail = buildEmail(kind, merged, { rate, stopUrl, priorityUrl, history, now: nowMs(), level, similar, ...extra });
      await mailer.send({ ...mail, to });
      try {
        if (sent) sent.save({ kind, owner: merged.owner || '', auction: merged.auction_id, subject: mail.subject, html: mail.html }); // copy for the monitor (v0.7.22)
      } catch (e) {
        logger.warn('sent.copy_failed', { kind, auction: merged.auction_id, error: e }); // never a reason to send again
      }
      day.emails++;
      logger.info('email.sent', { kind, auction: merged.auction_id, owner: merged.owner || '', to: to || 'server Gmail', price: merged.price, end: merged.end_time });
      return true;
    } catch (e) {
      logger.error('email.failed', { kind, auction: merged.auction_id, owner: merged.owner || '', to: to || 'server Gmail', error: e });
      return false;
    }
  }

  // Price archive (v0.7.24): every ended auction goes into the long-term record. Never blocks a read.
  async function keep(item, source) {
    if (!archive) return;
    try {
      // The price path (1 day / 1 hour / 5 min before the end) from the price history (v0.7.43).
      const hist = item.id ? await pb.list('history', { filter: 'item = "' + item.id + '"', sort: 'checked_at', fields: 'checked_at,price,bids' }).catch(() => []) : [];
      // ...and the bid steps we saw (v0.7.50), kept beside the price line.
      await archive.record({ ...item, path: pathFrom(hist, item.end_time), steps: stepsFrom(hist, item.end_time) }, { source });
    } catch (e) {
      logger.warn('archive.failed', { auction: item.auction_id, error: e });
    }
  }

  // Yahoo closes some pages after the end (HTTP 500). An auction past its end time that
  // can't be read is finished: save the last price we saw, stop reading it (v0.7.24).
  // Only a real answer from Yahoo (an HTTP status) may close it (v0.7.68): "fetch failed" means we are
  // offline, and in December 2026 that saved 12 wrong final prices.
  async function closeUnreadable(item, e) {
    const end = item.end_time ? new Date(item.end_time).getTime() : 0;
    if (!e.status || e.slowDown || item.status !== 'running' || !end || nowMs() < end) return false;
    // A few more tries first (v0.7.42): in the evening rush Yahoo's 500s pass, and a real final price
    // beats "last seen". Counted from Yahoo's first error, not from the end (v0.7.68): the PC may have slept
    // through the end. So one passing error never decides a price: 5 answers, 1, 5, 20 and 60 minutes apart.
    const n = finalTries.get(item.id) || 0;
    if (n < FINAL_WAITS_S.length) {
      finalTries.set(item.id, n + 1);
      e.waitS = FINAL_WAITS_S[n];
      return false;
    }
    finalTries.delete(item.id);
    const rec = { status: 'ended', final_price: item.price || 0, next_check_at: '', check_every: 0, error: '', last_checked: now().toISOString() };
    await pb.update('items', item.id, rec);
    Object.assign(item, rec);
    due.set(item.id, { at: Infinity, every: 0 });
    logger.info('item.ended', { auction: item.auction_id, final_price: rec.final_price, bids: item.bids, reason: 'Yahoo closed the page (HTTP ' + e.status + ')' });
    await keep(item, 'last seen');
    return true;
  }

  // Yahoo's evening rush (v0.7.42): many HTTP 500s in a few minutes means Yahoo is overloaded.
  // Be a good guest: treat it like "please slow down" (at most once every 10 minutes).
  async function rushCheck(e) {
    const t = nowMs();
    fiveHundreds.push(t);
    while (fiveHundreds.length && t - fiveHundreds[0] > 5 * 60e3) fiveHundreds.shift();
    if (fiveHundreds.length >= 20 && t - rushSlowAt > 10 * 60e3) {
      rushSlowAt = t;
      await onSlowDown(Object.assign(new Error('Yahoo is busy: ' + fiveHundreds.length + ' HTTP ' + e.status + ' answers in 5 minutes'), { slowDown: true }));
    }
  }

  // ---- Offline: wait quietly, decide nothing (v0.7.68) ----
  function onNoAnswer(item, e) {
    const t = nowMs();
    offline.fails++;
    offline.waiting.set(item.id, t + OFFLINE_ITEM_MS);
    if (offline.fails === 1) {
      offline.since = t;
      problem(item, e); // can be one slow page: the next auction is still tried
      return;
    }
    offline.until = t + OFFLINE_GAP_MS;
    if (offline.fails === 2) logger.warn('internet.lost', { since: new Date(offline.since).toISOString(), error: e }); // once, not per try
  }

  // Yahoo answered (a page or an HTTP error): everything that waited is due again.
  function onAnswer() {
    if (!offline.fails) return;
    const t = nowMs();
    if (offline.fails > 1) {
      logger.info('internet.back', { minutes: Math.round((t - offline.since) / 60000), waited: offline.waiting.size });
      offline.waiting.clear();
    }
    offline.fails = 0;
    offline.until = 0;
  }

  // ---- Slowing down when Yahoo asks (never stopping) ----
  const slowGap = () => (slow.level ? rules.slowDown.gaps[Math.min(slow.level, rules.slowDown.gaps.length) - 1] * 1000 : 0);

  async function onSlowDown(e) {
    const t = nowMs();
    const before = slow.level;
    slow.level = Math.min(slow.level + 1, rules.slowDown.gaps.length);
    slow.lastWarnAt = t;
    slow.until = t + Math.max(slowGap(), Math.min((e.retryAfter || 0) * 1000, 120000));
    day.slowDowns++;
    logger.warn('yahoo.slow_down', { why: e.message, level: slow.level, gap_s: slowGap() / 1000 });
    if (before === 0 && !slow.emailed && mailer) {
      slow.emailed = true;
      const gap = slowGap() / 1000;
      await mailer
        .send({
          subject: 'Buyee Watch: Yahoo asked us to slow down',
          html:
            '<p><b>Yahoo asked the watch server to slow down</b> (' + e.message.replace(/[<>&]/g, '') + ').</p>' +
            '<p>Reading continues, one auction at a time, every ' + gap + ' seconds, closest to the end first. ' +
            'It gets faster again after ' + rules.slowDown.calmMinutes + ' calm minutes. Nothing for you to do.</p>',
        })
        .catch((err) => logger.error('email.failed', { kind: 'slow_down', error: err }));
    }
  }

  function calmDown() {
    if (!slow.level) return;
    const t = nowMs();
    if (t - slow.lastWarnAt >= rules.slowDown.calmMinutes * 60000) {
      slow.level--;
      slow.lastWarnAt = t;
      logger.info('yahoo.faster_again', { level: slow.level });
      if (!slow.level) slow.emailed = false;
    }
  }

  // One read of one auction, and everything that follows from it. Returns the fields that changed.
  async function check(item) {
    const isNew = item.status === 'new';
    const wasEnded = item.status === 'ended';
    const id = isNew ? parseAuctionId(item.auction_id || item.url) : item.auction_id;
    let fresh;
    try {
      fresh = await readItem(id);
    } catch (e) {
      // Marked here, so a database that does not answer is never mistaken for being offline.
      if (noAnswer(e)) e.offline = true;
      else onAnswer();
      e.fromYahoo = true;
      throw e;
    }
    onAnswer();
    day.reads++;

    if (isNew && fresh.removed) {
      const rec = { status: 'error', error: 'Auction not found on Yahoo', next_check_at: '' };
      await pb.update('items', item.id, rec);
      logger.warn('item.not_found', { auction: item.auction_id || item.url });
      return rec;
    }

    const t = now();
    const rec = fromFresh(fresh);
    if (fresh.removed && item.price) rec.final_price = item.price; // page gone: keep the last price we saw
    const changed = isNew || fresh.removed || rec.price !== item.price || rec.bids !== item.bids || !sameTime(rec.end_time, item.end_time) || rec.status !== item.status;
    if (changed) day.changed++;
    else day.unchanged++;
    let mustSave = changed;

    // New item: English title (DeepL) and both 2-line summaries (Ollama), in ONE model call (v0.7.56,
    // CEO: "make a good one very good and call the model only once"). The model is asked again only
    // if it could not be reached at all (Ollama off), and then at most once every 30 minutes.
    if (isNew) rec.auction_id = id;
    const neverAsked = !item.summary_en && !item.summary_ja && !(item.summary_tries > 0);
    if (!fresh.removed && (isNew || (neverAsked && nowMs() >= aiDownUntil))) {
      if (!item.title_en) rec.title_en = await ai.translateTitle(fresh.title).catch((e) => (log('DeepL: ' + e.message), logger.warn('ai.error', { tool: 'DeepL', auction: id, error: e }), ''));
      try {
        const both = await ai.summarizeBoth({ ...fresh, title_en: rec.title_en || item.title_en || '' });
        rec.summary_en = both.en;
        rec.summary_ja = both.ja;
        rec.summary_tries = 1; // asked and answered: done for good, whatever came back
      } catch (e) {
        aiDownUntil = nowMs() + 30 * 60e3; // not reached: try later, without asking every read
        log('Ollama: ' + e.message);
        logger.warn('ai.error', { tool: 'Ollama', auction: id, error: e });
      }
      mustSave = true;
    }

    // Unsold and listed again by Yahoo (v0.7.64): same number, new end time.
    if (!isNew && rec.status === 'running' && item.end_time && alerts.isRelisted(item.end_time, rec.end_time)) {
      logger.info('item.relisted', { auction: id, owner: item.owner || '', from: item.end_time, to: rec.end_time, price: rec.price });
    }

    // Alert emails (1 hour left, 5 min left, extended): same rules as before.
    const merged = { ...item, ...rec };
    if (!isNew && !fresh.removed) {
      for (const kind of alerts.decideEmails(item, fresh, t)) {
        if (!(await email(kind, merged))) continue;
        mustSave = true;
        if (kind === '1h') rec.notified_1h_for = rec.end_time;
        if (kind === '15m') rec.notified_15m_for = rec.end_time;
        if (kind === '5m') {
          rec.notified_5m_for = rec.end_time;
          rec.extension_emails = 0; // a new round starts its own count (v0.7.64)
        }
        if (kind === 'extended') {
          rec.notified_5m_for = rec.end_time;
          rec.extension_emails = (item.extension_emails || 0) + 1;
        }
      }
    }

    // Price jump: compared with the price at the start of the current hour.
    const baseFresh = item.jump_base_at && t - new Date(item.jump_base_at) < 3600e3 && item.jump_base > 0;
    if (!baseFresh) {
      rec.jump_base = rec.price || 0;
      rec.jump_base_at = t.toISOString();
      mustSave = true;
    } else if (item.alert_jump && rec.status === 'running' && alerts.isJump(item.jump_base, rec.price, { pct: config.jumpPct ?? 30, minYen: config.jumpMinYen ?? 1000 })) {
      // Every jump is logged (the digests list them); Normal and High also get an email right away (v0.7.40).
      logger.info('price.jump', { auction: id, owner: item.owner || '', from: item.jump_base, to: rec.price, pct: Math.round((100 * (rec.price - item.jump_base)) / item.jump_base), end: rec.end_time || item.end_time });
      if (!isNew && (await email('jump', merged, { prevPrice: item.jump_base }))) rec.jump_email_at = t.toISOString();
      rec.jump_base = rec.price;
      rec.jump_base_at = t.toISOString();
      mustSave = true;
    }

    // Your sniper bid is about to be cancelled (v0.7.58): Buyee cancels a snipe when someone bids higher
    // before it fires, and does not say so. Once per max (raise it on Home = a new warning), any priority.
    if (!isNew && !fresh.removed && needsSnipeWarning(item, rec, t.getTime())) {
      if (await email('snipe', merged)) {
        rec.bid_warned = String(item.bid_max);
        mustSave = true;
      }
    }

    // High: a new bid while more than 15 minutes are left (closer than that, the 15/5-minute emails cover it).
    if (!isNew && !fresh.removed && rec.status === 'running' && (fresh.bids || 0) > (item.bids || 0) && alerts.minutesLeft(rec.end_time, t) > 15) {
      if (await email('move', merged, { prevPrice: item.price || 0 })) moveAt.set(item.id, nowMs());
    }

    // Change-only history: a row only when price, bids, end time or status changed.
    if (changed && !fresh.removed) {
      await pb.create('history', { item: item.id, checked_at: t.toISOString(), price: rec.price, bids: rec.bids, end_time: rec.end_time });
    }

    // Final price email (v0.7.13): once, when the auction ends, for items still watched.
    // Not for one that ended more than a day ago (v0.7.68): that is a correction, not news.
    if (t - new Date(rec.end_time || 0) < 24 * 3600e3 && rec.status === 'ended' && !wasEnded && !isNew && !fresh.removed && (item.alert_1h || item.alert_5m || item.alert_jump)) {
      await email('ended', { ...merged, final_price: rec.final_price });
    }

    const last = due.get(item.id);
    // Read by priority (v0.7.42): High as before, Normal and Low less often.
    // An item you bid on is read like High (v0.7.58), so a snipe warning comes in time. Emails still follow its priority.
    const readLevel = merged.bid_kind && Number(merged.bid_max) > 0 ? 'high' : alerts.levelOf(merged.expand && merged.expand.owner, config.defaultLevel, merged);
    const next = schedule.nextCheck({ endTime: rec.end_time, now: t, changed, lastEvery: (last && last.every) || item.check_every || 0, ended: rec.status === 'ended', rules, level: readLevel });
    rec.next_check_at = next ? next.at.toISOString() : '';
    rec.check_every = next ? next.every : 0;
    due.set(item.id, { at: next ? next.at.getTime() : Infinity, every: next ? next.every : 0 });

    // Quiet read: nothing to save, except a "still alive" save every 30 minutes.
    if (!mustSave && item.last_checked && t - new Date(item.last_checked) < SAVE_QUIET_EVERY_MS) {
      return { next_check_at: rec.next_check_at, check_every: rec.check_every };
    }
    await pb.update('items', item.id, fit(rec));

    if (isNew) logger.info('item.added', { auction: id, owner: item.owner || '', title: rec.title_en || fresh.title, price: fresh.price, end: fresh.endTime });
    if (rec.status === 'ended' && !wasEnded) {
      logger.info('item.ended', { auction: id, final_price: rec.final_price, bids: rec.bids });
      await keep({ ...merged, ...rec, auction_id: id }, fresh.removed ? 'last seen' : 'final read');
    }
    return rec;
  }

  function isDue(item, t) {
    if ((offline.waiting.get(item.id) || 0) > t) return false;
    if (item.status === 'new') return true;
    if (item.status !== 'running') return false;
    const d = due.get(item.id);
    const at = d ? d.at : item.next_check_at ? new Date(item.next_check_at).getTime() : 0;
    return at <= t;
  }

  // Called every second. Reads what is due, closest to its end first. Never throws.
  async function tick() {
    if (busy) return { busy: true };
    busy = true;
    try {
      const t = nowMs();
      // Once a day (Thai time): how many reads, and how many found nothing new.
      const today = thaiDay(new Date(t));
      if (today !== day.key) {
        if (day.reads) {
          logger.info('reads.daily', { day: day.key, reads: day.reads, changed: day.changed, unchanged: day.unchanged, unchanged_pct: Math.round((100 * day.unchanged) / day.reads), emails: day.emails, errors: day.errors, slow_downs: day.slowDowns });
        }
        Object.assign(day, { key: today, reads: 0, changed: 0, unchanged: 0, emails: 0, errors: 0, slowDowns: 0 });
      }
      calmDown();

      if (!listedAt || t - listedAt >= LIST_EVERY_MS) {
        try {
          // Once after start: items stuck by the old "text too long" save failure get read again (v0.7.13).
          if (!requeued) {
            const stuck = (await pb.list('items', { filter: 'status = "error" && error ~ "validation_max_text_constraint"', fields: 'id,status,error' }))
              .filter((i) => i.status === 'error' && /validation_max_text_constraint/.test(i.error || '')); // double check: only these rows
            for (const s of stuck) await pb.update('items', s.id, { status: 'new', error: '' });
            if (stuck.length) logger.info('items.requeued', { count: stuck.length, reason: 'text too long' });
            requeued = true;
          }
          items = await pb.list('items', { filter: 'status = "new" || status = "running"', sort: 'end_time', expand: 'owner' });
          listedAt = t;
        } catch (e) {
          if (t - lastCrashLog >= 60000) {
            lastCrashLog = t;
            logger.error('job.crash', { job: 'list', error: e }); // at most once a minute, so an outage can't fill the disk
          }
          return { error: e.message };
        }
      }

      let read = 0;
      for (const item of items.filter((i) => isDue(i, t))) {
        if (nowMs() < offline.until) break; // offline: wait for a later tick
        // Slowed down: one read per gap, then wait for a later tick (the most urgent item goes first).
        if (slow.level) {
          if (nowMs() < Math.max(slow.until, slow.lastReadAt + slowGap())) break;
        } else if (read > 0) {
          await pause(gapMs);
        }
        read++;
        slow.lastReadAt = nowMs();
        try {
          Object.assign(item, await check(item));
        } catch (e) {
          if (e.offline) {
            onNoAnswer(item, e);
            continue;
          }
          if (await closeUnreadable(item, e).catch(() => false)) continue;
          problem(item, e);
          if (e.slowDown) await onSlowDown(e);
          else if (e.status >= 500) await rushCheck(e);
          if (item.status === 'new') {
            const rec = { status: 'error', error: e.message.slice(0, 300), next_check_at: '' };
            await pb.update('items', item.id, rec).catch(() => {});
            Object.assign(item, rec);
          } else {
            // Slow-down: try again after the slow gap. Other errors: at least a minute.
            // Ended over an hour ago and the page still makes no sense: every 30 minutes is enough (v0.7.68).
            const longOver = e.fromYahoo && !e.status && item.end_time && nowMs() - new Date(item.end_time).getTime() > 3600e3;
            const waitS = e.slowDown ? slowGap() / 1000 : e.waitS ? e.waitS : longOver ? 1800 : Math.max(60, (due.get(item.id) || {}).every || item.check_every || 0);
            const at = nowMs() + waitS * 1000;
            due.set(item.id, { at, every: (due.get(item.id) || {}).every || item.check_every || 0 });
            await pb.update('items', item.id, { next_check_at: new Date(at).toISOString(), error: e.message.slice(0, 300) }).catch(() => {});
          }
        }
        if (slow.level) break;
      }
      return { read, slow: slow.level };
    } catch (e) {
      const t = nowMs();
      if (t - lastCrashLog >= 60000) {
        lastCrashLog = t;
        logger.error('job.crash', { job: 'tick', error: e });
      }
      return { error: e.message };
    } finally {
      busy = false;
    }
  }

  const stats = () => ({ ...day, slow: slow.level });
  const scheduleOf = (id) => due.get(id);
  return { tick, stats, scheduleOf };
}

module.exports = { createJobs };
