'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11664 (feedback): the task list across projects showed only open tasks and never said so, a row showed one
 * state when the task was in two, and nothing said whether a member and a non-member read the same rows.
 *   state=every   on the across list (all=1, or project=X with mine=1, and order=state): every group in one read, the
 *                 answer marked listState 'every'. Anywhere else, and with quietDays, it is refused.
 *   group, labels on every across row: the group the row is listed under, and every state word it carries
 *                 (tasks.listLabels), so a task held and built says both.
 *
 * Same harness as server.tasks-across-7057.test.js: the board boots fully sandboxed, then enforces a board token.
 *
 *   node --test server.tasks-every-11664.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tasksevery-11664-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');
const projectsEngine = require('./engine/projects');
const tasks = require('./engine/tasks');
const tasklist = require('./engine/tasklist');

const BOARD = 'BOARDTOKEN_test_11664_every_0123456789abcdef';
let base;
const tokens = {};

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  for (const name of ['member-11664', 'outsider-11664']) {
    const a = sendertoken.mint(name);
    assert.ok(a.ok, 'could not mint the agent token for ' + name);
    tokens[name] = a.token;
  }
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function call(p, headers) {
  const res = await fetch(base + p, { headers });
  const text = await res.text().catch(() => '');
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { code: res.status, text, json };
}
const asBoard = { 'x-kosmos-board-token': BOARD };
const asBoth = (name) => ({ ...asBoard, 'x-kosmos-agent-token': tokens[name] });
const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();

/* One project member-11664 is on and outsider-11664 is not, with a task in each group and one held and built at once;
   a project nobody here is on; an archived one. Nobody here holds any task, so each agent reads the same groups. */
function withProjects(t) {
  const realAll = projectsEngine.readAll;
  projectsEngine.readAll = () => [
    { id: 'every11664', name: 'Every', agents: ['member-11664'], tasks: [
      { number: 1, sentence: 'plain open', state: 'open', createdAt: ago(2) },
      { number: 2, sentence: 'held and built', state: 'open', createdAt: ago(9), onHold: true, builtAt: ago(3), builtBy: 'someone-else' },
      { number: 3, sentence: 'only built', state: 'open', createdAt: ago(8), builtAt: ago(1), builtBy: 'someone-else' },
      { number: 4, sentence: 'finished', state: 'closed', isClosed: true, createdAt: ago(20), closedAt: ago(10) },
      { number: 5, sentence: 'only held', state: 'open', createdAt: ago(5), onHold: true },
    ] },
    { id: 'other11664', name: 'Other', agents: ['someone-else'], tasks: [
      { number: 1, sentence: 'nobody here is on it', state: 'open', createdAt: ago(4) },
    ] },
    { id: 'gone11664', name: 'Gone', agents: ['member-11664'], archived: true, tasks: [
      { number: 1, sentence: 'archived away', state: 'open', createdAt: ago(60) },
    ] },
  ];
  t.after(() => { projectsEngine.readAll = realAll; });
}
const said = (r) => (r.json && Array.isArray(r.json.tasks) ? r.json.tasks.map((x) => x.sentence) : null);
const rowOf = (r, sentence) => r.json.tasks.find((x) => x.sentence === sentence);

test('board: state=every lists every group in one read, each row with its group and all its labels', async (t) => {
  withProjects(t);
  const r = await call('/api/tasks?all=1&order=state&state=every', asBoard);
  assert.equal(r.code, 200, r.text.slice(0, 200));
  assert.equal(r.json.listState, 'every');
  for (const want of ['plain open', 'held and built', 'only built', 'finished', 'only held', 'nobody here is on it']) assert.ok(said(r).includes(want), want + ' missing: ' + said(r));
  assert.ok(!said(r).includes('archived away'), 'an archived project was listed');
  const look = (s) => { const x = rowOf(r, s); return [x.group, x.labels]; };
  assert.deepEqual(look('plain open'), ['open', ['open']]);
  assert.deepEqual(look('held and built'), ['held', ['held', 'built']], 'a task held and built must say both');
  assert.deepEqual(look('only built'), ['built', ['built']]);
  assert.deepEqual(look('finished'), ['done', ['done']]);
  assert.deepEqual(look('only held'), ['held', ['held']]);
  // In the board's list order: open, built, held, done.
  const order = r.json.tasks.filter((x) => x.projectId === 'every11664').map((x) => x.group);
  assert.deepEqual(order, [...order].sort((a, b) => tasklist.EVERY_GROUPS.indexOf(a) - tasklist.EVERY_GROUPS.indexOf(b)), 'rows out of group order: ' + order);
  /* CONTROL: one group still lists only that group, and its rows carry the labels too. */
  const held = await call('/api/tasks?all=1&order=state&state=held', asBoard);
  assert.equal(held.json.listState, 'held');
  assert.deepEqual(said(held).filter((s) => s !== 'nobody here is on it').sort(), ['held and built', 'only held']);
  assert.deepEqual(rowOf(held, 'held and built').labels, ['held', 'built']);
});

test('board: state=every goes only with the list across projects, and never with quietDays', async (t) => {
  withProjects(t);
  for (const q of ['project=every11664&order=state&state=every', 'all=1&state=every', 'state=every&order=state']) {
    const r = await call('/api/tasks?' + q, asBoard);
    assert.equal(r.code, 400, q + ' ' + r.text.slice(0, 160));
    assert.match(r.json.error, /every state goes with the task list across projects/, q);
  }
  const quiet = await call('/api/tasks?all=1&order=state&state=every&quietDays=7', asBoard);
  assert.equal(quiet.code, 400, quiet.text.slice(0, 160));
  assert.match(quiet.json.error, /only open tasks are listed by how quiet they are/);
  /* CONTROL: the refusals are about every; the same requests with a real group are answered. */
  assert.equal((await call('/api/tasks?project=every11664&order=state&state=done', asBoard)).code, 200);
  assert.equal((await call('/api/tasks?all=1&order=state&state=open&quietDays=7', asBoard)).code, 200);
});

test('board: a member and a non-member read the same rows for a project both can read', async (t) => {
  withProjects(t);
  const shape = (r) => r.json.tasks.filter((x) => x.projectId === 'every11664')
    .map((x) => [x.number, x.group, JSON.stringify(x.labels), x.sentence]);
  const member = await call('/api/tasks?all=1&order=state&state=every&every=1', asBoth('member-11664'));
  const outsider = await call('/api/tasks?all=1&order=state&state=every&every=1', asBoth('outsider-11664'));
  assert.equal(member.code, 200, member.text.slice(0, 160));
  assert.equal(outsider.code, 200, outsider.text.slice(0, 160));
  assert.equal(shape(member).length, 5, 'the member did not read the project: ' + JSON.stringify(shape(member)));
  assert.deepEqual(shape(outsider), shape(member));
  // Only the mark differs: the non-member's rows say so, the member's do not.
  assert.ok(outsider.json.tasks.filter((x) => x.projectId === 'every11664').every((x) => x.notMember === true));
  assert.ok(member.json.tasks.filter((x) => x.projectId === 'every11664').every((x) => x.notMember !== true));
});

test('engine: listLabels names every state a task is in, the group first', () => {
  assert.deepEqual(tasks.listLabels({ number: 1 }), ['open']);
  assert.deepEqual(tasks.listLabels({ onHold: true, builtAt: '2026-12-20T00:00:00Z' }), ['held', 'built']);
  assert.deepEqual(tasks.listLabels({ builtAt: '2026-12-20T00:00:00Z' }), ['built']);
  assert.deepEqual(tasks.listLabels({ isClosed: true, onHold: true, builtAt: '2026-12-20T00:00:00Z' }), ['done']);
  assert.deepEqual(tasks.listLabels({ projectPaused: true }), ['held']);
  assert.deepEqual(tasks.listLabels(null), ['open']);
  // Read for one agent, another holder's mark is not built for it while it holds an open part (as listGroup reads it).
  const shared = { builtAt: '2026-12-20T00:00:00Z', builtBy: 'ada', whoNames: ['ada', 'otto'] };
  assert.equal(tasks.listGroup(shared, 'otto') === 'built', tasks.listLabels(shared, 'otto').includes('built'));
  // The first label is always the group the row is listed under.
  for (const x of [{}, { onHold: true }, { builtAt: 'x' }, { onHold: true, builtAt: 'x' }, { isClosed: true }]) {
    assert.equal(tasks.listLabels(x)[0], tasks.listGroup(x), JSON.stringify(x));
  }
});

test('engine: the every list names each row\'s group, its other labels, and counts each group', () => {
  const T = (o) => ({ projectId: 'web', number: 1, sentence: 'Fix it', whoNames: ['ada'], ...o });
  const body = { all: true, listState: 'every', count: 4, tasks: [
    T({ group: 'open', labels: ['open'] }),
    T({ number: 2, group: 'held', labels: ['held', 'built'] }),
    T({ number: 3, projectId: 'shop', group: 'done', labels: ['done'] }),
    T({ number: 4, group: 'held', labels: ['held', 'held', 'sparkly'] }),
  ] };
  assert.deepEqual(tasklist.acrossLines(body, 'every', {}).lines, [
    'web  #1  open  ada  Fix it',
    'web  #2  held, built  ada  Fix it',
    'shop  #3  done  ada  Fix it',
    'web  #4  held  ada  Fix it',
    '4 tasks across 2 projects: 1 open, 2 held, 1 done.',
  ]);
  // A one-state list also shows the other labels, and ends by saying what it leaves out.
  const held = tasklist.acrossLines({ all: true, listState: 'held', count: 1, tasks: [T({ number: 2, labels: ['held', 'built'] })] }, 'blocked', {}).lines;
  assert.deepEqual(held, ['web  #2  blocked, built  ada  Fix it', '1 blocked task across 1 project.',
    'Open, built and finished tasks are not on this list: kosmos task list --all --state every']);
  // An empty every list, for every project and for one agent's own.
  assert.deepEqual(tasklist.acrossLines({ all: true, listState: 'every', count: 0, tasks: [] }, 'every', {}).lines, ['No tasks in any project.']);
  assert.deepEqual(tasklist.acrossLines({ mine: true, listState: 'every', count: 0, tasks: [] }, 'every', { project: 'web', mine: true }).lines, ['No tasks of yours in web.']);
  /* An older board answers state=every with a one-group list: refused, never printed as every state. */
  const older = tasklist.acrossLines({ all: true, listState: 'open', count: 1, tasks: [T({})] }, 'every', {});
  assert.equal(older.rc, 1);
  assert.match(older.lines[0], /older than --state every/);
});
