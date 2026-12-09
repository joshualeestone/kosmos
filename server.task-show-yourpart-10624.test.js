'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10624 (feedback: a shared task read as finished to the agent whose own part was still open; only the idle
 * reminder told it otherwise): one project's task list read on an agent's own token with no order or state
 * (GET /api/tasks?project=, what `kosmos task show` reads; the lists send order=state and are not marked) marks a row whose mark does not cover that agent, as the
 * agent's --mine list does (#9177), and `kosmos task show` says so beside the state, with the command that records its
 * own part. Harness as server.tasks-mine-built-9177.test.js.
 *
 *   node --test server.task-show-yourpart-10624.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskshow-yourpart-10624-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');
const projectsEngine = require('./engine/projects');
const tasklist = require('./engine/tasklist');

const BOARD = 'BOARDTOKEN_test_10624_yourpart_0123456789';
let base;
let readerToken;
let otherToken;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const r = sendertoken.mint('reader-agent');
  const o = sendertoken.mint('other-agent');
  assert.ok(r.ok && o.ok, 'could not mint the agent tokens for the test');
  readerToken = r.token;
  otherToken = o.token;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function get(p, headers) {
  const res = await fetch(base + p, { headers });
  return { code: res.status, text: await res.text() };
}
const AT = '2026-12-09T12:00:00.000Z';
const both = () => [{ id: 1, who: 'reader-agent' }, { id: 2, who: 'other-agent' }];
/* 1 marked by other-agent only (the report: a colleague delivered, the reader's part open); 2 marked by the person;
   3 marked by reader-agent; 4 marked by other-agent with the reader's part closed; 5 as 1 but with checks; 6 unmarked. */
function withProject(t) {
  const realAll = projectsEngine.readAll;
  projectsEngine.readAll = () => [
    { id: 'projS', name: 'projS', agents: ['reader-agent', 'other-agent'], tasks: [
      { number: 1, sentence: 'delivered by other', parts: both(), builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
      { number: 2, sentence: 'person-marked', parts: both(), builtAt: AT, builtByPerson: true, builtWho: [], builtFreesAll: true },
      { number: 3, sentence: 'reader-marked', parts: both(), builtAt: AT, builtBy: 'reader-agent', builtWho: ['reader-agent'] },
      { number: 4, sentence: 'reader finished', parts: [{ id: 1, who: 'reader-agent', closedAt: AT }, { id: 2, who: 'other-agent' }],
        builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
      { number: 5, sentence: 'delivered with checks', parts: both(), builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'],
        doneWhen: ['the file opens'] },
      { number: 6, sentence: 'unmarked', parts: both() },
      { number: 8, sentence: 'nameless mark', parts: both(), builtAt: AT },
      { number: 9, sentence: 'legacy mark by name only', parts: both(), builtAt: AT, builtBy: 'other-agent' },
      { number: 10, sentence: 'blank name in the mark', parts: both(), builtAt: AT, builtWho: [''] },
      { number: 7, sentence: 'held, delivered by other', parts: both(), onHold: true, builtAt: AT, builtBy: 'other-agent', builtWho: ['other-agent'] },
    ] },
  ];
  t.after(() => { projectsEngine.readAll = realAll; });
}
const marked = (text) => (JSON.parse(text).tasks || []).filter((x) => x.builtForCaller === false).map((x) => x.number).sort((a, b) => a - b);
const show = (text, n) => tasklist.showLines(JSON.parse(text), n, 'projS').lines;

test('#10624: one project\'s list on an agent\'s token marks the rows whose mark does not cover that agent', async (t) => {
  withProject(t);
  const mine = await get('/api/tasks?project=projS', { 'x-kosmos-agent-token': readerToken });
  assert.equal(mine.code, 200, mine.text.slice(0, 300));
  assert.equal((JSON.parse(mine.text).tasks || []).length, 10, 'fixture: the ten tasks are listed');
  assert.deepEqual(marked(mine.text), [1, 5, 7, 8, 9, 10], mine.text.slice(0, 400));
  // What both CLIs send: the board token AND the agent's own token. The agent's token names the reader.
  const pair = await get('/api/tasks?project=projS', { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': readerToken });
  assert.equal(pair.code, 200, pair.text.slice(0, 300));
  assert.deepEqual(marked(pair.text), [1, 5, 7, 8, 9, 10]);
  // The lists (order=state, and a state) are not marked: their rows read as before.
  for (const q of ['&order=state', '&order=state&state=built', '&order=state&state=open', '&quietDays=1']) {   // quietDays cannot fail today (the stale list keeps only open rows; these group built): kept to pin the guard
    const l = await get('/api/tasks?project=projS' + q, { 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': readerToken });
    assert.equal(l.code, 200, q + ': ' + l.text.slice(0, 300));
    assert.deepEqual(marked(l.text), [], q);
  }
  // The other holder sees the mirror image: its own mark covers it, the reader's does not.
  const other = await get('/api/tasks?project=projS', { 'x-kosmos-agent-token': otherToken });
  assert.equal(other.code, 200, other.text.slice(0, 300));
  assert.deepEqual(marked(other.text), [3, 8, 9, 10], 'a mark naming nobody covers neither agent');
  // The person (the board token alone) names no reader: no row is marked, as before.
  const person = await get('/api/tasks?project=projS', { 'x-kosmos-board-token': BOARD });
  assert.equal(person.code, 200, person.text.slice(0, 300));
  assert.deepEqual(marked(person.text), []);
});

test('#10624: kosmos task show puts the reader\'s open part beside the state, with the command that records it', async (t) => {
  withProject(t);
  const mine = await get('/api/tasks?project=projS', { 'x-kosmos-agent-token': readerToken });
  assert.equal(mine.code, 200, mine.text.slice(0, 300));
  const one = show(mine.text, 1);
  assert.ok(one.includes('State: built; not for you: your part is still open'), one.join('\n'));
  const seven = show(mine.text, 7);
  assert.ok(seven.some((l) => l.startsWith('State: on hold') && l.endsWith('; built; not for you: your part is still open')), seven.join('\n'));
  assert.ok(one.includes("Your part: another holder's mark does not cover it. When your part is done, mark it yourself: kosmos task built projS 1 '<what you finished>'"), one.join('\n'));
  const five = show(mine.text, 5);
  assert.ok(five.some((l) => l.startsWith('Your part: ') && l.includes("kosmos task check projS 5 <check-number> met|unmet '<how you checked it>', then kosmos task built projS 5, with a note saying what is left if a check is not met")), five.join('\n'));
  const eight = show(mine.text, 8);
  assert.ok(eight.includes("Your part: the mark carries no name, so it covers nobody. If your part is done, mark it again from your own session: kosmos task built projS 8 '<what you finished>'"), eight.join('\n'));
  assert.ok(!eight.some((l) => l.includes('another holder')), eight.join('\n'));
  // As the reminder: a name is read from builtWho only, so a legacy builtBy alone, or a blank name, is a mark with no name.
  for (const n of [9, 10]) {
    const lines = show(mine.text, n);
    assert.ok(lines.some((l) => l.startsWith('Your part: the mark carries no name')), 'task ' + n + ':\n' + lines.join('\n'));
  }
  for (const n of [2, 3, 4, 6]) {
    const lines = show(mine.text, n);
    assert.ok(!lines.some((l) => l.startsWith('Your part:') || l.includes('not for you')), 'task ' + n + ':\n' + lines.join('\n'));
  }
  // The person's reading of task 1 is unchanged: built, no reader line.
  const person = await get('/api/tasks?project=projS', { 'x-kosmos-board-token': BOARD });
  const p1 = show(person.text, 1);
  assert.ok(p1.includes('State: built'), p1.join('\n'));
  assert.ok(!p1.some((l) => l.startsWith('Your part:')), p1.join('\n'));
});
