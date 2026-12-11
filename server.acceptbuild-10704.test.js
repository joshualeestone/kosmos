'use strict';
require('./test-support/tmpscope'); // required first in every suite file (#9104)

/**
 * kosmos#10704: POST /api/project/<id>/task/<n>/built with `accept: true` is the person's "accept the build, keep the
 * runs" (tasks.acceptBuilt). From the screen it calls acceptBuilt as the person; from an agent it is refused before any
 * write; accept with clear is refused as two things at once. Same sandboxed harness as server.built-sync-9176.test.js:
 * the engine's acceptBuilt and clearBuilt are stubbed and every call is recorded.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptbuild-10704-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TASK_MSG_CAP = '0';

const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');
const projectsEngine = require('./engine/projects');
const tasksEngine = require('./engine/tasks');

const BOARD = 'BOARDTOKEN_test_10704_acceptbuild_0123456789';
let base;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function call(method, p, { headers = {}, body } = {}) {
  const res = await fetch(base + p, {
    method, redirect: 'manual',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text().catch(() => '');
  return { code: res.status, text };
}
const asAgent = (t) => ({ 'x-kosmos-agent-token': t });
const screen = () => ({ 'x-kosmos-board-token': BOARD, 'sec-fetch-site': 'same-origin' });

/* mara holds task 1 on p10704, built and repeating. Each engine call is recorded, not made. */
function world(t, { accept = null } = {}) {
  fleet.install([fleet.agent('mara', { state: 'idle' })]);
  const real = { readAll: projectsEngine.readAll, syncAgent: projectsEngine.syncAgent, acceptBuilt: tasksEngine.acceptBuilt, clearBuilt: tasksEngine.clearBuilt };
  const task = { number: 1, sentence: 'import, then sync daily', parts: [{ id: 1, who: 'mara' }], builtAt: '2026-12-10T12:00:00Z', builtWho: ['mara'], repeat: { every: 'day', at: '08:00' } };
  const calls = [];
  projectsEngine.readAll = () => [{ id: 'p10704', name: 'p10704', agents: ['mara'], tasks: [task], made: { via: 'screen', by: null } }];
  projectsEngine.syncAgent = () => ({ state: projectsEngine.TOLD.TOLD, changed: true });
  const { builtAt: _b, builtWho: _w, ...unbuilt } = task;
  tasksEngine.acceptBuilt = (id, n, opts) => { calls.push(['accept', id, n, opts]); return accept || { ok: true, changed: true, task: unbuilt }; };
  tasksEngine.clearBuilt = (id, n, opts) => { calls.push(['clear', id, n, opts]); return { ok: true, changed: true, task: unbuilt }; };
  t.after(() => { Object.assign(projectsEngine, { readAll: real.readAll, syncAgent: real.syncAgent }); Object.assign(tasksEngine, { acceptBuilt: real.acceptBuilt, clearBuilt: real.clearBuilt }); });
  return { calls, mara: sendertoken.mint('mara').token };
}

test('#10704: from the screen, accept calls acceptBuilt as the person; control: clear still calls clearBuilt', async (t) => {
  const w = world(t);
  const r = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { accept: true } });
  assert.equal(r.code, 200, r.code + ' ' + r.text.slice(0, 200));
  assert.deepEqual(w.calls, [['accept', 'p10704', '1', { person: true }]]);
  const body = JSON.parse(r.text);
  assert.equal(body.changed, true);
  assert.equal('builtAt' in body.task, false);

  const c = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { clear: true } });
  assert.equal(c.code, 200, c.text.slice(0, 200));
  assert.equal(w.calls[1][0], 'clear', 'CONTROL: a clear is still a clear');
});

test('#10704: an agent cannot accept: 403 and no write; control: a clear from the same agent is still routed to clearBuilt', async (t) => {
  const w = world(t);
  const r = await call('POST', '/api/project/p10704/task/1/built', { headers: asAgent(w.mara), body: { accept: true } });
  assert.equal(r.code, 403, r.code + ' ' + r.text.slice(0, 200));
  assert.match(JSON.parse(r.text).error, /only the person accepts a build/);
  assert.deepEqual(w.calls, [], 'nothing was written');
  const c = await call('POST', '/api/project/p10704/task/1/built', { headers: asAgent(w.mara), body: { clear: true } });
  assert.equal(c.code, 200, 'CONTROL: ' + c.text.slice(0, 200));
  assert.equal(w.calls.length, 1);
});

test('#10704: accept with clear is refused as two things at once; nothing is written', async (t) => {
  const w = world(t);
  const r = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { accept: true, clear: true } });
  assert.equal(r.code, 400, r.text.slice(0, 200));
  assert.deepEqual(w.calls, []);
});

test('#10704: the engine\'s refusals keep their codes (a one-off task 400, a closed task 409)', async (t) => {
  const one = world(t, { accept: { ok: false, because: 'that task does not repeat, so its build is accepted by marking it done' } });
  const r = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { accept: true } });
  assert.equal(r.code, 400, r.text.slice(0, 200));
  assert.match(JSON.parse(r.text).error, /does not repeat/);
  assert.equal(one.calls.length, 1);
});

test('#10704: a closed task answers 409', async (t) => {
  world(t, { accept: { ok: false, closed: true, because: 'that task is closed already, so there is no build to accept' } });
  const r = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { accept: true } });
  assert.equal(r.code, 409, r.text.slice(0, 200));
});

test('#10704: an accept that is not true or false is refused, never read as a mark; control: accept false with clear clears', async (t) => {
  const w = world(t);
  for (const accept of ['true', 1, {}]) {
    const r = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { accept } });
    assert.equal(r.code, 400, JSON.stringify(accept) + ' ' + r.text.slice(0, 200));
    assert.match(JSON.parse(r.text).error, /accept is true or false/);
  }
  assert.deepEqual(w.calls, [], 'nothing was written');
  const c = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { accept: false, clear: true } });
  assert.equal(c.code, 200, 'CONTROL: ' + c.text.slice(0, 200));
  assert.equal(w.calls[0][0], 'clear');
});

test('#10704: the engine refusing a caller that is not the person answers 403, as the route does', async (t) => {
  world(t, { accept: { ok: false, notPerson: true, because: "only the person accepts a build, from the task's page" } });
  const r = await call('POST', '/api/project/p10704/task/1/built', { headers: screen(), body: { accept: true } });
  assert.equal(r.code, 403, r.text.slice(0, 200));
});
