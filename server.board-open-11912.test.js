'use strict';
/**
 * kosmos#11912 (feedback 12-27, after kosmos#11611): a for-you hold that reads "its question not shown on the person's
 * screen yet" could not tell its agent whether the person had looked at the board at all. The person's page posts
 * POST /api/board-open while it is on a visible, focused tab (web/index.html boardOpenSweep), the board keeps the latest
 * time only (engine/boardopen.js), and the task list both CLIs read sends it on the rows that say not shown yet
 * (personBoardOpenAt: a time, or null for none recorded; engine/tasklist.js boardOpenWords).
 * Same harness as server.hold-shown-11611.test.js.
 *
 *   node --test server.board-open-11912.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-boardopen-11912-'));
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
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const tasklist = require('./engine/tasklist');
const boardopen = require('./engine/boardopen');

const BOARD = 'BOARDTOKEN_test_11912_boardopen_0123456789ab';
let base;
let agentToken;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const a = sendertoken.mint('asker-agent');
  assert.ok(a.ok, 'could not mint the agent token for the test');
  agentToken = a.token;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function call(p, { method = 'GET', headers = {} } = {}) {
  const res = await fetch(base + p, { method, redirect: 'manual', headers });
  return { code: res.status, text: await res.text().catch(() => '') };
}
const asBoard = { 'x-kosmos-board-token': BOARD };
const asPage = { ...asBoard, 'sec-fetch-site': 'same-origin' };
const opened = (headers = asPage) => call('/api/board-open', { method: 'POST', headers });
const forget = () => { try { fs.unlinkSync(boardopen.openFile()); } catch { /* none yet */ } };

let seq = 0;
function board() {
  const p = projects.create({ name: 'Open ' + (++seq), agents: ['asker-agent'] });
  const forYou = tasks.create(p.id, { sentence: 'pick a price', who: 'asker-agent' }).number;
  tasks.setOnHold(p.id, forYou, true, { forPerson: true, because: 'which price?' });
  const parked = tasks.create(p.id, { sentence: 'parked', who: 'asker-agent' }).number;
  tasks.setOnHold(p.id, parked, true);
  return { id: p.id, forYou, parked };
}
async function listed(query) {
  const r = await call('/api/tasks?' + query, { headers: { 'x-kosmos-agent-token': agentToken } });
  assert.equal(r.code, 200, r.text);
  return JSON.parse(r.text);
}

test('#11912: only the person\'s page can say their board is open; an agent\'s token or the board token alone cannot', async () => {
  forget();
  assert.equal((await opened({ 'x-kosmos-agent-token': agentToken })).code, 403, 'an agent cannot say the person looked');
  assert.equal((await opened(asBoard)).code, 403, 'no browser metadata: not the page');
  assert.equal(boardopen.openAt(), null, 'nothing was recorded by either');
  const before = Date.now();
  const r = await opened();
  assert.equal(r.code, 200, r.text);
  const at = JSON.parse(r.text).openAt;
  assert.ok(Date.parse(at) >= before - 1000, 'the time it was open');
  assert.equal(boardopen.openAt(), at, 'kept');
});

test('#11912: the not-shown row carries null before any open, then the time; a shown row and an ordinary hold carry none', async () => {
  forget();
  const b = board();
  const q = 'project=' + encodeURIComponent(b.id);
  let rows = (await listed(q)).tasks;
  const row = rows.find((x) => x.number === b.forYou);
  assert.equal(row.onHoldShownAt, null, 'control: not shown yet');
  assert.ok(Object.prototype.hasOwnProperty.call(row, 'personBoardOpenAt'), 'the key is there');
  assert.equal(row.personBoardOpenAt, null, 'no open recorded yet');
  assert.equal(typeof row.onHoldAskedSince, 'string', 'the row carries when the question was asked, which the words compare against');
  assert.match(tasklist.showLines({ tasks: rows }, b.forYou, b.id).lines.join('\n'), /no time their board was open on their screen is recorded yet/);
  const parked = rows.find((x) => x.number === b.parked);
  assert.equal('personBoardOpenAt' in parked, false, 'an ordinary hold carries none');

  const at = JSON.parse((await opened()).text).openAt;
  const held = await listed(q + '&order=state&state=held');
  assert.equal(held.tasks.find((x) => x.number === b.forYou).personBoardOpenAt, at);
  assert.match(tasklist.compactLines(held, 'blocked', b.id).lines.join('\n'),
    /its question not shown on the person's screen yet; their board has been open on their screen since you asked, last at \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)/);

  // Shown: the open time is no longer sent, and the shown words stand alone.
  await fetch(base + '/api/project/' + encodeURIComponent(b.id) + '/task/' + b.forYou + '/hold-shown',
    { method: 'POST', headers: { ...asPage, 'content-type': 'application/json' }, body: JSON.stringify({ question: 'which price?' }) });
  rows = (await listed(q)).tasks;
  const after = rows.find((x) => x.number === b.forYou);
  assert.equal(typeof after.onHoldShownAt, 'string', 'shown now');
  assert.equal('personBoardOpenAt' in after, false, 'a shown row carries no open time');
  assert.doesNotMatch(tasklist.showLines({ tasks: rows }, b.forYou, b.id).lines.join('\n'), /their board/);
});

test('#11912: a board open before the question was asked reads as not open since', async () => {
  forget();
  const early = boardopen.markOpen(Date.now() - 5 * 60 * 1000);
  assert.ok(early, 'recorded five minutes ago');
  const b = board();
  const rows = (await listed('project=' + encodeURIComponent(b.id))).tasks;
  assert.equal(rows.find((x) => x.number === b.forYou).personBoardOpenAt, early);
  assert.match(tasklist.showLines({ tasks: rows }, b.forYou, b.id).lines.join('\n'),
    /their board has not been open on their screen since you asked, last at /);
});
