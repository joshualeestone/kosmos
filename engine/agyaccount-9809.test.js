'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#9809: engine/agyaccount.js, which Google account Antigravity is signed in as.
 *
 *   node --test engine/agyaccount-9809.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const agyaccount = require('./agyaccount');

const jwt = (payload) => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.');
// The two lines agy writes, as recorded 12-03 with the address replaced.
const LOG = (address) => 'I1203 09:45:49.180133       1 server_oauth.go:221] applyAuthResult: email=' + address + ', authMethod=consumer, quotaProject=\n'
  + 'I1203 09:45:49.180163       1 server_oauth.go:226] OAuth: authenticated successfully as ' + address + '\n';

function sandbox() {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agyacct-')), 'antigravity-cli');   // nested, so a sibling file stays in the sandbox
  fs.mkdirSync(path.join(dir, 'log'), { recursive: true });
  agyaccount.setHomeForTests(dir);
  return dir;
}
/* agy names a log for the second its run STARTED (measured: all 43 logs on the mini read cli-YYYYMMDD_HHMMSS.log).
   `started` is that stamp's clock part; `ageMs` is when the file was last WRITTEN, which must not decide the order. */
const logName = (started) => 'cli-20261203_' + started + '.log';
const log = (dir, started, text, ageMs) => {
  const f = path.join(dir, 'log', /\./.test(started) ? started : logName(started));
  fs.writeFileSync(f, text);
  const t = new Date(Date.now() - ageMs);
  fs.utimesSync(f, t, t);
};

test('#9809: nothing readable is null, never a guess (and never another tool\'s accounts file)', () => {
  const dir = sandbox();
  try {
    assert.equal(agyaccount.read(), null, 'CONTROL: an empty agy folder names nobody');
    fs.writeFileSync(path.join(dir, '..', 'google_accounts.json'), JSON.stringify({ active: 'other@example.com' }));
    log(dir, '080000', 'I1203 08:00:00.000000 1 auth.go:157] ChainedAuth: authenticated via keyring (effective: keyring)\n', 1000);
    assert.equal(agyaccount.read(), null, 'a log with no address line named an account');
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809: a test process with no sandbox reads nothing (never the person\'s own agy folder)', () => {
  agyaccount.setHomeForTests(null);
  assert.equal(agyaccount.read(), null);
});

test('#9809: the newest log that names an address answers; older logs do not outvote it', () => {
  const dir = sandbox();
  try {
    log(dir, '080000', LOG('first@example.com'), 60000);
    assert.deepEqual(agyaccount.read(), { email: 'first@example.com', source: 'log' });
    log(dir, '090000', LOG('second@example.com'), 1000);
    assert.equal(agyaccount.read().email, 'second@example.com', 'an older log outvoted the newest');
    // A newer run that wrote no address line (a help run) does not hide the account.
    log(dir, '100000', 'no sign-in lines here\n', 10);
    assert.equal(agyaccount.read().email, 'second@example.com');
    // A file that is not one of agy's logs is not read, whatever it is called.
    log(dir, 'notes.txt', LOG('stray@example.com'), 1);
    log(dir, 'cli-zzz.log', LOG('stray@example.com'), 1);
    assert.equal(agyaccount.read().email, 'second@example.com');
    // Only the newest few are looked at: an address further back than that is not shown.
    for (let i = 0; i < agyaccount.LOGS_READ; i++) log(dir, '11000' + i, 'quiet\n', 5 - i);
    assert.equal(agyaccount.read(), null, 'an address from further back than the newest logs was shown');
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809 review 1: logs are ordered by when the run STARTED, not by when the file was last written', () => {
  const dir = sandbox();
  try {
    // The run that began as the earlier account is still writing (written 1 s ago); the newer run was written a minute ago.
    log(dir, '080000', LOG('left@example.com'), 1000);
    log(dir, '090000', LOG('now@example.com'), 60000);
    assert.equal(agyaccount.read().email, 'now@example.com', 'a still-writing older run named the account just left');
    assert.equal(agyaccount.newestRunSignedIn(), true);
    log(dir, '100000', 'no sign-in lines here\n', 120000);
    assert.equal(agyaccount.newestRunSignedIn(), false, 'the newest-started run did not sign in, and an older one answered');
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809 review 1: a long run that signs in a second time names the LATER address, from the end of its log', () => {
  const dir = sandbox();
  try {
    const filler = 'I1203 09:00:00.000000 1 x.go:1] working\n'.repeat(4000);   // well past the first stretch read
    assert.ok(Buffer.byteLength(filler) > 2 * 64 * 1024, 'CONTROL: the filler is longer than both stretches');
    log(dir, '090000', LOG('left@example.com') + filler + LOG('now@example.com'), 1000);
    assert.equal(agyaccount.read().email, 'now@example.com', 'the hidden sign-in\'s own run still named the account it left');
    log(dir, '090000', LOG('left@example.com') + filler, 1000);
    assert.equal(agyaccount.read().email, 'left@example.com', 'CONTROL: with no later line the first one answers');
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809 review 2: a sign-in line cut where a stretch of the log ends is never shown as a shorter address', () => {
  const dir = sandbox();
  try {
    const STRETCH = 64 * 1024;
    const line = LOG('josh@example.com');
    const len = Buffer.byteLength(line);
    const bytes = (n) => 'x'.repeat(n - 1) + '\n';   // n bytes ending a line
    const big = bytes(1000).repeat(200);            // 200,000 bytes: longer than both stretches
    let whole = 0;   // LOG() is more than one line, so some cuts fall in an earlier line and the address line is whole: null or the full address, never a shorter one
    for (let k = 1; k < len; k++) {
      // The first stretch ends k bytes into the line.
      log(dir, '090000', bytes(STRETCH - k) + line + big, 1000);
      let got = agyaccount.read();
      assert.ok(got === null || got.email === 'josh@example.com', 'cut ' + k + ' bytes in at the first stretch\'s end showed ' + JSON.stringify(got));
      // The last stretch begins k bytes into the line.
      log(dir, '090000', big + line + bytes(STRETCH - (len - k)), 1000);
      got = agyaccount.read();
      assert.ok(got === null || got.email === 'josh@example.com', 'cut ' + k + ' bytes in at the last stretch\'s start showed ' + JSON.stringify(got));
      whole += 1;
    }
    assert.ok(whole > 40, 'CONTROL: the line was slid across both edges byte by byte');
    // CONTROLS: a whole line just inside either stretch is read.
    log(dir, '090000', bytes(STRETCH - len) + line + big, 1000);
    assert.equal(agyaccount.read().email, 'josh@example.com', 'a line ending exactly at the first stretch\'s end was dropped');
    log(dir, '090000', big + line + bytes(STRETCH - len), 1000);
    assert.equal(agyaccount.read().email, 'josh@example.com', 'a line beginning exactly at the last stretch\'s start was dropped');
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809 review 3: a file both stretches cover is read whole; a last line still being written is not shown', () => {
  const dir = sandbox();
  try {
    const STRETCH = 64 * 1024;
    const line = LOG('josh@example.com');
    const bytes = (n) => 'x'.repeat(n - 1) + '\n';
    // 70 KB, the sign-in line across byte 65536: every byte is in hand, so it is read.
    log(dir, '090000', bytes(STRETCH - (Buffer.byteLength(line) - 10)) + line + bytes(4000), 1000);   // the cut falls 10 bytes before the address line's end
    assert.equal(agyaccount.read().email, 'josh@example.com', 'a line across the first stretch\'s end of a small file was lost');
    assert.equal(agyaccount.newestRunSignedIn(), true);
    // A last line with no line end yet: agy may still be writing the address.
    log(dir, '090000', bytes(100) + line.replace(/\n$/, '').slice(0, -1), 1000);
    assert.equal(agyaccount.read(), null, 'an address still being written was shown as a shorter one');
    log(dir, '090000', bytes(100) + line, 1000);
    assert.equal(agyaccount.read().email, 'josh@example.com', 'CONTROL: the finished line is read');
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809 review 7: after a sign-out Kosmos saw, the logs from before it name nobody; a run started later names the account again', () => {
  const dir = sandbox();
  try {
    log(dir, '080000', LOG('left@example.com'), 60000);
    log(dir, '090000', LOG('left@example.com'), 1000);   // the hidden sign-in's own run, begun as the account being left
    assert.equal(agyaccount.read().email, 'left@example.com', 'CONTROL: before the sign-out the row names it');
    assert.equal(agyaccount.newestRunSignedIn(), true);
    agyaccount.noteSignedOut();
    assert.equal(agyaccount.read(), null, 'the row still named the account that was just left');
    assert.equal(agyaccount.newestRunSignedIn(), false, 'a usage run would start on a signed-out agy');
    // Even if agy writes the new account into that same log, it is a later run that speaks (the confirming check).
    log(dir, '090000', LOG('left@example.com') + LOG('now@example.com'), 1);
    assert.equal(agyaccount.read(), null);
    log(dir, '093000', LOG('now@example.com'), 1);
    assert.deepEqual(agyaccount.read(), { email: 'now@example.com', source: 'log' });
    assert.equal(agyaccount.newestRunSignedIn(), true);
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809: a run that signs in again names the later address; a line that is not an address is not shown', () => {
  assert.equal(agyaccount.fromLog(LOG('one@example.com') + LOG('two@example.com')), 'two@example.com');
  assert.equal(agyaccount.fromLog('OAuth: authenticated successfully as <script>\n'), null);
  assert.equal(agyaccount.fromLog('OAuth: authenticated successfully as nobody\n'), null);
  assert.equal(agyaccount.fromLog('said OAuth: authenticated successfully as a@example.com and more\n'), null, 'the address must end the line, as agy writes it');
});

test('#9809: the fallback token file, when agy wrote one, outranks the log', () => {
  const dir = sandbox();
  try {
    log(dir, '080000', LOG('log@example.com'), 1000);
    fs.writeFileSync(path.join(dir, 'antigravity-oauth-token'), JSON.stringify({ auth_method: 'consumer', token: {}, id_token: jwt({ email: 'token@example.com', iat: 1 }) }));
    assert.deepEqual(agyaccount.read(), { email: 'token@example.com', source: 'token' });
    // A token file that names nobody (no id_token, bad JSON, a payload without an address) falls through to the log.
    for (const text of ['{', JSON.stringify({ token: {} }), JSON.stringify({ id_token: 'a.b' }), JSON.stringify({ id_token: jwt({ sub: '1' }) }), JSON.stringify({ id_token: jwt({ email: 'not an address' }) })]) {
      fs.writeFileSync(path.join(dir, 'antigravity-oauth-token'), text);
      assert.deepEqual(agyaccount.read(), { email: 'log@example.com', source: 'log' }, text);
    }
  } finally { agyaccount.setHomeForTests(null); }
});

test('#9809: newestRunSignedIn asks agy\'s newest log only; an older signed-in run does not answer for it', () => {
  const dir = sandbox();
  try {
    assert.equal(agyaccount.newestRunSignedIn(), false, 'CONTROL: no logs, no sign of a sign-in');
    log(dir, '080000', LOG('first@example.com'), 60000);
    assert.equal(agyaccount.newestRunSignedIn(), true);
    log(dir, '090000', 'I1203 09:53:15.768535       1 printmode.go:410] Print mode: not authenticated, trying silent auth\n', 1000);
    assert.equal(agyaccount.newestRunSignedIn(), false, 'an older signed-in run answered for a newer one that did not sign in');
    assert.equal(agyaccount.read().email, 'first@example.com', 'CONTROL: read() still looks further back, for the row\'s address');
    log(dir, 'notes.txt', LOG('stray@example.com'), 1);
    assert.equal(agyaccount.newestRunSignedIn(), false, 'a file that is not one of agy\'s logs answered');
  } finally { agyaccount.setHomeForTests(null); }
  assert.equal(agyaccount.newestRunSignedIn(), false, 'a test process with no sandbox read the person\'s own agy folder');
});
