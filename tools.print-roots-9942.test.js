'use strict';
/**
 * kosmos#9942: tools/print-roots.js prints every folder a board started with a given environment would use, and flags
 * the ones that are the real install's while the environment is sandboxed. Pure (report() reads only the env handed to
 * it); the CLI arm runs the script as a child with a throwaway environment and reads its exit code.
 * Windows-only arms (the task-file folder, the update anchor) skip elsewhere, with their reason.
 *
 *   node --test tools.print-roots-9942.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const roots = require('./tools/print-roots');

const WIN = process.platform === 'win32';
const skipUnlessWin = WIN ? false : 'the update anchor and the task-file folder are Windows folders';
const base = { ...process.env };
for (const k of Object.keys(base)) if (/^AGENT_WORKFORCE_/.test(k)) delete base[k];
delete base.CLAUDE_CONFIG_DIR;
delete base.TMUX_TMPDIR;   // review 7: never inherit the runner's own socket folder
delete base.KOSMOS_TMUX_BIN_PICKED; delete base.KOSMOS_TMUX_BIN_PICKED_AS;   // review 8: nor a launcher's tmux pick

/* Review 6: an inert tmux is an existing SMALL file (a stub script); a missing path or a bare name runs the real one. One
   shared stub, outside every sandbox folder, so "writes nothing into the sandbox" still sees an empty folder. */
const STUB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-stub-'));
const TMUX_STUB = path.join(STUB_DIR, 'tmux');
fs.writeFileSync(TMUX_STUB, '#!/bin/sh\nexit 0\n');
function sandboxEnv(dir) {
  const home = path.join(dir, 'home');
  return {
    ...base,
    HOME: home, USERPROFILE: home, AGENT_WORKFORCE_HOME: home,
    AGENT_WORKFORCE_DATA: path.join(dir, 'data'), AGENT_WORKFORCE_PROJECTS: path.join(dir, 'projects'),
    AGENT_WORKFORCE_WORKERS: path.join(dir, 'workers'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'launch'), AGENT_WORKFORCE_TMUX_BIN: TMUX_STUB,   // review 3/6: an inert tmux (an existing small stub), as a whole sandbox has
  };
}
const inside = (p, dir) => String(p).toLowerCase().startsWith(String(dir).toLowerCase());

test('kosmos#9942: the product environment is not sandboxed and flags nothing', () => {
  const r = roots.report(roots.withoutSandbox(base));
  assert.equal(r.sandboxed, false);
  assert.deepEqual(r.flagged, []);
  assert.ok(r.rows.find((x) => x.key === 'data'), 'no data row');
});

test('kosmos#9942: a fully redirected sandbox names only its own folders, except, on Windows, the account\'s Claude folder its agents use', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report(sandboxEnv(dir));
  assert.equal(r.sandboxed, true);
  // Review 1: on Windows the agents run as tasks under the account, so its own .claude is what they use.
  assert.deepEqual(r.flagged.map((x) => x.key), WIN ? ['claude'] : [], 'flags: ' + JSON.stringify(r.flagged.map((x) => x.key)));
  for (const row of r.rows) if (!(WIN && row.key === 'claude')) assert.ok(inside(row.value, dir), row.key + ' is outside the sandbox: ' + row.value);
});

test('kosmos#9942 review 1: an AGENT_WORKFORCE_HOME-only sandbox keeps the REAL projects (and, on Windows, the real anchor)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report({ ...base, AGENT_WORKFORCE_HOME: path.join(dir, 'h'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'l') });
  const keys = r.flagged.map((x) => x.key);
  assert.ok(keys.includes('projects'), 'projects (os.homedir(), not AGENT_WORKFORCE_HOME) was not flagged: ' + JSON.stringify(keys));
  if (WIN) assert.ok(keys.includes('anchor'), 'the anchor (os.homedir()) was not flagged: ' + JSON.stringify(keys));
  assert.ok(!keys.includes('data'), 'data (which AGENT_WORKFORCE_HOME does move) was flagged');
});

test('kosmos#9942 review 1: the real folder spelled differently is still the real folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const realWorkers = roots.rootsFor(roots.withoutSandbox(base), process.platform, roots.accountProfile()).find((x) => x.key === 'workers').value;
  const spelled = WIN ? realWorkers.replace(/\\/g, '/') + '/' : realWorkers + '/';
  const e = { ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: spelled };
  const keys = roots.report(e).flagged.map((x) => x.key);
  assert.ok(keys.includes('workers'), 'the real workers folder, spelled ' + spelled + ', passed as isolated');
  assert.equal(roots.samePath('C:\\A\\b\\', 'c:/a/B', 'win32'), true);
  assert.equal(roots.samePath('/a/b/', '/a/b', 'linux'), true);
  assert.equal(roots.samePath('/a/b', '/a/B', 'linux'), false);
});

test('kosmos#9942: a half-sandboxed environment flags each folder still the real install\'s (control for the above)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report({ ...base, AGENT_WORKFORCE_DATA: path.join(dir, 'data') });
  assert.equal(r.sandboxed, true);
  const keys = r.flagged.map((x) => x.key);
  for (const k of ['workers', 'projects', 'claude']) assert.ok(keys.includes(k), k + ' was not flagged: ' + JSON.stringify(keys));
  assert.ok(!keys.includes('data'), 'the redirected data store was flagged');
});

test('kosmos#9942: a sandbox that shares the Claude account says so', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = sandboxEnv(dir);
  delete e.HOME; delete e.USERPROFILE; delete e.AGENT_WORKFORCE_HOME;   // HOME not redirected, as a sandbox that signs in with the person's Claude
  const r = roots.report({ ...base, ...e });
  { const k = r.flagged.map((x) => x.key); assert.ok(k.includes('claude') && k.includes('board-home'), JSON.stringify(k)); }   // review 4: its home is not moved either, and the board reads it
});

test('kosmos#9942 (Windows): the task-file folder moves with AGENT_WORKFORCE_LAUNCH, and the notes name the two Windows traps', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report(sandboxEnv(dir), 'win32');
  const tf = r.rows.find((x) => x.key === 'taskfiles');
  assert.equal(tf.value, path.win32.join(dir, 'launch', 'win32-tasks'));
  assert.match(tf.source, /9891/);
  const real = roots.report(roots.withoutSandbox(base), 'win32');
  assert.match(real.rows.find((x) => x.key === 'taskfiles').value, /System32[\\/]Tasks$/i);
  assert.ok(real.notes.some((n) => /real Task Scheduler/.test(n)));
  assert.ok(real.notes.some((n) => /9985/.test(n)), 'the LOCALAPPDATA hand-off trap is not named');
  assert.match(real.rows.find((x) => x.key === 'anchor').value, /AppData[\\/]Local[\\/]Kosmos[\\/]runtime$/i);
});

test('kosmos#9942: the command exits 1 when not isolated and 0 when isolated, and writes nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const run = (env) => cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'print-roots.js')], { env, encoding: 'utf8' });
  const ok = run(sandboxEnv(dir));
  if (WIN) {
    // Windows: the default-account agents run as tasks under the account and use its own .claude (win32launch.childEnv
    // sets no CLAUDE_CONFIG_DIR for them), so even a fully redirected sandbox shares that one folder, and says so.
    assert.equal(ok.status, 1, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /NOT ISOLATED: 1 of these folders is/);
    assert.match(ok.stdout, /default Claude account's folder the agents use[^\n]*REAL install/);
  } else {
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Isolated: none of these folders/);
  }
  const half = run({ ...base, AGENT_WORKFORCE_DATA: path.join(dir, 'data') });
  assert.equal(half.status, 1, half.stdout + half.stderr);
  assert.match(half.stdout, /NOT ISOLATED/);
  assert.deepEqual(fs.readdirSync(dir), [], 'the command wrote into the sandbox it was asked about');
});

test('kosmos#9942 review 2 (Windows): the agents\' own folders are listed, and a sandbox with no AGENT_WORKFORCE_DATA gives them the REAL ones', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  // HOME moved, PROJECTS/LAUNCH set, but no DATA: no roots file, so the agents' tasks resolve from the account profile.
  const e = { ...base, HOME: path.join(dir, 'h'), USERPROFILE: path.join(dir, 'h'), AGENT_WORKFORCE_PROJECTS: path.join(dir, 'p'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'l') };
  const keys = roots.report(e, 'win32').flagged.map((x) => x.key);
  for (const k of ['agent-data', 'agent-workers', 'agent-projects']) assert.ok(keys.includes(k), k + ' was not flagged: ' + JSON.stringify(keys));
  // Control: with DATA (and so the roots file), the agents' folders follow the sandbox.
  const full = roots.report(sandboxEnv(dir), 'win32').flagged.map((x) => x.key);
  for (const k of ['agent-data', 'agent-workers', 'agent-projects']) assert.ok(!full.includes(k), k + ' flagged in a full sandbox: ' + JSON.stringify(full));
});

test('kosmos#9942 review 2 (Mac/Linux): the board\'s CLAUDE_CONFIG_DIR does not isolate the agents\' Claude folder', { skip: WIN ? 'the Mac/Linux agents\' HOME rule' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = { ...base, CLAUDE_CONFIG_DIR: path.join(dir, 'c'), AGENT_WORKFORCE_DATA: path.join(dir, 'd'), AGENT_WORKFORCE_PROJECTS: path.join(dir, 'p'), AGENT_WORKFORCE_WORKERS: path.join(dir, 'w'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'l') };
  assert.ok(roots.report(e).flagged.map((x) => x.key).includes('claude'), 'a sandbox with only the board\'s CLAUDE_CONFIG_DIR moved passed as isolated');
});

test('kosmos#9942 review 3: a sandbox that moves only the profile folders (no AGENT_WORKFORCE_*) is still a sandbox, and not isolated', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = { ...base, USERPROFILE: path.join(dir, 'p'), HOME: path.join(dir, 'p'), APPDATA: path.join(dir, 'r'), LOCALAPPDATA: path.join(dir, 'l') };
  const r = roots.report(e, 'win32');
  assert.equal(r.sandboxed, true, 'moved profile folders read as the product\'s own');
  const keys = r.flagged.map((x) => x.key);
  for (const k of ['agent-data', 'agent-workers', 'agent-projects']) assert.ok(keys.includes(k), k + ' not flagged: ' + JSON.stringify(keys));
});

test('kosmos#9942 review 3 (Mac/Linux): a sandbox on the real tmux server is not isolated', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = { ...sandboxEnv(dir) };
  delete e.AGENT_WORKFORCE_TMUX_BIN;
  const r = roots.report(e);
  assert.ok(r.flagged.some((x) => x.key === 'tmux'), 'a sandbox on the real tmux server passed as isolated');
});

test('kosmos#9942 review 5: a link to a real folder is the real folder, and an unresolved folder is never isolated', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const realWorkers = roots.rootsFor(roots.withoutSandbox(base), 'win32', roots.accountProfile()).find((x) => x.key === 'workers').value;
  const link = path.join(dir, 'link-to-real-workers');
  let linked = true;
  try { fs.symlinkSync(realWorkers, link, 'junction'); } catch { linked = false; }   // a junction needs no admin rights
  if (linked) {
    const keys = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: link }, 'win32').flagged.map((x) => x.key);
    assert.ok(keys.includes('workers'), 'a junction to the real workers folder passed as isolated: ' + JSON.stringify(keys));
    fs.rmdirSync(link);   // removes the junction only, never its target
  }
  const keys2 = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_DATA: 'relative-data' }, 'win32').flagged.map((x) => x.key);
  assert.ok(keys2.includes('data'), 'an unresolved data store was not flagged: ' + JSON.stringify(keys2));
});

test('kosmos#9942 review 5 (Mac/Linux): a real tmux program given as the stub, with no socket folder, is the real server', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const big = path.join(dir, 'tmux');
  fs.writeFileSync(big, Buffer.alloc(128 * 1024));   // stands in for a real binary by size only
  const r = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_TMUX_BIN: big });
  assert.ok(r.flagged.some((x) => x.key === 'tmux'), 'a real tmux program passed as a stub');
  const ok = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_TMUX_BIN: big, TMUX_TMPDIR: path.join(dir, 'data', 'sock') });   // review 7: inside the sandbox's own folder
  assert.ok(!ok.flagged.some((x) => x.key === 'tmux'), 'a private socket folder still flagged (control)');
});

test('kosmos#9942 review 6: the Mac case fold, and a bare tmux name, and the real Mac board (its CLI exports the real tmux) is the product', () => {
  assert.equal(roots.samePath('/Users/Me/work/workers', '/users/me/work/workers/', 'darwin'), true, 'APFS ignores case');
  assert.equal(roots.samePath('/home/me/w', '/home/Me/w', 'linux'), false, 'Linux keeps case (control)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  if (!WIN) {
    const bare = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_TMUX_BIN: 'tmux' });
    assert.ok(bare.flagged.some((x) => x.key === 'tmux'), 'a bare tmux name (the real one on PATH) passed as isolated');
    // Review 8 NIT: a 128 KB file stands in for the real program (macOS has no /usr/bin/tmux, so a missing path tested nothing).
    const big = path.join(dir, 'real-tmux');
    fs.writeFileSync(big, Buffer.alloc(128 * 1024));
    const product = roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: big });
    assert.equal(product.sandboxed, false, 'the real board (with the CLI\'s real tmux) read as a sandbox');
  }
});

test('kosmos#9942 review 7: an inherited TMUX_TMPDIR is the real server; a stub alone marks a sandbox; a missing stub path is real', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const inherited = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_TMUX_BIN: 'tmux', TMUX_TMPDIR: '/tmp/someones-own' });
  assert.ok(inherited.flagged.some((x) => x.key === 'tmux'), 'a TMUX_TMPDIR outside the sandbox passed as private');
  const stubOnly = roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: TMUX_STUB });
  assert.equal(stubOnly.sandboxed, true, 'a stub-only environment read as the product');
  assert.ok(stubOnly.flagged.length > 0, 'a stub-only environment (every folder real) passed as isolated');
  const missing = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_TMUX_BIN: path.join(dir, 'no-such-tmux') });
  assert.ok(missing.flagged.some((x) => x.key === 'tmux'), 'a missing stub path passed as a stub');
});

test('kosmos#9942 review 8 (Mac/Linux): a small tmux the launcher picked is the real board, and a stub over an inherited pick marker is the real server', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  // An asdf-style shim (a small file) that the launcher picked and marked: the real board, not a sandbox.
  const shim = path.join(dir, 'asdf-tmux');
  fs.writeFileSync(shim, '#!/bin/sh\nexec asdf exec tmux "$@"\n');
  const picked = { ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: shim, KOSMOS_TMUX_BIN_PICKED: '1', KOSMOS_TMUX_BIN_PICKED_AS: shim };
  assert.equal(roots.report(picked).sandboxed, false, 'the real board with a launcher-picked small shim read as a sandbox');
  // Control: the same small file with no marker is a stub, so a sandbox's mark.
  assert.equal(roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: shim }).sandboxed, true, 'an unmarked stub no longer marks a sandbox (control)');
  // A whole sandbox with a stub, but the marker inherited from an agent's pane (PICKED_AS names another tmux): the CLI
  // re-picks the real tmux, so it is the real server, and a note says why.
  const inherited = roots.report({ ...sandboxEnv(dir), KOSMOS_TMUX_BIN_PICKED: '1', KOSMOS_TMUX_BIN_PICKED_AS: '/opt/homebrew/bin/tmux' });
  assert.ok(inherited.flagged.some((x) => x.key === 'tmux'), 'a stub over an inherited pick marker passed as isolated');
  assert.ok(inherited.notes.some((n) => /KOSMOS_TMUX_BIN_PICKED/.test(n)), 'no note names the inherited marker');
  // Control: the same sandbox without the marker keeps its stub and is not flagged for tmux.
  const clean = roots.report(sandboxEnv(dir));
  assert.ok(!clean.flagged.some((x) => x.key === 'tmux'), 'a clean stub sandbox flagged for tmux (control)');
  assert.ok(!clean.notes.some((n) => /KOSMOS_TMUX_BIN_PICKED/.test(n)), 'a clean sandbox carries the marker note (control)');
});
