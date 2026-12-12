'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
/* kosmos#10943 review 3 (blocker): the default Claude account is not removed while an agent moved off it still runs on
   it (its move came back partial and its session has not restarted). This drives the helper the Claude DELETE route
   calls, with the session start injected; engine/accountmoving.js notes are written in the sandbox.
     node --test server.default-moving-10943.test.js */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'srv-default-moving-10943-'));
const HOME = nodePath.join(SANDBOX, 'home');
const BIN = nodePath.join(SANDBOX, 'bin');
for (const d of [HOME, BIN, nodePath.join(SANDBOX, 'data'), nodePath.join(SANDBOX, 'workers'),
  nodePath.join(SANDBOX, 'launch'), nodePath.join(SANDBOX, 'projects')]) {
  fs.mkdirSync(d, { recursive: true });
}
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
delete process.env.CLAUDE_CONFIG_DIR;

const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
fs.writeFileSync(TMUX_BIN, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
// kosmos#9262: the Claude stand-in through runnerstub, so Windows can run it too (a .cmd beside it)
require('./test-support/runnerstub').writeRunnerStub(BIN, 'claude');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;

const PANES = nodePath.join(SANDBOX, 'panes.txt');
const SCREEN = nodePath.join(SANDBOX, 'screen.txt');
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = PANES;
process.env.AGENT_WORKFORCE_FAKE_SCREEN = SCREEN;
/* kosmos#9262: on Windows, fake-tmux.sh's reads AND chat's delivery calls served in process (the script cannot run
   there); elsewhere both do nothing. After every env var above, since loading engine/chat (and the store it requires) reads some of them once. */
require('./test-support/faketmux-win').serveOnWindows();
require('./test-support/faketmux-win').serveChatOnWindows();

const { _agentsStillRunningOnDefaultForTest: still } = require('./server');
const am = require('./engine/accountmoving');
const OTHER = nodePath.join(HOME, '.claude-other');
const sessions = { ada: 100, bea: 200, cy: 300 };
const deps = { sessionOf: (n) => n, startedAt: (s) => (s === 'boom' ? (() => { throw new Error('x'); })() : sessions[s]) };

test('kosmos#10943: an agent moved off the default whose session has not restarted counts; others do not', () => {
  am.note('ada', 100, null);                                  // moved off the default, same session: still running there
  am.note('bea', 150, null);                                  // moved off the default, session since restarted (200)
  am.note('cy', 300, OTHER);                                  // moved off ANOTHER account, still running there
  assert.deepEqual(still(deps), ['ada']);
  am.note('dee', 400, nodePath.join(HOME, '.claude'));        // the default spelled as its folder counts too
  sessions.dee = 400;
  assert.deepEqual(still(deps).sort(), ['ada', 'dee']);
});

test('CONTROL: no notes, nobody', () => {
  for (const n of ['ada', 'bea', 'cy', 'dee', 'boom']) am.clear(n);
  assert.deepEqual(still(deps), []);
});
