'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11433: over the real report route, a Claude agent's turn that ends well clears its sign-in block; another
 * assistant's does not.
 *
 *   node --test server.signinagain-11433.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11433-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const messages = require('./engine/messages');
const selfreport = require('./engine/selfreport');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); });

async function lastState(name, runner) {
  const board = fleet.install([fleet.agent(name, runner ? { state: null, runner, command: 'codex' } : { state: 'idle' })]);
  messages.setRunner(() => ({ ok: true, session: `${name}-discord` }));
  try {
    assert.equal(String(board.card(name).runner || 'claude'), runner || 'claude', 'premise: the card names its runner');
    for (const body of [{ state: 'blocked', on: 'provider api (authentication_failed)', owner: 'provider' }, { state: 'idle', text: 'finished responding' }]) {
      const res = await fetch(base + '/api/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from_pane: 'x', auto: true, ...body }) });
      assert.equal(res.status, 200, await res.clone().text());
    }
    return selfreport.read(name).state;
  } finally { messages.setRunner(null); board.restore(); }
}

test('kosmos#11433: a Claude agent reads idle again after a turn that ended well', async () => {
  assert.equal(await lastState('claude-11433'), 'idle');
});
test('kosmos#11433: a Codex agent keeps its sign-in block', async () => {
  assert.equal(await lastState('codex-11433', 'codex'), 'blocked');
});
