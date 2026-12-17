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
    [nodePath.join(SANDBOX, grokAccounts.DIR_PREFIX + 'nosuch'), /not a Grok key account Kosmos made/],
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

test('a symlinked account folder is refused', { skip: process.platform === 'win32' ? 'symlinks need elevation on Windows' : false }, async () => {
  const target = account(grokAccounts, 'realtarget', 'xai-target-key-1');
  const link = nodePath.join(SANDBOX, grokAccounts.DIR_PREFIX + 'linked');
  fs.symlinkSync(target, link);
  const r = await post('/api/accounts/grok/key', { dir: link, key: 'xai-anykey-11389abcd' });
  assert.equal(r.status, 400);
  assert.equal(keyOf(grokAccounts, target), 'xai-target-key-1', 'the key was written through the link');
});

test('a request without a dir or a key is refused', async () => {
  for (const body of [{ key: 'xai-x-11389abcd' }, { dir: account(grokAccounts, 'nokey', null) }, null]) {
    const r = await post('/api/accounts/grok/key', body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test('the route needs a remote step-up, as the add route does (a key left on this computer)', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'server.js'), 'utf8');
  for (const route of ['POST /api/accounts/gemini/key', 'POST /api/accounts/grok/key']) {
    assert.ok(src.includes(`'${route}'`), route + ' is not in the step-up list');
  }
});
