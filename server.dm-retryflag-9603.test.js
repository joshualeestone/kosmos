'use strict';

/**
 * kosmos#9603: an answer of POST /api/agent/<name>/thread that can NEVER succeed if the same request is sent again
 * unchanged carries `retry: false` with a reason, so a listener that retries (homer-listener) can skip it instead of
 * holding its queue forever. Two reasons, so a skip never reads as a loss:
 *   because: 'invalid'  a body the route will never accept (4xx)
 *   because: 'kept'     200 could_not with duplicateOf: the same words are already kept and still go
 * Anything that can clear carries `retry: true` or no flag, and never `false`. The table of answers is on the card.
 *
 *   node --test server.dm-retryflag-9603.test.js
 */
require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dm-retryflag-9603-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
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
const app = require('./server');
const { start, server } = app;
const status = require('./engine/status');
const create = require('./engine/create');
const limitqueue = require('./engine/limitqueue');
const fleet = require('./test-support/fleet');

const RUNNING = () => fleet.line({ session: 'raph', claim: 'raph' }) + '\n';
let source = RUNNING;
let base;
const realError = console.error;
test.before(async () => {
  status.setPaneSource(() => source());
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.beforeEach(() => {
  source = RUNNING;
  console.error = () => {};
  app._setStartWaitForTest({ maxMs: 0 });
  app._setClaudeReadProblemForTest(() => null);
  fs.mkdirSync(create.workerDir('raph'), { recursive: true });
});
test.afterEach(() => { console.error = realError; });
test.after(() => {
  console.error = realError;
  app._setClaudeReadProblemForTest(null);
  app._setStartWaitForTest(null);
  status.setPaneSource(null);
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function post(name, raw) {
  const res = await fetch(`${base}/api/agent/${name}/thread`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: raw,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const send = (body, name = 'raph') => post(name, JSON.stringify(body));

function neverClears(r, what) {
  assert.equal(r.status, 400, what + ': ' + JSON.stringify(r.json));
  assert.equal(r.json.retry, false, what + ' says it can never clear: ' + JSON.stringify(r.json));
  assert.equal(r.json.because, 'invalid', what + ' names its reason: ' + JSON.stringify(r.json));
  assert.equal(typeof r.json.error, 'string');
}

// One per never-clears row of the card's table.
const NEVER = [
  ['a name that does not decode', () => post('%E0%A4%A', JSON.stringify({ text: 'hi' }))],
  ['a body that does not parse', () => post('raph', '{not json')],
  ['text that fails messageProblem', () => send({ text: '' })],
  ['text that fails messageProblem (a control character)', () => send({ text: 'hi\u001b[31m' })],
  ['automatic that is not true', () => send({ text: 'hi', automatic: 'yes' })],
  ['asked that is not text', () => send({ text: 'hi', asked: 7 })],
  ['an automatic message with extras', () => send({ text: 'hi', automatic: true, chose: 'Yes' })],
  ['retry_of that is not a non-empty string', () => send({ text: 'hi', retry_of: '' })],
  ['retry_of with extras', () => send({ text: 'hi', retry_of: '2026-12-01T00:00:00.000Z', reply_to: 'x' })],
  ['request that is not 64 hex', () => send({ text: '1', request: 'nope' })],
  ['more attachments than allowed', () => send({ text: 'hi', attachments: Array.from({ length: 11 }, (_, i) => 'a' + i) })],
  ['reply_to that is not a non-empty string', () => send({ text: 'hi', reply_to: 7 })],
];
for (const [what, call] of NEVER) {
  test('#9603 never clears: ' + what + ' answers retry: false, because invalid', async () => {
    neverClears(await call(), what);
  });
}

test('#9603 never clears: a body over the size limit is answered retry: false, or the connection is cut', async () => {
  // readBody destroys the request past its limit, so the answer may never arrive; when it does, it says false.
  let r = null;
  try { r = await post('raph', JSON.stringify({ text: 'x'.repeat(7 * 1024 * 1024) })); } catch { r = null; }
  if (r && r.json) neverClears(r, 'an oversized body');
});

test('#9603 CONTROL: a 409 unreadable roster keeps retry: true and never false', async () => {
  source = () => null;
  const r = await send({ text: 'hello' });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.equal(r.json.retry, true);
  assert.equal(r.json.because, 'unreadable');
});

test('#9603 CONTROL: a 404 unknown name (the agent can be created) carries no false', async () => {
  source = () => '';
  const r = await send({ text: 'hello' }, 'nobody');
  assert.equal(r.status, 404, JSON.stringify(r.json));
  assert.notEqual(r.json.retry, false);
});

test('#9603 CONTROL: an unknown attachment (it may still be uploading) is a 400 with no false', async () => {
  const r = await send({ text: 'hi', attachment: 'not-yet-here' });
  assert.equal(r.status, 400, JSON.stringify(r.json));
  assert.notEqual(r.json.retry, false, 'an unknown attachment is unsure, so no flag: ' + JSON.stringify(r.json));
  assert.equal(r.json.because, undefined);
});

test('#9603 CONTROL: a plain send to a running agent carries no retry flag at all', async () => {
  const r = await send({ text: 'hello there' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.retry, undefined, JSON.stringify(r.json));
  assert.equal(r.json.because, undefined);
});

test('#9603 could_not with duplicateOf answers retry: false with its own reason, kept, so a skip never reads as a loss', async () => {
  // Dated after every row the earlier tests wrote: a kept copy folds only while nothing was said since it.
  await new Promise((r) => setTimeout(r, 5));
  const at = new Date().toISOString();
  assert.ok(limitqueue.add('raph', { id: 'dm-' + at + '-9603', from: '', kind: 'dm', text: 'the kept words', envelope: '', trailer: '',
    at, reset: at, input: true, plain: true }), 'CONTROL: the kept copy is really in the queue');
  try {
    const r = await send({ text: 'the kept words' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.delivery.state, 'could_not', JSON.stringify(r.json));
    assert.equal(typeof r.json.delivery.duplicateOf, 'string', 'the duplicate path really ran: ' + JSON.stringify(r.json));
    assert.equal(r.json.retry, false);
    assert.equal(r.json.because, 'kept', 'its own reason, never invalid: ' + JSON.stringify(r.json));
    const other = await send({ text: 'different words' });
    assert.notEqual(other.json.because, 'kept', 'CONTROL: other words are not answered as the kept copy: ' + JSON.stringify(other.json));
  } finally {
    try { limitqueue.settle('raph', 'dm-' + at + '-9603'); } catch { /* gone */ }
  }
});
