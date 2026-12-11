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
   latch, and no certificate. It counts as set up, so the board starts its tunnel, which fetches the certificate. */
test('#10710: the identity and the hosted latch is set up: the latch stands in for the certificate files', () => {
  const { HOSTED_FILE } = require('./enrolment');
  assert.equal(HOSTED_FILE, 'hosted');
  assert.equal(HOSTED_FILE, require('./cloudmachine').LATCH, 'the same file engine/cloudmachine.js reads');
  const linux = { platform: 'linux' };
  assert.deepEqual(missingFor(having('mac_id', 'address', 'hosted'), linux), []);
  assert.equal(enrolledBy(having('mac_id', 'address', 'hosted'), linux), true);
  assert.equal(enrolledBy(having('mac_id', 'address', 'hosted', 'tls.crt', 'tls.key'), linux), true, 'with its certificate too');
  for (const platform of ['darwin', 'win32']) assert.equal(enrolledBy(having('mac_id', 'address', 'hosted'), { platform }), false, 'control: not on ' + platform);
});

test('#10710: the hosted latch never stands in for the identity; control: neither latch nor certificate is not set up', () => {
  const linux = { platform: 'linux' };
  assert.deepEqual(missingFor(having('hosted', 'tls.crt', 'tls.key'), linux), ['mac_id', 'address']);
  assert.deepEqual(missingFor(having('mac_id', 'hosted'), linux), ['address']);
  assert.equal(enrolledBy(having('hosted'), linux), false);
  assert.equal(enrolledBy(having('mac_id', 'address')), false, 'control');
});
