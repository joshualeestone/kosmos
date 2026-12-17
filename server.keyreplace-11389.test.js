'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11389 slice 2: POST /api/accounts/{gemini,grok}/key puts a NEW key on an EXISTING key account, and refuses
 * anything that is not one, before the key is checked or written. The runner resolver is mocked (never the machine's
 * gemini/grok) and the live check is driven through setFetcher (never a real Google/xAI call), as
 * server.provider-accounts-3296.test.js does for the add route.
 *
 *   node --test server.keyreplace-11389.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-keyreplace-11389-'));
const mkTemp = (p) => fs.mkdtempSync(nodePath.join(os.tmpdir(), p));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkTemp('aw-kr-workers-');
process.env.AGENT_WORKFORCE_PROJECTS = mkTemp('aw-kr-projects-');
process.env.AGENT_WORKFORCE_LAUNCH = mkTemp('aw-kr-launch-');
process.env.AGENT_WORKFORCE_GEMINI_HOME = nodePath.join(SANDBOX, '.gemini');
process.env.AGENT_WORKFORCE_GROK_HOME = nodePath.join(SANDBOX, '.grok');
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#9262: fake tmux's reads, served in process on Windows

const geminiAccounts = require('./engine/geminiaccounts');
const grokAccounts = require('./engine/grokaccounts');
const runners = require('./engine/runners');
const { start, server } = require('./server');

const _origResolveBin = runners.resolveBin;
runners.resolveBin = (p) => ({ present: true, bin: `/mock/${p}` });

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  runners.resolveBin = _origResolveBin;
  geminiAccounts.setFetcher(null); grokAccounts.setFetcher(null);
  try { server.close(); } catch { /* best effort */ }
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});
test.afterEach(() => { geminiAccounts.setFetcher(null); grokAccounts.setFetcher(null); });

const post = (p, obj) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
const keyOf = (mod, dir) => { try { return fs.readFileSync(mod.keyFile(dir), 'utf8'); } catch { return null; } };
function account(mod, label, key) {
  const dir = nodePath.join(SANDBOX, mod.DIR_PREFIX + label);
  fs.mkdirSync(dir, { recursive: true });
  if (key) mod.storeKey(dir, key);
  return dir;
}

test('grok: a lapsed key account (its key file gone) takes a new key, and the response never carries it', async () => {
  const dir = account(grokAccounts, 'lapsed', null);   // the account folder is there, its key is not
  grokAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const r = await post('/api/accounts/grok/key', { dir, key: 'xai-newkey-shouldnotappear-11389' });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.account.dir, dir);
  assert.equal(b.account.connection.state, grokAccounts.STATE.CONNECTED);
  assert.ok(!JSON.stringify(b).includes('newkey'), 'the response must never carry the key');
  assert.equal(keyOf(grokAccounts, dir), 'xai-newkey-shouldnotappear-11389');
});

test('the success sentence says when agents use the key, by platform (Windows: next turn; elsewhere: once restarted)', async () => {
  const dir = account(grokAccounts, 'sentence', null);
  grokAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const b = await (await post('/api/accounts/grok/key', { dir, key: 'xai-sentence-key-11389abcd' })).json();
  if (process.platform === 'win32') {
    assert.match(b.because, /use it from their next turn/);
    assert.doesNotMatch(b.because, /restart/);
  } else {
    assert.match(b.because, /once they are restarted/, 'a Mac or Linux pane reads the key once at launch, so the person must be told to restart');
    assert.doesNotMatch(b.because, /next turn/);
  }
});

test('gemini: an account with an old key gets the new one in its place', async () => {
  const dir = account(geminiAccounts, 'rotate', 'AIzaSy-oldkey-11389-abcdefghijklmnop');
  geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const r = await post('/api/accounts/gemini/key', { dir, key: 'AIzaSy-newkey-11389-abcdefghijklmnop' });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.equal(keyOf(geminiAccounts, dir), 'AIzaSy-newkey-11389-abcdefghijklmnop');
});

test('a key the provider refuses is not stored, and the old key stays', async () => {
  const dir = account(grokAccounts, 'keepold', 'xai-oldkey-keepme');
  grokAccounts.setFetcher(async () => ({ status: 401, body: { error: { code: 'invalid_api_key' } } }));
  const r = await post('/api/accounts/grok/key', { dir, key: 'xai-deadkey-abcdefgh' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /did not accept this key/);
  assert.equal(keyOf(grokAccounts, dir), 'xai-oldkey-keepme', 'the refused key replaced the old one');
});

test('refused before the key is checked: the default account, a folder Kosmos did not make, an absent folder', async () => {
  let asked = 0;
  grokAccounts.setFetcher(async () => { asked += 1; return { status: 200, body: {} }; });
  fs.mkdirSync(grokAccounts.defaultDir(), { recursive: true });
  const other = nodePath.join(SANDBOX, 'someone-elses-folder');
  fs.mkdirSync(other, { recursive: true });
  const cases = [
    [grokAccounts.defaultDir(), /own Grok home/],
    [other, /not a Grok key account Kosmos made/],
    [nodePath.join(SANDBOX, grokAccounts.DIR_PREFIX + 'nosuch'), /folder is gone from this computer; add the account again/],
  ];
  for (const [dir, want] of cases) {
    const r = await post('/api/accounts/grok/key', { dir, key: 'xai-anykey-11389abcd' });
    assert.equal(r.status, 400, dir);
    assert.match((await r.json()).error, want, dir);
    assert.equal(keyOf(grokAccounts, dir), null, 'a refused request wrote a key into ' + dir);
  }
  assert.equal(asked, 0, 'a refused account must not send the key to the provider');
  // CONTROL: the same key on a real Kosmos account does reach the check.
  const ok = account(grokAccounts, 'control', null);
  const r = await post('/api/accounts/grok/key', { dir: ok, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 200);
  assert.equal(asked, 1);
});

test('a Grok subscription account (a sign-in, no key) is refused: there is no key to replace', async () => {
  const dir = account(grokAccounts, 'signedin', null);
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ 'https://auth.x.ai::s': { email: 'sub@example.com', refresh_token: 'r' } }), { mode: 0o600 });
  let asked = 0;
  grokAccounts.setFetcher(async () => { asked += 1; return { status: 200, body: {} }; });
  const r = await post('/api/accounts/grok/key', { dir, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /signs in rather than using a key/);
  assert.equal(asked, 0);
  assert.equal(keyOf(grokAccounts, dir), null);
});

test('a request that presents an agent token is refused (a key is the person\'s), before the key goes anywhere', async () => {
  const dir = account(grokAccounts, 'agentasks', 'xai-keep-this-one-1');
  let asked = 0;
  grokAccounts.setFetcher(async () => { asked += 1; return { status: 200, body: {} }; });
  const r = await fetch(base + '/api/accounts/grok/key', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': 'deadbeef' },
    body: JSON.stringify({ dir, key: 'xai-agent-key-11389abcd' }) });
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /the person's to put on an account, not an agent's/);
  assert.equal(asked, 0);
  assert.equal(keyOf(grokAccounts, dir), 'xai-keep-this-one-1');
});

test('a Grok sign-in file Kosmos cannot read is still a sign-in: refused, no key written beside it', async () => {
  const dir = account(grokAccounts, 'unreadableauth', null);
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), '{not json', { mode: 0o600 });
  let asked = 0;
  grokAccounts.setFetcher(async () => { asked += 1; return { status: 200, body: {} }; });
  const r = await post('/api/accounts/grok/key', { dir, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /signs in rather than using a key/);
  assert.equal(asked, 0);
  assert.equal(keyOf(grokAccounts, dir), null);
});

test('an add that has claimed the folder is not raced: refused before, and refused if the claim lands during the check', async () => {
  const { CLAIM_FILE } = require('./engine/accountclaim');
  const before = account(grokAccounts, 'claimedbefore', null);
  fs.writeFileSync(nodePath.join(before, CLAIM_FILE), 'x');
  grokAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  let r = await post('/api/accounts/grok/key', { dir: before, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /being set up in that folder right now/);
  assert.equal(keyOf(grokAccounts, before), null);
  // The claim arrives while the provider is being asked: the folder is looked at again before writing.
  const during = account(grokAccounts, 'claimedduring', null);
  grokAccounts.setFetcher(async () => { fs.writeFileSync(nodePath.join(during, CLAIM_FILE), 'x'); return { status: 200, body: {} }; });
  r = await post('/api/accounts/grok/key', { dir: during, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 400);
  assert.equal(keyOf(grokAccounts, during), null, 'the key was written over an add that claimed the folder mid-check');
});

test('a symlinked account folder is refused',{ skip: process.platform === 'win32' ? 'symlinks need elevation on Windows' : false }, async () => {
  const target = account(grokAccounts, 'realtarget', 'xai-target-key-1');
  const link = nodePath.join(SANDBOX, grokAccounts.DIR_PREFIX + 'linked');
  fs.symlinkSync(target, link);
  const r = await post('/api/accounts/grok/key', { dir: link, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 400);
  assert.equal(keyOf(grokAccounts, target), 'xai-target-key-1', 'the key was written through the link');
});

test('a key that lands in the folder while the provider is asked (an add that ran start to finish) is not written over', async () => {
  const dir = account(grokAccounts, 'raceadd', null);
  grokAccounts.setFetcher(async () => { grokAccounts.storeKey(dir, 'xai-added-meanwhile-key-1'); return { status: 200, body: {} }; });
  const r = await post('/api/accounts/grok/key', { dir, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /changed while this one was being checked/);
  assert.equal(keyOf(grokAccounts, dir), 'xai-added-meanwhile-key-1', 'the replace wrote over the key that landed mid-check');
});

test('a provider check that throws changes nothing and says it could not check (not "could not read that request")', async () => {
  const dir = account(grokAccounts, 'checkthrows', 'xai-old-one-stays-1');
  const orig = grokAccounts.validateLive;
  grokAccounts.validateLive = async () => { throw new Error('socket hang up'); };
  try {
    const r = await post('/api/accounts/grok/key', { dir, key: 'xai-anykey-11389abcd' });
    assert.equal(r.status, 502);
    assert.match((await r.json()).error, /could not check that key with Grok just now, so nothing was changed/);
  } finally { grokAccounts.validateLive = orig; }
  assert.equal(keyOf(grokAccounts, dir), 'xai-old-one-stays-1');
});

test('one rule for "a Kosmos account folder": the route refuses exactly what forget and remove refuse (isOwnAccountDir)', async () => {
  let asked = 0;
  grokAccounts.setFetcher(async () => { asked += 1; return { status: 200, body: {} }; });
  const empty = nodePath.join(SANDBOX, grokAccounts.DIR_PREFIX);   // ".grok-" with no label: never one Kosmos makes
  fs.mkdirSync(empty, { recursive: true });
  const r = await post('/api/accounts/grok/key', { dir: empty, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 400);
  assert.equal(grokAccounts.isOwnAccountDir(empty), false);
  assert.equal(grokAccounts.removeAccount(empty, []).ok, false, 'remove agrees');
  assert.equal(asked, 0);
  // CONTROL: a labelled folder is one for all three.
  const own = account(grokAccounts, 'onerule', null);
  assert.equal(grokAccounts.isOwnAccountDir(own), true);
  assert.equal(geminiAccounts.isOwnAccountDir(nodePath.join(SANDBOX, geminiAccounts.DIR_PREFIX + 'g')), true);
});

test('a lapsed sign-in account (its sign-in file gone, nothing left in the folder) can take a key: it becomes a key account', async () => {
  // Decided, and said in the plan: with no credential left there is nothing a key would override, and the agents on
  // the account need one of the two to work again; a sign-in file that IS there (readable or not) is refused above.
  const dir = account(grokAccounts, 'wassignin', null);
  grokAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const r = await post('/api/accounts/grok/key', { dir, key: 'xai-was-signin-11389abcd' });
  assert.equal(r.status, 200);
  assert.equal(grokAccounts.identityOf(dir).authMode, 'apikey');
});

test('a request without a dir or a key is refused', async () => {
  for (const body of [{ key: 'xai-x-11389abcd' }, { dir: account(grokAccounts, 'nokey', null) }, null]) {
    const r = await post('/api/accounts/grok/key', body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test('the route needs a remote step-up, as the add route does (a key left on this computer): asked of the gate itself', () => {
  const { needsRemoteStepUp } = require('./server');
  for (const p of ['/api/accounts/gemini/key', '/api/accounts/grok/key']) {
    assert.equal(needsRemoteStepUp(p, 'POST'), true, 'POST ' + p + ' is not behind the remote step-up');
  }
  // CONTROL: the gate answers false for a read, so a true above is the route's own entry.
  assert.equal(needsRemoteStepUp('/api/accounts', 'GET'), false);
  assert.equal(needsRemoteStepUp('/api/accounts/grok/apikey', 'POST'), true, 'CONTROL: the add route is gated the same way');
});
