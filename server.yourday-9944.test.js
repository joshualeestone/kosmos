'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9944: the REAL /api/your-day and its switch in /api/settings. On when never set; it lists today's finished task
 * and the task an agent held for the person; turned off it answers { on: false } with no lists; only true or false is
 * saved. Sandboxed (fixture-discipline), as server.diagshow-9853.test.js is.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-yourday-9944-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-yd9944-claude-' + process.pid + '.json');

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378
const { start, server } = require('./server');
const store = require('./engine/store');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* going away */ } });

const get = async (p) => { const r = await fetch(base + p); return { status: r.status, json: await r.json() }; };
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };

const projects = require('./engine/projects');
const tasks = require('./engine/tasks');

test('kosmos#9944: Your day lists today\'s finished task (not an open or held one), and turns off', async () => {
  assert.equal((await get('/api/settings')).json.yourDay, true, 'never set reads on');
  const p = projects.create({ name: 'Your Day ' + process.pid });
  const done = tasks.create(p.id, { sentence: 'finish the cover', made: { via: 'screen' } });
  const ask = tasks.create(p.id, { sentence: 'pick the title', made: { via: 'screen' } });
  tasks.create(p.id, { sentence: 'still open', made: { via: 'screen' } });
  tasks.close(p.id, done.number);
  projects.mutate(p.id, (x) => {
    const t = x.tasks.find((y) => y.number === ask.number);
    t.onHold = true; t.onHoldForPerson = true; t.onHoldBecause = 'which title';
    return x;
  });
  const on = await get('/api/your-day');
  assert.equal(on.status, 200);
  assert.equal(on.json.ok, true, JSON.stringify(on.json));
  assert.equal(on.json.on, true);
  assert.deepEqual(on.json.finished.map((x) => x.sentence), ['finish the cover']);
  assert.equal('waiting' in on.json, false, 'what waits on the person comes from the Tasks view, not this route');
  for (const bad of ['false', 0, null]) assert.equal((await post('/api/settings', { yourDay: bad })).status, 400, 'refused: ' + JSON.stringify(bad));
  const off = await post('/api/settings', { yourDay: false });
  assert.equal(off.json.yourDay, false, 'the reply says what was stored');
  assert.equal(store.readSettings().yourDay, false);
  assert.deepEqual((await get('/api/your-day')).json, { ok: true, on: false }, 'off: no lists at all');
  await post('/api/settings', { yourDay: true });
  assert.equal((await get('/api/your-day')).json.finished.length, 1, 'CONTROL: on again, the list is back');
});

test('kosmos#9944: the route leaves out archived and paused projects and closes that are not completions', async () => {
  const live = projects.create({ name: 'Live ' + process.pid });
  const arch = projects.create({ name: 'Arch ' + process.pid });
  const paused = projects.create({ name: 'Paused ' + process.pid });
  for (const p of [live, arch, paused]) tasks.close(p.id, tasks.create(p.id, { sentence: 'done in ' + p.name, made: { via: 'screen' } }).number);
  const unrun = tasks.create(live.id, { sentence: 'never ran', made: { via: 'screen' } });
  tasks.close(live.id, unrun.number);
  projects.mutate(live.id, (x) => { x.tasks.find((y) => y.number === unrun.number).closedUnrun = true; return x; });
  projects.mutate(arch.id, (x) => { x.archived = true; return x; });
  projects.mutate(paused.id, (x) => { x.paused = true; return x; });
  const got = (await get('/api/your-day')).json;
  assert.equal(got.ok, true, JSON.stringify(got));
  const names = got.finished.map((x) => x.sentence);
  assert.ok(names.includes('done in ' + live.name), 'CONTROL: the live project\'s close counts');
  assert.ok(!names.some((n) => n.includes(arch.name) || n.includes(paused.name)), 'archived and paused are left out: ' + names);
  assert.ok(!names.includes('never ran'), 'a task closed without running is not finished');
});

test('kosmos#9944: an unreadable project store answers ok: false, never an empty list', async () => {
  const real = projects.readAll;
  for (const broken of [() => { const e = new Error('damaged'); e.code = 'UNREADABLE'; throw e; }, () => null]) {
    projects.readAll = broken;   // the real readAll throws on a damaged file; null is the other shape the route refuses
    try {
      assert.deepEqual((await get('/api/your-day')).json, { ok: false, on: true });
    } finally { projects.readAll = real; }
  }
  assert.equal((await get('/api/your-day')).json.ok, true, 'CONTROL: readable again, it answers');
});

test('kosmos#9944: with a timezone set, "today" is the person\'s day', async () => {
  const pd = require('./engine/persondigest');
  for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {   // UTC+14 and UTC-11: always two different days
    assert.equal((await post('/api/settings', { timezone: zone })).status, 200);
    const got = (await get('/api/your-day')).json;
    assert.equal(got.date, pd.dayKeyIn(zone)(new Date()), zone);
  }
  assert.notEqual(pd.dayKeyIn('Pacific/Kiritimati')(new Date()), pd.dayKeyIn('Pacific/Pago_Pago')(new Date()), 'CONTROL: the two zones are on different days');
});
