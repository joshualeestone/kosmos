'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9945, the board's half: POST /api/project/:id/task/:n/message records who wrote the message (the person for
 * the screen, the identified agent otherwise, nobody for a caller it could not identify), and GET /api/tasks?view=tasks
 * gives a BUILT row `builtInputAt` when input that is not its builder's has arrived since the mark, and leaves the
 * field out of every other row.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test server.tasks-builtinput-9945.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtinput-9945-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const sendertoken = require('./engine/sendertoken');

let base;
let board;
test.before(async () => {
  board = fleet.install([fleet.agent('rex', { state: 'idle' }), fleet.agent('april', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { try { board.restore(); } catch { /* restored */ } try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const SCREEN = { 'sec-fetch-site': 'same-origin' };
const asAgent = (name) => ({ 'x-kosmos-agent-token': sendertoken.mint(name).token });
const tick = () => new Promise((r) => setTimeout(r, 5));   // so a mark and a message never share a millisecond
let seq = 0;
/* A project with rex and april on it, and one task rex holds; marked built by rex unless `built` is false. */
async function fresh(built = true) {
  const p = projects.create({ name: 'Built Input Route ' + (++seq) });
  projects.addAgent(p.id, 'rex', board.agents);
  projects.addAgent(p.id, 'april', board.agents);
  const t = tasks.create(p.id, { sentence: 'Ship the thing', who: 'rex' }, board.agents);
  if (built) assert.equal(tasks.setBuilt(p.id, t.number, { by: 'rex', note: 'first cut' }).ok, true);
  await tick();
  return { id: p.id, n: t.number };
}
async function message(at, headers, text) {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(at.id)}/task/${at.n}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ text }),
  });
  const body = await res.text();
  assert.equal(res.status, 200, body);
}
const lastSaid = (at) => taskchat.read(at.id, at.n).filter((e) => e.kind === 'said').pop();
async function rowOf(at) {
  const body = await (await fetch(`${base}/api/tasks?view=tasks&project=${encodeURIComponent(at.id)}`)).json();
  const row = body.tasks.find((t) => t.number === at.n);
  assert.ok(row, 'the task is not in the Tasks view');
  return row;
}

test('a fresh built row carries no builtInputAt; the person\'s message from the screen gives it that message\'s time', async () => {
  const at = await fresh();
  const before = await rowOf(at);
  assert.equal(before.state, 'built');
  assert.equal('builtInputAt' in before, false, 'a fresh mark already carries the field');
  await message(at, SCREEN, 'please also cover the phone');
  const said = lastSaid(at);
  assert.equal(said.person, true, 'the screen\'s message did not record the person: ' + JSON.stringify(said));
  assert.equal('by' in said, false);
  const after = await rowOf(at);
  assert.equal(after.state, 'built', 'it left the Built but waiting group');
  assert.equal(after.builtInputAt, said.at);
  assert.equal(after.lastActivityAt, said.at, 'the last activity, read from the same rows, is the message too');
});

test('the builder\'s own message does not light it; another agent\'s does', async () => {
  const at = await fresh();
  await message(at, asAgent('rex'), 'the file is in the folder');
  const own = lastSaid(at);
  assert.equal(own.by, 'rex', 'an identified agent\'s message did not record it: ' + JSON.stringify(own));
  assert.equal('person' in own, false);
  const quiet = await rowOf(at);
  assert.equal('builtInputAt' in quiet, false, 'the builder\'s own note read as new input');
  assert.equal(quiet.lastActivityAt, own.at, 'CONTROL: the message was read (it is the last activity)');
  await message(at, asAgent('april'), 'the brief changed: two columns now');
  const other = lastSaid(at);
  assert.equal(other.by, 'april');
  assert.equal((await rowOf(at)).builtInputAt, other.at);
});

test('a caller nobody could identify records no writer, and proves nothing', async () => {
  const at = await fresh();
  await message(at, {}, 'a word from somewhere');
  const said = lastSaid(at);
  assert.equal(said.text, 'a word from somewhere');
  assert.equal('by' in said || 'person' in said, false, 'an unidentified caller was given a writer: ' + JSON.stringify(said));
  assert.equal('builtInputAt' in (await rowOf(at)), false);
});

test('marking it built again clears the field; a row that is not built never carries it', async () => {
  const at = await fresh();
  await message(at, SCREEN, 'one more thing');
  assert.ok((await rowOf(at)).builtInputAt, 'CONTROL: it was set');
  await tick();
  assert.equal(tasks.setBuilt(at.id, at.n, { by: 'rex', note: 'second cut' }).ok, true);
  const again = await rowOf(at);
  assert.equal(again.state, 'built');
  assert.equal('builtInputAt' in again, false, 'a new mark did not clear it');

  const open = await fresh(false);
  await message(open, SCREEN, 'a message on a task nobody marked built');
  const plain = await rowOf(open);
  assert.notEqual(plain.state, 'built');
  assert.equal('builtInputAt' in plain, false);

  const done = await fresh();
  await message(done, SCREEN, 'thanks');
  assert.ok((await rowOf(done)).builtInputAt, 'CONTROL: it was set before the close');
  tasks.close(done.id, done.n);
  const closed = await rowOf(done);
  assert.equal(closed.state, 'closed');
  assert.equal('builtInputAt' in closed, false);
});

test('without ?view=tasks no row carries the field (the View-all door and the CLI do not pay for it)', async () => {
  const at = await fresh();
  await message(at, SCREEN, 'one more thing');
  const body = await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(at.id)}`)).json();
  assert.ok(body.tasks.length >= 1);
  assert.ok(body.tasks.every((t) => !('builtInputAt' in t)));
});
