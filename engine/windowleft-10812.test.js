'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10812: Gemini CLI goes on running after its tmux session is closed, so a stopped agent left its program behind.
   These tests close real sessions on a private tmux, through the close a removal and a restart use, with stand-in
   programs that ignore the hangup as Gemini does. Every process signalled is one this file started. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { eventually } = require('../test-support/eventually');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'windowleft-10812-'));
process.env.AGENT_WORKFORCE_DATA = DATA;
process.env.AGENT_WORKFORCE_HOME = path.join(DATA, 'home');

function findTmux() {
  for (const p of [process.env.AGENT_WORKFORCE_TMUX_BIN, '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) {
    if (p && fs.existsSync(p)) return p;
  }
  try { return execFileSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() || null; } catch { return null; }
}
const REAL = process.platform === 'win32' ? null : findTmux();
const skip = REAL ? false : 'no tmux here (Windows ends the whole tree with taskkill; CI installs tmux in test.yml)';

const remove = require('./remove');
const windowleft = require('./windowleft');
const gate = require('./live-execution');

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const startOf = (pid) => { try { return execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const STARTED = [];
test.after(() => {
  for (const s of STARTED) if (s.started && startOf(s.pid) === s.started) { try { process.kill(s.pid, 'SIGKILL'); } catch { /* gone */ } }
  fs.rmSync(DATA, { recursive: true, force: true });
});

/* A tmux of this test's own, as the one program the engine is given: its own socket, no config. */
let nth = 0;
function ownTmux() {
  nth += 1;
  const dir = fs.mkdtempSync(path.join(DATA, 't'));
  const sock = 'kosmos-windowleft-' + process.pid + '-' + nth;
  const bin = path.join(dir, 'tmux');
  fs.writeFileSync(bin, `#!/bin/sh\nunset TMUX TMUX_PANE\nexec '${REAL}' -L '${sock}' -f /dev/null "$@"\n`, { mode: 0o755 });
  const tmux = (...args) => execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const close = () => {
    try { execFileSync(REAL, ['-L', sock, 'kill-server'], { stdio: 'ignore' }); } catch { /* none */ }   // the socket named here too (kosmos#6857)
    try { fs.rmSync(path.join(process.env.TMUX_TMPDIR || '/tmp', 'tmux-' + process.getuid(), sock), { force: true }); } catch { /* none */ }
  };
  return { dir, bin, tmux, close };
}
/* A program as Gemini is: a process with a helper of its own in the same group, neither minding the hangup, and one job
   in a group of its own, as an agent's background command is. It writes the three pids and ends with this test run. */
async function program(t, session, opts) {
  const ignore = (opts && opts.ignoreTerm) ? 'HUP TERM' : 'HUP';
  const pids = path.join(t.dir, session + '.pids');
  fs.rmSync(pids, { force: true });   // an earlier stand-in of this name wrote its own
  const helper = path.join(t.dir, session + '-helper.sh');
  const main = path.join(t.dir, session + '.sh');
  const stay = `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`;
  fs.writeFileSync(helper, `#!/bin/bash\ntrap '' ${ignore}\n${stay}\n`, { mode: 0o755 });
  fs.writeFileSync(main, `#!/bin/bash\ntrap '' ${ignore}\n'${helper}' & H=$!\nset -m\n'${helper}' & J=$!\nset +m\necho "$$ $H $J" > '${pids}.new'\nmv '${pids}.new' '${pids}'\n${stay}\n`, { mode: 0o755 });
  t.tmux('new-session', '-d', '-s', session, main);
  const got = await eventually(() => { try { return fs.readFileSync(pids, 'utf8').trim().split(' ').map(Number); } catch { return null; } },
    (v) => v && v.length === 3, { timeoutMs: 15000, stepMs: 50, describe: () => 'the stand-in to write its pids' });
  for (const pid of got) STARTED.push({ pid, started: startOf(pid) });
  return { main: got[0], helper: got[1], job: got[2] };
}
/* The close a removal and a restart use, with the waits cut to nothing unless the test looks between them. */
async function close(t, session, between) {
  const waits = [];
  gate.allowLiveExecution();
  remove.resetForTests();
  remove.setWindowWait(async (ms) => { waits.push(ms); if (between) await between(waits.length); else await new Promise((r) => setTimeout(r, 300)); });
  try {
    const closed = remove.sessionOps(process.platform, t.bin).end(session);
    const left = await remove.windowLeftDone();
    return { closed, left, waits };
  } finally { gate.resetForTests(); }
}
const gone = (pid, what) => eventually(() => !alive(pid), (v) => v, { timeoutMs: 10000, stepMs: 50, describe: () => what });

test('#10812 CONTROL: the stand-in outlives its session being closed, as Gemini did', { skip }, async () => {
  const t = ownTmux();
  try {
    const p = await program(t, 'gem');
    t.tmux('kill-session', '-t', '=gem');
    await new Promise((r) => setTimeout(r, 1000));
    assert.deepEqual([alive(p.main), alive(p.helper)], [true, true], 'the stand-in died with its window, so the tests below would pass on the old code');
  } finally { t.close(); }
});

test('#10812: closing an agent ends its program and the program\'s helper, and leaves its background job alone', { skip }, async () => {
  const t = ownTmux();
  try {
    t.tmux('new-session', '-d', '-s', 'other', 'sleep 60');   // the server stays, as it does with other agents on it
    const p = await program(t, 'gem');
    /* the second look waits for the TERM to have worked, however busy this computer is */
    const r = await close(t, 'gem', async (n) => { if (n === 2) await gone(p.main, 'the program to end').then(() => gone(p.helper, 'its helper to end')); });
    assert.equal(r.closed, true);
    assert.equal(r.left.killed, 0, 'something had to be forced: ' + JSON.stringify(r.left));
    await gone(p.main, 'the program to end');
    await gone(p.helper, 'its helper to end');
    assert.equal(alive(p.job), true, 'a job the agent started in a group of its own was ended with it');
    assert.deepEqual(r.waits, [windowleft.GRACE_MS, windowleft.KILL_AFTER_MS]);
  } finally { t.close(); }
});

test('#10812: nothing is signalled before the program has had its time to shut down', { skip }, async () => {
  const t = ownTmux();
  try {
    const p = await program(t, 'gem');
    let during = null;
    await close(t, 'gem', async (n) => { await new Promise((r) => setTimeout(r, 400)); if (n === 1) during = alive(p.main); });
    assert.equal(during, true, 'the program was ended before its time was up');
    await gone(p.main, 'the program to end afterwards');
  } finally { t.close(); }
});

test('#10812: a program that ignores TERM too is ended by force', { skip }, async () => {
  const t = ownTmux();
  try {
    const p = await program(t, 'gem', { ignoreTerm: true });
    const r = await close(t, 'gem');
    assert.ok(r.left.killed >= 2, 'nothing was forced: ' + JSON.stringify(r.left));   // a sleep of the stand-in's may count too
    await gone(p.main, 'the program to end');
  } finally { t.close(); }
});

test('#10812: an agent whose window is also open in another session goes on there', { skip }, async () => {
  const t = ownTmux();
  try {
    const p = await program(t, 'gem');
    t.tmux('new-session', '-d', '-s', 'looking', '-t', 'gem');   // a grouped session shares the window
    const r = await close(t, 'gem');
    assert.equal(r.closed, true);
    assert.deepEqual(r.left, { why: 'its window is still open' });
    assert.deepEqual([alive(p.main), alive(p.helper)], [true, true]);
  } finally { t.close(); }
});

/* ---- what is signalled, on made-up tables: no process of this computer is named here ---- */
const START = 'Fri Dec 11 10:00:00 2026';
const line = (pid, ppid, pgid, started = START) => `${pid} ${ppid} ${pgid} ${started}`;
const ok = (...lines) => ({ ok: true, stdout: lines.join('\n') + '\n' });
function io(tables, panes) {
  const sent = [];
  let n = 0;
  return { sent, ps: async () => tables[Math.min(n++, tables.length - 1)], panes: async () => panes, kill: (pid, sig) => sent.push([pid, sig]), wait: async () => {} };
}
const SERVER = { pid: 900000, started: START };
const M = [{ pane: 900001, pid: 900001, started: START, server: SERVER }, { pane: 900001, pid: 900002, started: START, server: SERVER }];
const SERVES = line(900000, 1, 900000);
const LEFT = ok(SERVES, line(900001, 1, 900001), line(900002, 900001, 900001));
const LEFT_ALONE = ok(line(900001, 1, 900001), line(900002, 900001, 900001));   // their tmux server has gone

test('#10812: the window\'s own group is read, and only for a window the tmux server itself started', () => {
  const rows = windowleft.tableOf(ok(line(900000, 1, 900000), line(900001, 900000, 900001), line(900002, 900001, 900001), line(900003, 900001, 900003), line(900004, 1, 900001), line(900009, 1, 900009)));   // 900004: let go of the program earlier
  assert.deepEqual(windowleft.membersOf(windowleft.panesOf(ok('900001 900000 gem')), rows), M);
  assert.deepEqual(windowleft.membersOf(windowleft.panesOf(ok('900001 900009 gem')), rows), [], 'a number that is not that server\'s window was taken for one');
  assert.deepEqual(windowleft.membersOf(windowleft.panesOf(ok('900003 900001 gem')), rows).map((m) => m.pid), [900003], 'control: the server is what decides');
  assert.deepEqual(windowleft.panesOf({ ok: true, stdout: '', dryRun: true }), []);
  assert.deepEqual(windowleft.panesOf(ok('900001')), []);
  assert.deepEqual(windowleft.panesOf(ok('900001 900000 gem-two'), 'gem'), [], 'another session\'s window was taken for this one\'s');
  assert.deepEqual(windowleft.membersOf([{ pid: 900001, server: 900000 }], null), []);
  const ours = windowleft.tableOf(ok(line(900000, 1, 900000), line(900001, 900000, 900001), line(process.pid, 900001, 900001)));
  assert.deepEqual(windowleft.membersOf(windowleft.panesOf(ok('900001 900000 gem')), ours), [], 'a board in that window would have ended the programs beside it');
});

test('#10812: a number given to another program since is not signalled', async () => {
  const a = io([ok(line(900001, 1, 900001, 'Fri Dec 11 10:05:00 2026'), line(900002, 900001, 900001))], ok('900005 900000 other'));
  await windowleft.endLeft(M, a);
  assert.deepEqual(a.sent, [[900002, 'SIGTERM'], [900002, 'SIGKILL']]);
});

test('#10812: what cannot be read is left alone', async () => {
  const noPs = io([{ ok: false, code: null, stdout: '' }], ok('900005 900000 other'));
  assert.match((await windowleft.endLeft(M, noPs)).why, /processes could not be read/);
  const noPanes = io([LEFT], { ok: false, code: null, stdout: '' });
  assert.match((await windowleft.endLeft(M, noPanes)).why, /windows could not be read/);
  assert.deepEqual([noPs.sent, noPanes.sent], [[], []]);
  const unreached = io([LEFT], { ok: false, code: 1, stdout: '' });   // the server runs, and tmux could not reach it
  assert.match((await windowleft.endLeft(M, unreached)).why, /windows could not be read/);
  assert.deepEqual(unreached.sent, []);
  const serverGone = io([LEFT_ALONE, ok(line(900005, 1, 900005))], { ok: false, code: 1, stdout: '' });
  assert.deepEqual(await windowleft.endLeft(M, serverGone), { ended: 2, killed: 0 });
  assert.equal(serverGone.sent.length, 2, 'tmux answers 1 when its server went with the last session: no window is left');
});

test('#10812: when the second look fails nothing is forced, and the answer says so', async () => {
  const a = io([LEFT, { ok: false, code: null, stdout: '' }], ok('900005 900000 other'));
  assert.deepEqual(await windowleft.endLeft(M, a), { ended: 2, killed: 0, unsure: true });
  assert.deepEqual(a.sent.map((x) => x[1]), ['SIGTERM', 'SIGTERM']);
});

test('#10812: an agent that is already gone never has another agent\'s window read for its own', { skip }, async () => {
  const t = ownTmux();
  try {
    const p = await program(t, 'gem-two');
    t.tmux('rename-window', '-t', '=gem-two:', 'node');
    const loose = (name) => { try { return t.tmux('list-panes', '-s', '-t', '=' + name, '-F', '#{session_name}').trim(); } catch { return ''; } };
    assert.deepEqual([loose('gem'), loose('node')], ['gem-two', 'gem-two'], 'CONTROL: tmux no longer answers a loose name, so this proves nothing');
    for (const name of ['gem', 'node']) {
      await close(t, 'gem-two-none');   // a close that read nothing, so `left` below is this close's own
      const before = remove.windowLeftDone();
      const r = await close(t, name);
      assert.equal(r.closed, true, 'a session that is not there counts as closed, as before');
      assert.equal(remove.windowLeftDone(), before, `${name}: another agent's processes were read for it`);
      assert.deepEqual(r.waits, []);
    }
    assert.deepEqual([alive(p.main), alive(p.helper)], [true, true]);
  } finally { t.close(); }
});

test('#10812: a restart\'s own close, and one given up on half way, are followed up as well', { skip }, async () => {
  const t = ownTmux();
  try {
    t.tmux('new-session', '-d', '-s', 'other', 'sleep 60');
    for (const how of ['finished', 'given up']) {
      const p = await program(t, 'gem');
      gate.allowLiveExecution(); remove.resetForTests(); remove.setWindowWait(() => new Promise((r) => setTimeout(r, 300)));
      try {
        const steps = remove.sessionOps(process.platform, t.bin).endSteps('gem');
        let s = steps.next();
        while (!s.done) {
          const out = { ok: true, stdout: '' };
          try { out.stdout = execFileSync(s.value.exec[0], s.value.exec[1], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], ...(s.value.exec[2] && s.value.exec[2].env ? { env: s.value.exec[2].env } : {}) }); } catch (e) { out.ok = false; out.code = e.status; }
          s = how === 'given up' && s.value.exec[1][0] === 'kill-session' ? steps.return() : steps.next(out);
        }
        assert.equal(s.value, how === 'finished' ? true : undefined);
        const left = await remove.windowLeftDone();
        assert.ok(left.ended >= 2, how + ': ' + JSON.stringify(left));
      } finally { gate.resetForTests(); }
      await gone(p.main, `the program to end (${how})`);
      await gone(p.helper, `its helper to end (${how})`);
    }
  } finally { t.close(); }
});

test('#10812: with a test\'s injected runner the close sends the two commands it always did', () => {
  const calls = [];
  remove.setRunner((file, args) => { calls.push(args[0]); return args[0] === 'has-session' ? { ok: false, code: 1 } : { ok: true, stdout: '900001 900000\n' }; });
  try { assert.equal(remove.sessionOps('darwin', '/nowhere/tmux').end('gem'), true); } finally { remove.setRunner(null); remove.resetForTests(); }
  assert.deepEqual(calls, ['kill-session', 'has-session']);
});
