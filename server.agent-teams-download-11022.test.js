'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11022 review 1: on a board that holds NO catalogue, `kosmos agent teams` (an agent token on
 * GET /api/teams/seeded, alone or with the board token) must keep the catalogue's ten-minute gap between downloads, as GET /api/roles does, so an agent
 * that runs it in a loop does not make the board download once per call. The person's call (the board token) still
 * forces a download when none is held: that is the control, and it shows the counter below can see a download.
 *
 * The catalogue address is a stub on this machine (KOSMOS_CATALOGUE_BASE) that answers 404 and counts what it is asked,
 * so nothing reaches installkosmos.com and the board never comes to hold a catalogue.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agentteams-dl-11022-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

let asked = 0;
const catalogueHost = http.createServer((req, res) => {
  if (req.url.startsWith('/catalogue.json')) asked += 1;
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not here');
});

const { start, server, boardAuthState } = require('./server');
const sendertoken = require('./engine/sendertoken');

const BOARD = 'BOARDTOKEN_test_11022_download_0123456789ab';
let base;
let agentToken;

test.before(async () => {
  await new Promise((resolve) => catalogueHost.listen(0, '127.0.0.1', resolve));
  process.env.KOSMOS_CATALOGUE_BASE = `http://127.0.0.1:${catalogueHost.address().port}/`;
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
  const a = sendertoken.mint('teams-looper');
  assert.ok(a.ok, 'could not mint the agent token for the test');
  agentToken = a.token;
});
test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  try { catalogueHost.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function teams(headers) {
  const res = await fetch(base + '/api/teams/seeded?modules=1', { headers });
  const text = await res.text();
  return { code: res.status, text };
}

test('#11022: an agent token (alone, or with the board token as the Mac CLI sends it) downloads at most once in the gap; the board token alone still forces a download', async () => {
  const first = await teams({ 'x-kosmos-agent-token': agentToken });
  assert.equal(first.code, 503, 'with no catalogue held the read says so: ' + first.text.slice(0, 200));
  // Review 5: "try again" would not try again at once for an agent, so its answer names the gap instead.
  assert.match(JSON.parse(first.text).error, /at most once in ten minutes/);
  assert.doesNotMatch(JSON.parse(first.text).error, /try again/i);
  const afterFirst = asked;
  assert.ok(afterFirst >= 1, 'the first read did not try to download at all, so this test cannot see a download');
  for (let i = 0; i < 3; i += 1) assert.equal((await teams({ 'x-kosmos-agent-token': agentToken })).code, 503);
  assert.equal(asked, afterFirst, 'an agent-token read inside the gap made the board download again');
  // The Mac CLI's shape: the board token AND the agent token. Still the agent's call, so still no download in the gap.
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await teams({ 'x-kosmos-board-token': BOARD, 'x-kosmos-agent-token': agentToken })).code, 503);
  }
  assert.equal(asked, afterFirst, 'a read with both tokens (the Mac CLI) made the board download again inside the gap');
  // The control: the person's call (the board token) forces a download when none is held, gap or not.
  const person = await teams({ 'x-kosmos-board-token': BOARD });
  assert.equal(person.code, 503);
  // The person's screen does try at once, so its own sentence (try again) stays.
  assert.doesNotMatch(JSON.parse(person.text).error, /ten minutes/);
  assert.ok(asked > afterFirst, 'the board-token read did not download either, so the counter cannot tell the two apart');
});
