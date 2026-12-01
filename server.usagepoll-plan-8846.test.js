'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#8846 review 2: the board's usage-poll plan through its REAL wiring (server.js usagePollPlan): the Settings
 * switch it reads, the agents walk, and the sweep's last decision. A sandboxed board with no panes, so every account
 * reads as empty, and the account list is passed in.
 *
 *   node --test server.usagepoll-plan-8846.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-8846plan-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(process.env.AGENT_WORKFORCE_HOME, { recursive: true });
fs.writeFileSync(path.join(SANDBOX, 'panes.txt'), '');

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const server = require('./server');
const setting = require('./engine/autobalance-setting');
test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const list = [{ dir: path.join(SANDBOX, 'home', '.claude-a'), label: 'a', email: 'a@example.test' }, { dir: path.join(SANDBOX, 'home', '.claude-b'), label: 'b', email: 'b@example.test' }];
const run = (last, lastDid = 'recorded') => ({ state: { last, lastDid } });
/* kosmos#9486: the plan walks the agents from the sweeps' shared reading (sweepRoster), which the board fills off its thread;
   in start() the outside-agents read awaits a round just before each timed poll. Here the same: a fresh reading of this
   board as it now stands, before each plan that walks. */
const seed = async () => { server._sweepRosterForTest.reset(); await server._sweepRosterForTest.sweepRosterWait(); };

test('kosmos#8846 review 2: through the board\'s wiring, the Settings switch off asks nothing, and empty accounts wait for a busy one at risk', async () => {
  setting.write({ on: false });
  const off = server._usagePollPlanForTest(list, run({ atRisk: [{ from: list[0].dir }], moves: [], unmeasured: [] }));
  assert.equal(off.off, true, 'the board read its Settings switch as on, or did not read it');
  assert.deepEqual(off.asked, [], 'the switch off still asked about accounts');
  setting.write({ on: true });
  await seed();
  const on = server._usagePollPlanForTest(list, run(null));
  assert.equal(on.off, false, 'CONTROL: the switch on is read');
  assert.deepEqual(on.asked, [], 'an empty account (no panes on this board) was asked with nothing at risk: the walk was not consulted');
  const atRiskEmpty = server._usagePollPlanForTest(list, run({ atRisk: [{ from: list[0].dir, kind: 'usage' }], moves: [], unmeasured: [] }));   // review 4: usage, so the walk is what keeps it false
  assert.equal(atRiskEmpty.needTargets, false, 'an at-risk account with no agents (by the real walk) needed targets');
  const named = server._usagePollPlanForTest(list, run({ atRisk: [], moves: [{ to: list[1].dir }], unmeasured: [] }));
  assert.deepEqual(named.asked.map((a) => a.label), ['b'], 'a named target was not asked');
});

/* Review 3: the busy path through the real agents walk. One agent of ours with no account folder of its own runs on the
   default account, so the default account is busy by the board's own walk. */
test('kosmos#8846 review 3: through the real walk, a busy account at risk gets its targets read; the triggered read skips it', async () => {
  setting.write({ on: true });
  const fleet = require('./test-support/fleet');
  fleet.install([fleet.agent('ada', { state: 'idle' })]);
  /* The walk counts an agent by its launch job; one with no account folder runs on the default account. */
  const jobfix = require('./test-support/jobfixture');
  fs.mkdirSync(path.dirname(jobfix.jobPath('ada')), { recursive: true });
  fs.writeFileSync(jobfix.jobPath('ada'), jobfix.jobFor('ada', '/usr/local/bin/claude', '/opt/homebrew/bin/tmux', null, null, 'claude'), 'utf8');
  const withDefault = [{ dir: path.join(SANDBOX, 'home', '.claude'), isDefault: true, label: null, email: 'd@example.test' }, ...list];
  await seed();
  const calm = server._usagePollPlanForTest(withDefault, run(null));
  assert.deepEqual(calm.asked.map((a) => a.isDefault === true), [true], 'the real walk did not see the agent on the default account, or an empty one was asked');
  const risk = server._usagePollPlanForTest(withDefault, run({ atRisk: [{ from: withDefault[0].dir, kind: 'usage' }], moves: [], unmeasured: [] }));
  assert.equal(risk.needTargets, true, 'a busy account at risk, by the real walk, did not need targets');
  assert.deepEqual(risk.asked.map((a) => a.label), [null, 'a', 'b'], 'the empty targets were not asked');
  const trig = server._usagePollPlanForTest(withDefault, run({ atRisk: [{ from: withDefault[0].dir, kind: 'usage' }], moves: [], unmeasured: [] }), { emptyOnly: true });
  assert.deepEqual(trig.asked.map((a) => a.label), ['a', 'b'], 'the triggered read asked the busy account again');
});

/* kosmos#8048: an agent of ours that Kosmos did not start has no job, and its account was read as empty and never asked. */
test('kosmos#8048: an account with only an agent Kosmos did not start is asked, and nothing at risk there needs targets', async () => {
  setting.write({ on: true });
  const outside = require('./engine/outsideagents');
  const status = require('./engine/status');
  const fleet = require('./test-support/fleet');
  outside.resetForTests();
  const board = fleet.install([fleet.agent('zed', { state: 'idle' })]);
  try {
    await seed();
    const unread = server._usagePollPlanForTest(list, run(null));
    assert.deepEqual(unread.asked.map((a) => a.label), ['a', 'b'], 'not read yet: which account it is on cannot be told, so both are asked');
    const trig = server._usagePollPlanForTest(list, run(null), { emptyOnly: true });
    assert.deepEqual(trig.asked, [], 'nothing needs a target, so nothing is triggered');
    const target = server._usagePollPlanForTest(list, run({ atRisk: [], moves: [{ to: list[1].dir }], unmeasured: [] }), { emptyOnly: true });
    assert.deepEqual(target.asked.map((x) => x.label), ['b'], 'one unread agent cancelled the triggered read of a target');
    await outside.refresh(status.snapshot().agents, { login: async () => ({ ccd: list[1].dir }) });
    assert.deepEqual(outside.known(status.snapshot().agents).on(list[1].dir, false), ['zed'], 'premise: zed has no job and is read on b');
    const plan = server._usagePollPlanForTest(list, run(null));
    assert.deepEqual(plan.asked.map((a) => a.label), ['b'], 'the account it is on is asked, and the empty one is not');
    const risk = server._usagePollPlanForTest(list, run({ atRisk: [{ from: list[1].dir, kind: 'usage' }], moves: [], unmeasured: [] }));
    assert.equal(risk.needTargets, false, 'an agent nothing can move needed a target read');
    assert.deepEqual(risk.asked.map((a) => a.label), ['b']);
    /* review 2: a roster that could not be read is "cannot tell" (both asked), never "no outside agents" (only b) */
    const walkDeps = { agentsOn: () => ({ complete: true, names: [] }), roster: () => null };
    const blind = server._usagePollPlanForTest(list, run(null), { walkDeps });
    assert.deepEqual(blind.asked.map((a) => a.label), ['a', 'b'], 'an unreadable roster read as no agents');
    const seen = server._usagePollPlanForTest(list, run(null), { walkDeps: { ...walkDeps, roster: () => status.snapshot().agents } });
    assert.deepEqual(seen.asked.map((a) => a.label), ['b'], 'CONTROL: the same walk with the roster read');
  } finally { board.restore(); outside.resetForTests(); }
});

/* kosmos#8048 review 3: the timers in start() cannot be booted here, so their wiring is read from the source: both the
   timed poll and the first one go through the read (outsideStep), and the tick is reached only from it. */
test('kosmos#8048: both usage-poll timers read the agents Kosmos did not start before they tick', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('const outsideStep = (next) => outsideAgents.pollAfter({');
  assert.ok(at > 0, 'outsideStep is gone or renamed');
  const end = src.indexOf('usagePollFirst.unref();', at);
  assert.ok(end > at, 'the first poll is not after outsideStep');
  const block = src.slice(at, end);
  const step = block.slice(0, block.indexOf('});') + 3);
  for (const part of ['allowed: () => outsideReadRuns()', 'roster: () => sweepRosterWait()', 'tick: () => usagePollTick()', 'next,']) {
    assert.ok(step.includes(part), 'outsideStep lost: ' + part);
  }
  /* slice B review 1: the gate is one function, shared with what Settings says, so its three parts are read there. */
  const g = src.indexOf('function outsideReadRuns() {');
  const gate = src.slice(g, src.indexOf('\n}\n', g));
  for (const part of ['live: () => liveExecution.liveExecutionAllowed()', "poll: () => require('./engine/usagepoll').liveAllowed()", 'autobalanceOn: () => autobalanceSetting.read().on === true']) {
    assert.ok(g > 0 && gate.includes(part), 'outsideReadRuns lost: ' + part);
  }
  assert.equal((block.match(/usagePollTick\(\)/g) || []).length, 1, 'a timer ticks without the read first');
  assert.match(block, /setTimeout\(\(\) => \{\s*(?:\/\*[^*]*(?:\*(?!\/)[^*]*)*\*\/\s*)?outsideStep\(\(started\) => usagePollNext\(usagePoll\.timedNext\(started, !started && !!usagePollBusy\)\)\);\s*\}, ms\)/, 'the timed poll does not go through the read');
  assert.match(block, /setTimeout\(\(\) => \{ outsideStep\(null\); \}, 30 \* 1000\)/, 'the first poll does not go through the read');
});

/* kosmos#8048 slice B: what Settings is told about the agents Kosmos did not start. */
test('kosmos#8048 slice B: the view counts every such agent and how many are read on each row; a roster not read is null', async () => {
  const outside = require('./engine/outsideagents');
  const status = require('./engine/status');
  const fleet = require('./test-support/fleet');
  outside.resetForTests();
  const board = fleet.install([fleet.agent('zed', { state: 'idle' }), fleet.agent('yan', { state: 'idle' })]);
  try {
    const roster = status.snapshot().agents;
    await outside.refresh(roster, { login: async (t) => (String(t).startsWith('zed') ? { ccd: list[1].dir } : null) });
    const k = outside.known(roster);
    assert.deepEqual([k.on(list[1].dir, false), k.unread], [['zed'], ['yan']], 'premise: zed read on b, yan not read');
    assert.deepEqual(server._outsideAgentsViewForTest(roster, list), { count: 2, on: { [list[1].dir]: 1 }, unread: 1 }, 'an unread agent counts, and is on no row');
    assert.equal(server._outsideAgentsViewForTest(null, list), null, 'a roster not read was said as a number');
  } finally { board.restore(); outside.resetForTests(); }
});

test('kosmos#8048 slice B: each Claude row of the accounts read carries the count of agents on it that Kosmos did not start', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  /* Review 1: said only where the read runs (one gate, outsideReadRuns, also the timer's), so nothing stale is shown. */
  assert.match(src, /if \(wantAgents && claudeAgents && Array\.isArray\(claudeAgents\.roster\) && outsideReadRuns\(\)\) \{ try \{ outsideKnown = outsideAgents\.known\(claudeAgents\.roster\); \}/);
  assert.match(src, /\.\.\.\(outsideKnown \? \{ outside: outsideKnown\.on\(a\.dir, !!a\.isDefault\)\.length, outsideUnread: outsideKnown\.unread\.length \} : \{\}\)/);
  assert.match(src, /if \(setting\.on && eligibleCount >= 2 && outsideReadRuns\(\)\) autobalance\.outside = outsideAgentsView\(claudeAgents \? claudeAgents\.roster : null, claude\)/);
  assert.match(src, /allowed: \(\) => outsideReadRuns\(\),/, 'the timer reads under another gate than the page says under');
  assert.equal(server._outsideReadRunsForTest(), false, 'CONTROL: in a test process the poll does not run live, so nothing is read or said');
});
