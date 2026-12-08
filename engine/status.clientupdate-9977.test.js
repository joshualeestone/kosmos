'use strict';
/* kosmos#9977 slice 3: the warm update reader in status.js. A reading belongs to the pid it was read
   from: a restart (a new pane leader) clears the line at once, a read that lands for the old pid is dropped, an unread
   pid says nothing, and off macOS nothing is read. warmPaneLeaderPid is the production pid source. */
require('../test-support/tmpscope');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10469: the plain nightly arm has no cut home, so without this the reads reach this computer's real launch jobs (kosmos#10167)
process.env.AGENT_WORKFORCE_TMUX_BIN = require('node:path').join(__dirname, '..', 'test-support', 'fake-tmux.sh');   // never this Mac's own tmux
const test = require('node:test');
const assert = require('node:assert/strict');
const st = require('./status');

const pane = (name) => ({ name, session: name, claim: name, target: name + ':0.0', runner: 'claude', command: 'claude' });   // claimed by Kosmos, as isNamedOurs reads it
const tick = () => new Promise((r) => setTimeout(r, 10));
const U = { running: '2.1.336', installed: '2.1.337' };

test('a restart clears the line at once, and a late read for the old pid is dropped', async () => {
  let pid = '100'; const reads = []; const release = new Map();
  let dead = new Set();
  st.setClientUpdateSeamsForTests({ platform: 'darwin', alive: (p) => !dead.has(p), pidOf: () => pid, read: async (p) => { reads.push(p); if (p === '100' || p === '400') return U; await new Promise((r) => { release.set(p, r); }); return U; } });
  try {
    const panes = [pane('ann')];
    let t = 1e12;
    const look = () => st.computeClientUpdates(panes, t, {});
    const filt = (g) => g.flatMap((x) => x.agents);
    // isNamedOurs reads the pane as the engine does; premise that our fixture counts as ours
    assert.deepEqual(look(), [], 'first look: nothing read yet');
    await tick();
    const g = look();
    if (filt(g).length === 0) throw new Error('premise: the fixture pane is not ours to the engine: ' + JSON.stringify(g));
    assert.deepEqual(g, [{ ...U, agents: ['ann'] }]);
    pid = '200'; t += 1000;   // restarted
    assert.deepEqual(look(), [], 'the restarted agent still shows the old process\'s line');
    await tick();
    assert.deepEqual(reads, ['100', '200'], 'the new pid was read at once, not after the TTL');
    pid = '300'; t += 1000;   // and again, before 200's read lands
    look(); await tick();
    assert.deepEqual(reads, ['100', '200', '300'], 'the new pid waited for the old pid\'s read');
    release.get('200')(); await tick();
    assert.deepEqual(look(), [], 'a read that landed for pid 200 was shown for pid 300');
    // The warm pid can be minutes old. A pid whose process is gone is unread, so the line goes at once.
    pid = '400'; t += 1000; look(); await tick();
    assert.deepEqual(look(), [{ ...U, agents: ['ann'] }], 'premise: pid 400 reads behind');
    dead.add('400'); t += 1000;
    assert.deepEqual(look(), [], 'a dead pid kept its line');
    pid = null; t += 1000;
    assert.deepEqual(look(), [], 'an unread pid says nothing');
  } finally { st.setClientUpdateSeamsForTests(null); }
});

test('off macOS nothing is read, and warmPaneLeaderPid takes the login read\'s pid', async () => {
  const reads = [];
  st.setClientUpdateSeamsForTests({ platform: 'linux', pidOf: () => '100', read: async (p) => { reads.push(p); return U; } });
  try { assert.deepEqual(st.computeClientUpdates([pane('bob')], 1e12, {}), []); await tick(); } finally { st.setClientUpdateSeamsForTests(null); }
  assert.deepEqual(reads, [], 'off macOS a process was read');
  const warm = st.paneCcdWarmForTests();
  warm.set('zz:0.0', { at: 0, asking: false, have: true, got: { ccd: null, pid: '4321' }, gen: 0, seen: Date.now() });
  warm.set('zy:0.0', { at: 0, asking: false, have: true, got: { ccd: undefined, pid: null }, gen: 0, seen: Date.now() });
  try {
    assert.equal(st.warmPaneLeaderPid('zz:0.0'), '4321');
    assert.equal(st.warmPaneLeaderPid('zy:0.0'), null, 'no pid read');
    assert.equal(st.warmPaneLeaderPid('none:0.0'), null, 'never read');
  } finally { warm.delete('zz:0.0'); warm.delete('zy:0.0'); }
});

test('a reading is read again after the TTL, and the real liveness check reads this process as alive and a free pid as gone', async () => {
  let n = 0;
  st.setClientUpdateSeamsForTests({ platform: 'darwin', alive: () => true, pidOf: () => '100', read: async () => { n += 1; return U; } });
  try {
    let t = 2e12;
    st.computeClientUpdates([pane('cat')], t, {}); await tick();
    assert.equal(n, 1, 'premise: one read');
    t += 60 * 1000; st.computeClientUpdates([pane('cat')], t, {}); await tick();
    assert.equal(n, 1, 'read again inside the TTL');
    t += 10 * 60 * 1000; st.computeClientUpdates([pane('cat')], t, {}); await tick();
    assert.equal(n, 2, 'not read again after the TTL');
  } finally { st.setClientUpdateSeamsForTests(null); }
  // The real check, through a seam that leaves alive unset.
  const seen = [];
  st.setClientUpdateSeamsForTests({ platform: 'darwin', pidOf: (t) => (t.startsWith('me') ? String(process.pid) : '99999999'), read: async (p) => { seen.push(p); return null; } });
  try { st.computeClientUpdates([pane('me'), pane('gone')], 3e12, {}); await tick(); } finally { st.setClientUpdateSeamsForTests(null); }
  assert.deepEqual(seen, [String(process.pid)], 'this process read as gone, or a free pid read as alive');
  // A process this user may not signal (EPERM: pid 1, launchd) is alive too.
  const seen1 = [];
  st.setClientUpdateSeamsForTests({ platform: 'darwin', pidOf: () => '1', read: async (p) => { seen1.push(p); return null; } });
  try { st.computeClientUpdates([pane('initp')], 4e12, {}); await tick(); } finally { st.setClientUpdateSeamsForTests(null); }
  if (process.getuid && process.getuid() !== 0) assert.deepEqual(seen1, ['1'], 'an EPERM pid read as gone');
});

test('on the held snapshot path (a board nobody has open in a browser), the login read\'s pid reaches the update read', { skip: require('../test-support/skip-on-win32').skipOnWin32('a #!/bin/sh fake tmux; nothing is read off macOS anyway') }, async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { line } = require('../test-support/fleet');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clientupdate-held-'));
  const bin = path.join(dir, 'tmux');
  /* One fake tmux, the pid answer varied: a pid, or a failed read. It always lists the pane, so a read really runs. */
  const fakeTmux = (pidCase) => fs.writeFileSync(bin, `#!/bin/sh
case "$*" in
  *pane_pid*) ${pidCase} ;;
esac
for a in "$@"; do
  case "$a" in
    list-panes) printf '%s\\n' '${line({ session: 'held-discord' })}'; exit 0 ;;
    list-sessions) printf 'held-discord\\t1700000000\\n'; exit 0 ;;
    capture-pane) printf 'idle\\n'; exit 0 ;;
  esac
done
exit 0
`, { mode: 0o755 });
  fakeTmux(`printf '%s\\n' '${process.pid}'; exit 0`);
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  const realNow = Date.now;
  let t = realNow() + 12 * 60 * 60 * 1000;   // past anything an earlier test cached
  Date.now = () => t;
  const reads = [];
  st.setClientUpdateSeamsForTests({ platform: 'darwin', read: async (p) => { reads.push(p); return U; } });   // pid source and liveness left real
  try {
    st.snapshot();                              // the held path: the login read runs here, synchronously
    const have = [...st.paneCcdWarmForTests().values()].some((e) => e.got && e.got.pid === String(process.pid));
    assert.ok(have, 'the held path\'s login read was not kept, so the update notice has no pid on a board with no page open');
    t += 1000;
    st.snapshot();
    await tick();
    assert.deepEqual(reads, [String(process.pid)], 'the real pid source did not hand the login read\'s pid to the update read');
    t += 1000;
    const again = st.snapshot();
    assert.ok((again.clientUpdates || []).some((g) => g.running === U.running), 'the notice did not reach the snapshot: ' + JSON.stringify(again.clientUpdates));
    // A held read that FAILS (tmux answers no pid) does not replace the good reading the login notice uses.
    fakeTmux('exit 1');
    const ask = () => require('node:child_process').spawnSync(bin, ['display-message', '-p', '-t', 'x', '#{pane_pid}'], { encoding: 'utf8' });
    assert.equal(ask().status, 1, 'premise: the fake tmux now fails the pid read');
    assert.match(require('node:child_process').spawnSync(bin, ['list-panes'], { encoding: 'utf8' }).stdout, /held-discord/, 'premise: and still lists the pane, so a read runs');
    const before = [...st.paneCcdWarmForTests().entries()].find(([, e]) => e.got && e.got.pid === String(process.pid));
    assert.ok(before, 'premise: the good reading is there');
    t += 6 * 60 * 1000; st.snapshot();
    assert.equal(st.paneCcdWarmForTests().get(before[0]).got.pid, String(process.pid), 'a failed held read replaced the good reading');
    // nor does a half reading: tmux gives a pid, but ps cannot read its environment (a pid that does not exist).
    fakeTmux(`printf '%s\\n' 2147483646; exit 0`);
    t += 6 * 60 * 1000; st.snapshot();
    assert.equal(st.paneCcdWarmForTests().get(before[0]).got.pid, String(process.pid), 'a reading with a pid but no Claude folder replaced the good reading');
    // And an entry with a warm read in flight is left alone (the same object), whatever the held read finds.
    fakeTmux(`printf '%s\\n' 1; exit 0`);
    assert.equal(ask().stdout.trim(), '1', 'premise: the fake tmux now answers pid 1: ' + JSON.stringify(ask()));
    const live = st.paneCcdWarmForTests().get(before[0]); live.asking = true;
    t += 6 * 60 * 1000; st.snapshot();
    assert.equal(st.paneCcdWarmForTests().get(before[0]), live, 'an entry with a read in flight was replaced');
    live.asking = false;
    t += 6 * 60 * 1000; st.snapshot();
    assert.equal(st.paneCcdWarmForTests().get(before[0]).got.pid, '1', 'CONTROL: with nothing in flight a good held read is kept: ' + JSON.stringify(st.paneCcdWarmForTests().get(before[0])));
  } finally {
    Date.now = realNow;
    st.setClientUpdateSeamsForTests(null);
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('at most four reads run at once, the rest start on later snapshots; a read that could not run is asked again after a minute', async () => {
  const release = []; const reads = [];
  st.setClientUpdateSeamsForTests({ platform: 'darwin', alive: () => true, pidOf: (t) => String(1000 + Number(t.split(':')[0].slice(1))),
    read: (p) => { reads.push(p); return new Promise((r) => release.push(() => r(p === '1001' ? undefined : U))); } });
  try {
    const panes = [1, 2, 3, 4, 5, 6].map((i) => pane('a' + i));
    let t = 5e12;
    st.computeClientUpdates(panes, t, {}); await tick();
    assert.equal(reads.length, 4, 'more than four reads started at once');
    release.splice(0).forEach((f) => f()); await tick();
    t += 1000; st.computeClientUpdates(panes, t, {}); await tick();
    assert.equal(reads.length, 6, 'CONTROL: the rest did not start on the next snapshot');
    release.splice(0).forEach((f) => f()); await tick();
    t += 30 * 1000; st.computeClientUpdates(panes, t, {}); await tick();
    assert.equal(reads.length, 6, 'a read was asked again before a minute');
    t += 31 * 1000; const out = st.computeClientUpdates(panes, t, {}); await tick();
    assert.deepEqual(reads.slice(6), ['1001'], 'the unread one was not asked again after a minute, or an answered one was');
    assert.ok(out.length === 1 && !out[0].agents.includes('a1'), 'an unread agent got a line: ' + JSON.stringify(out));
    release.splice(0).forEach((f) => f()); await tick();
    // unread again, it waits twice as long (two minutes), so a process that can never be read stops taking slots.
    t += 61 * 1000; st.computeClientUpdates(panes, t, {}); await tick();
    assert.equal(reads.length, 7, 'an unread-twice process was asked again after one minute');
    t += 60 * 1000; st.computeClientUpdates(panes, t, {}); await tick();
    assert.deepEqual(reads.slice(7), ['1001'], 'CONTROL: it was not asked again after two minutes');
    release.splice(0).forEach((f) => f()); await tick();
  } finally { st.setClientUpdateSeamsForTests(null); }
});

test('a restarted agent\'s new read, started while its old one is still out, counts against the cap of four', async () => {
  const reads = []; const release = [];
  let shifted = false;
  st.setClientUpdateSeamsForTests({ platform: 'darwin', alive: () => true,
    pidOf: (t) => String((shifted && t.startsWith('b1:') ? 5000 : 1000) + Number(t.split(':')[0].slice(1))),
    read: (p) => { reads.push(p); return new Promise((r) => release.push(() => r(U))); } });
  try {
    const panes = [1, 2, 3, 4, 5].map((i) => pane('b' + i));
    let t = 6e12;
    st.computeClientUpdates(panes.slice(0, 3), t, {}); await tick();
    assert.equal(reads.length, 3, 'premise: three reads out');
    shifted = true; t += 1000;
    st.computeClientUpdates(panes.slice(0, 3), t, {}); await tick();
    assert.deepEqual(reads.slice(3), ['5001'], 'premise: the restarted agent\'s new read started beside its old one');
    t += 1000; st.computeClientUpdates(panes, t, {}); await tick();
    assert.equal(reads.length, 4, 'five reads ran at once: the old read still out was not counted');
    release.splice(0).forEach((f) => f()); await tick();
    t += 1000; st.computeClientUpdates(panes, t, {}); await tick();
    assert.equal(reads.length, 6, 'CONTROL: once the reads finished, the two waiting did not start');
    release.splice(0).forEach((f) => f()); await tick();
  } finally { st.setClientUpdateSeamsForTests(null); }
});

test('a pid given to another process between snapshots shows no line (its start time differs); ps that cannot run shows none', async () => {
  let starts = new Map([['1101', 'Fri Dec  4 10:00:00 2026'.replace(/\s+/g, ' ')]]);
  const reads = [];
  st.setClientUpdateSeamsForTests({ platform: 'darwin', alive: () => true, pidOf: () => '1101',
    read: async (p) => { reads.push(p); return { ...U, start: 'Fri Dec 4 10:00:00 2026' }; }, startsNow: () => starts });
  try {
    let t = 7e12;
    st.computeClientUpdates([pane('c1')], t, {}); await tick();
    t += 1000;
    assert.equal(st.computeClientUpdates([pane('c1')], t, {}).length, 1, 'premise: the line shows while the pid is the process that was read');
    starts = new Map([['1101', 'Fri Dec 4 10:07:00 2026']]);   // the agent restarted, and 1101 now belongs to a later process
    t += 1000;
    assert.deepEqual(st.computeClientUpdates([pane('c1')], t, {}), [], 'a reused pid kept the old process\'s line');
    t += 1000; st.computeClientUpdates([pane('c1')], t, {}); await tick();
    assert.equal(reads.length, 2, 'the new owner of the pid was not read on the next snapshot');
    starts = new Map([['1101', 'Fri Dec 4 10:00:00 2026']]);   // (the fake's read answers the first start time)
    t += 1000;
    assert.equal(st.computeClientUpdates([pane('c1')], t, {}).length, 1, 'CONTROL: read again and the same process, the line is back');
    starts = null;   // ps could not run
    t += 1000;
    assert.deepEqual(st.computeClientUpdates([pane('c1')], t, {}), [], 'a line shown with its pid unchecked');
  } finally { st.setClientUpdateSeamsForTests(null); }
});

/* Real links on this host's disk, read through realpath: on Windows that gives back-slashed paths, which the
   macOS-only reader's .../claude/versions/<x.y.z> pattern does not read (and a file link there may need rights). */
test('a line names the version the launcher points at now; a rollback shows none', { skip: process.platform === 'win32' ? 'the reader is macOS-only and its links are read with / paths' : false }, async () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-9977-'));
  const vers = path.join(dir, 'claude', 'versions'); fs.mkdirSync(vers, { recursive: true });
  for (const v of ['2.1.336', '2.1.337', '2.1.338']) fs.writeFileSync(path.join(vers, v), '');
  const launcher = path.join(dir, 'claude-launcher');
  const point = (v) => { fs.rmSync(launcher, { force: true }); fs.symlinkSync(path.join(vers, v), launcher); };
  point('2.1.337');
  const START = 'Fri Dec 4 10:00:00 2026';
  st.setClientUpdateSeamsForTests({ platform: 'darwin', alive: () => true, pidOf: () => '1201',
    read: async () => ({ running: '2.1.336', installed: '2.1.337', launcher, start: START }), startsNow: () => new Map([['1201', START]]) });
  try {
    let t = 8e12;
    st.computeClientUpdates([pane('d1')], t, {}); await tick();
    t += 1000; assert.equal(st.computeClientUpdates([pane('d1')], t, {})[0].installed, '2.1.337', 'premise');
    point('2.1.338');
    t += 1000; assert.equal(st.computeClientUpdates([pane('d1')], t, {})[0].installed, '2.1.338', 'the line named the version installed before');
    point('2.1.336');
    t += 1000; assert.deepEqual(st.computeClientUpdates([pane('d1')], t, {}), [], 'a rollback kept the line');
  } finally { st.setClientUpdateSeamsForTests(null); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the production start-time wiring: a pid given to another process mid-read gives no reading; real ps lists a live pid and not a gone one', { skip: process.platform !== 'darwin' && process.platform !== 'linux' }, async () => {
  const U2 = { running: '2.1.336', installed: '2.1.337', launcher: '/x/claude' };
  let starts = ['S1', 'S1'];
  const deps = { startOf: async () => starts.shift(), readProcess: async () => U2 };
  assert.deepEqual(await st.readWithStart('42', deps), { ...U2, start: 'S1' }, 'CONTROL: the same process before and after');
  starts = ['S1', 'S2'];
  assert.equal(await st.readWithStart('42', deps), undefined, 'a pid that changed process during the read gave a reading');
  starts = [undefined];
  assert.equal(await st.readWithStart('42', deps), undefined, 'an unreadable start time gave a reading');
  // Real ps, against a child this test owns.
  const child = require('node:child_process').spawn('/bin/sleep', ['30'], { stdio: 'ignore' });
  try {
    const m = st.startsOfPids([String(child.pid)], 1e15);
    assert.ok(m && /\d{4}$/.test(m.get(String(child.pid)) || ''), 'ps gave no start time for a live child: ' + JSON.stringify(m && [...m]));
    assert.equal(st.startsOfPids([String(child.pid)], 1e15 + 1000).get(String(child.pid)), m.get(String(child.pid)), 'the 2 s cache');
    child.kill('SIGKILL'); await new Promise((r) => child.once('exit', r));
    const gone = st.startsOfPids([String(child.pid)], 1e15 + 5000);
    assert.ok(gone && !gone.has(String(child.pid)), 'a gone pid still had a start time after the cache window');
    assert.ok(st.startsOfPids([String(child.pid)], 1e15 + 5000, () => ({ ran: false })) === gone, 'CONTROL: inside the window the cache answers (no second ps)');
    const failed = st.startsOfPids(['1'], 2e15, () => ({ ran: false }));
    assert.equal(failed, null, 'ps that could not run read as an answer');
  } finally { try { child.kill('SIGKILL'); } catch { /* gone */ } }
});
