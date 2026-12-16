'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#11234: the sign-in notice was told twice for one login on the fleet Mac (12-13 and 12-15) because the provider's
   refresh moved the login's end date 46 ms and the told date was compared exactly. Advisories are built by the real
   loginexpiry.advisoriesFor, as in signinnotice-10251.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const le = require('./loginexpiry');
const sn = require('./signinnotice');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-13T08:16:00.000Z');
const ENDS = 4 * DAY - 60000;   // 3 whole days and a bit: inside the window

function advisories(endsIn) {
  const readCred = () => JSON.stringify({ claudeAiOauth: { refreshTokenExpiresAt: NOW + endsIn, expiresAt: NOW + 3600000 } });
  return le.advisoriesFor({ accounts: [{ ccd: '/x/casey', agents: ['casey'] }], now: NOW, readCred });
}
function bookFile() { return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'signin-11234-')), 'signin-notices.json'); }
function recorder() { const calls = []; return { calls, notify: (ev) => { calls.push(ev.id); return true; } }; }
const service = le.serviceNameFor('/x/casey');
test.beforeEach(() => sn.resetForTests());

test('kosmos#11234: an end date 46 ms off after a restart is the same sign-in: no second notice, and the book keeps the new date', () => {
  const file = bookFile();
  const r = recorder();
  sn.sweepOnce({ advisories: advisories(ENDS), file, now: NOW, notify: r.notify });
  assert.equal(r.calls.length, 1, 'the first approach is told');
  sn.resetForTests();   // a board restart: only the book on disk remembers
  const later = NOW + 2 * DAY;
  sn.sweepOnce({ advisories: advisories(ENDS - 46), file, now: later, notify: r.notify });
  assert.equal(r.calls.length, 1, 'the refresh moved the date 46 ms; the phone is not told again');
  assert.equal(sn.readBook(file)[service].endsAt, NOW + ENDS - 46, 'the book now holds the current exact date');
  assert.equal(sn.readBook(file)[service].toldAt, NOW, 'and still says when it was told');
});

test('kosmos#11234: the same, within one board run with a book that cannot be written', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signin-11234-'));
  const plain = path.join(dir, 'a-file');
  fs.writeFileSync(plain, 'x');
  const file = path.join(plain, 'signin-notices.json');   // under a file: never writable
  const r = recorder();
  sn.sweepOnce({ advisories: advisories(ENDS), file, now: NOW, notify: r.notify });
  sn.sweepOnce({ advisories: advisories(ENDS + 46), file, now: NOW + 60000, notify: r.notify });
  assert.equal(r.calls.length, 1);
});

test('kosmos#11234: small moves that add up past the tolerance are still one sign-in, since each is measured from the latest', () => {
  const file = bookFile();
  const r = recorder();
  const step = sn.SAME_END_MS - 60000;
  for (let i = 0; i < 4; i++) {
    sn.resetForTests();
    sn.sweepOnce({ advisories: advisories(ENDS - i * step), file, now: NOW + i * 60000, notify: r.notify });
  }
  assert.ok(3 * step > sn.SAME_END_MS, 'the fixture really does add up past the tolerance');
  assert.equal(r.calls.length, 1);
});

test('kosmos#11234 control: a date moved by the tolerance or more is a new sign-in and is told again', () => {
  for (const move of [sn.SAME_END_MS, 2 * DAY]) {
    sn.resetForTests();
    const file = bookFile();
    const r = recorder();
    sn.sweepOnce({ advisories: advisories(DAY), file, now: NOW, notify: r.notify });
    sn.resetForTests();
    sn.sweepOnce({ advisories: advisories(DAY + move), file, now: NOW + 60000, notify: r.notify });
    assert.equal(r.calls.length, 2, `a move of ${move} ms is told again`);
    assert.notEqual(r.calls[0], r.calls[1]);
  }
});

test('kosmos#11234 control: one millisecond under the tolerance is still the same sign-in', () => {
  const file = bookFile();
  const r = recorder();
  sn.sweepOnce({ advisories: advisories(DAY), file, now: NOW, notify: r.notify });
  sn.resetForTests();
  sn.sweepOnce({ advisories: advisories(DAY + sn.SAME_END_MS - 1), file, now: NOW + 60000, notify: r.notify });
  assert.equal(r.calls.length, 1);
});
