'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11426: account folders sit under AGENT_WORKFORCE_HOME, which no Kosmos (world) changes, so every Kosmos on a
 * computer shares them. "Does an agent use this folder?" read only the Kosmos that is open and left its removed agents
 * out, so:
 *   1. a label-less add could take a keyless folder an agent of ANOTHER Kosmos names, and Disconnect / Remove could
 *      take an account from under that agent;
 *   2. a label-less add could take a keyless folder a REMOVED agent of this Kosmos names, which it starts on when put
 *      back.
 * A removed agent alone still never blocks a removal, here or in another Kosmos.
 *
 *   node --test server.otherkosmos-11426.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-otherkosmos-11426-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_GEMINI_HOME = path.join(SANDBOX, '.gemini');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
require('./test-support/faketmux-win').serveOnWindows();

const jobfix = require('./test-support/jobfixture');
const store = require('./engine/store');
const create = require('./engine/create');
const worlds = require('./engine/worlds');
const removal = require('./engine/remove');
const geminiAccounts = require('./engine/geminiaccounts');
const openaiAccounts = require('./engine/openaiaccounts');
const okA = require('./engine/otherkosmosagents');
const runners = require('./engine/runners');
const { start, server } = require('./server');

const _origResolveBin = runners.resolveBin;
runners.resolveBin = (p) => ({ present: true, bin: `/mock/${p}` });

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  runners.resolveBin = _origResolveBin;
  geminiAccounts.setFetcher(null);
  try { server.close(); } catch { /* best effort */ }
});
test.afterEach(() => { geminiAccounts.setFetcher(null); });

const send = (method, p, obj) => fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });

/* This board is the default Kosmos, so the registry's base is its own store root. A second Kosmos, "Work", sits in
   the registry beside it with its own store. */
const BASE = store.ROOT;
const WORK = { id: 'work11426', name: 'Work' };
const REGISTRY = worlds.registryPath(BASE);
const GOOD_REGISTRY = JSON.stringify({ worlds: [{ id: 'default', name: 'Kosmos' }, WORK], activeWorldId: 'default' });
fs.writeFileSync(REGISTRY, GOOD_REGISTRY);
const WORK_ROOT = worlds.worldStoreRoot(BASE, WORK);

/** An agent of the Work Kosmos whose launch file names `configDir`; `removed` records it removed there. */
function workAgentOn(name, runner, configDir, { removed = false } = {}) {
  const profiles = path.join(WORK_ROOT, store.PROFILES_DIRNAME);
  fs.mkdirSync(profiles, { recursive: true });
  fs.writeFileSync(path.join(profiles, name + '.json'), JSON.stringify({ name }));
  const pp = jobfix.jobPath(name, WORK.id);
  fs.mkdirSync(path.dirname(pp), { recursive: true });
  fs.writeFileSync(pp, jobfix.jobFor(name, `/mock/${runner}`, '/bin/tmux', null, configDir, runner));
  if (removed) {
    const file = path.join(WORK_ROOT, path.basename(removal.REMOVED_FILE));
    let list = [];
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { list = []; }
    list.push({ name, removedAt: new Date().toISOString(), stopped: true });
    fs.writeFileSync(file, JSON.stringify(list));
  }
  assert.equal(create.readJobVerdict(name, WORK.id).job.configDir, configDir, 'CONTROL: the Work agent\'s launch file must name the folder');
}

/** An agent of THIS Kosmos, recorded removed here, whose launch file still names `configDir`. */
function removedHereOn(name, runner, configDir) {
  store.writeProfile(name, { role: 'writer' });
  const pp = jobfix.jobPath(name);
  fs.mkdirSync(path.dirname(pp), { recursive: true });
  fs.writeFileSync(pp, jobfix.jobFor(name, `/mock/${runner}`, '/bin/tmux', null, configDir, runner));
  let list = [];
  try { list = JSON.parse(fs.readFileSync(removal.REMOVED_FILE, 'utf8')); } catch { list = []; }
  list.push({ name, removedAt: new Date().toISOString(), stopped: true });
  fs.mkdirSync(path.dirname(removal.REMOVED_FILE), { recursive: true });
  fs.writeFileSync(removal.REMOVED_FILE, JSON.stringify(list));
}

/** A lapsed Gemini key account: its folder and name are there, its key is gone. */
function lapsedGemini() {
  // A folder that does not exist yet, so no earlier test's agent already names it and each arm stands alone.
  const spot = geminiAccounts.nextWorkDir(undefined, () => true);
  fs.mkdirSync(spot.dir, { recursive: true });
  fs.writeFileSync(path.join(spot.dir, '.kosmos-name'), 'Old account');
  return spot;
}

/** A Gemini key account with its key. */
function geminiAccount(label) {
  const dir = path.join(geminiAccounts.homeDir(), `.gemini-${label}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(geminiAccounts.keyFile(dir), 'AIzaSy-test-key-11426-' + label, { mode: 0o600 });
  return dir;
}

test('#11426 reader: an agent of another Kosmos is read with its folder and its Kosmos; a sandbox folder outside the registry reads none', () => {
  const dir = path.join(geminiAccounts.homeDir(), '.gemini-readerprobe');
  workAgentOn('wkreader', 'gemini', dir);
  const got = okA.otherKosmosAgents('gemini', { includeRemoved: false });
  assert.equal(got.complete, true);
  assert.ok(got.entries.some((e) => e.sessionName === 'wkreader' && e.home === dir && e.worldName === 'Work'), JSON.stringify(got));
  assert.equal(got.entries.some((e) => e.sessionName === 'wkreader' && e.worldId === 'default'), false);
  const off = okA.otherKosmosAgents('gemini', { deps: { myRoot: path.join(SANDBOX, 'not-a-kosmos') } });
  assert.deepEqual(off, { entries: [], complete: true }, 'a data folder that is no Kosmos of the registry has no others');
  assert.equal(okA.otherKosmosAgents('codex').entries.some((e) => e.sessionName === 'wkreader'), false, 'another runner\'s agent was counted');
});

test('#11426 reader: a profile with no launch file, here or in another Kosmos, is proven absent, not "cannot tell"', () => {
  const profiles = path.join(WORK_ROOT, store.PROFILES_DIRNAME);
  fs.mkdirSync(profiles, { recursive: true });
  fs.writeFileSync(path.join(profiles, 'wknojob.json'), JSON.stringify({ name: 'wknojob' }));
  assert.equal(fs.existsSync(jobfix.jobPath('wknojob', WORK.id)), false, 'CONTROL: the Work agent must have no launch file');
  const got = okA.otherKosmosAgents('gemini', { includeRemoved: true });
  assert.equal(got.complete, true, 'a profile with no launch file made the whole answer "cannot tell"');
  assert.equal(got.entries.some((e) => e.sessionName === 'wknojob'), false);
  let list = [];
  try { list = JSON.parse(fs.readFileSync(removal.REMOVED_FILE, 'utf8')); } catch { list = []; }
  fs.mkdirSync(path.dirname(removal.REMOVED_FILE), { recursive: true });
  fs.writeFileSync(removal.REMOVED_FILE, JSON.stringify([...list, { name: 'gonenojob', removedAt: new Date().toISOString(), stopped: true }]));
  assert.equal(fs.existsSync(jobfix.jobPath('gonenojob')), false, 'CONTROL: the removed agent must have no launch file');
  assert.equal(okA.removedAgentsHere('gemini').complete, true, 'a removed agent with no launch file made the answer "cannot tell"');
});

test('#11426 reader: a removed agent of another Kosmos matches its profile whatever the spelling in the removed list', () => {
  const dir = path.join(geminiAccounts.homeDir(), '.gemini-spelling');
  workAgentOn('cai', 'gemini', dir);
  const file = path.join(WORK_ROOT, path.basename(removal.REMOVED_FILE));
  let list = [];
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { list = []; }
  fs.writeFileSync(file, JSON.stringify([...list, { name: 'Cai', removedAt: new Date().toISOString(), stopped: true }]));
  assert.equal(okA.otherKosmosAgents('gemini', { includeRemoved: false }).entries.some((e) => e.sessionName === 'cai'), false,
    'a removed agent listed as Cai still counted against its account');
  assert.equal(okA.otherKosmosAgents('gemini', { includeRemoved: true }).entries.some((e) => e.sessionName === 'cai'), true, 'CONTROL');
});

test('#11426 case 1: a label-less add skips a keyless folder an agent of another Kosmos names', async () => {
  geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const old = lapsedGemini();
  workAgentOn('wkgemini', 'gemini', old.dir);
  const r = await send('POST', '/api/accounts/gemini/apikey', { key: 'AIzaSy-other-kosmos-key-11426000' });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(fs.existsSync(geminiAccounts.keyFile(old.dir)), false, 'the new key landed in the folder the Work Kosmos\'s agent runs on');
  assert.equal(fs.readFileSync(path.join(old.dir, '.kosmos-name'), 'utf8'), 'Old account');
});

test('#11426 case 2: a label-less add skips a keyless folder a removed agent of this Kosmos names', async () => {
  geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const old = lapsedGemini();
  removedHereOn('gonegemini', 'gemini', old.dir);
  assert.equal(removal.removedAgents().some((r) => r.name === 'gonegemini'), true, 'CONTROL: the agent must read as removed');
  const r = await send('POST', '/api/accounts/gemini/apikey', { key: 'AIzaSy-removed-agent-key-1142600' });
  assert.equal(r.status, 200, JSON.stringify(await r.json()));
  assert.equal(fs.existsSync(geminiAccounts.keyFile(old.dir)), false, 'the new key landed in the folder a removed agent comes back to');
});

test('#11426: Disconnect refuses, naming the Kosmos, when another Kosmos\'s agent uses the account, and never puts it in usedBy', async () => {
  const dir = geminiAccount('sharedwork');
  workAgentOn('wkuser', 'gemini', dir);
  const r = await send('DELETE', '/api/accounts/gemini', { dir });
  const j = await r.json();
  assert.equal(r.status, 400, JSON.stringify(j));
  assert.deepEqual(j.usedBy, [], 'another Kosmos\'s agent must never be in usedBy, which disconnect-and-stop stops');
  assert.deepEqual(j.usedElsewhere, ['wkuser (in the Kosmos called Work)']);
  assert.match(j.error, /Open that Kosmos/);
  assert.equal(fs.existsSync(geminiAccounts.keyFile(dir)), true, 'the account was taken despite the refusal');
});

test('#11426 CONTROL: a REMOVED agent of another Kosmos does not block a Disconnect', async () => {
  const dir = geminiAccount('removedwork');
  workAgentOn('wkgone', 'gemini', dir, { removed: true });
  const r = await send('DELETE', '/api/accounts/gemini', { dir });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.forgotten, true);
});

test('#11426: the OpenAI Disconnect refuses the same way', async () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_HOME, '.codex-sharedwork');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-test-11426' }), { mode: 0o600 });
  workAgentOn('wkcodex', 'codex', dir);
  const r = await send('DELETE', '/api/accounts/openai', { dir, stopAgents: true });
  const j = await r.json();
  assert.equal(r.status, 400, JSON.stringify(j));
  assert.deepEqual(j.usedBy, []);
  assert.deepEqual(j.usedElsewhere, ['wkcodex (in the Kosmos called Work)']);
  assert.equal(fs.existsSync(path.join(dir, 'auth.json')), true, 'the account was taken despite the refusal');
});

test('#11426: the Claude Remove refuses the same way', async () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_HOME, '.claude-sharedwork');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'sharedwork@example.com' } }));
  workAgentOn('wkclaude', 'claude', dir);
  const r = await send('DELETE', '/api/accounts/claude', { dir, stopAgents: true });
  const j = await r.json();
  assert.equal(r.status, 400, JSON.stringify(j));
  assert.deepEqual(j.usedBy, []);
  assert.deepEqual(j.usedElsewhere, ['wkclaude (in the Kosmos called Work)']);
  assert.equal(fs.existsSync(path.join(dir, '.claude.json')), true, 'the account was taken despite the refusal');
});

/* Last: it breaks the registry for the rest of the file. */
test('#11426: a registry that cannot be read is "cannot tell": Disconnect refuses and a keyless folder is not handed out', async () => {
  fs.writeFileSync(REGISTRY, '{not json');
  try {
    assert.equal(okA.otherKosmosAgents('gemini').complete, false);
    const dir = geminiAccount('unreadable');
    const r = await send('DELETE', '/api/accounts/gemini', { dir });
    const j = await r.json();
    assert.equal(r.status, 400, JSON.stringify(j));
    assert.match(j.error, /could not check/);
    geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
    const keyless = lapsedGemini();
    const free = geminiAccounts.nextWorkDir(undefined, () => true);   // the first folder that does not exist yet
    const a = await send('POST', '/api/accounts/gemini/apikey', { key: 'AIzaSy-unreadable-reg-key-114260' });
    assert.equal(a.status, 200, JSON.stringify(await a.json()));
    assert.equal(fs.existsSync(geminiAccounts.keyFile(keyless.dir)), false, 'a keyless folder was handed out while we could not tell');
    assert.notEqual(free.dir, keyless.dir, 'CONTROL: the keyless folder must be an existing one');
  } finally {
    fs.writeFileSync(REGISTRY, GOOD_REGISTRY);
  }
});
