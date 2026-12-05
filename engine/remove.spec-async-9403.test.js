'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9403 review 5: an account move's restart on Windows reads the task's definition through
 * win32job.cachedTaskSpecAsync before its sync readers (status.readIdentity -> create.recordedRunner -> readJob). The
 * Windows measurement (tools/windows/restart-lag-9403.js) shows the effect; this pins the wiring, so deleting the step
 * in remove.restartSteps fails here. The sync restart and a non-Windows restart do not ask it.
 *
 *   node --test engine/remove.spec-async-9403.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// Sandbox before requiring, every root this path writes to (as remove.win32-restart-3431.test.js).
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'remove-spec-async-9403-'));
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'support');
process.on('exit', () => {
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

const remove = require('./remove');
const job = require('./win32job');
const status = require('./status');
const fleet = require('../test-support/fleet');

const realAsk = job.cachedTaskSpecAsync;
let asked = [];

test.beforeEach(() => {
  asked = [];
  job.cachedTaskSpecAsync = (name, worldId) => { asked.push(name); return realAsk(name, worldId); };
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  job.setRunner((args) => (args.includes('/Query') ? { ok: true, out: 'TaskName: Kosmos\\agent-x\nStatus: Ready' } : { ok: true, out: '' }));
});
test.afterEach(() => {
  job.cachedTaskSpecAsync = realAsk;
  remove.setRunner(null);
  remove.setAsyncRunner(null);
  job.setRunner(null);
  status.setPaneSource(null);
});

test('#9403: the async restart on Windows asks for the task definition off the board\'s thread, once', async () => {
  status.setPaneSource(() => fleet.line({ session: 'specrst', claim: 'specrst', title: '✳ Claude Code' }));
  await remove.restartAsync('specrst', 'account', { platform: 'win32' });
  assert.deepEqual(asked, ['specrst'], 'restartSteps did not read the definition through cachedTaskSpecAsync');
});

test('#9403: control: the sync restart does not ask it (its driver reads as before)', () => {
  status.setPaneSource(() => fleet.line({ session: 'specsync', claim: 'specsync', title: '✳ Claude Code' }));
  remove.restart('specsync', 'restart', { platform: 'win32' });
  assert.deepEqual(asked, []);
});

test('#9403: control: an async restart on a Mac does not ask it', async () => {
  status.setPaneSource(() => fleet.line({ session: 'specmac', claim: 'specmac', title: '✳ Claude Code' }));
  await remove.restartAsync('specmac', 'account', { platform: 'darwin' });
  assert.deepEqual(asked, []);
});
