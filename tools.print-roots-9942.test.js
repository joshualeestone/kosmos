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

function sandboxEnv(dir) {
  const home = path.join(dir, 'home');
  return {
    ...base,
    HOME: home, USERPROFILE: home, AGENT_WORKFORCE_HOME: home,
    AGENT_WORKFORCE_DATA: path.join(dir, 'data'), AGENT_WORKFORCE_PROJECTS: path.join(dir, 'projects'),
    AGENT_WORKFORCE_WORKERS: path.join(dir, 'workers'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'launch'),
  };
}
const inside = (p, dir) => String(p).toLowerCase().startsWith(String(dir).toLowerCase());

test('kosmos#9942: the product environment is not sandboxed and flags nothing', () => {
  const r = roots.report(roots.withoutSandbox(base));
  assert.equal(r.sandboxed, false);
  assert.deepEqual(r.flagged, []);
  assert.ok(r.rows.find((x) => x.key === 'data'), 'no data row');
});

test('kosmos#9942: a fully redirected sandbox is isolated: every folder it names is under the sandbox', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report(sandboxEnv(dir));
  assert.equal(r.sandboxed, true);
  assert.deepEqual(r.flagged.map((x) => x.key), [], 'a fully redirected sandbox was called not isolated');
  for (const row of r.rows) assert.ok(inside(row.value, dir), row.key + ' is outside the sandbox: ' + row.value);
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
  assert.deepEqual(r.flagged.map((x) => x.key), ['claude']);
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
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /Isolated: none of these folders/);
  const half = run({ ...base, AGENT_WORKFORCE_DATA: path.join(dir, 'data') });
  assert.equal(half.status, 1, half.stdout + half.stderr);
  assert.match(half.stdout, /NOT ISOLATED/);
  assert.deepEqual(fs.readdirSync(dir), [], 'the command wrote into the sandbox it was asked about');
});
