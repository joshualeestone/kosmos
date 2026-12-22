'use strict';
/**
 * kosmos#11627 slice 2: POST /api/irreversible-allow, where the person allows one held command once
 * (engine/irreversiblehold-grants.js). Only the board page's own request may write a grant: a request with an agent
 * token, or with no Sec-Fetch-Site same-origin, is refused, so an agent does not allow its own command by an
 * ordinary request. The grant store itself is pinned in engine/irreversiblehold-allow-11627.test.js.
 *
 *   node --test server.irreversible-allow-11627.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11627srv-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

require('./test-support/faketmux-win').serveOnWindows();
const { start, server, boardAuthState } = require('./server');
const grants = require('./engine/irreversiblehold-grants');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = false;
});
test.after(() => {
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const PAGE = { 'sec-fetch-site': 'same-origin' };
const PUSH = 'git push origin main';
async function allow(headers, body) {
  const r = await fetch(base + '/api/irreversible-allow', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
}

test('#11627 the board page allows one command once, and the grant is there for that agent', async () => {
  grants.noteHeld('Leo', PUSH);
  const r = await allow(PAGE, { agent: 'Leo', command: PUSH });
  assert.equal(r.status, 200);
  assert.ok(Number.isFinite(r.body.until) && r.body.until > Date.now());
  assert.equal(grants.take('Leo', PUSH), true, 'the route did not write the grant');
  assert.equal(grants.take('Leo', PUSH), false, 'CONTROL: used once');
});

test('#11627 an agent\'s request, or one not from the page, writes no grant', async () => {
  grants.noteHeld('Leo', PUSH);
  assert.equal((await allow({ ...PAGE, 'x-kosmos-agent-token': 'abc' }, { agent: 'Leo', command: PUSH })).status, 403);
  assert.equal((await allow({}, { agent: 'Leo', command: PUSH })).status, 403);
  assert.equal((await allow({ 'sec-fetch-site': 'cross-site' }, { agent: 'Leo', command: PUSH })).status, 403);
  assert.equal(grants.take('Leo', PUSH), false, 'a refused request left a grant behind');
});

test('#11627 Don\'t allow grants nothing and forgets the held command', async () => {
  grants.noteHeld('Mo', PUSH);
  const r = await allow(PAGE, { agent: 'Mo', command: PUSH, answer: 'no' });
  assert.equal(r.status, 200);
  assert.equal(r.body.declined, true);
  assert.equal(grants.heldFor('Mo'), null, 'the held command is still shown');
  assert.equal(grants.take('Mo', PUSH), false, 'saying no granted it');
  assert.equal((await allow({}, { agent: 'Mo', command: PUSH, answer: 'no' })).status, 403, 'CONTROL: no from outside the page is refused too');
  assert.equal((await allow(PAGE, { agent: 'Mo', command: PUSH, answer: 'no' })).status, 409, 'a no to a command no longer held was taken');
});

test('#11627 only the command held for that agent now can be allowed', async () => {
  grants.noteHeld('Ivy', PUSH);
  assert.equal((await allow(PAGE, { agent: 'Ivy', command: 'npm publish' })).status, 409, 'another command was allowed');
  assert.equal((await allow(PAGE, { agent: 'Nobody', command: PUSH })).status, 409, 'an agent with nothing held was allowed');
  assert.equal(grants.take('Ivy', 'npm publish'), false);
  assert.equal((await allow(PAGE, { agent: 'Ivy', command: 'git push  origin main' })).status, 409, 'a differently spaced command was allowed');
  assert.equal((await allow(PAGE, { agent: 'Ivy', command: ' git push origin main ' })).status, 200, 'CONTROL: the held command, padded');
});

test('#11627 a malformed request is refused', async () => {
  assert.equal((await allow(PAGE, 'nope')).status, 400);
  assert.equal((await allow(PAGE, { agent: 'Leo' })).status, 400);
  assert.equal((await allow(PAGE, { command: PUSH })).status, 400);
  grants.noteHeld('Leo', PUSH);
  assert.equal((await allow(PAGE, { agent: 'Leo', command: PUSH, answer: 'No' })).status, 400, 'a misspelt no fell through to allow');
  assert.equal((await allow(PAGE, { agent: 'Leo', command: PUSH, token: 'x' })).status, 403, 'a token in the body was taken');
  assert.equal(grants.take('Leo', PUSH), false);
});
