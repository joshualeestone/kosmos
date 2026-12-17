'use strict';
/**
 * #7206: accounts for providers whose endpoint speaks Claude Code's API (DeepSeek first). An account is
 * ~/.kosmos-<vendor>-<label> holding kosmos-vendor.json (mode 600), never a Claude account. These pin what is
 * stored and refused, that the key is only ever sent to the vendor (never api.anthropic.com), the live check's
 * verdicts, and the launch environment the supervisor applies.
 *
 *   node --test engine/anthropiccompat-7206.test.js
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-7206-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
const compat = require('./anthropiccompat');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378

test.after(() => { compat.setFetcher(null); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const KEY = 'sk-deepseek-0123456789abcdef';
const GOOD = { vendor: 'deepseek', model: 'deepseek-chat', key: KEY };
let n = 0;
function account(ep) {
  const dir = nodePath.join(SANDBOX, compat.dirPrefix('deepseek') + 'a' + (++n));
  compat.storeAccount(dir, ep || GOOD);
  return dir;
}
function answering(reply) {
  const calls = [];
  compat.setFetcher(async (url, init) => {
    calls.push({ url, auth: init.headers.authorization });
    if (reply === 'throw') throw new Error('ECONNREFUSED with a path /Users/someone in it');
    return reply;
  });
  return calls;
}
const models = (...ids) => ({ status: 200, body: { object: 'list', data: ids.map((id) => ({ id })) } });

test('the table: every vendor has an https address, an https check address and a default model', () => {
  for (const v of Object.values(compat.VENDORS)) {
    if (compat.kindOf(v) === 'aws') continue;   // #9760: an AWS row has no address of its own (its own test below)
    assert.match(v.baseUrl, /^https:\/\//, v.id);
    assert.match(v.checkUrl, /^https:\/\//, v.id);
    assert.ok(v.models.length > 0, v.id);
    // The key goes to the vendor only: no row points at Anthropic.
    assert.doesNotMatch(v.baseUrl + v.checkUrl, /anthropic\.com/, v.id);
  }
  assert.equal(compat.VENDORS.deepseek.baseUrl, 'https://api.deepseek.com/anthropic');
});

test('a folder is a vendor account by its name; a Claude folder never is', () => {
  assert.equal(compat.vendorOfName(nodePath.join(SANDBOX, '.kosmos-deepseek-work')), 'deepseek');
  assert.equal(compat.isCompatHome(nodePath.join(SANDBOX, '.kosmos-deepseek-work')), true);
  for (const not of ['.claude', '.claude-work', '.kosmos-deepseek-', '.kosmos-qwen-local', '.removed-kosmos-deepseek-x', 'kosmos-deepseek-x']) {
    assert.equal(compat.isCompatHome(nodePath.join(SANDBOX, not)), false, not);
  }
  assert.equal(compat.isCompatHome(''), false);
  assert.equal(compat.isCompatHome(null), false);
});

test('accountProblem accepts a good account and refuses what cannot work, in words a person can act on', () => {
  assert.equal(compat.accountProblem(GOOD), null);
  assert.equal(compat.accountProblem({ ...GOOD, model: 'deepseek-reasoner' }), null);
  assert.match(compat.accountProblem({ ...GOOD, vendor: 'anthropic' }), /no provider Kosmos knows/);
  assert.match(compat.accountProblem({ ...GOOD, model: 'claude-sonnet-5' }), /DeepSeek has no model called claude-sonnet-5/);
  assert.match(compat.accountProblem({ ...GOOD, key: '' }), /no DeepSeek key/);
  assert.match(compat.accountProblem({ ...GOOD, key: 'sk with space' }), /does not look like a key/);
  assert.match(compat.accountProblem({ ...GOOD, key: 'sk\u0007bell' }), /does not look like a key/);
  assert.match(compat.accountProblem({ ...GOOD, key: 'k'.repeat(4097) }), /too long/);
  // Review 1: a character a header cannot carry (a curly apostrophe pasted from a web page) is refused, not stored.
  assert.match(compat.accountProblem({ ...GOOD, key: 'sk-abc\u2019def' }), /plain letters, digits and symbols/);
  assert.match(compat.accountProblem(null), /no provider/);
});

test('review 2: an inherited name is never a vendor, and one bad folder never takes the list down', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.equal(compat.vendorOf(name), null, name);
    assert.match(compat.accountProblem({ ...GOOD, vendor: name }), /no provider Kosmos knows/, name);
    assert.equal(compat.dirForLabel(name, 'x').ok, false, name);
  }
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-7206-proto-'));
  const prev = process.env.AGENT_WORKFORCE_HOME;
  process.env.AGENT_WORKFORCE_HOME = home;
  try {
    compat.storeAccount(nodePath.join(home, '.kosmos-deepseek-good'), GOOD);
    const bad = nodePath.join(home, '.kosmos-deepseek-bad');
    fs.mkdirSync(bad);
    fs.writeFileSync(compat.endpointFile(bad), JSON.stringify({ vendor: 'constructor', model: 'x', key: KEY }));
    let rows;
    assert.doesNotThrow(() => { rows = compat.list(); }, 'a hand-edited file threw inside list()');
    assert.deepEqual(rows.map((r) => r.label).sort(), ['bad', 'good']);
    assert.match(rows.find((r) => r.label === 'bad').accountProblem, /no provider Kosmos knows/);
  } finally { process.env.AGENT_WORKFORCE_HOME = prev; fs.rmSync(home, { recursive: true, force: true }); }
});

test('storeAccount writes mode 600 under a mode 700 folder, and reads back exactly what was stored', { skip: NO_POSIX_MODES }, () => {
  const dir = account();
  assert.equal(fs.statSync(compat.endpointFile(dir)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.deepEqual(compat.readAccount(dir), { kind: 'ok', account: GOOD });
});

test('storeAccount refuses a bad account, a folder named for another vendor, and a symlinked folder', () => {
  assert.throws(() => compat.storeAccount(nodePath.join(SANDBOX, '.kosmos-deepseek-bad'), { ...GOOD, key: '' }), /no DeepSeek key/);
  assert.throws(() => compat.storeAccount(nodePath.join(SANDBOX, '.claude-sneaky'), GOOD), /named for its provider/);
  const real = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-7206-real-'));
  const link = nodePath.join(SANDBOX, '.kosmos-deepseek-linked');
  fs.symlinkSync(real, link);
  assert.throws(() => compat.storeAccount(link, GOOD), /must not be a symlink/);
  assert.equal(fs.existsSync(nodePath.join(real, compat.ENDPOINT_BASENAME)), false, 'the key landed through the link');
});

/* The folder-versus-file vendor check in readAccount cannot be reached while the table has one vendor (any other
   vendor is refused first as unknown). It gets its test in slice 2, when GLM is the second row. */
test('readAccount keeps absent, unreadable and invalid apart (a hand-edited model the vendor lacks is invalid)', () => {
  const empty = nodePath.join(SANDBOX, '.kosmos-deepseek-empty');
  fs.mkdirSync(empty);
  assert.deepEqual(compat.readAccount(empty), { kind: 'absent' });
  const junk = nodePath.join(SANDBOX, '.kosmos-deepseek-junk');
  fs.mkdirSync(junk);
  fs.writeFileSync(compat.endpointFile(junk), '{not json');
  assert.deepEqual(compat.readAccount(junk), { kind: 'unreadable' });
  const hand = account();
  fs.writeFileSync(compat.endpointFile(hand), JSON.stringify({ ...GOOD, model: 'gpt-5' }));
  assert.equal(compat.readAccount(hand).kind, 'invalid');
});

test('list finds vendor accounts only: never a Claude folder, a symlink, or a file named like an account', () => {
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-7206-list-'));
  const prev = process.env.AGENT_WORKFORCE_HOME;
  process.env.AGENT_WORKFORCE_HOME = home;
  try {
    compat.storeAccount(nodePath.join(home, '.kosmos-deepseek-work'), GOOD);
    fs.mkdirSync(nodePath.join(home, '.claude-work'));
    fs.writeFileSync(nodePath.join(home, '.claude-work', compat.ENDPOINT_BASENAME), JSON.stringify(GOOD));
    fs.writeFileSync(nodePath.join(home, '.kosmos-deepseek-file'), 'x');
    fs.symlinkSync(nodePath.join(home, '.kosmos-deepseek-work'), nodePath.join(home, '.kosmos-deepseek-link'));
    const rows = compat.list();
    assert.deepEqual(rows.map((r) => r.label), ['work']);
    assert.equal(rows[0].provider, 'deepseek');
    assert.equal(rows[0].providerName, 'DeepSeek');
    assert.equal(rows[0].authMode, 'key');
    assert.equal(rows[0].keyTail, 'cdef');
    assert.equal(JSON.stringify(rows).includes(KEY), false, 'a listed row carries the whole key');
    assert.deepEqual(compat.list('deepseek').map((r) => r.label), ['work']);
    assert.deepEqual(compat.list('glm'), []);
  } finally { process.env.AGENT_WORKFORCE_HOME = prev; fs.rmSync(home, { recursive: true, force: true }); }
});

test('the live check sends the key to the VENDOR only (never api.anthropic.com), as a Bearer key', async () => {
  compat.resetLiveCacheForTest();
  const calls = answering(models('deepseek-chat', 'deepseek-reasoner'));
  const r = await compat.checkLive(account());
  assert.equal(r.state, compat.STATE.CONNECTED);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.deepseek.com/models');
  assert.equal(calls[0].auth, 'Bearer ' + KEY);
  assert.doesNotMatch(calls.map((c) => c.url).join(' '), /anthropic\.com/);
});

test('the live verdicts: NONE only on the vendor\'s own answer, UNKNOWN for everything else', async () => {
  const verdict = async (reply, ep) => { compat.resetLiveCacheForTest(); answering(reply); return compat.checkLive(account(ep)); };
  assert.equal((await verdict({ status: 401, body: null })).state, compat.STATE.NONE);
  assert.match((await verdict({ status: 401, body: null })).because, /DeepSeek did not accept this key/);
  assert.equal((await verdict({ status: 403, body: null })).state, compat.STATE.NONE);
  const missing = await verdict(models('deepseek-chat'), { ...GOOD, model: 'deepseek-reasoner' });
  assert.equal(missing.state, compat.STATE.NONE);
  assert.match(missing.because, /does not offer deepseek-reasoner/);
  assert.equal((await verdict({ status: 500, body: null })).state, compat.STATE.UNKNOWN);
  assert.equal((await verdict({ status: 302, body: null })).state, compat.STATE.UNKNOWN, 'a redirect is not followed and not a NONE');
  assert.equal((await verdict({ status: 200, body: { nope: 1 } })).state, compat.STATE.UNKNOWN);
  const down = await verdict('throw');
  assert.equal(down.state, compat.STATE.UNKNOWN);
  assert.doesNotMatch(down.because, /ECONNREFUSED|\/Users\//, 'a raw error reached the person');
});

test('checkLive on a folder with no account, or a broken one, never asks the vendor', async () => {
  compat.resetLiveCacheForTest();
  const calls = answering(models('deepseek-chat'));
  const empty = nodePath.join(SANDBOX, '.kosmos-deepseek-none');
  fs.mkdirSync(empty);
  assert.equal((await compat.checkLive(empty)).state, compat.STATE.NONE);
  assert.equal(calls.length, 0);
});

test('launchEnv points Claude Code at the vendor with the key and the model, and refuses a broken account', () => {
  const r = compat.launchEnv(account({ ...GOOD, model: 'deepseek-reasoner' }));
  assert.equal(r.ok, true);
  assert.equal(r.model, 'deepseek-reasoner');
  assert.equal(r.env.ANTHROPIC_BASE_URL, 'https://api.deepseek.com/anthropic');
  assert.equal(r.env.ANTHROPIC_AUTH_TOKEN, KEY);
  assert.equal(r.env.ANTHROPIC_MODEL, 'deepseek-reasoner');
  assert.equal(r.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, '1', 'Claude Code\'s own background requests would go to Anthropic');
  // Never ANTHROPIC_API_KEY: Claude Code would also try it against its own sign-in, and the supervisor unsets it.
  assert.equal('ANTHROPIC_API_KEY' in r.env, false);
  // Every variable the launch sets is one the supervisor unsets first.
  for (const k of Object.keys(r.env)) assert.ok(compat.LAUNCH_VARS.includes(k), k + ' is set but not in LAUNCH_VARS');
  const empty = nodePath.join(SANDBOX, '.kosmos-deepseek-nokey');
  fs.mkdirSync(empty);
  const no = compat.launchEnv(empty);
  assert.equal(no.ok, false);
  assert.equal(no.because, 'this DeepSeek account cannot be used: it has no key set up');
});

test('review 4: a linked folder is not an account to any reader (list, check, launch), however it is named', async () => {
  const real = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-7206-realdir-'));
  compat.storeAccount(nodePath.join(real, '.kosmos-deepseek-x'), GOOD);   // a real account, somewhere else
  const linked = nodePath.join(SANDBOX, '.kosmos-deepseek-dirlink');
  fs.symlinkSync(nodePath.join(real, '.kosmos-deepseek-x'), linked);
  assert.equal(compat.readAccount(linked).kind, 'invalid');
  assert.equal(compat.launchEnv(linked).ok, false);
  compat.resetLiveCacheForTest();
  const calls = answering(models('deepseek-chat'));
  assert.equal((await compat.checkLive(linked)).state, compat.STATE.NONE);
  assert.equal(calls.length, 0, 'a linked folder\'s key was sent to the vendor');
});

test('launchEnv refuses an account file that is a link', () => {
  const dir = nodePath.join(SANDBOX, '.kosmos-deepseek-filelink');
  fs.mkdirSync(dir);
  const elsewhere = nodePath.join(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-7206-el-')), 'ep.json');
  fs.writeFileSync(elsewhere, JSON.stringify(GOOD));
  fs.symlinkSync(elsewhere, compat.endpointFile(dir));
  const r = compat.launchEnv(dir);
  assert.equal(r.ok, false);
  assert.match(r.because, /is a link/);
});

test('the supervisor entry prints NUL-separated NAME=VALUE pairs, or the refusal with exit 2', () => {
  const script = nodePath.join(__dirname, 'anthropiccompat.js');
  const dataOn = nodePath.join(SANDBOX, 'cli-data-on'); require('../test-support/compat-switch').setAt(dataOn, true);   // slice 1b: launch-env obeys the switch
  const on = { ...process.env, AGENT_WORKFORCE_DATA: dataOn };
  /* kosmos#9315: vendor providers are switched on only on macOS (enabled() answers only on darwin), so on any other host
     the switch on still refuses: exit 2 and the refusal sentence, never the key's NAME=VALUE pairs. Pinned, not skipped.
     The no-key half below is reached only on macOS, where the switch can be on. */
  if (process.platform !== 'darwin') {
    let rc = 0; let said = '';
    try { execFileSync(process.execPath, [script, 'launch-env', account()], { encoding: 'utf8', env: on }); } catch (e) { rc = e.status; said = String(e.stdout); }
    assert.equal(rc, 2, 'launch-env did not refuse off macOS');
    // The whole sentence: the vendor is named from the folder, never the "That provider" fallback.
    assert.equal(said, `${compat.notYet('deepseek')}, so this agent was not started on it`);
    assert.ok(!said.startsWith('That provider'), 'the refusal did not name the vendor');
    assert.ok(!said.includes('\0') && !said.includes(KEY), 'the refusal carried the key');
    return;
  }
  const out = execFileSync(process.execPath, [script, 'launch-env', account()], { encoding: 'utf8', env: on });
  const pairs = out.split('\0').filter(Boolean);
  assert.ok(pairs.includes('ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic'));
  assert.ok(pairs.includes('ANTHROPIC_AUTH_TOKEN=' + KEY));
  assert.ok(out.endsWith('\0'));
  const empty = nodePath.join(SANDBOX, '.kosmos-deepseek-cli-none');
  fs.mkdirSync(empty);
  let rc = 0; let said = '';
  try { execFileSync(process.execPath, [script, 'launch-env', empty], { encoding: 'utf8', env: on }); } catch (e) { rc = e.status; said = String(e.stdout); }
  assert.equal(rc, 2);
  assert.equal(said, 'this DeepSeek account cannot be used: it has no key set up');
});

test('a vendor account folder is never a Qwen home (the two keep different account files)', () => {
  const qwen = require('./qwenaccounts');
  assert.notEqual(compat.ENDPOINT_BASENAME, qwen.ENDPOINT_BASENAME);
  const dir = account();
  assert.equal(qwen.isEndpointHome(dir), false, 'Qwen reads a DeepSeek folder as its own endpoint home');
  assert.equal(qwen.isQwenHome(dir), false);
});

test('slice 1b: the switch is OFF by default, ON only by the marker (no variable), and never on off a Mac', () => {
  // Round 6: every marker write goes through the helper, whose guard refuses a folder outside the temp folder.
  const sw = require('../test-support/compat-switch');
  const prev = process.env.AGENT_WORKFORCE_COMPAT_PROVIDERS;
  try {
    sw.set(false);
    assert.equal(compat.enabled('darwin'), false, 'on by default');
    // Review 3: the old variable is gone; it reached the board but never an agent's launch, so it must do nothing.
    process.env.AGENT_WORKFORCE_COMPAT_PROVIDERS = '1';
    assert.equal(compat.enabled('darwin'), false, 'the environment variable still turns it on');
    delete process.env.AGENT_WORKFORCE_COMPAT_PROVIDERS;
    sw.set(true);
    assert.equal(compat.enabled('darwin'), true, 'the marker does not turn it on');
    assert.equal(compat.enabled('win32'), false, 'on on Windows, whose launch does not point an agent at a vendor');
    assert.equal(compat.enabled('linux'), false);
  } finally {
    sw.set(false);
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_COMPAT_PROVIDERS; else process.env.AGENT_WORKFORCE_COMPAT_PROVIDERS = prev;
  }
  assert.equal(compat.notYet('deepseek'), 'DeepSeek is not available in Kosmos yet');
});

test('1b review 2: launch-env refuses while the switch is off (a kill switch for an agent made while it was on)', () => {
  const script = nodePath.join(__dirname, 'anthropiccompat.js');
  const dataOff = nodePath.join(SANDBOX, 'cli-data-off'); fs.mkdirSync(dataOff, { recursive: true });
  const off = { ...process.env, AGENT_WORKFORCE_DATA: dataOff };
  let rc = 0; let said = '';
  try { execFileSync(process.execPath, [script, 'launch-env', account()], { encoding: 'utf8', env: off }); } catch (e) { rc = e.status; said = String(e.stdout); }
  assert.equal(rc, 2);
  assert.equal(said, 'DeepSeek is not available in Kosmos yet, so this agent was not started on it');
  assert.equal(said.includes(KEY), false);
});

test('review 4: the test switch helper never touches a data folder outside the temp folder', () => {
  const sw = require('../test-support/compat-switch');
  assert.throws(() => sw.setAt(undefined, true), /absolute path/);
  assert.throws(() => sw.setAt('', true), /absolute path/);
  assert.throws(() => sw.setAt('relative/dir', true), /absolute path/);
  assert.throws(() => sw.setRoot(nodePath.join(os.homedir(), 'Library', 'Application Support', 'Kosmos'), false), /outside the temp folder/);
  // CONTROL: a sandbox folder is fine.
  const ok = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-7206-guard-'));
  assert.doesNotThrow(() => sw.setAt(ok, true));
  assert.equal(fs.existsSync(sw.markerAt(sw.rootFor(ok))), true);
});

test('#7206 slice 2a: GLM is a row of the same table, checked at the Coding Plan model list, launched at Z.ai', async () => {
  const g = compat.VENDORS.glm;
  assert.deepEqual([g.id, g.name, g.baseUrl, g.checkUrl, g.models[0]],
    ['glm', 'Z.ai GLM', 'https://api.z.ai/api/anthropic', 'https://api.z.ai/api/coding/paas/v4/models', 'glm-5.3']);
  /* Never the Anthropic address as the check: measured, it answers 200 for any key. */
  assert.notEqual(g.checkUrl, g.baseUrl);
  assert.doesNotMatch(g.checkUrl, /\/api\/anthropic/);
  const dir = nodePath.join(SANDBOX, compat.dirPrefix('glm') + 'g' + (++n));
  compat.storeAccount(dir, { vendor: 'glm', model: 'glm-5.3', key: 'zai-key-0123456789' });
  compat.resetLiveCacheForTest();
  const calls = answering(models('glm-5.3', 'glm-5.3-flash'));
  assert.equal((await compat.checkLive(dir)).state, compat.STATE.CONNECTED);
  assert.deepEqual([calls[0].url, calls[0].auth], ['https://api.z.ai/api/coding/paas/v4/models', 'Bearer zai-key-0123456789']);
  const env = compat.launchEnv(dir);
  assert.deepEqual([env.ok, env.env.ANTHROPIC_BASE_URL, env.env.ANTHROPIC_MODEL], [true, 'https://api.z.ai/api/anthropic', 'glm-5.3']);
});

test('#7206 2a review 1: each vendor has its own switch; none means any; an unknown vendor is never on', () => {
  const sw = require('../test-support/compat-switch');
  sw.set(false); sw.setVendor('glm', false);
  try {
    assert.deepEqual([compat.enabled('darwin'), compat.enabled('darwin', 'deepseek'), compat.enabled('darwin', 'glm')], [false, false, false]);
    sw.set(true);
    assert.deepEqual([compat.enabled('darwin'), compat.enabled('darwin', 'deepseek'), compat.enabled('darwin', 'glm')], [true, true, false], 'GLM came on with DeepSeek');
    sw.set(false); sw.setVendor('glm', true);
    assert.deepEqual([compat.enabled('darwin'), compat.enabled('darwin', 'deepseek'), compat.enabled('darwin', 'glm')], [true, false, true]);
    assert.equal(compat.enabled('darwin', 'toString'), false);
    assert.equal(compat.enabled('darwin', undefined), false, 'a vendor slot passed empty read as any vendor');   // review 4: fails closed
    assert.equal(compat.enabled('win32', 'glm'), false, 'never on off a Mac');
  } finally { sw.set(false); sw.setVendor('glm', false); }
});

test('#7206 2b: GLM is on exactly when its own switch is, with no other condition (the 2a page hold is gone)', () => {
  const sw = require('../test-support/compat-switch');
  assert.equal(compat.enabled('darwin', 'glm'), false, 'GLM is on with its switch off');
  sw.setVendor('glm', true);
  try {
    assert.equal(compat.enabled('darwin', 'glm'), true, 'GLM\'s own switch did not turn it on');
    assert.equal(compat.anyEnabled('darwin'), true, 'GLM\'s switch alone is not "any vendor"');
    assert.equal(compat.enabled('darwin', 'deepseek'), false, 'GLM\'s switch turned DeepSeek on');
    assert.equal(compat.enabled('win32', 'glm'), false, 'GLM is on off a Mac');
    assert.equal('pageReady' in compat.VENDORS.glm, false, 'the GLM row still carries a page hold');
  } finally { sw.setVendor('glm', false); }
  assert.equal(compat.enabled('darwin', 'glm'), false, 'CONTROL: GLM stayed on after its switch went off');
});

test('#7206 slice 3: MiniMax is a third row, on exactly when its own switch (compat-minimax-on) is', () => {
  const sw = require('../test-support/compat-switch');
  const v = compat.VENDORS.minimax;
  assert.deepEqual([v.id, v.name, v.baseUrl, v.checkUrl], ['minimax', 'MiniMax', 'https://api.minimax.io/anthropic', 'https://api.minimax.io/v1/models']);
  assert.equal(compat.markerFor('minimax'), 'compat-minimax-on');
  assert.equal(compat.enabled('darwin', 'minimax'), false, 'MiniMax is on with its switch off');
  sw.set(true); sw.setVendor('glm', true);
  try { assert.equal(compat.enabled('darwin', 'minimax'), false, 'DeepSeek\'s or GLM\'s switch turned MiniMax on'); }
  finally { sw.set(false); sw.setVendor('glm', false); }
  sw.setVendor('minimax', true);
  try {
    assert.deepEqual([compat.enabled('darwin', 'minimax'), compat.enabled('darwin', 'deepseek'), compat.enabled('darwin', 'glm')], [true, false, false]);
    assert.equal(compat.enabled('win32', 'minimax'), false, 'never on off a Mac');
  } finally { sw.setVendor('minimax', false); }
  assert.equal(compat.enabled('darwin', 'minimax'), false, 'CONTROL: MiniMax stayed on after its switch went off');
});

test('#9793: Kimi is a fourth row, on exactly when its own switch (compat-kimi-on) is', () => {
  const sw = require('../test-support/compat-switch');
  const v = compat.VENDORS.kimi;
  assert.deepEqual([v.id, v.name, v.baseUrl, v.checkUrl], ['kimi', 'Kimi', 'https://api.moonshot.ai/anthropic', 'https://api.moonshot.ai/v1/models']);
  assert.deepEqual([...v.models], ['kimi-k3', 'kimi-k3.1-pro']);
  assert.equal(v.keyPage, 'https://platform.kimi.ai/console/api-keys');
  assert.equal(compat.markerFor('kimi'), 'compat-kimi-on');
  assert.equal(compat.enabled('darwin', 'kimi'), false, 'Kimi is on with its switch off');
  sw.set(true); sw.setVendor('glm', true); sw.setVendor('minimax', true);
  try { assert.equal(compat.enabled('darwin', 'kimi'), false, 'another vendor\'s switch turned Kimi on'); }
  finally { sw.set(false); sw.setVendor('glm', false); sw.setVendor('minimax', false); }
  sw.setVendor('kimi', true);
  try {
    assert.deepEqual([compat.enabled('darwin', 'kimi'), compat.enabled('darwin', 'deepseek'), compat.enabled('darwin', 'glm'), compat.enabled('darwin', 'minimax')], [true, false, false, false]);
    assert.equal(compat.enabled('win32', 'kimi'), false, 'never on off a Mac');
  } finally { sw.setVendor('kimi', false); }
  assert.equal(compat.enabled('darwin', 'kimi'), false, 'CONTROL: Kimi stayed on after its switch went off');
  /* The folder's name says whose it is, and the old coming-soon menu value was never a vendor. */
  assert.equal(compat.vendorOfName('/h/.kosmos-kimi-work'), 'kimi');
  assert.equal(compat.vendorOfName('/h/.kosmos-moonshot-work'), null);
});

/* #9760 piece 1: the AWS Bedrock row. */
test('#9760: the Bedrock row has no address and no key page; its models are Bedrock ids and its regions are fixed', () => {
  const v = compat.VENDORS.bedrock;
  assert.equal(compat.kindOf(v), 'aws');
  assert.equal(v.baseUrl, null); assert.equal(v.checkUrl, null); assert.equal(v.keyPage, null);
  // The exact ids, as Claude Code 2.1.351 names them for Bedrock (read from the installed program 2026-12-17). A change
  // here is a deliberate edit of the row; no live AWS account has confirmed them yet (#9760 piece 1c).
  assert.deepEqual([...v.models], ['us.anthropic.claude-sonnet-5-5', 'us.anthropic.claude-opus-5-5', 'us.anthropic.claude-haiku-5-5']);
  // Each tier is named, and is one of the row's models.
  for (const t of ['sonnet', 'opus', 'haiku']) { assert.ok(v.models.includes(v.tiers[t]), t); assert.match(v.tiers[t], new RegExp(t)); }
  assert.ok(v.regions.length > 0);
  for (const id of ['deepseek', 'glm', 'minimax', 'kimi']) assert.equal(compat.kindOf(compat.VENDORS[id]), 'key', id);
});

test('#9760: a Bedrock account is a profile and a region; a key, a bad profile or a region outside the row is refused', () => {
  const ok = { vendor: 'bedrock', model: 'us.anthropic.claude-sonnet-5-5', profile: 'acme.dev_1-x', region: 'us-east-1' };
  assert.equal(compat.accountProblem(ok), null);
  assert.match(compat.accountProblem({ ...ok, key: 'sk-whatever-0123456789' }), /holds no key/);
  assert.match(compat.accountProblem({ ...ok, profile: '' }), /names no AWS profile/);
  for (const p of ['a b', 'x;y', 'x"y', "x'y", 'x$y', 'x'.repeat(65), 'a\nb', 'a\tb']) assert.match(compat.accountProblem({ ...ok, profile: p }), /AWS profile name/, JSON.stringify(p));
  for (const p of ['me@corp.com', 'org/admin', 'acct:role', 'a+b=c,d']) assert.equal(compat.accountProblem({ ...ok, profile: p }), null, p);   // SSO names
  assert.match(compat.accountProblem({ ...ok, region: 'eu-west-1' }), /not offered here in eu-west-1/);
  assert.match(compat.accountProblem({ ...ok, model: 'deepseek-chat' }), /no model called/);
  // Control: a key vendor still needs its key, and is not asked for a profile.
  assert.match(compat.accountProblem({ vendor: 'deepseek', model: 'deepseek-chat', key: '' }), /no DeepSeek key/);
});

test('#9760: a stored Bedrock account round-trips with no key field, lists as an aws row, and launches on Bedrock', async () => {
  const dir = nodePath.join(SANDBOX, '.kosmos-bedrock-rt');
  compat.storeAccount(dir, { vendor: 'bedrock', model: 'us.anthropic.claude-opus-5-5', profile: 'acme', region: 'us-east-2' });
  const raw = JSON.parse(fs.readFileSync(nodePath.join(dir, 'kosmos-vendor.json'), 'utf8'));
  assert.deepEqual(raw, { vendor: 'bedrock', model: 'us.anthropic.claude-opus-5-5', profile: 'acme', region: 'us-east-2' });
  if (!NO_POSIX_MODES) assert.equal((fs.statSync(nodePath.join(dir, 'kosmos-vendor.json')).mode & 0o777), 0o600);   // Windows keeps no POSIX modes
  const row = compat.list('bedrock').find((a) => a.dir === dir);
  assert.ok(row, 'the account is not listed');
  assert.equal(row.authMode, 'aws'); assert.equal(row.keyTail, null);
  assert.equal(row.awsProfile, 'acme'); assert.equal(row.awsRegion, 'us-east-2'); assert.equal(row.accountProblem, null);
  assert.deepEqual(compat.identityOf(dir), { authMode: 'aws' });
  const l = compat.launchEnv(dir);
  assert.equal(l.ok, true); assert.equal(l.model, 'us.anthropic.claude-opus-5-5');
  assert.equal(l.env.ANTHROPIC_DEFAULT_OPUS_MODEL, 'us.anthropic.claude-opus-5-5'); assert.equal(l.env.ANTHROPIC_SMALL_FAST_MODEL, 'us.anthropic.claude-haiku-5-5');
  assert.equal(l.env.CLAUDE_CODE_USE_BEDROCK, '1'); assert.equal(l.env.AWS_PROFILE, 'acme'); assert.equal(l.env.AWS_REGION, 'us-east-2');
  assert.equal('ANTHROPIC_AUTH_TOKEN' in l.env, false); assert.equal('ANTHROPIC_BASE_URL' in l.env, false);
  for (const k of Object.keys(l.env)) assert.ok(compat.LAUNCH_VARS.includes(k), k + ' is set but not a launch variable, so nothing removes an inherited one');
  for (const k of ['CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_MANTLE', 'CLAUDE_CODE_USE_GATEWAY', 'ANTHROPIC_AWS_API_KEY']) assert.ok(compat.LAUNCH_VARS.includes(k), k);
  // Piece 1b: with its switch on, listLive offers the row to the page. Compat vendors are offered on macOS only
  // (enabled() is false on any other platform), so elsewhere the row stays off the page.
  const sw = require('../test-support/compat-switch');
  sw.setVendor('bedrock', true);
  try {
    assert.equal(compat.enabled('darwin', 'bedrock'), true, 'CONTROL: the switch is on');
    assert.equal((await compat.listLive()).some((r) => r.provider === 'bedrock'), process.platform === 'darwin',
      'piece 1b: a Bedrock row under its own switch is listed to the page on macOS, and only there');
  } finally { sw.setVendor('bedrock', false); }
});

test('#9760: awsLabel names an unnamed Bedrock account by profile and region, fingerprinting what it cannot spell; awsNamed says which rows it named', () => {
  assert.equal(compat.awsLabel('acme', 'us-east-1'), 'acme-us-east-1');
  const upper = compat.awsLabel('Acme', 'us-east-1');
  assert.match(upper, /^acme-us-east-1-[0-9a-f]{8}$/);
  assert.notEqual(upper, compat.awsLabel('acme', 'us-east-1'), 'Acme and acme share a folder');
  assert.notEqual(compat.awsLabel('a/b', 'us-east-1'), compat.awsLabel('a-b', 'us-east-1'), 'a/b and a-b share a folder');
  // Every region Bedrock is offered in has one shape (xx-word-N), so the label always ends in the region and two
  // spellable profiles never meet: acme-us in us-east-1 and acme in us-east-1 differ. A region of another shape
  // added to the list would break that, so it fails here first.
  for (const r of compat.vendorOf('bedrock').regions) assert.match(r, /^[a-z]{2}-[a-z]+-[0-9]$/, 'a Bedrock region of a new shape: check awsLabel still keeps profiles apart');
  assert.notEqual(compat.awsLabel('acme-us', 'us-east-1'), compat.awsLabel('acme', 'us-east-1'));
  assert.match(compat.accountProblem({ vendor: 'bedrock', model: 'us.anthropic.claude-opus-5-5', profile: 'acme-us', region: 'east-1' }) || '', /not offered here/);
  const ep = { vendor: 'bedrock', model: 'us.anthropic.claude-opus-5-5', profile: 'Acme', region: 'us-east-1' };
  const byAws = nodePath.join(SANDBOX, '.kosmos-bedrock-' + upper);
  const given = nodePath.join(SANDBOX, '.kosmos-bedrock-work');
  compat.storeAccount(byAws, ep); compat.storeAccount(given, ep);
  try {
    const rows = compat.list('bedrock');
    assert.equal(rows.find((a) => a.dir === byAws).awsNamed, true, 'a folder Kosmos named from the profile and region is not marked so');
    assert.equal(rows.find((a) => a.dir === given).awsNamed, false, 'a folder given a name is marked as named by Kosmos');
  } finally { for (const d of [byAws, given]) fs.rmSync(d, { recursive: true, force: true }); }
});

test('#9760: the Bedrock check is local: it reads only AWS section names, sends nothing, and never says connected', async () => {
  const awsHome = fs.mkdtempSync(nodePath.join(SANDBOX, 'awshome-'));
  const prevHome = process.env.AGENT_WORKFORCE_HOME;
  const sent = []; compat.setFetcher(async (url) => { sent.push(url); return { status: 200, body: { data: [] } }; });
  process.env.AGENT_WORKFORCE_HOME = awsHome;
  try {
    const ep = { vendor: 'bedrock', model: 'us.anthropic.claude-sonnet-5-5', profile: 'acme', region: 'us-west-2' };
    let r = await compat.validateLive(ep);
    assert.equal(r.state, compat.STATE.NONE); assert.match(r.because, /no AWS settings yet/);
    assert.equal(r.profileMissing, true, '#9760: the page reads this flag, not the words'); assert.equal(r.profileFound, undefined);
    fs.mkdirSync(nodePath.join(awsHome, '.aws'));
    fs.writeFileSync(nodePath.join(awsHome, '.aws', 'config'), '[default]\nregion = us-east-1\n[profile other]\nsso_start_url = https://x\n[profile noted] # team sso\n');
    r = await compat.validateLive(ep);
    assert.equal(r.state, compat.STATE.NONE); assert.match(r.because, /no profile called acme/);
    assert.equal(r.profileMissing, true);
    fs.appendFileSync(nodePath.join(awsHome, '.aws', 'config'), '[profile acme]\nsso_session = s\n');
    r = await compat.validateLive(ep);
    assert.equal(r.state, compat.STATE.UNKNOWN, 'a profile that exists is not proof AWS accepts it'); assert.equal(r.because, 'Set up');
    assert.equal(r.profileFound, true, '#9760: the saved message reads this flag'); assert.equal(r.profileMissing, undefined);
    // A credentials-file profile counts too; the default profile is named "default" in both files.
    fs.writeFileSync(nodePath.join(awsHome, '.aws', 'credentials'), '[keyed]\naws_access_key_id = AKIAEXAMPLE\n');
    assert.equal((await compat.validateLive({ ...ep, profile: 'keyed' })).state, compat.STATE.UNKNOWN);
    assert.equal((await compat.validateLive({ ...ep, profile: 'default' })).state, compat.STATE.UNKNOWN);
    assert.equal((await compat.validateLive({ ...ep, profile: 'noted' })).state, compat.STATE.UNKNOWN, 'a section line with a trailing comment');
    assert.deepEqual(sent, [], 'the Bedrock check sent a request');
    // The launch removes AWS_CONFIG_FILE, so the agent never reads a file it names: neither does the check.
    const elsewhere = nodePath.join(awsHome, 'elsewhere-config');
    fs.writeFileSync(elsewhere, '[profile onlythere]\n');
    const prevCfg = process.env.AWS_CONFIG_FILE; process.env.AWS_CONFIG_FILE = elsewhere;
    try { assert.equal((await compat.validateLive({ ...ep, profile: 'onlythere' })).state, compat.STATE.NONE); }
    finally { if (prevCfg === undefined) delete process.env.AWS_CONFIG_FILE; else process.env.AWS_CONFIG_FILE = prevCfg; }
    // Control: the same fetcher IS used by a key vendor, so the empty list above means something.
    await compat.validateLive({ vendor: 'deepseek', model: 'deepseek-chat', key: 'sk-0123456789abcdef' });
    assert.equal(sent.length, 1);
  } finally {
    compat.setFetcher(null);
    if (prevHome === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = prevHome;
  }
});
