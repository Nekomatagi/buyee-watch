'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lib = path.join(__dirname, '..', 'node-red', 'data', 'lib');
const yahoo = require(path.join(lib, 'yahoo'));
const alerts = require(path.join(lib, 'alerts'));
const mail = require(path.join(lib, 'mail'));
const ai = require(path.join(lib, 'ai'));

const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'yahoo-item-open.html'), 'utf8');
const BEFORE_END = new Date('2026-12-01T03:00:00Z');

test('parseAuctionId: Buyee, Yahoo, bare ID', () => {
  assert.equal(yahoo.parseAuctionId('https://buyee.jp/item/jdirectitems/auction/g1253955208'), 'g1253955208');
  assert.equal(yahoo.parseAuctionId('https://buyee.jp/item/jdirectitems/auction/g1253955208?lang=en'), 'g1253955208');
  assert.equal(yahoo.parseAuctionId('https://auctions.yahoo.co.jp/jp/auction/x1252813999'), 'x1252813999');
  assert.equal(yahoo.parseAuctionId('https://page.auctions.yahoo.co.jp/jp/auction/x1252813999'), 'x1252813999');
  assert.equal(yahoo.parseAuctionId(' x1252813999 '), 'x1252813999');
  assert.equal(yahoo.parseAuctionId('1252679582'), '1252679582');
  assert.equal(yahoo.parseAuctionId('https://buyee.jp/item/jdirectitems/auction/1252679582'), '1252679582');
});

test('parseAuctionId: rejects Mercari and junk', () => {
  assert.throws(() => yahoo.parseAuctionId('https://buyee.jp/mercari/item/m123456789'), /Mercari/);
  assert.throws(() => yahoo.parseAuctionId('hello'), /Not a link/);
  assert.throws(() => yahoo.parseAuctionId('https://example.com/auction/x1252813999'), /Not a Yahoo/);
});

test('parseItemHtml: reads the real page data', () => {
  const it = yahoo.parseItemHtml(html, BEFORE_END);
  assert.equal(it.auctionId, 'x1252813999');
  assert.equal(it.price, 2400);
  assert.equal(it.bids, 12);
  assert.equal(it.startPrice, 1);
  assert.equal(it.endTime, '2026-12-02T13:30:45.000Z'); // 22:30:45 JST
  assert.equal(it.status, 'running');
  assert.equal(it.autoExtend, true);
  assert.equal(it.title, '1円～動作確認済み セイコー 自動巻き CDPー１７');
  assert.match(it.imageUrl, /^https:\/\/auctions\.c\.yimg\.jp\//);
  assert.match(it.description, /動作確認済み & 日差あり/);
  assert.doesNotMatch(it.description, /<|&nbsp;/);
});

test('parseItemHtml: past end time counts as ended', () => {
  const it = yahoo.parseItemHtml(html, new Date('2026-12-03T00:00:00Z'));
  assert.equal(it.status, 'ended');
});

test('parseItemHtml: clear error when the page changes', () => {
  assert.throws(() => yahoo.parseItemHtml('<html></html>'), /Page format changed/);
});

test('fetchItem: 404 means removed', async () => {
  const r = await yahoo.fetchItem('x1252813999', { fetchImpl: async () => ({ status: 404, ok: false }) });
  assert.equal(r.removed, true);
});

// ---- alerts ----
const END = '2026-12-02T13:30:00.000Z';
const at = (minBefore) => new Date(new Date(END).getTime() - minBefore * 60000);
const base = { status: 'running', end_time: END, alert_1h: true, alert_5m: true, notified_1h_for: '', notified_5m_for: '' };
const freshAt = (end = END) => ({ status: 'running', endTime: end });

test('alerts: nothing 2 hours before', () => {
  assert.equal(alerts.needsCheck(base, at(120)), false);
  assert.deepEqual(alerts.decideEmails(base, freshAt(), at(120)), []);
});

test('alerts: 1-hour email once', () => {
  assert.equal(alerts.needsCheck(base, at(59)), true);
  assert.deepEqual(alerts.decideEmails(base, freshAt(), at(59)), ['1h']);
  const after = { ...base, notified_1h_for: END };
  assert.equal(alerts.needsCheck(after, at(40)), false);
  assert.deepEqual(alerts.decideEmails(after, freshAt(), at(40)), []);
});

test('alerts: 5-minute email once', () => {
  const s = { ...base, notified_1h_for: END };
  assert.deepEqual(alerts.decideEmails(s, freshAt(), at(4.5)), ['5m']);
  const after = { ...s, notified_5m_for: END };
  assert.deepEqual(alerts.decideEmails(after, freshAt(), at(3)), []);
});

test('alerts: auto-extend sends "extended", capped at 3', () => {
  const after = { ...base, notified_1h_for: END, notified_5m_for: END, extension_emails: 0 };
  const newEnd = new Date(new Date(END).getTime() + 5 * 60000).toISOString();
  // 1 minute after the old end, the auction now ends in 4 minutes
  assert.deepEqual(alerts.decideEmails(after, freshAt(newEnd), at(-1)), ['extended']);
  assert.deepEqual(alerts.decideEmails({ ...after, extension_emails: 3 }, freshAt(newEnd), at(-1)), []);
});

test('alerts: switched off means no email', () => {
  const off = { ...base, alert_1h: false, alert_5m: false };
  assert.deepEqual(alerts.decideEmails(off, freshAt(), at(59)), []);
  assert.deepEqual(alerts.decideEmails(off, freshAt(), at(4)), []);
});

test('alerts: ended item sends nothing', () => {
  assert.deepEqual(alerts.decideEmails(base, { status: 'ended', endTime: END }, at(1)), []);
});

test('isJump: needs +30% and at least ¥1,000', () => {
  assert.equal(alerts.isJump(1, 500), false); // 1-yen auction noise
  assert.equal(alerts.isJump(3000, 4000), true);
  assert.equal(alerts.isJump(3000, 3800), false); // +27%
  assert.equal(alerts.isJump(0, 5000), false);
});

// ---- email ----
test('buildEmail: short subject with the facts, Thai + Japan time, Buyee link, escaping', () => {
  const e = mail.buildEmail(
    '5m',
    { auction_id: 'x1252813999', title_en: 'Seiko <auto>', price: 3200, bids: 14, end_time: '2026-12-02T13:30:45.000Z' },
    { rate: 0.215, now: Date.parse('2026-12-02T13:25:45.000Z') }
  );
  assert.equal(e.subject, '⏰ 5 min left — ¥3,200 · Seiko <auto>');
  assert.equal(e.preheader, '฿688 now · ends 20:30');
  assert.match(e.html, /Seiko &lt;auto&gt;/);
  assert.match(e.html, /22:30&nbsp;<span title="Japan time"/); // Thai and Japan time with tiny flags (v0.7.21)
  assert.match(e.html, /Ends in 5 min · 20:30&nbsp;<span title="Thai time"/);
  assert.match(e.html, /buyee\.jp\/item\/jdirectitems\/auction\/x1252813999/);
  assert.doesNotMatch(e.html, /No bids yet/);
  assert.doesNotMatch(e.html, /Pause alerts/); // no link given
});

test('buildEmail: no bids comes first; "Line 1:" labels removed; pause link; long titles shortened', () => {
  const e = mail.buildEmail(
    '5m',
    { auction_id: 'x1', title_en: 'Senshin / Credit Union / Kumi-chan / Girl / Tree Stump / Piggy Bank / Soft Vinyl', price: 3000, bids: 0, end_time: '2026-12-02T07:36:00.000Z', summary_en: 'Line 1: A vintage doll.\nLine 2: No returns.' },
    { rate: 0.2116, stopUrl: 'http://127.0.0.1:1880/alerts/item?i=abc&a=off&s=1', now: Date.parse('2026-12-02T07:31:00.000Z') }
  );
  assert.equal(e.subject, '⏰ 5 min left — No bids · ¥3,000 · Senshin / Credit Union / Kumi-chan / Girl…');
  assert.ok(e.html.indexOf('No bids yet · you could win it at ¥3,000 (฿635)') < e.html.indexOf('Open on Buyee'));
  assert.match(e.html, />A vintage doll\.</);
  assert.doesNotMatch(e.html, /Line 1/);
  assert.match(e.html, /Pause alerts until it ends/);
  assert.match(e.html, /alerts\/item\?i=abc&amp;a=off/);
});

test('cleanSummary: drops "Line 1:" labels from the AI', () => {
  assert.equal(ai.cleanSummary('Line 1: A doll.\nLine 2: No returns.'), 'A doll.\nNo returns.');
});

test('buildRaw: valid base64url MIME with UTF-8 subject', () => {
  const raw = mail.buildRaw({ to: 'me@example.com', subject: '⏰ テスト', html: '<p>hi</p>' });
  assert.doesNotMatch(raw, /[+/=]/);
  const mime = Buffer.from(raw, 'base64url').toString('utf8');
  assert.match(mime, /To: me@example.com/);
  assert.match(mime, /Subject: =\?UTF-8\?B\?/);
});

test('cleanSummary: keeps 2 lines, drops bullets and <think>', () => {
  assert.equal(ai.cleanSummary('<think>x</think>\n- Seiko watch, works.\n- Scratches.\n- extra'), 'Seiko watch, works.\nScratches.');
});

test('parseItemHtml: keeps photo links only (no download)', () => {
  const it = yahoo.parseItemHtml(html, BEFORE_END);
  assert.equal(it.imageUrls.length, 1);
  assert.match(it.imageUrls[0], /^https:\/\/auctions\.c\.yimg\.jp\//);
});

test('buildEmail: shows every photo as a linked thumbnail', () => {
  const e = mail.buildEmail('1h', {
    auction_id: 'x1', title_en: 't', price: 1000, bids: 1, end_time: '2026-12-02T13:30:45.000Z',
    image_urls: ['https://a.example/1.jpg', 'https://a.example/2.jpg', 'https://a.example/3.jpg'],
  });
  assert.equal((e.html.match(/<img /g) || []).length, 3);
  assert.match(e.html, /<a href="https:\/\/a\.example\/2\.jpg"><img src="https:\/\/a\.example\/2\.jpg"/);
});

test('buildRaw: From is "Buyee Watch" at the server Gmail, To is the owner', () => {
  const mime = Buffer.from(mail.buildRaw({ from: 'server@gmail.com', to: 'buyer@example.com', subject: 's', html: 'h' }), 'base64url').toString('utf8');
  assert.match(mime, /From: Buyee Watch <server@gmail\.com>/);
  assert.match(mime, /To: buyer@example.com/);
});

// Real case from 1 Dec 2026 (Canon IXY t1253779886): after each auto-extend the old rule
// sent "1 hour left" again with ~8 minutes left (7 emails for one item).
test('alerts: auto-extend never repeats the "1 hour left" email', () => {
  const t = new Date('2026-12-01T12:23:00Z');
  const oldEnd = '2026-12-01T12:25:18.000Z';
  const newEnd = '2026-12-01T12:30:18.000Z'; // +5 min after a late bid
  const item = { status: 'running', end_time: newEnd, alert_1h: true, alert_5m: true, notified_1h_for: '2026-12-01T12:25:18.000Z', notified_5m_for: oldEnd, extension_emails: 0 };
  // 7 minutes left after the extension: nothing to send
  assert.deepEqual(alerts.decideEmails(item, { status: 'running', endTime: newEnd }, t), []);
  // 4 minutes left: one "extended" email
  assert.deepEqual(alerts.decideEmails(item, { status: 'running', endTime: newEnd }, new Date('2026-12-01T12:26:18Z')), ['extended']);
});

test('alerts: "1 hour left" still sent once for a new item', () => {
  const end = '2026-12-01T13:05:39.000Z';
  const item = { status: 'running', end_time: end, alert_1h: true, alert_5m: true, notified_1h_for: '', notified_5m_for: '' };
  assert.deepEqual(alerts.decideEmails(item, { status: 'running', endTime: end }, new Date('2026-12-01T12:06:00Z')), ['1h']);
});

test('buildEmail: seller stars are taken out of the title (v0.7.13)', () => {
  const e = mail.buildEmail('5m', { auction_id: 'x1', title_en: '★☆Tested and Working: Canon IXY3 (PC173) Compact Digital Camera #32985☆★', price: 2400, bids: 3, end_time: new Date(Date.now() + 5 * 60e3).toISOString(), status: 'running' }, { rate: 0.2124 });
  assert.equal(e.subject, '⏰ 5 min left — ¥2,400 · Canon IXY3 Compact Digital Camera #32985');
  assert.doesNotMatch(e.html, /[★☆]/);
});

test('alerts: "15 minutes left" (v0.7.15) is on Normal and All, not Low; once; never after the 5-minute email', () => {
  const end = '2026-12-02T11:15:00.000Z';
  const item = { status: 'running', end_time: end, alert_1h: true, alert_5m: true, notified_1h_for: end, notified_5m_for: '', notified_15m_for: '' };
  const at = (hm) => new Date('2026-12-02T' + hm + ':00Z');
  assert.deepEqual(alerts.decideEmails(item, { status: 'running', endTime: end }, at('11:00')), ['15m']);
  assert.deepEqual(alerts.decideEmails(item, { status: 'running', endTime: end }, at('10:59')), [], '16 min left: not yet');
  assert.deepEqual(alerts.decideEmails({ ...item, notified_15m_for: end }, { status: 'running', endTime: end }, at('11:05')), [], 'sent once');
  assert.deepEqual(alerts.decideEmails({ ...item, notified_15m_for: end }, { status: 'running', endTime: end }, at('11:11')), ['5m'], 'then 5 minutes');
  // Extended back to 8 minutes after the 5-minute email: no late "15 minutes" email.
  const later = '2026-12-02T11:20:00.000Z';
  assert.deepEqual(alerts.decideEmails({ ...item, notified_5m_for: end }, { status: 'running', endTime: later }, at('11:12')), []);
  assert.equal(alerts.allows('normal', '15m'), false, 'Normal: 5 minutes only (v0.7.21)');
  assert.equal(alerts.allows('high', '15m'), true);
  assert.equal(alerts.needsCheck(item, at('11:01')), true);
});

test('15 minutes email: subject and level line', () => {
  const e = mail.buildEmail('15m', { auction_id: 'x1', title_en: 'Canon IXY 200 red compact camera', price: 12400, bids: 23, end_time: new Date(Date.now() + 15 * 60e3).toISOString(), status: 'running' }, { rate: 0.2124, level: 'high' });
  assert.equal(e.subject, '⏰ 15 min left — ¥12,400 · Canon IXY 200 red compact camera');
  assert.match(e.html, /Ends in 15 min/);
  assert.match(e.html, /High: every movement/);
});

test('final price email for 0 bids says "Not sold" (v0.7.19)', () => {
  const e = mail.buildEmail('ended', { auction_id: 'x1', title_en: 'Tora-san piggy bank', price: 1000, final_price: 1000, bids: 0, end_time: new Date().toISOString(), status: 'ended' }, { rate: 0.2124 });
  assert.equal(e.subject, '🏁 Ended — Not sold · ¥1,000 · Tora-san piggy bank');
  assert.equal(e.preheader, 'Not sold: nobody bid · it may be listed again');
  assert.match(e.html, /Not sold · no bids/);
});

test('titles: "**" decorations go too (v0.7.21)', () => {
  assert.equal(mail.cleanTitle('** Nintendo 3DS LL with AC Adapter **'), 'Nintendo 3DS LL with AC Adapter');
  assert.equal(mail.cleanTitle('Size 2*3 box'), 'Size 2*3 box');
});

test('product name first in subjects (v0.7.23): no seller codes, tags or "Starting at 1 yen"', () => {
  const cases = [
    ['Starting at 1 yen [New Batteries, Calendar Pre-set] SEIKO 8F56-0040 Perpetual Calendar GMT Titanium White Dial', 'SEIKO 8F56-0040 Perpetual Calendar GMT Titanium White Dial'],
    ['HH11 [Starting at 1 yen! Please read the description carefully. No in-person pickup.] Canon IXY 650 Compact Digital Camera, Silver', 'Canon IXY 650 Compact Digital Camera, Silver'],
    ['K-11292SS [Starting at 1 yen] Pentax PENTAX Q10 Red Mirrorless Camera with Lens', 'Pentax Q10 Red Mirrorless Camera with Lens'],
    ['[Power Tested] Canon IXY 200 Red Compact Digital Camera Starting at 1 Yen [YE239-H.YU]', 'Canon IXY 200 Red Compact Digital Camera'],
    ['SN1107: 60 Game Boy Games - Bundle Sale', '60 Game Boy Games - Bundle Sale'],
    ['OLYMPUS E-M10 II Olympus Mirrorless Camera', 'OLYMPUS E-M10 II Olympus Mirrorless Camera'],
    ['Showa Retro Sanrio Kiki & Lala Drawer Storage', 'Showa Retro Sanrio Kiki & Lala Drawer Storage'],
  ];
  for (const [title, name] of cases) assert.equal(mail.productName(title), name);
  const e = mail.buildEmail('5m', { auction_id: 'x1', title_en: cases[0][0], price: 12500, bids: 9, end_time: new Date(Date.now() + 5 * 60e3).toISOString(), status: 'running' }, {});
  assert.match(e.subject, /^⏰ 5 min left — ¥12,500 · SEIKO 8F56-0040 /);
});

test('Ollama (v0.7.56): ONE call gives English and Japanese; the listing is cleaned and seller facts written out', async () => {
  const ai = require('../node-red/data/lib/ai');
  const L = require('./fixtures/listings.json');
  const seiko = ai.listingText(L[7]);
  assert.match(seiko, /Seller facts: does not work; no returns/, '不動 = does not work');
  assert.doesNotMatch(seiko, /代引き手数料/, 'payment talk is dropped');
  const gb = ai.listingText(L[1]);
  assert.match(gb, /Seller facts: not tested; sold as junk/);
  assert.doesNotMatch(gb, /クリックポスト|240円/, 'shipping table is dropped');
  assert.ok(ai.listingText(L[0]).length < 700, 'short: only about the item');
  const bodies = [];
  const answer = { en1: 'Seiko Chronos watch; does not work.', en2: 'Scratches; no returns.', ja1: 'セイコーの腕時計。動きません。', ja2: '傷あり、返品不可。' };
  const fetchImpl = async (u, o) => (bodies.push({ u, b: JSON.parse(o.body) }), { ok: true, json: async () => ({ message: { content: JSON.stringify(answer) } }) });
  const out = await ai.summarizeBoth(L[7], { url: 'http://o', model: 'm', fetchImpl });
  assert.deepEqual(out, {
    en: 'Seiko Chronos watch; does not work.\nScratches; no returns. [does not work · no returns]',
    ja: 'セイコーの腕時計。動きません。\n傷あり、返品不可。 [不動 · 返品不可]',
  }, 'seller facts as tags at the end, from keywords');
  assert.equal(bodies.length, 1, 'one call');
  assert.equal(bodies[0].u, 'http://o/api/chat');
  assert.equal(bodies[0].b.options.temperature, 0);
  assert.deepEqual(bodies[0].b.format.required, ['en1', 'en2', 'ja1', 'ja2']);
  assert.equal(bodies[0].b.messages[2].role, 'assistant', 'a worked example first');
  // Wrong language: that part stays empty, and nobody asks again.
  const bad = async () => ({ ok: true, json: async () => ({ message: { content: JSON.stringify({ ...answer, en1: '腕時計です。' }) } }) });
  assert.equal((await ai.summarizeBoth(L[7], { url: 'http://o', model: 'm', fetchImpl: bad })).en, '[does not work · no returns]', 'wrong language: only the tags');
  assert.equal(ai.withTags('A doll.', []), 'A doll.', 'no facts: no brackets');
  await assert.rejects(ai.summarizeBoth(L[7], { url: 'http://o', model: 'm', fetchImpl: async () => ({ ok: false, status: 500 }) }), /Ollama HTTP 500/);
});
