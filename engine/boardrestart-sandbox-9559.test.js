'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9559: a sandboxed board never restarts through the installed `kosmos` CLI. That CLI stops the board in its own
 * home's board.pid, so a sandbox started from a person's installed app would stop the person's board (the Mac/Linux
 * shape of #9557). A stand-in installed layout (bin/kosmos + app/server.js) is built in a temp folder and the module's
 * real lookup is pointed at it (setInstallProbeRoot); spawns are recorded (setSpawner), never run, so nothing real is
 * started on any platform. The launchctl arm refuses here because the LaunchAgents folder it reads holds no board
 * plist, and the Linux arm because the systemd unit folder it reads is empty, so the CLI fallback is the only way the
 * restart could go.
 *
 *   node --test engine/boardrestart-sandbox-9559.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const LAUNCH = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-launch-'));
const ROOT = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-install-'));
fs.mkdirSync(nodePath.join(ROOT, 'bin'));
fs.mkdirSync(nodePath.join(ROOT, 'app'));
fs.writeFileSync(nodePath.join(ROOT, 'app', 'server.js'), '// stand-in\n');
const CLI = nodePath.join(ROOT, 'bin', 'kosmos');
fs.writeFileSync(CLI, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

// Nothing real is read: HOME is a temp folder (so the launchctl arm looks in an empty LaunchAgents), the systemd unit
// folder is an empty temp one, and launchctl/systemctl are stubs that refuse.
const FAKE_HOME = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-home-'));
const NO_UNITS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-units-'));
const ROOT_VARS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS'];
const SANDBOX_KEYS = [...ROOT_VARS, 'AGENT_WORKFORCE_LAUNCH'];
const NAMED_WORLD = { AGENT_WORKFORCE_DATA: '/w2/data', AGENT_WORKFORCE_PROJECTS: '/w2/projects', AGENT_WORKFORCE_WORKERS: '/w2/workers',
  KOSMOS_PRE_WORLD_ROOTS: JSON.stringify({ world: 'w2', roots: {} }) };   // a person's board on Kosmos 2: roots set by the world, none before it

/* Each test sets the environment it is about and restores the file's own afterwards. */
const SAVED = {};
for (const k of [...SANDBOX_KEYS, 'KOSMOS_PRE_WORLD_ROOTS', 'AGENT_WORKFORCE_SYSTEMD_DIR', 'HOME']) SAVED[k] = process.env[k];
function useEnv(vars) {
  for (const k of Object.keys(SAVED)) delete process.env[k];
  Object.assign(process.env, { HOME: FAKE_HOME }, vars);
}
test.afterEach(() => { const lb = require('./linuxboard'); lb.setSystemdDirForTests(null); lb.setRunnerForTests(null); for (const [k, v] of Object.entries(SAVED)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

function fresh() {
  delete require.cache[require.resolve('./boardrestart')];
  const board = require('./boardrestart');
  const linuxboard = require('./linuxboard');
  linuxboard.setSystemdDirForTests(() => NO_UNITS);
  linuxboard.setRunnerForTests(() => ({ ok: false, because: 'stub: no systemctl in this test' }));
  board.setRunner(() => ({ ok: false, because: 'stub: no launchctl in this test' }));
  board.setInstallProbeRoot(ROOT);
  const spawned = [];
  board.setSpawner((cmd, args) => { spawned.push([cmd, ...args].join(' ')); return { on() {}, unref() {} }; });
  return { board, spawned };
}

test('the lookup: an unsandboxed board finds the installed CLI; each sandbox folder alone hides it; a named world does not', () => {
  const { board } = fresh();
  assert.equal(board.defaultInstalledCli({}), CLI, 'CONTROL: an unsandboxed board must find the stand-in CLI, or this file proves nothing');
  for (const k of SANDBOX_KEYS) assert.equal(board.defaultInstalledCli({ [k]: '/tmp/x' }), null, k + ' alone made a sandbox that still found the installed CLI');
  assert.equal(board.defaultInstalledCli(NAMED_WORLD), CLI, 'a person’s board on a named world was taken for a sandbox (#2628’s mistake)');
  assert.equal(board.defaultInstalledCli({ ...NAMED_WORLD, AGENT_WORKFORCE_LAUNCH: '/tmp/x' }), null, 'a sandbox on a named world must still be a sandbox');
});

for (const platform of ['darwin', 'linux']) {
  test(`${platform}: a sandboxed board refuses, says the sandbox is why, and never spawns the installed kosmos`, () => {
    useEnv({ AGENT_WORKFORCE_DATA: '/tmp/sb/data', AGENT_WORKFORCE_PROJECTS: '/tmp/sb/p', AGENT_WORKFORCE_WORKERS: '/tmp/sb/w', AGENT_WORKFORCE_LAUNCH: LAUNCH });
    const { board, spawned } = fresh();
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, false, JSON.stringify(can));
    assert.equal(can.because, board.SANDBOX_NO_RESTART, JSON.stringify(can));
    assert.equal(board.selfRestart(platform, {}).ok, false);
    assert.deepEqual(spawned, [], 'the installed kosmos was spawned from a sandboxed board');
  });

  test(`${platform}: CONTROL, a person’s board on a named world restarts through the installed kosmos (restart --force)`, () => {
    useEnv(NAMED_WORLD);
    const { board, spawned } = fresh();
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, true, JSON.stringify(can));
    assert.equal(can.via, 'kosmos');
    assert.equal(board.selfRestart(platform, {}).ok, true);
    assert.deepEqual(spawned, [CLI + ' restart --force'], 'the control never spawned the stand-in, so the refusal above could be vacuous');
  });
}

test('canSelfRestart: a sandbox on a named world, and a board whose world marker cannot be read, are both refused', () => {
  const cases = {
    'a sandbox on a named world': { ...NAMED_WORLD, AGENT_WORKFORCE_LAUNCH: LAUNCH },
    'an unreadable world marker with the roots set': { AGENT_WORKFORCE_DATA: '/x/data', AGENT_WORKFORCE_PROJECTS: '/x/p', AGENT_WORKFORCE_WORKERS: '/x/w', KOSMOS_PRE_WORLD_ROOTS: 'not json' },
    'a marker with no roots in it': { AGENT_WORKFORCE_DATA: '/x/data', AGENT_WORKFORCE_PROJECTS: '/x/p', AGENT_WORKFORCE_WORKERS: '/x/w', KOSMOS_PRE_WORLD_ROOTS: JSON.stringify({ world: 'w2' }) },
  };
  for (const [name, vars] of Object.entries(cases)) {
    useEnv(vars);
    const { board, spawned } = fresh();
    for (const platform of ['darwin', 'linux']) {
      const can = board.canSelfRestart(platform);
      assert.equal(can.canRestart, false, name + ' on ' + platform + ': ' + JSON.stringify(can));
      assert.equal(can.because, board.SANDBOX_NO_RESTART, name + ' on ' + platform);
      assert.equal(board.selfRestart(platform, {}).ok, false);
    }
    assert.deepEqual(spawned, [], name + ': the installed kosmos was spawned');
  }
});

test('a sandboxed board run from source (no installed CLI beside it) keeps its own reason, not the sandbox sentence', () => {
  useEnv({ AGENT_WORKFORCE_DATA: '/tmp/sb/data', AGENT_WORKFORCE_PROJECTS: '/tmp/sb/p', AGENT_WORKFORCE_WORKERS: '/tmp/sb/w', AGENT_WORKFORCE_LAUNCH: LAUNCH });
  const { board } = fresh();
  board.setInstallProbeRoot(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-source-')));   // no bin/kosmos here
  for (const platform of ['darwin', 'linux']) {
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, false);
    assert.notEqual(can.because, board.SANDBOX_NO_RESTART, platform + ': the sandbox was blamed where no installed CLI existed');
  }
});
