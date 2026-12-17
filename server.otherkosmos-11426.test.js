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
function workAgentOn(name, runner, configDir, { removed = false, displayName = null } = {}) {
  const profiles = path.join(WORK_ROOT, store.PROFILES_DIRNAME);
  fs.mkdirSync(profiles, { recursive: true });
  fs.writeFileSync(path.join(profiles, name + '.json'), JSON.stringify(displayName ? { name, displayName } : { name }));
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

test('#11426 reader: another Kosmos\'s removed entry must match the profile exactly to drop the agent (otherwise it still counts)', () => {
  const dir = path.join(geminiAccounts.homeDir(), '.gemini-spelling');
  workAgentOn('cai', 'gemini', dir);
  const file = path.join(WORK_ROOT, path.basename(removal.REMOVED_FILE));
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const list = before ? JSON.parse(before) : [];
  try {
    fs.writeFileSync(file, JSON.stringify([...list, { name: 'Cai', removedAt: new Date().toISOString(), stopped: true }]));
    assert.equal(okA.otherKosmosAgents('gemini').entries.some((e) => e.sessionName === 'cai'), true,
      'a removed entry spelled Cai dropped the live agent cai: this Kosmos\'s own walk matches exactly, so this one must');
    fs.writeFileSync(file, JSON.stringify([...list, { name: 'cai', removedAt: new Date().toISOString(), stopped: true }]));
    assert.equal(okA.otherKosmosAgents('gemini').entries.some((e) => e.sessionName === 'cai'), false, 'CONTROL: an exact entry drops it');
  } finally {
    if (before === null) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, before);
  }
});

test('#11426 reader: an unreadable removed list or profiles folder in another Kosmos is "cannot tell"', () => {
  const file = path.join(WORK_ROOT, path.basename(removal.REMOVED_FILE));
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  try {
    fs.writeFileSync(file, '{not a list');
    assert.equal(okA.otherKosmosAgents('gemini').complete, false, 'a corrupt removed list read as none removed');
    assert.equal(okA.otherKosmosAgents('gemini', { includeRemoved: true }).complete, true, 'CONTROL: the add path does not read it');
  } finally {
    if (before === null) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, before);
  }
  const other = { id: 'notread11426', name: 'Broken' };
  const reg = JSON.stringify({ worlds: [{ id: 'default' }, WORK, other], activeWorldId: 'default' });
  const proot = worlds.worldStoreRoot(BASE, other);
  fs.mkdirSync(proot, { recursive: true });
  fs.writeFileSync(path.join(proot, store.PROFILES_DIRNAME), 'a file where the folder should be');
  try {
    fs.writeFileSync(REGISTRY, reg);
    assert.equal(okA.otherKosmosAgents('gemini').complete, false, 'a profiles folder that could not be read read as no agents');
  } finally {
    fs.writeFileSync(REGISTRY, GOOD_REGISTRY);
  }
  assert.equal(okA.otherKosmosAgents('gemini').complete, true, 'CONTROL: without the broken Kosmos the answer is complete');
});

test('#11426 reader: this Kosmos is found in the registry through a symlinked spelling of its folder', { skip: require('./test-support/skip-on-win32').skipOnWin32('a symlink needs rights a Windows runner may not have') }, () => {
  const link = path.join(SANDBOX, 'data-link');
  if (!fs.existsSync(link)) fs.symlinkSync(BASE, link);
  const got = okA.otherKosmosAgents('gemini', { deps: { myRoot: link } });
  assert.equal(got.entries.some((e) => e.worldId === WORK.id), true, 'a symlinked spelling of this Kosmos\'s folder made it look like no Kosmos, which reads no others');
});

test('#11426 reader: from another Kosmos, an agent of the DEFAULT Kosmos is read with its folder and its name', () => {
  const dir = path.join(geminiAccounts.homeDir(), '.gemini-fromwork');
  store.writeProfile('defgem', { role: 'writer' });
  const pp = jobfix.jobPath('defgem');
  fs.mkdirSync(path.dirname(pp), { recursive: true });
  fs.writeFileSync(pp, jobfix.jobFor('defgem', '/mock/gemini', '/bin/tmux', null, dir, 'gemini'));
  fs.mkdirSync(WORK_ROOT, { recursive: true });
  const got = okA.otherKosmosAgents('gemini', { deps: { myRoot: WORK_ROOT } });
  assert.equal(got.complete, true, JSON.stringify(got));
  const e = got.entries.find((x) => x.sessionName === 'defgem');
  assert.ok(e, 'the default Kosmos\'s agent was not seen from the other Kosmos: ' + JSON.stringify(got));
  assert.equal(e.home, dir);
  assert.equal(e.worldName, worlds.defaultWorld().name);
  assert.equal(got.entries.some((x) => x.worldId === WORK.id), false, 'the Kosmos asking counted its own agents as another\'s');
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

test('#11426 case 1: a label-less add also skips a keyless folder a REMOVED agent of another Kosmos names', async () => {
  geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const old = lapsedGemini();
  workAgentOn('wkgonegem', 'gemini', old.dir, { removed: true });
  const r = await send('POST', '/api/accounts/gemini/apikey', { key: 'AIzaSy-other-removed-key-1142600' });
  assert.equal(r.status, 200, JSON.stringify(await r.json()));
  assert.equal(fs.existsSync(geminiAccounts.keyFile(old.dir)), false, 'the new key landed in the folder a removed agent of the Work Kosmos comes back to');
});

test('#11426 reader: every read of another Kosmos\'s launch file is a fresh one (Windows keeps a task cache this board never busts for it)', () => {
  const dir = path.join(geminiAccounts.homeDir(), '.gemini-fresh');
  workAgentOn('wkfresh', 'gemini', dir);
  const forgot = [];
  okA.otherKosmosAgents('gemini', { deps: { forgetTaskSpec: (name, id) => forgot.push(name + '@' + id) } });
  assert.ok(forgot.includes('wkfresh@' + WORK.id), 'the cached answer about another Kosmos\'s task was not forgotten before the read: ' + JSON.stringify(forgot));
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

test('#11426 case 2: a removed entry spelled with capitals still finds its launch file under the machine name', async () => {
  geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const old = lapsedGemini();
  removedHereOn('gonecap', 'gemini', old.dir);
  const list = JSON.parse(fs.readFileSync(removal.REMOVED_FILE, 'utf8')).map((r) => (r.name === 'gonecap' ? Object.assign({}, r, { name: 'Gonecap' }) : r));
  fs.writeFileSync(removal.REMOVED_FILE, JSON.stringify(list));
  assert.equal(okA.removedAgentsHere('gemini').entries.some((e) => e.home === old.dir), true, 'the removed agent spelled Gonecap was dropped');
  const r = await send('POST', '/api/accounts/gemini/apikey', { key: 'AIzaSy-capital-removed-key-114260' });
  assert.equal(r.status, 200, JSON.stringify(await r.json()));
  assert.equal(fs.existsSync(geminiAccounts.keyFile(old.dir)), false, 'the new key landed in the folder a removed agent comes back to');
});

test('#11426: a "cannot tell" refusal names the Kosmos that could not be read', async () => {
  const file = path.join(WORK_ROOT, path.basename(removal.REMOVED_FILE));
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const dir = geminiAccount('cannottell');
  try {
    fs.writeFileSync(file, '{not a list');
    const r = await send('DELETE', '/api/accounts/gemini', { dir });
    const j = await r.json();
    assert.equal(r.status, 400, JSON.stringify(j));
    assert.match(j.error, /the Kosmos called Work could not be read/);
    assert.equal(fs.existsSync(geminiAccounts.keyFile(dir)), true);
  } finally {
    if (before === null) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, before);
  }
});

test('#11426: Disconnect refuses, naming the Kosmos, when another Kosmos\'s agent uses the account, and never puts it in usedBy', async () => {
  const dir = geminiAccount('sharedwork');
  workAgentOn('wkuser', 'gemini', dir, { displayName: 'Wren' });
  // An agent of THIS Kosmos on the same account: named in the words, never offered to stop.
  store.writeProfile('heregem', { role: 'writer', displayName: 'Hugo' });
  const pp = jobfix.jobPath('heregem');
  fs.mkdirSync(path.dirname(pp), { recursive: true });
  fs.writeFileSync(pp, jobfix.jobFor('heregem', '/mock/gemini', '/bin/tmux', null, dir, 'gemini'));
  const r = await send('DELETE', '/api/accounts/gemini', { dir });
  const j = await r.json();
  assert.equal(r.status, 400, JSON.stringify(j));
  assert.deepEqual(j.usedBy, [], 'another Kosmos\'s agent must never be in usedBy, which disconnect-and-stop stops');
  assert.deepEqual(j.usedElsewhere, ['Wren (in the Kosmos called Work)'], 'the refusal must use the name the person knows the agent by');
  assert.match(j.error, /Open that Kosmos/);
  assert.match(j.error, /Hugo \(in this Kosmos\)/, 'this Kosmos\'s own agent on the account was not named by its display name, as being here');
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

/* An agent of THIS Kosmos on `dir` too, so a refusal that moved below the stop loop would stop it (a stop records a
   removal). */
function hereAgentOn(name, runner, dir) {
  store.writeProfile(name, { role: 'writer' });
  const pp = jobfix.jobPath(name);
  fs.mkdirSync(path.dirname(pp), { recursive: true });
  fs.writeFileSync(pp, jobfix.jobFor(name, '/mock/' + runner, '/bin/tmux', null, dir, runner));
}

test('#11426: the OpenAI Disconnect refuses the same way', async () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_HOME, '.codex-sharedwork');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-test-11426' }), { mode: 0o600 });
  workAgentOn('wkcodex', 'codex', dir);
  hereAgentOn('herecodex', 'codex', dir);
  const calls = [];
  removal.setRunner((file, args) => { calls.push([file, ...(args || [])].join(' ')); return (args || [])[0] === 'has-session' ? { ok: false, code: 1 } : { ok: true, stdout: '' }; });
  let r, j;
  try { r = await send('DELETE', '/api/accounts/openai', { dir, stopAgents: true, stopNames: ['herecodex'] }); j = await r.json(); }
  finally { removal.setRunner(null); }
  assert.deepEqual(calls, [], 'a stop ran before the refusal: ' + JSON.stringify(calls));
  assert.equal(r.status, 400, JSON.stringify(j));
  assert.deepEqual(j.usedBy, []);
  assert.equal(removal.removedAgents().some((x) => x.name === 'herecodex'), false, 'this Kosmos\'s agent was stopped before the refusal');
  assert.equal(fs.existsSync(jobfix.jobPath('herecodex')), true, 'this Kosmos\'s agent lost its launch file before the refusal');
  assert.deepEqual(j.usedElsewhere, ['wkcodex (in the Kosmos called Work)']);
  assert.equal(fs.existsSync(path.join(dir, 'auth.json')), true, 'the account was taken despite the refusal');
});

test('#11426: the Claude Remove refuses the same way', async () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_HOME, '.claude-sharedwork');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'sharedwork@example.com' } }));
  workAgentOn('wkclaude', 'claude', dir);
  hereAgentOn('hereclaude', 'claude', dir);
  const calls = [];
  removal.setRunner((file, args) => { calls.push([file, ...(args || [])].join(' ')); return (args || [])[0] === 'has-session' ? { ok: false, code: 1 } : { ok: true, stdout: '' }; });
  let r, j;
  try { r = await send('DELETE', '/api/accounts/claude', { dir, stopAgents: true, stopNames: ['hereclaude'] }); j = await r.json(); }
  finally { removal.setRunner(null); }
  assert.deepEqual(calls, [], 'a stop ran before the refusal: ' + JSON.stringify(calls));
  assert.equal(r.status, 400, JSON.stringify(j));
  assert.deepEqual(j.usedBy, []);
  assert.equal(removal.removedAgents().some((x) => x.name === 'hereclaude'), false, 'this Kosmos\'s agent was stopped before the refusal');
  assert.equal(fs.existsSync(jobfix.jobPath('hereclaude')), true, 'this Kosmos\'s agent lost its launch file before the refusal');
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
    const a = await send('POST', '/api/accounts/gemini/apikey', { key: 'AIzaSy-unreadable-reg-key-114260' });
    assert.equal(a.status, 200, JSON.stringify(await a.json()));
    assert.equal(fs.existsSync(geminiAccounts.keyFile(keyless.dir)), false, 'a keyless folder was handed out while we could not tell');
    assert.equal(fs.existsSync(keyless.dir), true, 'CONTROL: the keyless folder must exist, or nothing could have taken it');
  } finally {
    fs.writeFileSync(REGISTRY, GOOD_REGISTRY);
  }
});
