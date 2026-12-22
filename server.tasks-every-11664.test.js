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
   a project nobody here is on; an archived one. member-11664 holds only #1 (open) and #4 (finished), so no task's group
   depends on who reads it, and each agent reads the same groups. */
function withProjects(t) {
  const realAll = projectsEngine.readAll;
  projectsEngine.readAll = () => [
    { id: 'every11664', name: 'Every', agents: ['member-11664'], tasks: [
      { number: 1, sentence: 'plain open', state: 'open', createdAt: ago(2), who: 'member-11664' },
      { number: 2, sentence: 'held and built', state: 'open', createdAt: ago(9), onHold: true, builtAt: ago(3), builtBy: 'someone-else' },
      { number: 3, sentence: 'only built', state: 'open', createdAt: ago(8), builtAt: ago(1), builtBy: 'someone-else' },
      { number: 4, sentence: 'finished', state: 'closed', isClosed: true, createdAt: ago(20), closedAt: ago(10), who: 'member-11664' },
      { number: 5, sentence: 'only held', state: 'open', createdAt: ago(5), onHold: true },
      { number: 6, sentence: 'finished long ago', state: 'closed', isClosed: true, createdAt: ago(40), closedAt: ago(30) },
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
  // Finished rows come newest first on this list: #4 closed ten days ago, #6 thirty, so #4 leads whatever order the tasks
  // are stored or numbered in.
  assert.deepEqual(r.json.tasks.filter((x) => x.group === 'done' && x.projectId === 'every11664').map((x) => x.sentence), ['finished', 'finished long ago']);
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
  assert.equal(shape(member).length, 6, 'the member did not read the project: ' + JSON.stringify(shape(member)));
  assert.deepEqual(shape(outsider), shape(member));
  // Only the mark differs: the non-member's rows say so, the member's do not.
  assert.ok(outsider.json.tasks.filter((x) => x.projectId === 'every11664').every((x) => x.notMember === true));
  assert.ok(member.json.tasks.filter((x) => x.projectId === 'every11664').every((x) => x.notMember !== true));
});

test('board: one project with mine=1 and state=every lists every state of the caller\'s own tasks there', async (t) => {
  withProjects(t);
  const r = await call('/api/tasks?project=every11664&mine=1&order=state&state=every', asBoth('member-11664'));
  assert.equal(r.code, 200, r.text.slice(0, 200));
  assert.equal(r.json.listState, 'every');
  assert.equal(r.json.mine, true);
  assert.deepEqual(r.json.tasks.map((x) => [x.number, x.group]), [[1, 'open'], [4, 'done']]);
  /* CONTROL: without mine=1 the same request is refused (every goes with the list across projects), so the answer above
     came from the --mine form and not from a one-project list that ignored the word. */
  assert.equal((await call('/api/tasks?project=every11664&order=state&state=every', asBoth('member-11664'))).code, 400);
});

test('board: a list of every state sends the newest 20 done tasks and counts them all; a done list sends every one', async (t) => {
  const realAll = projectsEngine.readAll;
  // 23 done tasks, stored oldest-closed LAST, so only the sort puts #23..#4 first; and one open.
  const done = Array.from({ length: 23 }, (_, i) => ({ number: i + 1, sentence: 'done ' + (i + 1), state: 'closed', isClosed: true,
    createdAt: ago(100), closedAt: ago(50 - (i + 1)) }));
  // A second project whose only task is the oldest-finished: it is not sent, and the footer still counts its project.
  projectsEngine.readAll = () => [{ id: 'cap11664', name: 'Cap', agents: ['member-11664'], tasks: done.concat([{ number: 99, sentence: 'open one', state: 'open', createdAt: ago(1) }]) },
    { id: 'old11664', name: 'Old', agents: ['member-11664'], tasks: [{ number: 1, sentence: 'long done', state: 'closed', isClosed: true, createdAt: ago(300), closedAt: ago(200) }] }];
  t.after(() => { projectsEngine.readAll = realAll; });
  const r = await call('/api/tasks?all=1&order=state&state=every', asBoard);
  assert.equal(r.code, 200, r.text.slice(0, 200));
  const sent = r.json.tasks.filter((x) => x.projectId === 'cap11664');
  assert.deepEqual(sent.filter((x) => x.group === 'done').map((x) => x.number), Array.from({ length: 20 }, (_, i) => 23 - i));
  assert.equal(r.json.doneCount, 24);
  assert.equal(r.json.projectCount, 2);
  assert.ok(!r.json.tasks.some((x) => x.projectId === 'old11664'), 'the oldest-finished task was sent');
  assert.equal(r.json.count, r.json.tasks.length, 'count is the rows sent, so the printer never reads the cap as rows lost');
  // The printer says how many there are and where the rest are, and counts all 23 in the footer.
  const lines = tasklist.acrossLines(r.json, 'every', {}).lines;
  assert.ok(lines.includes('25 tasks across 2 projects: 1 open, 24 done.'), lines.join('\n'));
  assert.ok(lines.includes('Showing the 20 most recently finished of 24 done tasks. All of a project\'s: kosmos task list <project-id> --state done'), lines.join('\n'));
  assert.ok(!lines.some((l) => /The board counted/.test(l)), lines.join('\n'));
  /* CONTROL: the done list of its own still sends all 23, and no doneCount. */
  const d = await call('/api/tasks?all=1&order=state&state=done', asBoard);
  assert.equal(d.json.tasks.filter((x) => x.projectId === 'cap11664').length, 23);
  assert.equal(d.json.doneCount, undefined);
});

test('engine: listLabels names every state a task is in, and always the group the row is listed under', () => {
  assert.deepEqual(tasks.listLabels({ number: 1 }), ['open']);
  assert.deepEqual(tasks.listLabels({ onHold: true, builtAt: '2026-12-20T00:00:00Z' }), ['held', 'built']);
  assert.deepEqual(tasks.listLabels({ builtAt: '2026-12-20T00:00:00Z' }), ['built']);
  assert.deepEqual(tasks.listLabels({ isClosed: true, onHold: true, builtAt: '2026-12-20T00:00:00Z' }), ['done']);
  assert.deepEqual(tasks.listLabels({ projectPaused: true }), ['held']);
  assert.deepEqual(tasks.listLabels(null), ['open']);
  // Read for one agent, another holder's mark is not built for it while it holds an open part (as listGroup reads it).
  const shared = { builtAt: '2026-12-20T00:00:00Z', builtBy: 'ada', whoNames: ['ada', 'otto'] };
  assert.equal(tasks.listGroup(shared, 'otto') === 'built', tasks.listLabels(shared, 'otto').includes('built'));
  // The group the row is listed under is always among its labels. Not always first: a built task in a paused project is
  // listed as built (listGroup reads built before the pause) and labelled held, built, so its row reads "built, held".
  for (const x of [{}, { onHold: true }, { builtAt: 'x' }, { onHold: true, builtAt: 'x' }, { isClosed: true }, { projectPaused: true }, { projectPaused: true, builtAt: 'x' }]) {
    assert.ok(tasks.listLabels(x).includes(tasks.listGroup(x)), JSON.stringify(x));
  }
  assert.deepEqual(tasks.listLabels({ projectPaused: true, builtAt: 'x' }), ['held', 'built']);
  assert.equal(tasks.listGroup({ projectPaused: true, builtAt: 'x' }), 'built');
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
    'web  #2  built, held  ada  Fix it',   // kosmos#11743: one fixed order (open, built, held, done), whatever the group
    'shop  #3  done  ada  Fix it',
    'web  #4  held  ada  Fix it',
    '4 tasks across 2 projects: 1 open, 2 held, 1 done.',
  ]);
  // A one-state list also shows the other labels, and ends by saying what it leaves out.
  const held = tasklist.acrossLines({ all: true, listState: 'held', count: 1, tasks: [T({ number: 2, labels: ['held', 'built'] })] }, 'blocked', {}).lines;
  assert.deepEqual(held, ['web  #2  blocked, built  ada  Fix it', '1 blocked task across 1 project.',
    'Tasks listed under open, built or done are not on this list: kosmos task list --all --state every']);
  // An empty every list, for every project and for one agent's own.
  assert.deepEqual(tasklist.acrossLines({ all: true, listState: 'every', count: 0, tasks: [] }, 'every', {}).lines, ['No tasks in any project.']);
  assert.deepEqual(tasklist.acrossLines({ mine: true, listState: 'every', count: 0, tasks: [] }, 'every', { project: 'web', mine: true }).lines, ['No tasks of yours in web.']);
  /* A finished row never says its due date has passed, though a task finished by its parts carries no isClosed. */
  const due = tasklist.acrossLines({ all: true, listState: 'every', count: 1, tasks: [T({ group: 'done', labels: ['done'], dueDate: '2020-01-01', lastActivityAt: null })] }, 'every', {}).lines;
  assert.doesNotMatch(due[0], /passed/, due[0]);
  assert.match(tasklist.acrossLines({ all: true, listState: 'every', count: 1, tasks: [T({ group: 'open', labels: ['open'], dueDate: '2020-01-01', lastActivityAt: null })] }, 'every', {}).lines[0],
    /due 2020-01-01, passed/, 'CONTROL: an open row with the same date says it passed');
  /* A row in no known group prints "?" and is counted, so the footer's parts add up to its total. */
  const odd = tasklist.acrossLines({ all: true, listState: 'every', count: 2, tasks: [T({ number: 1, group: 'open', labels: ['open'] }), T({ number: 2, group: 'later' })] }, 'every', {}).lines;
  assert.ok(odd.includes('2 tasks across 1 project: 1 open, 1 in no known state.'), odd.join('\n'));
  /* A finished row in a paused project waits on nothing; CONTROL: an open row there still says it waits. */
  const paused = (g) => tasklist.acrossLines({ all: true, listState: 'every', count: 1, tasks: [T({ group: g, labels: [g], projectPaused: true, lastActivityAt: new Date().toISOString() })] }, 'every', {}).lines[0];
  assert.doesNotMatch(paused('done'), /waits on/, paused('done'));
  assert.match(paused('held'), /waits on its project being resumed/, 'CONTROL: ' + paused('held'));
  /* An older board answers state=every with a one-group list: refused, never printed as every state. */
  const older = tasklist.acrossLines({ all: true, listState: 'open', count: 1, tasks: [T({})] }, 'every', {});
  assert.equal(older.rc, 1);
  assert.match(older.lines[0], /older than --state every/);
});

test('engine: a list of every state prints at most 20 done rows, counts them all, and says where the rest are', () => {
  const T = (o) => ({ projectId: 'web', sentence: 'Fix it', whoNames: [], ...o });
  const many = [T({ number: 1, group: 'open', labels: ['open'] })];
  for (let i = 0; i < 25; i++) many.push(T({ number: 100 + i, group: 'done', labels: ['done'] }));
  many.push(T({ number: 2, group: 'held', labels: ['held'] }));   // a row after the done ones still prints
  const lines = tasklist.acrossLines({ all: true, listState: 'every', count: many.length, tasks: many }, 'every', {}).lines;
  const rows = lines.filter((l) => /^web  #/.test(l));
  assert.equal(rows.filter((l) => / {2}done {2}/.test(l)).length, 20);
  assert.ok(rows.some((l) => l.startsWith('web  #1  open')) && rows.some((l) => l.startsWith('web  #2  held')), 'a row of another state was dropped');
  assert.ok(rows.some((l) => l.startsWith('web  #119  ')) && !rows.some((l) => l.startsWith('web  #120  ')), 'not the first 20 done rows');
  assert.deepEqual(lines.slice(-2), ['27 tasks across 1 project: 1 open, 1 held, 25 done.',
    'Showing the 20 most recently finished of 25 done tasks. All of a project\'s: kosmos task list <project-id> --state done']);
  assert.ok(!lines.some((l) => /The board counted/.test(l)), 'the cap was read as rows the board did not send');
  /* CONTROL: 20 done rows print whole, with no line about the rest. */
  const twenty = many.filter((x) => x.group !== 'done' || x.number < 120);
  const all20 = tasklist.acrossLines({ all: true, listState: 'every', count: twenty.length, tasks: twenty }, 'every', {}).lines;
  assert.equal(all20.filter((l) => / {2}done {2}/.test(l)).length, 20);
  assert.ok(!all20.some((l) => /^Showing/.test(l)));
  /* One project's --mine list names that project. */
  const one = tasklist.acrossLines({ mine: true, project: 'web', listState: 'every', count: many.length, tasks: many }, 'every', { project: 'web', mine: true }).lines;
  assert.equal(one.at(-1), 'Showing the 20 most recently finished of 25 done tasks. All of a project\'s, everyone\'s, not only yours: kosmos task list web --state done');
});
