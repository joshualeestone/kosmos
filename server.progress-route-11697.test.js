'use strict';
/**
 * kosmos#11697: GET /api/agent/:name/progress through the real server. It answers one sentence from the board's own
 * card, and it sends NOTHING to the agent (asking must never interrupt it).
 *
 *   node --test server.progress-route-11697.test.js
 */
require('./test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-route-11697-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-route-11697-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-route-11697-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-route-11697-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-progress-route-11697-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const chatEngine = require('./engine/chat');
const POST_STATUS = 404;   // no route answers a POST here, so it gets the board's not-found

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

async function ask(name, headers) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/${encodeURIComponent(name)}/progress`, { headers: headers || {} });
  return { status: res.status, json: await res.json() };
}

/* A board with mara working and a stranger, and a chat runner that records anything that would reach a pane. */
function board(t) {
  const b = fleet.install([
    fleet.agent('mara', { state: 'working', screen: 'Reading the lease\n✻ Reticulating… (3m 10s · ↓ 1.2k tokens)\n' }),
    fleet.stranger('zed', { state: 'idle' }),
  ]);
  const sends = [];
  chatEngine.setRunner((args) => { sends.push(args); return { ran: true, spawnFailed: false, status: 0, out: '', err: '' }; });
  chatEngine.setDryRun(false);
  t.after(() => { chatEngine.setRunner(null); chatEngine.setDryRun(true); b.restore(); });
  return sends;
}

test('a working agent: one sentence from its card, and nothing sent to it', async (t) => {
  const sends = board(t);
  const r = await ask('mara');
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.state, 'working');
  assert.equal(r.json.sentence, 'mara is working, 3 minutes into its current turn.');
  assert.deepEqual(sends, [], 'asking how it is going reached the chat runner, which types into an agent\u2019s session');
});

test('an unknown name and a stranger\u2019s session both answer 404', async (t) => {
  board(t);
  const none = await ask('nobody');
  assert.equal(none.status, 404);
  assert.equal(none.json.ok, false);
  const zed = await ask('zed');
  assert.equal(zed.status, 404, 'a stranger\u2019s session under one of our names is not our agent');
  assert.equal((await ask('mara')).status, 200, 'the control: our own agent answers');
});

test('a request from another website is refused', async (t) => {
  board(t);
  const r = await ask('mara', { 'sec-fetch-site': 'cross-site' });
  assert.equal(r.status, 403);
  assert.equal((await ask('mara', { 'sec-fetch-site': 'same-origin' })).status, 200, 'the control');
});

test('a removed agent the board hides answers 404 through the real route', async (t) => {
  board(t);
  assert.equal((await ask('mara')).status, 200, 'the control: present before the removal');
  const removal = require('./engine/remove');
  const removedFile = path.join(require('./engine/store').ROOT, 'removed.json');
  fs.mkdirSync(path.dirname(removedFile), { recursive: true });
  fs.writeFileSync(removedFile, JSON.stringify([{ name: 'mara', shownAs: 'mara', stopped: true }]));
  t.after(() => { try { fs.rmSync(removedFile, { force: true }); } catch { /* best effort */ } });
  assert.ok(removal.removedAgents().some((r) => r.name === 'mara' && removal.hidesCard(r)), 'the control: the engine sees the removal');
  assert.equal((await ask('mara')).status, 404);
});

test('only GET: a POST is not this route', async (t) => {
  board(t);
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/mara/progress`, { method: 'POST' });
  await res.text();
  assert.equal(res.status, POST_STATUS);
});
