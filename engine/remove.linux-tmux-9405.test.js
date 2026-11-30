'use strict';
/* #9405 follow-up: on Linux, a removal or restart that names no tmux must not fall back to Homebrew's path, which no
   Linux box has. Ice Cream Kitty's diag (runs 46286228935 / 46287289100) showed the board answering "could not close
   its window" for every restart of a running agent when AGENT_WORKFORCE_TMUX_BIN was unset. */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const remove = require('./remove');
const LINUX_ONLY = require('../test-support/skip-on-win32').skipOnWin32('the Linux tmux lookup asks runners.isRunnable, which on a Windows host judges by PATHEXT, so an extensionless fake tmux never counts');

function firstExec(ops) {
  const it = ops.endSteps('kosmos-9405-nobody');
  const y = it.next();
  assert.ok(y.value && y.value.exec, 'endSteps yields its kill-session first');
  return y.value.exec[0];
}

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return fn(); } finally {
    for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
}

test('#9405: on linux with no AGENT_WORKFORCE_TMUX_BIN, sessionOps runs the tmux on PATH, not Homebrew\'s', { skip: LINUX_ONLY }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-9405-'));
  try {
    const fake = path.join(dir, 'tmux');
    fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const bin = withEnv({ AGENT_WORKFORCE_TMUX_BIN: undefined, PATH: dir + path.delimiter + (process.env.PATH || '') },
      () => firstExec(remove.sessionOps('linux')));
    assert.equal(bin, fake);
    assert.notEqual(bin, '/opt/homebrew/bin/tmux');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#9405: the Mac default is unchanged (no variable: Homebrew\'s path; variable set: the variable)', () => {
  assert.equal(withEnv({ AGENT_WORKFORCE_TMUX_BIN: undefined }, () => firstExec(remove.sessionOps('darwin'))), '/opt/homebrew/bin/tmux');
  assert.equal(withEnv({ AGENT_WORKFORCE_TMUX_BIN: '/some/where/tmux' }, () => firstExec(remove.sessionOps('darwin'))), '/some/where/tmux');
});

test('#9405: an explicit tmuxBin still wins on every platform', () => {
  assert.equal(firstExec(remove.sessionOps('linux', '/given/tmux')), '/given/tmux');
  assert.equal(firstExec(remove.sessionOps('darwin', '/given/tmux')), '/given/tmux');
});

test('#9405: remove.js keeps no Homebrew-literal tmux fallback (the restart and the removal both resolve through one helper)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'remove.js'), 'utf8');
  assert.equal((src.match(/\|\|\s*'\/opt\/homebrew\/bin\/tmux'/g) || []).length, 0);
  assert.equal((src.match(/tmuxBin \|\| defaultTmux\(platform\)/g) || []).length, 2);
});
