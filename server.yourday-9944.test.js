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

test('kosmos#9944: Your day lists today\'s finished task and the one waiting on the person, and turns off', async () => {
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
  assert.deepEqual(on.json.waiting.map((x) => [x.sentence, x.because]), [['pick the title', 'which title']]);
  for (const bad of ['false', 0, null]) assert.equal((await post('/api/settings', { yourDay: bad })).status, 400, 'refused: ' + JSON.stringify(bad));
  const off = await post('/api/settings', { yourDay: false });
  assert.equal(off.json.yourDay, false, 'the reply says what was stored');
  assert.equal(store.readSettings().yourDay, false);
  assert.deepEqual((await get('/api/your-day')).json, { ok: true, on: false }, 'off: no lists at all');
  await post('/api/settings', { yourDay: true });
  assert.equal((await get('/api/your-day')).json.finished.length, 1, 'CONTROL: on again, the list is back');
});
