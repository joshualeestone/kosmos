'use strict';
/* kosmos#11388: an agent running on another AI account than its launch file names. The compare (engine/accountdrift.js),
   the status snapshot field (computeAccountDrifts, with seams), the pane read's envSeen, and the page's notice
   (paintAccountDrifts, lifted from web/index.html). */
require('../test-support/tmpscope');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');
process.env.AGENT_WORKFORCE_TMUX_BIN = require('node:path').join(__dirname, '..', 'test-support', 'fake-tmux.sh');   // never this computer's own tmux
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ad = require('./accountdrift');
const st = require('./status');

const HOME = '/Users/someone';
const plist = (v) => '<plist><dict><key>EnvironmentVariables</key><dict>' + (v === undefined ? '' : '<key>CLAUDE_CONFIG_DIR</key><string>' + v + '</string>') + '<key>HOME</key><string>/x</string></dict></dict></plist>';

test('the launch file entry: plist and unit, XML escapes decoded, absent is null', () => {
  assert.equal(ad.launchCcdFromText(plist('/Users/someone/.claude-account-b'), false), '/Users/someone/.claude-account-b');
  assert.equal(ad.launchCcdFromText(plist('/a/b&amp;c&lt;d'), false), '/a/b&c<d');
  assert.equal(ad.launchCcdFromText(plist(undefined), false), null);
  assert.equal(ad.launchCcdFromText('[Service]\nEnvironment="CLAUDE_CONFIG_DIR=/home/s/.claude-x"\nExecStart=/bin/true\n', true), '/home/s/.claude-x');
  assert.equal(ad.launchCcdFromText('[Service]\nExecStart=/bin/true\n', true), null);
});

test('launchCcd: Windows, no job, another runner and an unreadable file say nothing; a Claude job with no entry is unset', () => {
  const job = (runner) => () => ({ job: { runner, configDir: null } });
  assert.equal(ad.launchCcd('ann', { platform: 'win32', readJobVerdict: job('claude'), readText: () => plist('/x') }), null);
  assert.equal(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: () => ({ job: null, absent: true }), readText: () => plist('/x') }), null);
  assert.equal(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: job('codex'), readText: () => plist('/x') }), null);
  assert.equal(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: job('claude'), readText: () => { throw new Error('EACCES'); } }), null);
  assert.deepEqual(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: job('claude'), readText: () => plist(undefined), mtimeOf: () => 5 }), { ccd: null, mtimeMs: 5 });
  assert.deepEqual(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: job(undefined), readText: () => plist('/x'), mtimeOf: () => 5 }), { ccd: '/x', mtimeMs: 5 }, 'a job with no runner is Claude');
  assert.deepEqual(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: job('claude'), readText: () => plist('/x'), mtimeOf: () => { throw new Error('ENOENT'); } }), { ccd: '/x', mtimeMs: null }, 'an unknown change time');
});

test('same account: both unset, or the same folder after ~ and a trailing slash; set against unset differs, even ~/.claude', () => {
  assert.equal(ad.sameAccount(null, null, HOME), true);
  assert.equal(ad.sameAccount('~/.claude-account-b', HOME + '/.claude-account-b/', HOME), true);
  assert.equal(ad.sameAccount('/a/./b', '/a/b', HOME), true);
  assert.equal(ad.sameAccount(HOME + '/.claude', null, HOME), false, 'the #2129 class: set to ~/.claude is not unset');
  assert.equal(ad.sameAccount(null, '~/.claude', HOME), false);
  assert.equal(ad.sameAccount('/a', '/b', HOME), false);
});

test('driftOf: only a read that saw an environment and a launch file that was read; the pair when they differ', () => {
  const L = { ccd: '/acct/b' };
  assert.equal(ad.driftOf({ ccd: null, envSeen: false }, L, HOME), null, 'no environment seen is not unset');
  assert.equal(ad.driftOf({ ccd: undefined, envSeen: true }, L, HOME), null);
  assert.equal(ad.driftOf({ ccd: '/acct/b', envSeen: true }, null, HOME), null, 'an unread launch file');
  assert.equal(ad.driftOf({ ccd: '/acct/b/', envSeen: true }, L, HOME), null, 'the same folder');
  assert.deepEqual(ad.driftOf({ ccd: null, envSeen: true }, L, HOME), { running: null, launched: '/acct/b' });
  assert.deepEqual(ad.driftOf({ ccd: '/acct/c', envSeen: true }, { ccd: null }, HOME), { running: '/acct/c', launched: null });
  assert.equal(ad.driftOf({ ccd: '/Users/A', envSeen: true }, { ccd: '/Users/A B/.claude-x' }, HOME), null, 'ps cannot show a value with a space whole');
  assert.equal(ad.driftOf({ ccd: null, envSeen: true }, { ccd: '/a\tb' }, HOME), null);
  assert.equal(ad.driftOf({ ccd: '', envSeen: true }, { ccd: null }, HOME), null, 'an empty value is unset');
  assert.equal(ad.driftOf({ ccd: null, envSeen: true }, { ccd: '' }, HOME), null);
});

test('groupDrifts: one group per pair, agents sorted, stable order', () => {
  const g = ad.groupDrifts([['bo', { running: '/c', launched: '/b' }], ['al', { running: '/c', launched: '/b' }], ['cy', null], ['di', { running: null, launched: '/b' }]]);
  assert.deepEqual(g, [{ running: '/c', launched: '/b', agents: ['al', 'bo'] }, { running: null, launched: '/b', agents: ['di'] }]);
  assert.deepEqual(ad.groupDrifts([]), []);
});

const PS = (cmd, env) => '  PID   TT  STAT      TIME COMMAND\n  123 s000  S+     0:01.00 ' + cmd + (env ? ' ' + env : '') + '\n';
test('the pane read speaks for the agent only with an environment shown (HOME=) and a leader that is not a shell', () => {
  assert.equal(st.envSeenInPs(PS('claude --model x', 'HOME=/Users/a PATH=/bin')), true);
  assert.equal(st.envSeenInPs(PS('/opt/homebrew/bin/claude', 'HOME=/Users/a CLAUDE_CONFIG_DIR=/c')), true);
  assert.equal(st.envSeenInPs(PS('-zsh')), false, 'a login shell shows no environment');
  assert.equal(st.envSeenInPs(PS('/bin/zsh', 'HOME=/Users/a PATH=/bin')), false, 'a shell leader\'s environment is the shell\'s');
  assert.equal(st.envSeenInPs(PS('-bash', 'HOME=/Users/a')), false);
  assert.equal(st.envSeenInPs(PS('claude', 'XHOME=/x')), false);
  assert.equal(st.envSeenInPs(''), false);
  // Both pane readers hand on this one parse.
  assert.deepEqual(st.paneReadOfPs(PS('claude', 'HOME=/Users/a CLAUDE_CONFIG_DIR=/acct/c'), '123'), { ccd: '/acct/c', pid: '123', envSeen: true });
  assert.deepEqual(st.paneReadOfPs(PS('claude', 'HOME=/Users/a'), '123'), { ccd: null, pid: '123', envSeen: true });
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  for (const fn of ['function paneCcdRead(', 'async function paneCcdReadAsync(']) {
    const at = src.indexOf(fn);
    assert.ok(at >= 0, fn + ' is gone');
    const next = src.slice(at + fn.length).search(/\n(async )?function /);
    const body = src.slice(at, next < 0 ? undefined : at + fn.length + next);
    assert.match(body, /return paneReadOfPs\(/, fn + ' no longer hands on the shared parse');
  }
});

const settle = () => new Promise((r) => setImmediate(r));
// A difference is judged once its process's start has been read, in the background: look, let that read land, look again.
async function looked(panes, t) { st.computeAccountDrifts(panes, t, {}); await settle(); return st.computeAccountDrifts(panes, t, {}); }
const pane = (name, runner = 'claude') => ({ name, session: name, claim: name, target: name + ':0.0', runner, command: runner });   // claimed by Kosmos, as isNamedOurs reads it

test('the snapshot field: drifted Claude agents grouped with names, emails and folder names; matched, unread, dead and other runners say nothing', async () => {
  const reads = { 'ann:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: '11' }, 'bob:0.0': { ccd: '/acct/b', envSeen: true, readAt: 2e12, pid: '12' },
    'cy:0.0': { ccd: null, envSeen: false, pid: '13' }, 'dee:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: '14' },
    'eve:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: '15' }, 'fay:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: null } };
  const L = { ccd: '/acct/b', mtimeMs: 1 };
  const launches = { ann: L, bob: L, cy: L, dee: L, eve: L, fay: L };
  const launched = [];
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: (t) => reads[t], launch: (n) => { launched.push(n); return launches[n]; },
    alive: (pid) => pid !== '15', startsOf: (ps) => new Map(ps.map((p) => [p, 1000])), displayName: (n) => n.toUpperCase(), emailOf: (c) => (c === '/acct/b' ? 'b@example.com' : null) });
  try {
    const g = await looked([pane('ann'), pane('bob'), pane('cy'), pane('dee', 'codex'), pane('eve'), pane('fay')], 1e12);
    assert.deepEqual(g, [{ agents: ['ann'], names: ['ANN'], running: 'c', launched: 'b', runningEmail: null, launchedEmail: 'b@example.com' }]);
    assert.deepEqual(launched, ['ann', 'bob'], 'a launch file was read for a pane with no environment, a dead or unknown process, or another runner');
    assert.ok(!JSON.stringify(g).includes('/acct'), 'a full path went to the page');
  } finally { st.setAccountDriftSeamsForTests(null); }
  st.setAccountDriftSeamsForTests({ platform: 'win32', read: () => ({ ccd: '/x', envSeen: true, readAt: 2e12, pid: '1' }), alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, 1000])), launch: () => ({ ccd: '/y', mtimeMs: 1 }) });
  try { assert.deepEqual(await looked([pane('ann')], 1e12), [], 'Windows judges nothing'); } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a move is never judged across two processes: the launch file is read again each TTL and when the pid changes, and a process older than the file waits for its restart', async () => {
  let read = { ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '100' }, file = { ccd: '/acct/a', mtimeMs: 1 }, reads = 0;
  // pid 100 started before the new file is written (2e9); 200 and 300 are restarts after it.
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => read, alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, p === '100' ? 1e9 : 3e9])), launch: () => { reads++; return file; }, emailOf: () => null, displayName: (n) => n });
  try {
    const look = (t) => looked([pane('ann')], t);
    assert.deepEqual(await look(1e12), [], 'same account');
    assert.deepEqual(await look(1e12 + 1000), [], 'same account');
    assert.equal(reads, 1, 'the launch file was read again inside a TTL');
    file = { ccd: '/acct/b', mtimeMs: 2e9 };   // the move writes the new launch file after the process started; it still runs on a
    assert.deepEqual(await look(1e12 + 10 * 60 * 1000), [], 'the old process was judged against the new launch file');
    assert.equal(reads, 2, 'the launch file was not read again after a TTL');
    read = { ccd: '/acct/b', envSeen: true, readAt: 2e12, pid: '200' };   // restarted on b
    assert.deepEqual(await look(1e12 + 11 * 60 * 1000), [], 'the new process was judged against the old launch file');
    assert.equal(reads, 3);
    read = { ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '300' };   // CONTROL: a process on a that its launch file does not name
    assert.deepEqual(await look(1e12 + 12 * 60 * 1000), [{ agents: ['ann'], names: ['ann'], running: 'a', launched: 'b', runningEmail: null, launchedEmail: null }]);
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a standing notice reads each email and name once a login TTL, and the home folder is never named', async () => {
  const calls = { e: 0, n: 0 };
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: HOME, envSeen: true, readAt: 2e12, pid: '7' }), alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, 1000])),
    launch: () => ({ ccd: null, mtimeMs: 1 }), emailOf: () => { calls.e++; return null; }, displayName: (n) => { calls.n++; return n; } });
  try {
    const g1 = await looked([pane('ann')], 1e12);
    await looked([pane('ann')], 1e12 + 1000);
    assert.deepEqual(calls, { e: 2, n: 1 }, 'emails or names were read again within the TTL');
    await looked([pane('ann')], 1e12 + 6 * 60 * 1000);
    assert.deepEqual(calls, { e: 4, n: 2 }, 'they were never read again after the TTL');
    assert.deepEqual(g1, [{ agents: ['ann'], names: ['ann'], running: '', launched: null, runningEmail: null, launchedEmail: null }]);
    assert.ok(!JSON.stringify(g1).includes('someone'), 'the home folder\'s name went to the page');
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a process started before its launch file last changed is a restart still to come: after a board restart too; the shared second counts', async () => {
  let start = 5000, file = { ccd: '/acct/b', mtimeMs: 9000 }, asks = [];
  const seams = (extra = {}) => ({ platform: 'darwin', home: HOME, read: (t) => ({ ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: t === 'ann:0.0' ? '42' : '43' }), alive: () => true,
    startsOf: (ps) => { asks.push(ps.slice()); return new Map(ps.map((p) => [p, start])); }, launch: () => file, emailOf: () => null, displayName: (n) => n, ...extra });
  const look = (t = 1e12, panes = [pane('ann')]) => looked(panes, t);
  const drift = [{ agents: ['ann'], names: ['ann'], running: 'a', launched: 'b', runningEmail: null, launchedEmail: null }];
  try {
    // A fresh board (nothing cached) meets an agent that predates its moved launch file.
    st.setAccountDriftSeamsForTests(seams());
    assert.deepEqual(await look(), [], 'a process older than its launch file was called a wrong account');
    start = 7100;   // ps gives whole seconds (and Linux can be a second off): 7.1 can be a start after a file written at 8.9
    file = { ccd: '/acct/b', mtimeMs: 8900 };
    st.setAccountDriftSeamsForTests(seams());
    asks = [];
    assert.deepEqual(await look(), drift, 'a restart within the slack of the file was silenced');
    await look();
    assert.deepEqual(asks, [['42']], 'the start of one process was read more than once');
    start = 6800;   // CONTROL: past the slack, the file is newer than the process
    st.setAccountDriftSeamsForTests(seams());
    assert.deepEqual(await look(), [], 'a process started well before its file was judged');
    // Several differing agents: one ps for all of them.
    start = 9500;
    st.setAccountDriftSeamsForTests(seams());
    asks = [];
    assert.equal((await look(1e12, [pane('ann'), pane('bob')])).length, 1);
    assert.deepEqual(asks, [['42', '43']], 'the starts were not read in one ps');
    // An unknown start says nothing, and is asked again after a login TTL, not on every poll.
    st.setAccountDriftSeamsForTests(seams({ startsOf: (ps) => { asks.push(ps.slice()); return new Map(); } }));
    asks = [];
    assert.deepEqual(await look(1e12), [], 'an unknown start was judged');
    await look(1e12 + 60 * 1000);
    assert.equal(asks.length, 1, 'an unknown start was asked again within the TTL');
    await look(1e12 + 6 * 60 * 1000);
    assert.equal(asks.length, 2, 'an unknown start was never asked again');
    st.setAccountDriftSeamsForTests(seams({ launch: () => ({ ccd: '/acct/b', mtimeMs: null }) }));
    assert.deepEqual(await look(), [], 'an unknown change time was judged');
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a reading taken before its process started is an earlier process with the same pid, and says nothing', async () => {
  let readAt = 2e12;
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/acct/a', envSeen: true, readAt, pid: '42' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1.5e12])), launch: () => ({ ccd: '/acct/b', mtimeMs: 1 }), emailOf: () => null, displayName: (n) => n });
  try {
    assert.equal((await looked([pane('ann')], 3e12)).length, 1, 'premise: a reading after the start is judged');
    readAt = 1e12;   // the reading predates this process
    assert.deepEqual(await looked([pane('ann')], 3e12), [], 'a reused pid paired an old reading with a new process');
    readAt = null;
    assert.deepEqual(await looked([pane('ann')], 3e12), [], 'an unknown reading time was judged');
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('an email is read from the folder the compare used: a leading ~ expanded, the default account as null', async () => {
  const asked = [];
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '~/.claude-x', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: null, mtimeMs: 1 }), displayName: (n) => n,
    emailOf: (c) => { asked.push(c); return null; } });
  try {
    await looked([pane('ann')], 1e12);
    assert.deepEqual(asked.sort(), [HOME + '/.claude-x', null].sort());
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('the production read goes through the warm map and carries when its reading was taken', async () => {
  const warm = st.paneCcdWarmForTests();
  const now = Date.now();
  const gen = require('./loginexpiry').loginGeneration();
  const whole = { ccd: '/acct/a', pid: '42', envSeen: true };
  // A failed read since (ccd unknown) is what the login notice holds; the account notice keeps the last whole one.
  const put = (wholeAt) => warm.set('wz:0.0', { at: now, asking: false, have: true, got: { ccd: undefined, pid: null }, gen, seen: now, whole, wholeAt });
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, now - 60000])),
    launch: () => ({ ccd: '/acct/b', mtimeMs: 1 }), emailOf: () => null, displayName: (n) => n });
  try {
    put(now - 1000);
    assert.equal((await looked([pane('wz')], now)).length, 1, 'a held reading through the warm map was not judged');
    put(undefined);
    assert.deepEqual(await looked([pane('wz')], now), [], 'a reading with no time was judged');
    // It only looks: a pane the login notice holds no reading for gets no entry, no read and no reset from here.
    await looked([pane('wy')], now);
    assert.equal(warm.has('wy:0.0'), false, 'the account notice started a read of its own');
  } finally { st.setAccountDriftSeamsForTests(null); warm.delete('wz:0.0'); }
});

test('the held path writes the whole reading the notice reads: a shell leader writes none, a failed read keeps it', async () => {
  const warm = st.paneCcdWarmForTests();
  const now = Date.now();
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, now - 60000])),
    launch: () => ({ ccd: '/acct/b', mtimeMs: 1 }), emailOf: () => null, displayName: (n) => n });
  try {
    // CONTROL first: a shell leader's environment is not the agent's, so its reading is written but never judged.
    st.notePaneReadForTests('wv:0.0', st.paneReadOfPs(PS('-zsh', 'HOME=/Users/a CLAUDE_CONFIG_DIR=/acct/a'), '43'), now - 1000);
    assert.deepEqual(await looked([pane('wv')], now), [], 'a shell leader was judged as the agent');
    st.notePaneReadForTests('wx:0.0', st.paneReadOfPs(PS('claude', 'HOME=/Users/a CLAUDE_CONFIG_DIR=/acct/a'), '42'), now - 1000);
    assert.equal((await looked([pane('wx')], now)).length, 1, 'the reading notePaneRead wrote was not judged');
    // A failed read since (ps refused: paneCcdRead's answer) writes nothing over it, so the notice stands.
    st.notePaneReadForTests('wx:0.0', { ccd: undefined, pid: '42' }, now);
    assert.equal((await looked([pane('wx')], now)).length, 1, 'a failed read took the whole reading away');
  } finally { st.setAccountDriftSeamsForTests(null); warm.delete('wv:0.0'); warm.delete('wx:0.0'); }
});

test('the start is read in the background: the first look says nothing and does not wait, the next one judges', async () => {
  let landed = false, asks = 0;
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => { asks++; return new Promise((r) => setImmediate(() => { landed = true; r(new Map(ps.map((p) => [p, 1e9]))); })); },
    launch: () => ({ ccd: '/acct/b', mtimeMs: 1 }), displayName: (n) => n, emailOf: () => null });
  try {
    assert.deepEqual(st.computeAccountDrifts([pane('ann')], 1e12, {}), [], 'a difference was judged before its start was read');
    assert.equal(landed, false, 'the board waited for the start read');
    st.computeAccountDrifts([pane('ann')], 1e12, {});   // another poll while it runs
    await settle();
    assert.equal(asks, 1, 'a second start read was started while the first ran');
    await settle(); await settle();
    assert.equal(st.computeAccountDrifts([pane('ann')], 1e12, {}).length, 1);
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a fault in the account notice costs the notice, never the snapshot', () => {
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: () => new Map(), launch: () => { throw new Error('boom'); }, displayName: (n) => n, emailOf: () => null });
  try {
    assert.throws(() => st.computeAccountDrifts([pane('ann')], 1e12, {}), /boom/, 'premise: the fault reaches the notice');
    assert.deepEqual(st.safeAccountDrifts([pane('ann')], 1e12), []);
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('two accounts that would read alike are not shown: one email in two spellings, or one folder name with no email', async () => {
  let emails = { r: 'Ann@Example.com', l: 'ann@example.com' }, run = '/a/.claude-x';
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: run, envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: '/b/.claude-x', mtimeMs: 1 }), displayName: (n) => n,
    emailOf: (c) => (c === run ? emails.r : emails.l) });
  try {
    assert.deepEqual(await looked([pane('ann')], 1e12), [], 'one email in two spellings was shown');
    st.setAccountDriftSeamsForTests(null);
    emails = { r: null, l: null };
    st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: run, envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
      startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: '/b/.claude-x', mtimeMs: 1 }), displayName: (n) => n, emailOf: () => null });
    assert.deepEqual(await looked([pane('ann')], 1e12), [], 'two folders named alike, no email, were shown');
    run = '/a/.claude-y';   // CONTROL: names that differ are shown
    assert.equal((await looked([pane('ann')], 1e12 + 1)).length, 1);
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('the root folder is named as itself, not as the home folder', async () => {
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: null, mtimeMs: 1 }), displayName: (n) => n, emailOf: () => null });
  try { assert.equal((await looked([pane('ann')], 1e12))[0].running, '/'); } finally { st.setAccountDriftSeamsForTests(null); }
});

test('two folders signed in to the same email are not called different accounts', async () => {
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: HOME + '/.claude', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: null, mtimeMs: 1 }), displayName: (n) => n,
    emailOf: () => 'same@example.com' });
  try { assert.deepEqual(await looked([pane('ann')], 1e12), [], '~/.claude set against unset, one email, was shown'); } finally { st.setAccountDriftSeamsForTests(null); }
});

test('the start reader pins the locale and time zone, reads every pid in one ps, and keeps only what parses', async () => {
  const calls = [];
  const run = (bin, args, o) => { calls.push({ bin, args, env: o.env }); return { status: 1, stdout: '   42 Thu Dec 17 16:25:22 2026    \n   43 Do. 17 Dez. 16:22:51 2026\n' }; };
  const got = await ad.startsOf(['42', '43', '44', 'x'], { run, exists: (f) => f === '/usr/bin/ps' });
  assert.deepEqual([...got], [['42', Date.UTC(2026, 11, 17, 16, 25, 22)]], 'a C-locale UTC line was misread, or a foreign one kept');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].bin, '/usr/bin/ps', 'the second ps path was not tried');
  assert.deepEqual(calls[0].args, ['-o', 'pid=,lstart=', '-p', '42,43,44']);
  assert.equal(calls[0].env.LC_ALL, 'C');
  assert.equal(calls[0].env.TZ, 'UTC0');
  assert.equal((await ad.startsOf([], { run })).size, 0);
  assert.equal((await ad.startsOf(['1'], { run: () => { throw new Error('boom'); }, exists: () => true })).size, 0);
  // The real ps, on this computer: this process started moments ago.
  if (process.platform !== 'win32') {
    const me = (await ad.startsOf([String(process.pid)])).get(String(process.pid));
    assert.ok(Number.isFinite(me) && Math.abs(Date.now() - me) < 10 * 60 * 1000, 'the real ps start of this process was not read: ' + me);
  }
});

test('a launch file that could not be read is tried again after a login TTL, not on every poll and not never', async () => {
  let got = null, reads = 0;
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '42' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => { reads++; return got; }, emailOf: () => null, displayName: (n) => n });
  try {
    const look = (t) => looked([pane('ann')], t);
    assert.deepEqual(await look(1e12), []);
    got = { ccd: '/acct/b', mtimeMs: 1 };
    assert.deepEqual(await look(1e12 + 60 * 1000), [], 'a failed read was tried again within the TTL');
    assert.equal(reads, 1);
    assert.equal((await look(1e12 + 6 * 60 * 1000)).length, 1, 'a failed read was never tried again');
    assert.equal(reads, 2);
  } finally { st.setAccountDriftSeamsForTests(null); }
});

/* The page's notice, lifted from web/index.html as the page runs it. */
function loadPainter() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const grab = (name) => {
    const at = html.indexOf('function ' + name + '(');
    assert.ok(at >= 0, name + ' is gone from the page');
    let depth = 0, i = html.indexOf('{', at);
    for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) break; }
    return html.slice(at, i + 1);
  };
  const slot = { innerHTML: '', dataset: {} };
  const ctx = { document: { getElementById: (id) => (id === 'acct-drift-slot' ? slot : null) },
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') };
  vm.runInNewContext(grab('acctDriftAccount') + '\n' + grab('paintAccountDrifts') + '\nthis.paint = paintAccountDrifts;', ctx);
  assert.ok(html.includes('<div id="acct-drift-slot"></div>'), 'the slot is gone from the page');
  assert.ok(/paintAccountDrifts\(data\.accountDrifts\)/.test(html), 'the poll no longer paints it');
  return { paint: ctx.paint, slot };
}

test('the notice names the agents and both accounts, by email or the folder name the board sends', () => {
  const { paint, slot } = loadPainter();
  paint([{ agents: ['ann'], names: ['Ann'], running: '.claude-account-c', launched: null, runningEmail: null, launchedEmail: 'a@example.com' }]);
  assert.match(slot.innerHTML, /<b>Ann is on a different AI account<\/b>/);
  assert.match(slot.innerHTML, /<small>Running on the account in \.claude-account-c instead of a@example\.com\.<\/small>/);
  paint([{ agents: ['ann'], names: ['Ann'], running: '', launched: 'b', runningEmail: null, launchedEmail: null }]);
  assert.match(slot.innerHTML, /Running on the account in your home folder instead of the account in b\./);
  paint([{ agents: ['ann', 'bob'], names: ['Ann', 'Bob'], running: null, launched: 'b', runningEmail: null, launchedEmail: null }]);
  assert.match(slot.innerHTML, /<b>2 agents are on a different AI account<\/b>/);
  assert.match(slot.innerHTML, /Ann, Bob: running on the default account instead of the account in b\./);
  paint([{ agents: ['x<y'], names: ['<b>'], running: null, launched: 'a', runningEmail: null, launchedEmail: null }]);
  assert.ok(slot.innerHTML.includes('&lt;b&gt; is on') && !/<b><b>/.test(slot.innerHTML), 'a name was not escaped');
  paint([]);
  assert.equal(slot.innerHTML, '', 'an empty list did not clear it');
  paint(undefined);
  assert.equal(slot.innerHTML, '');
});
