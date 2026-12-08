'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert');
const { offer } = require('./personalbackupoffer');

test('off unless KOSMOS_PERSONAL_BACKUP is exactly 1', () => {
  assert.deepStrictEqual(offer({}), { shown: false, price: null, complimentary: false });
  for (const v of ['0', 'true', 'yes', '', '11']) assert.strictEqual(offer({ KOSMOS_PERSONAL_BACKUP: v }).shown, false, v);
  assert.strictEqual(offer({ KOSMOS_PERSONAL_BACKUP: '1' }).shown, true);
  assert.strictEqual(offer({ KOSMOS_PERSONAL_BACKUP: ' 1 ' }).shown, true);
});

test('a price in Stripe shape is passed through; anything else is null', () => {
  const on = (p) => offer({ KOSMOS_PERSONAL_BACKUP: '1', KOSMOS_PERSONAL_BACKUP_PRICE: p }).price;
  assert.strictEqual(on('$5/month'), '$5/month');
  assert.strictEqual(on('€4.99/month'), '€4.99/month');
  assert.strictEqual(on('$50/year'), '$50/year');
  for (const bad of ['', '5', 'free', '$5', '$5 a month', '<b>$5</b>/month', '$5/fortnight']) assert.strictEqual(on(bad), null, bad);
  assert.strictEqual(offer({ KOSMOS_PERSONAL_BACKUP: '1' }).price, null);
});

test('a price is never said while the offer is off', () => {
  assert.strictEqual(offer({ KOSMOS_PERSONAL_BACKUP_PRICE: '$5/month' }).price, null);
});

test('kosmos#7404: no charge only with the offer on, the word exactly 1, and NO price set', () => {
  const o = (env) => offer(Object.assign({ KOSMOS_PERSONAL_BACKUP: '1' }, env)).complimentary;
  assert.strictEqual(o({ KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY: '1' }), true);
  for (const v of ['0', 'true', '', 'yes']) assert.strictEqual(o({ KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY: v }), false, v);
  // A price beside it: a priced offer, never a free one.
  assert.strictEqual(o({ KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY: '1', KOSMOS_PERSONAL_BACKUP_PRICE: '$5/month' }), false);
  // The offer off: nothing.
  assert.strictEqual(offer({ KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY: '1' }).complimentary, false);
});
