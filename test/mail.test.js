'use strict';
// Search keywords for the price archive (v0.7.36).
const test = require('node:test');
const assert = require('node:assert');
const { buildEmail } = require('../node-red/data/lib/mail');

test('searchKeyword: brand + model to search the same product again (v0.7.36)', () => {
  const { searchKeyword, productName } = require('../node-red/data/lib/mail');
  assert.equal(searchKeyword('Immediate Sale: YAMAHA GB-100 Made in Japan Bass Equalizer (EQ)'), 'YAMAHA GB-100');
  assert.equal(searchKeyword('Roland GO-KEYS 3 Keyboard, 61-Key Musical Instrument'), 'Roland GO-KEYS 3');
  assert.equal(searchKeyword('[In Good Condition] Panasonic RQ-SX20 STEREO CASSETTE PLAYER'), 'Panasonic RQ-SX20');
  assert.equal(searchKeyword('BOSS MT-2 / DIEZEL TWIN DRIVE MOD'), 'BOSS MT-2');
  assert.equal(searchKeyword('Shipping Information: ROLAND Synthesizer Module Keyboard—Used'), 'ROLAND Synthesizer Module');
  assert.ok(productName(']').length === 0 || productName(']') !== ']');
});

test('Buyee rate (v0.7.43): market rate plus the markup; every email with baht says which rate', () => {
  const { buyeeRate, rateLine } = require('../node-red/data/lib/mail');
  assert.ok(Math.abs(buyeeRate(0.2115, 5.8) - 0.22377) < 1e-4, 'close to what Buyee showed on 4 Dec (฿0.22383)');
  assert.equal(buyeeRate(0.2, 0), 0.2);
  assert.equal(buyeeRate(null, 5.8), null);
  assert.equal(rateLine(null), '');
  const item = { auction_id: 'x123', title_en: 'Seiko 5', price: 10000, bids: 3, end_time: new Date(Date.now() + 3600e3).toISOString() };
  assert.match(buildEmail('1h', item, { rate: 0.2238 }).html, /Baht at Buyee’s rate, about ¥1 = ฿0\.2238/);
  assert.doesNotMatch(buildEmail('1h', item, {}).html, /Buyee’s rate/);
});
