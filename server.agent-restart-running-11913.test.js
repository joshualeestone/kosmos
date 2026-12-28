'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#11913: GET /api/agent/<name>/restart?resolve=1 also answers what the agent has running now (`running`, from
 * its board row through engine/restartrunning.js), which both CLIs print before the confirm. Read through the board's
 * own card from a real idle screen whose footer shows a background command (as automove-default-8846.test.js arranges
 * it). Harness as server.agent-restart-name-9818.test.js.
 */

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agentrestart-11913-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');

const BOARD = 'BOARDTOKEN_test_11913_0123456789abcdef';
const RULE = '\u2500'.repeat(80);
const idleScreen = (footer) => `Worked for 1m 02s\n\n${RULE}\n\u276f\u00a0\n${RULE}\n  ada \u00b7 Opus 5.5 \u00b7 ctx 20%\n${footer}\n`;
let base;
let board;

test.before(async () => {
  board = fleet.install([
    fleet.agent('ada11913', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on \u00b7 1 shell \u00b7 \u2193 to manage') }),
    fleet.agent('bea11913', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on (shift+tab to cycle)') }),
    // The background-wait screen engine/chat.test.js uses: the turn has ended, a helper agent still runs (#1889).
    fleet.agent('cal11913', { state: 'working', screen: ['\u273b Waiting for 1 background agent to finish', '', '\u2500\u2500\u2500\u2500', '\u276f ', '\u2500\u2500\u2500\u2500',
      '  \u23f5\u23f5 bypass permissions on (shift+tab to cycle) \u00b7 \u2190 for agents'].join('\n') }),
  ]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = true;
  boardAuthState.token = BOARD;
});

async function look(name) {
  const res = await fetch(`${base}/api/agent/${encodeURIComponent(name)}/restart?resolve=1`, { headers: { 'x-kosmos-board-token': BOARD } });
  const text = await res.text().catch(() => '');
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { code: res.status, text, json };
}

test('the card: an agent whose footer shows a background command answers it in the lookup', async () => {
  assert.equal(board.card('ada11913').backgroundShells, 1, 'fixture: the board card reads the footer\'s shell');
  const r = await look('ada11913');
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.ok, true, r.text);
  assert.equal(r.json.name, 'ada11913');
  assert.deepEqual(r.json.running, ['1 background command'], r.text);
});

test('CONTROL: the same idle agent with nothing in its footer answers an empty list', async () => {
  const r = await look('bea11913');
  assert.equal(r.json.ok, true, r.text);
  assert.deepEqual(r.json.running, [], r.text);
});

test('the card: a helper agent the agent waits on in the background answers it in the lookup', async () => {
  assert.equal(board.card('cal11913').stateBackgroundWait, true, 'fixture: the board card reads the background wait');
  const r = await look('cal11913');
  assert.equal(r.json.ok, true, r.text);
  assert.deepEqual(r.json.running, ['a helper agent it started in the background'], r.text);
});

test.after(() => { try { board && board.restore(); } catch { /* best effort */ } try { server.close(); } catch { /* best effort */ } });
