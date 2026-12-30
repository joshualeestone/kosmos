'use strict';
/**
 * kosmos#11697 (Talk mode slice 2, step 1): engine/progress.js says, in one plain sentence, what an agent is doing now.
 * Every card here starts as a REAL card from test-support/fleet (snapshot()), except the bare objects the no-name and
 * never-throws tests hand it on purpose. Where a test changes a field, it is a field
 * the board's rows carry, set to a value they can carry; a reported working card is given no `stateEvidence`, as
 * reconcileReport gives it none.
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
const cardlabel = require('./engine/cardlabel');
const progress = require('./engine/progress');

const NOW = Date.parse('2026-12-22T05:00:00Z');
const TIMED = 'Reading the lease\n✻ Reticulating… (12m 3s · ↓ 1.2k tokens)\n';

/* A real card, unwrapped (a spread), with the board's word stamped as GET /api/status stamps it. */
function cardOf(t, name, opts) {
  const board = fleet.install([fleet.agent(name, opts)]);
  t.after(() => board.restore());
  const card = { ...board.card(name) };
  return { ...card, cardWord: cardlabel.labelOf(card) };
}
const at = (minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();

test('a working agent with no detail says only that it is working', (t) => {
  const card = cardOf(t, 'mara', { state: 'working' });
  assert.equal(card.cardWord, 'Working', 'the control: the board says Working');
  assert.equal(progress.sentenceFor(card, { now: NOW }), 'mara is working.');
});

test('the spinner timer is how long it has been on its current turn, and the spinner word is never said', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  assert.match(String(card.stateEvidence), /12m 3s/, 'the control: the real card carries the timer');
  const s = progress.sentenceFor(card, { now: NOW });
  assert.equal(s, 'mara is working, 12 minutes into its current turn.');
  assert.doesNotMatch(s, /Reticulating/);
});

test('a reported tool is said as last seen, and only a tool Kosmos knows or an MCP tool', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  const reported = { ...card, stateReported: true, stateEvidence: null };
  assert.equal(progress.sentenceFor({ ...reported, because: 'running Bash' }, { now: NOW }), 'mara is working. It was last seen running a shell command.');
  assert.equal(progress.sentenceFor({ ...reported, because: 'running mcp__kosmos__post' }, { now: NOW }), 'mara is working. It was last seen running the post tool.');
  assert.equal(progress.sentenceFor({ ...reported, because: 'running tests' }, { now: NOW }), 'mara is working.', 'an agent\u2019s own words name no tool');
  assert.equal(progress.sentenceFor({ ...card, stateReported: false, because: 'running Bash', stateEvidence: null }, { now: NOW }), 'mara is working.',
    'a scraped because is not a report');
});

test('one long step wins, in the short name onestep stores', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  assert.equal(progress.sentenceFor({ ...card, oneStep: { tool: 'Bash', since: at(40) } }, { now: NOW }), 'mara has been running a shell command for 40 minutes.');
  assert.equal(progress.sentenceFor({ ...card, oneStep: { tool: 'Agent', since: at(65) } }, { now: NOW }), 'mara has been running a helper agent for 1 hour 5 minutes.');
  // onestep keeps an MCP tool's last part only ("post"), so it cannot be told from an internal id: "a tool".
  assert.equal(progress.sentenceFor({ ...card, oneStep: { tool: 'post', since: at(6) } }, { now: NOW }), 'mara has been running a tool for 6 minutes.');
  assert.equal(progress.sentenceFor({ ...card, oneStep: { tool: '', since: at(6) } }, { now: NOW }), 'mara has been running a tool for 6 minutes.');
});

test('background jobs and a background wait are said, on working and idle cards', (t) => {
  const working = cardOf(t, 'mara', { state: 'working' });
  assert.equal(progress.sentenceFor({ ...working, backgroundShells: 1 }, { now: NOW }), 'mara is working. One job is running in the background.');
  assert.equal(progress.sentenceFor({ ...working, backgroundShells: 3 }, { now: NOW }), 'mara is working. 3 jobs are running in the background.');
  assert.equal(progress.sentenceFor({ ...working, backgroundShells: 1, backgroundTasks: 1 }, { now: NOW }), 'mara is working. 2 jobs are running in the background.', 'kosmos#11999: a helper agent from the task list was not counted');
  assert.equal(progress.sentenceFor({ ...working, stateBackgroundWait: true, backgroundTasks: 1 }, { now: NOW }).includes('job'), false, 'kosmos#11999 review 15: one helper said twice');
  assert.equal(progress.sentenceFor({ ...working, stateBackgroundWait: true }, { now: NOW }), 'mara is waiting on background work it started.');
  const idle = cardOf(t, 'leo', { state: 'idle' });
  assert.equal(idle.cardWord, 'Idle', 'the control');
  assert.equal(progress.sentenceFor({ ...idle, lastWorked: null, backgroundShells: 2 }, { now: NOW }),
    'leo is not working on anything right now. 2 jobs are running in the background.');
});

test('an idle agent says when it last worked', (t) => {
  const card = cardOf(t, 'mara', { state: 'idle' });
  assert.equal(progress.sentenceFor({ ...card, lastWorked: { at: at(180), why: null } }, { now: NOW }),
    'mara is not working on anything right now. It last worked 3 hours ago.');
  assert.equal(progress.sentenceFor({ ...card, lastWorked: { at: null, why: 'not_seen' } }, { now: NOW }), 'mara is not working on anything right now.');
});

test('every other card is said in the board\u2019s own word', (t) => {
  const asking = cardOf(t, 'mara', { state: 'needs_you' });
  assert.equal(progress.sentenceFor(asking, { now: NOW }), 'mara\'s card says ' + asking.cardWord + '.');
  const limited = cardOf(t, 'leo', { state: 'rate_limited' });
  assert.equal(progress.sentenceFor(limited, { now: NOW }), 'leo\'s card says Rate Limit.');
  // Special cases the page words, through labelOf: a stall, a restart not back yet, a reconnect.
  const working = cardOf(t, 'kai', { state: 'working' });
  const stalled = { ...working, deliveryStall: { since: at(40), count: 3, lastWhy: null } };
  assert.equal(progress.sentenceFor({ ...stalled, cardWord: cardlabel.labelOf(stalled) }, { now: NOW }), 'kai\'s card says Messages stuck.');
  const overdue = { ...working, state: 'restarting', disruption: { cause: 'model', startedAt: at(10), timedOut: true }, modelName: 'Opus' };
  assert.equal(progress.sentenceFor({ ...overdue, cardWord: cardlabel.labelOf(overdue) }, { now: NOW }), 'kai\'s card says Switching to Opus, not back yet.');
  assert.equal(progress.sentenceFor({ ...working, cardWord: 'Reconnecting\u2026' }, { now: NOW }), 'kai\'s card says Reconnecting\u2026', 'no second stop after an ellipsis');
});

test('no detail from a Windows row or a held reading', (t) => {
  const card = cardOf(t, 'mara', { state: 'working', screen: TIMED });
  const busy = { ...card, backgroundShells: 2, oneStep: { tool: 'Bash', since: at(40) } };
  assert.equal(progress.sentenceFor({ ...busy, reachedByChannel: true }, { now: NOW }), 'mara is working.');
  assert.equal(progress.sentenceFor({ ...busy, stateRead: 'remembered' }, { now: NOW }), 'mara is working.');
  assert.equal(progress.sentenceFor({ ...busy, screenRead: 'remembered' }, { now: NOW }), 'mara is working.');
  assert.equal(progress.sentenceFor(busy, { now: NOW }), 'mara has been running a shell command for 40 minutes. 2 jobs are running in the background.', 'the control');
});

test('a row with no word gets one from labelOf, and a row with no name starts with a capital', (t) => {
  const card = cardOf(t, 'mara', { state: 'idle' });
  const bare = { ...card };
  delete bare.cardWord;
  assert.equal(progress.sentenceFor({ ...bare, lastWorked: null }, { now: NOW }), 'mara is not working on anything right now.');
  assert.equal(progress.sentenceFor({ state: 'stopped' }), 'This agent\'s card says Not running.');
  assert.equal(progress.sentenceFor({ state: 'unknown' }), 'This agent\'s card says Can\'t tell.');
});

test('a display name is what is said', (t) => {
  const board = fleet.install([fleet.agent('claudebot', { state: 'idle', displayName: 'Splinter', role: 'Project Manager' })]);
  t.after(() => board.restore());
  const card = { ...board.card('claudebot') };
  assert.match(progress.sentenceFor({ ...card, cardWord: cardlabel.labelOf(card) }, { now: NOW }), /^Splinter/);
});

test('cardFor finds only our own agent, by board name or display name, never one of two', (t) => {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.stranger('zed', { state: 'idle' }),
    fleet.agent('claudebot', { state: 'idle', displayName: 'Splinter' })]);
  t.after(() => board.restore());
  const agents = board.agents;
  assert.equal(progress.cardFor(agents, 'mara').sessionName, 'mara');
  assert.equal(progress.cardFor(agents, 'MARA').sessionName, 'mara');
  assert.equal(progress.cardFor(agents, 'splinter').sessionName, 'claudebot', 'by display name');
  assert.equal(progress.cardFor(agents, 'zed'), null, 'a stranger\u2019s session that shares a name is not the agent');
  assert.equal(progress.cardFor(agents, 'nobody'), null);
  assert.equal(progress.cardFor(agents, ''), null);
  const mara = board.card('mara');
  const bot = board.card('claudebot');
  assert.equal(progress.cardsFor([mara, { ...mara }], 'MARA').length, 2, 'two with case ignored are both answered');
  assert.equal(progress.cardFor([mara, { ...mara }], 'MARA'), null, 'two with case ignored');
  assert.equal(progress.cardFor([bot, { ...bot }], 'splinter'), null, 'two by display name');
  assert.deepEqual(progress.cardsFor(agents, 'nobody'), []);
});

test('never throws, whatever it is handed', () => {
  for (const bad of [null, undefined, 7, 'x', {}, { state: 'working', cardWord: 'Working', oneStep: { since: 'not a time' } }]) {
    assert.equal(typeof progress.sentenceFor(bad), 'string');
  }
  assert.equal(progress.cardFor(null, 'mara'), null);
});

test('spoken durations and tool words', () => {
  assert.equal(progress.spokenDuration(30000), 'less than a minute');
  assert.equal(progress.spokenDuration(60000), '1 minute');
  assert.equal(progress.spokenDuration(3600000), '1 hour');
  assert.equal(progress.spokenDuration(2 * 3600000 + 60000), '2 hours 1 minute');
  assert.equal(progress.spokenDuration(23 * 3600000 + 59 * 60000), '23 hours 59 minutes');
  assert.equal(progress.spokenDuration(24 * 3600000), '1 day');
  assert.equal(progress.spokenDuration(49 * 3600000 + 12 * 60000), '2 days');
  assert.equal(progress.turnMsOf('(1h 2m 3s · x'), 3723000);
  assert.equal(progress.turnMsOf('(45s)'), 45000);
  assert.equal(progress.turnMsOf('no timer'), null);
  assert.equal(progress.toolWords('TodoWrite'), 'a tool', 'an internal id is not said aloud');
  assert.equal(progress.toolWords('mcp__kosmos__post'), 'the post tool');
  assert.equal(progress.toolWords('mcp__'), 'a tool');
  assert.equal(progress.toolWords('mcp__kosmos-browser__browser_take_screenshot'), 'the browser take screenshot tool', 'said aloud: no underscores');
});

test('sharedReader: asks together share one build, a fresh result is reused, an old one is built again', async () => {
  let clock = 1000;
  let release;
  const build = () => new Promise((resolve) => { release = resolve; });
  const reader = progress.sharedReader({ reuseMs: 3000, giveUpMs: 60000, now: () => clock });
  const asks = [reader.read(build), reader.read(build), reader.read(build)];
  await new Promise((r) => setImmediate(r));   // the build starts on the next turn
  assert.equal(reader.builds(), 1, 'three asks while the build runs start one build');
  release('rows-1');
  assert.deepEqual(await Promise.all(asks), ['rows-1', 'rows-1', 'rows-1']);
  clock += 3000;
  assert.equal(await reader.read(build), 'rows-1', 'reused at the window\u2019s edge');
  assert.equal(reader.builds(), 1);
  clock += 1;
  const later = reader.read(build);
  assert.equal(reader.builds(), 2, 'past the window it builds again');
  await new Promise((r) => setImmediate(r));
  release('rows-2');
  assert.equal(await later, 'rows-2');
});

test('sharedReader: a failed build is not kept, and a build that never answers is given up on', async () => {
  let n = 0;
  const flaky = async () => { n += 1; if (n === 1) throw new Error('no'); return 'ok'; };
  const failing = progress.sharedReader({ reuseMs: 3000, giveUpMs: 60000 });
  await assert.rejects(failing.read(flaky));
  assert.equal(await failing.read(flaky), 'ok', 'the next read builds again');
  assert.equal(failing.builds(), 2);
  let calls = 0;
  const once = () => { calls += 1; return calls === 1 ? new Promise(() => {}) : 'back'; };
  const hanging = progress.sharedReader({ reuseMs: 3000, giveUpMs: 20 });
  await assert.rejects(hanging.read(once), /did not answer/);
  assert.equal(await hanging.read(once), 'back', 'after giving up, the next read starts afresh');
  assert.equal(hanging.builds(), 2);
  let late;
  let k = 0;
  const slow = () => { k += 1; return k === 1 ? new Promise((resolve) => { late = resolve; }) : 'newer'; };
  const lagging = progress.sharedReader({ reuseMs: 60000, giveUpMs: 20 });
  await assert.rejects(lagging.read(slow), /did not answer/);
  assert.equal(await lagging.read(slow), 'newer');
  late('given-up answer');
  await new Promise((r) => setImmediate(r));
  assert.equal(await lagging.read(slow), 'newer', 'a build given up on that answers late does not replace the newer result');
});
