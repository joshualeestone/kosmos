'use strict';
/**
 * kosmos#11697 (Talk mode slice 2, step 1): engine/progress.js says, in one plain sentence, what an agent is doing now.
 * Every card here starts as a REAL card from test-support/fleet (snapshot()). Where a test changes a field, it is a field
 * snapshot() emits, set to a value it can carry; a reported working card is given no `stateEvidence`, as reconcileReport
 * gives it none.
 *
 *   node --test engine.progress-11697.test.js
 */
require('./test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-11697-home-'));
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-11697-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-11697-work-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const fleet = require('./test-support/fleet');
const progress = require('./engine/progress');

const NOW = Date.parse('2026-12-22T05:00:00Z');
const TIMED = 'Reading the lease\n✻ Reticulating… (12m 3s · ↓ 1.2k tokens)\n';

function cardOf(t, name, opts) {
  const board = fleet.install([fleet.agent(name, opts)]);
  t.after(() => board.restore());
  return { ...board.card(name) };
}

test('a working agent with no detail says only that it is working', (t) => {
  const card = cardOf(t, 'mara', { state: 'working' });
  assert.equal(card.state, 'working');
  assert.equal(progress.sentenceFor(card, { now: NOW }), 'mara is working.');
});

test('the spinner timer becomes how long it has been on this task, and the spinner word is never said', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  assert.equal(card.state, 'working');
  assert.match(String(card.stateEvidence), /12m 3s/, 'the control: the real card carries the timer');
  const s = progress.sentenceFor(card, { now: NOW });
  assert.equal(s, 'mara is working, 12 minutes into its current turn.');
  assert.doesNotMatch(s, /Reticulating/);
});

test('a reported tool is said as last seen, never as now, and a reported card has no timer', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  const reported = { ...card, stateReported: true, stateEvidence: null };
  assert.equal(progress.sentenceFor({ ...reported, because: 'running Bash' }, { now: NOW }),
    'mara is working. It was last seen running a shell command.');
  assert.equal(progress.sentenceFor({ ...reported, because: 'running mcp__kosmos__post' }, { now: NOW }),
    'mara is working. It was last seen running the post tool.');
  assert.equal(progress.sentenceFor({ ...reported, because: 'it says it is working' }, { now: NOW }), 'mara is working.',
    'a report with no tool names none');
  // A scraped because that happens to start with "running" is not a report and names no tool.
  assert.equal(progress.sentenceFor({ ...card, stateReported: false, because: 'running Bash', stateEvidence: null }, { now: NOW }), 'mara is working.');
});

test('one long step wins over the rest and says how long it has run', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  const oneStep = { tool: 'Bash', since: new Date(NOW - 40 * 60000).toISOString() };
  assert.equal(progress.sentenceFor({ ...card, oneStep }, { now: NOW }), 'mara has been running a shell command for 40 minutes.');
  const long = { tool: 'Agent', since: new Date(NOW - 65 * 60000).toISOString() };
  assert.equal(progress.sentenceFor({ ...card, oneStep: long }, { now: NOW }), 'mara has been running a helper agent for 1 hour 5 minutes.');
});

test('background jobs and a background wait are said', (t) => {
  const card = cardOf(t, 'mara', { state: 'working' });
  assert.equal(progress.sentenceFor({ ...card, backgroundShells: 1 }, { now: NOW }), 'mara is working. One job is running in the background.');
  assert.equal(progress.sentenceFor({ ...card, backgroundShells: 3 }, { now: NOW }), 'mara is working. 3 jobs are running in the background.');
  assert.equal(progress.sentenceFor({ ...card, stateBackgroundWait: true }, { now: NOW }), 'mara is waiting on background work it started.');
});

test('an idle agent says when it last worked, and a never-started one says so', (t) => {
  const card = cardOf(t, 'mara', { state: 'idle' });
  assert.equal(card.state, 'idle');
  assert.equal(progress.sentenceFor({ ...card, neverTurned: false, lastWorked: { at: new Date(NOW - 3 * 3600000).toISOString(), why: null } }, { now: NOW }),
    'mara is not working on anything right now. It last worked 3 hours ago.');
  assert.equal(progress.sentenceFor({ ...card, neverTurned: false, lastWorked: { at: null, why: 'not_seen' } }, { now: NOW }),
    'mara is not working on anything right now.');
  assert.equal(progress.sentenceFor({ ...card, neverTurned: true }, { now: NOW }), 'mara has not started anything yet.');
});

test('a waiting agent and the other states each get their own sentence', (t) => {
  const asking = cardOf(t, 'mara', { state: 'needs_you' });
  assert.equal(asking.state, 'needs_you');
  assert.equal(progress.sentenceFor(asking, { now: NOW }), 'mara is waiting for you.');
  const limited = cardOf(t, 'leo', { state: 'rate_limited' });
  assert.equal(limited.stateConfidence, 'scraped', 'the control: a limit read off the screen');
  assert.equal(progress.sentenceFor(limited, { now: NOW }), 'It looks like leo is out of usage until its limit resets.');
  assert.equal(progress.sentenceFor({ ...limited, stateConfidence: 'structured' }, { now: NOW }), 'leo is out of usage and is waiting for its limit to reset.');
  const signin = cardOf(t, 'kai', { state: 'auth_failed' });
  assert.equal(progress.sentenceFor(signin, { now: NOW }), 'It looks like kai\u2019s sign-in is not working.');
  assert.equal(progress.sentenceFor({ ...asking, state: 'blocked', limitReported: false }, { now: NOW }), 'mara is held up, waiting on something other than you.');
  assert.equal(progress.sentenceFor({ ...asking, state: 'blocked', limitReported: true }, { now: NOW }),
    'mara is out of usage and is waiting for its limit to reset.', 'Claude Code\u2019s own usage-limit report is a blocked card');
  assert.equal(progress.sentenceFor({ ...asking, state: 'blocked', limitReported: true, screenState: 'idle' }, { now: NOW }),
    'mara\u2019s usage limit has reset, and it is ready for a message.', 'the report stands until its next turn; the screen says the limit is over');
  assert.equal(progress.sentenceFor({ ...asking, state: 'blocked', limitReported: false, because: 'it is waiting on provider api (authentication_failed), which provider owns' }, { now: NOW }),
    'mara\u2019s sign-in is not working, so it cannot carry on.', 'Claude Code\u2019s own sign-in report is a blocked card too');
  assert.equal(progress.sentenceFor({ ...asking, state: 'blocked', limitReported: false, conversationRefused: true }, { now: NOW }),
    'mara cannot carry on this conversation; its page can start a new one.');
  assert.equal(progress.sentenceFor({ ...asking, state: 'unknown' }, { now: NOW }), 'Kosmos cannot tell what mara is doing right now.');
});

test('a Windows card says its state only, whatever detail it carries', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  const win = { ...card, reachedByChannel: true, backgroundShells: 2, oneStep: { tool: 'Bash', since: new Date(NOW - 40 * 60000).toISOString() } };
  assert.equal(progress.sentenceFor(win, { now: NOW }), 'mara is working.');
  assert.equal(progress.sentenceFor({ ...card, reachedByChannel: false }, { now: NOW }), 'mara is working, 12 minutes into its current turn.', 'the control');
});

test('a display name is what is said', (t) => {
  const board = fleet.install([fleet.agent('claudebot', { state: 'idle', displayName: 'Splinter', role: 'Project Manager' })]);
  t.after(() => board.restore());
  assert.match(progress.sentenceFor({ ...board.card('claudebot'), neverTurned: false }, { now: NOW }), /^Splinter is not working/);
});

test('cardFor finds only our own agent, by its board name or display name, and never a removed one', (t) => {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.stranger('zed', { state: 'idle' })]);
  t.after(() => board.restore());
  const agents = board.agents;
  assert.equal(progress.cardFor(agents, 'mara', new Set()).sessionName, 'mara');
  assert.equal(progress.cardFor(agents, 'MARA', new Set()).sessionName, 'mara');
  assert.equal(progress.cardFor(agents, 'zed', new Set()), null, 'a stranger\u2019s session that shares a name is not the agent');
  assert.equal(progress.cardFor(agents, 'mara', new Set(['mara'])), null, 'a removed agent the board hides');
  assert.equal(progress.cardFor(agents, 'nobody', new Set()), null);
  assert.equal(progress.cardFor(agents, '', new Set()), null);
  // Two of our cards answering one name: refused, never a guess at which one.
  const mara = board.card('mara');
  const twice = [mara, { ...mara }];
  assert.equal(progress.cardFor(twice, 'mara', new Set()), null);
  assert.equal(progress.cardFor([mara], 'mara', new Set()).sessionName, 'mara', 'the control');
});

test('never throws, whatever it is handed', () => {
  for (const bad of [null, undefined, 7, 'x', {}, { state: 'working', oneStep: { since: 'not a time' } }]) {
    assert.equal(typeof progress.sentenceFor(bad), 'string');
  }
  assert.equal(progress.cardFor(null, 'mara'), null);
});

test('spoken durations', () => {
  assert.equal(progress.spokenDuration(30000), 'less than a minute');
  assert.equal(progress.spokenDuration(60000), '1 minute');
  assert.equal(progress.spokenDuration(3600000), '1 hour');
  assert.equal(progress.spokenDuration(2 * 3600000 + 60000), '2 hours 1 minute');
  assert.equal(progress.turnMsOf('(1h 2m 3s · x'), 3723000);
  assert.equal(progress.turnMsOf('(45s)'), 45000);
  assert.equal(progress.turnMsOf('no timer'), null);
});

test('an agent\u2019s own words are not a tool, and a nameless tool is not "the a tool tool"', (t) => {
  const card = cardOf(t, 'mara', { state: 'working' });
  const reported = { ...card, stateReported: true, stateEvidence: null };
  assert.equal(progress.sentenceFor({ ...reported, because: 'running tests' }, { now: NOW }), 'mara is working.');
  assert.equal(progress.sentenceFor({ ...reported, because: 'running Read' }, { now: NOW }), 'mara is working. It was last seen running a file read.', 'the control');
  assert.equal(progress.toolWords(''), 'a tool');
  assert.equal(progress.toolWords('mcp__'), 'a tool');
  assert.equal(progress.toolWords('TodoWrite'), 'a tool', 'an internal id is not said aloud');
  assert.equal(progress.toolWords('mcp__kosmos__post'), 'the post tool', 'the control: an MCP tool by its own name');
  assert.equal(progress.sentenceFor({ ...card, oneStep: { tool: '', since: new Date(NOW - 6 * 60000).toISOString() } }, { now: NOW }),
    'mara has been running a tool for 6 minutes.');
});

test('an idle agent with jobs still running in the background says so', (t) => {
  const card = cardOf(t, 'mara', { state: 'idle' });
  assert.equal(progress.sentenceFor({ ...card, neverTurned: false, lastWorked: null, backgroundShells: 2 }, { now: NOW }),
    'mara is not working on anything right now. 2 jobs are running in the background.');
  assert.equal(progress.sentenceFor({ ...card, neverTurned: false, lastWorked: null, backgroundShells: 0 }, { now: NOW }),
    'mara is not working on anything right now.', 'the control');
});

test('messages not getting through are said after the state', (t) => {
  const card = cardOf(t, 'mara', { state: 'working' });
  const stall = { since: new Date(NOW - 40 * 60000).toISOString(), count: 3, lastWhy: null };
  assert.equal(progress.sentenceFor({ ...card, deliveryStall: stall }, { now: NOW }),
    'mara is working. Messages to it have not been getting through for a while.');
  assert.equal(progress.sentenceFor({ ...card, deliveryStall: null }, { now: NOW }), 'mara is working.', 'the control');
});

test('cardFor finds an agent by its display name', (t) => {
  const board = fleet.install([fleet.agent('claudebot', { state: 'idle', displayName: 'Splinter', role: 'Project Manager' })]);
  t.after(() => board.restore());
  assert.equal(progress.cardFor(board.agents, 'splinter', new Set()).sessionName, 'claudebot');
  assert.equal(progress.cardFor(board.agents, 'claudebot', new Set()).sessionName, 'claudebot', 'the control: the board name');
});

test('a Windows card carries the stall note too, and no other detail', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  const stall = { since: new Date(NOW - 40 * 60000).toISOString(), count: 3, lastWhy: null };
  assert.equal(progress.sentenceFor({ ...card, reachedByChannel: true, backgroundShells: 2, deliveryStall: stall }, { now: NOW }),
    'mara is working. Messages to it have not been getting through for a while.');
});

test('a card with no name starts its sentence with a capital', () => {
  assert.equal(progress.sentenceFor({ state: 'unknown' }), 'Kosmos cannot tell what this agent is doing right now.');
  assert.equal(progress.sentenceFor({ state: 'rate_limited', stateConfidence: 'scraped' }), 'It looks like this agent is out of usage until its limit resets.');
  assert.equal(progress.sentenceFor({ state: 'stopped' }), 'This agent is stopped.');
});

test('cardsFor tells none from two, on every matching step', (t) => {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('claudebot', { state: 'idle', displayName: 'Splinter' })]);
  t.after(() => board.restore());
  const mara = board.card('mara');
  const bot = board.card('claudebot');
  assert.deepEqual(progress.cardsFor(board.agents, 'nobody', new Set()), []);
  assert.equal(progress.cardsFor([mara, { ...mara }], 'MARA', new Set()).length, 2, 'two cards, case ignored');
  assert.equal(progress.cardFor([mara, { ...mara }], 'MARA', new Set()), null);
  assert.equal(progress.cardsFor([bot, { ...bot }], 'splinter', new Set()).length, 2, 'two cards by display name');
  assert.equal(progress.cardFor([bot, { ...bot }], 'splinter', new Set()), null);
  assert.equal(progress.cardFor([bot], 'splinter', new Set()).sessionName, 'claudebot', 'the control');
});

test('knownWithoutCard: one of our agents the board knows, not removed, matched once', () => {
  const survey = { ok: true, agents: [{ name: 'nora', shownAs: 'Nora', removed: false }, { name: 'gone', shownAs: 'Gone', removed: true }] };
  assert.deepEqual(progress.knownWithoutCard(survey, 'nora'), { name: 'nora', shownAs: 'Nora' });
  assert.deepEqual(progress.knownWithoutCard(survey, 'NORA'), { name: 'nora', shownAs: 'Nora' });
  assert.equal(progress.knownWithoutCard(survey, 'gone'), null, 'a removed agent');
  assert.equal(progress.knownWithoutCard(survey, 'zed'), null);
  assert.equal(progress.knownWithoutCard({ ok: false, agents: survey.agents }, 'nora'), null, 'a survey that could not look');
  assert.equal(progress.notSeenSentence('Nora'), 'Kosmos cannot see Nora running right now.');
});
