'use strict';
/**
 * kosmos#11611 (agent feedback 12-20): an agent holding a task for the person's answer (`kosmos task hold --for-you`)
 * cannot tell "the person has not seen the question" from "seen, not answered". The person's page posts
 * POST /api/project/<id>/task/<n>/hold-shown when it shows the question (web/index.html holdShownSweep), the board keeps
 * the first time (engine/holdtold.js markShown), and the task list both CLIs read says it (onHoldShownAt: a time, or
 * null for not yet; engine/tasklist.js shownWords).
 * Same harness as server.task-seen-6947.test.js, with real projects: markShown reads and writes the registry.
 *
 *   node --test server.hold-shown-11611.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-holdshown-11611-'));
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
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const tasklist = require('./engine/tasklist');

const BOARD = 'BOARDTOKEN_test_11611_holdshown_0123456789ab';
let base;
let agentToken;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const a = sendertoken.mint('asker-agent');
  assert.ok(a.ok, 'could not mint the agent token for the test');
  agentToken = a.token;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function call(p, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(base + p, { method, redirect: 'manual', headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' }, body });
  return { code: res.status, text: await res.text().catch(() => '') };
}
const asBoard = { 'x-kosmos-board-token': BOARD };
// What the person's page sends: the board's own gate, plus the browser's fetch metadata (server.js isViaScreen).
const asPage = { ...asBoard, 'sec-fetch-site': 'same-origin' };

let seq = 0;
/* A project with a task asker-agent holds for the person, plus an ordinary hold and an open task beside it. */
function board() {
  const p = projects.create({ name: 'Shown ' + (++seq), agents: ['asker-agent'] });
  const forYou = tasks.create(p.id, { sentence: 'pick a price', who: 'asker-agent' }).number;
  tasks.setOnHold(p.id, forYou, true, { forPerson: true, because: 'which price?' });
  const parked = tasks.create(p.id, { sentence: 'parked', who: 'asker-agent' }).number;
  tasks.setOnHold(p.id, parked, true);
  const open = tasks.create(p.id, { sentence: 'still open', who: 'asker-agent' }).number;
  return { id: p.id, forYou, parked, open };
}
const read = (id, n) => tasks.byNumber(projects.get(id), n);
// The page sends the question it drew; board() asks 'which price?'.
const shown = (id, n, headers = asPage, question = 'which price?') => call('/api/project/' + encodeURIComponent(id) + '/task/' + n + '/hold-shown',
  { method: 'POST', headers, body: JSON.stringify({ question }) });
async function listed(query) {
  const r = await call('/api/tasks?' + query, { headers: { 'x-kosmos-agent-token': agentToken } });
  assert.equal(r.code, 200, r.text);
  return JSON.parse(r.text);
}

test('#11611: only the person\'s page can say a question was shown; an agent\'s token or the board token alone cannot', async () => {
  const b = board();
  assert.equal((await shown(b.id, b.forYou, { 'x-kosmos-agent-token': agentToken })).code, 403, 'the asking agent cannot mark its own question shown');
  assert.equal((await shown(b.id, b.forYou, asBoard)).code, 403, 'no browser metadata: not the page');
  assert.equal(read(b.id, b.forYou).onHoldShownAt, undefined, 'nothing was recorded by either');
});

test('#11611: the page records the first showing; a second changes nothing and writes nothing', async () => {
  const b = board();
  const before = Date.now();
  const r1 = await shown(b.id, b.forYou);
  assert.equal(r1.code, 200, r1.text);
  const a1 = JSON.parse(r1.text);
  assert.equal(a1.recorded, true);
  assert.ok(Date.parse(a1.shownAt) >= before - 1000, 'the time it was shown');
  assert.equal(read(b.id, b.forYou).onHoldShownAt, a1.shownAt, 'kept on the task');
  const stamp = projects.get(b.id).updatedAt;
  await new Promise((r) => setTimeout(r, 15));
  const a2 = JSON.parse((await shown(b.id, b.forYou)).text);
  assert.deepEqual(a2, { shownAt: a1.shownAt, recorded: false }, 'the first showing is kept');
  assert.equal(projects.get(b.id).updatedAt, stamp, 'a second showing does not rewrite the project');
});

test('#11611: a task that is not waiting on the person answers 409 and records nothing; an unknown name 409 too', async () => {
  const b = board();
  for (const n of [b.parked, b.open, 999]) {
    const r = await shown(b.id, n);
    assert.equal(r.code, 409, 'task ' + n + ': ' + r.text);
  }
  assert.equal(read(b.id, b.parked).onHoldShownAt, undefined);
  assert.equal(read(b.id, b.open).onHoldShownAt, undefined);
  assert.equal((await shown('no-such-project', 1)).code, 409);
});

test('#11611: the list both CLIs read says null for not shown yet, then the time; other rows carry no such key', async () => {
  const b = board();
  for (const q of ['project=' + encodeURIComponent(b.id), 'project=' + encodeURIComponent(b.id) + '&order=state&state=held']) {
    const rows = (await listed(q)).tasks;
    const row = rows.find((x) => x.number === b.forYou);
    assert.ok(row, q + ': the held task is listed');
    assert.ok(Object.prototype.hasOwnProperty.call(row, 'onHoldShownAt'), q + ': the key is there');
    assert.equal(row.onHoldShownAt, null, q + ': not shown yet');
    if (!q.includes('order=')) assert.match(tasklist.showLines({ tasks: rows }, b.forYou, b.id).lines.join('\n'), /its question not shown on the person's screen yet/, 'task show says not yet');
    const parked = rows.find((x) => x.number === b.parked);
    assert.ok(parked && !Object.prototype.hasOwnProperty.call(parked, 'onHoldShownAt'), q + ': an ordinary hold carries none');
  }
  const at = JSON.parse((await shown(b.id, b.forYou)).text).shownAt;
  const body = await listed('project=' + encodeURIComponent(b.id) + '&order=state&state=held');
  assert.equal(body.tasks.find((x) => x.number === b.forYou).onHoldShownAt, at);
  // task show: both CLIs read GET /api/tasks?project=<id> and print showLines from it.
  const plain = await listed('project=' + encodeURIComponent(b.id));
  assert.match(tasklist.showLines(plain, b.forYou, b.id).lines.join('\n'), /its question shown on the person's screen at /);
  // And what the CLIs print from it (engine/tasklist.js: one copy for both).
  const compact = tasklist.compactLines(body, 'blocked', b.id).lines.join('\n');
  assert.match(compact, /its question shown on the person's screen at \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)/);
});

test('#11611: a new question starts unshown; the same question restated keeps the showing; taking it off hold drops it', async () => {
  const b = board();
  await shown(b.id, b.forYou);
  assert.equal(typeof tasks.setOnHold(b.id, b.forYou, true, { because: 'which price?' }).onHoldShownAt, 'string', 'the same ask');
  assert.equal(tasks.setOnHold(b.id, b.forYou, true, { because: 'which supplier?' }).onHoldShownAt, undefined, 'a new question');
  assert.equal((await shown(b.id, b.forYou)).code, 409, 'a page still showing the old question records nothing');
  assert.equal(read(b.id, b.forYou).onHoldShownAt, undefined);
  assert.equal(JSON.parse((await shown(b.id, b.forYou, asPage, 'which supplier?')).text).recorded, true, 'the new question, once shown');
  assert.equal(tasks.setOnHold(b.id, b.forYou, false).onHoldShownAt, undefined, 'off hold');
});

test('#11611: the person\'s own hold is no question to them, and is not recorded', async () => {
  const p = projects.create({ name: 'Shown own ' + (++seq), agents: ['asker-agent'] });
  const n = tasks.create(p.id, { sentence: 'mine', who: 'asker-agent' }).number;
  tasks.setOnHold(p.id, n, true, { forPerson: true, because: 'which price?' });
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, onHoldByPerson: true } : t)) }));
  assert.equal((await shown(p.id, n)).code, 409);
  assert.equal(read(p.id, n).onHoldShownAt, undefined);
});

test('#11611: the list sends "not shown yet" only for holds the board would record, by the same rule', async () => {
  const b = board();
  // A row still marked held but closed (closing drops the hold today; this pins the two rules together if that changes).
  projects.mutate(b.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === b.forYou ? { ...t, closedAt: '2026-12-20T10:00:00.000Z' } : t)) }));
  const row = (await listed('project=' + encodeURIComponent(b.id))).tasks.find((t) => t.number === b.forYou);
  assert.equal('onHoldShownAt' in row, false, 'no null the board would refuse to clear');
  assert.equal((await shown(b.id, b.forYou)).code, 409);
});

test('#11611: a POST that does not say which question it showed is refused and records nothing', async () => {
  const b = board();
  const url = '/api/project/' + encodeURIComponent(b.id) + '/task/' + b.forYou + '/hold-shown';
  assert.equal((await call(url, { method: 'POST', headers: asPage })).code, 400, 'no body');
  const r = await call(url, { method: 'POST', headers: asPage, body: '{"question":7}' });
  assert.equal(r.code, 400);
  assert.equal(read(b.id, b.forYou).onHoldShownAt, undefined);
  // A hold with no reason: the page draws no question words and sends ''.
  const p = projects.create({ name: 'Shown bare ' + (++seq), agents: ['asker-agent'] });
  const n = tasks.create(p.id, { sentence: 'bare', who: 'asker-agent' }).number;
  tasks.setOnHold(p.id, n, true, { forPerson: true });
  assert.equal(JSON.parse((await shown(p.id, n, asPage, '')).text).recorded, true);
});
