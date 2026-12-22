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

const { start, server, _resetProgressRowsForTest } = require('./server');
const fleet = require('./test-support/fleet');
const chatEngine = require('./engine/chat');
const sendertoken = require('./engine/sendertoken');
const messagesEngine = require('./engine/messages');
const store = require('./engine/store');
const POST_STATUS = 404;   // no route answers a POST here, so it gets the board's not-found

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

async function ask(name, headers) {
  _resetProgressRowsForTest();   // the route reuses a status body for 3 s; each ask here reads the board as it is now
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/${encodeURIComponent(name)}/progress`, { headers: headers || {} });
  return { status: res.status, json: await res.json() };
}

/* A board with mara working and a stranger, and a chat runner that records anything that would reach a pane. */
function board(t) {
  const b = fleet.install([
    fleet.agent('mara', { state: 'working', screen: 'Reading the lease\n✻ Reticulating… (3m 10s · ↓ 1.2k tokens)\n' }),
    fleet.agent('leo', { state: 'idle' }),
    fleet.stranger('zed', { state: 'idle' }),
  ]);
  const sends = [];
  chatEngine.setRunner((args) => {
    sends.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chatEngine.setDryRun(false);
  t.after(() => { messagesEngine.resetForTests(); chatEngine.setRunner(null); chatEngine.setDryRun(true); b.restore(); });
  return sends;
}

test('a working agent: one sentence from its card, and nothing sent to it', async (t) => {
  const sends = board(t);
  const r = await ask('mara');
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.state, 'working');
  assert.equal(r.json.word, 'Working', 'the board\u2019s own word for the card');
  assert.equal(r.json.sentence, 'mara is working, 3 minutes into its current turn.');
  assert.deepEqual(sends, [], 'asking how it is going reached the chat runner (the path that types into an agent\u2019s session)');
  // The control: the same runner DOES record a real message to mara, so the empty list above can fail.
  const msg = await fetch(`http://127.0.0.1:${server.address().port}/api/msg`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('leo').token },
    body: JSON.stringify({ to: 'mara', text: 'control', from_pane: '' }),
  });
  await msg.json();
  assert.ok(sends.length > 0, 'the control: a real message reached the recording runner');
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

test('an agent token is refused: how an agent is doing is for the person', async (t) => {
  board(t);
  const r = await ask('mara', { 'x-kosmos-agent-token': sendertoken.mint('leo').token });
  assert.equal(r.status, 403);
  assert.equal(r.json.ok, false);
  assert.equal((await ask('mara')).status, 200, 'the control: the person\u2019s own read');
});

test('a name that cannot be read answers 400, and HEAD is answered like GET', async (t) => {
  board(t);
  const bad = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/%E0%A4%A/progress`);
  await bad.text();
  assert.equal(bad.status, 400);
  const head = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/mara/progress`, { method: 'HEAD' });
  assert.equal(head.status, 200);
});

test('one of our agents with no pane: its offline row, in the board\u2019s word', async (t) => {
  board(t);
  assert.equal((await ask('nora')).status, 404, 'the control: unknown before it exists');
  fs.mkdirSync(store.PROFILES, { recursive: true });
  const profile = path.join(store.PROFILES, 'nora.json');
  fs.writeFileSync(profile, JSON.stringify({}));
  assert.equal((await ask('nora')).status, 404, 'a bare profile with no folder and no job is not on the board, so not here either');
  const folder = require('./engine/create').workerDir('nora');   // the board lists an agent with a folder or a job
  fs.mkdirSync(folder, { recursive: true });
  t.after(() => { for (const p of [profile, folder]) { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best effort */ } } });
  const r = await ask('nora');
  assert.equal(r.status, 200);
  assert.equal(r.json.word, 'Not running');
  assert.equal(r.json.sentence, 'nora\'s card says Not running.');
});

test('tmux not answering: 500, never a confident 404 about an agent that may well exist', async (t) => {
  const dead = fleet.refuses();
  t.after(() => dead.restore());
  const r = await ask('mara');
  assert.equal(r.status, 500);
  assert.equal(r.json.ok, false);
});

test('a status body read in the last 3 seconds is reused', async (t) => {
  board(t);
  _resetProgressRowsForTest();
  const first = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/mara/progress`);
  assert.equal(first.status, 200);
  await first.json();
  // The board changes under it: a removal recorded now is not seen until the reuse window ends.
  const removedFile = path.join(store.ROOT, 'removed.json');
  fs.mkdirSync(path.dirname(removedFile), { recursive: true });
  fs.writeFileSync(removedFile, JSON.stringify([{ name: 'mara', shownAs: 'mara', stopped: true }]));
  t.after(() => { try { fs.rmSync(removedFile, { force: true }); } catch { /* best effort */ } });
  const again = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/mara/progress`);
  assert.equal(again.status, 200, 'reused within the window');
  await again.json();
  assert.equal((await ask('mara')).status, 404, 'the control: a fresh read sees the removal');
});

test('when the board could not read every pane line, a name not found is "could not read", never "no such agent"', async (t) => {
  // The real board plus one pane line nobody can read: the board still answers, and withholds its offline list.
  const status = require('./engine/status');
  const set = status.setPaneSource;
  status.setPaneSource = (fn) => set(typeof fn === 'function' ? () => fn() + '\nnot_a_pane_line_at_all' : fn);
  try { board(t); } finally { status.setPaneSource = set; }
  assert.equal((await ask('mara')).status, 200, 'the control: the board still reads its running agents');
  const r = await ask('nora');
  assert.equal(r.status, 500);
  assert.equal(r.json.because, 'we could not read every agent just now', 'the partial read, not a failed build');
  board(t);
  assert.equal((await ask('nora')).status, 404, 'the control: a full read answers 404 for the same name');
});

test('the setup guide is left out, as GET /api/agents/list leaves it out', async (t) => {
  board(t);
  assert.equal((await ask('leo')).status, 200, 'the control: leo answers before it is the guide');
  const setupAssistant = require('./engine/setup-assistant');
  const instructions = require('./engine/instructions');
  const dir = path.dirname(instructions.fileFor('leo'));
  fs.mkdirSync(dir, { recursive: true });
  const marker = path.join(dir, setupAssistant.GUIDE_MARKER);
  const flag = path.join(store.ROOT, 'setup-assistant.json');
  fs.writeFileSync(marker, 'leo\n');
  fs.writeFileSync(flag, JSON.stringify({ name: 'leo' }));
  t.after(() => { for (const p of [marker, flag]) { try { fs.rmSync(p, { force: true }); } catch { /* best effort */ } } });
  assert.equal(setupAssistant.isGuideFolder('leo'), true, 'control: the board sees leo as the guide');
  assert.equal((await ask('leo')).status, 404);
});

const raw = async (name) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/${name}/progress`);
  return { status: res.status, json: await res.json() };
};

test('a build that failed is not kept: the next ask builds again', async (t) => {
  const b = fleet.refuses();
  t.after(() => b.restore());
  _resetProgressRowsForTest();
  assert.equal((await raw('mara')).status, 500);
  b.restore();
  board(t);
  assert.equal((await raw('mara')).status, 200, 'no reset between: the failed build left nothing behind');
});
