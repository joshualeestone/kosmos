'use strict';
require('../test-support/tmpscope');
/* #9431: create, restart and remove pick the tmux an agent runs under. They must agree until the board switches tmux at
   runtime (status.tmuxRepick, #2955), and after a switch they must differ in ONE direction only:
   - create bakes the launcher's pick into a NEW agent (its supervisor makes the same switch at start), and
   - restart and remove close the window through the tmux that can read this computer's server (the switched one).
   Sending the kill through the launcher's pick after a switch is the failure the switch exists to avoid ("server exited
   unexpectedly" across tmux versions), so "one resolver for all three" would be a regression. This pins both halves.
   Scope, so nobody reads it wider: the agreement is for a launcher pick that runs (a pick that exists but cannot run is
   #4920's gap: create bakes it, remove skips it on Linux), and the difference is for the version-wall switch only (when
   the pick is GONE and the board switches to its own tmux, launcherTmux is null and all three agree on that one). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const POSIX_ONLY = require('../test-support/skip-on-win32').skipOnWin32('the stand-in tmux binaries are shell scripts, which a Windows host cannot run');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-9431-'));
const mk = (n, rc) => { const p = path.join(dir, n); fs.writeFileSync(p, `#!/bin/sh\nexit ${rc}\n`, { mode: 0o755 }); return p; };
const pick = mk('pick-tmux', 1);    // the launcher's pick: cannot list this server
const reader = mk('reader-tmux', 0); // a tmux that can
const savedEnv = process.env.AGENT_WORKFORCE_TMUX_BIN;
const savedPath = process.env.PATH;
process.env.AGENT_WORKFORCE_TMUX_BIN = pick;
const status = require('./status');
const create = require('./create');
const remove = require('./remove');

const created = (platform) => create.binPaths({ platform }).tmuxBin;
const closer = (platform) => remove.sessionOps(platform).endSteps('kosmos-9431-nobody').next().value.exec[0];

test.after(() => {
  status.setLauncherTmux(undefined); status.setTmuxCandidates(null); status.setOwnTmux(undefined);
  if (savedEnv === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = savedEnv;
  process.env.PATH = savedPath;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('#9431: before any runtime switch, create, restart and remove name the same tmux (Mac and Linux, a runnable pick)', { skip: POSIX_ONLY }, () => {
  status.setLauncherTmux(pick); status.setTmuxCandidates([reader]); status.setOwnTmux(path.join(dir, 'no-own-tmux'));
  process.env.AGENT_WORKFORCE_TMUX_BIN = pick;
  for (const platform of ['darwin', 'linux']) {
    assert.equal(created(platform), pick, `${platform}: create bakes the launcher's pick`);
    assert.equal(closer(platform), pick, `${platform}: restart and remove close through the same tmux`);
  }
});

test('#9431: after the board switches tmux, restart and remove close through the switched tmux; create still bakes the pick (#2955, the version-wall switch)', { skip: POSIX_ONLY }, () => {
  status.setLauncherTmux(pick); status.setTmuxCandidates([reader]); status.setOwnTmux(path.join(dir, 'no-own-tmux'));
  process.env.AGENT_WORKFORCE_TMUX_BIN = pick;
  assert.equal(status.tmuxRepick(), true, 'the stand-in reader can list a server, so the board switches to it');
  assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, reader);
  for (const platform of ['darwin', 'linux']) {
    assert.equal(closer(platform), reader, `${platform}: the kill goes through the tmux that can read the server`);
    assert.notEqual(closer(platform), pick, `${platform}: never through the pick the board switched away from`);
    assert.equal(created(platform), pick, `${platform}: a new agent bakes the launcher's pick; its supervisor switches at start`);
  }
});
