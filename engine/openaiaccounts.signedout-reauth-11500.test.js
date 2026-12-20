'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11500: `codex logout` removes an OpenAI account's auth.json and leaves its folder, which its agents still name.
 * Signing in again to that folder used to be refused (there was no identity to match). With `reauthSignedOut`, the new
 * ChatGPT sign-in lands in that same folder, so its agents keep their account and its name; anything the caller has not
 * shown to be signed out is still refused, and a folder signed in another way meanwhile is left as it is.
 *
 *   node --test engine/openaiaccounts.signedout-reauth-11500.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-signedout-reauth-11500-'));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_HOME = SANDBOX;

const openai = require('./openaiaccounts');
const { eventually } = require('../test-support/eventually');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const SKIP_BASH_MOCK = skipOnWin32('it fakes codex with a #!/bin/bash script run by its shebang line, which Windows cannot do');

function idToken(email) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none' })}.${b64({ email })}.`;
}
const authBytes = (dir) => { try { return fs.readFileSync(nodePath.join(dir, 'auth.json'), 'utf8'); } catch { return null; } };
const workSlots = () => fs.readdirSync(SANDBOX).filter((n) => /^\.codex-work/.test(n));
/** What `codex logout` leaves: the folder, without auth.json. */
function signedOutFolder(name) {
  const dir = nodePath.join(SANDBOX, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'config.toml'), 'model = "gpt-5"\n');
  return dir;
}

// Mock codex: prints a device code, waits FAKE_CODEX_DELAY seconds (0 by default), then writes a chatgpt auth.json for
// FAKE_ID_TOKEN into CODEX_HOME and exits 0.
const MOCK = nodePath.join(SANDBOX, 'codex-mock.sh');
fs.writeFileSync(MOCK, `#!/bin/bash
echo "Sign in at https://auth.openai.com/device and enter code WXYZ-1234"
sleep "\${FAKE_CODEX_DELAY:-0}"
printf '{"auth_mode":"chatgpt","tokens":{"id_token":"%s"}}' "$FAKE_ID_TOKEN" > "$CODEX_HOME/auth.json"
exit 0
`);
fs.chmodSync(MOCK, 0o755);
const UPFRONT_BIN = process.execPath;   // nothing is started with it: the refusals come first

const STARTED = [];
test.afterEach(() => {
  delete process.env.FAKE_CODEX_DELAY;
  while (STARTED.length) openai.cancelChatgptLogin(STARTED.pop());
});
const terminal = (x) => x.state === 'connected' || x.state === 'error';
const waitFor = (sessionId) => eventually(() => openai.chatgptLoginStatus(sessionId), terminal, {
  timeoutMs: 6000, describe: (s) => `last state=${s.state} error=${s.error}`,
});
function start(dir, extra = {}) {
  const r = openai.startChatgptLogin({ codexBin: MOCK, mode: 'browser', reauthDir: dir, reauthSignedOut: true, ...extra });
  if (r.ok) STARTED.push(r.sessionId);
  return r;
}

test('a signed-out folder is signed in to again in place: the new sign-in lands in that folder, no other', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = signedOutFolder('.codex-work');
  process.env.FAKE_ID_TOKEN = idToken('ada@example.com');
  const slotsBefore = workSlots();
  const r = start(dir);
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId);
  assert.equal(s.state, 'connected', s.error);
  assert.equal(s.account.dir, dir, 'the account handed back is the agents\' own folder');
  assert.equal(s.account.email, 'ada@example.com');
  assert.match(authBytes(dir), /chatgpt/, 'the folder holds the new sign-in');
  assert.equal(fs.existsSync(nodePath.join(dir, 'config.toml')), true, 'the rest of the folder is left as it was');
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(workSlots(), slotsBefore, 'the staging folder is gone and no second account was made');
});

test('a signed-out folder deleted since is made again, at the path its agents name', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = nodePath.join(SANDBOX, '.codex-deleted');
  assert.equal(fs.existsSync(dir), false, 'CONTROL: the folder is not there');
  process.env.FAKE_ID_TOKEN = idToken('bo@example.com');
  const r = start(dir);
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId);
  assert.equal(s.state, 'connected', s.error);
  assert.match(authBytes(dir), /chatgpt/);
});

test('a folder signed in another way during the sign-in is left as it is', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = signedOutFolder('.codex-raced');
  process.env.FAKE_ID_TOKEN = idToken('cy@example.com');
  process.env.FAKE_CODEX_DELAY = '0.6';
  const r = start(dir);
  assert.equal(r.ok, true, r.because);
  const other = JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken('someone@example.com') } });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), other);
  const s = await waitFor(r.sessionId);
  assert.equal(s.state, 'error');
  assert.match(s.error, /signed in another way meanwhile/);
  assert.equal(authBytes(dir), other, 'the other sign-in is byte for byte as it was');
});

test('a sign-in as an account already in another folder is not put in this one, so it is never listed twice', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = signedOutFolder('.codex-twice');
  const other = signedOutFolder('.codex-dee');
  fs.writeFileSync(nodePath.join(other, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken('dee@example.com') } }));
  assert.ok(openai.list().some((a) => a.email === 'dee@example.com' && a.dir === other), 'CONTROL: that account is listed');
  process.env.FAKE_ID_TOKEN = idToken('dee@example.com');
  const r = start(dir);
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId);
  assert.equal(s.state, 'error');
  assert.match(s.error, /already on this computer/);
  assert.equal(authBytes(dir), null, 'this folder is still signed out');
  assert.equal(openai.list().filter((a) => a.email === 'dee@example.com').length, 1, 'the account is listed once');
  fs.rmSync(other, { recursive: true, force: true });
});

test('a sign-in whose identity cannot be read is not put in the folder', { skip: SKIP_BASH_MOCK }, async () => {
  const dir = signedOutFolder('.codex-unreadable');
  process.env.FAKE_ID_TOKEN = 'not-a-decodable-jwt';
  const r = start(dir);
  assert.equal(r.ok, true, r.because);
  const s = await waitFor(r.sessionId);
  assert.equal(s.state, 'error');
  assert.match(s.error, /could not read that sign-in/);
  assert.equal(authBytes(dir), null, 'the folder is still signed out');
});

test('refused up front: a folder that is still signed in, the main folder, and one outside the home', () => {
  const live = signedOutFolder('.codex-live');
  fs.writeFileSync(nodePath.join(live, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken('dee@example.com') } }));
  const inUse = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, reauthDir: live, reauthSignedOut: true });
  assert.equal(inUse.ok, false);
  assert.match(inUse.because, /not signed out/);
  const main = signedOutFolder('.codex');
  const m = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, reauthDir: main, reauthSignedOut: true });
  assert.equal(m.ok, false);
  assert.match(m.because, /not an OpenAI account on this computer/);
  const outside = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-11500-outside-'));
  try {
    const o = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, reauthDir: nodePath.join(outside, '.codex-x'), reauthSignedOut: true });
    assert.equal(o.ok, false);
    assert.match(o.because, /not an OpenAI account on this computer/);
  } finally { fs.rmSync(outside, { recursive: true, force: true }); }
});

test('CONTROL: without reauthSignedOut, a signed-out folder is refused as before', () => {
  const dir = signedOutFolder('.codex-plain');
  const r = openai.startChatgptLogin({ codexBin: UPFRONT_BIN, reauthDir: dir });
  assert.equal(r.ok, false);
  assert.match(r.because, /no readable sign-in/);
});

/* promoteReauth's exclusive arm, on its own: the up-front check in the exit handler normally stops a raced folder first,
   so these reach the step that would otherwise replace the file. */
function staged(name, email) {
  const dir = signedOutFolder(name);
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken(email) } }));
  return dir;
}
const epermLink = () => { const e = new Error('no hard links here'); e.code = 'EPERM'; throw e; };
for (const [how, opts] of [['a hard link', {}], ['an exclusive copy (a disk without hard links)', { link: epermLink }]]) {
  test(`exclusive promote by ${how} never replaces an auth.json already in the folder`, () => {
    const src = staged('.codex-stage-a' + Object.keys(opts).length, 'new@example.com');
    const dst = staged('.codex-live-a' + Object.keys(opts).length, 'there@example.com');
    const before = authBytes(dst);
    const r = openai.promoteReauth(src, dst, { exclusive: true, ...opts });
    assert.equal(r.ok, false);
    assert.match(r.because, /signed in another way meanwhile/);
    assert.equal(authBytes(dst), before, 'the sign-in already there is byte for byte as it was');
  });
  test(`CONTROL: exclusive promote by ${how} puts the sign-in into an empty folder and takes it out of staging`, () => {
    const src = staged('.codex-stage-b' + Object.keys(opts).length, 'new@example.com');
    const dst = signedOutFolder('.codex-live-b' + Object.keys(opts).length);
    const bytes = authBytes(src);
    const r = openai.promoteReauth(src, dst, { exclusive: true, ...opts });
    assert.equal(r.ok, true, r.because);
    assert.equal(authBytes(dst), bytes);
    assert.equal(authBytes(src), null, 'the staging copy is gone');
  });
}
test('CONTROL: the ordinary promote still replaces the live sign-in (a reauth of the same account)', () => {
  const src = staged('.codex-stage-c', 'same@example.com');
  const dst = staged('.codex-live-c', 'same@example.com');
  const bytes = authBytes(src);
  assert.equal(openai.promoteReauth(src, dst).ok, true);
  assert.equal(authBytes(dst), bytes);
});

test('a deleted folder made again for a sign-in that then cannot go in is taken away again', () => {
  const src = staged('.codex-stage-d', 'new@example.com');
  const dst = nodePath.join(SANDBOX, '.codex-live-d');
  assert.equal(fs.existsSync(dst), false, 'CONTROL: the folder is not there');
  const broken = () => { const e = new Error('disk said no'); e.code = 'EIO'; throw e; };
  const r = openai.promoteReauth(src, dst, { exclusive: true, link: broken });
  assert.equal(r.ok, false);
  assert.equal(fs.existsSync(dst), false, 'the disk is left as it was found');
  assert.match(authBytes(src), /new@example\.com|chatgpt/, 'the staging copy is untouched, for the caller to clean');
  const ok = openai.promoteReauth(src, dst, { exclusive: true });
  assert.equal(ok.ok, true, 'CONTROL: with a working link the same folder is made and holds the sign-in');
  assert.equal(fs.existsSync(nodePath.join(dst, 'auth.json')), true);
});
