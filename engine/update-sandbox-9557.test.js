'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9557: a SANDBOXED Windows board (its own AGENT_WORKFORCE_DATA, or AGENT_WORKFORCE_HOME alone) offers no update
 * and starts none. An update on Windows (win32update) writes its journal and status into the anchor, stops and restarts
 * the board's task, and swaps the installed folder, so a sandboxed board run from the installed app would do that to the
 * person's install. Every arm asks update.selfInstallRefusal('win32'), the gate the button, the offer and the automatic
 * install all go through (installOwner); nothing is fetched or run.
 *
 *   node --test engine/update-sandbox-9557.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-upd9557-data-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const update = require('./update');

const KEYS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_HOME'];
let saved = {};
test.beforeEach(() => {
  saved = {}; for (const k of KEYS) saved[k] = process.env[k];
  update.setInstallOwnerCheckForTests(true);
});
test.afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  update.setInstallOwnerCheckForTests(false);
});
const SANDBOX_WORDS = /this board runs in a sandbox/;

test('#9557: a Windows board with its own data root is refused an update, with the sandbox sentence', () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  delete process.env.AGENT_WORKFORCE_HOME;
  assert.match(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: a Windows board with AGENT_WORKFORCE_HOME alone (its anchor is the person\'s) is refused an update too', () => {
  delete process.env.AGENT_WORKFORCE_DATA;
  process.env.AGENT_WORKFORCE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-upd9557-home-'));
  assert.match(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: control: the product (no sandbox root) is not refused as a sandbox', () => {
  delete process.env.AGENT_WORKFORCE_DATA;
  delete process.env.AGENT_WORKFORCE_HOME;
  assert.doesNotMatch(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: control: in a test run with the check off, a sandboxed board keeps the answers other suites pin', () => {
  update.setInstallOwnerCheckForTests(false);
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  assert.doesNotMatch(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: the Mac and Linux owner rule (#9560) is not changed by the Windows sandbox answer', () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  for (const plat of ['darwin', 'linux']) assert.doesNotMatch(String(update.selfInstallRefusal(plat)), SANDBOX_WORDS, plat);
});
