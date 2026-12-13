'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11022: `kosmos agent teams` reads GET /api/teams/seeded, and an agent holding ONLY its own token may make that
 * read (AGENT_TOKEN_ROUTES), as it may GET /api/roles (#4491 slice 4). The rest of the path stays the person's: one
 * team's detail (GET /api/teams/seeded/<key>), making a team (POST .../specs) and HEAD all need the board token.
 *
 * Same harness as server.agent-reads-4491.test.js: the board boots fully sandboxed, then enforcement is flipped on in
 * memory, so no real store is touched. The catalogue is the published fixture, signed for this process, so the read
 * answers with real teams rather than "not downloaded".
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agentteams-11022-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

require('./test-support/catalogue-fixture').install(SANDBOX);
const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');

const BOARD = 'BOARDTOKEN_test_11022_teams_0123456789abcdef';
const GATE_REFUSAL = /this board belongs to the account that started it/;
let base;
let agentToken;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const a = sendertoken.mint('teams-reader');
  assert.ok(a.ok, 'could not mint the agent token for the test');
  agentToken = a.token;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function call(method, p, headers = {}) {
  const res = await fetch(base + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...headers } });
  const text = await res.text().catch(() => '');
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { code: res.status, text, json };
}
const refusedAtGate = (r) => r.code === 403 && GATE_REFUSAL.test(r.text);
const asAgent = () => ({ 'x-kosmos-agent-token': agentToken });

test('#11022: an agent with only its own token lists the ready-made teams, the same list the board token gets', async () => {
  const mine = await call('GET', '/api/teams/seeded?modules=1', asAgent());
  assert.equal(mine.code, 200, mine.text.slice(0, 300));
  assert.ok(Array.isArray(mine.json.teams) && mine.json.teams.length > 0, 'no teams in the answer: ' + mine.text.slice(0, 300));
  assert.ok(mine.json.teams.every((t) => typeof t.key === 'string' && typeof t.label === 'string'), 'a row without a key or label');
  const persons = await call('GET', '/api/teams/seeded?modules=1', { 'x-kosmos-board-token': BOARD });
  assert.equal(persons.code, 200);
  assert.deepEqual(mine.json, persons.json, 'a token-only caller gets a different list from the person');
});

test('#11022: the control: with no token at all, or a junk one, the read is refused at the gate', async () => {
  assert.ok(refusedAtGate(await call('GET', '/api/teams/seeded?modules=1')), 'no token was let through');
  assert.ok(refusedAtGate(await call('GET', '/api/teams/seeded?modules=1', { 'x-kosmos-agent-token': 'ab'.repeat(32) })), 'an unissued token was let through');
});

test('#11022: one team\'s detail, making a team, and HEAD stay behind the board token', async () => {
  const key = (await call('GET', '/api/teams/seeded', { 'x-kosmos-board-token': BOARD })).json.teams[0].key;
  assert.ok(refusedAtGate(await call('GET', '/api/teams/seeded/' + key, asAgent())), 'the detail read was let through on an agent token');
  assert.ok(refusedAtGate(await call('POST', '/api/teams/seeded/' + key + '/specs', asAgent())), 'making a team was let through on an agent token');
  // A HEAD answer has no body to match the gate's words against, so its status is the check.
  assert.equal((await call('HEAD', '/api/teams/seeded', asAgent())).code, 403, 'HEAD was let through on an agent token');
  // The control for this arm: the same detail read with the board token is answered.
  assert.equal((await call('GET', '/api/teams/seeded/' + key, { 'x-kosmos-board-token': BOARD })).code, 200);
});
