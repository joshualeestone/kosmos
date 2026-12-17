'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #2584: the chatgpt-subscription REAUTH-IN-PLACE driver mode. Signing in again
 * AS an existing account must REFRESH it, never duplicate it (#1492) and never
 * destroy it -- even when the reauth fails, is cancelled, times out, or lands a
 * DIFFERENT account. The mechanism: run the sign-in in a throwaway STAGING dir
 * exactly like a new sign-in, and promote its auth.json into the live dir ONLY on
 * success + an identity match, so the live account is never in the failure path.
 *
 * These are the failing controls that property needs: each destructive/abnormal
 * path asserts the LIVE account's auth.json is byte-identical to before.
 *
 *   node --test engine/openaiaccounts.chatgpt-reauth-2584.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { spawnSync } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-chatgpt-reauth-2584-'));
// The sandbox goes when the file ends (it was left behind on every run before #5994). chmod first: one test makes it read-only.
process.on('exit', () => { try { fs.chmodSync(SANDBOX, 0o755); fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_HOME = SANDBOX;

const openai = require('./openaiaccounts');
const { eventually } = require('../test-support/eventually');

// kosmos#8378: the tests below that need something Windows does not have skip there, each saying what.
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const SKIP_BASH_MOCK = skipOnWin32('it fakes codex with a #!/bin/bash script (with a TERM trap) run by its shebang line, which Windows cannot do');

function idToken(email) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none' })}.${b64({ email })}.`;
}
// Write a live chatgpt account dir directly (no sign-in), so a reauth has a real
// existing account to refresh and we hold its exact pre-reauth bytes.
function writeChatgptAccount(dirName, email) {
  const dir = nodePath.join(SANDBOX, dirName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'),
    JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken(email) } }));
  return dir;
}
function authBytes(dir) {
  try { return fs.readFileSync(nodePath.join(dir, 'auth.json'), 'utf8'); } catch { return null; }
}
function workSlots() {
  return fs.readdirSync(SANDBOX).filter((n) => /^\.codex-work/.test(n));
}

// Mock codex: prints a URL+code, then writes a chatgpt auth.json for FAKE_ID_TOKEN
// into CODEX_HOME and exits 0; FAIL exits 1 with no auth.json; SLEEP prints then
// sleeps so a cancel can kill it mid-flight.
const MOCK = nodePath.join(SANDBOX, 'codex-mock.sh');
fs.writeFileSync(MOCK, `#!/bin/bash
if [ "$FAKE_CODEX_FAIL" = "1" ]; then echo "sign-in failed" >&2; exit 1; fi
# #5994: on SIGTERM wait half a second, then write a valid chatgpt auth.json and exit 0: the one way a cancelled reauth
# could still try to promote, late enough for a test to put a folder back at the path first
if [ "$FAKE_CODEX_WRITE_ON_TERM" = "1" ]; then trap 'sleep 0.5; printf "{\\"auth_mode\\":\\"chatgpt\\",\\"tokens\\":{\\"id_token\\":\\"%s\\"}}" "$FAKE_ID_TOKEN" > "$CODEX_HOME/auth.json"; exit 0' TERM; echo "Sign in at https://auth.openai.com/device and enter code WXYZ-1234"; while :; do sleep 0.2; done; fi
# #5994: ignore SIGTERM BEFORE printing, so "awaiting-browser" means the trap is in place and a cancel cannot kill it
if [ "$FAKE_CODEX_IGNORE_TERM" = "1" ]; then trap '' TERM; echo "Sign in at https://auth.openai.com/device and enter code WXYZ-1234"; while :; do sleep 0.2; done; fi
echo "Sign in at https://auth.openai.com/device and enter code WXYZ-1234"
if [ "$FAKE_CODEX_SLEEP" = "1" ]; then exec sleep 30; fi   # exec (#5994 review 1): the kill reaches the process holding the pipe
printf '{"auth_mode":"chatgpt","tokens":{"id_token":"%s"}}' "$FAKE_ID_TOKEN" > "$CODEX_HOME/auth.json"
exit 0
`);
fs.chmodSync(MOCK, 0o755);
/* kosmos#8378: the tests refused before any sign-in starts pass a runner every computer has (this node), so the
   runner check lets them through to the check they are about, on Windows too, where the bash MOCK is not runnable.
   Nothing is started with it: each asserts the refusal. */
const UPFRONT_BIN = process.execPath;

// #5727: poll chatgptLoginStatus via the shared eventually() helper, which scales its
// deadline by KOSMOS_TEST_TIME_SCALE so this does not false-red on a contended box. At
// scale 1 (CI / unloaded) this polls identically to the hand-rolled loop it replaces.
async function waitFor(sessionId, pred, ms = 4000) {
  return eventually(() => openai.chatgptLoginStatus(sessionId), pred, {
    timeoutMs: ms,
    describe: (s) => `last state=${s.state} error=${s.error}`,
  });
}
// #5994: no test leaks a mock mode into the next one, and no sign-in a test started outlives it, even when an
// assertion failed before the test's own cancel.
const STARTED = [];
test.afterEach(() => {
  for (const k of ['FAKE_CODEX_SLEEP', 'FAKE_CODEX_IGNORE_TERM', 'FAKE_CODEX_FAIL', 'FAKE_CODEX_WRITE_ON_TERM']) delete process.env[k];
  while (STARTED.length) openai.cancelChatgptLogin(STARTED.pop());
});
// #5994: wait for a plain condition through the same shared helper.
async function eventuallyTrue(fn, msg, ms = 4000) {
  return eventually(() => Boolean(fn()), (v) => v === true, { timeoutMs: ms, describe: () => msg });
}
const terminal = (x) => x.state === 'connected' || x.state === 'error';

test('happy path: a matching reauth refreshes the SAME account in place, and leaves no staging dir', { skip: SKIP_BASH_MOCK }, async () => {
  // Give the pre-reauth account a marker the fresh sign-in will NOT write, so the
  // promote is observable (a same-email refresh otherwise produces identical bytes).
  const dir = nodePath.join(SANDBOX, '.codex-refresh');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'),
    JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken('sam@example.com') }, _pre_reauth: true }));
  const before = authBytes(dir);
  process.env.FAKE_ID_TOKEN = idToken('sam@example.com'); // the same identity signs in again
  const slotsBefore = workSlots().length;
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId, terminal);
  assert.equal(s.state, 'connected', s.error);
  // The account handed back IS the live dir, not a new one (no #1492 duplicate).
  assert.equal(s.account.dir, dir);
  assert.equal(s.account.authMode, 'chatgpt');
  assert.equal(s.account.email, 'sam@example.com');
  // The live auth.json was actually REPLACED by the fresh sign-in (the promote ran),
  // not left as the stale one.
  assert.notEqual(authBytes(dir), before, 'the live auth.json was replaced by the fresh sign-in');
  assert.equal(authBytes(dir).includes('_pre_reauth'), false, 'the stale pre-reauth auth.json was replaced, not merged');
  // No staging .codex-work* slot persists.
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(workSlots().length, slotsBefore, 'the throwaway staging dir was cleaned up');
});

test('FAIL CLOSED: a sign-in whose identity cannot be decoded is refused, and the live account is UNCHANGED', { skip: SKIP_BASH_MOCK }, async () => {
  // The live account is a normal decodable chatgpt account; the fresh sign-in lands an
  // auth.json whose id_token does not decode (email null) -- pre-fix the && guard
  // short-circuited to the promote branch and copied it over the live account.
  const dir = writeChatgptAccount('.codex-unverifiable', 'real@example.com');
  const before = authBytes(dir);
  process.env.FAKE_ID_TOKEN = 'not-a-decodable-jwt';
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId, terminal);
  assert.equal(s.state, 'error', 'an unverifiable sign-in must not be promoted');
  assert.match(s.error, /could not confirm/i);
  assert.equal(authBytes(dir), before, 'the live account auth.json is byte-identical: never promoted over');
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(workSlots().length, 0, 'the staging dir was cleaned up');
});

test('a reauth target whose OWN identity cannot be read is refused up front (cannot match a refresh to a swap)', () => {
  const dir = nodePath.join(SANDBOX, '.codex-noident');
  fs.mkdirSync(dir, { recursive: true });
  // A chatgpt account whose id_token does not decode: authMode chatgpt, email null.
  fs.writeFileSync(nodePath.join(dir, 'auth.json'),
    JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: 'not-a-decodable-jwt' } }));
  const r = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, reauthDir: dir });
  assert.equal(r.ok, false);
  assert.match(r.because, /could not read this account/i);
});

test('identity mismatch: a reauth that lands a DIFFERENT account is refused and the live account is UNCHANGED', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = writeChatgptAccount('.codex-mine', 'owner@example.com');
  const before = authBytes(dir);
  process.env.FAKE_ID_TOKEN = idToken('someone-else@example.com'); // a different account signs in
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId, terminal);
  assert.equal(s.state, 'error', 'a different-account sign-in must not be promoted');
  assert.match(s.error, /different account/i);
  assert.equal(authBytes(dir), before, 'the live account auth.json is byte-identical: never swapped');
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(workSlots().length, 0, 'the staging dir was cleaned up');
});

test('a FAILED reauth (codex nonzero exit) leaves the live account byte-identical and no staging litter', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = writeChatgptAccount('.codex-keepme', 'keep@example.com');
  const before = authBytes(dir);
  process.env.FAKE_CODEX_FAIL = '1';
  process.env.FAKE_ID_TOKEN = idToken('keep@example.com');
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId, terminal);
  assert.equal(s.state, 'error');
  assert.equal(authBytes(dir), before, 'a failed reauth must not touch the live account');
  delete process.env.FAKE_CODEX_FAIL;
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(workSlots().length, 0, 'a failed reauth leaves no staging account behind');
});

/* #11417: `codex logout` leaves an account's folder with everything but auth.json, which is also what a free work slot
   looks like. Two of them, so the search for a slot has to pass more than one. */
function signedOutFolders() {
  const dirs = [1, 2].map((n) => nodePath.join(SANDBOX, '.codex-work' + n));
  for (const dir of dirs) {
    fs.mkdirSync(nodePath.join(dir, 'sessions'), { recursive: true });
    fs.writeFileSync(nodePath.join(dir, 'sessions', 'a.jsonl'), dir);
  }
  return dirs;
}
const history = (dir) => { try { return fs.readFileSync(nodePath.join(dir, 'sessions', 'a.jsonl'), 'utf8'); } catch { return null; } };

for (const [n, how] of ['works', 'fails', 'is cancelled', 'times out'].entries()) {
  test(`#11417: another account's signed-out folder survives a reauth that ${how}`, { skip: SKIP_BASH_MOCK }, async () => {
    const live = writeChatgptAccount('.codex-other11417-' + n, 'sam@example.com');   // its own, so no test fails on another's hold
    const signedOut = signedOutFolders();
    process.env.FAKE_ID_TOKEN = idToken('sam@example.com');
    if (how === 'fails') process.env.FAKE_CODEX_FAIL = '1';
    if (how === 'is cancelled' || how === 'times out') process.env.FAKE_CODEX_SLEEP = '1';
    if (how === 'times out') openai.setChatgptTimers({ timeout: 60, deviceTimeout: 60 });
    try {
      const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: live });
      assert.equal(r.ok, true, r.because);
      STARTED.push(r.sessionId);
      const during = workSlots().length;
      if (how === 'is cancelled') openai.cancelChatgptLogin(r.sessionId);
      else {
        const s = await waitFor(r.sessionId, terminal);
        assert.equal(s.state, how === 'works' ? 'connected' : 'error', s.error);
        if (how === 'times out') assert.match(s.error, /timed out/);
      }
      await eventuallyTrue(() => workSlots().length < during, 'the clean-up never ran');
      for (const dir of signedOut) assert.equal(history(dir), dir, 'the signed-out folder is untouched');
      assert.deepEqual(workSlots().sort(), ['.codex-work1', '.codex-work2'], 'its own staging folder is gone');
    } finally {
      openai.setChatgptTimers({ timeout: 5 * 60 * 1000, deviceTimeout: 14 * 60 * 1000 });
      for (const dir of [...signedOut, live]) fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('#11417: another account\'s signed-out folder survives the board stopping mid-reauth, and the next reauth', { skip: SKIP_BASH_MOCK }, async () => {
  const live = writeChatgptAccount('.codex-other11417-restart', 'sam@example.com');
  const signedOut = signedOutFolders();
  const before = authBytes(live);
  process.env.FAKE_ID_TOKEN = idToken('sam@example.com');
  try {
    // A board of its own, gone the moment its sign-in has started: nothing in it runs the clean-up.
    const board = spawnSync(process.execPath, ['-e', `
      const o = require(${JSON.stringify(require.resolve('./openaiaccounts'))});
      const r = o.startChatgptLogin({ codexBin: ${JSON.stringify(MOCK)}, mode: 'browser', reauthDir: ${JSON.stringify(live)} });
      process.stdout.write(r.ok ? 'started' : r.because, () => process.kill(process.pid, 'SIGKILL'));
    `], { env: { ...process.env, FAKE_CODEX_FAIL: '1' }, encoding: 'utf8' });
    assert.equal(board.stdout, 'started', board.stderr);
    assert.equal(board.signal, 'SIGKILL');
    for (const dir of signedOut) assert.equal(history(dir), dir, 'untouched by the board that stopped');
    assert.equal(authBytes(live), before, 'the live account is as it was');
    const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: live });
    assert.equal(r.ok, true, r.because);
    STARTED.push(r.sessionId);
    assert.equal((await waitFor(r.sessionId, terminal)).state, 'connected');
    for (const dir of signedOut) assert.equal(history(dir), dir, 'untouched by the next sign-in again');
  } finally {
    for (const n of workSlots()) fs.rmSync(nodePath.join(SANDBOX, n), { recursive: true, force: true });
    fs.rmSync(live, { recursive: true, force: true });
  }
});

test('a CANCELLED reauth leaves the live account byte-identical', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = writeChatgptAccount('.codex-cancel', 'c@example.com');
  const before = authBytes(dir);
  process.env.FAKE_CODEX_SLEEP = '1';
  process.env.FAKE_ID_TOKEN = idToken('c@example.com');
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(r.ok, true, r.because);
  await waitFor(r.sessionId, (x) => x.state === 'awaiting-browser' || x.state === 'awaiting-code' || x.state === 'starting');
  const c = openai.cancelChatgptLogin(r.sessionId);
  assert.equal(c.ok, true);
  assert.equal(authBytes(dir), before, 'a cancelled reauth must not touch the live account');
  delete process.env.FAKE_CODEX_SLEEP;
  // staging cleaned once the killed child exits
  for (let i = 0; i < 200 && workSlots().length; i += 1) await new Promise((res) => setTimeout(res, 20));
  assert.equal(workSlots().length, 0, 'cancel removes the staging dir once the child exits');
});

test('a second concurrent reauth of the SAME account is refused, and the reservation is released after the first ends', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = writeChatgptAccount('.codex-concurrent', 'conc@example.com');
  process.env.FAKE_CODEX_SLEEP = '1'; // the first reauth stays in-flight
  process.env.FAKE_ID_TOKEN = idToken('conc@example.com');
  const first = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(first.ok, true, first.because);
  await waitFor(first.sessionId, (x) => x.state === 'awaiting-browser' || x.state === 'awaiting-code' || x.state === 'starting');
  // A second reauth of the same account while the first is in flight is refused.
  const second = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(second.ok, false);
  assert.match(second.because, /already in progress/i);
  // End the first; its reservation must release (else future reauths are blocked forever).
  openai.cancelChatgptLogin(first.sessionId);
  delete process.env.FAKE_CODEX_SLEEP;
  let third = null;
  for (let i = 0; i < 200; i += 1) {
    third = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
    if (third.ok) break;
    await new Promise((res) => setTimeout(res, 20));
  }
  assert.equal(third.ok, true, 'the reservation was never released: ' + (third && third.because));
  await waitFor(third.sessionId, terminal); // let it settle so no session dangles
});

test('a promote FAILURE (live dir not writable) is refused and the live account is byte-identical', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = writeChatgptAccount('.codex-nowrite', 'nw@example.com');
  const before = authBytes(dir);
  process.env.FAKE_ID_TOKEN = idToken('nw@example.com'); // identity matches, so we reach the promote
  // r-x: the existing auth.json stays readable (so reauthTarget + before/after reads work),
  // but the dir is not writable, so promoteReauth's renameSync into it throws.
  fs.chmodSync(dir, 0o500);
  try {
    const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
    assert.equal(r.ok, true, r.because);
    const s = await waitFor(r.sessionId, terminal);
    assert.equal(s.state, 'error', 'a promote that cannot write the live dir must not report connected');
    assert.equal(authBytes(dir), before, 'a failed promote leaves the live account byte-identical');
  } finally {
    fs.chmodSync(dir, 0o700); // restore so the sandbox cleans up
  }
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(workSlots().length, 0, 'the staging dir was cleaned up even when the promote failed');
});

/* #5994 (replaces "forget/remove refuse while a reauth is in flight"): the account's OWN unfinished "Sign in again"
   is cancelled by a remove or forget that passes every other guard, so a person who abandoned it is not refused for
   up to the watchdog's five minutes with a cancel they cannot reach. */
/* #5994's premise, pinned: a live account folder is never also a sign-in's staging folder, so a hold on it can only be
   its own reauth. A new sign-in under an existing account's name is refused before it reserves anything. */
test('#5994 premise: a new sign-in cannot stage into an existing account\'s folder', () => {
  const dir = writeChatgptAccount('.codex-taken9', 'taken9@example.com');
  const r = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, mode: 'browser', label: 'taken9' });
  assert.equal(r.ok, false);
  assert.match(r.because, /already an OpenAI account by that name/);
  assert.equal(openai.removeAccount(dir, []).removed, true, 'the refused start left a hold on the account');
});

async function startHeldReauth(dirName, email) {
  const dir = writeChatgptAccount(dirName, email);
  process.env.FAKE_CODEX_SLEEP = '1'; // the person opens Sign in again and walks away
  process.env.FAKE_ID_TOKEN = idToken(email);
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(r.ok, true, r.because);
  STARTED.push(r.sessionId);
  await waitFor(r.sessionId, (x) => x.state === 'awaiting-browser');   // the mock is up and has printed its URL
  return { dir, sessionId: r.sessionId };
}

test('#5994: removeAccount cancels the account\'s own unfinished reauth and deletes it', { skip: SKIP_BASH_MOCK }, async () => {
  const { dir, sessionId } = await startHeldReauth('.codex-busy', 'busy@example.com');
  const rm = openai.removeAccount(dir, []);
  assert.equal(rm.ok, true, rm.because);
  assert.equal(rm.removed, true);
  assert.equal(openai.chatgptLoginStatus(sessionId).state, 'cancelled', 'the reauth was not cancelled');
  delete process.env.FAKE_CODEX_SLEEP;
  await eventuallyTrue(() => workSlots().length === 0, 'the cancelled reauth\'s staging slot was never freed');
});

test('#5994: a cancelled reauth that writes a valid auth.json as it dies does not promote into a folder now at that path', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = writeChatgptAccount('.codex-back10', 'back10@example.com');
  process.env.FAKE_CODEX_WRITE_ON_TERM = '1';
  process.env.FAKE_ID_TOKEN = idToken('back10@example.com');   // the SAME account, so a promote would be accepted
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
  assert.equal(r.ok, true, r.because);
  STARTED.push(r.sessionId);
  await waitFor(r.sessionId, (x) => x.state === 'awaiting-browser');   // printed after the trap
  assert.equal(openai.removeAccount(dir, []).removed, true);
  // A folder is back at that path before the child finishes dying (a new sign-in under the same name, say). Without
  // it a late promote fails on its own (the parent is gone), so the test could not fail.
  fs.mkdirSync(dir);
  // The SIGTERM makes the child write auth.json into its staging dir and exit 0: the shape of a finished sign-in.
  await eventuallyTrue(() => workSlots().length === 0, 'the child never exited');
  assert.equal(fs.existsSync(nodePath.join(dir, 'auth.json')), false, 'the dying reauth promoted into the folder now at that path');
  assert.equal(openai.chatgptLoginStatus(r.sessionId).state, 'cancelled');
});

test('#5994: forgetAccount cancels the account\'s own unfinished reauth and moves it aside', { skip: SKIP_BASH_MOCK }, async () => {
  const { dir, sessionId } = await startHeldReauth('.codex-busy2', 'busy2@example.com');
  const f = openai.forgetAccount(dir, []);
  assert.equal(f.ok, true, f.because);
  assert.equal(f.forgotten, true);
  assert.equal(fs.existsSync(dir), false, 'the account was not moved');
  assert.equal(openai.chatgptLoginStatus(sessionId).state, 'cancelled');
  delete process.env.FAKE_CODEX_SLEEP;
  await eventuallyTrue(() => workSlots().length === 0, 'the staging slot was never freed');
});

test('#5994: a REFUSED remove or forget (agents on the account: the #2570 pre-flight) cancels nothing', { skip: SKIP_BASH_MOCK }, async () => {
  const { dir, sessionId } = await startHeldReauth('.codex-busy3', 'busy3@example.com');
  const rm = openai.removeAccount(dir, ['ava']);
  assert.equal(rm.ok, false);
  assert.deepEqual(rm.usedBy, ['ava']);
  const f = openai.forgetAccount(dir, ['ava']);
  assert.equal(f.ok, false);
  const st = openai.chatgptLoginStatus(sessionId).state;
  assert.ok(st !== 'cancelled' && st !== 'error', 'a refused call cancelled the sign-in: ' + st);
  assert.equal(fs.existsSync(nodePath.join(dir, 'auth.json')), true);
  openai.cancelChatgptLogin(sessionId);
  delete process.env.FAKE_CODEX_SLEEP;
  await waitFor(sessionId, (x) => x.state === 'cancelled');
});

test('#5994: the cancelled reauth\'s late exit does not release a hold a NEW sign-in takes on the same path', { skip: SKIP_BASH_MOCK }, async () => {
  const { dir, sessionId } = await startHeldReauth('.codex-busy4', 'busy4@example.com');
  assert.equal(openai.removeAccount(dir, []).removed, true);
  // A new sign-in labelled with the same name now reserves that same path, while the old child is still dying.
  process.env.FAKE_CODEX_SLEEP = '1';
  const fresh = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', label: 'busy4' });
  assert.equal(fresh.ok, true, fresh.because);
  STARTED.push(fresh.sessionId);
  await eventuallyTrue(() => openai.chatgptLoginStatus(sessionId).state === 'cancelled' && workSlots().length === 0,
    'the old reauth never finished exiting');
  // The old exit has run. The new sign-in's hold must still stand, so a second one under that name is refused.
  const second = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', label: 'busy4' });
  if (second.ok) STARTED.push(second.sessionId);
  assert.equal(second.ok, false, 'the old exit released the new sign-in\'s hold');
  assert.match(second.because, /already in progress/);
  openai.cancelChatgptLogin(fresh.sessionId);
  delete process.env.FAKE_CODEX_SLEEP;
  await waitFor(fresh.sessionId, (x) => x.state === 'cancelled');
  // and its child has really gone: the labelled name is free again
  await eventuallyTrue(() => !fs.existsSync(nodePath.join(SANDBOX, '.codex-busy4')), 'the cancelled sign-in never exited');
});

test('#5994: a forget that FAILS at the move (no free name to move it to) cancels nothing', { skip: SKIP_BASH_MOCK }, async () => {
  const { dir, sessionId } = await startHeldReauth('.codex-busy6', 'busy6@example.com');
  const taken = [nodePath.join(SANDBOX, '.removed-codex-busy6')];
  for (let n = 2; n < 500; n += 1) taken.push(nodePath.join(SANDBOX, `.removed-codex-busy6-${n}`));
  for (const t of taken) fs.mkdirSync(t, { recursive: true });
  try {
    const f = openai.forgetAccount(dir, []);
    assert.equal(f.ok, false);
    assert.match(f.because, /free name/);
    const st = openai.chatgptLoginStatus(sessionId).state;
    assert.ok(st !== 'cancelled' && st !== 'error', 'a failed forget cancelled the sign-in: ' + st);
    assert.equal(fs.existsSync(nodePath.join(dir, 'auth.json')), true);
  } finally {
    for (const t of taken) fs.rmSync(t, { recursive: true, force: true });
    openai.cancelChatgptLogin(sessionId);
    delete process.env.FAKE_CODEX_SLEEP;
  }
  await waitFor(sessionId, (x) => x.state === 'cancelled');
});

test('#5994: an account already gone from the disk still has its own unfinished reauth cancelled', { skip: SKIP_BASH_MOCK }, async () => {
  const { dir, sessionId } = await startHeldReauth('.codex-gone7', 'gone7@example.com');
  fs.rmSync(dir, { recursive: true, force: true });   // removed outside Kosmos
  const rm = openai.removeAccount(dir, []);
  assert.equal(rm.ok, true);
  assert.equal(rm.removed, false);
  assert.equal(openai.chatgptLoginStatus(sessionId).state, 'cancelled', 'the abandoned sign-in was left holding a gone account');
  delete process.env.FAKE_CODEX_SLEEP;
  await eventuallyTrue(() => workSlots().length === 0, 'the staging slot was never freed');
});

// Skipped as root, which ignores the read-only mode (review 8).
test('#5994: a rename or delete that THROWS (home not writable) cancels nothing', { skip: SKIP_BASH_MOCK || (typeof process.getuid === 'function' && process.getuid() === 0) }, async () => {
  const { dir, sessionId } = await startHeldReauth('.codex-ro11', 'ro11@example.com');
  let f; let rm;
  fs.chmodSync(SANDBOX, 0o555);   // the home cannot be renamed out of: the forget's move throws, the account whole
  try { f = openai.forgetAccount(dir, []); } finally { fs.chmodSync(SANDBOX, 0o755); }
  fs.chmodSync(dir, 0o555);       // nothing inside it can be deleted: the remove throws on its first file, the account whole
  try { rm = openai.removeAccount(dir, []); } finally { fs.chmodSync(dir, 0o755); }
  assert.equal(fs.existsSync(nodePath.join(dir, 'auth.json')), true, 'fixture: the account was not left whole');
  assert.equal(f.ok, false);
  assert.match(f.because, /could not move/);
  assert.equal(rm.ok, false);
  assert.match(rm.because, /could not delete/);
  const st = openai.chatgptLoginStatus(sessionId).state;
  assert.ok(st !== 'cancelled' && st !== 'error', 'a failed rename or delete cancelled the sign-in: ' + st);
});

test('#5994: a delete that fails PART WAY, after auth.json is gone, cancels the sign-in so it cannot finish into the remains', { skip: SKIP_BASH_MOCK || (typeof process.getuid === 'function' && process.getuid() === 0) }, async (t) => {
  const { dir, sessionId } = await startHeldReauth('.codex-half12', 'half12@example.com');
  const stuck = nodePath.join(dir, 'sessions');
  fs.mkdirSync(stuck, { recursive: true });
  fs.writeFileSync(nodePath.join(stuck, 'kept.jsonl'), '{}');
  fs.chmodSync(stuck, 0o555);   // its file cannot be deleted, so rmSync throws after the rest is gone
  let rm;
  try { rm = openai.removeAccount(dir, []); } finally { fs.chmodSync(stuck, 0o755); }
  assert.equal(rm.ok, false);
  assert.match(rm.because, /could not delete/);
  // rmSync walks entries in directory-listing order and stops at the first error, so on a filesystem that lists
  // sessions/ first auth.json survives and this is the whole-account case (pinned by the read-only test above).
  if (fs.existsSync(nodePath.join(dir, 'auth.json'))) { t.skip('this filesystem listed sessions/ before auth.json'); return; }
  assert.equal(openai.chatgptLoginStatus(sessionId).state, 'cancelled', 'the sign-in was left to finish into a half-deleted folder');
});

test('#5994: a reauth cancelled a moment ago (its child still exiting) does not refuse the remove', { skip: SKIP_BASH_MOCK }, async () => {
  openai.setChatgptTimers({ forceKill: 4000 });   // the TERM-ignoring child lives until this SIGKILL
  let r = null;
  const slotsBefore = new Set(workSlots());
  const mySlot = () => workSlots().filter((n) => !slotsBefore.has(n));   // this sign-in's own staging slot
  try {
    const dir = writeChatgptAccount('.codex-late8', 'late8@example.com');
    process.env.FAKE_CODEX_IGNORE_TERM = '1';
    process.env.FAKE_ID_TOKEN = idToken('late8@example.com');
    r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir });
    assert.equal(r.ok, true, r.because);
    STARTED.push(r.sessionId);
    await waitFor(r.sessionId, (x) => x.state === 'awaiting-browser');   // printed only after the trap
    assert.equal(openai.cancelChatgptLogin(r.sessionId).cancelled, true);   // the person pressed cancel...
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(mySlot().length, 1, 'fixture: the child died on SIGTERM, so the window under test never opened');
    const rm = openai.removeAccount(dir, []);   // ...and then Remove, while the child is still exiting
    assert.equal(rm.ok, true, rm.because);
    assert.equal(rm.removed, true);
    await eventuallyTrue(() => mySlot().length === 0, 'the SIGKILLed child never freed its slot', 10000);
  } finally {
    if (r && r.ok) openai.cancelChatgptLogin(r.sessionId);   // arms the SIGKILL even if an early step failed
    // The SIGKILL timer is unref'd, so on a failing path the file could end first and orphan a TERM-ignoring child:
    // wait for it here (no-op on the passing path, whose slot is already gone).
    const end = Date.now() + 10000;
    while (Date.now() < end && mySlot().length) await new Promise((res) => setTimeout(res, 50));
    delete process.env.FAKE_CODEX_IGNORE_TERM;
    openai.setChatgptTimers({ forceKill: 3000 });   // the module's default
  }
});

test('#5994: any OTHER hold still refuses (a new sign-in staging into that name)', { skip: SKIP_BASH_MOCK }, async () => {
  process.env.FAKE_CODEX_SLEEP = '1';
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', label: 'staging5' });
  assert.equal(r.ok, true, r.because);
  STARTED.push(r.sessionId);
  const dir = nodePath.join(SANDBOX, '.codex-staging5');
  const rm = openai.removeAccount(dir, []);
  assert.equal(rm.ok, false);
  assert.match(rm.because, /in progress/i);
  const f = openai.forgetAccount(dir, []);
  assert.equal(f.ok, false);
  assert.match(f.because, /in progress/i);
  assert.equal(openai.chatgptLoginStatus(r.sessionId).state === 'cancelled', false, 'a sign-in that is not a reauth was cancelled');
  openai.cancelChatgptLogin(r.sessionId);
  delete process.env.FAKE_CODEX_SLEEP;
  await waitFor(r.sessionId, (x) => x.state === 'cancelled');
});

test('a bogus reauth target is refused up front (not an account / an api-key account)', () => {
  // not a codex home at all
  const bad = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, reauthDir: nodePath.join(SANDBOX, 'not-an-account') });
  assert.equal(bad.ok, false);
  assert.match(bad.because, /not an OpenAI account/i);
  // an api-key account cannot be reauthed via this flow
  const keyDir = nodePath.join(SANDBOX, '.codex-key');
  fs.mkdirSync(keyDir, { recursive: true });
  fs.writeFileSync(nodePath.join(keyDir, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-abc' }));
  const key = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, reauthDir: keyDir });
  assert.equal(key.ok, false);
  assert.match(key.because, /API key/i);
});
