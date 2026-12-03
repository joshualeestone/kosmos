'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#9818: GET /api/agent/<name>/restart?resolve=1, the lookup both CLIs make before `kosmos agent restart`. A name
 * as people see it ("Angel") answers with the agent it names (angel); two agents answering to it are refused by name; a
 * name no agent answers to is said as that. The POST keeps "was not started by Kosmos" for an agent that truly has no
 * start-up file. Harness as server.agent-remove-name-8109.test.js.
 */

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agentrestart-9818-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { start, server, boardAuthState } = require('./server');
const create = require('./engine/create');
const fleet = require('./test-support/fleet');

const BOARD = 'BOARDTOKEN_test_9818_0123456789abcdef';
let base;
let board;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  board = fleet.install([]);
});

/* An agent as create makes one: its folder, its instruction file (where its display name comes from) and its profile
   (kosmos#8113: the list, and so name resolution, knows an agent by its profile, not by a bare folder). */
function folderAgent(dir, displayName) {
  fs.mkdirSync(create.workerDir(dir), { recursive: true });
  fs.writeFileSync(path.join(create.workerDir(dir), 'CLAUDE.md'), `You are **${displayName}**.\n`, 'utf8');
  require('./engine/store').writeProfile(dir, {});
}
async function look(name, query = '?resolve=1') {
  const res = await fetch(`${base}/api/agent/${encodeURIComponent(name)}/restart${query}`, { headers: { 'x-kosmos-board-token': BOARD } });
  const text = await res.text().catch(() => '');
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { code: res.status, text, json };
}

test('the card: a name with a capital letter answers with the agent it names', async () => {
  folderAgent('angel9818', 'Angel9818');
  const r = await look('Angel9818');
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.ok, true, r.text);
  assert.equal(r.json.name, 'angel9818');
  const c = await look('ANGEL9818');
  assert.equal(c.json.name, 'angel9818', 'capitals anywhere');
});

test('a display name unlike the folder answers with the folder; the folder answers with itself', async () => {
  folderAgent('researcher9818', 'Miles9818');
  assert.equal((await look('Miles9818')).json.name, 'researcher9818');
  assert.equal((await look('miles9818')).json.name, 'researcher9818');
  const own = await look('researcher9818');
  assert.equal(own.json.ok, true, own.text);
  assert.equal(own.json.name, 'researcher9818');
});

test('two agents answering to one name are refused, naming both', async () => {
  folderAgent('leo9818', 'Leo9818');
  folderAgent('leotwo9818', 'Leo9818');
  const r = await look('Leo9818');
  assert.equal(r.json.ok, false, r.text);
  assert.equal(r.json.ambiguous, true);
  assert.match(r.json.because, /^more than one agent is called Leo9818 \(.*leo9818.*leotwo9818.*\); name it by one of those names$/);
});

test('a name no agent answers to is said as that, never "was not started by Kosmos"', async () => {
  const r = await look('Nobody9818');
  assert.equal(r.json.ok, false, r.text);
  assert.equal(r.json.found, false);
  assert.match(r.json.because, /^there is no agent called Nobody9818 on this computer/);
  assert.doesNotMatch(r.text, /not started by Kosmos/);
});

test('without ?resolve=1 the GET answers nothing about agents', async () => {
  const r = await look('Angel9818', '');
  assert.equal(r.code, 400);
});

test('CONTROL: an agent that exists and has no start-up file is still "was not started by Kosmos" on the restart itself', async () => {
  folderAgent('nojob9818', 'Nojob9818');
  assert.equal((await look('Nojob9818')).json.name, 'nojob9818', 'the lookup finds it');
  const res = await fetch(`${base}/api/agent/nojob9818/restart`, { method: 'POST', headers: { 'x-kosmos-board-token': BOARD, 'content-type': 'application/json' }, body: '{}' });
  const j = await res.json();
  assert.equal(j.outcome, 'refused', JSON.stringify(j));
  assert.match(j.because, /was not started by Kosmos, so we cannot start it again/);
});

test('review 1: a removed agent named with capitals is not "no agent": the lookup names it, and the restart says it was removed', async () => {
  const removal = require('./engine/remove');
  const before = fs.existsSync(removal.REMOVED_FILE) ? fs.readFileSync(removal.REMOVED_FILE) : null;
  fs.writeFileSync(removal.REMOVED_FILE, JSON.stringify([{ name: 'gone9818', removedAt: new Date().toISOString() }]));
  try {
    assert.deepEqual(removal.removedNames(), { ok: true, names: ['gone9818'] }, 'fixture: the removed list reads');
    const r = await look('Gone9818');
    assert.equal(r.json.ok, true, r.text);
    assert.equal(r.json.name, 'gone9818');
    const res = await fetch(`${base}/api/agent/gone9818/restart`, { method: 'POST', headers: { 'x-kosmos-board-token': BOARD, 'content-type': 'application/json' }, body: '{}' });
    assert.match((await res.json()).because, /gone9818 was removed, so it is not restarted; put it back from the board first/);
  } finally { if (before === null) fs.rmSync(removal.REMOVED_FILE, { force: true }); else fs.writeFileSync(removal.REMOVED_FILE, before); }
  assert.equal((await look('Gone9818')).json.found, false, 'CONTROL: with the removed list gone, nothing answers');
});

test('review 1: remove.resolve says when the name is an agent\'s own, even with no card (a hidden agent)', () => {
  const removal = require('./engine/remove');
  fs.mkdirSync(create.workerDir('hidden9818'), { recursive: true });
  assert.equal(removal.resolve('hidden9818', process.platform, []).exact, true);
  assert.notEqual(removal.resolve('nothere9818', process.platform, []).exact, true, 'CONTROL: no folder, not exact');
});

test('review 2: the lookup is the board\'s own read: no board token, or a page from another site, learns nothing', async () => {
  folderAgent('auth9818', 'Auth9818');
  const none = await fetch(`${base}/api/agent/Auth9818/restart?resolve=1`);
  const noneText = await none.text();
  assert.ok(none.status === 401 || none.status === 403, none.status + ' ' + noneText.slice(0, 160));
  assert.doesNotMatch(noneText, /auth9818/);
  const cross = await fetch(`${base}/api/agent/Auth9818/restart?resolve=1`, { headers: { 'x-kosmos-board-token': BOARD, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } });
  const crossText = await cross.text();
  assert.equal(cross.status, 403, crossText.slice(0, 160));
  assert.doesNotMatch(crossText, /auth9818/);
  assert.equal((await look('Auth9818')).json.name, 'auth9818', 'CONTROL: with the token, from the board, it answers');
});

test.after(() => { try { board && board.restore(); } catch { /* best effort */ } try { server.close(); } catch { /* best effort */ } });
