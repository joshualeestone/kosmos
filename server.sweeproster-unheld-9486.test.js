'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9486 slice 1: the sweeps' shared roster (sweepRoster) is filled OFF the board's thread. Measured 12-01, in both
 * stretches Josh saw "tmnt isn't answering": 86 to 89% of the held time was the board blocked on its own tmux calls,
 * and every slow one came through safeRoster's blocking snapshot. Here: sweepRoster() never waits, one round runs at a
 * time, a failed round keeps the reading it had until that ages out, "could not read" is null and never an empty
 * roster, the poll runs only while a sweep wants the reading, and (through a real, slow, fake tmux) the board's thread
 * keeps turning while a round reads, where the blocking read it replaced holds it (the control).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sweeproster-9486-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const SKIP_POSIX_TMUX = require('./test-support/skip-on-win32').skipOnWin32('it fakes a slow tmux with a #!/bin/sh script run by its shebang line; the board reads no tmux on Windows');
const { _sweepRosterForTest: sr, _safeRosterUnheldForTest } = require('./server');
const server = require('./server');

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

/* A read the test answers by hand: each call is counted and waits until the test resolves it. */
function heldReads() {
  const calls = [];
  const read = () => new Promise((resolve, reject) => { calls.push({ resolve, reject }); });
  return { calls, read };
}
function fresh() { sr.reset(); sr.setRead(null); }
const ROWS = [{ sessionName: 'one', name: 'One', state: 'idle' }];

test('#9486: sweepRoster() never waits: with no reading it answers null at once and starts one round', async () => {
  fresh();
  const h = heldReads();
  sr.setRead(h.read);
  try {
    assert.equal(sr.sweepRoster(), null, 'no reading yet must read as "could not read", never as a roster');
    await Promise.resolve();
    assert.equal(h.calls.length, 1, 'CONTROL: no round was started, so nothing below is about a round');
    assert.equal(sr.sweepRoster(), null);
    await Promise.resolve();
    assert.equal(h.calls.length, 1, 'a second round started while one was in flight');
    h.calls[0].resolve(ROWS);
    await sr.round();
    assert.deepEqual(sr.sweepRoster(), ROWS, 'the round\'s reading is not what the sweeps get');
    await Promise.resolve();
    assert.equal(h.calls.length, 1, 'a fresh reading started another round');
  } finally { fresh(); }
});

test('#9486: a reading answers until it is TTL old, then null (never a stale roster), and a new round starts', async () => {
  fresh();
  const h = heldReads();
  sr.setRead(h.read);
  try {
    sr.sweepRoster();
    await Promise.resolve();
    const began = Date.now();
    h.calls[0].resolve(ROWS);
    await sr.round();
    assert.deepEqual(sr.sweepRoster(began + sr.TTL - 1000), ROWS, 'CONTROL: a young reading was refused');
    assert.equal(sr.sweepRoster(began + sr.TTL + 1000), null, 'a reading past its TTL was handed to a sweep');
    await Promise.resolve();
    assert.equal(h.calls.length, 2, 'an aged-out reading did not start a round');
    h.calls[1].resolve(ROWS);
    await sr.round();
  } finally { fresh(); }
});

test('#9486: a failed round keeps the reading it had (to its TTL), and never stores a failure', async () => {
  fresh();
  const h = heldReads();
  sr.setRead(h.read);
  try {
    sr.sweepRoster();
    await Promise.resolve();
    h.calls[0].resolve(ROWS);
    await sr.round();
    const kept = sr.sweepRoster();
    assert.deepEqual(kept, ROWS);
    // Force a second round by asking past the TTL, and fail it two ways.
    sr.sweepRoster(Date.now() + sr.TTL + 1);
    await Promise.resolve();
    h.calls[1].resolve(null);
    await sr.round();
    assert.deepEqual(sr.sweepRoster(), ROWS, 'a round that could not read replaced a good reading');
    sr.sweepRoster(Date.now() + sr.TTL + 1);
    await Promise.resolve();
    h.calls[2].reject(new Error('tmux went away'));
    await sr.round();
    assert.deepEqual(sr.sweepRoster(), ROWS, 'a round that threw replaced a good reading');
    assert.equal(sr.round(), null, 'a failed round was left in flight, so no round could ever start again');
  } finally { fresh(); }
});

test('#9486: sweepRosterWait (the Settings view) waits for the round a sweep could not', async () => {
  fresh();
  const h = heldReads();
  sr.setRead(h.read);
  try {
    const waiting = sr.sweepRosterWait();
    await Promise.resolve(); await Promise.resolve();
    assert.equal(h.calls.length, 1);
    h.calls[0].resolve(ROWS);
    assert.deepEqual(await waiting, ROWS);
    sr.setRead(() => Promise.resolve(null));
    sr.reset();
    assert.equal(await sr.sweepRosterWait(), null, 'a view whose read failed was handed a roster');
  } finally { fresh(); }
});

test('#9486: the poll runs a round only while a sweep wants the reading, one at a time, and only where sweeps run', async () => {
  fresh();
  const h = heldReads();
  sr.setRead(h.read);
  const t0 = Date.now();
  try {
    assert.equal(sr.sweepRosterPollTick(t0, true), false, 'a round ran with no sweep asking: an idle board pays for it');
    sr.sweepRoster(t0);   // a sweep asks: this starts the first round itself
    await Promise.resolve();
    assert.equal(h.calls.length, 1);
    assert.equal(sr.sweepRosterPollTick(t0 + 1, true), false, 'a round started while one was in flight');
    h.calls[0].resolve(ROWS);
    await sr.round();
    const at = Date.now();
    assert.equal(sr.sweepRosterPollTick(at, true), false, 'a reading still fresh at the next poll was read again');
    assert.equal(sr.sweepRosterPollTick(at + sr.TTL - sr.POLL + 1, false), false, 'a round ran where live execution is off');
    assert.equal(sr.sweepRosterPollTick(at + sr.TTL - sr.POLL + 1, true), true, 'CONTROL: a reading that would be stale by the next poll was not refreshed');
    await Promise.resolve();
    assert.equal(h.calls.length, 2);
    h.calls[1].resolve(ROWS);
    await sr.round();
    assert.equal(sr.sweepRosterPollTick(t0 + sr.WANTED + sr.TTL, true), false, 'the poll kept reading after the sweeps stopped asking');
  } finally { fresh(); }
});

test('#9486: start() runs the poll on its own timer at SWEEP_ROSTER_POLL_MS', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const sweepRosterPoll = setInterval\(\(\) => \{ try \{ sweepRosterPollTick\(\); \} catch \{[^}]*\} \}, SWEEP_ROSTER_POLL_MS\);/);
  assert.match(src, /let sweepRosterUnheld = safeRosterUnheld;/, 'the rounds do not read through the unheld snapshot');
  assert.equal(sr.POLL < sr.TTL, true, 'a poll slower than the TTL leaves every sweep a stale (null) reading');
});

/* The proof Splinter asked for, at a size this Mac can run in a suite: a fake tmux whose every read sleeps, the real
   unheld round reading it, and the board's thread measured by a setImmediate spin. CONTROL: the blocking safeRoster()
   on the same tmux holds the thread for at least one sleep, so the spin could have caught a held round. */
function slowTmux() {
  const { line } = require('./test-support/fleet');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sweeproster-9486-tmux-'));
  const bin = path.join(dir, 'tmux');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-panes) sleep 1; printf '%s\\n' '${line({ session: 'one-discord' })}'; exit 0 ;;
    capture-pane) sleep 1; printf 'Do you want to proceed?\\n\\342\\235\\257 1. Yes\\n  2. No\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  return { bin, dir };
}

test('#9486: a round through a slow tmux leaves the board\'s thread turning, and its reading names the agent', { skip: SKIP_POSIX_TMUX }, async () => {
  fresh();
  const { bin, dir } = slowTmux();
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  let longest = 0, last = 0, turns = 0, running = true;
  const spin = () => { const t = Date.now(); turns += 1; if (last) longest = Math.max(longest, t - last); last = t; if (running) setImmediate(spin); };
  try {
    setImmediate(spin);
    /* The spin must have turned before the round starts: the round begins in a microtask, which runs ahead of any
       setImmediate, so a round that blocked at once would otherwise finish before the spin had a first reading
       (this test passed against a blocking round until it waited here). */
    while (!last) await new Promise((resolve) => { setImmediate(resolve); });
    const asked = Date.now();
    assert.equal(sr.sweepRoster(), null);
    assert.ok(Date.now() - asked < 500, 'sweepRoster() waited for tmux');
    await sr.round();
    const turnsBefore = turns;
    await new Promise((resolve) => { setImmediate(resolve); });   // the spin's turn after the round, which records a gap the round held
    running = false;
    assert.ok(turns > turnsBefore, 'CONTROL: the spin did not turn after the round, so a hold at its end went unmeasured');
    assert.ok(Date.now() - asked >= 1000, 'CONTROL: the round did not read the slow tmux at all, so the spin measured nothing');
    assert.ok(longest < 1000, `the board's thread was held for ${longest} ms during a round`);
    const rows = sr.sweepRoster();
    assert.ok(Array.isArray(rows), 'the round left no reading');
    assert.deepEqual(rows.map((r) => r.sessionName), ['one']);
  } finally {
    running = false;
    process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
    fresh();
  }
});

test('CONTROL #9486: the blocking read the round replaced holds the thread on the same slow tmux', { skip: SKIP_POSIX_TMUX }, async () => {
  const { bin, dir } = slowTmux();
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  try {
    assert.equal(typeof _safeRosterUnheldForTest, 'function');
    const blocking = server._safeRosterForTest;
    const began = Date.now();
    const rows = blocking();
    const held = Date.now() - began;
    assert.ok(held >= 1000, `the blocking read held the thread only ${held} ms, so the spin above could not have seen it`);
    assert.deepEqual((rows || []).map((r) => r.sessionName), ['one'], 'the two reads do not see the same agents');
  } finally {
    process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
