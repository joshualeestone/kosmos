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
const log = (dir, name, text, ageMs) => {
  const f = path.join(dir, 'log', name);
  fs.writeFileSync(f, text);
  const t = new Date(Date.now() - ageMs);
  fs.utimesSync(f, t, t);
};

test('#9809: nothing readable is null, never a guess (and never another tool\'s accounts file)', () => {
  const dir = sandbox();
  try {
    assert.equal(agyaccount.read(), null, 'CONTROL: an empty agy folder names nobody');
    fs.writeFileSync(path.join(dir, '..', 'google_accounts.json'), JSON.stringify({ active: 'other@example.com' }));
    log(dir, 'cli-1.log', 'I1203 08:00:00.000000 1 auth.go:157] ChainedAuth: authenticated via keyring (effective: keyring)\n', 1000);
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
    log(dir, 'cli-old.log', LOG('first@example.com'), 60000);
    assert.deepEqual(agyaccount.read(), { email: 'first@example.com', source: 'log' });
    log(dir, 'cli-new.log', LOG('second@example.com'), 1000);
    assert.equal(agyaccount.read().email, 'second@example.com', 'an older log outvoted the newest');
    // A newer run that wrote no address line (a help run) does not hide the account.
    log(dir, 'cli-newest.log', 'no sign-in lines here\n', 10);
    assert.equal(agyaccount.read().email, 'second@example.com');
    // A file that is not one of agy's logs is not read.
    log(dir, 'notes.txt', LOG('stray@example.com'), 1);
    assert.equal(agyaccount.read().email, 'second@example.com');
    // Only the newest few are looked at: an address further back than that is not shown.
    for (let i = 0; i < agyaccount.LOGS_READ; i++) log(dir, 'cli-quiet-' + i + '.log', 'quiet\n', 5 - i);
    assert.equal(agyaccount.read(), null, 'an address from further back than the newest logs was shown');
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
    log(dir, 'cli-1.log', LOG('log@example.com'), 1000);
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
    log(dir, 'cli-old.log', LOG('first@example.com'), 60000);
    assert.equal(agyaccount.newestRunSignedIn(), true);
    log(dir, 'cli-new.log', 'I1203 09:53:15.768535       1 printmode.go:410] Print mode: not authenticated, trying silent auth\n', 1000);
    assert.equal(agyaccount.newestRunSignedIn(), false, 'an older signed-in run answered for a newer one that did not sign in');
    assert.equal(agyaccount.read().email, 'first@example.com', 'CONTROL: read() still looks further back, for the row\'s address');
    log(dir, 'notes.txt', LOG('stray@example.com'), 1);
    assert.equal(agyaccount.newestRunSignedIn(), false, 'a file that is not one of agy\'s logs answered');
  } finally { agyaccount.setHomeForTests(null); }
  assert.equal(agyaccount.newestRunSignedIn(), false, 'a test process with no sandbox read the person\'s own agy folder');
});
