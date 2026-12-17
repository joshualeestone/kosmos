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

const pane = (name, runner = 'claude') => ({ name, session: name, claim: name, target: name + ':0.0', runner, command: runner });   // claimed by Kosmos, as isNamedOurs reads it

test('the snapshot field: drifted Claude agents grouped with names, emails and folder names; matched, unread, dead and other runners say nothing', () => {
  const reads = { 'ann:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: '11' }, 'bob:0.0': { ccd: '/acct/b', envSeen: true, readAt: 2e12, pid: '12' },
    'cy:0.0': { ccd: null, envSeen: false, pid: '13' }, 'dee:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: '14' },
    'eve:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: '15' }, 'fay:0.0': { ccd: '/acct/c', envSeen: true, readAt: 2e12, pid: null } };
  const L = { ccd: '/acct/b', mtimeMs: 1 };
  const launches = { ann: L, bob: L, cy: L, dee: L, eve: L, fay: L };
  const launched = [];
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: (t) => reads[t], launch: (n) => { launched.push(n); return launches[n]; },
    alive: (pid) => pid !== '15', startsOf: (ps) => new Map(ps.map((p) => [p, 1000])), displayName: (n) => n.toUpperCase(), emailOf: (c) => (c === '/acct/b' ? 'b@example.com' : null) });
  try {
    const g = st.computeAccountDrifts([pane('ann'), pane('bob'), pane('cy'), pane('dee', 'codex'), pane('eve'), pane('fay')], 1e12, {});
    assert.deepEqual(g, [{ agents: ['ann'], names: ['ANN'], running: 'c', launched: 'b', runningEmail: null, launchedEmail: 'b@example.com' }]);
    assert.deepEqual(launched, ['ann', 'bob'], 'a launch file was read for a pane with no environment, a dead or unknown process, or another runner');
    assert.ok(!JSON.stringify(g).includes('/acct'), 'a full path went to the page');
  } finally { st.setAccountDriftSeamsForTests(null); }
  st.setAccountDriftSeamsForTests({ platform: 'win32', read: () => ({ ccd: '/x', envSeen: true, readAt: 2e12, pid: '1' }), alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, 1000])), launch: () => ({ ccd: '/y', mtimeMs: 1 }) });
  try { assert.deepEqual(st.computeAccountDrifts([pane('ann')], 1e12, {}), [], 'Windows judges nothing'); } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a move is never judged across two processes: the launch file is read once per process, again when the pid changes', () => {
  let read = { ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '100' }, file = { ccd: '/acct/a', mtimeMs: 1 }, reads = 0;
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => read, alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => { reads++; return file; }, emailOf: () => null, displayName: (n) => n });
  try {
    const look = (t) => st.computeAccountDrifts([pane('ann')], t, {});
    assert.deepEqual(look(1e12), [], 'same account');
    file = { ccd: '/acct/b', mtimeMs: 2 };   // the move writes the new launch file; the old process still runs on a
    assert.deepEqual(look(1e12 + 10 * 60 * 1000), [], 'the old process was judged against the new launch file');
    assert.equal(reads, 1, 'the launch file was read again for the same process');
    read = { ccd: '/acct/b', envSeen: true, readAt: 2e12, pid: '200' };   // restarted on b
    assert.deepEqual(look(1e12 + 11 * 60 * 1000), [], 'the new process was judged against the old launch file');
    assert.equal(reads, 2);
    read = { ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '300' };   // CONTROL: a process on a that its launch file does not name
    assert.deepEqual(look(1e12 + 12 * 60 * 1000), [{ agents: ['ann'], names: ['ann'], running: 'a', launched: 'b', runningEmail: null, launchedEmail: null }]);
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a standing notice reads each email and name once a login TTL, and the home folder is never named', () => {
  const calls = { e: 0, n: 0 };
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: HOME, envSeen: true, readAt: 2e12, pid: '7' }), alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, 1000])),
    launch: () => ({ ccd: null, mtimeMs: 1 }), emailOf: () => { calls.e++; return null; }, displayName: (n) => { calls.n++; return n; } });
  try {
    const g1 = st.computeAccountDrifts([pane('ann')], 1e12, {});
    st.computeAccountDrifts([pane('ann')], 1e12 + 1000, {});
    assert.deepEqual(calls, { e: 2, n: 1 }, 'emails or names were read again within the TTL');
    st.computeAccountDrifts([pane('ann')], 1e12 + 6 * 60 * 1000, {});
    assert.deepEqual(calls, { e: 4, n: 2 }, 'they were never read again after the TTL');
    assert.deepEqual(g1, [{ agents: ['ann'], names: ['ann'], running: '', launched: null, runningEmail: null, launchedEmail: null }]);
    assert.ok(!JSON.stringify(g1).includes('someone'), 'the home folder\'s name went to the page');
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a process started before its launch file last changed is a restart still to come: after a board restart too; the shared second counts', () => {
  let start = 5000, file = { ccd: '/acct/b', mtimeMs: 9000 }, asks = [];
  const seams = (extra = {}) => ({ platform: 'darwin', home: HOME, read: (t) => ({ ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: t === 'ann:0.0' ? '42' : '43' }), alive: () => true,
    startsOf: (ps) => { asks.push(ps.slice()); return new Map(ps.map((p) => [p, start])); }, launch: () => file, emailOf: () => null, displayName: (n) => n, ...extra });
  const look = (t = 1e12, panes = [pane('ann')]) => st.computeAccountDrifts(panes, t, {});
  const drift = [{ agents: ['ann'], names: ['ann'], running: 'a', launched: 'b', runningEmail: null, launchedEmail: null }];
  try {
    // A fresh board (nothing cached) meets an agent that predates its moved launch file.
    st.setAccountDriftSeamsForTests(seams());
    assert.deepEqual(look(), [], 'a process older than its launch file was called a wrong account');
    start = 7100;   // ps gives whole seconds (and Linux can be a second off): 7.1 can be a start after a file written at 8.9
    file = { ccd: '/acct/b', mtimeMs: 8900 };
    st.setAccountDriftSeamsForTests(seams());
    asks = [];
    assert.deepEqual(look(), drift, 'a restart within the slack of the file was silenced');
    look();
    assert.deepEqual(asks, [['42']], 'the start of one process was read more than once');
    start = 6800;   // CONTROL: past the slack, the file is newer than the process
    st.setAccountDriftSeamsForTests(seams());
    assert.deepEqual(look(), [], 'a process started well before its file was judged');
    // Several differing agents: one ps for all of them.
    start = 9500;
    st.setAccountDriftSeamsForTests(seams());
    asks = [];
    assert.equal(look(1e12, [pane('ann'), pane('bob')]).length, 1);
    assert.deepEqual(asks, [['42', '43']], 'the starts were not read in one ps');
    // An unknown start says nothing, and is asked again after a login TTL, not on every poll.
    st.setAccountDriftSeamsForTests(seams({ startsOf: (ps) => { asks.push(ps.slice()); return new Map(); } }));
    asks = [];
    assert.deepEqual(look(1e12), [], 'an unknown start was judged');
    look(1e12 + 60 * 1000);
    assert.equal(asks.length, 1, 'an unknown start was asked again within the TTL');
    look(1e12 + 6 * 60 * 1000);
    assert.equal(asks.length, 2, 'an unknown start was never asked again');
    st.setAccountDriftSeamsForTests(seams({ launch: () => ({ ccd: '/acct/b', mtimeMs: null }) }));
    assert.deepEqual(look(), [], 'an unknown change time was judged');
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('a reading taken before its process started is an earlier process with the same pid, and says nothing', () => {
  let readAt = 2e12;
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/acct/a', envSeen: true, readAt, pid: '42' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1.5e12])), launch: () => ({ ccd: '/acct/b', mtimeMs: 1 }), emailOf: () => null, displayName: (n) => n });
  try {
    assert.equal(st.computeAccountDrifts([pane('ann')], 3e12, {}).length, 1, 'premise: a reading after the start is judged');
    readAt = 1e12;   // the reading predates this process
    assert.deepEqual(st.computeAccountDrifts([pane('ann')], 3e12, {}), [], 'a reused pid paired an old reading with a new process');
    readAt = null;
    assert.deepEqual(st.computeAccountDrifts([pane('ann')], 3e12, {}), [], 'an unknown reading time was judged');
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('an email is read from the folder the compare used: a leading ~ expanded, the default account as null', () => {
  const asked = [];
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '~/.claude-x', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: null, mtimeMs: 1 }), displayName: (n) => n,
    emailOf: (c) => { asked.push(c); return null; } });
  try {
    st.computeAccountDrifts([pane('ann')], 1e12, {});
    assert.deepEqual(asked.sort(), [HOME + '/.claude-x', null].sort());
  } finally { st.setAccountDriftSeamsForTests(null); }
});

test('the production read goes through the warm map and carries when its reading was taken', () => {
  const warm = st.paneCcdWarmForTests();
  const now = Date.now();
  const gen = require('./loginexpiry').loginGeneration();
  const put = (gotAt) => warm.set('wz:0.0', { at: now, gotAt, asking: false, have: true, got: { ccd: '/acct/a', pid: '42', envSeen: true }, gen, seen: now });
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, alive: () => true, startsOf: (ps) => new Map(ps.map((p) => [p, now - 60000])),
    launch: () => ({ ccd: '/acct/b', mtimeMs: 1 }), emailOf: () => null, displayName: (n) => n });
  try {
    put(now - 1000);
    assert.equal(st.computeAccountDrifts([pane('wz')], now, {}).length, 1, 'a held reading through the warm map was not judged');
    put(undefined);
    assert.deepEqual(st.computeAccountDrifts([pane('wz')], now, {}), [], 'a reading with no time was judged');
  } finally { st.setAccountDriftSeamsForTests(null); warm.delete('wz:0.0'); }
});

test('the root folder is named as itself, not as the home folder', () => {
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: null, mtimeMs: 1 }), displayName: (n) => n, emailOf: () => null });
  try { assert.equal(st.computeAccountDrifts([pane('ann')], 1e12, {})[0].running, '/'); } finally { st.setAccountDriftSeamsForTests(null); }
});

test('two folders signed in to the same email are not called different accounts', () => {
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: HOME + '/.claude', envSeen: true, readAt: 2e12, pid: '9' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => ({ ccd: null, mtimeMs: 1 }), displayName: (n) => n,
    emailOf: () => 'same@example.com' });
  try { assert.deepEqual(st.computeAccountDrifts([pane('ann')], 1e12, {}), [], '~/.claude set against unset, one email, was shown'); } finally { st.setAccountDriftSeamsForTests(null); }
});

test('the start reader pins the locale and time zone, reads every pid in one ps, and keeps only what parses', () => {
  const calls = [];
  const run = (bin, args, o) => { calls.push({ bin, args, env: o.env }); return { status: 1, stdout: '   42 Thu Dec 17 16:25:22 2026    \n   43 Do. 17 Dez. 16:22:51 2026\n' }; };
  const got = ad.startsOf(['42', '43', '44', 'x'], { run, exists: (f) => f === '/usr/bin/ps' });
  assert.deepEqual([...got], [['42', Date.UTC(2026, 11, 17, 16, 25, 22)]], 'a C-locale UTC line was misread, or a foreign one kept');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].bin, '/usr/bin/ps', 'the second ps path was not tried');
  assert.deepEqual(calls[0].args, ['-o', 'pid=,lstart=', '-p', '42,43,44']);
  assert.equal(calls[0].env.LC_ALL, 'C');
  assert.equal(calls[0].env.TZ, 'UTC0');
  assert.equal(ad.startsOf([], { run }).size, 0);
  assert.equal(ad.startsOf(['1'], { run: () => { throw new Error('boom'); }, exists: () => true }).size, 0);
  // The real ps, on this computer: this process started moments ago.
  if (process.platform !== 'win32') {
    const me = ad.startsOf([String(process.pid)]).get(String(process.pid));
    assert.ok(Number.isFinite(me) && Math.abs(Date.now() - me) < 10 * 60 * 1000, 'the real ps start of this process was not read: ' + me);
  }
});

test('a launch file that could not be read is tried again after a login TTL, not on every poll and not never', () => {
  let got = null, reads = 0;
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: () => ({ ccd: '/acct/a', envSeen: true, readAt: 2e12, pid: '42' }), alive: () => true,
    startsOf: (ps) => new Map(ps.map((p) => [p, 1e9])), launch: () => { reads++; return got; }, emailOf: () => null, displayName: (n) => n });
  try {
    const look = (t) => st.computeAccountDrifts([pane('ann')], t, {});
    assert.deepEqual(look(1e12), []);
    got = { ccd: '/acct/b', mtimeMs: 1 };
    assert.deepEqual(look(1e12 + 60 * 1000), [], 'a failed read was tried again within the TTL');
    assert.equal(reads, 1);
    assert.equal(look(1e12 + 6 * 60 * 1000).length, 1, 'a failed read was never tried again');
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
  assert.match(slot.innerHTML, /<small>Running on the account in \.claude-account-c, started on a@example\.com\.<\/small>/);
  paint([{ agents: ['ann'], names: ['Ann'], running: '', launched: 'b', runningEmail: null, launchedEmail: null }]);
  assert.match(slot.innerHTML, /Running on the account in your home folder, started on the account in b\./);
  paint([{ agents: ['ann', 'bob'], names: ['Ann', 'Bob'], running: null, launched: 'b', runningEmail: null, launchedEmail: null }]);
  assert.match(slot.innerHTML, /<b>2 agents are on a different AI account<\/b>/);
  assert.match(slot.innerHTML, /Ann, Bob: running on the default account, started on the account in b\./);
  paint([{ agents: ['x<y'], names: ['<b>'], running: null, launched: 'a', runningEmail: null, launchedEmail: null }]);
  assert.ok(slot.innerHTML.includes('&lt;b&gt; is on') && !/<b><b>/.test(slot.innerHTML), 'a name was not escaped');
  paint([]);
  assert.equal(slot.innerHTML, '', 'an empty list did not clear it');
  paint(undefined);
  assert.equal(slot.innerHTML, '');
});
