'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10276: a task message carries a send id its sender's CLI made (as a direct message does, kosmos#9637), so the
 * same message sent again after an unanswered try is recorded once. The real server.js on a local port, a sandboxed
 * data root and a stub fleet; the one boundary replaced is chat.deliverAsync (the call that types a line into an
 * agent's session), which records instead, so the test can count who was told.
 *
 * The limit is set to 2 an hour for each sender (AGENT_WORKFORCE_TASK_MSG_CAP), so "a repeat is not counted" can be
 * shown: each arm below uses its own agent, and the limit is each agent's own (kosmos#9936).
 *
 *   node --test server.task-send-id-10276.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tasksendid-10276-'));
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
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TASK_MSG_CAP = '2';   // read at require time

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const sendertoken = require('./engine/sendertoken');
const chat = require('./engine/chat');
const fleet = require('./test-support/fleet');
const win32job = require('./engine/win32job');

const NAMES = ['mona', 'leo', 'kit', 'zed', 'pat'];
const ID_X = 'a1'.repeat(16);
const ID_Y = 'b2'.repeat(16);
const ID_Z = 'c3'.repeat(16);
const ID_W = 'd4'.repeat(16);

let base;
let projectId;
let taskOne;
let taskTwo;
const tokens = {};
const typedInto = [];

test.before(async () => {
  // The Task Scheduler question never leaves the process (as server.task-msg-valve-768.test.js).
  win32job.setRunner(() => ({ ok: false, out: 'ERROR: The system cannot find the file specified.', code: 1 }));
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const roster = fleet.install(NAMES.map((n) => fleet.agent(n, { state: 'idle' }))).agents;
  const alpha = projects.create({ name: 'Alpha' });
  for (const n of NAMES) projects.addAgent(alpha.id, n, roster);
  projectId = alpha.id;
  taskOne = tasks.create(alpha.id, { sentence: 'The first task', who: 'leo' }, roster).number;
  taskTwo = tasks.create(alpha.id, { sentence: 'The second task', who: 'leo' }, roster).number;
  for (const n of NAMES) tokens[n] = sendertoken.mint(n).token;
  // The typing boundary: record what each assignee would have been sent.
  chat.deliverAsync = async (sessionName, line) => { typedInto.push({ sessionName, line }); return { state: 'placed' }; };
});
test.after(() => {
  win32job.setRunner(null);
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

// A process post, as an agent's CLI sends it: its own token, no browser header.
const send = async (who, task, body, headers = {}) => {
  const r = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${task}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-kosmos-agent-token': tokens[who] } : {}), ...headers },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  return { status: r.status, json: JSON.parse(raw), raw };
};
// The screen, as the board's own page sends it: a browser header and no agent token.
const SCREEN = { 'sec-fetch-site': 'same-origin' };
const said = (task) => taskchat.read(projectId, task).filter((r) => r.kind === 'said');

test('the same sender with the same send id twice records ONE message, tells nobody twice, and is not counted twice', async () => {
  typedInto.length = 0;
  const first = await send('mona', taskOne, { text: 'the lease is signed', send_id: ID_X });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.ok, true);
  assert.equal('duplicate' in first.json, false, 'the first send is not a repeat');
  assert.deepEqual(typedInto.map((t) => t.sessionName), ['leo'], 'setup: the assignee is told once by the first send');
  const rows = said(taskOne);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].send_id, ID_X, 'the recorded message does not carry its send id');
  assert.equal(rows[0].by, 'mona');

  const again = await send('mona', taskOne, { text: 'the lease is signed', send_id: ID_X });
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.equal(again.json.ok, true);
  assert.equal(again.json.duplicate, true, 'the repeat was not answered as a repeat: ' + JSON.stringify(again.json));
  assert.equal(again.json.at, rows[0].at, 'the repeat does not say when the first one was recorded');
  /* Review 1: the sentence also says what the repeat cannot know (who was told), and what to do if a new message was
     meant (the CLI lets the id go on this answer, so the same command once more is recorded as new). */
  assert.match(again.json.summary, /^It had been recorded the first time \(\d{4}-\d\d-\d\d \d\d:\d\d UTC\); it was not recorded twice\. Kosmos cannot say here who was told\. If you meant a new message, run the command once more\.$/);
  // Review 1: install/kosmos reads the answer as text: it starts {"ok":true and carries "duplicate":true.
  assert.ok(again.raw.startsWith('{"ok":true'), again.raw);
  assert.ok(again.raw.includes('"duplicate":true'), again.raw);
  assert.equal(first.raw.includes('"duplicate":true'), false, 'CONTROL: a first send does not read as a repeat: ' + first.raw);
  assert.equal(again.json.summary.includes('"'), false, 'install/kosmos reads the summary up to the next double quote');
  assert.equal('delivered' in again.json, false, 'a repeat tells nobody, so it lists nobody');
  assert.equal(said(taskOne).length, 1, 'the repeat was recorded a second time');
  assert.equal(typedInto.length, 1, 'the assignee was told a second time: ' + JSON.stringify(typedInto));

  /* Not counted: the limit is 2 an hour. One message and two repeats so far; if a repeat counted, the next new
     message would be refused here. */
  assert.equal((await send('mona', taskOne, { text: 'the lease is signed', send_id: ID_X })).json.duplicate, true);
  const second = await send('mona', taskOne, { text: 'a second message', send_id: ID_Y });
  assert.equal(second.status, 200, 'a repeat was counted against the limit: ' + JSON.stringify(second.json));
  // CONTROL: the limit does stop this sender, at its second counted message.
  const third = await send('mona', taskOne, { text: 'a third message', send_id: ID_Z });
  assert.equal(third.status, 429, 'CONTROL: the limit of 2 did not stop a third new message, so the arm above shows nothing');
  assert.equal(said(taskOne).length, 2);
  // And a sender at its limit still hears the truth about a message it already recorded.
  const late = await send('mona', taskOne, { text: 'the lease is signed', send_id: ID_X });
  assert.equal(late.status, 200, JSON.stringify(late.json));
  assert.equal(late.json.duplicate, true);
  assert.equal(said(taskOne).length, 2);
  assert.equal(typedInto.length, 2, 'only the two recorded messages told the assignee');
});

test('a different sender with the same send id is NOT a repeat: it is recorded', async () => {
  const before = said(taskOne).length;
  const r = await send('kit', taskOne, { text: 'the lease is signed', send_id: ID_X });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal('duplicate' in r.json, false, 'another agent\'s message was folded into mona\'s');
  assert.ok(Array.isArray(r.json.delivered));
  const rows = said(taskOne);
  assert.equal(rows.length, before + 1);
  assert.equal(rows[rows.length - 1].by, 'kit');
  assert.equal(rows[rows.length - 1].send_id, ID_X);
});

test('the same sender and send id on a DIFFERENT task is not a repeat', async () => {
  assert.equal(said(taskTwo).length, 0, 'setup: the second task has no messages yet');
  const r = await send('kit', taskTwo, { text: 'the lease is signed', send_id: ID_X });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal('duplicate' in r.json, false, 'a message on another task was taken for a repeat');
  assert.equal(said(taskTwo).length, 1);
});

test('a malformed send_id is refused (400) and records nothing', async () => {
  const before = said(taskOne).length;
  const told = typedInto.length;
  for (const bad of ['xyz', 'A1'.repeat(16), 'a1'.repeat(15), 'a1'.repeat(17), 12, null, '', ['a1'.repeat(16)]]) {
    const r = await send('zed', taskOne, { text: 'hello', send_id: bad });
    assert.equal(r.status, 400, 'send_id ' + JSON.stringify(bad) + ' was not refused: ' + JSON.stringify(r.json));
    assert.equal(r.json.error, 'send_id must be 32 lowercase hexadecimal characters');
  }
  assert.equal(said(taskOne).length, before, 'a refused message was recorded');
  assert.equal(typedInto.length, told, 'a refused message told someone');
  // CONTROL: the same agent with a well-formed id is recorded, so the refusals above are about the id.
  assert.equal((await send('zed', taskOne, { text: 'hello', send_id: ID_W })).status, 200);
  assert.equal(said(taskOne).length, before + 1);
});

test('with no send id, the same words twice are still two messages (as before)', async () => {
  const before = said(taskOne).length;
  const a = await send('pat', taskOne, { text: 'yes' });
  const b = await send('pat', taskOne, { text: 'yes' });
  assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.equal(b.status, 200, JSON.stringify(b.json));
  assert.equal('duplicate' in a.json, false);
  assert.equal('duplicate' in b.json, false);
  const rows = said(taskOne);
  assert.equal(rows.length, before + 2);
  assert.equal('send_id' in rows[rows.length - 1], false, 'a message sent with no id stores none');
});

test('a sender Kosmos cannot name is matched with itself only, never with a named agent', async () => {
  // kit recorded ID_X on the second task above; a caller with no token is another sender, so it is recorded.
  const before = said(taskTwo).length;
  const first = await send(null, taskTwo, { text: 'the lease is signed', send_id: ID_X });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal('duplicate' in first.json, false);
  assert.equal(said(taskTwo).length, before + 1);
  const again = await send(null, taskTwo, { text: 'the lease is signed', send_id: ID_X });
  assert.equal(again.json.duplicate, true, JSON.stringify(again.json));
  assert.equal(said(taskTwo).length, before + 1);
});

test('tasks.saidWithId finds only that sender\'s message with that id; tasks.say stores only a well-formed id', () => {
  const row = tasks.saidWithId(projectId, taskOne, ID_X, { by: 'mona' });
  assert.ok(row && row.text === 'the lease is signed' && row.by === 'mona', JSON.stringify(row));
  assert.equal(tasks.saidWithId(projectId, taskOne, ID_X, { by: 'leo' }), null);
  assert.equal(tasks.saidWithId(projectId, taskOne, ID_X, { person: true }), null, 'the person is not an agent\'s sender');
  assert.equal(tasks.saidWithId(projectId, taskOne, 'e5'.repeat(16), { by: 'mona' }), null);
  assert.equal(tasks.saidWithId(projectId, taskOne, 'not an id', { by: 'mona' }), null);
  assert.equal(tasks.saidWithId(projectId, 9999, ID_X, { by: 'mona' }), null);
  tasks.say(projectId, taskTwo, 'stored without an id', { by: 'mona', sendId: 'NOT-AN-ID' });
  const last = said(taskTwo).pop();
  assert.equal(last.text, 'stored without an id');
  assert.equal('send_id' in last, false);
});

test('review 1: the screen with a send id twice is one message; an agent with the person\'s id is not folded into it', async () => {
  const ID_P = 'e6'.repeat(16);
  const before = said(taskTwo).length;
  const first = await send(null, taskTwo, { text: 'from the person', send_id: ID_P }, SCREEN);
  assert.equal(first.status, 200, first.raw);
  assert.equal('duplicate' in first.json, false);
  const row = said(taskTwo).pop();
  assert.equal(row.person, true, 'setup: this request was not read as the screen: ' + JSON.stringify(row));
  assert.equal(row.send_id, ID_P);
  const again = await send(null, taskTwo, { text: 'from the person', send_id: ID_P }, SCREEN);
  assert.equal(again.status, 200, again.raw);
  assert.equal(again.json.duplicate, true, 'the person\'s repeat was recorded a second time: ' + again.raw);
  assert.equal(said(taskTwo).length, before + 1);
  // An agent sending the person's id is another sender: recorded, not answered as the person's repeat.
  const agent = await send('leo', taskTwo, { text: 'from an agent', send_id: ID_P });
  assert.equal(agent.status, 200, agent.raw);
  assert.equal('duplicate' in agent.json, false, 'an agent\'s message was folded into the person\'s: ' + agent.raw);
  assert.equal(said(taskTwo).length, before + 2);
  assert.equal(said(taskTwo).pop().by, 'leo');
  // And the other way: the screen sending an id an agent used (kit recorded ID_X on this task) is recorded.
  const person = await send(null, taskTwo, { text: 'the person, with an agent\'s id', send_id: ID_X }, SCREEN);
  assert.equal(person.status, 200, person.raw);
  assert.equal('duplicate' in person.json, false, 'the person\'s message was folded into an agent\'s: ' + person.raw);
  assert.equal(said(taskTwo).length, before + 3);
});

test('review 1: a reader of the task\'s activity is not given a message\'s send id', async () => {
  // CONTROL: the record itself carries ids on this task, so their absence below is the route's doing.
  assert.ok(said(taskOne).some((r) => r.send_id === ID_X), 'setup: no recorded message carries a send id');
  for (const headers of [{ 'x-kosmos-agent-token': tokens.leo }, SCREEN]) {
    for (const q of ['', '?words=1']) {
      const r = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${taskOne}/activity${q}`, { headers });
      const raw = await r.text();
      assert.equal(r.status, 200, raw);
      assert.ok(raw.includes('the lease is signed'), 'setup: the answer does not carry the task\'s messages: ' + raw.slice(0, 200));
      assert.equal(raw.includes('send_id'), false, 'the activity answer carries a send id: ' + raw.slice(0, 400));
      assert.equal(raw.includes(ID_X), false);
    }
  }
});
