'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9984: the board's wiring of the account move's watch. A move restarts the agent and used to say "it will look
 * idle until you say something to it" at once; its new session can sit at a Claude Code startup question. Both routes
 * now use #9948's watch (switchWatchBefore, switchSettled): the several-agents move always (its record is read by
 * polling), the one-agent route for a caller that asks (`watch: true`).
 *
 * Boots the real board in a sandbox. The agent's card is test-support/fleet's; the pane's pid and screen are status's
 * own seams, as server.switch-model-5429.test.js sets them; the account write and the restart are stood in, since
 * neither is under test here.
 *
 *   node --test server.movesettle-9984.test.js
 */

/* The watch reads an agent's tmux pane. A Windows agent has none, and there the move has nothing to watch BY DESIGN
   (moveWatchBefore and moveOneWatchBefore answer null on win32, and the sentence keeps the old words). So the tests
   that need a pane to read do not run there; the two that pin the unwatched answer (the old words, at once) do. */
const SKIP_PANE = require('./test-support/skip-on-win32').skipOnWin32('it reads a tmux pane, which a Windows agent does not have; on Windows an account move has nothing to watch and keeps the old words, which the unwatched tests in this file pin there');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9984movesettle-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_MOVE_HANDOFF_OFF = '1';   // the handoff step has its own file (server.move-handoff-9010.test.js)
fs.mkdirSync(process.env.AGENT_WORKFORCE_HOME, { recursive: true });
fs.writeFileSync(path.join(SANDBOX, 'panes.txt'), '');

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows
const { start, server } = require('./server');
const boardModule = require('./server');
const fleet = require('./test-support/fleet');
const status = require('./engine/status');
const create = require('./engine/create');
const removal = require('./engine/remove');
const accountmove = require('./engine/accountmove');
const updates = require('./engine/update');
updates.setFetcher(async () => ({ ok: false, status: 503, json: async () => null }));   // no network

const NBSP = ' ';
const NOTICE = ['  Autocompact now defaults to 400K tokens', '', '  ❯ Use 400K', '    Keep 1M', '', '  Enter to confirm · Esc to cancel'].join('\n');
const BOX = ['⏺ Done.', '', '─'.repeat(40), `❯${NBSP}`, '─'.repeat(40)].join('\n');
const IDLE = 'It is starting again, and it will look idle until you say something to it.';

const REAL = { readJob: create.readJob, setAccount: create.setAccount, restart: removal.restart, restartAsync: removal.restartAsync };
const WAS_BUDGET = process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS;
let base = '';
test.before(async () => { await start(0); base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => {
  server.close();
  if (WAS_BUDGET === undefined) delete process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS; else process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS = WAS_BUDGET;
  delete process.env.AGENT_WORKFORCE_MOVE_HANDOFF_OFF;
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

/* One agent, mara, on the board; its account write and restart stood in; the screen and pid the test's. `runner` is what
   its job says it runs. The first pid read is the old session's (before the restart), every later one the new one's. */
function world(t, { screen, runner, pids, restarted = true } = {}) {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' })]);
  const calls = { restart: 0, pid: 0 };
  create.readJob = () => ({ runner: runner || 'claude', configDir: '/acct/old' });
  create.setAccount = () => ({ outcome: 'changed', account: { name: 'Spare' }, configDir: '/acct/spare' });
  const back = () => { calls.restart += 1; return restarted ? { outcome: removal.OUTCOME.RESTARTED, steps: [] } : { outcome: removal.OUTCOME.PARTIAL, because: 'its window did not close.', steps: [] }; };
  removal.restart = back;
  removal.restartAsync = async () => back();
  status.setPanePidRead(() => (pids || ((i) => (i === 0 ? '100' : '200')))(calls.pid++));
  status.setAnsiCapture(() => screen);
  process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS = '5000';   // past the 3 s steady window, so 'prompt' is reachable
  t.after(() => {
    Object.assign(create, { readJob: REAL.readJob, setAccount: REAL.setAccount });
    Object.assign(removal, { restart: REAL.restart, restartAsync: REAL.restartAsync });
    status.setPanePidRead(null); status.setAnsiCapture(null);
    accountmove.resetForTests();
    board.restore();
  });
  return calls;
}
const post = async (url, body) => {
  const res = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const moveOne = (body) => post('/api/agent/mara/account', { dir: '/acct/spare', ...body });
async function moveSeveral() {
  const r = await post('/api/agents/account', { dir: '/acct/spare', names: ['mara'] });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  const end = Date.now() + 15000;
  for (;;) {
    const res = await fetch(base + '/api/agents/account-moves/' + encodeURIComponent(r.body.id));
    const m = await res.json();
    if (m.done) return m.agents[0];
    if (Date.now() > end) throw new Error('the move did not finish: ' + JSON.stringify(m));
    await new Promise((x) => setTimeout(x, 50));
  }
}

test('one agent, asked to watch: a new session at a startup question is said as stopped there', { skip: SKIP_PANE }, async (t) => {
  const calls = world(t, { screen: NOTICE });
  const r = await moveOne({ watch: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(calls.restart, 1);
  assert.equal(r.body.outcome, 'changed');
  assert.equal(r.body.reached, 'dialog', JSON.stringify(r.body));
  assert.match(r.body.because, /^mara runs on Spare now\. It started again, but it stopped at a question: it is asking whether to keep its old setting/);
  assert.doesNotMatch(r.body.because, /look idle/);
});

test('CONTROL: one agent, asked to watch, no question on screen: the old words, and reached says prompt', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: BOX });
  const r = await moveOne({ watch: true });
  assert.equal(r.body.reached, 'prompt', JSON.stringify(r.body));
  assert.equal(r.body.because, 'mara runs on Spare now. ' + IDLE + ' Everything it has done comes with it.');
});

test('CONTROL: a box under the OLD pid is the old session\'s, never read as the new one at its prompt', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: BOX, pids: () => '100' });
  const r = await moveOne({ watch: true });
  assert.equal(r.body.reached, 'unsure', JSON.stringify(r.body));
  assert.match(r.body.because, /did not see it reach its prompt within 5 seconds/);
});

test('CONTROL: a caller that does not ask for the watch is answered at once, as before', async (t) => {
  world(t, { screen: NOTICE });
  const t0 = Date.now();
  const r = await moveOne({});
  assert.ok(Date.now() - t0 < 4000, `an unwatched move waited ${Date.now() - t0} ms`);
  assert.equal(r.body.reached, undefined, JSON.stringify(r.body));
  assert.equal(r.body.because, 'mara runs on Spare now. ' + IDLE + ' Everything it has done comes with it.');
});

test('one agent: a restart that did not happen is not watched, and another runner is never watched', async (t) => {
  world(t, { screen: NOTICE, restarted: false });
  let r = await moveOne({ watch: true });
  assert.equal(r.body.outcome, 'partial');
  assert.equal(r.body.reached, undefined);
  assert.match(r.body.because, /could not start it again: its window did not close\./);
  create.readJob = () => ({ runner: 'codex', configDir: '/acct/old' });   // the dialogs and the box are Claude Code's
  removal.restart = () => ({ outcome: removal.OUTCOME.RESTARTED, steps: [] });
  r = await moveOne({ watch: true });
  assert.equal(r.body.outcome, 'changed');
  assert.equal(r.body.reached, undefined, JSON.stringify(r.body));
  assert.match(r.body.because, /look idle/);
});

test('several agents: the move\'s record says where the new session stopped, with no flag asked', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: NOTICE });
  const a = await moveSeveral();
  assert.equal(a.outcome, 'changed', JSON.stringify(a));
  assert.equal(a.reached, 'dialog', JSON.stringify(a));
  assert.match(a.because, /stopped at a question: it is asking whether to keep its old setting/);
  assert.doesNotMatch(a.because, /look idle/);
});

test('CONTROL: several agents, no question on screen: the old words, and the record says prompt', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: BOX });
  const a = await moveSeveral();
  assert.equal(a.reached, 'prompt', JSON.stringify(a));
  assert.equal(a.because, 'mara runs on Spare now. ' + IDLE + ' Everything it has done comes with it.');
});

test('the move\'s deps: nothing to watch for another runner or an agent with no window; a dry-run restart is never watched', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: NOTICE });
  const d = boardModule._accountMoveDepsForTest();
  assert.equal(typeof d.settle.before, 'function');
  const watch = await d.settle.before('mara');
  assert.ok(watch && watch.target && watch.pid === '100', JSON.stringify(watch));
  assert.equal(await d.settle.before('nobody-here'), null, 'an agent with no card has no pane to watch');
  assert.equal(await d.settle.after(watch, { outcome: removal.OUTCOME.RESTARTED, dryRun: true }), null, 'a dry run restarted nothing');
  assert.equal(await d.settle.after(null, { outcome: removal.OUTCOME.RESTARTED }), null);
  create.readJob = () => ({ runner: 'codex' });
  assert.equal(await d.settle.before('mara'), null, 'the startup dialogs and the input box are Claude Code\'s');
  // Review 6: null is "nothing to watch" only. A read that fails rejects, which the move words as "could not watch".
  create.readJob = () => null;
  assert.equal(await d.settle.before('mara'), null, 'an agent with no job has nothing to watch');
  create.readJob = () => { throw new Error('its launch job could not be read'); };
  await assert.rejects(Promise.resolve().then(() => d.settle.before('mara')), /could not be read/, 'a job that cannot be read was taken for nothing to watch');
  create.readJob = () => ({ runner: 'claude' });
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...realPlatform, value: 'win32' });
  try { assert.equal(await d.settle.before('mara'), null, 'a Windows agent has no pane: nothing to watch, and nothing read'); }
  finally { Object.defineProperty(process, 'platform', realPlatform); }
  assert.ok(await d.settle.before('mara'), 'CONTROL: the same agent is watched here once the platform is put back');
});

test('review 6: a board that cannot read its agents before the restart says it could not watch, never "idle"', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: BOX });
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('async function moveWatchBefore(name)');
  const body = src.slice(at, src.indexOf('\n}', at));
  assert.match(body, /if \(!Array\.isArray\(roster\)\) throw new Error\(/, 'a roster that could not be built is taken for no card');
  assert.doesNotMatch(body, /catch/, 'a failed read is swallowed into "nothing to watch"');
  // The same fault end to end, through the move: its job cannot be read when the pane is looked up.
  let reads = 0;
  create.readJob = () => { reads += 1; if (reads > 1) throw new Error('its launch job could not be read'); return { runner: 'claude', configDir: '/acct/old' }; };
  const a = await moveSeveral();
  assert.equal(a.outcome, 'changed', JSON.stringify(a));
  assert.equal(a.reached, 'unsure', JSON.stringify(a));
  assert.match(a.because, /Kosmos could not watch it reach its prompt, so look at it before you send it anything\./);
  assert.doesNotMatch(a.because, /look idle/);
});

test('the several-agents move reads the pane off the board\'s thread: no synchronous tmux read during its watch', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: NOTICE });
  /* Two guards, each for what the other cannot see. The COUNTER sees the watch's own reads (switchsettle reads through
     status.captureAnsi and status.panePid when it is handed none; measured: 4 calls with the async reads taken away).
     It cannot see a read server.js makes through its own imported panePid, or a snapshot built holding the board, so
     the SOURCE check below is the only guard for the read before the restart. */
  const real = { captureAnsi: status.captureAnsi, panePid: status.panePid };
  let sync = 0;
  status.captureAnsi = (...a) => { sync += 1; return real.captureAnsi(...a); };
  status.panePid = (...a) => { sync += 1; return real.panePid(...a); };
  t.after(() => Object.assign(status, real));
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('async function moveWatchBefore(name)');
  assert.ok(at > 0, 'CONTROL: the move\'s own readers were not found');
  const body = src.slice(at, src.indexOf('\n/*', at + 10));
  assert.match(body, /panePidAsync\(target\)/);
  assert.match(body, /captureAnsiAsync\(t\)/);
  assert.match(body, /await safeRosterUnheld\(\)/, 'the roster is built holding the board');
  assert.doesNotMatch(body, /switchWatchBefore\(|[^.]panePid\(|safeRoster\(\)/, 'the move reads a pane synchronously');
  const a = await moveSeveral();
  assert.equal(a.reached, 'dialog', JSON.stringify(a));
  assert.equal(sync, 0, 'the several-agents move made ' + sync + ' synchronous pane reads through engine/status');
});

test('review 7: a pane whose pid cannot be read before the restart is never watched by "any pid counts"', { skip: SKIP_PANE }, async (t) => {
  // The old session's box under a pid nobody could read: a watch with an empty pid would take it for the new session.
  world(t, { screen: BOX, pids: () => '' });
  const d = boardModule._accountMoveDepsForTest();
  await assert.rejects(Promise.resolve().then(() => d.settle.before('mara')), /its pane could not be read/);
  const a = await moveSeveral();
  assert.equal(a.reached, 'unsure', JSON.stringify(a));
  assert.match(a.because, /Kosmos could not watch it reach its prompt/);
  assert.doesNotMatch(a.because, /look idle/);
  const r = await moveOne({ watch: true });
  assert.equal(r.body.reached, 'unsure', JSON.stringify(r.body));
  assert.match(r.body.because, /Kosmos could not watch it reach its prompt/);
  assert.doesNotMatch(r.body.because, /look idle/);
});

test('review 8: the one-agent route keeps the same three answers: nothing to watch on Windows, a failed read is never "ready"', { skip: SKIP_PANE }, async (t) => {
  world(t, { screen: NOTICE });
  // Windows: no pane to read, so nothing to watch: the old words, as the several-agents move says there.
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...realPlatform, value: 'win32' });
  let r;
  try { r = await moveOne({ watch: true }); } finally { Object.defineProperty(process, 'platform', realPlatform); }
  assert.equal(r.body.reached, undefined, JSON.stringify(r.body));
  assert.equal(r.body.because, 'mara runs on Spare now. ' + IDLE + ' Everything it has done comes with it.');
  // CONTROL: the same move here, platform put back, is watched and says where it stopped.
  r = await moveOne({ watch: true });
  assert.equal(r.body.reached, 'dialog', JSON.stringify(r.body));
  // A job that cannot be read when the pane is looked up: a failed read, said as not watched, never as ready.
  create.readJob = () => { throw new Error('its launch job could not be read'); };
  r = await moveOne({ watch: true });
  assert.equal(r.body.outcome, 'changed', JSON.stringify(r.body));
  assert.equal(r.body.reached, 'unsure', JSON.stringify(r.body));
  assert.match(r.body.because, /Kosmos could not watch it reach its prompt/);
  assert.doesNotMatch(r.body.because, /look idle/);
  // And the source: the one-agent read tells a roster that could not be built from a card that is not there.
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('function moveOneWatchBefore(name)');
  assert.ok(at > 0, 'CONTROL: the one-agent read was not found');
  assert.match(src.slice(at, at + 900), /if \(!Array\.isArray\(roster\)\) return \{ failed: true \};/);
  assert.match(src.slice(at, at + 900), /if \(process\.platform === 'win32'\) return null;/);
});
