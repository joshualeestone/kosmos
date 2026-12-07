'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10229: an agy the board started for a sign-in on 12-03 ran on for three days after the sign-in ended: ending
   it killed the tmux session only, and agy outlived its terminal. These tests drive the agy and Muse sign-ins through a
   REAL tmux on private sockets, with a stand-in program that ignores SIGHUP (so it outlives its pane, as agy did), and
   show the program is gone after each way a sign-in ends, and after a board restart. Nothing here touches a real agy,
   a real muse, Google or Meta. Every process signalled is one this file started. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { eventually } = require('../test-support/eventually');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'signinend-10229-'));
process.env.AGENT_WORKFORCE_DATA = DATA;
process.env.AGENT_WORKFORCE_HOME = path.join(DATA, 'home');

function findTmux() {
  for (const p of [process.env.AGENT_WORKFORCE_TMUX_BIN, '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) {
    if (p && fs.existsSync(p)) return p;
  }
  try { return execFileSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() || null; } catch { return null; }
}
const TMUX = process.platform === 'win32' ? null : findTmux();
const skip = TMUX ? false : 'no tmux here (the tmux sign-ins do not run on Windows; CI installs tmux in test.yml)';

const tmuxsignin = require('./tmuxsignin');
const gate = require('./live-execution');

/* Every pid a stand-in wrote, so none outlives this file whatever a test does. */
const STARTED = [];
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
/* SIGKILL a pid only while it is still the process this file started (same start time): by cleanup time the system
   may have given the number to another program on this shared Mac. */
function killOurs(pid) {
  const s = STARTED.find((x) => x.pid === pid);
  if (!s || !s.started || !alive(pid)) return;
  let now = null;
  try { now = lstart(pid); } catch { return; }
  if (now === s.started) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
}
test.after(() => {
  for (const s of STARTED) killOurs(s.pid);
  fs.rmSync(DATA, { recursive: true, force: true });
});

/* The stand-in: writes its pid, ignores SIGHUP (and, for one arm, TERM too), and waits. bash, so the trap holds. */
function standIn(dir, name, ignoreTerm) {
  const pidFile = path.join(dir, name + '.pid');
  const bin = path.join(dir, name);
  fs.writeFileSync(bin, '#!/bin/bash\ntrap \'\' HUP' + (ignoreTerm ? ' TERM' : '') + '\necho $$ > ' + JSON.stringify(pidFile)
    + '\nwhile kill -0 ' + process.pid + ' 2>/dev/null; do sleep 0.2; done\n', { mode: 0o755 });   // ends with this test run
  return { bin, pidFile };
}
async function pidOf(pidFile) {
  const pid = await eventually(() => {
    try { const n = Number(fs.readFileSync(pidFile, 'utf8').trim()); return Number.isInteger(n) && n > 1 ? n : null; } catch { return null; }
  }, (v) => v, { timeoutMs: 15000, stepMs: 100, describe: () => 'the stand-in to write its pid' });
  let started = null;
  try { started = lstart(pid); } catch { /* already exited (a group leader that only starts a child): never signalled */ }
  STARTED.push({ pid, started });
  return pid;
}
async function gone(pid, what) {
  await eventually(() => !alive(pid), (v) => v, { timeoutMs: 15000, stepMs: 100, describe: () => what });
}
/* A start time as the helper reads it: UTC, C locale. */
function lstart(pid) {
  return execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', TZ: 'UTC', LC_ALL: 'C' } }).trim();
}
function detached(bin) {
  const child = require('node:child_process').spawn(bin, [], { stdio: 'ignore', detached: true });
  child.unref();
}
function killServer(socket) {
  try { execFileSync(TMUX, ['-L', socket, 'kill-server'], { stdio: 'ignore' }); } catch { /* none */ }
  // kill-server leaves the socket file behind; remove this run's own.
  try { fs.rmSync(path.join(process.env.TMUX_TMPDIR || '/tmp', 'tmux-' + process.getuid(), socket), { force: true }); } catch { /* none */ }
}

function setupAgy(flow) {
  const dir = fs.mkdtempSync(path.join(DATA, 'agy-'));
  process.env.AGENT_WORKFORCE_TMUX_BIN = TMUX;
  process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET = 'kosmos-agy-signinend-test-' + process.pid + '-' + flow;
  const signin = require('./agysignin');
  signin.resetForTests();
  gate.allowLiveExecution();   // a real tmux on a private socket, and signals only to this file's stand-ins
  tmuxsignin.setForTests({ killAfterMs: 300 });
  let clock = Date.now();
  signin.setForTests({
    folderRoot: () => dir,
    confirmSignedIn: async () => ({ signedIn: false }),
    tickMs: 3600000,   // only this file's own ticks run
    now: () => clock,
  });
  const cleanup = () => {
    killServer(process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET);
    signin.resetForTests();
    tmuxsignin.resetForTests();
    gate.resetForTests();
  };
  return { signin, dir, cleanup, advance: (ms) => { clock += ms; } };
}

test('#10229 CONTROL: the stand-in outlives its tmux session being killed, as agy did', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(DATA, 'control-'));
  const socket = 'kosmos-signinend-control-' + process.pid;
  const s = standIn(dir, 'standin');
  try {
    execFileSync(TMUX, ['-L', socket, '-f', '/dev/null', 'new-session', '-d', '-s', 'x', 'exec ' + s.bin]);
    const pid = await pidOf(s.pidFile);
    execFileSync(TMUX, ['-L', socket, 'kill-session', '-t', 'x']);
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(alive(pid), true, 'the stand-in died with its session, so it cannot show the defect: every test below would pass on the old code');
    killOurs(pid);
  } finally { killServer(socket); }
});

test('#10229 agy: a Stop ends agy itself, not only its session, and forgets the record', { skip }, async () => {
  const t = setupAgy('stop');
  try {
    const s = standIn(t.dir, 'agy');
    t.signin.setForTests({ agyBin: () => ({ installed: true, bin: s.bin }) });
    const r = t.signin.start();
    assert.equal(r.ok, true, 'the sign-in did not start: ' + JSON.stringify(r));
    const pid = await pidOf(s.pidFile);
    const record = path.join(t.dir, 'agy-signin', tmuxsignin.RECORD);
    assert.equal(JSON.parse(fs.readFileSync(record, 'utf8')).pid, pid, 'the record does not name the pane\'s program');
    assert.equal(t.signin.stop(r.id).ok, true);
    await gone(pid, 'agy to be gone after Stop');
    assert.equal(fs.existsSync(record), false, 'the record outlived the sign-in');
  } finally { t.cleanup(); }
});

test('#10229 agy: the half-hour give-up ends agy', { skip }, async () => {
  const t = setupAgy('giveup');
  try {
    const s = standIn(t.dir, 'agy');
    t.signin.setForTests({ agyBin: () => ({ installed: true, bin: s.bin }) });
    t.signin.start();
    const pid = await pidOf(s.pidFile);
    t.advance(31 * 60000);
    t.signin.tickForTests();
    assert.equal(t.signin.status().state, 'failed', 'the give-up did not end the sign-in');
    await gone(pid, 'agy to be gone after the give-up');
  } finally { t.cleanup(); }
});

test('#10229 agy: the next Sign in ends the earlier agy and keeps the new one', { skip }, async () => {
  const t = setupAgy('next');
  try {
    const a = standIn(t.dir, 'agy-a');
    t.signin.setForTests({ agyBin: () => ({ installed: true, bin: a.bin }) });
    t.signin.start();
    const first = await pidOf(a.pidFile);
    const b = standIn(t.dir, 'agy-b');
    t.signin.setForTests({ agyBin: () => ({ installed: true, bin: b.bin }) });
    const r = t.signin.start();
    const second = await pidOf(b.pidFile);
    await gone(first, 'the earlier agy to be gone after the next Sign in');
    assert.equal(alive(second), true, 'the new sign-in\'s agy was ended too');
    t.signin.stop(r.id);
    await gone(second, 'the second agy to be gone after its Stop');
  } finally { t.cleanup(); }
});

test('#10229 agy: one that ignores TERM as well is killed', { skip }, async () => {
  const t = setupAgy('noterm');
  try {
    const s = standIn(t.dir, 'agy', true);
    t.signin.setForTests({ agyBin: () => ({ installed: true, bin: s.bin }) });
    const r = t.signin.start();
    const pid = await pidOf(s.pidFile);
    t.signin.stop(r.id);
    await gone(pid, 'a TERM-ignoring agy to be killed');
  } finally { t.cleanup(); }
});

test('#10229 agy: after a board restart, the leftover is found by its record and ended', { skip }, async () => {
  const t = setupAgy('restart');
  try {
    const s = standIn(t.dir, 'agy');
    t.signin.setForTests({ agyBin: () => ({ installed: true, bin: s.bin }) });
    t.signin.start();
    const pid = await pidOf(s.pidFile);
    // The board goes away: its memory of the sign-in is lost, and so is the tmux server (agy's state on 12-06).
    t.signin.resetForTests();
    killServer(process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(alive(pid), true, 'CONTROL: the stand-in did not outlive its server, so this proves nothing');
    t.signin.setForTests({ folderRoot: () => t.dir });
    t.signin.endLeftover();
    await gone(pid, 'the leftover agy to be gone after the board\'s start-up sweep');
    assert.equal(fs.existsSync(path.join(t.dir, 'agy-signin', tmuxsignin.RECORD)), false, 'the record was kept');
  } finally { t.cleanup(); }
});

test('#10229 a record whose pid now belongs to another program leaves that program alone', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(DATA, 'reused-'));
  const s = standIn(dir, 'other');
  const { spawn } = require('node:child_process');
  const child = spawn(s.bin, [], { stdio: 'ignore', detached: true });
  child.unref();
  const pid = await pidOf(s.pidFile);
  gate.allowLiveExecution();
  try {
    fs.writeFileSync(path.join(dir, tmuxsignin.RECORD), JSON.stringify({ pid, started: 'Thu Dec  3 08:26:13 2026' }));
    tmuxsignin.endLeftover('signinend-test', dir);
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(alive(pid), true, 'a program that only shares the recorded pid was signalled');
    assert.equal(fs.existsSync(path.join(dir, tmuxsignin.RECORD)), false, 'the stale record was kept');
    // The positive arm, the same instrument: the right start time does end it.
    const started = lstart(pid);
    fs.writeFileSync(path.join(dir, tmuxsignin.RECORD), JSON.stringify({ pid, started }));
    tmuxsignin.endLeftover('signinend-test', dir);
    await gone(pid, 'the recorded program to be gone when its start time matches');
  } finally { gate.resetForTests(); killOurs(pid); }
});

test('#10229 at start-up, a record whose board is still running is that board\'s live sign-in: left alone until it is gone', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(DATA, 'twoboards-'));
  const prog = standIn(dir, 'agy');
  const other = standIn(dir, 'board');
  detached(prog.bin);
  detached(other.bin);
  const pid = await pidOf(prog.pidFile);
  const board = await pidOf(other.pidFile);
  gate.allowLiveExecution();
  try {
    const record = path.join(dir, tmuxsignin.RECORD);
    fs.writeFileSync(record, JSON.stringify({ pid, started: lstart(pid), board, boardStarted: lstart(board) }));
    tmuxsignin.endLeftover('signinend-test', dir, {});
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(alive(pid), true, 'a board starting up ended another running board\'s sign-in');
    assert.equal(fs.existsSync(record), true, 'the running board\'s record was dropped');
    // An end() on this board leaves it too; only a new Sign in replaces it.
    tmuxsignin.endLeftover('signinend-test', dir, {});
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(alive(pid), true, 'an end() ended another running board\'s sign-in');
    // A new Sign in replaces it, though its board is still running.
    tmuxsignin.endLeftover('signinend-test', dir, { replacing: true });
    await gone(pid, 'a new Sign in to replace the other board\'s sign-in');
    assert.equal(fs.existsSync(record), false, 'the replaced record was kept');
    // And a leftover whose board has gone is ended at start-up.
    const prog2 = standIn(dir, 'agy2');
    detached(prog2.bin);
    const pid2 = await pidOf(prog2.pidFile);
    fs.writeFileSync(record, JSON.stringify({ pid: pid2, started: lstart(pid2), board, boardStarted: lstart(board) }));
    killOurs(board);
    await gone(board, 'the other board to be gone');
    tmuxsignin.endLeftover('signinend-test', dir, {});
    await gone(pid2, 'the gone board\'s leftover to be ended at start-up');
    assert.equal(fs.existsSync(record), false, 'the record was kept');
  } finally { gate.resetForTests(); for (const p of [pid, board]) { killOurs(p); } }
});

test('#10229 when ps cannot run, the record is kept for the next start, and the leftover is ended once it can', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(DATA, 'psfail-'));
  const prog = standIn(dir, 'agy');
  detached(prog.bin);
  const pid = await pidOf(prog.pidFile);
  const record = path.join(dir, tmuxsignin.RECORD);
  try {
    fs.writeFileSync(record, JSON.stringify({ pid, started: lstart(pid) }));
    // The gate closed: every ps is refused (in a test process its report throws), as a ps that times out fails.
    gate.resetForTests();
    tmuxsignin.endLeftover('signinend-test', dir, {});
    assert.equal(fs.existsSync(record), true, 'the record was dropped while nothing could be checked: the leftover is unfindable');
    assert.equal(alive(pid), true);
    gate.allowLiveExecution();
    tmuxsignin.endLeftover('signinend-test', dir, {});
    await gone(pid, 'the leftover to be ended once ps can run');
    assert.equal(fs.existsSync(record), false);
  } finally { gate.resetForTests(); killOurs(pid); }
});

test('#10229 a program under a pane shell is still found after the shell died with its tmux server (Muse\'s shape)', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(DATA, 'shellgone-'));
  const socket = 'kosmos-signinend-shell-' + process.pid;
  const s = standIn(dir, 'login');
  const tmux = (args) => execFileSync(TMUX, ['-L', socket].concat(args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  gate.allowLiveExecution();
  try {
    // As Muse's pane: a shell runs the program, then waits (it is not exec'd).
    tmux(['-f', '/dev/null', 'new-session', '-d', '-s', 'muse-like', '/bin/sh -c ' + tmuxsignin.shq(s.bin + '; exec sleep 3600')]);
    const pid = await pidOf(s.pidFile);
    tmuxsignin.recordPane('signinend-test', tmux, 'muse-like', dir);
    const rec = JSON.parse(fs.readFileSync(path.join(dir, tmuxsignin.RECORD), 'utf8'));
    assert.notEqual(rec.pid, pid, 'the record names the pane shell, not the program');
    killServer(socket);
    await gone(rec.pid, 'the pane shell to die with its server');
    assert.equal(alive(pid), true, 'CONTROL: the program did not outlive its shell, so this proves nothing');
    tmuxsignin.endLeftover('signinend-test', dir, {});
    await gone(pid, 'the program to be found by its process group and ended');
  } finally { gate.resetForTests(); killServer(socket); }
});

test('#10229 a dead pane\'s group number, since led by an unrelated group, is left alone', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(DATA, 'regroup-'));
  const child = standIn(dir, 'other');
  // A group leader that starts a member of its own group and exits, as a job script might.
  const leader = path.join(dir, 'leader');
  const leaderPid = path.join(dir, 'leader.pid');
  fs.writeFileSync(leader, '#!/bin/bash\necho $$ > ' + JSON.stringify(leaderPid) + '\n' + JSON.stringify(child.bin) + ' &\nexit 0\n', { mode: 0o755 });
  detached(leader);
  const group = await pidOf(leaderPid);
  const pid = await pidOf(child.pidFile);
  await gone(group, 'the group leader to exit');
  gate.allowLiveExecution();
  try {
    const record = path.join(dir, tmuxsignin.RECORD);
    // The record's pane started a minute before this group existed: the number was reused.
    const earlier = new Date(Date.parse(lstart(pid) + ' UTC') - 60000).toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) (\S+) GMT$/, (m, d, day, mon, y, t) => d + ' ' + mon + ' ' + String(Number(day)).padStart(2) + ' ' + t + ' ' + y);
    fs.writeFileSync(record, JSON.stringify({ pid: group, started: earlier }));
    tmuxsignin.endLeftover('signinend-test', dir, {});
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(alive(pid), true, 'a process in a group that only reused the dead pane\'s number was ended');
    // Positive arm, same instrument: with the group's real start, its member is ours and is ended.
    fs.writeFileSync(record, JSON.stringify({ pid: group, started: lstart(pid) }));
    tmuxsignin.endLeftover('signinend-test', dir, {});
    await gone(pid, 'the member of the recorded group to be ended');
  } finally { gate.resetForTests(); killOurs(pid); }
});

test('#10229 a record kept because its process could not be checked is never overwritten by the next sign-in', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(DATA, 'keep-'));
  const record = path.join(dir, tmuxsignin.RECORD);
  const kept = JSON.stringify({ pid: 424242, started: 'Thu Dec  3 14:26:13 2026' });
  fs.writeFileSync(record, kept);
  const tmux = (args) => (args[0] === 'list-panes' ? String(process.ppid) + '\n' : '');
  gate.allowLiveExecution();
  try {
    tmuxsignin.recordPane('signinend-test', tmux, 'x', dir);
    assert.equal(fs.readFileSync(record, 'utf8'), kept, 'the kept record was overwritten: its leftover is unfindable');
    // Control, same instrument: with no record, the pane is recorded.
    fs.rmSync(record);
    tmuxsignin.recordPane('signinend-test', tmux, 'x', dir);
    assert.equal(JSON.parse(fs.readFileSync(record, 'utf8')).pid, process.ppid);
  } finally { gate.resetForTests(); }
});

const skipMuse = skip || (process.platform !== 'darwin' && 'the Muse sign-in is Mac only (musestatus.enabled)');
test('#10229 Muse: a Stop ends muse login and the shell around it, not only the session', { skip: skipMuse }, async () => {
  process.env.AGENT_WORKFORCE_TMUX_BIN = TMUX;
  process.env.AGENT_WORKFORCE_MUSE_SIGNIN_SOCKET = 'kosmos-muse-signinend-test-' + process.pid;
  process.env.AGENT_WORKFORCE_MUSE = '1';
  const signin = require('./musesignin');
  signin.resetForTests();
  gate.allowLiveExecution();
  tmuxsignin.setForTests({ killAfterMs: 300 });
  const dir = fs.mkdtempSync(path.join(DATA, 'muse-'));
  try {
    const s = standIn(dir, 'muse');
    signin.setForTests({ museBin: () => ({ installed: true, bin: s.bin }), tickMs: 3600000 });
    const r = signin.start();
    assert.equal(r.ok, true, 'the Muse sign-in did not start: ' + JSON.stringify(r));
    const pid = await pidOf(s.pidFile);
    assert.equal(signin.stop(r.id).ok, true);
    await gone(pid, 'muse login to be gone after Stop');
  } finally {
    killServer(process.env.AGENT_WORKFORCE_MUSE_SIGNIN_SOCKET);
    signin.resetForTests();
    tmuxsignin.resetForTests();
    gate.resetForTests();
    delete process.env.AGENT_WORKFORCE_MUSE;
  }
});
