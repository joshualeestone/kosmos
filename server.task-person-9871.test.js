'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9871 (feedback 12-04): a task given to a name that is no agent at all (usually a person outside Kosmos) was
 * refused as 'that agent is not on this project', which called a person an agent and said nothing to do. The refusal now
 * says the name is not an agent here and names the step that makes the wait visible: keep the task with an agent and
 * park it on the person who runs this computer (task hold --for-you). An agent this board runs keeps #8501's
 * --add-member step. Harness as server.task-addmember-8501.test.js: real engine and store, mara and otto on the project,
 * zed only on the board.
 *
 *   node --test server.task-person-9871.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskperson-9871-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, boardAuthState } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');

let base;
let projectId;
let board;
test.before(async () => {
  board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' }), fleet.agent('zed', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  projectId = projects.create({ name: 'Moves' }).id;
  projects.mutate(projectId, (p) => ({ ...p, agents: ['mara', 'otto'] }));
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  try { board.restore(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const asAgent = (name) => ({ 'x-kosmos-agent-token': sendertoken.mint(name).token });
async function post(route, body, headers = asAgent('mara')) {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { code: res.status, json, text };
}
const project = () => projects.readAll().find((p) => p.id === projectId);
const members = () => (project().agents || []).slice();
const ownerOf = (n) => tasks.whoOf(tasks.byNumber(project(), n));
const taskCount = () => (project().tasks || []).length;
const fresh = (sentence, who = 'mara') => tasks.create(projectId, { sentence, who }).number;
// Each test starts with zed off the project, whatever the last one did.
function zedOff() { projects.mutate(projectId, (p) => ({ ...p, agents: (p.agents || []).filter((a) => a !== 'zed') })); }
const HINT = /run the same command again with --add-member$/;

const PERSON = (pid, n, name) => name + ' is not an agent on this computer, so this work cannot be given to them: it goes only to an agent on the project.'
  + ' If it waits on someone outside Kosmos, ' + (n === null ? 'add it for an agent on the project (--who me, when you are one)' : 'keep it with an agent on the project')
  + ' and park it on the person who runs this computer: kosmos task hold ' + pid + ' ' + (n === null ? '<its number>' : n)
  + " --for-you --because '<what you need from " + name + ">'";

test('task add to a name no agent has: told it is no agent here, and how to park the task; nothing is added', async () => {
  zedOff();
  const before = taskCount();
  const r = await post('/tasks', { sentence: 'Get the lease signed', who: 'Marla' });
  assert.equal(r.code, 400, r.text);
  assert.equal(r.json.error, PERSON(projectId, null, 'Marla'));
  assert.equal(r.json.error.includes('"'), false, 'the Mac CLI reads error with sed: no double quote');
  assert.equal(taskCount(), before);
});

test('task assign to a name no agent has: the same, with the task\'s own number; the owner is unchanged', async () => {
  zedOff();
  const n = fresh('Get the lease signed');
  const r = await post(`/task/${n}/assign`, { who: 'Marla' });
  assert.equal(r.code, 400, r.text);
  assert.equal(r.json.error, PERSON(projectId, String(n), 'Marla'));
  assert.deepEqual(ownerOf(n), ['mara']);
});

test('CONTROL: an agent this board runs, off the project, still gets #8501\'s --add-member step and not this', async () => {
  zedOff();
  const r = await post('/tasks', { sentence: 'x', who: 'zed' });
  assert.equal(r.code, 400, r.text);
  assert.match(r.json.error, HINT);
  assert.doesNotMatch(r.json.error, /outside Kosmos/);
});

test('a name with quotes or shell characters is shown without them, and the line still has no double quote', async () => {
  zedOff();
  const r = await post('/tasks', { sentence: 'x', who: 'Ma\'rla "Q" $x`y`' });
  assert.equal(r.code, 400, r.text);
  assert.equal(r.json.error.includes('"'), false);
  assert.match(r.json.error, /^Marla Q xy is not an agent on this computer/);
});

test('an agent let in on its agent token alone gets the same line (it names no step the token cannot take)', async () => {
  zedOff();
  const BOARD = 'b'.repeat(64);
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  try {
    const r = await post('/tasks', { sentence: 'x', who: 'Marla' });
    assert.equal(r.code, 400, r.text);
    assert.equal(r.json.error, PERSON(projectId, null, 'Marla'));
    const z = await post('/tasks', { sentence: 'x', who: 'zed' });
    assert.doesNotMatch(z.json.error, /--add-member|outside Kosmos/, 'CONTROL: an agent the board runs gets neither on a token alone: ' + z.json.error);
  } finally { boardAuthState.on = false; boardAuthState.token = null; }
});

test('on an incomplete read of the roster, a name it did not find is not called no agent (it may be one it could not read)', () => {
  const hint = require('./server')._withAddMemberHintForTest;
  const MSG = 'that agent is not on this project, so the task cannot be given to it';
  // The installed fleet's real rows (test-support/fleet), copied three times so each carries its own flag.
  const rows = () => [...require('./engine/status').paneRoster()];
  assert.ok(rows().length > 0, 'the fleet is installed');
  const roster = rows(); roster.complete = true;
  assert.equal(hint(MSG, 'Marla', roster, { projectId: 'p1' }), PERSON('p1', null, 'Marla'), 'CONTROL: a complete read says it');
  const partial = rows(); partial.complete = false;
  assert.equal(hint(MSG, 'Marla', partial, { projectId: 'p1' }), MSG);
  assert.equal(hint(MSG, 'Marla', rows(), { projectId: 'p1' }), MSG, 'a roster that does not say it is complete is not taken as complete');
});

test('a stopped agent Kosmos still knows (a profile, no pane) is not called no agent here', async () => {
  zedOff();
  const dir = require('./engine/store').PROFILES;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'homer.json');
  fs.writeFileSync(file, '{}');
  try {
    const r = await post('/tasks', { sentence: 'x', who: 'homer' });
    assert.equal(r.code, 400, r.text);
    assert.match(r.json.error, /^that agent is not on this project/, 'the old line, not some earlier refusal: ' + r.json.error);
    const c = await post('/tasks', { sentence: 'x', who: 'Marla' });
    assert.equal(c.json.error, PERSON(projectId, null, 'Marla'), 'CONTROL: with a profile on disk, a name nobody has still is');
  } finally { fs.rmSync(file, { force: true }); }
});

test('kosmos#9874: the lookup does not call register.survey (every agent\'s startup job, and its hidden-list write)', async () => {
  zedOff();
  const register = require('./engine/register');
  const real = register.survey;
  let calls = 0;
  register.survey = (...a) => { calls += 1; return real(...a); };
  try {
    const r = await post('/tasks', { sentence: 'x', who: 'Marla' });
    assert.equal(r.json.error, PERSON(projectId, null, 'Marla'));
    assert.equal(calls, 0, 'register.survey was called ' + calls + ' times');
  } finally { register.survey = real; }
});

test('kosmos#9874: a long name is cut before it is made well formed, so no half of a surrogate pair is left', async () => {
  zedOff();
  const who = 'M' + 'a'.repeat(38) + '\u{1F600}tail';   // the emoji straddles the 40-character cut
  const r = await post('/tasks', { sentence: 'x', who });
  assert.equal(r.code, 400, r.text);
  assert.match(r.json.error, /is not an agent on this computer/, r.json.error);
  assert.equal(r.json.error.isWellFormed(), true, 'no lone surrogate in: ' + r.json.error);
  assert.doesNotMatch(r.json.error, /\uFFFD/u, 'no replacement character either: ' + r.json.error);
});

test('kosmos#9874: a worker folder with no profile (a stray Kosmos still shows) is not called no agent here', async () => {
  zedOff();
  const dir = require('./engine/create').workerDir('bart');
  fs.mkdirSync(dir, { recursive: true });
  try {
    const r = await post('/tasks', { sentence: 'x', who: 'bart' });
    assert.equal(r.code, 400, r.text);
    assert.match(r.json.error, /^that agent is not on this project/, r.json.error);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const c = await post('/tasks', { sentence: 'x', who: 'bart' });
  assert.match(c.json.error, /^bart is not an agent on this computer/, 'CONTROL: with the folder gone it is: ' + c.json.error);
});

test('kosmos#9874: a stopped agent typed by the shown name its profile records is no stranger', async () => {
  zedOff();
  const dir = require('./engine/store').PROFILES;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'lisa.json');
  fs.writeFileSync(file, JSON.stringify({ displayName: 'Lisa Marie' }));
  try {
    const r = await post('/tasks', { sentence: 'x', who: 'Lisa Marie' });
    assert.equal(r.code, 400, r.text);
    assert.match(r.json.error, /^that agent is not on this project/, r.json.error);
    fs.writeFileSync(file, '{}');
    const c = await post('/tasks', { sentence: 'x', who: 'Lisa Marie' });
    assert.match(c.json.error, /^Lisa Marie is not an agent on this computer/, 'CONTROL: without the shown name it is: ' + c.json.error);
  } finally { fs.rmSync(file, { force: true }); }
});

test('kosmos#9874: a stopped agent with a shown-name override (claudebot shows as Splinter) is no stranger, whatever its profile records', async () => {
  zedOff();
  const dir = require('./engine/store').PROFILES;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'claudebot.json');
  fs.writeFileSync(file, JSON.stringify({ displayName: 'Something Else' }));
  try {
    const r = await post('/tasks', { sentence: 'x', who: 'Splinter' });
    assert.equal(r.code, 400, r.text);
    assert.match(r.json.error, /^that agent is not on this project/, r.json.error);
  } finally { fs.rmSync(file, { force: true }); }
});

// Last: it installs a fleet of its own, and the token test above failed (no agent matched its token) when it ran before it.
test('a name two agents answer to, or an agent\'s shown name, is no stranger: it keeps the old line', async () => {
  zedOff();
  const twins = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' }),
    fleet.agent('kit', { state: 'idle' }), fleet.agent('Kit', { state: 'idle' }),   // two agents whose names share one key
    fleet.agent('icecreamkitty', { state: 'idle', displayName: 'Ice Cream' })]);
  try {
    const r = await post('/tasks', { sentence: 'x', who: 'KIT' });
    assert.equal(r.code, 400, r.text);
    assert.doesNotMatch(r.json.error, /is not an agent on this computer/, r.json.error);
    const shown = await post('/tasks', { sentence: 'x', who: 'Ice Cream' });
    assert.doesNotMatch(shown.json.error, /is not an agent on this computer/, 'an agent typed by its shown name is no stranger: ' + shown.json.error);
    const c = await post('/tasks', { sentence: 'x', who: 'Kitten' });
    assert.match(c.json.error, /^Kitten is not an agent on this computer/, 'CONTROL: on the same roster, a name nobody has is');
  } finally { twins.restore(); }
});

/* kosmos#9874: a project whose id starts with - (a name like "- draft" makes one) is not printed into the hold step,
   which the command would read as an option: the placeholder is, as in the room note (messages.holdStepId). */
test('kosmos#9874: a project id starting with - is never printed into the hold step', async () => {
  const own = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' })]);
  try {
    const dash = projects.create({ name: '-draft' }).id;
    assert.ok(dash.startsWith('-'), 'the fixture made no leading-dash id: ' + dash);
    projects.mutate(dash, (p) => ({ ...p, agents: ['mara'] }));
    const at = async (id) => {
      const res = await fetch(`${base}/api/project/${encodeURIComponent(id)}/tasks`, {
        method: 'POST', headers: { 'content-type': 'application/json', ...asAgent('mara') }, body: JSON.stringify({ sentence: 'x', who: 'Marla' }),
      });
      return { code: res.status, json: await res.json() };
    };
    const r = await at(dash);
    assert.equal(r.code, 400, JSON.stringify(r.json));
    assert.equal(r.json.error, PERSON('<project-id>', null, 'Marla'));
    const c = await at(projectId);
    assert.equal(c.json.error, PERSON(projectId, null, 'Marla'), 'CONTROL: a plain id is printed, on the same roster');
  } finally { own.restore(); }
});
