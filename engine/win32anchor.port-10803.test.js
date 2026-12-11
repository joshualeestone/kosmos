'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/*
 * kosmos#10803: a sandboxed board on Windows that serves its own port hands that port to its agents, through its own
 * anchor's roots file, so their hooks report to it rather than to the board on the default port (which refuses them as
 * "not your Kosmos"). A board on another port that cannot hand it over registers no agent and says why.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const anchor = require('./win32anchor');
const job = require('./win32job');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-port-10803-')); }
/* As win32anchor.test.js does: on this Mac a Windows-shaped anchor path is a RELATIVE folder name, so the anchoring
   would create it in the cwd (the worktree). Run from a temp dir instead, removed at the end. */
const origCwd = process.cwd();
const leakCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-port-10803-cwd-'));
process.chdir(leakCwd);
test.after(() => {
  try { process.chdir(origCwd); } catch { /* the process is ending anyway */ }
  try { fs.rmSync(leakCwd, { recursive: true, force: true }); } catch { /* best effort */ }
});
function rootsOf(dir) { return JSON.parse(fs.readFileSync(path.join(dir, anchor.ROOTS_NAME), 'utf8')); }
function anchored(env) {
  const dir = tmp();
  const src = path.join(dir, 'src-node.exe');
  fs.writeFileSync(src, 'stand-in', 'utf8');
  const r = anchor.ensureAnchored({ platform: 'win32', home: 'C:\\Users\\jo', env, node: src, engineDir: 'C:\\Kosmos\\0.8.59\\app\\engine' });
  assert.equal(r.ok, true, r.because || '');
  return r;
}

test('ownBoardPort: only a valid port other than the default', () => {
  assert.equal(anchor.ownBoardPort({ PORT: '16194' }), '16194');
  assert.equal(anchor.ownBoardPort({ PORT: ' 16194 ' }), '16194');
  for (const v of [undefined, '', '16180', '0', '65536', '16x', '-1', '1e4']) {
    assert.equal(anchor.ownBoardPort(v === undefined ? {} : { PORT: v }), '', 'PORT ' + JSON.stringify(v));
  }
  assert.equal(anchor.ownBoardPort(null), '');
});

test('the roots file carries the board port for a sandbox on its own port, and none on the default port', () => {
  const data = tmp();
  assert.deepEqual(rootsOf(anchored({ AGENT_WORKFORCE_DATA: data, PORT: '16194' }).dir),
    { AGENT_WORKFORCE_DATA: data, KOSMOS_PORT: '16194' });
  assert.deepEqual(rootsOf(anchored({ AGENT_WORKFORCE_DATA: data, PORT: '16180' }).dir), { AGENT_WORKFORCE_DATA: data },
    'the default port was stamped');
  assert.deepEqual(rootsOf(anchored({ AGENT_WORKFORCE_DATA: data }).dir), { AGENT_WORKFORCE_DATA: data });
  // The person's own anchor (no data root of the board's own) never gets a file, so it can never carry a test port.
  const local = tmp();
  const r = anchored({ LOCALAPPDATA: local, PORT: '16194' });
  assert.equal(fs.existsSync(path.join(r.dir, anchor.ROOTS_NAME)), false, 'the person\'s anchor was given a port');
});

/* The shim, run for real against a stand-in supervisor that prints the port it was handed. */
function runShim(roots) {
  const dir = tmp();
  const engine = path.join(dir, 'app', 'engine');
  fs.mkdirSync(engine, { recursive: true });
  fs.writeFileSync(path.join(engine, 'win32supervisor.js'),
    'exports.main = () => { process.stdout.write("PORT:" + (process.env.KOSMOS_PORT === undefined ? "unset" : process.env.KOSMOS_PORT)); };', 'utf8');
  const boot = path.join(dir, anchor.BOOT_NAME);
  fs.writeFileSync(boot, anchor.BOOT_JS, 'utf8');
  fs.writeFileSync(path.join(dir, 'engine-path'), engine, 'utf8');
  if (roots !== undefined) fs.writeFileSync(path.join(dir, anchor.ROOTS_NAME), JSON.stringify(roots), 'utf8');
  const env = Object.assign({}, process.env);
  delete env.KOSMOS_PORT;
  return cp.spawnSync(process.execPath, [boot, 'winagent-1', 'C:\\work\\a', '-', '-', 'claude'], { encoding: 'utf8', env });
}

test('the shim hands the named port to the supervisor, and the agent inherits it', () => {
  const data = tmp();
  const out = runShim({ AGENT_WORKFORCE_DATA: data, KOSMOS_PORT: '16194' });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, 'PORT:16194');
});

test('the shim sets no port when none is named, or when there is no roots file', () => {
  const none = runShim({ AGENT_WORKFORCE_DATA: tmp() });
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, 'PORT:unset');
  const product = runShim(undefined);
  assert.equal(product.status, 0, product.stderr);
  assert.equal(product.stdout, 'PORT:unset');
});

test('the shim refuses a port that is not a port, loudly and non-zero', () => {
  for (const bad of ['0', '70000', '16x', '', 'http://x']) {
    const out = runShim({ AGENT_WORKFORCE_DATA: tmp(), KOSMOS_PORT: bad });
    assert.notEqual(out.status, 0, 'a bad port ' + JSON.stringify(bad) + ' started the agent');
    assert.match(out.stderr, /is not a port/, out.stderr);
    assert.equal(out.stdout, '', 'the supervisor ran');
  }
});

test('a board refreshes an older shim that cannot read the port, only when there is a port to read', () => {
  const dir = tmp();
  const home = 'C:\\Users\\jo';
  const env = { AGENT_WORKFORCE_DATA: dir, PORT: '16194' };
  const runtime = anchor.anchorDir('win32', home, env);
  const boot = path.join(runtime, anchor.BOOT_NAME);
  fs.mkdirSync(runtime, { recursive: true });
  // A shim from before this change: it reads the roots file (names it) but never the port.
  const older = '// an older shim that reads ' + anchor.ROOTS_NAME + ' only\n';
  fs.writeFileSync(boot, older);
  assert.deepEqual(anchor.refreshSandboxRoots({ platform: 'win32', home, env }), { done: 'wrote' });
  assert.equal(fs.readFileSync(boot, 'utf8'), anchor.BOOT_JS, 'the older shim was kept, and its agents would report to 16180');
  assert.equal(rootsOf(runtime).KOSMOS_PORT, '16194');
  // On the default port there is nothing for it to miss, so the older shim is left alone.
  fs.writeFileSync(boot, older);
  assert.deepEqual(anchor.refreshSandboxRoots({ platform: 'win32', home, env: { AGENT_WORKFORCE_DATA: dir } }), { done: 'wrote' });
  assert.equal(fs.readFileSync(boot, 'utf8'), older);
  // A shim that already reads the port (this build's or a newer one) is never rewritten.
  const newer = anchor.BOOT_JS + '\n// a newer build\n';
  fs.writeFileSync(boot, newer);
  assert.deepEqual(anchor.refreshSandboxRoots({ platform: 'win32', home, env }), { done: 'wrote' });
  assert.equal(fs.readFileSync(boot, 'utf8'), newer);
});

test('a board on another port with no data root of its own registers no agent, and says why', (t) => {
  const asked = [];
  job.setRunner((args) => { asked.push(args[0]); return { ok: false, out: 'ERROR: The system cannot find the file specified.' }; });
  job.setSandboxGuard(true);
  t.after(() => { job.setRunner(null); job.setSandboxGuard(false); });
  const r = job.portRefusal('zz10803', { PORT: '16194' });
  assert.equal(r && r.refused, 'port');
  assert.match(r.because, /runs on port 16194/);
  assert.match(r.because, /did not start zz10803/);
  // A sandbox on its own port hands the port over instead, and the default port has nothing to hand over.
  assert.equal(job.portRefusal('zz10803', { PORT: '16194', AGENT_WORKFORCE_DATA: tmp() }), null);
  assert.equal(job.portRefusal('zz10803', { PORT: '16180' }), null);
  assert.equal(job.portRefusal('zz10803', {}), null);
  assert.deepEqual(asked, [], 'the refusal asked the scheduler something');
});

test('installPlan refuses through portRefusal before any scheduler write', (t) => {
  const asked = [];
  job.setRunner((args) => { asked.push(args[0]); return { ok: true, out: '' }; });
  job.setSandboxGuard(true);
  t.after(() => { job.setRunner(null); job.setSandboxGuard(false); });
  const r = job.install({ name: 'zz10803', cwd: tmp(), env: { PORT: '16194' } });
  assert.equal(r.ok, false);
  assert.equal(r.refused, 'port', JSON.stringify(r));
  assert.ok(!asked.includes('/Create'), 'a task was registered: ' + asked.join(','));
});

test('the guard stays off for a test process that sets PORT for its own server', (t) => {
  job.setRunner(() => ({ ok: true, out: '' }));
  t.after(() => job.setRunner(null));
  assert.equal(job.portRefusal('zz10803', { PORT: '16194' }), null);
});
