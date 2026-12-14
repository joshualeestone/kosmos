'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11089: the first-certificate wait, read from the tunnel's own line (engine/firstcert.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FIRST_CERT_PREFIX, firstCertWait, tryResultWords, inWords } = require('./firstcert');

const SPACED = (n, m) => `this computer has no certificate yet: this computer's certificate was asked for ${n}s ago; asking again in ${m}s`;
const REFUSED = 'this computer has no certificate yet: fetching the certificate this computer was waiting for: fetching the certificate: '
  + 'Kosmos+ refused this computer: the certificate limit clears on its own, in about 5 hours (HTTP 429 on /v1/mac/cert, code cert_limit)';

test('the spacing sentence gives the next ask in plain words', () => {
  const w = firstCertWait(SPACED(120, 480));
  assert.equal(w.nextInSecs, 480);
  assert.equal(w.refusal, null);
  assert.equal(w.words, 'This computer is waiting for its certificate. Kosmos asks for it again on its own in about 8 minutes.');
  // The 4-hour cap reads in hours.
  assert.match(firstCertWait(SPACED(1, 14399)).words, /in about 4 hours\.$/);
});

test('a refusal shows Kosmos+\'s own sentence, never the path or the status', () => {
  const w = firstCertWait(REFUSED);
  assert.equal(w.refusal, 'the certificate limit clears on its own, in about 5 hours');
  assert.equal(w.nextInSecs, null);
  assert.ok(!/HTTP|\/v1\/|cert_limit|refused/.test(w.words), 'tunnel words reached the person: ' + w.words);
  // The older tunnel's device word ("this Mac") and a line with no code read the same.
  assert.equal(firstCertWait(REFUSED.replace('this computer: the', 'this Mac: the').replace(', code cert_limit', '')).refusal, w.refusal);
});

test('any other first-certificate failure is the plain wait; anything else is not a wait', () => {
  const w = firstCertWait('this computer has no certificate yet: fetching the certificate this computer was waiting for: Kosmos+ unreachable for /v1/mac/cert: connection refused');
  assert.equal(w.words, 'This computer is waiting for its certificate. Kosmos asks for it again on its own.');
  // CONTROLS: the shapes the board already shows as themselves.
  for (const other of ['relay refused the tunnel: bad ticket', 'certificate renewal is due: x', '', null, undefined, 42,
    'Kosmos+ refused this computer: this computer is not allowed yet; allow it from your other computer first (HTTP 403 on /v1/mac/relay-ticket, code own_lineage)']) {
    assert.equal(firstCertWait(other), null, 'read as a first-certificate wait: ' + other);
  }
});

test('inWords rounds up to the minute and says hours from 2 hours', () => {
  assert.equal(inWords(1), 'about 1 minute');
  assert.equal(inWords(60), 'about 1 minute');
  assert.equal(inWords(61), 'about 2 minutes');
  assert.equal(inWords(90 * 60), 'about 90 minutes');
  assert.equal(inWords(119 * 60), 'about 119 minutes');
  assert.equal(inWords(120 * 60), 'about 2 hours');
  assert.equal(inWords(4 * 3600), 'about 4 hours');
});

test('a hand try\'s result in plain words', () => {
  assert.equal(tryResultWords(true, null), 'Your certificate is here. This computer connects within two minutes.');
  assert.equal(tryResultWords(false, 'Error: fetching the certificate: Kosmos+ refused this computer: the certificate limit clears on its own, in about 5 hours (HTTP 429 on /v1/mac/cert, code cert_limit)'),
    'Kosmos+ said: the certificate limit clears on its own, in about 5 hours.');
  const UNREACHABLE = 'Kosmos could not reach Kosmos+ just now. Check this computer\'s internet connection, then try again.';
  assert.equal(tryResultWords(false, 'Error: fetching the certificate: Kosmos+ unreachable for /v1/mac/cert: https://login.kosmosplus.com/v1/mac/cert: Connection Failed: Connect error: Connection refused (os error 61)'), UNREACHABLE);
  assert.equal(tryResultWords(false, 'the tunnel program did not answer in time'), UNREACHABLE);
  assert.equal(tryResultWords(false, 'Error: fetching the certificate: Kosmos+ answered 502 for /v1/mac/cert: <html><body>Bad Gateway</body></html>'),
    'Kosmos+ could not answer just now. Try again in a few minutes.');
  assert.equal(tryResultWords(false, 'the tunnel program could not be started: spawn /x/kosmos-tunnel ENOENT'), 'The Kosmos+ connector is not installed on this computer yet.');
  const other = 'This computer could not get its certificate this time. Kosmos keeps asking on its own.';
  assert.equal(tryResultWords(false, 'Error: the Kosmos+ certificate is not for the key this computer just made; set Kosmos up again'), other);
  assert.equal(tryResultWords(false, ''), other);
  // No raw tunnel text reaches the person on any failure that is not Kosmos+'s own refusal sentence.
  for (const raw of ['Error: Kosmos+ unreachable for /v1/mac/cert: x (os error 61)', 'Error: Kosmos+ answered 503 for /v1/mac/cert: <html>', 'Error: something /v1/mac/cert']) {
    assert.ok(!/\/v1\/|<html|os error|HTTP/.test(tryResultWords(false, raw)), 'raw text reached the person: ' + tryResultWords(false, raw));
  }
});

test('COUPLING: the prefix is the one engine/remote-report.js classifies as cert-first-fetch', () => {
  const report = fs.readFileSync(path.join(__dirname, 'remote-report.js'), 'utf8');
  assert.ok(report.includes("['cert-first-fetch', /^" + FIRST_CERT_PREFIX + '/i]'), 'the report and this reader read different prefixes');
});
