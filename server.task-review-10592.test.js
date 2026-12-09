'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10592: POST /api/project/:id/task/:n/review records a review on a task as its own event. An agent on the
 * project records one with its own token: one `reviewed` row naming it, with the outcome, scope, version, fingerprint
 * and note, and NOTHING else changes (not built, the built mark of another agent kept, the checks untouched). The
 * screen, an unnamed caller and an agent not on the project are refused (403), a bad body is a 400, a missing project
 * or task a 404, and no refusal writes a row. The day view (feedbackday.taskChanges) lists the reviewer's task with its
 * outcome, which a message never did.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test server.task-review-10592.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskreview-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, boardAuthState, setTaskMsgCapForTests } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});
const taskchat = require('./engine/taskchat');
const feedbackday = require('./engine/feedbackday');

async function post(p, body, headers = {}) {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const review = (id, n, body, headers) => post(`/api/project/${encodeURIComponent(id)}/task/${n}/review`, body, headers);
const reviews = (id, n) => taskchat.read(id, n).filter((r) => r && r.kind === 'reviewed');
const taskOf = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
function freshTask(fields = {}) {
  const p = projects.create({ name: 'Review ' + Math.random().toString(36).slice(2) });
  projects.mutate(p.id, (x) => ({ ...x, agents: ['mara', 'leo'] }));
  return { id: p.id, n: tasks.create(p.id, { sentence: 'Write the copy', made: { via: 'process', by: 'mara' }, doneWhen: ['it builds'], ...fields }).number };
}
const BOARD = 'BOARDTOKEN_test_10592_review_0123456789abcd';
function agents(t) {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('leo', { state: 'idle' }), fleet.agent('otto', { state: 'idle' }), fleet.agent('kai', { state: 'idle' })]);
  const was = { on: boardAuthState.on, token: boardAuthState.token };
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  t.after(() => { boardAuthState.on = was.on; boardAuthState.token = was.token; board.restore(); });
  return { mara: sendertoken.mint('mara').token, leo: sendertoken.mint('leo').token, otto: sendertoken.mint('otto').token, kai: sendertoken.mint('kai').token };
}
const SCREEN = { 'sec-fetch-site': 'same-origin' };
const FP = 'sha256:' + 'ab'.repeat(32);

test('an agent on the project records a review with its own token: one row naming it, and the task as it was', async (t) => {
  const { id, n } = freshTask();
  const tok = agents(t);
  const before = taskOf(id, n);
  const w = await review(id, n, { outcome: 'changes', note: 'the totals are off', scope: 'the export step', version: 'abc1234', fingerprint: FP },
    { 'x-kosmos-agent-token': tok.leo });
  assert.equal(w.status, 200, JSON.stringify(w.json));
  assert.deepEqual([w.json.ok, w.json.number, w.json.outcome], [true, n, 'changes']);
  const rows = reviews(id, n);
  assert.equal(rows.length, 1);
  const { at, ...row } = rows[0];
  assert.ok(at, 'the row is dated');
  assert.deepEqual(row, { kind: 'reviewed', by: 'leo', outcome: 'changes', scope: 'the export step', version: 'abc1234', fingerprint: FP, note: 'the totals are off' });
  const after = taskOf(id, n);
  assert.equal(tasks.taskState(after), tasks.taskState(before));
  assert.notEqual(tasks.taskState(after), 'built', 'CONTROL: not marked built');
  assert.deepEqual(after, before, 'nothing on the task itself changed');
});

test('a review leaves another agent\'s built mark as it was (the trap: a check used to be a built mark)', async (t) => {
  const { id, n } = freshTask();
  const tok = agents(t);
  tasks.setBuilt(id, n, { by: 'mara', note: 'done' });
  const before = taskOf(id, n);
  assert.equal(tasks.taskState(before), 'built', 'CONTROL: the builder marked it built');
  const w = await review(id, n, { outcome: 'approved' }, { 'x-kosmos-agent-token': tok.leo });
  assert.equal(w.status, 200, JSON.stringify(w.json));
  assert.deepEqual(taskOf(id, n), before, 'still the builder\'s mark, by the builder');
  assert.deepEqual(reviews(id, n).map((r) => [r.by, r.outcome, 'note' in r, 'scope' in r]), [['leo', 'approved', false, false]]);
});

test('the screen, an unnamed caller and an agent not on the project are refused (403), and no row is written', async (t) => {
  const { id, n } = freshTask();
  const screen = await review(id, n, { outcome: 'approved' }, SCREEN);
  assert.equal(screen.status, 403, JSON.stringify(screen.json));
  assert.match(screen.json.error, /recorded by an agent/);
  const tok = agents(t);
  // The board token alone opens the door but names no agent: a review with no reviewer is no record.
  const unnamed = await review(id, n, { outcome: 'approved' }, { 'x-kosmos-board-token': BOARD });
  assert.equal(unnamed.status, 403, JSON.stringify(unnamed.json));
  assert.match(unnamed.json.error, /names its reviewer/);
  const none = await review(id, n, { outcome: 'approved' });
  // The board's own sign-in answers this one before the route; the unnamed arm above is the route's refusal.
  assert.equal(none.status, 403, 'no token at all: ' + JSON.stringify(none.json));
  const otto = await review(id, n, { outcome: 'approved' }, { 'x-kosmos-agent-token': tok.otto });
  assert.equal(otto.status, 403, JSON.stringify(otto.json));
  assert.match(otto.json.error, /not on this project, so it cannot review its tasks/);
  assert.deepEqual(reviews(id, n), []);
  const w = await review(id, n, { outcome: 'finding', note: 'x' }, { 'x-kosmos-agent-token': tok.mara });
  assert.equal(w.status, 200, 'CONTROL: an agent on it is recorded: ' + JSON.stringify(w.json));
  assert.equal(reviews(id, n).length, 1);
});

test('a bad body is a 400, a missing project or task a 404, and none writes a row', async (t) => {
  const { id, n } = freshTask();
  const tok = agents(t);
  const h = { 'x-kosmos-agent-token': tok.leo };
  const bad = [
    {}, { outcome: 'ok' }, { outcome: 'constructor' }, { outcome: 'approved', note: 5 }, { outcome: 'approved', scope: ['x'] },
    { outcome: 'approved', scope: 'x'.repeat(201) }, { outcome: 'approved', version: 'v'.repeat(121) }, { outcome: 'approved', note: 'n'.repeat(2001) },
    { outcome: 'approved', scope: 'two\nlines' }, { outcome: 'approved', fingerprint: 'sha256:xyz' }, { outcome: 'approved', fingerprint: 7 },
  ];
  for (const body of bad) {
    const r = await review(id, n, body, h);
    assert.equal(r.status, 400, JSON.stringify(body) + ' ' + JSON.stringify(r.json));
    assert.match(r.json.error, /so that review was not recorded$/);
  }
  assert.equal((await review(id, 999, { outcome: 'approved' }, h)).status, 404);
  assert.equal((await review('no-such-project', 1, { outcome: 'approved' }, h)).status, 404);
  assert.deepEqual(reviews(id, n), []);
  const edge = await review(id, n, { outcome: 'approved', scope: 'x'.repeat(200), version: 'v'.repeat(120), note: 'n'.repeat(2000) }, h);
  assert.equal(edge.status, 200, 'CONTROL: each field at its limit is taken: ' + JSON.stringify(edge.json));
});

test('the day view lists a review-only day with its outcome; a message on the same day still counts as nothing', async (t) => {
  const { id, n } = freshTask();
  const tok = agents(t);
  tasks.say(id, n, 'looking at it now', { by: 'leo' });
  const day = new Date().toISOString().slice(0, 10);
  const changes = () => feedbackday.taskChanges(fs.readdirSync(taskchat.taskChatsDir()), (p, k) => taskchat.read(p, k), ['leo'], day, (d) => d.toISOString().slice(0, 10))
    .filter((c) => c.project === id);
  assert.deepEqual(changes(), [], 'CONTROL: a message alone is no change');
  assert.equal((await review(id, n, { outcome: 'approved' }, { 'x-kosmos-agent-token': tok.leo })).status, 200);
  assert.equal((await review(id, n, { outcome: 'changes' }, { 'x-kosmos-agent-token': tok.leo })).status, 200);
  assert.deepEqual(changes(), [{ project: id, number: n, kinds: ['reviewed: approved', 'reviewed: changes asked'] }]);
});

test('reviews spend the task-message valve: past the agent\'s cap a review is a 429 and writes no row', async (t) => {
  const { id, n } = freshTask();
  projects.mutate(id, (x) => ({ ...x, agents: [...x.agents, 'kai'] }));
  const tok = agents(t);
  setTaskMsgCapForTests(2);
  t.after(() => setTaskMsgCapForTests());
  const h = { 'x-kosmos-agent-token': tok.kai };   // kai sends nothing in any other test, so its count starts at 0
  for (const i of [0, 1]) {
    const r = await review(id, n, { outcome: 'finding', note: 'pass ' + i }, h);
    assert.equal(r.status, 200, 'CONTROL: under the cap is recorded: ' + JSON.stringify(r.json));
  }
  const third = await review(id, n, { outcome: 'finding', note: 'pass 2' }, h);
  assert.equal(third.status, 429, JSON.stringify(third.json));
  assert.match(third.json.error, /^reviews count with task messages: /);
  assert.doesNotMatch(third.json.error, /screen/, 'the screen records no review, so it is not offered');
  assert.deepEqual(reviews(id, n).map((r) => r.note), ['pass 0', 'pass 1'], 'the refused review wrote no row');
});

test('a review that asks for changes is new input since built; an approval is not', async (t) => {
  const { id, n } = freshTask();
  const tok = agents(t);
  tasks.setBuilt(id, n, { by: 'mara', note: 'done' });
  const since = () => tasks.builtInputSinceOf(taskOf(id, n), taskchat.read(id, n));
  assert.equal(since(), null, 'CONTROL: nothing since the mark');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal((await review(id, n, { outcome: 'approved' }, { 'x-kosmos-agent-token': tok.leo })).status, 200);
  assert.equal(since(), null, 'an approval asks the builder for nothing');
  assert.equal((await review(id, n, { outcome: 'changes', note: 'fix the totals' }, { 'x-kosmos-agent-token': tok.leo })).status, 200);
  assert.equal(since(), reviews(id, n)[1] ? taskchat.read(id, n).filter((r) => r.kind === 'reviewed')[1].at : 'missing', 'the changes review is the new input');
});

test('the agent whose built mark the task carries cannot review it (409); another agent can', async (t) => {
  const { id, n } = freshTask();
  const tok = agents(t);
  tasks.setBuilt(id, n, { by: 'mara', note: 'done' });
  const own = await review(id, n, { outcome: 'approved' }, { 'x-kosmos-agent-token': tok.mara });
  assert.equal(own.status, 409, JSON.stringify(own.json));
  assert.match(own.json.error, /you marked it built, so a review by you is not a second look/);
  assert.equal(reviews(id, n).length, 0, 'no row');
  const other = await review(id, n, { outcome: 'approved' }, { 'x-kosmos-agent-token': tok.leo });
  assert.equal(other.status, 200, 'CONTROL: another agent is recorded');
});

test('a reviewer named by its pane (no token) is recorded; a placeholder copied from the guide is refused', async (t) => {
  const { id, n } = freshTask();
  agents(t);
  const h = { 'x-kosmos-board-token': BOARD };
  const byPane = await review(id, n, { outcome: 'finding', note: 'the export drops a row', from_pane: 'leo-discord:0.0' }, h);
  assert.equal(byPane.status, 200, JSON.stringify(byPane.json));
  assert.equal(reviews(id, n).at(-1).by, 'leo', 'the pane named leo');
  const nobody = await review(id, n, { outcome: 'finding', from_pane: 'nobody-here:9.9' }, h);
  assert.equal(nobody.status, 403, 'CONTROL: a pane naming nobody is refused');
  for (const field of ['note', 'scope', 'version']) {
    const r = await review(id, n, { outcome: 'approved', [field]: '<what you reviewed>', from_pane: 'leo-discord:0.0' }, h);
    assert.equal(r.status, 400, field + ': ' + JSON.stringify(r.json));
    assert.match(r.json.error, /still the placeholder/);
  }
  const filled = await review(id, n, { outcome: 'approved', scope: '<b> tags in the export', from_pane: 'leo-discord:0.0' }, h);
  assert.equal(filled.status, 200, 'CONTROL: words that only contain angle brackets are words');
  assert.equal(reviews(id, n).length, 2);
});

test('a finding review is new input since built, as a changes review is', async (t) => {
  const { id, n } = freshTask();
  const tok = agents(t);
  tasks.setBuilt(id, n, { by: 'mara', note: 'done' });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal((await review(id, n, { outcome: 'finding', note: 'one row short' }, { 'x-kosmos-agent-token': tok.leo })).status, 200);
  const at = taskchat.read(id, n).filter((r) => r.kind === 'reviewed')[0].at;
  assert.equal(tasks.builtInputSinceOf(taskOf(id, n), taskchat.read(id, n)), at);
});
