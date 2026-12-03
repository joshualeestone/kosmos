'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #1704 / #2827: the anchored boot shim is where a Windows agent enters its
 * Kosmos, and the anchor itself must stay ONE machine-level directory for every
 * world.
 *
 * The shim is run for real, as the task runs it, against a stand-in engine made of
 * the REAL worlds.js / store.js / launchidentity.js / win32argv.js and a stub
 * supervisor that reports the environment it was loaded under. That is the
 * property that matters: the world's roots must be in place BEFORE the supervisor
 * (and everything it requires) is loaded.
 *
 *   node --test engine/win32anchor.world-1704.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const anchor = require('./win32anchor');
const worlds = require('./worlds');
const store = require('./store');

const sandboxes = [];
function sandbox() {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-anchorworld-'));
  sandboxes.push(dir);
  return dir;
}
test.after(() => { for (const d of sandboxes) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } } });

test('#1704 a board serving a NAMED world still anchors at the machine-level runtime', () => {
  const env = {
    LOCALAPPDATA: 'C:\\Users\\jo\\AppData\\Local',
    AGENT_WORKFORCE_DATA: 'C:\\Users\\jo\\AppData\\Roaming\\Kosmos\\worlds\\test',
    KOSMOS_WORLD: 'test',
    [worlds.PRE_WORLD_ROOTS_ENV_VAR]: JSON.stringify({ world: 'test', roots: { AGENT_WORKFORCE_DATA: null, AGENT_WORKFORCE_PROJECTS: null, AGENT_WORKFORCE_WORKERS: null } }),
  };
  assert.equal(anchor.anchorDir('win32', 'C:\\Users\\jo', env),
    'C:\\Users\\jo\\AppData\\Local\\' + store.APP + '\\runtime',
    'one interpreter and one pointer for every world, never one per world');
});

test('#1704 a world applied OVER a sandbox anchors in the sandbox, not the world', () => {
  const env = {
    AGENT_WORKFORCE_DATA: 'C:\\sand\\Kosmos\\worlds\\test',
    KOSMOS_WORLD: 'test',
    [worlds.PRE_WORLD_ROOTS_ENV_VAR]: JSON.stringify({ world: 'test', roots: { AGENT_WORKFORCE_DATA: 'C:\\sand', AGENT_WORKFORCE_PROJECTS: null, AGENT_WORKFORCE_WORKERS: null } }),
  };
  assert.equal(anchor.anchorDir('win32', 'C:\\Users\\jo', env), 'C:\\sand\\' + store.APP + '\\runtime');
});

/* The seed modules plus everything they require at load time, followed through: a require('./x') (either quote) on a
   line that starts at column 0 (const/let/var, a bare call, or the closing line of a multi-line destructure). Only
   same-folder modules ('./x'): a './sub/x' or '../x' load-time require would need this extended. Derived
   rather than listed, so a new top-level require in worlds.js (#5386 added ./win32env) cannot leave the stand-in short
   of a module and fail this file for a reason that has nothing to do with #1704. A require inside a function is lazy
   and only runs on a path this file never takes, so it is not followed. */
const LOAD_TIME_REQUIRE = /^(?:[^\s/][^\n]*?)?require\(['"]\.\/([\w.-]+)['"]\)/gm;
function withTopLevelDeps(seeds) {
  const out = []; const todo = seeds.slice();
  while (todo.length) {
    const f = todo.shift();
    if (out.includes(f)) continue;
    out.push(f);
    const src = fs.readFileSync(nodePath.join(__dirname, f), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of code.matchAll(LOAD_TIME_REQUIRE)) todo.push(/\.(js|json)$/.test(m[1]) ? m[1] : m[1] + '.js');
  }
  return out;
}

/* A stand-in engine: the real world-entry modules, and a supervisor that prints
   what it was loaded under. */
function standInEngine(opts) {
  const o = opts || {};
  const engine = nodePath.join(sandbox(), 'engine');
  fs.mkdirSync(engine, { recursive: true });
  /* `old: true` is an engine from before worlds reached agents: no parser, no
     agent bootstrap. */
  const files = o.old ? ['store.js'] : withTopLevelDeps(['worlds.js', 'store.js', 'launchidentity.js', 'win32argv.js']);
  for (const f of files) fs.copyFileSync(nodePath.join(__dirname, f), nodePath.join(engine, f));
  /* The stub reports the environment AND the store root the supervisor would
     resolve: the store's own answer is what the ordering exists to get right, so
     a future load-time freeze in store.js or worlds.js would show here (review
     round 1). */
  fs.writeFileSync(nodePath.join(engine, 'win32supervisor.js'),
    'let root = null; try { root = require("./store").ROOT; } catch (e) { root = "ERR " + e.message; }\n'
    + 'const seen = { world: process.env.KOSMOS_WORLD || null, data: process.env.AGENT_WORKFORCE_DATA || null, workers: process.env.AGENT_WORKFORCE_WORKERS || null, root };\n'
    + 'exports.main = (argv) => { process.stdout.write(JSON.stringify(Object.assign(seen, { argv }))); };\n', 'utf8');
  const runtime = sandbox();
  fs.writeFileSync(nodePath.join(runtime, 'supervisor-boot.js'), anchor.BOOT_JS, 'utf8');
  fs.writeFileSync(nodePath.join(runtime, 'engine-path'), engine, 'utf8');
  return nodePath.join(runtime, 'supervisor-boot.js');
}

/* The environment a task starts with: the logon env, with no world in it. */
function logonEnv(extra) {
  const env = worlds.preWorldEnv(process.env);
  for (const k of worlds.WORLD_ROOT_ENV_VARS) delete env[k];
  return Object.assign(env, extra || {});
}

test('#1704 THE SHIM ENTERS A NAMED WORLD BEFORE THE SUPERVISOR LOADS', () => {
  const boot = standInEngine();
  const data = sandbox();
  const env = logonEnv({ AGENT_WORKFORCE_DATA: data });
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-', 'test'], { encoding: 'utf8', env });
  assert.equal(out.status, 0, out.stderr);
  const seen = JSON.parse(out.stdout);
  const expected = worlds.envOverridesFor(worlds.baseRoot(env), { id: 'test' });
  assert.equal(seen.world, 'test');
  assert.equal(seen.data, expected.AGENT_WORKFORCE_DATA, 'the supervisor was loaded under the WORLD\'s store root');
  assert.equal(seen.workers, expected.AGENT_WORKFORCE_WORKERS);
  assert.equal(seen.root, nodePath.join(expected.AGENT_WORKFORCE_DATA, store.APP),
    'and the STORE itself resolves the world\'s root, not the default one');
  assert.deepEqual(seen.argv, ['ava', 'C:\\work\\ava', '-', '-', 'claude', '-', 'test'], 'and still gets its argv untouched');
});

test('#1704 a NAMED-world task on an engine too old for worlds REFUSES instead of running in the default world', () => {
  /* The rollback case: a by-hand unzip of an older build puts the pointer on an
     engine that ignores field 7, so the agent would quietly read the default
     world's store and serve the bare pipe (review round 1). */
  const boot = standInEngine({ old: true });
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-', 'test'],
    { encoding: 'utf8', env: logonEnv({ AGENT_WORKFORCE_DATA: sandbox() }) });
  assert.notEqual(out.status, 0);
  assert.match(out.stderr, /too old to run it there/);
  assert.equal(out.stdout, '', 'the supervisor never loaded');
});

test('#1704 a DEFAULT-world task on an engine too old for worlds still runs, as it always did', () => {
  const boot = standInEngine({ old: true });
  const data = sandbox();
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-'],
    { encoding: 'utf8', env: logonEnv({ AGENT_WORKFORCE_DATA: data }) });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout).data, data);
});

test('#1704 a DEFAULT-world task (six arguments) is run exactly as before', () => {
  const boot = standInEngine();
  const data = sandbox();
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-'],
    { encoding: 'utf8', env: logonEnv({ AGENT_WORKFORCE_DATA: data }) });
  assert.equal(out.status, 0, out.stderr);
  const seen = JSON.parse(out.stdout);
  assert.equal(seen.world, null);
  assert.equal(seen.data, data, 'no world, no override');
});

test('#1704 an agent that cannot enter its Kosmos STOPS, loudly and non-zero', () => {
  /* Running on against the default world's store would be the silent failure
     #2827 describes, so an unenterable world must look like a failed start. */
  const boot = standInEngine();
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-', '../escape'],
    { encoding: 'utf8', env: logonEnv({ AGENT_WORKFORCE_DATA: sandbox() }) });
  assert.notEqual(out.status, 0);
  assert.match(out.stderr, /could not enter its Kosmos/);
  assert.equal(out.stdout, '', 'the supervisor never loaded');
});

/* kosmos#9764: the task starts the shim with NO data root in its environment (the tests above put one there, which
   a real task never has). Argument eight is how a sandboxed board's root reaches the supervisor. */
function bareLogonEnv() {
  const env = logonEnv();
  delete env.AGENT_WORKFORCE_DATA;
  delete env.AGENT_WORKFORCE_HOME;
  return env;
}

test('#9764 THE SHIM PUTS ARGUMENT EIGHT IN THE ENVIRONMENT BEFORE THE SUPERVISOR LOADS', () => {
  const boot = standInEngine();
  const data = sandbox();
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-', '-', data],
    { encoding: 'utf8', env: bareLogonEnv() });
  assert.equal(out.status, 0, out.stderr);
  const seen = JSON.parse(out.stdout);
  assert.equal(seen.data, data, 'the supervisor was not loaded under the sandbox\'s data root');
  assert.equal(seen.root, nodePath.join(data, store.APP), 'and the STORE resolves the sandbox\'s root');
  // CONTROL: the same task line without argument eight gets no data root, so the read above can tell the two apart.
  const bare = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-'],
    { encoding: 'utf8', env: bareLogonEnv() });
  assert.equal(bare.status, 0, bare.stderr);
  const plain = JSON.parse(bare.stdout);
  assert.equal(plain.data, null);
  assert.notEqual(plain.root, nodePath.join(data, store.APP));
});

test('#9764 a NAMED world in a sandbox enters the world under the sandbox\'s root', () => {
  const boot = standInEngine();
  const data = sandbox();
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-', 'test', data],
    { encoding: 'utf8', env: bareLogonEnv() });
  assert.equal(out.status, 0, out.stderr);
  const seen = JSON.parse(out.stdout);
  const expected = worlds.envOverridesFor(worlds.baseRoot(Object.assign(bareLogonEnv(), { AGENT_WORKFORCE_DATA: data })), { id: 'test' });
  assert.equal(seen.world, 'test');
  assert.equal(seen.data, expected.AGENT_WORKFORCE_DATA, 'the world\'s root is not under the sandbox');
});

test('#9764 A TASK LINE WITHOUT ARGUMENT EIGHT STILL REACHES THE SANDBOX through the folder named beside the shim', () => {
  /* A task a sandboxed board registered before argument eight existed, or any line that lost it: the anchor it runs
     is the sandbox's, and that anchor names its folder, so the supervisor still never touches the real store. */
  const boot = standInEngine();
  const data = sandbox();
  const projects = sandbox(); const workers = sandbox();
  fs.writeFileSync(nodePath.join(nodePath.dirname(boot), anchor.ROOTS_NAME),
    JSON.stringify({ AGENT_WORKFORCE_DATA: data, AGENT_WORKFORCE_PROJECTS: projects, AGENT_WORKFORCE_WORKERS: workers }), 'utf8');
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-'],
    { encoding: 'utf8', env: bareLogonEnv() });
  assert.equal(out.status, 0, out.stderr);
  const seen = JSON.parse(out.stdout);
  assert.equal(seen.data, data);
  assert.equal(seen.root, nodePath.join(data, store.APP), 'the supervisor would have used another store');
  assert.equal(seen.workers, workers, 'review 2: the sandbox\'s workers folder did not ride');
  // Argument eight wins over the file (a re-registered line is the newer fact).
  const other = sandbox();
  const won = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-', '-', other],
    { encoding: 'utf8', env: bareLogonEnv() });
  assert.equal(won.status, 0, won.stderr);
  assert.equal(JSON.parse(won.stdout).data, other);
});

test('#9764 a folder name beside the shim that cannot be read STOPS the agent rather than running it on the real store', () => {
  const boot = standInEngine();
  fs.mkdirSync(nodePath.join(nodePath.dirname(boot), anchor.ROOTS_NAME));   // a directory: reading it fails, not ENOENT
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-'],
    { encoding: 'utf8', env: bareLogonEnv() });
  assert.notEqual(out.status, 0);
  assert.match(out.stderr, /could not be read/);
  assert.equal(out.stdout, '', 'the supervisor loaded');
});

test('#9764 review 2: folder names beside the shim that are not a full path, or not JSON, STOP the agent', () => {
  for (const body of ['C:\\x', JSON.stringify({ AGENT_WORKFORCE_WORKERS: 'rel/w' }), JSON.stringify(['/x']), 'null', '']) {
    const boot = standInEngine();
    fs.writeFileSync(nodePath.join(nodePath.dirname(boot), anchor.ROOTS_NAME), body, 'utf8');
    const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-'],
      { encoding: 'utf8', env: bareLogonEnv() });
    assert.notEqual(out.status, 0, body);
    assert.equal(out.stdout, '', 'the supervisor loaded on ' + body);
  }
});

test('#9764 review 3: the Windows full-path rule the shim emits is the one the board uses, and it names a drive or a share', () => {
  assert.ok(anchor.BOOT_JS.includes(anchor.WIN_FULL_PATH.toString()), 'the shim does not emit the shared rule');
  for (const ok of ['C:\\x', 'C:/x', 'D:\\.', '\\\\srv\\s']) assert.equal(anchor.WIN_FULL_PATH.test(ok), true, ok);
  for (const bad of ['\\data', 'D:foo', 'rel\\x', '\\\\', '/x']) assert.equal(anchor.WIN_FULL_PATH.test(bad), false, bad);
});

test('#9764 a relative argument eight STOPS, loudly and non-zero', () => {
  const boot = standInEngine();
  const out = cp.spawnSync(process.execPath, [boot, 'ava', 'C:\\work\\ava', '-', '-', 'claude', '-', '-', 'rel/data'],
    { encoding: 'utf8', env: bareLogonEnv() });
  assert.notEqual(out.status, 0);
  assert.match(out.stderr, /not a full path/);
  assert.equal(out.stdout, '', 'the supervisor never loaded');
});

test('#5386: the stand-in engine carries every module worlds.js loads at load time', () => {
  const files = withTopLevelDeps(['worlds.js']);
  for (const f of ['store.js', 'launchidentity.js', 'win32env.js']) assert.ok(files.includes(f), f + ' missing from ' + files.join(','));
  assert.ok(!files.includes('worldbootguard.js'), 'a require inside a function was followed');
});

test('#5386: the load-time require reader follows every top-level form and skips indented ones (control)', () => {
  const re = LOAD_TIME_REQUIRE;
  const src = "const a = require('./a');\nlet b = require(\"./b\");\nconst {\n  c1,\n} = require('./c');\nrequire('./d');\nconst e = require('./e.json');\nfunction f() {\n  return require('./lazy');\n}\n// require('./commented')\n";
  assert.deepEqual([...src.matchAll(re)].map((m) => m[1]), ['a', 'b', 'c', 'd', 'e.json']);
});
