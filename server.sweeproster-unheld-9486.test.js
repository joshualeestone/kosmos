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
function fresh() {
  /* A round still in flight would read through whatever read is set when its microtask runs, the REAL one after this
     resets it, and start a real gather a later test joins. So a test must await its rounds; this says when one did not. */
  assert.equal(sr.round(), null, 'a test left a round in flight');
  sr.reset(); sr.setRead(null);
}
/* An opaque reading: these tests pass rows through and compare them, and never read a field (fixture-discipline). */
const ROWS = [{ reading: 'one' }];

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
    /* The last round took about 0 ms here, so the margin is its floor: a round starts MARGIN_MIN before the TTL. */
    assert.equal(sr.sweepRosterPollTick(at, true), false, 'a fresh reading was read again');
    assert.equal(sr.sweepRosterPollTick(at + sr.TTL - sr.MARGIN_MIN - 1000, true), false, 'a round started well before the reading neared its TTL (the poll would read every tick)');
    assert.equal(sr.sweepRosterPollTick(at + sr.TTL - sr.MARGIN_MIN + 1000, false), false, 'a round ran where live execution is off');
    assert.equal(sr.sweepRosterPollTick(at + sr.TTL - sr.MARGIN_MIN + 1000, true), true, 'CONTROL: a reading about to age out was not refreshed');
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
  assert.equal(sr.POLL < sr.MARGIN_MIN, true, 'a poll slower than the margin can let the reading age out between looks');
  assert.equal(sr.MARGIN_MAX < sr.TTL, true);
});

/* The proof Splinter asked for, at a size this Mac can run in a suite: a fake tmux whose list-panes sleeps 2 s and whose capture sleeps 1 s (well inside the
   gather's 2.5 s wait, so a slow spawn cannot push it to the synchronous fallback: review 5), the real
   unheld round reading it, and the board's thread watched by a setImmediate spin. CONTROL: the blocking safeRoster()
   on the same tmux holds the thread for at least one sleep, so the spin could have caught a held round.
   #10271: the thread is judged by order, not by a clock. Each fake tmux call leaves started-<id> before its sleep and,
   after it, free-<id> only if seen-<id> appeared meanwhile, then done-<id>; the spin writes seen-<id> for every started-<id> it finds.
   A free thread gets at least one turn inside a 1 or 2 s sleep however busy the machine is; a thread held through the whole call gets none,
   since the spin cannot run until the call returns. (The old bound, longest gap under 1000 ms, went red at 1856 ms on a
   runner at load 6.) Free is compared with done, not started: the gather gives up on a capture after 2.5 s without
   ending it, so on a slow machine a call can still be asleep when the round has ended.
   Not covered, decided: a hold outside every tmux call (slow code in the round after the reads), or over only part of one. A clock bound tight
   enough to catch one under a second is the bound that went red here; the hold #9486 removed was a blocking tmux
   call, which the handshake catches. */
let lastScan = 0;
function markSeen(dir) {   // the spin's half of the handshake: answer every call that has started and not been answered
  const now = Date.now();
  if (now - lastScan < 2) return;   // a few scans a millisecond would load the machine the fake tmux runs on
  lastScan = now;
  for (const n of fs.readdirSync(dir)) {
    if (!n.startsWith('started-')) continue;
    const seen = path.join(dir, 'seen-' + n.slice(8));
    if (!fs.existsSync(seen)) fs.writeFileSync(seen, '');
  }
}
const marks = (dir, kind) => fs.readdirSync(dir).filter((n) => n.startsWith(kind + '-')).map((n) => n.slice(kind.length + 1)).sort();
function slowTmux() {
  const { line } = require('./test-support/fleet');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sweeproster-9486-tmux-'));
  const bin = path.join(dir, 'tmux');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-panes) : > "${dir}/started-lp$$"; sleep 2; [ -e "${dir}/seen-lp$$" ] && : > "${dir}/free-lp$$"; : > "${dir}/done-lp$$"; printf '%s\\n' '${line({ session: 'one-discord' })}'; exit 0 ;;
    capture-pane) : > "${dir}/started-cp$$"; sleep 1; [ -e "${dir}/seen-cp$$" ] && : > "${dir}/free-cp$$"; : > "${dir}/done-cp$$"; printf 'Do you want to proceed?\\n\\342\\235\\257 1. Yes\\n  2. No\\n'; exit 0 ;;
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
  let turned = false, turns = 0, running = true;
  const spin = () => { if (!running) return; turns += 1; turned = true; markSeen(dir); setImmediate(spin); };
  try {
    setImmediate(spin);
    /* The spin must have turned before the round starts: the round begins in a microtask, which runs ahead of any
       setImmediate, so a round that blocked at once would otherwise finish before the spin had a first reading
       (this test passed against a blocking round until it waited here). */
    while (!turned) await new Promise((resolve) => { setImmediate(resolve); });
    const asked = Date.now();
    assert.equal(sr.sweepRoster(), null);
    assert.ok(Date.now() - asked < 500, 'sweepRoster() waited for tmux');
    await sr.round();
    const turnsBefore = turns;
    await new Promise((resolve) => { setImmediate(resolve); });   // the spin's turn after the round
    running = false;
    assert.ok(turns > turnsBefore, 'CONTROL: the spin did not turn after the round');
    const done = marks(dir, 'done');
    assert.ok(done.some((id) => id.startsWith('lp')), `CONTROL: the round did not read the slow tmux to the end, so the spin watched nothing (calls: ${marks(dir, 'started').join(', ') || 'none'})`);
    const free = marks(dir, 'free');   // read after done: a call that ends between the two reads only adds to free
    assert.deepEqual(done.filter((id) => !free.includes(id)), [], 'the board\'s thread was held through a tmux call during a round: the spin never turned while it ran');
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
  let running = true;
  try {
    assert.equal(typeof _safeRosterUnheldForTest, 'function');
    const blocking = server._safeRosterForTest;
    const spin = () => { if (!running) return; markSeen(dir); setImmediate(spin); };
    setImmediate(spin);
    await new Promise((resolve) => { setImmediate(resolve); });   // the spin is turning before the read starts
    const began = Date.now();
    const rows = blocking();
    const held = Date.now() - began;
    await new Promise((resolve) => { setImmediate(resolve); });   // and gets its turn after, which is too late to count
    running = false;
    assert.ok(held >= 2000, `the blocking read held the thread only ${held} ms, so the spin above could not have seen it`);
    assert.ok(marks(dir, 'done').some((id) => id.startsWith('lp')), 'CONTROL: the blocking read never called the slow tmux');
    assert.deepEqual(marks(dir, 'free'), [], '#10271: the marks read "free" across a read that held the thread, so they cannot tell a held round from a free one');
    assert.deepEqual((rows || []).map((r) => r.sessionName), ['one'], 'the two reads do not see the same agents');
  } finally {
    running = false;
    process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#9486: a stretch of refusals is said once after SAY ms, with the last round, and said again when a reading returns', async () => {
  fresh();
  const h = heldReads();
  sr.setRead(h.read);
  const said = [];
  sr.setSay((line) => said.push(line));
  try {
    const t0 = Date.now();
    assert.equal(sr.sweepRoster(t0), null);
    assert.equal(sr.sweepRoster(t0 + sr.SAY - 1), null);
    assert.equal(said.length, 0, 'said before SAY ms of refusals');
    assert.equal(sr.sweepRoster(t0 + sr.SAY), null);
    assert.equal(said.length, 1, 'CONTROL: SAY ms of refusals were never said');
    assert.match(said[0], /^\[sweep-roster\] the sweeps have had no reading for 120 s and are skipping their ticks; no round has finished yet$/);
    sr.sweepRoster(t0 + sr.SAY + 5000);
    assert.equal(said.length, 1, 'one stretch was said twice');
    await Promise.resolve();
    h.calls[0].resolve(ROWS);
    await sr.round();
    assert.deepEqual(sr.sweepRoster(), ROWS);
    assert.equal(said.length, 2, 'the recovery was not said');
    assert.match(said[1], /^\[sweep-roster\] the sweeps have a reading again, after \d+ s without one$/);
    sr.sweepRoster();
    assert.equal(said.length, 2, 'a reading that keeps answering was said again');
  } finally { sr.setSay(null); fresh(); }
});

test('#9486: a refusal line names the last round, and a short gap is never said', async () => {
  fresh();
  const said = [];
  sr.setSay((line) => said.push(line));
  sr.setRead(() => Promise.resolve(null));
  try {
    const t0 = Date.now();
    sr.sweepRoster(t0);
    await sr.round();
    sr.sweepRoster(t0 + sr.SAY);
    assert.equal(said.length, 1);
    assert.match(said[0], /the last round took \d+ ms and could not read them$/);
    await sr.round();   // the round that ask started, so it never outlives this test's read
  } finally { sr.setSay(null); fresh(); }
});

test('#9486: the Gemini quota sweep skips a tick with no reading rather than reading it as an empty fleet', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const roster = await sweepRosterWait\(\);[^\n]*\n\s*if \(!Array\.isArray\(roster\)\) return;[^\n]*\n\s*geminiQuota\.sweepOnce\(\{\n\s*roster, book: GEMINI_QUOTA_BOOK/);
  /* CONTROL: why it matters. sweepOnce reads a non-array as [] and forgets every answer it spaced. */
  const gq = require('./engine/geminiquota');
  const book = new Map([['x', Date.now()]]);
  gq.sweepOnce({ roster: null, book, answer: () => ({ ok: true }) });
  assert.equal(book.size, 0, 'CONTROL: a null roster no longer empties the book, so the guard above is not what protects it');
});

test('#9486: the usage poll decides whom to ask from the shared reading; the mover\'s own walk is unchanged', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /if \(!walk\) walk = autobalanceSweepDeps\(\{ readRoster: \(\) => sweepRosterPeek\(\) \}\);/);
  assert.match(src, /const roster = typeof readRoster === 'function' \? readRoster\(\) : safeRoster\(\);\n\s*let complete = roster !== null;/, 'a walk with no reading must be incomplete, never empty');
  assert.match(src, /const sweepDeps = autobalanceSweepDeps\(\);/, 'the sweep that moves agents lost its own fresh walk');
});

test('#9486: the stuck-input sweep takes a roster that is a promise, and decides from it exactly as from a plain one', async () => {
  const stuck = require('./engine/stuckinput');
  const fleet = require('./test-support/fleet');
  const board = fleet.install([fleet.agent('s1', { state: 'idle' })]);
  /* A real idle card (fixture-discipline), with only the field under test added: text in its box twenty minutes. */
  const card = { ...board.card('s1'), unsentInput: { since: new Date(Date.now() - 20 * 60000).toISOString() } };
  board.restore();
  for (const shape of ['plain', 'promise']) {
    const tried = [];
    const tick = stuck.makeTick({
      allowed: () => true,
      roster: () => (shape === 'promise' ? Promise.resolve([card]) : [card]),
      recover: async (c) => { tried.push(c.sessionName); return { outcome: 'waiting', because: 'test' }; },
      stuckMs: 10 * 60000, log: () => {},
    });
    await tick();
    assert.deepEqual(tried, [card.sessionName], `a ${shape} roster was not read`);
  }
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const stuckInputTick = require\('\.\/engine\/stuckinput'\)\.makeTick\(\{[\s\S]{0,900}?roster: \(\) => safeRosterUnheld\(\),/);
});

test('#9486: POST /api/report reads from a gather that starts after it arrived; a burst shares one, in the order they came', async () => {
  const st = require('./engine/status');
  const { line } = require('./test-support/fleet');
  let panes = line({ session: 'old-discord' });
  let lists = 0;
  const gates = [];
  st.setPaneSource(() => { lists += 1; return panes; });
  st.setCaptureAsync(() => new Promise((resolve) => { gates.push(resolve); }));
  st.setSessionSource(() => '');   // slice 3: a gather also reads the session list; a seam keeps this test's turns countable
  const turn = () => new Promise((resolve) => { setImmediate(resolve); });
  /* Release every capture asked for until all the given reads have settled: no count of microtask hops is assumed. */
  const settle = async (ps) => {
    let done = false;
    Promise.allSettled(ps).then(() => { done = true; });
    for (let i = 0; i < 200 && !done; i += 1) { while (gates.length) gates.shift()(''); await turn(); }
    assert.ok(done, 'the reads never settled');
  };
  try {
    const shared = st.snapshotUnheld();                // lists the panes now: only "old"
    await turn();
    panes = [line({ session: 'old-discord' }), line({ session: 'new-discord' })].join('\n');   // an agent just started
    const joined = st.snapshotUnheld();                // joins the gather above
    const order = [];
    const reports = [1, 2, 3].map((n) => st.snapshotUnheld({ after: true }).then((b) => { order.push(n); return b; }));
    await settle([shared, joined, ...reports]);
    const names = async (p) => (await p).agents.map((a) => a.sessionName).sort();
    for (const r of reports) assert.deepEqual(await names(r), ['new', 'old'], 'a report\'s gather did not see the agent that just started');
    assert.deepEqual(await names(joined), ['old'], 'CONTROL: a joined gather saw it too, so this test cannot tell the two apart');
    assert.deepEqual(order, [1, 2, 3], 'reports were answered out of the order they arrived');
    assert.equal(lists, 2, 'three reports in one burst did not share one gather (one list each is one gather each)');
    /* A report arriving while that gather runs waits for the next one, never joins it. */
    lists = 0;
    const first = st.snapshotUnheld({ after: true });
    await turn();
    panes = [panes, line({ session: 'newer-discord' })].join('\n');
    const second = st.snapshotUnheld({ after: true });
    await settle([first, second]);
    assert.deepEqual(await names(second), ['new', 'newer', 'old'], 'a report joined a gather that started before it arrived');
    assert.deepEqual(await names(first), ['new', 'old'], 'CONTROL: the earlier gather did see the later pane, so this cannot tell joining from waiting');
    assert.equal(lists, 2);
  } finally { st.setPaneSource(null); st.setCaptureAsync(undefined); st.setSessionSource(null); }
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const roster = await safeRosterUnheld\(\{ after: true \}\);\n\s*if \(roster === null\) \{\n\s*noteTurnEndRefusal\(body, 'we could not check which agents are running'\);/);
});

test('#9486 review 3: after a round that could not read, the poll waits FAILED_WAIT before the next, then tries again', async () => {
  fresh();
  sr.setRead(() => Promise.resolve(null));
  try {
    const t0 = Date.now();
    sr.sweepRoster(t0);   // a lazy reader asks; its round fails
    await sr.round();
    assert.equal(sr.sweepRosterPollTick(Date.now() + 2000, true), false, 'a failed round was followed by another two seconds later');
    assert.equal(sr.sweepRosterPollTick(Date.now() + sr.FAILED_WAIT + 1, true), true, 'CONTROL: the poll never tried again after a failed round');
    await sr.round();
  } finally { fresh(); }
});

test('#9486 review 3: a round that reads ends an unsaid stretch, so a later refusal counts from itself', async () => {
  fresh();
  const said = [];
  sr.setSay((line) => said.push(line));
  const h = heldReads();
  sr.setRead(h.read);
  try {
    const t0 = Date.now();
    sr.sweepRoster(t0);              // refused, stretch from t0
    await Promise.resolve();
    h.calls[0].resolve(ROWS);
    await sr.round();                // a reading came: the stretch is over, though nobody asked again
    sr.setRead(() => Promise.resolve(null));
    const later = Date.now() + sr.TTL + 1000;   // the reading has aged out; a new stretch begins here
    sr.sweepRoster(later);
    await sr.round();
    sr.sweepRoster(later + sr.SAY - 1000);
    assert.equal(said.length, 0, 'a refusal stretch was counted from before a reading that came');
    sr.sweepRoster(later + sr.SAY);
    assert.equal(said.length, 1, 'CONTROL: the new stretch was never said');
    await sr.round();
  } finally { sr.setSay(null); fresh(); }
});

test('#9486 review 3: the minute sweeps await the reading, so they never keep the poll running', async () => {
  fresh();
  sr.setRead(() => Promise.resolve(ROWS));
  try {
    assert.deepEqual(await sr.sweepRosterWait(), ROWS);
    assert.equal(sr.sweepRosterPollTick(Date.now() + sr.TTL, true), false, 'a reader that only awaited kept the poll running');
    sr.sweepRoster();   // CONTROL: a lazy reader does
    assert.equal(sr.sweepRosterPollTick(Date.now() + sr.TTL, true), true, 'CONTROL: a lazy reader did not start the poll');
    await sr.round();
  } finally { fresh(); }
});

test('#9486 review 3: the triggered usage read walks with the auto-balance tick\'s own walk', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /ran = usagePollTick\(\{ emptyOnly: true, walkDeps: sweepDeps \}\) === true;/);
  assert.match(src, /usagePollPlan\(list, autobalanceSweepRun, \{ emptyOnly, walkDeps \}\);/);
});

test('#9486 review 3: the outside-agents read takes a roster that is a promise and refreshes from its rows', async () => {
  const outside = require('./engine/outsideagents');
  for (const shape of ['plain', 'promise']) {
    let got;
    await outside.settled({ allowed: () => true, roster: () => (shape === 'promise' ? Promise.resolve(ROWS) : ROWS), ms: 5000, refresh: async (r) => { got = r; } });
    assert.deepEqual(got, ROWS, `a ${shape} roster did not reach the refresh`);
  }
});

test('#9486 review 4: a lazy reader does not restart a round on a failing tmux sooner than FAILED_WAIT', async () => {
  fresh();
  let reads = 0;
  sr.setRead(() => { reads += 1; return Promise.resolve(null); });
  try {
    const t0 = Date.now();
    sr.sweepRoster(t0);
    await sr.round();
    assert.equal(reads, 1);
    sr.sweepRoster(Date.now() + 1000);
    assert.equal(sr.round(), null, 'a lazy reader started a round one second after a failed one');
    sr.sweepRoster(Date.now() + sr.FAILED_WAIT + 1);
    assert.notEqual(sr.round(), null, 'CONTROL: a lazy reader never tried again after the wait');
    await sr.round();
    assert.equal(reads, 2);
  } finally { fresh(); }
});

test('#9486 review 4: an awaiting reader that gets nothing counts toward the refusal line, and its reading ends it', async () => {
  fresh();
  const said = [];
  sr.setSay((line) => said.push(line));
  sr.setRead(() => Promise.resolve(null));
  const realNow = Date.now;
  try {
    const t0 = realNow();
    Date.now = () => t0;
    assert.equal(await sr.sweepRosterWait(), null);
    Date.now = () => t0 + sr.SAY;
    assert.equal(await sr.sweepRosterWait(), null);
    assert.equal(said.length, 1, 'two minutes of awaiting readers getting nothing was never said');
    sr.setRead(() => Promise.resolve(ROWS));
    Date.now = () => t0 + sr.SAY + sr.FAILED_WAIT + 1;
    assert.deepEqual(await sr.sweepRosterWait(), ROWS);
    assert.equal(said.length, 2, 'the recovery an awaiting reader saw was not said');
  } finally { Date.now = realNow; sr.setSay(null); fresh(); }
});

test('#9486 review 5: awaiting readers honour the failed-round wait too; the plan\'s peek neither asks nor starts a round', async () => {
  fresh();
  let reads = 0;
  sr.setRead(() => { reads += 1; return Promise.resolve(null); });
  try {
    assert.equal(await sr.sweepRosterWait(), null);
    assert.equal(reads, 1);
    assert.equal(await sr.sweepRosterWait(), null);
    assert.equal(reads, 1, 'an awaiting reader asked a failing tmux again inside the wait');
    sr.reset();
    sr.setRead(() => { reads += 1; return Promise.resolve(ROWS); });
    assert.equal(sr.sweepRosterPeek(), null);
    assert.equal(sr.round(), null, 'a peek started a round');
    assert.equal(sr.sweepRosterPollTick(Date.now(), true), false, 'a peek kept the poll running');
    await sr.sweepRosterWait();
    assert.deepEqual(sr.sweepRosterPeek(), ROWS, 'CONTROL: a peek does not see a fresh reading');
  } finally { fresh(); }
});

test('#9486 review 6: a report gather answers "could not see" past its ceiling, and the next report gather still runs', { skip: SKIP_POSIX_TMUX }, async () => {
  const st = require('./engine/status');
  const { line } = require('./test-support/fleet');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sweeproster-9486-ceil-'));
  const bin = path.join(dir, 'tmux');
  const slow = path.join(dir, 'slow');
  fs.writeFileSync(slow, '1');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-panes) [ -f '${slow}' ] && sleep 3; printf '%s\\n' '${line({ session: 'one-discord' })}'; exit 0 ;;
    capture-pane) printf 'x\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = { bin: process.env.AGENT_WORKFORCE_TMUX_BIN, ceil: process.env.AGENT_WORKFORCE_AFTER_GATHER_CEILING_MS };
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  process.env.AGENT_WORKFORCE_AFTER_GATHER_CEILING_MS = '500';
  try {
    const began = Date.now();
    await assert.rejects(st.snapshotUnheld({ after: true }), 'a gather past its ceiling answered as if it had seen the panes');
    const took = Date.now() - began;
    assert.ok(took < 2500, `the report waited ${took} ms, past the ceiling, for a list that takes 3 s`);
    fs.rmSync(slow);
    const board = await st.snapshotUnheld({ after: true });
    assert.deepEqual(board.agents.map((a) => a.sessionName), ['one'], 'CONTROL: the chain did not recover after a gather past its ceiling');
  } finally {
    for (const [k, v] of [['AGENT_WORKFORCE_TMUX_BIN', saved.bin], ['AGENT_WORKFORCE_AFTER_GATHER_CEILING_MS', saved.ceil]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await new Promise((resolve) => { setTimeout(resolve, 3200); });   // the late list ends before its temp dir goes
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#9486 review 6: the Settings view tries again during the failed-round wait; a minute sweep does not', async () => {
  fresh();
  let reads = 0;
  sr.setRead(() => { reads += 1; return Promise.resolve(reads === 1 ? null : ROWS); });
  try {
    assert.equal(await sr.sweepRosterWait(), null);
    assert.equal(await sr.sweepRosterWait(), null, 'CONTROL: a sweep inside the wait was given a reading, so this cannot tell the two apart');
    assert.equal(reads, 1);
    assert.deepEqual(await sr.sweepRosterWait({ person: true }), ROWS, 'the page a person looks at was refused inside the wait');
    assert.equal(reads, 2);
  } finally { fresh(); }
});

test('#9486 review 8: a shared round that never answers ends at its ceiling as "could not read", and the next can start', async () => {
  fresh();
  const saved = process.env.AGENT_WORKFORCE_SWEEP_ROSTER_CEILING_MS;
  process.env.AGENT_WORKFORCE_SWEEP_ROSTER_CEILING_MS = '200';
  sr.setRead(() => new Promise(() => {}));   // a read that never answers
  try {
    const began = Date.now();
    /* Bounded here too, so a round with no ceiling FAILS this test rather than hanging the file. */
    const got = await Promise.race([sr.sweepRosterWait({ person: true }), new Promise((resolve) => { setTimeout(() => resolve('HUNG'), 3000).unref(); })]);
    assert.notEqual(got, 'HUNG', 'the round never ended: no ceiling');
    assert.equal(got, null, 'a round that never answered handed out a reading');
    assert.ok(Date.now() - began < 2000, 'the round outlived its ceiling');
    assert.equal(sr.round(), null, 'CONTROL: the hung round was left in flight, so no round could start again');
    sr.setRead(() => Promise.resolve(ROWS));
    assert.deepEqual(await sr.sweepRosterWait({ person: true }), ROWS, 'the next round did not run');
  } finally {
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_SWEEP_ROSTER_CEILING_MS; else process.env.AGENT_WORKFORCE_SWEEP_ROSTER_CEILING_MS = saved;
    fresh();
  }
});

test('#9486 review 8: the Antigravity timer reads nothing where its tick would not run (live execution off, or its brake)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const agyQuotaSweep = setInterval\(async \(\) => \{ if \(!agyQuota\.resumeEnabled\(liveExecution\.liveExecutionAllowed\(\) === true, process\.env\)\) return; try \{ agyQuotaRoster = await sweepRosterWait\(\);/);
  const q = require('./engine/agyquota');
  assert.equal(q.resumeEnabled(false, {}), false, 'premise: live execution off is not enabled');
  assert.equal(q.resumeEnabled(true, { AGENT_WORKFORCE_AGY_QUOTA_RESUME_OFF: '1' }), false, 'premise: the brake is not enabled');
  assert.equal(q.resumeEnabled(true, {}), true, 'CONTROL: on with no brake is enabled');
});

test('#9486 slice 3: the room read and POST /api/react find their caller from a gather after arrival, never the blocking read', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const reader = presentedAgentToken\(req, null\) \? senderFromAgentToken\(req, null, await safeRosterUnheld\(\{ after: true \}\)\) : null;/, 'the room read holds the board again, or spends a gather on a read with no token (review 1)');
  const at = src.indexOf("if (pathname === '/api/react' && req.method === 'POST') {");
  assert.ok(at > 0);
  const route = src.slice(at, src.indexOf('\n  }\n', at));
  assert.match(route, /\.then\(async \(buf\) => \{/);
  assert.match(route, /const roster = await safeRosterUnheld\(\{ after: true \}\);/, '/api/react holds the board again');
  assert.doesNotMatch(route, /safeRoster\(\)/, 'CONTROL: /api/react still has a blocking read');
  const afterRead = route.slice(route.indexOf('await safeRosterUnheld'));
  assert.equal((afterRead.match(/\bawait\b/g) || []).length, 1, 'something awaits between the read and messages.react, so claims could reorder');
});

test('#9486 slice 4: the runner restart sweep takes the shared reading, and a fresh read off the thread for its last check', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf("require('./engine/runnerrestart').makeTick({");
  assert.ok(at > 0, 'the runner restart sweep is not where this test looks');
  const block = src.slice(at, src.indexOf('});', at));
  assert.match(block, /roster: \(\) => sweepRosterWait\(\),/, 'the runner restart sweep does not await the shared reading');
  assert.match(block, /fresh: \(\) => safeRosterUnheld\(\{ after: true \}\),/, 'the last check before a restart is not a fresh read off the thread');
  assert.doesNotMatch(block, /safeRoster\(\)/, 'the runner restart sweep still makes a blocking roster read');
});

test('#9486 slice 4: the connection-lost sweep decides on the shared reading and sends on a fresh one', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('connlostHeal.makeTick({');
  assert.ok(at > 0, 'the connection-lost sweep is not where this test looks');
  const block = src.slice(at, src.indexOf('DELIVERY: chat.DELIVERY', at));
  assert.match(block, /roster: \(\) => sweepRosterWait\(\),/, 'the connection-lost sweep does not await the shared reading');
  // The cards are read again before a send (fresh, once a sweep), never per send and never the shared reading.
  assert.match(block, /fresh: \(\) => safeRoster\(\),/, 'the connection-lost sweep does not read the cards again before it sends');
  assert.match(block, /deliver: \(session, text, r\) => chat\.deliver\(session, text, r,/, 'the send is not addressed from the rows the sweep gives it');
  assert.equal((block.match(/safeRoster\(\)/g) || []).length, 1, 'a blocking roster read other than the fresh one');
});

test('#9486 slice 4: the class-1 sweep decides on the shared reading, re-reads before it acts, and keeps its gate after the wait', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('const class1Sweep = setInterval(async () => {');
  assert.ok(at > 0, 'the class-1 sweep is not where this test looks (or its callback is not async)');
  const block = src.slice(at, src.indexOf('class1Sweep.unref', at));
  const wait = block.indexOf('await sweepRosterWait()');
  assert.ok(wait > 0, 'the class-1 sweep does not await the shared reading');
  assert.match(block, /roster: rows,/);
  assert.match(block, /fresh: \(\) => safeRoster\(\),/, 'the class-1 sweep does not read the cards again before it acts');
  assert.equal((block.match(/safeRoster\(\)/g) || []).length, 1, 'a blocking roster read other than the fresh one');
  // The load-bearing live-execution gate holds on both sides of the wait.
  assert.ok(block.slice(0, wait).includes('if (!liveExecution.liveExecutionAllowed()) return;'), 'no gate before the wait');
  assert.ok(block.slice(wait).includes('if (!liveExecution.liveExecutionAllowed()) return;'), 'no gate after the wait');
});

test('kosmos#9486 slice 17: GET /api/away (every agent hook) finds its sender from a gather that starts after it arrived, never the blocking snapshot', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf("pathname === '/api/away' && req.method === 'GET'");
  assert.ok(at > 0, 'CONTROL: the route moved');
  const route = src.slice(at, src.indexOf('resolveAgentSender(', at));
  assert.ok(route.length > 0 && route.length < 4000, 'CONTROL: the route no longer resolves its sender');
  assert.match(route, /const roster = await safeRosterUnheld\(\{ after: startup \}\);\n\s*if \(roster === null\) \{ fail\(503,/, 'the hook route does not read the unheld roster, after-arrival only at startup');
  // Review 1: `startup` is the at=startup ask, parsed before the read.
  assert.match(route, /startup = q\.get\('at'\) === 'startup';/, 'CONTROL: startup is no longer the at=startup ask');
  assert.doesNotMatch(route, /safeRoster\(\)/, 'the hook route still takes the blocking snapshot');
});
