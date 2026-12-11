'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/*
 * kosmos#10803: a sandboxed board on Windows that serves its own port hands that port to each agent it registers, as the
 * ninth field of the agent's task line (beside the data root, field 8), so the agent's hooks report to that board
 * rather than to the board on the default port, which refuses them as "not your Kosmos". Per agent, as the Mac's plist
 * does (#577); never in the anchor's shared files, which a person's chosen real folder can share with a second board.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const anchor = require('./win32anchor');
const job = require('./win32job');
const argv = require('./win32argv');
const win32launch = require('./win32launch');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-port-10803-')); }
/* As win32anchor.test.js does: on this Mac a Windows-shaped anchor path is a RELATIVE folder name, so anchoring
   would create it in the cwd (the worktree). Run from a temp dir instead, removed at the end. */
const origCwd = process.cwd();
const leakCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-port-10803-cwd-'));
process.chdir(leakCwd);
test.after(() => {
  try { process.chdir(origCwd); } catch { /* the process is ending anyway */ }
  try { fs.rmSync(leakCwd, { recursive: true, force: true }); } catch { /* best effort */ }
});

test('ownBoardPort reads PORT exactly as server.js does, and names only a port other than the default', () => {
  const served = (v) => Number(v || 16180);   // server.js: const PORT = Number(process.env.PORT || 16180)
  for (const v of ['16194', ' 16194 ', '+16194', '1e4', '0x2710', '8080']) {
    assert.equal(anchor.ownBoardPort({ PORT: v }), String(served(v)), 'PORT ' + JSON.stringify(v));
  }
  for (const v of [undefined, '', '16180', '0', '65536', '16x', '-1', '8080.5']) {
    assert.equal(anchor.ownBoardPort(v === undefined ? {} : { PORT: v }), '', 'PORT ' + JSON.stringify(v));
  }
  assert.equal(anchor.ownBoardPort(null), '');
});

const C = 'C:\\sbx\\data';
function lineArgs(exec) { return exec.args.match(/"[^"]*"/g).map((q) => q.slice(1, -1)).slice(1); }

test('a sandboxed board on its own port puts the port on the task line, after the data root', () => {
  const line = lineArgs(job.taskExec({ name: 'zz', cwd: 'C:\\w', dataRoot: C, world: 'default' }, { PORT: '16194' }));
  assert.deepEqual(line.slice(6), ['-', C, '16194'], line.join(' | '));
  assert.equal(argv.specFromArgv(line).port, '16194');
  assert.equal(argv.specFromArgv(line).dataRoot, C);
});

test('with a named world, the port is still field 9, after the world and the data root', () => {
  const line = lineArgs(job.taskExec({ name: 'zz', cwd: 'C:\\w', dataRoot: C, world: 'staging' }, { PORT: '16194' }));
  assert.deepEqual(line.slice(6), ['staging', C, '16194'], line.join(' | '));
  const spec = argv.specFromArgv(line);
  assert.equal(spec.world, 'staging');
  assert.equal(spec.port, '16194');
});

test('taskSpec reads a nine-field line back without losing the agent\'s other facts', () => {
  const env = { PORT: '16194', USERNAME: 'jo', USERDOMAIN: 'PC' };
  const xml = job.taskXml({ name: 'zz10803', cwd: 'C:\\w', configDir: 'C:\\cfg', dataRoot: C, world: 'default', node: 'C:\\a\\node.exe', supervisor: 'C:\\a\\supervisor-boot.js' }, env);
  assert.match(xml, /&quot;16194&quot;|"16194"/, 'the port is not on the line');
  const spec = job.taskSpec('zz10803', undefined, { known: true, registered: true, xml });
  assert.equal(spec.known, true, JSON.stringify(spec));
  assert.equal(spec.spec.configDir, 'C:\\cfg', JSON.stringify(spec));
  assert.equal(spec.spec.dataRoot, C);
  assert.equal(spec.spec.port, '16194');
});

test('no port on the line on the default port, or when the board has no data root of its own', () => {
  const dflt = lineArgs(job.taskExec({ name: 'zz', cwd: 'C:\\w', dataRoot: C, world: 'default' }, { PORT: '16180' }));
  assert.deepEqual(dflt.slice(6), ['-', C]);
  assert.equal(argv.specFromArgv(dflt).port, undefined);
  // A board sharing the person's store (no data root): its agents reporting to the default board is right.
  const shared = lineArgs(job.taskExec({ name: 'zz', cwd: 'C:\\w', dataRoot: null, world: 'default' }, { PORT: '16194' }));
  assert.equal(shared.length, 6, shared.join(' | '));
});

/* The shim, run for real against a stand-in supervisor that prints the port it was handed. */
function runShim(lineTail) {
  const dir = tmp();
  const engine = path.join(dir, 'app', 'engine');
  fs.mkdirSync(engine, { recursive: true });
  fs.writeFileSync(path.join(engine, 'win32supervisor.js'),
    'exports.main = () => { process.stdout.write("PORT:" + (process.env.KOSMOS_PORT === undefined ? "unset" : process.env.KOSMOS_PORT)); };', 'utf8');
  const boot = path.join(dir, anchor.BOOT_NAME);
  fs.writeFileSync(boot, anchor.BOOT_JS, 'utf8');
  fs.writeFileSync(path.join(dir, 'engine-path'), engine, 'utf8');
  const env = Object.assign({}, process.env);
  delete env.KOSMOS_PORT;
  return cp.spawnSync(process.execPath, [boot, 'winagent-1', 'C:\\work\\a', '-', '-', 'claude', '-'].concat(lineTail), { encoding: 'utf8', env });
}

test('the shim hands the port on the line to the supervisor, and the agent\'s environment carries it', () => {
  const data = tmp();
  const out = runShim(['-', data, '16194']);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, 'PORT:16194');
  // And win32launch passes the supervisor's environment on to the agent with the port intact.
  const child = win32launch.childEnv({ KOSMOS_PORT: '16194', Path: 'C:\\x' }, 'tok', null, null, 'claude', {});
  assert.equal(child.KOSMOS_PORT, '16194');
});

test('the shim sets no port when the line names none', () => {
  for (const tail of [[], ['-', tmp()], ['-', tmp(), '-']]) {
    const out = runShim(tail);
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.stdout, 'PORT:unset', JSON.stringify(tail));
  }
});

test('the shim refuses a port that is not a port, loudly and non-zero', () => {
  for (const bad of ['0', '70000', '16x', 'http://x']) {
    const out = runShim(['-', tmp(), bad]);
    assert.notEqual(out.status, 0, 'a bad port ' + JSON.stringify(bad) + ' started the agent');
    assert.match(out.stderr, /^kosmos: this agent's board port is not a port/m, out.stderr);
    assert.doesNotMatch(out.stderr, /SyntaxError/, out.stderr);
    assert.equal(out.stdout, '', 'the supervisor ran');
  }
});

test('the port never goes into the anchor\'s shared roots file', () => {
  const dir = tmp();
  const src = path.join(dir, 'src-node.exe');
  fs.writeFileSync(src, 'stand-in', 'utf8');
  const r = anchor.ensureAnchored({ platform: 'win32', home: 'C:\\Users\\jo', env: { AGENT_WORKFORCE_DATA: dir, PORT: '16194' }, node: src, engineDir: 'C:\\Kosmos\\0.8.59\\app\\engine' });
  assert.equal(r.ok, true, r.because || '');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r.dir, anchor.ROOTS_NAME), 'utf8')), { AGENT_WORKFORCE_DATA: dir });
});

/* installPlan with a stand-in anchor, so the shim on disk can be an older one. */
function installWith(shimText, env) {
  const dir = tmp();
  const boot = path.join(dir, anchor.BOOT_NAME);
  fs.writeFileSync(boot, shimText, 'utf8');
  const asked = [];
  job.setRunner((args) => { asked.push(args[0]); return { ok: true, out: '' }; });
  job.setAnchorer(() => ({ ok: true, node: path.join(dir, 'node.exe'), boot, dir }));
  try {
    return { r: job.install({ name: 'zz10803', cwd: tmp(), dataRoot: C, env }), asked };
  } finally { job.setRunner(null); job.setAnchorer(null); }
}

test('an agent is not registered with a port its shim cannot read, and the board says why', () => {
  const { r, asked } = installWith('// an older shim: reads field 8, not field 9\n', { PORT: '16194' });
  assert.equal(r.ok, false);
  assert.equal(r.refused, 'port', JSON.stringify(r));
  assert.match(r.because, /runs on port 16194/);
  assert.match(r.because, /did not start zz10803/);
  assert.ok(!asked.includes('/Create'), 'a task was registered: ' + asked.join(','));
});

test('the same older shim is fine on the default port, and this build\'s shim is fine on any port', () => {
  const user = { USERNAME: 'jo', USERDOMAIN: 'PC' };
  const dflt = installWith('// an older shim\n', Object.assign({ PORT: '16180' }, user));
  assert.equal(dflt.r.ok, true, JSON.stringify(dflt.r));
  const current = installWith(anchor.BOOT_JS, Object.assign({ PORT: '16194' }, user));
  assert.equal(current.r.ok, true, JSON.stringify(current.r));
  assert.ok(current.asked.includes('/Create'), 'the task was not registered: ' + current.asked.join(','));
});

test('through the real anchoring: an app in the updater\'s folder keeps an older shim, so a port agent is refused', () => {
  const home = 'C:\\Users\\jo';
  const data = tmp();
  const env = { AGENT_WORKFORCE_DATA: data, PORT: '16194', USERNAME: 'jo', USERDOMAIN: 'PC' };
  const runtime = anchor.anchorDir('win32', home, env);
  fs.mkdirSync(runtime, { recursive: true });
  const older = '// an older shim that never reads field 9\n';
  fs.writeFileSync(path.join(runtime, anchor.BOOT_NAME), older, 'utf8');
  // The pointer names a live app, so the updater's-folder path keeps everything as it is.
  const live = path.join(tmp(), 'app', 'engine');
  fs.mkdirSync(live, { recursive: true });
  fs.writeFileSync(path.join(live, '..', 'server.js'), '// live app', 'utf8');
  fs.writeFileSync(path.join(runtime, anchor.POINTER_NAME), live, 'utf8');
  const updating = path.join(tmp(), '.kosmos-update', 'previous-0.8.58', 'app', 'engine');
  fs.mkdirSync(updating, { recursive: true });
  const asked = [];
  job.setRunner((args) => { asked.push(args[0]); return { ok: true, out: '' }; });
  try {
    const r = job.install({ name: 'zz10803', cwd: tmp(), dataRoot: C, env, platform: 'win32', home, node: path.join(tmp(), 'node.exe'), engineDir: updating });
    assert.equal(r.refused, 'port', JSON.stringify(r));
    assert.ok(!asked.includes('/Create'), 'a task was registered: ' + asked.join(','));
    assert.equal(fs.readFileSync(path.join(runtime, anchor.BOOT_NAME), 'utf8'), older, 'sanity: the older shim was kept');
  } finally { job.setRunner(null); }
});

test('review 3: a sandbox whose port the computer picks (PORT=0) registers no agent, and says why', () => {
  const { r, asked } = installWith(anchor.BOOT_JS, { PORT: '0', USERNAME: 'jo', USERDOMAIN: 'PC' });
  assert.equal(r.refused, 'port', JSON.stringify(r));
  assert.match(r.because, /a port the computer picked/);
  assert.ok(!asked.includes('/Create'), 'a task was registered: ' + asked.join(','));
});
