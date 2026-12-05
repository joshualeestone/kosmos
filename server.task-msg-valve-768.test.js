'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The task-message valve (#768): a PROCESS (an agent running `kosmos task message`)
 * is rate-limited so a looping agent cannot spam a task's people; the OPERATOR (the
 * board, which sends the `sec-fetch-site` header) is never limited. Isolated in its
 * own file with a low cap (AGENT_WORKFORCE_TASK_MSG_CAP=2), so the counter and cap do
 * not couple to the other message tests.
 *
 *   node --test server.task-msg-valve-768.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgvalve-'));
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
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const win32job = require('./engine/win32job');

let base;
let projectId;
let taskNum;
test.before(async () => {
  /* On Windows the board asks Task Scheduler whether each agent has a task. This
     fleet is a stub, and a real one may share the account, so the question never
     leaves the process (win32-cli-verbs review round 1: the suite's schtasks guard
     caught `Kosmos\agent-mona` from this file). */
  win32job.setRunner(() => ({ ok: false, out: 'ERROR: The system cannot find the file specified.', code: 1 }));
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('outsider', { state: 'idle' })]).agents;   // outsider is on no project (#4491)
  const a = projects.create({ name: 'Alpha' });
  projects.addAgent(a.id, 'mona', roster);
  const made = tasks.create(a.id, { sentence: 'A task', who: 'mona' }, roster);
  projectId = a.id;
  taskNum = made.number;
});

// A PROCESS post (no sec-fetch-site header, no allowed Origin) is what an agent's CLI
// curl looks like; a SCREEN post carries sec-fetch-site, as a browser does.
const post = async (headers) =>
  fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${taskNum}/message`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ text: 'ping' }),
  });

test('a process is valved after the cap; the operator (screen) never is', async () => {
  // Cap is 2. Two process posts pass, the third is refused 429.
  assert.equal((await post()).status, 200, 'first process message should pass');
  assert.equal((await post()).status, 200, 'second process message should pass');
  const third = await post();
  assert.equal(third.status, 429, 'the third process message should be valved');
  // #3959: both CLIs print only the error text, so it must carry the limit, whose it is (kosmos#9936: each
  // agent's own), and when it lifts; the header and field carry the same wait.
  const body3 = await third.json();
  // A process with no agent token is a sender Kosmos cannot name: those share one count, and are told so (#9936 review 2).
  assert.match(body3.error, /senders Kosmos could not name \(a person at a terminal, or an agent without its token\) have sent 2 task messages in the last hour, which is at or over the limit of 2 an hour that they share \(a safety stop for an agent stuck in a loop; named agents are not paused\)/);
  assert.match(body3.error, /pausing task messages from senders it cannot name\. They can send task messages again in about \d+ minutes?;/);
  assert.match(body3.error, /from the screen/);
  assert.equal(typeof body3.retry_after_secs, 'number');
  assert.equal(third.headers.get('retry-after'), String(body3.retry_after_secs), 'the header and the field disagree');
  // The operator (a screen post) is exempt even though the process cap is spent.
  assert.equal((await post({ 'sec-fetch-site': 'same-origin' })).status, 200,
    'the operator must never be valved, even after the process cap is spent');
});

test('win32-cli-verbs: a request presenting a VALID agent token is valved even when it also sends Sec-Fetch-Site', async () => {
  /* The cap is spent by the test above. An agent's own token plus a browser header
     must not read as the operator's screen (isViaScreen), or a looping agent could
     skip the valve by adding one header. */
  const minted = sendertoken.mint('mona');
  assert.equal(minted.ok, true, minted.because);
  /* kosmos#9936: the limit is each agent's, so mona spends her own first (the test above spent an unnamed caller's). */
  for (let i = 0; i < 10 && (await post({ 'x-kosmos-agent-token': minted.token })).status !== 429; i += 1) { /* until valved */ }
  const r = await post({ 'x-kosmos-agent-token': minted.token, 'sec-fetch-site': 'same-origin', origin: base });
  assert.equal(r.status, 429, 'an agent token with a browser header skipped the task-message valve');
  assert.match((await r.json()).error, /pausing this agent's task messages/);
});

test('#4491 slice 3: with the cap spent, an agent that is not on the project hears 403 (why), not 429 (the breaker)', async () => {
  /* kosmos#9936 review 2: the limit is each agent's, so it is the OUTSIDER's own count that must be spent. It cannot
     post through the route (it is on no project), so its count is seeded directly, then put back. */
  const { seedTaskMessageSendsForTests, taskMessageRefusal } = require('./server');
  const now = Date.now();
  const outsiderTimes = [now - 2000, now - 1000];
  const restore = seedTaskMessageSendsForTests(outsiderTimes, outsiderTimes, 'outsider');
  try {
    assert.ok(taskMessageRefusal(Date.now(), 0, false, 'outsider'), 'setup: the outsider\'s own count is not at the limit, so the order below proves nothing');
    const outsider = sendertoken.mint('outsider');
    assert.equal(outsider.ok, true, outsider.because);
    const r = await post({ 'x-kosmos-agent-token': outsider.token });
    assert.equal(r.status, 403, 'a non-member heard the breaker instead of why: ' + r.status);
    assert.match((await r.json()).error, /not on this project/);
  } finally { restore(); }
  /* CONTROL: a member at its own limit at the same moment still hears the breaker, so the 403 is membership, not a
     broken valve (kosmos#9936: mona spends her own count first, as the limit is each agent's). */
  const monaTok = sendertoken.mint('mona').token;
  for (let i = 0; i < 10 && (await post({ 'x-kosmos-agent-token': monaTok })).status !== 429; i += 1) { /* until valved */ }
  const member = await post({ 'x-kosmos-agent-token': monaTok });
  assert.equal(member.status, 429);
});

test('kosmos#9936: one agent at its limit does not pause another; each is stopped at its own', async () => {
  /* The card: a busy hour of many agents spent one shared count and refused everyone's task replies. A loop is one
     agent, so the count is each agent's. Fresh agents, so nothing above has spent theirs. */
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('outsider', { state: 'idle' }),
    fleet.agent('looper', { state: 'idle' }), fleet.agent('busy', { state: 'idle' })]).agents;
  projects.addAgent(projectId, 'looper', roster);
  projects.addAgent(projectId, 'busy', roster);
  const looper = sendertoken.mint('looper').token;
  const busy = sendertoken.mint('busy').token;
  assert.equal((await post({ 'x-kosmos-agent-token': looper })).status, 200);
  assert.equal((await post({ 'x-kosmos-agent-token': looper })).status, 200);
  const stopped = await post({ 'x-kosmos-agent-token': looper });
  assert.equal(stopped.status, 429, 'the looping agent was not stopped at its own limit of 2');
  assert.match((await stopped.json()).error, /this agent has sent 2 task messages/);
  // The other agent is not paused by the first one's count (with one shared count it would be refused here).
  assert.equal((await post({ 'x-kosmos-agent-token': busy })).status, 200, 'another agent was paused by the looper');
  assert.equal((await post({ 'x-kosmos-agent-token': busy })).status, 200);
  assert.equal((await post({ 'x-kosmos-agent-token': busy })).status, 429, 'CONTROL: the second agent is stopped at its own limit too');
});

test('kosmos#9936 review 2: a task message lands in the sender\'s own count, by its board name in any case', async () => {
  const { taskMessageSendCountForTests } = require('./server');
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('outsider', { state: 'idle' }),
    fleet.agent('looper', { state: 'idle' }), fleet.agent('busy', { state: 'idle' }), fleet.agent('Keyed', { state: 'idle' })]).agents;
  projects.addAgent(projectId, 'Keyed', roster);
  const before = taskMessageSendCountForTests('keyed');
  const unnamedBefore = taskMessageSendCountForTests('');
  assert.equal((await post({ 'x-kosmos-agent-token': sendertoken.mint('Keyed').token })).status, 200);
  // Read in another case: the key is folded, so 'KEYED' and 'keyed' are one count.
  assert.equal(taskMessageSendCountForTests('KEYED'), before + 1, 'the message did not land in the sender\'s own count');
  assert.equal(taskMessageSendCountForTests(''), unnamedBefore, 'a named sender\'s message landed in the unnamed count');
});

test('#3959: with the cap set to 0, agent task messages are refused as switched off, with no retry time', async () => {
  const { setTaskMsgCapForTests } = require('./server');
  setTaskMsgCapForTests(0);
  try {
    const r = await post();
    assert.equal(r.status, 429);
    const b = await r.json();
    assert.match(b.error, /agent task messages are switched off on this computer \(AGENT_WORKFORCE_TASK_MSG_CAP is 0\)/);
    assert.match(b.error, /from the screen/);
    assert.equal(r.headers.get('retry-after'), null, 'a switched-off cap offered a retry time');
    assert.equal(b.retry_after_secs, undefined, 'a switched-off cap offered retry_after_secs');
    assert.equal((await post({ 'sec-fetch-site': 'same-origin' })).status, 200, 'the operator was valved by a 0 cap');
  } finally { setTaskMsgCapForTests(); }
});

test.after(() => { win32job.setRunner(null); try { server.close(); } catch { /* already down */ } });
