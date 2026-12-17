'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11358: a line break in a task message is kept. The transcript store used to turn every control character into
 * a space (engine/taskchat.js clean), though JSON.stringify writes a line break as the two characters \n and a row
 * never splits. Now a 'said' row's own text keeps \n (\r\n and a lone \r become \n), and every other field and every
 * one-line place stays one line: the ack check, the task list's last message, the words the CLIs print for
 * `task activity`, and delivery into a session (chat.cleanMessage).
 *
 *   node --test server.task-message-lines-11358.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tasklines-'));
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

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const chat = require('./engine/chat');
const { lastSaidWords } = require('./engine/tasklist');
const { phrase } = require('./engine/taskactphrase');
const fleet = require('./test-support/fleet');

let base;
let projectId;
let taskNum;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' })]).agents;
  const a = projects.create({ name: 'Lines' });
  projects.addAgent(a.id, 'mona', roster);
  projectId = a.id;
  taskNum = tasks.create(a.id, { sentence: 'Write the copy', who: 'mona' }, roster).number;
});

const say = (body) => fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${taskNum}/message`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const said = async () => (await (await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${taskNum}/activity`)).json())
  .events.filter((e) => e.kind === 'said');

test('a message sent with line breaks reads back with them; \\r\\n and a lone \\r become \\n, a tab and a bell a space', async () => {
  const res = await say({ text: 'first line\r\nsecond line\rthird\tfourth\x07end\nlast' });
  assert.equal(res.status, 200);
  const rows = await said();
  assert.equal(rows[rows.length - 1].text, 'first line\nsecond line\nthird fourth end\nlast');
});

test('the row is still one physical line in the transcript file', () => {
  const lines = fs.readFileSync(taskchat.taskChatFile(projectId, taskNum), 'utf8').split('\n').filter(Boolean);
  assert.ok(lines.length >= 2, 'the transcript has fewer rows than written');
  for (const l of lines) assert.doesNotThrow(() => JSON.parse(l), 'a row split across lines: ' + l);
  assert.ok(lines.some((l) => l.includes('first line\\nsecond line')), 'the escaped line break is not in the file');
});

test('every other field, and the text of any other kind of row, stays one line', () => {
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'held', because: 'wait\nfor the client', text: 'a\nb' }), true);
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'said', text: 'x\ny', by: 'mo\nna' }), true);
  const rows = taskchat.read(projectId, taskNum);
  const held = rows.filter((r) => r.kind === 'held').pop();
  assert.equal(held.because, 'wait for the client');
  assert.equal(held.text, 'a b');
  const s = rows.filter((r) => r.kind === 'said').pop();
  assert.equal(s.text, 'x\ny');
  assert.equal(s.by, 'mo na');
});

test('one-line places flatten a kept line break at their own edge', () => {
  // the ack check (engine/tasks.js onlyAck reads chat.acknowledgementOnly): an ack with a line break is still an ack,
  // and the control shows the check can say no
  assert.equal(chat.acknowledgementOnly('thanks'), true);
  assert.equal(chat.acknowledgementOnly('thanks\n'), true);
  assert.equal(chat.acknowledgementOnly('ok\nthanks'), true);
  assert.equal(chat.acknowledgementOnly('thanks\nwhy is it 3?'), false);
  // the function the task-message route's delivery folds with (the route types the request's own text, never the
  // stored row; this pins the edge, not the route)
  assert.equal(chat.cleanMessage('one\ntwo'), 'one two');
  // a row as the store keeps it (a real 'said' row carries `by`), read back from the transcript
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'said', text: 'one\ntwo', by: 'mona' }), true);
  const row = taskchat.read(projectId, taskNum).filter((r) => r.kind === 'said').pop();
  assert.equal(row.text, 'one\ntwo', 'CONTROL: the stored row kept its line break');
  // the task list's last message, as both CLIs print it
  assert.match(lastSaidWords({ lastSaid: { text: row.text, by: row.by } }), /last message from mona: "one two"/);
  // the words the CLIs print for `task activity` (an agent's words) stay one line; the page's own words keep the break
  assert.equal(phrase(row, (n) => n, { forAgent: true }), 'A message: "one two"');
  assert.equal(phrase(row, (n) => n), 'one\ntwo');
});

test('a run of empty lines keeps at most one blank line', () => {
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'said', text: 'a' + '\n'.repeat(500) + 'b\n\nc' }), true);
  assert.equal(taskchat.read(projectId, taskNum).filter((r) => r.kind === 'said').pop().text, 'a\n\nb\n\nc');
  // review 2: a line of only spaces or tabs is blank too
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'said', text: 'a' + '\n\t '.repeat(50) + '\nb  \nc' }), true);
  assert.equal(taskchat.read(projectId, taskNum).filter((r) => r.kind === 'said').pop().text, 'a\n\nb\nc');
  // reviews 4 and 5: no blank line at either end (callers trim, but a control character survives trim() and becomes a
  // space only in the store)
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'said', text: '\x07\nok\n\x07' }), true);
  assert.equal(taskchat.read(projectId, taskNum).filter((r) => r.kind === 'said').pop().text, 'ok');
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'said', text: '\n \n done\n\n \n' }), true);
  assert.equal(taskchat.read(projectId, taskNum).filter((r) => r.kind === 'said').pop().text, ' done');
  // review 3: the Unicode line breaks are line breaks, and a line of only no-break spaces is blank
  assert.equal(taskchat.record(projectId, taskNum, { kind: 'said', text: 'a\u2028b\u2029c\u0085d' + '\n\u00a0'.repeat(5) + '\ne' }), true);
  assert.equal(taskchat.read(projectId, taskNum).filter((r) => r.kind === 'said').pop().text, 'a\nb\nc\nd\n\ne');
});

test('the board draws a message line break as a line break (the activity line keeps white-space: pre-line)', () => {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const rule = html.split('\n').find((l) => l.startsWith('.tkact .tkact-what {'));
  assert.ok(rule, 'the activity line rule is gone');
  assert.match(rule, /white-space:\s*pre-line/);
});

test.after(() => { try { server.close(); } catch { /* already down */ } });
