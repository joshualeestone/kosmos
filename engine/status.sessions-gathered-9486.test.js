'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
/* kosmos#9486 slice 3: GET /api/status's snapshot (snapshotUnheld) asks tmux nothing for the session list. A working,
   tied Claude card's one-step line reads its session's start (oneStepOf -> sessionStartedAtFromTmux), which ran a
   blocking `tmux list-sessions` on the status page's own path (12-01: status.js:10917 frames in the stalls). It is now
   gathered beside the captures, off the board's thread. */
process.env.AGENT_WORKFORCE_TMUX_BIN = require('node:path').join(__dirname, '..', 'test-support', 'fake-tmux.sh');   // never this Mac's own tmux
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SKIP_POSIX_TMUX = require('../test-support/skip-on-win32').skipOnWin32('it fakes a slow tmux with a #!/bin/sh script run by its shebang line; the board reads no tmux on Windows');
const st = require('./status');
const { line } = require('../test-support/fleet');

const WORKING = 'Reading the lease\n· Working (esc to interrupt)\n';
const SESSIONS = 'one-discord\t1700000000\n';

test('#9486 slice 3: a gathered snapshot reads the session list once, in the gather, and the snapshot never asks again', async () => {
  let reads = 0;
  let inGather = 0;
  st.setPaneSource(() => line({ session: 'one-discord' }));
  st.setCaptureAsync(() => Promise.resolve(WORKING));
  /* Review 1: "read once" alone holds on the code before this change too (the gather read nothing, the snapshot read it
     once), so the read must also have come FROM the gather. */
  st.setSessionSource(() => { reads += 1; if (/gatherCaptures/.test(new Error().stack)) inGather += 1; return SESSIONS; });
  try {
    const board = await st.snapshotUnheld();
    const one = board.agents.find((a) => a.sessionName === 'one');
    assert.equal(one && one.state, 'working', 'premise: the card is working, so its one-step line asks for its session start');
    assert.equal(inGather, 1, 'the gather did not read the session list');
    assert.equal(reads, 1, `the session list was read ${reads} times: the snapshot asked again after the gather`);
    /* CONTROL: a plain snapshot (every other caller) still reads it itself, so the count above is the gather's doing. */
    reads = 0;
    st.setPaneCapture(() => WORKING);   // the plain snapshot's own (synchronous) capture, showing the same working screen
    const plain = st.snapshot();
    assert.equal(plain.agents.find((a) => a.sessionName === 'one').state, 'working', 'premise: the plain snapshot sees it working too');
    assert.ok(reads >= 1, 'CONTROL: a plain snapshot never read the session list, so this test cannot see the gather replace it');
  } finally { st.setPaneSource(null); st.setCaptureAsync(undefined); st.setSessionSource(null); st.setPaneCapture(null); }
});

test('#9486 slice 3: a session list the gather could not read is "not known", never a blocking read', async () => {
  let reads = 0;
  let inGather = 0;
  st.setPaneSource(() => line({ session: 'one-discord' }));
  st.setCaptureAsync(() => Promise.resolve(WORKING));
  st.setSessionSource(() => { reads += 1; if (/gatherCaptures/.test(new Error().stack)) inGather += 1; throw new Error('tmux went away'); });
  try {
    const board = await st.snapshotUnheld();
    assert.ok(board.agents.find((a) => a.sessionName === 'one'), 'the snapshot was lost with the session list');
    assert.equal(inGather, 1, 'the gather did not try the session list');
    assert.equal(reads, 1, 'a failed gather read was retried inside the snapshot');
  } finally { st.setPaneSource(null); st.setCaptureAsync(undefined); st.setSessionSource(null); }
});

test('#9486 slice 3: through a real (fake, slow) tmux, a working card\'s session list does not hold the board\'s thread', { skip: SKIP_POSIX_TMUX }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-9486-'));
  const bin = path.join(dir, 'tmux');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-panes) printf '%s\\n' '${line({ session: 'one-discord' })}'; exit 0 ;;
    list-sessions) sleep 1.5; printf 'one-discord\\t1700000000\\n'; exit 0 ;;
    capture-pane) printf 'Reading the lease\\n\\302\\267 Working (esc to interrupt)\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  let longest = 0, last = 0, turns = 0, running = true;
  const spin = () => { const t = Date.now(); turns += 1; if (last) longest = Math.max(longest, t - last); last = t; if (running) setImmediate(spin); };
  try {
    setImmediate(spin);
    while (!last) await new Promise((resolve) => { setImmediate(resolve); });   // the spin has a first reading before anything runs
    const began = Date.now();
    const board = await st.snapshotUnheld();
    const turnsBefore = turns;
    await new Promise((resolve) => { setImmediate(resolve); });   // one more turn, which records a hold at the very end
    running = false;
    assert.ok(turns > turnsBefore, 'CONTROL: the spin did not turn after the snapshot');
    assert.ok(Date.now() - began >= 1400, 'CONTROL: the slow session list was never read, so the spin measured nothing');
    assert.equal(board.agents.find((a) => a.sessionName === 'one').state, 'working', 'premise: the card is working');
    assert.ok(longest < 1000, `the board's thread was held for ${longest} ms by the session list`);
  } finally {
    running = false;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#9486 slice 3 review 1: gathers inside SESSION_CACHE_MS share one list-sessions; a stale cache reads again', { skip: SKIP_POSIX_TMUX }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-cache-9486-'));
  const bin = path.join(dir, 'tmux');
  const count = path.join(dir, 'count');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-panes) printf '%s\\n' '${line({ session: 'one-discord' })}'; exit 0 ;;
    list-sessions) printf 'x' >> '${count}'; printf 'one-discord\\t1700000000\\n'; exit 0 ;;
    capture-pane) printf 'idle\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  const realNow = Date.now;
  const spawned = () => (fs.existsSync(count) ? fs.readFileSync(count, 'utf8').length : 0);
  try {
    let t = realNow() + 60 * 60 * 1000;   // past anything an earlier test left in the cache
    Date.now = () => t;
    await st.snapshotUnheld();
    await st.snapshotUnheld();
    assert.equal(spawned(), 1, `two gathers 0 s apart spawned ${spawned()} list-sessions`);
    t += 3000;
    await st.snapshotUnheld();
    assert.equal(spawned(), 2, 'CONTROL: a stale cache did not read again, so the count above proves nothing');
  } finally {
    Date.now = realNow;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#9486 slice 3: the login-expiry read (display-message, ps) never holds the board inside the status page\'s snapshot', { skip: SKIP_POSIX_TMUX }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loginadv-9486-'));
  const bin = path.join(dir, 'tmux');
  fs.writeFileSync(bin, `#!/bin/sh
case "$*" in
  *pane_pid*) sleep 1.5; printf '999999\\n'; exit 0 ;;
esac
for a in "$@"; do
  case "$a" in
    list-panes) printf '%s\\n' '${line({ session: 'one-discord' })}'; exit 0 ;;
    list-sessions) printf 'one-discord\\t1700000000\\n'; exit 0 ;;
    capture-pane) printf 'idle\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  const realNow = Date.now;
  let shift = 2 * 60 * 60 * 1000;   // past any advisory an earlier test computed
  Date.now = () => realNow() + shift;
  try {
    /* CONTROL first: a plain snapshot computes the advisory with the blocking read, and is held by it. */
    const began = realNow();
    st.snapshot();
    assert.ok(realNow() - began >= 1400, 'CONTROL: the plain snapshot never ran the slow display-message, so the spin below measures nothing');
    shift += 10 * 60 * 1000;   // past the advisory's 5-minute cache
    let longest = 0, last = 0, turns = 0, running = true;
    const spin = () => { const t = realNow(); turns += 1; if (last) longest = Math.max(longest, t - last); last = t; if (running) setImmediate(spin); };
    setImmediate(spin);
    while (!last) await new Promise((resolve) => { setImmediate(resolve); });
    await st.snapshotUnheld();
    const before = turns;
    await new Promise((resolve) => { setImmediate(resolve); });
    running = false;
    assert.ok(turns > before, 'CONTROL: the spin did not turn after the snapshot');
    assert.ok(longest < 1000, `the board's thread was held for ${longest} ms by the login-expiry read`);
    await new Promise((resolve) => { setTimeout(resolve, 1700); });   // the warm read, started off the thread, ends before its tmux goes
  } finally {
    Date.now = realNow;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#9486 slice 3 review 2: a warm login read that lands clears the advisory\'s cache, and a completed sign-in reads the pane again', { skip: SKIP_POSIX_TMUX }, async () => {
  const le = require('./loginexpiry');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loginwarm-9486-'));
  const bin = path.join(dir, 'tmux');
  const count = path.join(dir, 'count');
  fs.writeFileSync(bin, `#!/bin/sh
case "$*" in
  *pane_pid*) printf 'x' >> '${count}'; printf '999999\\n'; exit 0 ;;
esac
for a in "$@"; do
  case "$a" in
    list-panes) printf '%s\\n' '${line({ session: 'warm-discord' })}'; exit 0 ;;
    list-sessions) printf 'warm-discord\\t1700000000\\n'; exit 0 ;;
    capture-pane) printf 'idle\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  const realNow = Date.now;
  let t = realNow() + 6 * 60 * 60 * 1000;   // past anything an earlier test cached
  Date.now = () => t;
  const reads = () => (fs.existsSync(count) ? fs.readFileSync(count, 'utf8').length : 0);
  const landed = async (n) => { for (let i = 0; i < 100 && reads() < n; i += 1) await new Promise((r) => { setTimeout(r, 20); }); await new Promise((r) => { setTimeout(r, 100); }); };
  const cache = st._loginAdvCacheForTests();
  try {
    await st.snapshotUnheld();                 // computes the advisory, and starts the pane's read off the thread
    await landed(1);
    assert.equal(reads(), 1, 'premise: one warm read of the pane');
    assert.equal(cache.at, 0, 'a landed read did not clear the advisory cache, so the next poll would not show it for up to 5 min');
    t += 1000;
    await st.snapshotUnheld();                 // recomputes from the landed read, without asking tmux again
    assert.equal(cache.at, t, 'the next poll did not recompute the advisory');
    await new Promise((r) => { setTimeout(r, 200); });
    assert.equal(reads(), 1, 'CONTROL: a poll with nothing changed read the pane again, so the next check proves nothing');
    le.loginChanged();                         // a sign-in completed
    t += 1000;
    await st.snapshotUnheld();
    await landed(2);
    assert.equal(reads(), 2, 'a completed sign-in did not make the next poll read the pane again');
  } finally {
    Date.now = realNow;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* kosmos#9486 slice 14: GET /api/status refills the session list off the thread (sessionsForGather) once its gather is
   done, so the cards built after it (instructions.staleness -> sessionStartedAtFromTmux) read it kept rather than
   refilling it with a blocking list-sessions when a slow gather let it age. */
test('kosmos#9486 slice 14: a refill off the thread serves the next synchronous read; without it, that read spawns tmux', { skip: SKIP_POSIX_TMUX }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-refill-9486-'));
  const bin = path.join(dir, 'tmux');
  const count = path.join(dir, 'count');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-sessions) printf 'x' >> '${count}'; printf 'one-discord\\t1700000000\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  const realNow = Date.now;
  const spawned = () => (fs.existsSync(count) ? fs.readFileSync(count, 'utf8').length : 0);
  let clock = realNow() + 10 * 60 * 1000;   // past anything an earlier test kept
  Date.now = () => clock;
  try {
    await st.sessionsForGather();
    const first = spawned();
    assert.equal(st.sessionStartedAtFromTmux('one-discord'), 1700000000 * 1000, 'premise: the session start reads from the list');
    assert.equal(spawned(), first, 'a read right after the refill spawned tmux');
    // The list ages (a slow gather), then the route refills it off the thread before the cards read.
    clock += 5000;
    await st.sessionsForGather();
    const afterRefill = spawned();
    assert.equal(afterRefill, first + 1, 'an aged list was not refilled');
    st.sessionStartedAtFromTmux('one-discord');
    assert.equal(spawned(), afterRefill, 'the card read spawned tmux after the refill');
    // CONTROL: aged and NOT refilled, the same synchronous read spawns tmux, so the count above can tell.
    clock += 5000;
    st.sessionStartedAtFromTmux('one-discord');
    assert.equal(spawned(), afterRefill + 1, 'CONTROL: an aged list was served without a read, so this test measures nothing');
  } finally {
    Date.now = realNow;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kosmos#9486 slice 14: the status route refills the session list after its gather and before it builds the cards', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('async function buildStatusBody(');
  assert.ok(at > 0, 'CONTROL: buildStatusBody not found');
  const gather = src.indexOf('await snapshotUnheld(', at);
  const refill = src.indexOf("await require('./engine/status').sessionsRefill();", at);
  const cards = src.indexOf('const agents = snap.agents.filter(', at);
  assert.ok(gather > at && cards > gather, 'CONTROL: the gather or the card build moved');
  assert.ok(refill > gather && refill < cards, 'the session list is not refilled between the gather and the cards');
  // Review 1: right after the gather, before anything else the build reads (the removal records too).
  // Blind review 12-08: slice 16's launchd probe wait (up to LAUNCH_PROBES_WAIT_MS) comes BEFORE the refill, so it
  // cannot age the refilled list past its margin before the cards read it. That one block is the only thing allowed
  // between the gather and the refill; it reads launchd, not the session list.
  const probe = src.indexOf('await create.launchProbesForStatus(', at);
  assert.ok(probe > gather && probe < refill, 'the refill does not come after the launch-probe wait');
  const between = src.slice(gather, src.lastIndexOf('\n', refill)).split('\n').slice(1).join('\n')
    .replace(/^\s*let launchProbes = null;\s*$/m, '')
    .replace(/^\s*try \{ launchProbes = await create\.launchProbesForStatus\([^\n]*$/m, '');
  // Review 12-08 round 2: any code line at all (a bare await, an assignment, a loop), not only declarations.
  const codeLines = between.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => l.trim() && !/^\s*\/\//.test(l));
  assert.deepEqual(codeLines, [], 'the build does something between the gather and the refill');
  const staleness = src.indexOf('instructions.staleness(a.sessionName', cards);
  assert.ok(staleness > cards && staleness - cards < 8000, 'CONTROL: the staleness read is not in the card build');
});

test('kosmos#9486 slice 14 review 1: the route refills a list that is fresh but within a second of aging, and stamps a read when it returns', { skip: SKIP_POSIX_TMUX }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-margin-9486-'));
  const bin = path.join(dir, 'tmux');
  const count = path.join(dir, 'count');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-sessions) printf 'x' >> '${count}'; sleep 0.6; printf 'one-discord\\t1700000000\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  const realNow = Date.now;
  const spawned = () => (fs.existsSync(count) ? fs.readFileSync(count, 'utf8').length : 0);
  /* kosmos#11860: the clock moves only when this test moves it. With real time in it, more than 500 ms of runner time
     between the read's return and the next reader (once, on a Linux CI shard) aged the list and read it twice. */
  const base = realNow() + 20 * 60 * 1000;   // past anything an earlier test kept
  let offset = 0;
  Date.now = () => base + offset;
  let duringRead = false;
  try {
    // The 0.6 s read takes 600 ms of the test's clock too: moved while it runs, so a stamp taken when the read began
    // and one taken when it returned are 600 ms apart. Timers run before a finished child's callback in the same
    // turn of the loop, so the move lands before the read returns; `duringRead` says it did.
    const moving = setTimeout(() => { offset += 600; duringRead = true; }, 300);
    await st.sessionsForGather();
    clearTimeout(moving);
    assert.ok(duringRead, 'CONTROL: the clock did not move while the read ran, so start and return stamps are the same');
    const first = spawned();
    // Stamped on return: 1.5 s after the read RETURNED a plain reader still has the list (a start stamp makes it 2.1 s
    // old, past SESSION_CACHE_MS).
    offset += 1500;
    st.sessionStartedAtFromTmux('one-discord');
    assert.equal(spawned(), first, 'the list was stamped when the read began, so it aged during the read');
    // About 1.5 s old: fresh for a plain reader, but within a second of aging, so the route's margin refills it.
    await st.sessionsRefill(5000);   // review 4: a wait well past the read, so this measures the margin, not the bound
    assert.equal(spawned(), first + 1, 'a list within a second of aging was not refilled by the route');
    // CONTROL: without the margin the same age is served as is.
    offset += 1500;
    await st.sessionsForGather();
    assert.equal(spawned(), first + 1, 'CONTROL: a list 1.5 s old was refilled without the margin');
  } finally {
    Date.now = realNow;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kosmos#9486 slice 14 review 2: the route refill honours the session test seam and spawns nothing', async () => {
  let asked = 0;
  st.setSessionSource(() => { asked += 1; return SESSIONS; });
  try {
    assert.equal(await st.sessionsRefill(), null, 'the refill ran under the test seam');
    assert.equal(asked, 0, 'the refill read the seam itself: it has nothing to refill there');
  } finally { st.setSessionSource(null); }
});

test('kosmos#9486 slice 14 review 3: a wedged tmux holds the route at most the bound; requests meanwhile share one read', { skip: SKIP_POSIX_TMUX }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-wedged-9486-'));
  const bin = path.join(dir, 'tmux');
  const count = path.join(dir, 'count');
  fs.writeFileSync(bin, `#!/bin/sh
for a in "$@"; do
  case "$a" in
    list-sessions) printf 'x' >> '${count}'; sleep 2; printf 'one-discord\\t1700000000\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  const realNow = Date.now;
  const spawned = () => (fs.existsSync(count) ? fs.readFileSync(count, 'utf8').length : 0);
  const offset = 30 * 60 * 1000;   // past anything an earlier test kept, so the list is aged
  Date.now = () => realNow() + offset;
  try {
    const began = realNow();
    const [a, b] = await Promise.all([st.sessionsRefill(300), st.sessionsRefill(300)]);
    const took = realNow() - began;
    assert.equal(a, null, 'the route waited past its bound for a wedged tmux');
    assert.equal(b, null);
    assert.ok(took < 1500, `the route was held ${took} ms by a 2 s list-sessions`);
    assert.equal(spawned(), 1, 'two requests in the same moment spawned two list-sessions');
    // The read that outlived the bound still lands, and fills the list for the next poll.
    /* Review 5: wait on the read itself, not a clock. A refill asked now joins the read still in flight (or, once it
       has landed, finds the list fresh), so this resolves when that read lands, however slow the machine is. */
    await st.sessionsRefill(30000);
    assert.equal(st.sessionStartedAtFromTmux('one-discord'), 1700000000 * 1000, 'the late read\'s list was not kept');
    assert.equal(spawned(), 1, 'the late read did not fill the list, so the next reader spawned again');
  } finally {
    Date.now = realNow;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
