'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10943 review 5: first-run must not report a removed default Claude account as this computer's connection,
   nor check it live, even when a Claude session has written its sign-in back. Same sandbox as firstrun.test.js, plus
   a sandboxed home (accounts.js reads <home>/.claude.json for the default).
     node --test engine/firstrun-removed-default-10943.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'firstrun-removed-10943-'));
const HOME = nodePath.join(SANDBOX, 'home');
fs.mkdirSync(nodePath.join(HOME, '.claude'), { recursive: true });
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch-jobs');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(HOME, '.claude.json');
const STUB_CLAUDE = nodePath.join(SANDBOX, 'claude-stub');
fs.writeFileSync(STUB_CLAUDE, '#!/bin/sh\nexit 0\n');
fs.chmodSync(STUB_CLAUDE, 0o755);
process.env.AGENT_WORKFORCE_CLAUDE_BIN = STUB_CLAUDE;

const firstrun = require('./firstrun');
const subscription = require('./subscription');
const connect = require('./connect');
const status = require('./status');
const accounts = require('./accounts');

let liveAsked = 0;
test.beforeEach(() => {
  liveAsked = 0;
  subscription.setRunner(async () => { liveAsked += 1; return { stdout: JSON.stringify({ loggedIn: true }), err: null }; });
  connect.setRunner(async () => ({ ok: true, stdout: '' }));
  connect.resetForTests();
  status.setPaneSource(() => '');
  accounts.clearRemovedDefault();
});
test.afterEach(() => {
  subscription.setRunner(null);
  connect.setRunner(null);
  connect.resetForTests();
  subscription.resetCache();
});

const signIn = () => fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG,
  JSON.stringify({ oauthAccount: { emailAddress: 'owner@example.com', organizationType: 'claude_max' } }));

test('CONTROL: a signed-in default is reported connected, and checked live', async () => {
  signIn();
  const s = await firstrun.state();
  assert.equal(s.subscription.state, 'connected');
  assert.ok(liveAsked > 0, 'the live check ran');
});

test('kosmos#10943: a removed default written back is not connected and is never checked live', async () => {
  signIn();
  assert.equal(accounts.forgetAccount(nodePath.join(HOME, '.claude'), []).ok, true);
  signIn();   // a Claude session writes it back
  assert.ok(accounts.hiddenDefault(), 'the removal must be in force, or this asserts nothing');
  const s = await firstrun.state();
  assert.notEqual(s.subscription.state, 'connected');
  assert.equal(liveAsked, 0, 'the removed account was checked live');
});
