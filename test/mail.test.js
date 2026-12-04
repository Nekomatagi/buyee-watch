'use strict';
// Search keywords for the price archive (v0.7.36).
const test = require('node:test');
const assert = require('node:assert');

test('searchKeyword: brand + model to search the same product again (v0.7.36)', () => {
  const { searchKeyword, productName } = require('../node-red/data/lib/mail');
  assert.equal(searchKeyword('Immediate Sale: YAMAHA GB-100 Made in Japan Bass Equalizer (EQ)'), 'YAMAHA GB-100');
  assert.equal(searchKeyword('Roland GO-KEYS 3 Keyboard, 61-Key Musical Instrument'), 'Roland GO-KEYS 3');
  assert.equal(searchKeyword('[In Good Condition] Panasonic RQ-SX20 STEREO CASSETTE PLAYER'), 'Panasonic RQ-SX20');
  assert.equal(searchKeyword('BOSS MT-2 / DIEZEL TWIN DRIVE MOD'), 'BOSS MT-2');
  assert.equal(searchKeyword('Shipping Information: ROLAND Synthesizer Module Keyboard—Used'), 'ROLAND Synthesizer Module');
  assert.ok(productName(']').length === 0 || productName(']') !== ']');
});
