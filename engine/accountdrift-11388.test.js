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
  assert.deepEqual(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: job('claude'), readText: () => plist(undefined) }), { ccd: null });
  assert.deepEqual(ad.launchCcd('ann', { platform: 'darwin', readJobVerdict: job(undefined), readText: () => plist('/x') }), { ccd: '/x' }, 'a job with no runner is Claude');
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
});

test('groupDrifts: one group per pair, agents sorted, stable order', () => {
  const g = ad.groupDrifts([['bo', { running: '/c', launched: '/b' }], ['al', { running: '/c', launched: '/b' }], ['cy', null], ['di', { running: null, launched: '/b' }]]);
  assert.deepEqual(g, [{ running: '/c', launched: '/b', agents: ['al', 'bo'] }, { running: null, launched: '/b', agents: ['di'] }]);
  assert.deepEqual(ad.groupDrifts([]), []);
});

test('the pane read says whether it saw an environment at all (a HOME= entry)', () => {
  assert.equal(st.envSeenInPs('123 s000 S+ 0:01.00 claude --x HOME=/Users/a PATH=/bin'), true);
  assert.equal(st.envSeenInPs('123 s000 Ss 0:00.01 -zsh'), false, 'a shell shows no environment on macOS');
  assert.equal(st.envSeenInPs('claude XHOME=/x'), false);
});

const pane = (name, runner = 'claude') => ({ name, session: name, claim: name, target: name + ':0.0', runner, command: runner });   // claimed by Kosmos, as isNamedOurs reads it

test('the snapshot field: drifted Claude agents grouped with their names and emails; matched, unread and other runners say nothing', () => {
  const reads = { 'ann:0.0': { ccd: '/acct/c', envSeen: true }, 'bob:0.0': { ccd: '/acct/b', envSeen: true }, 'cy:0.0': { ccd: null, envSeen: false }, 'dee:0.0': { ccd: '/acct/c', envSeen: true } };
  const launches = { ann: { ccd: '/acct/b' }, bob: { ccd: '/acct/b' }, cy: { ccd: '/acct/b' }, dee: { ccd: '/acct/b' } };
  const launched = [];
  st.setAccountDriftSeamsForTests({ platform: 'darwin', home: HOME, read: (t) => reads[t], launch: (n) => { launched.push(n); return launches[n]; },
    displayName: (n) => n.toUpperCase(), emailOf: (c) => (c === '/acct/b' ? 'b@example.com' : null) });
  try {
    const g = st.computeAccountDrifts([pane('ann'), pane('bob'), pane('cy'), pane('dee', 'codex')], 1e12, {});
    assert.deepEqual(g, [{ running: '/acct/c', launched: '/acct/b', agents: ['ann'], names: ['ANN'], runningEmail: null, launchedEmail: 'b@example.com' }]);
    assert.deepEqual(launched, ['ann', 'bob'], 'a launch file was read for a pane with no environment seen, or for another runner');
  } finally { st.setAccountDriftSeamsForTests(null); }
  st.setAccountDriftSeamsForTests({ platform: 'win32', read: () => ({ ccd: '/x', envSeen: true }), launch: () => ({ ccd: '/y' }) });
  try { assert.deepEqual(st.computeAccountDrifts([pane('ann')], 1e12, {}), [], 'Windows judges nothing'); } finally { st.setAccountDriftSeamsForTests(null); }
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

test('the notice names the agents and both accounts, by email or the folder\'s last part, never the whole path', () => {
  const { paint, slot } = loadPainter();
  paint([{ agents: ['ann'], names: ['Ann'], running: HOME + '/.claude-account-c', launched: null, runningEmail: null, launchedEmail: 'a@example.com' }]);
  assert.match(slot.innerHTML, /An agent is on a different AI account than Kosmos started it on/);
  assert.match(slot.innerHTML, /Ann: Kosmos started it on a@example\.com, and it is running on the account in \.claude-account-c\./);
  assert.ok(!slot.innerHTML.includes(HOME), 'the home folder\'s path was shown');
  paint([{ agents: ['ann', 'bob'], names: ['Ann', 'Bob'], running: null, launched: '/acct/b', runningEmail: null, launchedEmail: null }]);
  assert.match(slot.innerHTML, /2 agents are on a different AI account than Kosmos started them on/);
  assert.match(slot.innerHTML, /Ann, Bob: Kosmos started them on the account in b, and they are running on the default account\./);
  paint([{ agents: ['x<y'], names: ['<b>'], running: null, launched: '/a', runningEmail: null, launchedEmail: null }]);
  assert.ok(slot.innerHTML.includes('&lt;b&gt;') && !slot.innerHTML.includes('<b>&lt;') && !/<b><b>/.test(slot.innerHTML), 'a name was not escaped');
  paint([]);
  assert.equal(slot.innerHTML, '', 'an empty list did not clear it');
  paint(undefined);
  assert.equal(slot.innerHTML, '');
});
