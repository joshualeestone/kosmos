'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10803 slice 2: on a test board (its own data folder), creating a Claude or Codex agent whose settings would be
 * this computer's own is refused before anything is written, and the refusal says how a tester runs one instead. The
 * "real home" is a temp folder named through testboardhome.setForTests, and the Claude files point into it, so this
 * test can show the refusal without ever pointing at this machine's own home (which stays protected regardless).
 *
 *   node --test engine/create.testboard-refusal-10803.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10803create-'));
const STANDIN = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10803standin-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
// The Claude files sit in the stand-in for the real home, outside every folder of this board's own.
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(STANDIN, '.claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS = nodePath.join(STANDIN, '.claude', 'settings.json');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const create = require('./create');
const status = require('./status');
const tbh = require('./testboardhome');

const BINS = { claudeBin: process.execPath, tmuxBin: process.execPath };
test.beforeEach(() => { status.setPaneSource(() => ''); create.setRunner(() => ({ ok: true })); create.setDryRun(false); });
test.afterEach(() => { create.setRunner(null); status.setPaneSource(null); tbh.setForTests(null); });

test('a Claude agent whose settings are this computer\'s own is refused, with the tester\'s way, and nothing is written', () => {
  tbh.setForTests({ realHome: STANDIN, temp: '' });
  const r = create.createAgent({ ...BINS, name: 'tb-refused', role: 'pm' });
  assert.equal(r.outcome, 'refused', JSON.stringify(r));
  assert.match(r.because, /test board/);
  assert.match(r.because, /add a Claude account in that board's Settings, sign in there once/);
  assert.match(r.because, /Never copy this computer's own sign-in/);
  assert.ok(!fs.existsSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG), 'folder trust was written');
  assert.ok(!fs.existsSync(process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS), 'bypass was written');
  assert.ok(!fs.existsSync(nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, 'tb-refused')), 'the agent folder was made');
});

test('CONTROL: the same create is not refused for this when the files are not this computer\'s own', () => {
  tbh.setForTests({ realHome: fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10803elsewhere-')), temp: '' });
  const r = create.createAgent({ ...BINS, name: 'tb-allowed', role: 'pm' });
  assert.doesNotMatch(String(r.because || ''), /test board/, JSON.stringify(r));
  assert.ok(fs.existsSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG), 'the create reached its trust write: ' + JSON.stringify(r));
});
