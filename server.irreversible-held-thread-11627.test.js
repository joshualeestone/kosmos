'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11627 slice 2 through the real thread route: the held command is served (heldCommand) only beside a question
 * the agent itself reported within minutes after the hold. A question read off the screen gets none, nor does a held
 * command with no question, nor an unrelated question reported long after the hold.
 *
 *   node --test server.irreversible-held-thread-11627.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-held-thread-11627-'));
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
const selfreport = require('./engine/selfreport');
const grants = require('./engine/irreversiblehold-grants');
const chat = require('./engine/chat');
const fleet = require('./test-support/fleet');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const thread = async (name) => (await (await fetch(`${base}/api/agent/${name}/thread`)).json());
const PUSH = 'git push origin main';
const screen = (out) => (args) => {
  if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out, err: '' };
  if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
  return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
};

test('#11627 the held command is served beside the question the agent reported after the hold', async () => {
  const board = fleet.install([fleet.agent('holder', { state: 'idle', displayName: 'Holder' })]);
  chat.setRunner(screen(''));
  chat.setDryRun(false);
  try {
    grants.noteHeld('holder', PUSH);
    assert.equal((await thread('holder')).heldCommand, null, 'CONTROL: held but not asking, so no box');
    assert.equal(selfreport.record('holder', { state: 'needs_you', because: 'May I push the release notes?' }).recorded, true);
    const body = await thread('holder');
    assert.equal(body.asking, true, 'control: the reported question is standing');
    assert.equal(body.heldCommand && body.heldCommand.command, PUSH, 'no box beside the question the hold caused');
  } finally {
    chat.setRunner(null);
    fleet.restore();
    void board;
  }
});

test('#11627 a question read off the screen never gets the held command', async () => {
  const board = fleet.install([fleet.agent('menuer', { state: 'idle', displayName: 'Menuer' })]);
  chat.setRunner(screen('Do you want to proceed?\n\u276f 1. Yes\n  2. No\n'));
  chat.setDryRun(false);
  try {
    grants.noteHeld('menuer', PUSH);
    assert.equal(selfreport.record('menuer', { state: 'needs_you', because: 'May I push?' }).recorded, true);
    const body = await thread('menuer');
    const q = body.messages.find((m) => m.kind === 'question');
    assert.ok(q && /Do you want to proceed\?/.test(q.text), 'control: the screen question is the one served');
    assert.equal(body.heldCommand, null, 'the held command was offered beside a question on the screen');
  } finally {
    chat.setRunner(null);
    fleet.restore();
    void board;
  }
});

test('#11627 an unrelated question long after the hold gets no box', async () => {
  const board = fleet.install([fleet.agent('later', { state: 'idle', displayName: 'Later' })]);
  chat.setRunner(screen(''));
  chat.setDryRun(false);
  try {
    grants.noteHeld('later', PUSH, { now: Date.now() - 20 * 60 * 1000 });
    assert.equal(selfreport.record('later', { state: 'needs_you', because: 'Which colour?' }).recorded, true);
    const body = await thread('later');
    assert.equal(body.asking, true, 'control: asking');
    assert.equal(body.heldCommand, null, 'a hold 20 minutes old was offered beside a new question');
  } finally {
    chat.setRunner(null);
    fleet.restore();
    void board;
  }
});
