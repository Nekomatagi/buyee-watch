'use strict';
// The one scheduler (Sprint 2), with a fake clock, a fake database and a fake Yahoo.
const test = require('node:test');
const assert = require('node:assert');
const { createJobs } = require('../node-red/data/lib/jobs');

const M = 60e3;
const S = 1e3;

function setup(items, { pages, now = new Date('2026-12-02T10:00:00Z'), mailFails = 0, listFailures = 0, title = 'Test item', archive = null, aiDown = false } = {}) {
  const clock = { t: now };
  const aiCalls = { n: 0 };
  const updates = { n: 0 };
  const listFails = { n: listFailures };
  const db = { items: items.map((i) => ({ ...i })), history: [] };
  const pb = {
    db,
    // Like PocketBase: list returns copies, so the database only changes through update/create.
    list: async (c, o = {}) => {
      if (listFails.n > 0) { listFails.n--; throw new Error('PocketBase is down'); }
      if (/status = "error"/.test(o.filter || '')) return db[c].filter((i) => i.status === 'error' && /validation_max_text_constraint/.test(i.error || '')).map((i) => ({ id: i.id, status: i.status, error: i.error }));
      return db[c].filter((i) => i.status === 'new' || i.status === 'running').sort((a, b) => String(a.end_time || '').localeCompare(String(b.end_time || ''))).map((i) => JSON.parse(JSON.stringify(i)));
    },
    create: async (c, d) => (db[c].push(d), d),
    update: async (c, id, d) => (updates.n++, Object.assign(db[c].find((i) => i.id === id), d)),
  };
  const reads = [];
  const sent = [];
  const logs = [];
  let fails = mailFails;
  const jobs = createJobs({
    pb,
    archive,
    readItem: async (id) => {
      reads.push(id);
      const p = typeof pages === 'function' ? pages(id, clock.t) : pages[id];
      if (p instanceof Error) throw p;
      return { title: 'テスト', price: 1000, bids: 0, status: 'running', imageUrls: [], ...p };
    },
    ai: { translateTitle: async () => title, summarizeBoth: async () => (aiCalls.n++, aiDown ? Promise.reject(new Error('connect ECONNREFUSED')) : { en: 'Line 1\nLine 2', ja: '1行\n2行' }) },
    mailer: { send: async (m) => { if (fails > 0) { fails--; throw new Error('Gmail down'); } sent.push(m); } },
    sleep: async () => {},
    now: () => clock.t,
    logger: { info: (ev, d) => logs.push({ ev, ...d }), warn: (ev, d) => logs.push({ ev, ...d }), error: (ev, d) => logs.push({ ev, ...d }) },
  });
  const advance = (ms) => (clock.t = new Date(clock.t.getTime() + ms));
  return { jobs, db, reads, sent, logs, clock, advance, updates, aiCalls };
}

const iso = (d) => new Date(d).toISOString();

test('tick: a new item from a Buyee link is set up and scheduled', async () => {
  const end = iso(Date.parse('2026-12-02T10:00:00Z') + 10 * 3600e3); // 10 h left
  const { jobs, db } = setup([{ id: 'r1', url: 'https://buyee.jp/item/jdirectitems/auction/x1252813999', auction_id: '', status: 'new' }], {
    pages: { x1252813999: { price: 2400, bids: 3, endTime: end } },
  });
  const r = await jobs.tick();
  assert.deepEqual(r, { read: 1, slow: 0 });
  const it = db.items[0];
  assert.equal(it.auction_id, 'x1252813999');
  assert.equal(it.status, 'running');
  assert.equal(it.title_en, 'Test item');
  assert.equal(it.price, 2400);
  assert.equal(db.history.length, 1);
  assert.equal(it.check_every, 300, '10 h left: every 5 min');
  assert.equal(it.next_check_at, '2026-12-02T10:05:00.000Z');
});

test('tick: nothing is read before its next check time', async () => {
  const { jobs, reads, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 0, end_time: '2026-12-03T10:00:00Z', next_check_at: '2026-12-02T10:05:00Z' }], { pages: { x1: { endTime: '2026-12-03T10:00:00Z' } } });
  await jobs.tick();
  assert.equal(reads.length, 0);
  advance(5 * M);
  await jobs.tick();
  assert.equal(reads.length, 1);
});

test('tick: history only when something changed, and the gap stretches while quiet', async () => {
  const end = '2026-12-02T20:00:00.000Z'; // 10 h left
  let price = 1000;
  const { jobs, db, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 0, end_time: end, next_check_at: '' }], {
    pages: () => ({ price, bids: price > 1000 ? 1 : 0, endTime: end }),
  });
  await jobs.tick(); // same as stored: no row
  assert.equal(db.history.length, 0);
  assert.equal(jobs.scheduleOf('r1').every, 300, 'first gap: 5 min');
  advance(5 * M);
  await jobs.tick();
  assert.equal(jobs.scheduleOf('r1').every, 600, 'quiet: stretched to 10 min');
  advance(10 * M);
  await jobs.tick();
  assert.equal(jobs.scheduleOf('r1').every, 900, 'quiet: up to 15 min');
  advance(15 * M);
  price = 1500;
  await jobs.tick(); // a bid: one row, back to 5 min
  assert.equal(db.history.length, 1);
  assert.deepEqual([db.history[0].price, db.history[0].bids], [1500, 1]);
  assert.equal(jobs.scheduleOf('r1').every, 300);
});

test('tick: last 5 minutes every 5 s, one "5 min left" email, extended email after an auto-extend', async () => {
  let end = '2026-12-02T10:04:00.000Z'; // 4 min left
  const item = { id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 2, end_time: end, alert_1h: true, alert_5m: true, notified_1h_for: end, notified_5m_for: '' };
  const { jobs, db, sent, advance } = setup([item], { pages: () => ({ price: 1000, bids: 2, endTime: end }) });
  await jobs.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /^⏰ 5 min left — /);
  assert.equal(jobs.scheduleOf('r1').every, 5);
  for (let i = 0; i < 47; i++) {
    advance(5 * S); // every 5 s until 10:03:55
    await jobs.tick();
  }
  assert.equal(sent.length, 1, 'no repeat');
  end = '2026-12-02T10:09:00.000Z'; // a late bid moved the end by 5 min
  advance(5 * S); // 10:04:00, 5 min left again
  await jobs.tick();
  assert.equal(sent.length, 2);
  assert.match(sent[1].subject, /xtended/);
  assert.equal(jobs.scheduleOf('r1').every, 5);
  assert.equal(db.history.length, 1, 'the extension is one history row');
});

test('tick: the end is read once more, then the auction is never read again', async () => {
  const end = '2026-12-02T10:00:03.000Z';
  let ended = false;
  const { jobs, db, reads, logs, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 5000, bids: 9, end_time: end, notified_5m_for: end }], {
    pages: () => ({ price: ended ? 5200 : 5000, bids: ended ? 10 : 9, endTime: end, status: ended ? 'ended' : 'running' }),
  });
  await jobs.tick();
  assert.ok(new Date(db.items[0].next_check_at) > new Date(end));
  ended = true;
  advance(5 * S);
  await jobs.tick();
  assert.equal(db.items[0].status, 'ended');
  assert.equal(db.items[0].final_price, 5200);
  assert.equal(db.items[0].next_check_at, '');
  assert.ok(logs.some((l) => l.ev === 'item.ended'));
  advance(60 * M);
  await jobs.tick();
  assert.equal(reads.length, 2);
});

test('tick: emails go to the item owner; old items without an owner go to the server Gmail', async () => {
  const end = '2026-12-02T10:04:00.000Z';
  const { jobs, sent, logs } = setup(
    [
      { id: 'r1', auction_id: 'x1', owner: 'u1', status: 'running', end_time: end, alert_5m: true, notified_5m_for: '', expand: { owner: { email: 'buyer@example.com' } } },
      { id: 'r2', auction_id: 'x2', status: 'running', end_time: end, alert_5m: true, notified_5m_for: '' },
    ],
    { pages: () => ({ endTime: end }) }
  );
  await jobs.tick();
  assert.equal(sent.length, 2);
  assert.equal(sent[0].to, 'buyer@example.com');
  assert.equal(sent[1].to, undefined);
  // The monitor counts emails per customer from the log (v0.7.7).
  const mails = logs.filter((l) => l.ev === 'email.sent');
  assert.deepEqual(mails.map((l) => l.owner), ['u1', '']);
});

test('tick: a failed email is tried again on the next read, not lost', async () => {
  const end = '2026-12-02T10:04:00.000Z';
  const { jobs, db, sent, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', end_time: end, alert_5m: true, notified_5m_for: '' }], { pages: () => ({ endTime: end }), mailFails: 1 });
  await jobs.tick();
  assert.equal(sent.length, 0);
  assert.equal(db.items[0].notified_5m_for || '', '');
  advance(5 * S);
  await jobs.tick();
  assert.equal(sent.length, 1);
});

test('tick: price jump against the price at the start of the hour', async () => {
  const end = '2026-12-02T20:00:00.000Z';
  let price = 1500;
  const { jobs, sent, logs, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1500, bids: 1, end_time: end, alert_jump: true }], { pages: () => ({ price, bids: 2, endTime: end }) });
  await jobs.tick(); // sets the base
  advance(10 * M);
  price = 2600; // +73%, +1,100 yen
  await jobs.tick();
  // v0.7.40: a jump is logged for the digests, and High / no-owner items also get it right away.
  assert.ok(logs.some((l) => l.ev === 'price.jump' && l.from === 1500 && l.to === 2600 && l.pct === 73), 'every jump is logged');
  assert.ok(sent.some((m) => m.subject.startsWith('📈 Price jump')), 'price-jump email');
});

test('tick: a failed read waits at least a minute; a bad new link becomes an error', async () => {
  const end = '2026-12-02T10:30:00.000Z';
  const { jobs, db } = setup(
    [
      { id: 'r1', auction_id: 'x1', status: 'running', end_time: end, check_every: 60 },
      { id: 'r2', url: 'https://buyee.jp/mercari/item/m1', auction_id: '', status: 'new' },
    ],
    { pages: { x1: new Error('Yahoo returned HTTP 503 for x1') } }
  );
  await jobs.tick();
  assert.equal(db.items[0].next_check_at, '2026-12-02T10:01:00.000Z');
  assert.match(db.items[0].error, /503/);
  assert.equal(db.items[1].status, 'error');
  assert.match(db.items[1].error, /Mercari/);
});

test('tick: one daily log line with reads and how many found nothing', async () => {
  const end = '2026-12-03T20:00:00.000Z';
  const { jobs, logs, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 0, end_time: end }], {
    now: new Date('2026-12-02T16:50:00Z'), // 23:50 Thai time
    pages: () => ({ endTime: end }),
  });
  await jobs.tick();
  advance(20 * M); // 00:10 Thai time, next day
  await jobs.tick();
  const daily = logs.find((l) => l.ev === 'reads.daily');
  assert.ok(daily, 'daily line written');
  assert.equal(daily.day, '2026-12-02');
  assert.equal(daily.reads, 1);
  assert.equal(daily.unchanged_pct, 100);
});

test('storage: quiet reads write nothing to the database (only a save every 30 min)', async () => {
  const end = '2026-12-02T20:00:00.000Z';
  const { jobs, updates, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 0, end_time: end }], { pages: () => ({ endTime: end }) });
  await jobs.tick(); // first read saves (start of the hour price)
  const afterFirst = updates.n;
  for (let i = 0; i < 4; i++) {
    advance(5 * M);
    await jobs.tick();
  }
  assert.equal(updates.n, afterFirst, '4 quiet reads, 0 writes');
  advance(15 * M);
  await jobs.tick();
  assert.ok(updates.n > afterFirst, 'saved after 30 min');
});

test('storage: the database is asked for the list every 30 s, not every second', async () => {
  const clock = { t: new Date('2026-12-02T10:00:00Z') };
  let lists = 0;
  const jobs = createJobs({ pb: { list: async (c, o = {}) => (/error/.test(o.filter || '') ? [] : (lists++, [])), create: async () => {}, update: async () => {} }, readItem: async () => ({}), ai: {}, mailer: { send: async () => {} }, sleep: async () => {}, now: () => clock.t });
  for (let i = 0; i < 60; i++) {
    await jobs.tick();
    clock.t = new Date(clock.t.getTime() + 1000);
  }
  assert.equal(lists, 2, '60 ticks, 2 list calls');
});

test('outage: PocketBase down is logged at most once a minute and tick never throws', async () => {
  const { jobs, logs, advance } = setup([], { pages: {}, listFailures: 1000 });
  for (let i = 0; i < 120; i++) {
    const r = await jobs.tick();
    assert.ok(r.error);
    advance(1000);
  }
  assert.equal(logs.filter((l) => l.ev === 'job.crash').length, 2);
});

test('slow down: Yahoo says 429, reads continue one at a time every 15 s, one email, faster again after 30 calm minutes', async () => {
  const end = '2026-12-02T10:04:00.000Z'; // both in their last 5 minutes
  let limited = true;
  const { jobs, reads, sent, logs, advance } = setup(
    [
      { id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 1, end_time: end, notified_5m_for: end },
      { id: 'r2', auction_id: 'x2', status: 'running', price: 1000, bids: 1, end_time: '2026-12-02T10:04:30.000Z', notified_5m_for: '2026-12-02T10:04:30.000Z' },
    ],
    {
      pages: (id) => {
        if (limited && id === 'x1') { limited = false; const e = new Error('Yahoo returned HTTP 429 for x1'); e.slowDown = true; e.status = 429; return e; }
        return { price: 1000, bids: 1, endTime: id === 'x1' ? end : '2026-12-02T10:04:30.000Z' };
      },
    }
  );
  await jobs.tick(); // x1 -> 429: slow mode, x2 waits
  assert.deepEqual(reads, ['x1']);
  assert.equal(jobs.stats().slow, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /slow down/);
  advance(5 * S);
  await jobs.tick();
  assert.equal(reads.length, 1, 'still waiting: 15 s gap');
  advance(10 * S);
  await jobs.tick();
  assert.equal(reads.length, 2, 'one read after 15 s: never a full stop');
  advance(15 * S);
  await jobs.tick();
  assert.equal(reads.length, 3);
  assert.equal(sent.length, 1, 'only one email');
  assert.ok(logs.some((l) => l.ev === 'yahoo.slow_down'));
  advance(30 * M);
  await jobs.tick();
  assert.equal(jobs.stats().slow, 0, 'back to normal');
  assert.ok(logs.some((l) => l.ev === 'yahoo.faster_again'));
});

test('slow down: each new warning is one step slower (15, 30, 60, 120 s), never more', async () => {
  const end = '2026-12-02T10:04:00.000Z';
  const { jobs, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1, bids: 0, end_time: end }], {
    pages: () => { const e = new Error('Yahoo showed a CAPTCHA page'); e.slowDown = true; return e; },
  });
  const levels = [];
  for (let i = 0; i < 6; i++) {
    await jobs.tick();
    levels.push(jobs.stats().slow);
    advance(121 * S);
  }
  assert.deepEqual(levels, [1, 2, 3, 4, 4, 4]);
});

test('stats: today\'s counts survive a restart (same Thai day only)', () => {
  const at = new Date('2026-12-02T10:00:00Z'); // 17:00 in Bangkok
  const base = { pb: { list: async () => [] }, readItem: async () => ({}), ai: {}, mailer: { send: async () => {} }, sleep: async () => {}, now: () => at };
  const same = createJobs({ ...base, initialDay: { key: '2026-12-02', reads: 4120, unchanged: 3900, emails: 27, errors: 2 } });
  assert.equal(same.stats().reads, 4120);
  assert.equal(same.stats().emails, 27);
  const old = createJobs({ ...base, initialDay: { key: '2026-12-01', reads: 999 } });
  assert.equal(old.stats().reads, 0);
});

test('priorities (v0.7.40): Low gets no alert emails, Normal gets "1 hour left", High gets it too', async () => {
  const end = '2026-12-02T10:30:00.000Z'; // 30 minutes after the test clock
  const owner = (p) => ({ expand: { owner: { email: p + '@example.com', priority: p } } });
  const s = setup(
    ['low', 'normal', 'high'].map((p, k) => ({ id: 'r' + k, auction_id: 'x' + k, status: 'running', end_time: end, alert_1h: true, alert_5m: true, notified_1h_for: '', ...owner(p) })),
    { pages: () => ({ endTime: end }) }
  );
  await s.jobs.tick();
  assert.deepEqual(s.sent.map((m) => m.to).sort(), ['high@example.com', 'normal@example.com']);
  assert.equal(s.db.items[0].notified_1h_for || '', ''); // not marked: if Low changes to Normal in time, it still goes out
});

test('High: a new bid sends "New bid" (at most every 30 minutes); Normal does not', async () => {
  const end = '2026-12-02T14:00:00.000Z';
  let bids = 1;
  const owner = (p) => ({ expand: { owner: { email: p + '@example.com', priority: p } } });
  const s = setup(
    ['normal', 'high'].map((p, k) => ({ id: 'r' + k, auction_id: 'x' + k, status: 'running', price: 1000, bids: 1, end_time: end, alert_1h: true, alert_5m: true, ...owner(p) })),
    { pages: () => ({ price: 900 + bids * 100, bids, endTime: end }) }
  );
  await s.jobs.tick();
  bids = 2;
  s.advance(10 * M);
  await s.jobs.tick();
  bids = 3;
  s.advance(10 * M);
  await s.jobs.tick();
  const moves = s.sent.filter((m) => m.subject.startsWith('🔨 New bid'));
  assert.deepEqual(moves.map((m) => m.to), ['high@example.com'], 'one, not two: 30-minute limit');
});

test('ended: one "final price" email when a watched auction ends (Normal and All only)', async () => {
  const end = '2026-12-02T10:00:03.000Z';
  let ended = false;
  const owner = (level) => ({ owner: 'u1', expand: { owner: { email: level + '@example.com', alert_level: level } } });
  const mk = (level) => setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 5000, bids: 9, end_time: end, notified_5m_for: end, alert_5m: true, ...owner(level) }], {
    pages: () => ({ price: ended ? 5200 : 5000, bids: ended ? 10 : 9, endTime: end, status: ended ? 'ended' : 'running' }),
  });
  for (const [level, expected] of [['normal', 1], ['low', 0]]) {
    ended = false;
    const s = mk(level);
    await s.jobs.tick();
    ended = true;
    s.advance(5 * S);
    await s.jobs.tick();
    const finals = s.sent.filter((m) => /^🏁 Ended — /.test(m.subject));
    assert.equal(finals.length, expected, level);
    if (expected) assert.match(finals[0].subject, /^🏁 Ended — ¥5,200 · /);
  }
});

test('long English title: cut to fit, so photos, price and end time still save (v0.7.13)', async () => {
  const stuckErr = 'PocketBase PATCH /api/collections/items/records/x failed: HTTP 400 {"data":{"title_en":{"code":"validation_max_text_constraint"}}}';
  const { jobs, db, advance } = setup(
    [
      { id: 'a', url: 'https://buyee.jp/item/jdirectitems/auction/a1252651333', auction_id: '', status: 'new' },
      { id: 'b', auction_id: 'b1252651334', status: 'error', error: stuckErr },
      { id: 'c', auction_id: 'c1252651335', status: 'error', error: 'Auction not found on Yahoo' },
    ],
    { title: 'Long '.repeat(80), pages: (id) => ({ endTime: '2026-12-03T10:00:00.000Z', imageUrl: 'https://img/' + id + '.jpg', imageUrls: ['https://img/' + id + '.jpg'] }) }
  );
  for (let i = 0; i < 40; i++) { await jobs.tick(); advance(1000); }
  const a = db.items.find((i) => i.id === 'a');
  const b = db.items.find((i) => i.id === 'b');
  const c = db.items.find((i) => i.id === 'c');
  assert.equal(a.status, 'running', JSON.stringify(a));
  assert.deepEqual(a.image_urls, ['https://img/a1252651333.jpg']);
  assert.equal(a.title_en.length, 300);
  assert.equal(b.status, 'running', 'the stuck one is read again');
  assert.equal(b.image_url, 'https://img/b1252651334.jpg');
  assert.equal(c.status, 'error', 'a real Yahoo error stays');
});

test('Yahoo closed the page (HTTP 500) after the end: item ends with the last price, archived once, never read again (v0.7.24)', async () => {
  const kept = [];
  const archive = { record: async (item, o) => kept.push({ id: item.auction_id, price: item.final_price, source: o.source }) };
  const e500 = Object.assign(new Error('Yahoo returned HTTP 500 for x1'), { status: 500 });
  const { jobs, db, reads, logs, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 9100, bids: 83, end_time: '2026-12-02T09:45:00Z', next_check_at: '' }], { pages: { x1: e500 }, archive });
  // v0.7.68: 5 answers over about 1.5 hours before the last price is used, also long after the end.
  for (const wait of [1, 5, 20, 60]) { await jobs.tick(); assert.equal(db.items[0].status, 'running'); advance(wait * M); }
  await jobs.tick();
  assert.equal(db.items[0].status, 'ended');
  assert.equal(db.items[0].final_price, 9100);
  assert.equal(db.items[0].next_check_at, '');
  assert.deepEqual(kept, [{ id: 'x1', price: 9100, source: 'last seen' }]);
  assert.equal(logs.filter((l) => l.ev === 'item.error').length, 4, 'one line per failed try');
  advance(60 * M);
  await jobs.tick();
  assert.equal(reads.length, 5, 'never read again');
});

test('HTTP 500 before the end is still an error and is tried again (v0.7.24)', async () => {
  const e500 = Object.assign(new Error('Yahoo returned HTTP 500 for x1'), { status: 500 });
  const { jobs, db, logs } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 0, end_time: '2026-12-02T12:00:00Z', next_check_at: '' }], { pages: { x1: e500 } });
  await jobs.tick();
  assert.equal(db.items[0].status, 'running');
  assert.equal(logs.filter((l) => l.ev === 'item.error').length, 1);
});

test('a normal end goes into the price archive as "final read" (v0.7.24)', async () => {
  const kept = [];
  const archive = { record: async (item, o) => kept.push({ id: item.auction_id, price: item.final_price, source: o.source }) };
  const { jobs } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 1000, bids: 2, end_time: '2026-12-02T09:59:00Z', next_check_at: '' }], { pages: { x1: { price: 4200, bids: 5, status: 'ended', endTime: '2026-12-02T09:59:00Z' } }, archive });
  await jobs.tick();
  assert.deepEqual(kept, [{ id: 'x1', price: 4200, source: 'final read' }]);
});

test('Japanese 2 lines: made for a new item; old items catch up only far from the end (v0.7.24)', async () => {
  const far = '2026-12-02T20:00:00.000Z', near = '2026-12-02T10:30:00.000Z';
  const { jobs, db } = setup([
    { id: 'r1', url: 'https://buyee.jp/item/jdirectitems/auction/x1252813999', auction_id: '', status: 'new' },
    { id: 'r2', auction_id: 'x2', status: 'running', price: 1000, bids: 0, end_time: near, next_check_at: '', summary_en: 'a\nb' },
  ], { pages: { x1252813999: { endTime: far }, x2: { endTime: near } } });
  await jobs.tick();
  assert.equal(db.items[0].summary_ja, '1行\n2行');
  assert.ok(!db.items[1].summary_ja, 'last 30 min: no extra AI call');
});

test('final price (v0.7.42): after a 500 just after the end, it tries again before saving "last seen"', async () => {
  let fail = true;
  const e500 = () => Object.assign(new Error('Yahoo returned HTTP 500 for x1'), { status: 500 });
  const { jobs, db, advance } = setup([{ id: 'r1', auction_id: 'x1', status: 'running', price: 9100, bids: 83, end_time: '2026-12-02T09:59:00Z', next_check_at: '' }], {
    pages: () => (fail ? e500() : { price: 9800, bids: 85, status: 'ended', endTime: '2026-12-02T09:59:00Z' }),
  });
  await jobs.tick();
  assert.equal(db.items[0].status, 'running', 'not closed yet: try again');
  fail = false;
  advance(2 * M);
  await jobs.tick();
  assert.equal(db.items[0].status, 'ended');
  assert.equal(db.items[0].final_price, 9800, 'the real final price, not the last one seen');
});

test('evening rush (v0.7.42): 20 HTTP 500s in 5 minutes slow the reader down', async () => {
  const e500 = () => Object.assign(new Error('Yahoo returned HTTP 500'), { status: 500 });
  const rows = Array.from({ length: 22 }, (_, k) => ({ id: 'r' + k, auction_id: 'x' + k, status: 'running', price: 1000, bids: 1, end_time: '2026-12-02T20:00:00Z', next_check_at: '' }));
  const { jobs, logs } = setup(rows, { pages: () => e500() });
  await jobs.tick();
  assert.ok(logs.some((l) => l.ev === 'yahoo.slow_down' && /busy/.test(String(l.why))), 'slowed down');
});

test('summaries (v0.7.56): one model call per new item, never repeated; Ollama off = try later, not every read', async () => {
  const end = '2026-12-02T20:00:00.000Z';
  const page = { x1252813999: { endTime: end }, x2: { endTime: end } };
  const ok = setup([{ id: 'r1', url: 'https://buyee.jp/item/jdirectitems/auction/x1252813999', auction_id: '', status: 'new' }], { pages: page });
  await ok.jobs.tick();
  assert.equal(ok.db.items[0].summary_en, 'Line 1\nLine 2');
  assert.equal(ok.db.items[0].summary_ja, '1行\n2行');
  assert.equal(ok.aiCalls.n, 1, 'English and Japanese from one call');
  ok.advance(60 * M);
  for (let k = 0; k < 5; k++) { await ok.jobs.tick(); ok.advance(10 * M); }
  assert.equal(ok.aiCalls.n, 1, 'never again');

  // An old item that was asked before but came back empty: not asked again.
  const old = setup([{ id: 'r2', auction_id: 'x2', status: 'running', price: 1000, bids: 0, end_time: end, next_check_at: '', title_en: 'B', summary_en: '', summary_ja: '', summary_tries: 2 }], { pages: page });
  await old.jobs.tick();
  assert.equal(old.aiCalls.n, 0);

  // Ollama off when the item is new: the item is still set up; asked again after 30 minutes, not every read.
  const off = setup([{ id: 'r3', url: 'https://buyee.jp/item/jdirectitems/auction/x1252813999', auction_id: '', status: 'new' }], { pages: page, aiDown: true });
  await off.jobs.tick();
  assert.equal(off.db.items[0].status, 'running');
  assert.ok(off.logs.some((l) => l.ev === 'ai.error' && l.tool === 'Ollama'));
  const n = off.aiCalls.n;
  off.advance(10 * M);
  await off.jobs.tick();
  assert.equal(off.aiCalls.n, n, 'not within 30 minutes');
});
