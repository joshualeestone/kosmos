'use strict';

/**
 * kosmos#9398 slice 4, through the route the page and the iPhone read (GET /api/agent/<name>/thread): a first message
 * that a just-started Claude agent never picked up gets one Kosmos line under it, and the line is gone the moment the
 * agent reports a turn. The agent's turn record is the real one (engine/selfreport.js, written as its hooks write it).
 *
 *   node --test server.firstline-9398.test.js
 */
require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-firstline-9398-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'no-such-claude');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./server');
const { start, server } = app;
const status = require('./engine/status');
const create = require('./engine/create');
const chat = require('./engine/chat');
const selfreport = require('./engine/selfreport');
const fleet = require('./test-support/fleet');

/* nova: started, never took a turn. tess: started and took a turn. rex: a Codex agent, started, no turn reported.
   quin: never reported anything (no hooks), so its record cannot say. */
const NAMES = ['nova', 'tess', 'rex', 'quin', 'late', 'old1', 'twice'];
let base;
const OLD = 5 * 60 * 1000;
const said = (ms, extra = {}) => ({ at: new Date(Date.now() - ms).toISOString(), text: 'Please draft the welcome note', delivery: { state: 'placed', because: null }, ...extra });
const hook = (who, state, because) => assert.equal(selfreport.record(who, { state, because, auto: true }).recorded, true, who + ' ' + state);
/* A launch `ms` ago: the hook's own start report, written by the engine, with only its time moved back (a report is
   stamped when it is recorded, and these tests need a message that went AFTER the launch and is minutes old). */
function launched(who, ms) {
  hook(who, 'started', 'session started');
  const file = selfreport.fileFor(who);
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const last = rows[rows.length - 1];
  assert.equal(last.state, 'started', 'the staging is wrong: the last report should be the start');
  last.at = new Date(Date.now() - ms).toISOString();
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  assert.ok(Math.abs(Date.now() - ms - selfreport.launchedAtOf(who)) < 5000, 'the staging is wrong: the launch time did not move');
}
const LAUNCHED = 6 * 60 * 1000;   // before OLD: every staged message went after its agent's launch unless a test says so

test.before(async () => {
  status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n, ...(n === 'rex' ? { runner: 'codex' } : {}) })).join('\n') + '\n');
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const n of NAMES) fs.mkdirSync(create.workerDir(n), { recursive: true });
});
test.after(() => {
  status.setPaneSource(null);
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function thread(name) {
  const res = await fetch(base + '/api/agent/' + name + '/thread');
  assert.equal(res.status, 200, name + ' thread: ' + res.status);
  return (await res.json()).messages;
}
const firstLines = (rows) => rows.filter((m) => m && String(m.id || '').startsWith('kosmos-firstline:'));
const put = (name, row) => assert.equal(chat.appendMessage(chat.DIRECT, name, row).recorded, true, 'could not stage a message for ' + name);

test('#9398 the line shows for a started Claude agent that never took a turn, and goes when it takes one', async () => {
  launched('nova', LAUNCHED);
  assert.equal(selfreport.turnTakenOf('nova'), false, 'the staging is wrong: nova should read as started with no turn');
  put('nova', said(OLD));
  const before = await thread('nova');
  const line = firstLines(before);
  assert.equal(line.length, 1, 'exactly one line: ' + JSON.stringify(before));
  assert.equal(before[before.length - 1].id, 'kosmos-firstline:nova', 'it is the last row');
  assert.equal(line[0].text, chat.FIRST_LINE_NOT_TAKEN);
  assert.equal(line[0].kind, 'kosmos');
  assert.equal(line[0].at, null);
  assert.equal(line[0].from, null);
  const own = before.filter((m) => m && !m.from && m.kind !== 'kosmos');
  assert.equal(own.length, 1);
  assert.equal(own[0].delivery.state, 'placed', 'the message keeps the delivery it was given');
  // Read twice: derived, so still exactly one, and nothing was stored.
  assert.equal(firstLines(await thread('nova')).length, 1);
  assert.ok(!chat.readThread(chat.DIRECT, 'nova').messages.some((m) => String((m && m.id) || '').startsWith('kosmos-firstline:')), 'the line was stored');

  // The agent picks a message up: its prompt hook reports a turn. The line goes by itself.
  hook('nova', 'working', 'answering a prompt');
  assert.equal(firstLines(await thread('nova')).length, 0, 'the line stayed after the agent took a turn');
});

test('#9398 CONTROLS: an agent that has taken a turn, a fresh message, another provider, and a record that cannot say', async () => {
  launched('tess', LAUNCHED);
  hook('tess', 'working', 'answering a prompt');
  hook('tess', 'idle', 'finished responding');
  put('tess', said(OLD));
  assert.equal(firstLines(await thread('tess')).length, 0, 'an agent that has worked got the line');

  // Started and never turned, but the message is seconds old: the watch that presses Enter again is still running.
  launched('late', LAUNCHED);
  put('late', said(5000));
  assert.equal(firstLines(await thread('late')).length, 0, 'a message five seconds old got the line');

  // A Codex agent: its turns are not reported by a prompt hook the same way, so the board cannot say this of it.
  launched('rex', LAUNCHED);
  put('rex', said(OLD));
  assert.equal(firstLines(await thread('rex')).length, 0, 'an agent of another provider got the line');

  // No report at all: the record cannot say whether it ever took a turn.
  assert.equal(selfreport.turnTakenOf('quin'), null, 'the staging is wrong: quin should have no record');
  put('quin', said(OLD));
  assert.equal(firstLines(await thread('quin')).length, 0, 'an agent with no start report got the line');
});

test('#9398 a message from before the agent\'s latest launch gets no line; the launch time is the record\'s own', async () => {
  // old1: an old conversation, then a launch with no turn (its earlier record lost, or the name used before).
  put('old1', said(60 * 60 * 1000));
  hook('old1', 'started', 'session started');
  assert.equal(selfreport.turnTakenOf('old1'), false, 'the staging is wrong: old1 should read as started with no turn');
  const launchMs = selfreport.launchedAtOf('old1');
  assert.ok(Number.isFinite(launchMs) && Math.abs(Date.now() - launchMs) < 60 * 1000, 'launchedAtOf did not give the start just recorded: ' + launchMs);
  assert.equal(firstLines(await thread('old1')).length, 0, 'a message an hour older than the launch got the line');
  assert.equal(selfreport.launchedAtOf('quin'), null, 'no record: no launch time');
});

test('#9398 the launch is the NEWEST start the agent itself reported: a second launch moves it, a person\'s clear does not', async () => {
  // Launched six minutes ago, written to five minutes ago: the line shows (the control for what follows).
  launched('twice', LAUNCHED);
  put('twice', said(OLD));
  assert.equal(firstLines(await thread('twice')).length, 1, 'the control: one launch, a message after it');
  const first = selfreport.launchedAtOf('twice');
  // A row marked as the person's (a clear from the screen), dated later: not a launch.
  const file = selfreport.fileFor('twice');
  fs.appendFileSync(file, JSON.stringify({ state: 'started', at: new Date(Date.now() - 60 * 1000).toISOString(), by: 'operator', because: 'cleared' }) + '\n');
  assert.equal(selfreport.launchedAtOf('twice'), first, 'a row by the operator moved the launch');
  // It launches again now, still with no turn: the newest start is the launch, and the old message is before it.
  hook('twice', 'started', 'session started');
  const second = selfreport.launchedAtOf('twice');
  assert.ok(second > first + 60 * 1000, 'the second start did not move the launch: ' + first + ' then ' + second);
  assert.equal(selfreport.turnTakenOf('twice'), false);
  assert.equal(firstLines(await thread('twice')).length, 0, 'a message from before the latest launch kept the line');
});

test('#9398 an agent at a question and a stopped agent get no line (their cards are not idle; the route\'s own asking and presence gates are tested on the function)', async () => {
  // LAST in this file: fleet.install replaces the pane source the tests above read.
  const board = fleet.install([
    fleet.agent('ask', { state: 'needs_you' }),
    fleet.agent('gone', { state: 'stopped' }),
    fleet.agent('ida', { state: 'idle' }),
  ]);
  try {
    for (const n of ['ask', 'gone', 'ida']) {
      fs.mkdirSync(create.workerDir(n), { recursive: true });
      launched(n, LAUNCHED);
      assert.equal(selfreport.turnTakenOf(n), false, n + ' should read as started with no turn');
      put(n, said(OLD));
    }
    // CONTROL first, same harness and staging: the idle one does get it, so the two below are told apart by state.
    assert.equal(firstLines(await thread('ida')).length, 1, 'the control agent got no line, so the checks below prove nothing');
    assert.equal(firstLines(await thread('ask')).length, 0, 'an agent at a question got the line');
    assert.equal(firstLines(await thread('gone')).length, 0, 'a stopped agent got "send it again"');
  } finally {
    fleet.restore();
    void board;
  }
});
