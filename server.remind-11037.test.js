'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11037: `kosmos remind` (GET and POST /api/remind, POST /api/remind/cancel). Over HTTP on a sandboxed board:
 * an agent sets, lists and cancels only its own reminders, named from its token; a page request and a call with no
 * token are refused; a bad time is refused in the engine's words.
 *
 *   node --test server.remind-11037.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-remind-11037-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');
const reminders = require('./engine/reminders');
const fleet = require('./test-support/fleet');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
});
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });
test.beforeEach(() => { fs.rmSync(reminders.fileFor(), { force: true }); });

const call = (method, p, body, headers = {}) => fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
function twoAgents() {
  const board = fleet.install([fleet.agent('rm-ada', { state: 'idle' }), fleet.agent('rm-bo', { state: 'idle' })]);
  const card = (p) => board.agents.find((c) => (c.sessionName || '').startsWith(p)) || {};
  const ada = card('rm-ada').sessionName;
  const bo = card('rm-bo').sessionName;
  return { ada, bo, adaTok: { 'x-kosmos-agent-token': sendertoken.mint(ada).token }, boTok: { 'x-kosmos-agent-token': sendertoken.mint(bo).token } };
}

test('#11037: an agent sets a reminder, lists it, and it is stored under its own name only', async () => {
  const { ada, bo, adaTok, boTok } = twoAgents();
  assert.ok(ada && bo, 'the fleet gave no cards');
  const r = await call('POST', '/api/remind', { when: { in: '20m' }, text: '  check   PR 41 ' }, adaTok);
  assert.equal(r.status, 200, await r.clone().text());
  const got = await r.json();
  assert.equal(got.reminder.id, 'r1');
  assert.equal(got.reminder.text, 'check PR 41');
  const mine = await (await call('GET', '/api/remind', null, adaTok)).json();
  assert.deepEqual(mine.reminders.map((x) => x.text), ['check PR 41']);
  const his = await (await call('GET', '/api/remind', null, boTok)).json();
  assert.deepEqual(his.reminders, [], 'another agent sees none of them');
  assert.deepEqual(reminders.listFor(ada).length, 1);
});

test('#11037: a name in the body is ignored; the token decides whose it is', async () => {
  const { ada, bo, boTok } = twoAgents();
  const r = await call('POST', '/api/remind', { when: { in: '20m' }, text: 'x', name: ada, from: ada, agent: ada }, boTok);
  assert.equal(r.status, 200);
  assert.deepEqual(reminders.listFor(ada), []);
  assert.equal(reminders.listFor(bo).length, 1);
});

test('#11037: one agent cannot cancel another\'s reminder (control: its owner can)', async () => {
  const { ada, adaTok, boTok } = twoAgents();
  await call('POST', '/api/remind', { when: { in: '20m' }, text: 'x' }, adaTok);
  const theirs = await (await call('POST', '/api/remind/cancel', { id: 'r1' }, boTok)).json();
  assert.equal(theirs.cancelled, false);
  assert.equal(reminders.listFor(ada).length, 1);
  const own = await (await call('POST', '/api/remind/cancel', { id: 'r1' }, adaTok)).json();
  assert.deepEqual(own, { ok: true, cancelled: true });
  assert.deepEqual(reminders.listFor(ada), []);
});

test('#11037: no token, an unknown token, and the screen are refused; nothing is stored', async () => {
  twoAgents();
  for (const headers of [{}, { 'x-kosmos-agent-token': 'cd'.repeat(32) }, { 'sec-fetch-site': 'same-origin' }]) {
    for (const [method, p, body] of [['GET', '/api/remind'], ['POST', '/api/remind', { when: { in: '5m' }, text: 'x' }], ['POST', '/api/remind/cancel', { id: 'r1' }]]) {
      const r = await call(method, p, body, headers);
      assert.equal(r.status, 403, method + ' ' + p + ' ' + JSON.stringify(headers) + ': ' + await r.text());
    }
  }
  assert.equal(fs.existsSync(reminders.fileFor()), false);
});

test('#11037: a bad time or text is refused with the engine\'s words', async () => {
  const { adaTok } = twoAgents();
  for (const [body, words] of [[{ when: { at: '2026-12-14' }, text: 'x' }, /date and a time of day/], [{ when: { in: '40d' }, text: 'x' }, /30 days/], [{ when: { in: '5m' }, text: '' }, /needs its text/], [[1], /shape/]]) {
    const r = await call('POST', '/api/remind', body, adaTok);
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, words);
  }
});

test('#11608: a time with no zone is set in this computer\'s zone, and the answer names the zone', async () => {
  const { adaTok } = twoAgents();
  // Noon tomorrow: never an hour a clock change skips or repeats.
  const t = new Date(Date.now() + 86400e3); t.setHours(12, 0, 0, 0);
  const p2 = (n) => String(n).padStart(2, '0');
  const local = t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()) + 'T' + p2(t.getHours()) + ':' + p2(t.getMinutes());
  const r = await call('POST', '/api/remind', { when: { at: local }, text: 'zoneless' }, adaTok);
  assert.equal(r.status, 200);
  const j = await r.json();
  t.setSeconds(0, 0);
  assert.equal(j.reminder.at, t.toISOString());
  assert.equal(j.zoneAssumed, reminders.zoneOf(t.getTime()));
  // Control: the same moment with its zone gets no zoneAssumed.
  const z = await call('POST', '/api/remind', { when: { at: t.toISOString().slice(0, 16) + 'Z' }, text: 'zoned' }, adaTok);
  assert.equal(z.status, 200);
  assert.equal('zoneAssumed' in (await z.json()), false);
});

test('#11037: a valid agent token is still refused from another site (control: the same call from no site is served)', async () => {
  const { adaTok } = twoAgents();
  for (const [method, p, body] of [['GET', '/api/remind'], ['POST', '/api/remind', { when: { in: '5m' }, text: 'x' }], ['POST', '/api/remind/cancel', { id: 'r1' }]]) {
    const r = await call(method, p, body, { ...adaTok, 'sec-fetch-site': 'cross-site' });
    assert.equal(r.status, 403, method + ' ' + p);
    assert.match((await r.json()).error, /another site/);
  }
  assert.equal(fs.existsSync(reminders.fileFor()), false);
  const ok = await call('GET', '/api/remind', null, adaTok);
  assert.equal(ok.status, 200);
});

test('#11037: deleting a leftover for good clears its reminders and no one else\'s (a refused delete clears nothing)', async () => {
  const store = require('./engine/store');
  const status = require('./engine/status');
  const name = 'stray-11037';
  store.writeProfile(name, { displayName: 'Stray', provider: 'openai' });
  status.setPaneSource(() => '');
  // kosmos#11037 (Windows runner): on Windows the delete first asks the Task Scheduler whether anything still starts
  // the agent at login, and a test process never reaches the real one, so the look fails and the delete is refused.
  // Answered here as schtasks answers for a task that does not exist. Off Windows this query is never made.
  const win32job = require('./engine/win32job');
  win32job.setRunner((args) => (args[0] === '/Query'
    ? { ok: false, out: 'ERROR: The system cannot find the file specified.' }
    : { ok: false, out: 'not expected in this test' }));
  const T = Date.now();
  reminders.add(name, { when: { in: '20m' }, text: 'theirs' }, T);
  reminders.add('rm-bo', { when: { in: '20m' }, text: 'not theirs' }, T);
  const del = (confirmed) => call('DELETE', `/api/agent/${name}/leftover`, { typed: 'Stray', ...(confirmed === undefined ? {} : { confirmed }) });
  try {
    await call('DELETE', '/api/agent/no-such-11037/leftover', {});   // forgets the remembered list, as server.test.js does
    await call('GET', '/api/status');
    const plan = await (await call('GET', `/api/agent/${name}/leftover`)).json();
    assert.equal(plan.ok, true, JSON.stringify(plan));
    const refused = await del(undefined);
    assert.equal(refused.status, 400, await refused.text());
    assert.equal(reminders.listFor(name, T).length, 1, 'control: a refused delete keeps them');
    const gone = await del(plan.confirm);
    assert.equal(gone.status, 200, await gone.clone().text());
    assert.equal((await gone.json()).outcome, 'deleted');
    assert.deepEqual(reminders.listFor(name, T), []);
    assert.equal(reminders.listFor('rm-bo', T).length, 1, 'another agent keeps its reminders');
  } finally {
    status.setPaneSource(null);
    win32job.setRunner(null);
    fs.rmSync(store.profilePath(name), { force: true });
  }
});

test('kosmos#12121: GET /api/remind gives a due reminder the sweep is holding its reason, and nothing else gets one', async (t) => {
  t.after(() => reminders.heldLines([]));   // leaves the module's book empty for the other tests, pass or fail
  const { ada, adaTok, boTok } = twoAgents();
  const now = Date.now();
  const due = reminders.add(ada, { when: { in: '1m' }, text: 'held one' }, now - 5 * 60e3).reminder;
  const later = reminders.add(ada, { when: { in: '2h' }, text: 'not due' }, now).reminder;
  const before = await (await call('GET', '/api/remind', null, adaTok)).json();
  assert.equal(before.reminders.find((x) => x.id === due.id).held, undefined, 'control: nothing held yet, so no reason');
  // The sweep held both (as if), once each: only the due one may carry it.
  reminders.heldLines([{ name: ada, id: due.id, act: 'held', because: 'the agent is not running' }, { name: ada, id: later.id, act: 'held', because: 'x' }]);
  const mine = await (await call('GET', '/api/remind', null, adaTok)).json();
  const d = mine.reminders.find((x) => x.id === due.id);
  assert.equal(d.held.because, 'the agent is not running');
  assert.ok(Number.isFinite(Date.parse(d.held.since)));
  assert.equal(mine.reminders.find((x) => x.id === later.id).held, undefined, 'a reminder not due yet says no reason');
  const { bo } = twoAgents();
  const hisDue = reminders.add(bo, { when: { in: '1m' }, text: 'his' }, now - 5 * 60e3).reminder;
  assert.equal(hisDue.id, due.id, 'same id, so only the name tells the two apart');
  const his = await (await call('GET', '/api/remind', null, boTok)).json();
  assert.equal(his.reminders.find((x) => x.id === due.id).held, undefined, 'another agent never sees a reason');
});
