'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10231: an agent Kosmos's supervisor starts gets the supervisor's own PATH in its pane (tmux 3.6a gives a new
 * session the PATH of the client that makes it), and that PATH is the job's plist's, which holds no ~/.bun/bin. The
 * Discord channel plugin's command is a bare "bun", so it never started for those agents. The supervisor now adds the
 * folder to a claude pane's PATH (and to the token-only guard's copy of it) when it exists and is missing.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const BIN_BASH = skipOnWin32('it runs the supervisor (a bash script) through /bin/bash by an absolute POSIX path, which Windows cannot run');

const SUP = fs.readFileSync(path.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
const FN = (SUP.match(/\nwith_tool_dirs\(\) \{\n[\s\S]*?\n\}\n/) || [''])[0];
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'bunpath-10231-'));
const TOOL = path.join(SANDBOX, 'home', '.bun', 'bin');
fs.mkdirSync(TOOL, { recursive: true });

// Runs <script> after the function, under set -u as the supervisor runs, with the given environment on top of a bare one.
function sh(script, env, args) {
  return execFileSync('/bin/bash', ['-c', 'set -u\n' + FN + '\n' + script, 'x', ...(args || [])],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: path.join(SANDBOX, 'home'), ...env } });
}
const add = (p, env) => sh('with_tool_dirs "$1"', env, [p]);

test('#10231: with_tool_dirs is defined in the supervisor', () => {
  assert.ok(FN, 'with_tool_dirs is not defined in bin/agent-supervisor.sh');
});

test('#10231: the tool folder is added at the END of a PATH that lacks it, once', { skip: BIN_BASH }, () => {
  assert.equal(add('/a:/b'), `/a:/b:${TOOL}`, 'the default ~/.bun/bin was not added after the PATH');
  assert.equal(add(`/a:${TOOL}:/b`), `/a:${TOOL}:/b`, 'a PATH that holds it already changed');
  assert.equal(add(`/a:${TOOL}/`), `/a:${TOOL}/`, 'a PATH that holds it with a trailing slash changed');
  assert.equal(add(''), TOOL, 'an empty PATH did not become the folder alone');
  // A HOME spelled with a trailing slash names the same folder, so a PATH holding it is not given a second copy.
  assert.equal(add(`/a:${TOOL}`, { HOME: path.join(SANDBOX, 'home') + '/' }), `/a:${TOOL}`, 'a HOME ending in / added a second copy');
  // CONTROL: a sibling whose name starts with the folder's is not mistaken for it.
  assert.equal(add(`/a:${TOOL}2`), `/a:${TOOL}2:${TOOL}`, 'a folder with a longer name was read as the tool folder');
});

test('#10231: nothing is added when the folder does not exist, or is switched off', { skip: BIN_BASH }, () => {
  assert.equal(add('/a', { HOME: path.join(SANDBOX, 'nohome') }), '/a', 'a folder that does not exist was added');
  assert.equal(add('/a', { KOSMOS_PANE_TOOL_DIR: '' }), '/a', 'an empty KOSMOS_PANE_TOOL_DIR did not turn it off');
  const other = path.join(SANDBOX, 'other-tools');
  fs.mkdirSync(other, { recursive: true });
  assert.equal(add('/a', { KOSMOS_PANE_TOOL_DIR: other }), `/a:${other}`, 'KOSMOS_PANE_TOOL_DIR was not used');
});

test('#10231: a claude agent\'s supervisor PATH gets the folder (the pane inherits it); another runner\'s does not', { skip: BIN_BASH }, () => {
  const m = SUP.match(/\nRUNNER="\$\{7:-claude\}"\n(?:#[^\n]*\n)*(if \[ "\$RUNNER" = claude \]; then PATH="\$\(with_tool_dirs "\$PATH"\)"; export PATH; fi)\n/);
  assert.ok(m, 'the supervisor does not apply with_tool_dirs to its PATH right after RUNNER is set');
  const line = m[1];
  const run = (runner) => sh(`RUNNER=${runner}\n${line}\nprintf '%s' "$PATH"`, { PATH: '/usr/bin:/bin' });
  assert.equal(run('claude'), `/usr/bin:/bin:${TOOL}`, 'a claude agent did not get the tool folder');
  assert.equal(run('codex'), '/usr/bin:/bin', 'CONTROL: a codex agent got it');
  // The child really sees it: a process started from that PATH finds a program in the folder by bare name.
  const tool = path.join(TOOL, 'bun10231');
  fs.writeFileSync(tool, '#!/bin/sh\necho found\n', { mode: 0o755 });
  assert.equal(sh(`RUNNER=claude\n${line}\n/bin/sh -c bun10231`, { PATH: '/usr/bin:/bin' }).trim(), 'found', 'a child of the supervisor could not run a program in the folder by bare name');
});

test('#10231: the token-only guard is given the same folder, before the PATH cleaner', () => {
  // #5516: the guard must cover exactly the folders the pane uses, so the folder goes into _guard_path too, and goes
  // through abs_path_only like every other entry.
  assert.ok(/_guard_path="\$\(abs_path_only "\$\(with_tool_dirs "\$_guard_path"\)" "\$WORKDIR"\)"/.test(SUP),
    'the guard PATH is not passed through with_tool_dirs before abs_path_only');
  assert.ok(/PANE_ENV\+=\(-e "PATH=\$_guard_path"\)/.test(SUP), 'CONTROL: the pane no longer gets the guard PATH');
});
