'use strict';
/**
 * #7206: the vendor account routes (DeepSeek first) --
 *   POST   /api/accounts/compat        (add a key; the address is the vendor's, never the request's)
 *   DELETE /api/accounts/compat        (forget, or with remove:true delete)
 *   POST   /api/accounts/compat/check  (live check with the vendor)
 *   GET    /api/accounts               (carries the vendor rows, under the vendor, never as Claude)
 * The runner resolver is mocked (never the machine's claude) and the live check runs through setFetcher (never a real
 * vendor), the harness server.qwen-accounts-5977 uses.
 *
 *   node --test server.compat-accounts-7206.test.js
 */
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits
const SKIP_COMPAT_MAC = require('./test-support/skip-on-win32').skipOnWin32('it adds or checks a DeepSeek, Z.ai GLM, MiniMax or Kimi account, which the board refuses on Windows by design (those agents run on a Mac for now, server.js)');   // kosmos#8378
const SKIP_FAKE_TMUX = require('./test-support/skip-on-win32').skipOnWin32('it stages its fleet through test-support/fake-tmux.sh, a shell script Windows cannot run by its shebang, and on Windows the board reads its roster from claude agents --json instead; the route exists on Windows, so its coverage there is owed on kosmos#9262');   // kosmos#8378
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-compat-routes-7206-'));
const mkTemp = (p) => fs.mkdtempSync(nodePath.join(os.tmpdir(), p));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkTemp('aw-compat-workers-');
process.env.AGENT_WORKFORCE_PROJECTS = mkTemp('aw-compat-projects-');
process.env.AGENT_WORKFORCE_LAUNCH = mkTemp('aw-compat-launch-');
process.env.AGENT_WORKFORCE_GEMINI_HOME = nodePath.join(SANDBOX, '.gemini');
process.env.AGENT_WORKFORCE_GROK_HOME = nodePath.join(SANDBOX, '.grok');
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
// Slice 1b: vendor providers are off by default; these tests exercise the routes with the switch ON, and the switch's
// own test below turns it off.
require('./test-support/compat-switch').setAt(SANDBOX, true);   // the switch ON (the marker in this test's data folder)

const compat = require('./engine/anthropiccompat');
const runners = require('./engine/runners');
const { start, server } = require('./server');

const _origResolveBin = runners.resolveBin;
/* Shaped like the real resolveBin: Claude Code is filed under 'claude' (engine/runners.js); every other name answers
   present:false, so a route asking under another name (as 'anthropic') is caught. */
let claudeHere = true;
runners.resolveBin = (p) => (p === 'claude' && claudeHere
  ? { present: true, bin: '/mock/claude', managed: false, overridden: false }
  : { bin: null, present: false, managed: false, overridden: false });

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  runners.resolveBin = _origResolveBin;
  compat.setFetcher(null);
  try { server.close(); } catch { /* best effort */ }
  for (const d of [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});
test.afterEach(() => { compat.setFetcher(null); compat.resetLiveCacheForTest(); });

const post = (p, obj) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
const del = (p, obj) => fetch(base + p, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
const KEY = 'sk-deepseek-route-0123456789';
function vendorAnswers(reply) {
  const urls = [];
  compat.setFetcher(async (url) => { urls.push(url); if (reply === 'throw') throw new Error('ECONNREFUSED'); return reply; });
  return urls;
}
const hasModels = { status: 200, body: { data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] } };

test('slice 1b: with the switch OFF (the default) the add route refuses and GET offers nothing; ON is the control', { skip: SKIP_COMPAT_MAC }, async () => {
  const urls = vendorAnswers(hasModels);
  require('./test-support/compat-switch').setAt(SANDBOX, false);
  try {
    const status = await (await fetch(base + '/api/accounts/compat')).json();
    assert.deepEqual(status, { enabled: false, vendors: [] }, 'the page is offered a vendor while the switch is off');
    const r = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'offswitch' });
    assert.equal(r.status, 400);
    const b = await r.json();
    assert.equal(b.notYet, true);
    assert.equal(b.error, 'DeepSeek is not available in Kosmos yet');
    assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-deepseek-offswitch')), false);
    assert.deepEqual(urls, [], 'the key was sent to the vendor while the switch is off');
  } finally { require('./test-support/compat-switch').setAt(SANDBOX, true); }
  // CONTROL: on, the page is told which vendors exist.
  const on = await (await fetch(base + '/api/accounts/compat')).json();
  assert.equal(on.enabled, true);
  assert.deepEqual(on.vendors.map((v) => v.id), ['deepseek'], 'GLM was offered under DeepSeek\'s switch');   // #7206 2a review 1: one switch per vendor
});

test('add: with no Claude Code on the computer, nothing is stored and the person is told why', { skip: SKIP_COMPAT_MAC }, async () => {
  vendorAnswers(hasModels);
  claudeHere = false;
  try {
    const r = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'noclaude' });
    assert.equal(r.status, 400);
    const b = await r.json();
    assert.equal(b.needsRunner, true);
    assert.equal(b.provider, 'claude');
    assert.match(b.error, /could not find Claude Code, the runner DeepSeek agents use/);
    assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-deepseek-noclaude')), false);
  } finally { claudeHere = true; }
});

test('add: a key DeepSeek refuses stores nothing, and the key went to DeepSeek only', { skip: SKIP_COMPAT_MAC }, async () => {
  const urls = vendorAnswers({ status: 401, body: null });
  const r = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'refused' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /DeepSeek did not accept this key/);
  assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-deepseek-refused')), false, 'a refused key left a folder');
  assert.deepEqual(urls, ['https://api.deepseek.com/models']);
});

test('add: a good key is stored and listed under DeepSeek while the switch is on, never as a Claude account', { skip: SKIP_COMPAT_MAC }, async () => {
  const urls = vendorAnswers(hasModels);
  const r = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'work', baseUrl: 'https://elsewhere.example' });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.account.provider, 'deepseek');
  assert.equal(b.account.model, 'deepseek-chat');
  assert.equal(b.connection.state, compat.STATE.CONNECTED);
  // The request's address is ignored: the stored account names the vendor, whose address is the table's.
  assert.equal(JSON.stringify(compat.readAccount(nodePath.join(SANDBOX, '.kosmos-deepseek-work'))).includes('elsewhere'), false);
  assert.equal(urls.every((u) => u === 'https://api.deepseek.com/models'), true);
  // Slice 1b: with the switch ON (this file's default) the row is listed, under DeepSeek, never as a Claude account.
  vendorAnswers(hasModels);
  const list = await (await fetch(base + '/api/accounts')).json();
  const rows = list.accounts.filter((a) => a.dir === nodePath.join(SANDBOX, '.kosmos-deepseek-work'));
  assert.equal(rows.length, 1, 'the account is not listed exactly once');
  assert.equal(rows[0].provider, 'deepseek');
  assert.equal(rows[0].providerName, 'DeepSeek');
  assert.equal(JSON.stringify(list).includes(KEY), false, 'the list carries the key');
  // With the switch OFF: not listed, and the vendor is not asked (no key leaves this computer for a row nobody sees).
  require('./test-support/compat-switch').setAt(SANDBOX, false);
  try {
    compat.resetLiveCacheForTest();
    const asked = vendorAnswers(hasModels);
    const off = await (await fetch(base + '/api/accounts')).json();
    assert.equal(off.accounts.some((a) => a.provider === 'deepseek'), false, 'a DeepSeek row is listed while the switch is off');
    assert.deepEqual(asked, [], 'the account list sent a key to the vendor while the switch is off');
  } finally { require('./test-support/compat-switch').setAt(SANDBOX, true); }
  // Its own route still finds it.
  assert.equal(compat.list('deepseek').some((a) => a.label === 'work'), true);
});

test('add: a vendor that cannot be reached stores the account and says so; a second add of the name is refused', { skip: SKIP_COMPAT_MAC }, async () => {
  vendorAnswers('throw');
  const r = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'offline' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).connection.state, compat.STATE.UNKNOWN);
  vendorAnswers(hasModels);
  const again = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'offline' });
  assert.equal(again.status, 409);
  assert.match((await again.json()).error, /already a DeepSeek account called offline/);
});

test('add: an empty folder left by an add that died is reclaimed after a minute; a fresh one is still taken', { skip: SKIP_COMPAT_MAC }, async () => {
  vendorAnswers(hasModels);
  const old = nodePath.join(SANDBOX, '.kosmos-deepseek-leftover');
  fs.mkdirSync(old, { mode: 0o700 });
  const past = (Date.now() - 5 * 60 * 1000) / 1000;
  fs.utimesSync(old, past, past);
  const r = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'leftover' });
  assert.equal(r.status, 200, 'an abandoned claim kept the name taken: ' + (await r.clone().text()));
  // Review 2: the leftover is renamed aside (atomic, one winner), and nothing it leaves is listed as an account.
  assert.equal(fs.readdirSync(SANDBOX).filter((n) => n.includes('leftover') && n !== '.kosmos-deepseek-leftover' && !n.startsWith('.removed-kosmos-deepseek-')).length, 0);
  assert.equal(compat.list().filter((a) => a.label.includes('leftover')).length, 1);
  const fresh = nodePath.join(SANDBOX, '.kosmos-deepseek-racing');
  fs.mkdirSync(fresh, { mode: 0o700 });
  const r2 = await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'racing' });
  assert.equal(r2.status, 409, 'a claim under a minute old (another add in flight) was taken over');
});

test('add: an unknown vendor, a missing key, or a model the vendor lacks is refused before anything is asked', { skip: SKIP_COMPAT_MAC }, async () => {
  const urls = vendorAnswers(hasModels);
  for (const [body, want] of [
    [{ vendor: 'anthropic', key: KEY }, /does not know that provider/],
    [{ vendor: 'constructor', key: KEY }, /does not know that provider/],   // review 2: an inherited name
    [{ vendor: 'deepseek', key: '' }, /no DeepSeek key/],
    [{ vendor: 'deepseek', key: KEY, model: 'claude-sonnet-5' }, /DeepSeek has no model called claude-sonnet-5/],
  ]) {
    const r = await post('/api/accounts/compat', { ...body, label: 'bad' });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, want);
  }
  assert.deepEqual(urls, [], 'the vendor was asked about a request that was already refused');
});

test('check: asks the vendor for a listed account; an unknown folder is 404', { skip: SKIP_COMPAT_MAC }, async () => {
  vendorAnswers(hasModels);
  await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'checked' });
  compat.resetLiveCacheForTest();
  vendorAnswers({ status: 401, body: null });
  const r = await post('/api/accounts/compat/check', { dir: nodePath.join(SANDBOX, '.kosmos-deepseek-checked') });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).state, compat.STATE.NONE);
  // A real Claude folder (it exists, with a sign-in file) is not a vendor account, so the check refuses it.
  const claudeDir = nodePath.join(SANDBOX, '.claude-work');
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(nodePath.join(claudeDir, '.claude.json'), '{}');
  const missing = await post('/api/accounts/compat/check', { dir: claudeDir });
  assert.equal(missing.status, 404);
});

test('delete: forget sets the folder aside, remove deletes it; a Claude folder is never touched', { skip: SKIP_FAKE_TMUX }, async () => {
  vendorAnswers(hasModels);
  await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'gone' });
  await post('/api/accounts/compat', { vendor: 'deepseek', key: KEY, label: 'kept' });
  const dirGone = nodePath.join(SANDBOX, '.kosmos-deepseek-gone');
  const dirKept = nodePath.join(SANDBOX, '.kosmos-deepseek-kept');
  let r = await del('/api/accounts/compat', { dir: dirGone, remove: true });
  assert.equal(r.status, 200, await r.text());
  assert.equal(fs.existsSync(dirGone), false);
  r = await del('/api/accounts/compat', { dir: dirKept });
  assert.equal(r.status, 200);
  assert.equal(fs.existsSync(dirKept), false);
  assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.removed-kosmos-deepseek-kept')), true, 'forget did not set it aside');
  const claudeDir = nodePath.join(SANDBOX, '.claude-other');
  fs.mkdirSync(claudeDir, { recursive: true });
  r = await del('/api/accounts/compat', { dir: claudeDir, remove: true });
  assert.notEqual(r.status, 200);
  assert.equal(fs.existsSync(claudeDir), true, 'a Claude folder was deleted through the vendor route');
});

test('1b review 2: a DeepSeek agent reads as DeepSeek on the board (accountForAgent) and on the page (providerOf)', () => {
  const jobfix = require('./test-support/jobfixture');
  const create = require('./engine/create');
  const { accountForAgent } = require('./server');
  const bin = nodePath.join(SANDBOX, 'claude-7206'); fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const tmux = nodePath.join(SANDBOX, 'tmux-7206'); fs.writeFileSync(tmux, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const seed = (name, home) => {
    fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
    fs.mkdirSync(create.workerDir(name), { recursive: true });
    fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, bin, tmux, null, home, 'claude'), 'utf8');
  };
  const dsHome = nodePath.join(SANDBOX, '.kosmos-deepseek-board');
  compat.storeAccount(dsHome, { vendor: 'deepseek', model: 'deepseek-chat', key: KEY });
  const claudeHome = nodePath.join(SANDBOX, '.claude-board'); fs.mkdirSync(claudeHome, { recursive: true });
  seed('b7206-ds', dsHome);
  seed('b7206-claude', claudeHome);
  assert.equal((accountForAgent('b7206-ds', []) || {}).provider, 'deepseek');
  assert.equal((accountForAgent('b7206-claude', []) || {}).provider, undefined, 'CONTROL: a Claude agent carries no provider');

  const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];
  const at = script.indexOf('const providerOf = (a) =>');
  assert.ok(at > -1, 'providerOf moved in the page');
  // eslint-disable-next-line no-new-func
  const providerOf = new Function(script.slice(at, script.indexOf(';\n', at) + 1) + '\nreturn providerOf;')();
  assert.equal(providerOf({ runner: 'claude', account: { provider: 'deepseek' } }), 'deepseek');
  assert.equal(providerOf({ runner: 'claude', account: { provider: 'glm' } }), 'glm', '2b: a GLM agent reads as GLM');
  assert.equal(providerOf({ runner: 'claude', account: { provider: 'minimax' } }), 'minimax', 'slice 3: a MiniMax agent reads as MiniMax');
  assert.equal(providerOf({ runner: 'claude', account: { provider: 'kimi' } }), 'kimi', '#9793: a Kimi agent reads as Kimi');
  assert.equal(providerOf({ runner: 'claude', account: { dir: '/x/.claude-a' } }), 'anthropic', 'CONTROL');
  assert.equal(providerOf({ runner: 'codex', account: { provider: 'alibaba' } }), 'alibaba', 'CONTROL: Qwen unchanged');
});

test('1b review 3: a DeepSeek agent\'s model line names DeepSeek, never Claude', () => {
  const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];
  const at = script.indexOf('function modelLine(');
  assert.ok(at > -1, 'modelLine moved');
  // eslint-disable-next-line no-new-func
  const modelLine = new Function('cardStOf', script.slice(at, script.indexOf('\n}\n', at) + 2) + '\nreturn modelLine;')(() => ({ pres: 'on' }));
  assert.equal(modelLine({ runner: 'claude', account: { provider: 'deepseek' } }), 'DeepSeek');
  assert.equal(modelLine({ runner: 'claude', account: { provider: 'deepseek' }, modelName: 'deepseek-chat' }), 'deepseek-chat');
  assert.doesNotMatch(String(modelLine({ runner: 'claude', account: { dir: '/x/.claude-a' }, modelName: 'claude-sonnet-5' })), /DeepSeek/, 'CONTROL');
});

test('#7206 2a review 1: DeepSeek\'s switch on does not turn GLM on: GLM is refused, offered nowhere and sent no key; its own switch is the control', { skip: SKIP_COMPAT_MAC }, async () => {
  const urls = vendorAnswers({ status: 200, body: { data: [{ id: 'glm-5.3' }] } });
  const sw = require('./test-support/compat-switch');
  const r = await post('/api/accounts/compat', { vendor: 'glm', key: 'zai-route-key-0123456789', label: 'glmoff' });
  assert.equal(r.status, 400);
  const b = await r.json();
  assert.deepEqual([b.notYet, b.error], [true, 'Z.ai GLM is not available in Kosmos yet']);
  assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-glm-glmoff')), false, 'a GLM account was stored');
  assert.deepEqual(urls, [], 'a GLM key was sent to Z.ai');
  sw.setVendorAt(SANDBOX, 'glm', true);
  try {
    const on = await (await fetch(base + '/api/accounts/compat')).json();
    assert.deepEqual(on.vendors.map((v) => v.id), ['deepseek', 'glm'], 'CONTROL: with its own switch on, GLM is offered');
  } finally { sw.setVendorAt(SANDBOX, 'glm', false); }
  /* 2a review 2: a GLM account already on disk is not live-checked by the account list under DeepSeek's switch: the key
     never leaves for Z.ai, and the row is not shown. Its own switch is the control. */
  compat.storeAccount(nodePath.join(SANDBOX, '.kosmos-glm-stored'), { vendor: 'glm', model: 'glm-5.3', key: 'zai-stored-key-0123456789' });
  compat.resetLiveCacheForTest();
  const asked = vendorAnswers({ status: 200, body: { data: [{ id: 'glm-5.3' }] } });
  const list = await (await fetch(base + '/api/accounts')).json();
  assert.equal(list.accounts.some((a) => a.provider === 'glm'), false, 'a GLM row is listed under DeepSeek\'s switch');
  assert.deepEqual(asked.filter((u) => /z\.ai/.test(u)), [], 'the account list sent a GLM key to Z.ai while its switch is off');
  sw.setVendorAt(SANDBOX, 'glm', true);
  try {
    compat.resetLiveCacheForTest();
    const asked2 = vendorAnswers({ status: 200, body: { data: [{ id: 'glm-5.3' }] } });
    const on = await (await fetch(base + '/api/accounts')).json();
    assert.equal(on.accounts.some((a) => a.provider === 'glm'), true, 'CONTROL: with its own switch on, the GLM row is listed');
    assert.equal(asked2.some((u) => /z\.ai/.test(u)), true, 'CONTROL: with its own switch on, it is checked');
  } finally { sw.setVendorAt(SANDBOX, 'glm', false); fs.rmSync(nodePath.join(SANDBOX, '.kosmos-glm-stored'), { recursive: true, force: true }); }
});

test('#7206 slice 3: MiniMax is refused, stored nowhere and sent no key while only DeepSeek\'s and GLM\'s switches are on; its own switch is the control', { skip: SKIP_COMPAT_MAC }, async () => {
  const urls = vendorAnswers({ status: 200, body: { data: [{ id: 'MiniMax-M3.1-Flash' }] } });
  const sw = require('./test-support/compat-switch');
  sw.setVendorAt(SANDBOX, 'glm', true);
  try {
    const r = await post('/api/accounts/compat', { vendor: 'minimax', key: 'mm-route-key-0123456789', label: 'mmoff' });
    assert.equal(r.status, 400);
    const b = await r.json();
    assert.deepEqual([b.notYet, b.error], [true, 'MiniMax is not available in Kosmos yet']);
    assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-minimax-mmoff')), false, 'a MiniMax account was stored');
    assert.deepEqual(urls, [], 'a MiniMax key was sent to MiniMax');
    const off = await (await fetch(base + '/api/accounts/compat')).json();
    assert.deepEqual(off.vendors.map((v) => v.id), ['deepseek', 'glm'], 'MiniMax is offered under the other switches');
  } finally { sw.setVendorAt(SANDBOX, 'glm', false); }
  sw.setVendorAt(SANDBOX, 'minimax', true);
  try {
    const on = await (await fetch(base + '/api/accounts/compat')).json();
    assert.equal(on.vendors.some((v) => v.id === 'minimax'), true, 'CONTROL: with its own switch on, MiniMax is offered');
  } finally { sw.setVendorAt(SANDBOX, 'minimax', false); }
});

test('#7206 2a review 5: the check route refuses a stored GLM account under DeepSeek\'s switch, in GLM\'s name, and sends no key; its own switch is the control', { skip: SKIP_COMPAT_MAC }, async () => {
  const sw = require('./test-support/compat-switch');
  const dir = nodePath.join(SANDBOX, '.kosmos-glm-checkme');
  compat.storeAccount(dir, { vendor: 'glm', model: 'glm-5.3', key: 'zai-check-key-0123456789' });
  try {
    compat.resetLiveCacheForTest();
    const asked = vendorAnswers({ status: 200, body: { data: [{ id: 'glm-5.3' }] } });
    const r = await post('/api/accounts/compat/check', { dir });
    const b = await r.json();
    assert.deepEqual([r.status, b.notYet, b.error], [400, true, 'Z.ai GLM is not available in Kosmos yet']);
    assert.deepEqual(asked, [], 'the check route sent a GLM key under DeepSeek\'s switch');
    sw.setVendorAt(SANDBOX, 'glm', true);
    compat.resetLiveCacheForTest();
    const asked2 = vendorAnswers({ status: 200, body: { data: [{ id: 'glm-5.3' }] } });
    const r2 = await post('/api/accounts/compat/check', { dir });
    assert.equal(r2.status, 200, 'CONTROL: with its own switch on, the check runs');
    assert.equal(asked2.some((u) => /z\.ai/.test(u)), true);
  } finally { sw.setVendorAt(SANDBOX, 'glm', false); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#9793: Kimi is refused, stored nowhere and sent no key while only DeepSeek\'s and MiniMax\'s switches are on; its own switch is the control', { skip: SKIP_COMPAT_MAC }, async () => {
  const urls = vendorAnswers({ status: 200, body: { data: [{ id: 'kimi-k3' }] } });
  const sw = require('./test-support/compat-switch');
  sw.setVendorAt(SANDBOX, 'minimax', true);
  try {
    const r = await post('/api/accounts/compat', { vendor: 'kimi', key: 'km-route-key-0123456789', label: 'kmoff' });
    assert.equal(r.status, 400);
    const b = await r.json();
    assert.deepEqual([b.notYet, b.error], [true, 'Kimi is not available in Kosmos yet']);
    assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-kimi-kmoff')), false, 'a Kimi account was stored');
    assert.deepEqual(urls, [], 'a Kimi key was sent to Moonshot');
    const off = await (await fetch(base + '/api/accounts/compat')).json();
    assert.deepEqual(off.vendors.map((v) => v.id), ['deepseek', 'minimax'], 'Kimi is offered under the other switches');
  } finally { sw.setVendorAt(SANDBOX, 'minimax', false); }
  sw.setVendorAt(SANDBOX, 'kimi', true);
  try {
    const on = await (await fetch(base + '/api/accounts/compat')).json();
    assert.equal(on.vendors.some((v) => v.id === 'kimi'), true, 'CONTROL: with its own switch on, Kimi is offered');
  } finally { sw.setVendorAt(SANDBOX, 'kimi', false); }
});

test('#9760 piece 1b: with Bedrock\'s switch on, GET offers it as an aws vendor with its regions, and the add route stores a profile that exists here, with no key, refusing one that does not', { skip: SKIP_COMPAT_MAC }, async () => {
  const sw = require('./test-support/compat-switch');
  const awsDir = nodePath.join(SANDBOX, '.aws');
  sw.setVendorAt(SANDBOX, 'bedrock', true);
  try {
    const urls = vendorAnswers(hasModels);
    const status = await (await fetch(base + '/api/accounts/compat')).json();
    const row = status.vendors.find((v) => v.id === 'bedrock');
    assert.ok(row, 'the page was not offered Bedrock under its own switch');
    assert.equal(row.kind, 'aws');
    assert.deepEqual(row.regions, compat.VENDORS.bedrock.regions.slice());
    assert.equal(status.vendors.find((v) => v.id === 'deepseek').kind, 'key', 'a key vendor is listed as aws');
    assert.equal('regions' in status.vendors.find((v) => v.id === 'deepseek'), false);
    // No AWS settings on this computer: refused, nothing stored.
    let r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'acme', region: 'us-east-1', label: 'br' });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /no AWS settings yet/);
    assert.equal(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-bedrock-br')), false, 'a refused Bedrock add left a folder');
    // A profile the settings do not name: refused.
    fs.mkdirSync(awsDir, { recursive: true });
    fs.writeFileSync(nodePath.join(awsDir, 'config'), '[profile acme]\nregion = us-east-1\n');
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'other', region: 'us-east-1', label: 'br' });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /no profile called other/);
    // A region Bedrock's row does not offer: refused.
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'acme', region: 'eu-west-9', label: 'br' });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /not offered here in eu-west-9/);
    // CONTROL: the profile that exists is stored, and a key sent beside it is never written.
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'acme', region: 'us-east-2', key: KEY, label: 'br' });
    const out = await r.json();
    assert.equal(r.status, 200, 'CONTROL: a profile set up here was refused: ' + JSON.stringify(out));
    assert.equal(out.connection.state, 'unknown', 'the local check claimed AWS accepted the profile');
    const stored = JSON.parse(fs.readFileSync(nodePath.join(SANDBOX, '.kosmos-bedrock-br', 'kosmos-vendor.json'), 'utf8'));
    assert.deepEqual(stored, { vendor: 'bedrock', model: compat.VENDORS.bedrock.tiers.sonnet, profile: 'acme', region: 'us-east-2' });
    assert.equal(fs.readFileSync(nodePath.join(SANDBOX, '.kosmos-bedrock-br', 'kosmos-vendor.json'), 'utf8').includes(KEY), false, 'a key was written into a Bedrock account');
    assert.deepEqual(urls, [], 'the Bedrock add sent something to a vendor address');
    // A second account with the same name is refused, as for every vendor.
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'acme', region: 'us-east-1', label: 'br' });
    assert.equal(r.status, 409);
    // The Bedrock form sends no name: each unnamed account is named for its profile and region, so a second one can be
    // added, and the check's own flag says the profile was found.
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'acme', region: 'us-east-1' });
    const first = await r.json();
    assert.equal(r.status, 200, 'an unnamed Bedrock account was refused: ' + JSON.stringify(first));
    assert.equal(first.connection.profileFound, true, 'the add did not pass on that the profile was found');
    assert.ok(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-bedrock-acme-us-east-1', 'kosmos-vendor.json')), 'not stored under its profile and region');
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'acme', region: 'us-west-2' });
    assert.equal(r.status, 200, 'a second unnamed Bedrock account was refused: ' + JSON.stringify(await r.json()));
    assert.ok(fs.existsSync(nodePath.join(SANDBOX, '.kosmos-bedrock-acme-us-west-2', 'kosmos-vendor.json')));
    // Two profiles the folder name alone would not tell apart (AWS profile names are case-sensitive) are both added.
    fs.writeFileSync(nodePath.join(awsDir, 'config'), '[profile acme]\nregion = us-east-1\n[profile Acme]\nregion = us-east-1\n');
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'Acme', region: 'us-east-1' });
    assert.equal(r.status, 200, 'a profile differing only in capitals was refused as already added: ' + JSON.stringify(await r.json()));
    const capital = fs.readdirSync(SANDBOX).filter((d) => d.startsWith('.kosmos-bedrock-acme-us-east-1-'));
    assert.equal(capital.length, 1, 'the capitalised profile has no folder of its own: ' + JSON.stringify(capital));
    assert.equal(JSON.parse(fs.readFileSync(nodePath.join(SANDBOX, capital[0], 'kosmos-vendor.json'), 'utf8')).profile, 'Acme');
    // The same profile and region again: refused in words that do not ask for a name the form does not have.
    r = await post('/api/accounts/compat', { vendor: 'bedrock', profile: 'acme', region: 'us-east-1' });
    assert.equal(r.status, 409);
    const dup = (await r.json()).error;
    assert.match(dup, /this AWS profile and region are already added/);
    assert.doesNotMatch(dup, /another name/);
  } finally {
    sw.setVendorAt(SANDBOX, 'bedrock', false);
    fs.rmSync(awsDir, { recursive: true, force: true });
    for (const d of fs.readdirSync(SANDBOX).filter((x) => x.startsWith('.kosmos-bedrock-'))) fs.rmSync(nodePath.join(SANDBOX, d), { recursive: true, force: true });
  }
});
