'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9559: a board restarts through the installed `kosmos` CLI only when that CLI would stop THIS board. The CLI's
 * `restart --force` stops the board in its home's board.pid, so a board run from a person's installed app with a
 * sandbox data root would stop the person's board (the Mac/Linux shape of #9557). A stand-in installed layout
 * (bin/kosmos + app/server.js + board.pid) is built in a temp folder and the module's real lookup is pointed at it
 * (setInstallProbeRoot); spawns are recorded (setSpawner), never run. Nothing real is read: HOME and the systemd unit
 * folder are empty temp folders (so the launchctl and systemd arms find no job and refuse), and launchctl/systemctl
 * are refusing stubs. So the CLI fallback is the only way a restart could go here.
 *
 *   node --test engine/boardrestart-sandbox-9559.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const tmp = (tag) => fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-' + tag + '-'));
const FAKE_HOME = tmp('home');
const NO_UNITS = tmp('units');
const ROOT = tmp('install');
fs.mkdirSync(nodePath.join(ROOT, 'bin'));
fs.mkdirSync(nodePath.join(ROOT, 'app'));
fs.writeFileSync(nodePath.join(ROOT, 'app', 'server.js'), '// stand-in\n');
const CLI = nodePath.join(ROOT, 'bin', 'kosmos');
fs.writeFileSync(CLI, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const PIDFILE = nodePath.join(ROOT, 'board.pid');
const OTHER_PID = String(process.pid + 4242);   // another board's pid: the person's, seen from a sandbox

const SAVED = {};
for (const k of ['HOME', 'KOSMOS_HOME', 'AGENT_WORKFORCE_LAUNCH', 'AGENT_WORKFORCE_SYSTEMD_DIR']) SAVED[k] = process.env[k];
function useEnv(vars) {
  for (const k of Object.keys(SAVED)) delete process.env[k];
  Object.assign(process.env, { HOME: FAKE_HOME }, vars);
}
function pidFile(contents) { if (contents === null) fs.rmSync(PIDFILE, { force: true }); else fs.writeFileSync(PIDFILE, contents); }
test.afterEach(() => {
  const lb = require('./linuxboard'); lb.setSystemdDirForTests(null); lb.setRunnerForTests(null);
  for (const [k, v] of Object.entries(SAVED)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

function fresh() {
  delete require.cache[require.resolve('./boardrestart')];
  const board = require('./boardrestart');
  const linuxboard = require('./linuxboard');
  linuxboard.setSystemdDirForTests(() => NO_UNITS);
  linuxboard.setRunnerForTests(() => ({ ok: false, because: 'stub: no systemctl in this test' }));
  board.setRunner(() => ({ ok: false, because: 'stub: no launchctl in this test' }));
  board.setInstallProbeRoot(ROOT);
  const spawned = [];
  const envs = [];
  board.setSpawner((cmd, args, opts) => { spawned.push([cmd, ...args].join(' ')); envs.push((opts && opts.env) || {}); return { on() {}, unref() {} }; });
  return { board, spawned, envs };
}

test('the lookup offers the installed CLI only when its board.pid names this process', () => {
  useEnv({});
  const { board } = fresh();
  pidFile(String(process.pid));
  assert.equal(board.defaultInstalledCli(), CLI, 'CONTROL: a CLI whose board.pid names this board must be offered, or this file proves nothing');
  pidFile(OTHER_PID);
  assert.equal(board.defaultInstalledCli(), null, 'offered a CLI that would stop another board');
  pidFile(null);
  assert.equal(board.defaultInstalledCli(), null, 'offered a CLI with no board.pid at all');
  pidFile('');
  assert.equal(board.defaultInstalledCli(), null, 'offered a CLI with an empty board.pid');
  pidFile('  ' + process.pid + '\n');
  assert.equal(board.defaultInstalledCli(), CLI, 'a pid file with whitespace around this pid is still this board');
});

test('KOSMOS_HOME wins, as it does for the spawned restart: its board.pid decides, not the one beside the CLI', () => {
  const home = tmp('kosmoshome');
  pidFile(String(process.pid));   // beside the CLI: this board, but the CLI will not look here
  fs.writeFileSync(nodePath.join(home, 'board.pid'), OTHER_PID);
  useEnv({ KOSMOS_HOME: home });
  assert.equal(fresh().board.defaultInstalledCli(), null, 'KOSMOS_HOME names another board, so its restart would stop that one');
  fs.writeFileSync(nodePath.join(home, 'board.pid'), String(process.pid));
  pidFile(OTHER_PID);
  assert.equal(fresh().board.defaultInstalledCli(), CLI, 'a non-default home whose board.pid names this board is safe to restart');
});

for (const platform of ['darwin', 'linux']) {
  test(`${platform}: a board run from an installed app whose board.pid names another board refuses, says why, and spawns nothing`, () => {
    useEnv({ AGENT_WORKFORCE_LAUNCH: tmp('launch') });   // the sandbox shape; the pid file is what decides
    pidFile(OTHER_PID);
    const { board, spawned } = fresh();
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, false, JSON.stringify(can));
    assert.equal(can.because, board.OTHER_BOARD_NO_RESTART, JSON.stringify(can));
    assert.equal(board.selfRestart(platform, {}).ok, false);
    assert.deepEqual(spawned, [], 'the installed kosmos was spawned to stop another board');
  });

  test(`${platform}: CONTROL, the installed board itself (board.pid names it) restarts through the CLI (restart --force)`, () => {
    useEnv({});
    pidFile(String(process.pid));
    const { board, spawned } = fresh();
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, true, JSON.stringify(can));
    assert.equal(can.via, 'kosmos');
    assert.equal(board.selfRestart(platform, {}).ok, true);
    assert.deepEqual(spawned, [CLI + ' restart --force'], 'the control never spawned the stand-in, so the refusal above could be vacuous');
  });
}

test('no board.pid, or one holding no pid: refused with its own sentence, not blamed on another board', () => {
  useEnv({});
  const { board, spawned } = fresh();
  for (const contents of [null, '', 'not a pid\n']) for (const platform of ['darwin', 'linux']) {
    pidFile(contents);
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, false, platform);
    assert.equal(can.because, board.NO_RECORD_NO_RESTART, platform + ': ' + JSON.stringify(can));
    assert.equal(board.selfRestart(platform, {}).ok, false);
  }
  assert.deepEqual(spawned, []);
});

test('the spawned restart keeps KOSMOS_HOME, so the CLI resolves the same home whose board.pid was read', () => {
  const home = tmp('kosmoshome2');
  fs.writeFileSync(nodePath.join(home, 'board.pid'), String(process.pid));
  pidFile(OTHER_PID);   // beside the CLI: another board; only KOSMOS_HOME makes this restart safe
  useEnv({ KOSMOS_HOME: home });
  const { board, spawned, envs } = fresh();
  assert.equal(board.selfRestart('darwin', {}).ok, true);
  assert.deepEqual(spawned, [CLI + ' restart --force']);
  assert.equal(envs[0].KOSMOS_HOME, home, 'the restart was spawned without the KOSMOS_HOME its safety was decided on');
});

test('an injected CLI (a test asking for it) is not blamed on another board', () => {
  useEnv({});
  pidFile(OTHER_PID);
  const { board } = fresh();
  board.setInstalledCli(() => null);
  for (const platform of ['darwin', 'linux']) assert.notEqual(board.canSelfRestart(platform).because, board.OTHER_BOARD_NO_RESTART, platform);
  board.setInstalledCli(null);   // the real lookup back: now it is another board again
  for (const platform of ['darwin', 'linux']) assert.equal(board.canSelfRestart(platform).because, board.OTHER_BOARD_NO_RESTART, platform + ' after setInstalledCli(null)');
});

test('a board run from source (no installed CLI beside it) keeps its own reason', () => {
  useEnv({});
  const { board } = fresh();
  board.setInstallProbeRoot(tmp('source'));   // no bin/kosmos here
  for (const platform of ['darwin', 'linux']) {
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, false);
    assert.ok(![board.OTHER_BOARD_NO_RESTART, board.NO_RECORD_NO_RESTART].includes(can.because), platform + ': a CLI refusal was given where no installed CLI existed: ' + can.because);
  }
});
