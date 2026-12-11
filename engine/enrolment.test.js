'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#4737: engine/enrolment.js, the one rule for "this computer's Kosmos+ folder is set up". */
const test = require('node:test');
const assert = require('node:assert/strict');
const { missingFor, enrolledBy, HELD_FILE } = require('./enrolment');

const having = (...names) => (f) => names.includes(f);

test('the identity and the certificate is set up', () => {
  assert.equal(enrolledBy(having('mac_id', 'address', 'tls.crt', 'tls.key')), true);
});

test('the identity and the held mark is set up: the mark stands in for the certificate files', () => {
  assert.equal(HELD_FILE, 'held', 'the file name is kosmos-relay\'s (crates/tunnel/src/setup.rs): change both together');
  assert.deepEqual(missingFor(having('mac_id', 'address', 'held')), []);
  assert.equal(enrolledBy(having('mac_id', 'address', 'held')), true);
});

test('control: the identity with no certificate and no mark is not set up, and names both certificate files', () => {
  assert.deepEqual(missingFor(having('mac_id', 'address')), ['tls.crt', 'tls.key']);
  assert.equal(enrolledBy(having('mac_id', 'address')), false);
});

test('the mark never stands in for the identity', () => {
  assert.deepEqual(missingFor(having('held', 'tls.crt', 'tls.key')), ['mac_id', 'address']);
  assert.deepEqual(missingFor(having('mac_id', 'held')), ['address']);
  assert.equal(enrolledBy(having('held')), false);
});

/* kosmos#10710: a Kosmos Cloud box whose one certificate request failed at its join has its identity and the `hosted`
   latch, and no certificate. With the caller's latch answer (engine/cloudmachine.js latchCoversIdentity) it counts as
   set up, so the board starts its tunnel, which fetches the certificate. */
test('#10710: with hosted true, the identity alone is set up; with it false (the default), it is not', () => {
  const { HOSTED_FILE } = require('./enrolment');
  assert.equal(HOSTED_FILE, require('./cloudmachine').LATCH, 'the same file engine/cloudmachine.js reads');
  assert.deepEqual(missingFor(having('mac_id', 'address'), { hosted: true }), []);
  assert.equal(enrolledBy(having('mac_id', 'address'), { hosted: true }), true);
  assert.equal(enrolledBy(having('mac_id', 'address', 'hosted')), false, 'control: the file alone, without the caller\'s answer, is not enough');
  assert.equal(enrolledBy(having('mac_id', 'address'), { hosted: false }), false, 'control');
});

test('#10710: hosted never stands in for the identity', () => {
  assert.deepEqual(missingFor(having('tls.crt', 'tls.key'), { hosted: true }), ['mac_id', 'address']);
  assert.deepEqual(missingFor(having('mac_id'), { hosted: true }), ['address']);
  assert.equal(enrolledBy(having(), { hosted: true }), false);
});
