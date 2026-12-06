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

const POSIX_GUARD = skipOnWin32('it runs the macOS or Linux guard scan over folders made on this host; the Windows guard is tested in engine/tokenguard.win32-5664.test.js');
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
  assert.equal(add(`/a:${other}`, { KOSMOS_PANE_TOOL_DIR: other + '/' }), `/a:${other}`, 'an override ending in / added a second copy');
  // A relative folder is refused, even one that exists from where the supervisor runs.
  assert.equal(sh('cd "$2" && with_tool_dirs "$1"', { KOSMOS_PANE_TOOL_DIR: 'other-tools' }, ['/a', SANDBOX]), '/a', 'a relative folder was added');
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

test('#10231: the guard scan takes a bun folder (a program and a link to it) whole, with nothing unsafe', { skip: POSIX_GUARD }, (t) => {
  // What the guard is given is what it scans: a folder shaped like ~/.bun/bin (the bun binary and bunx, a link to it)
  // must come out as one guarded folder, not as a reason to refuse the token-only agent.
  // Always the sandbox, never a data folder inherited from the environment; put back as they were after.
  const before = { d: process.env.AGENT_WORKFORCE_DATA, h: process.env.AGENT_WORKFORCE_HOME };
  const put = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  t.after(() => { put('AGENT_WORKFORCE_DATA', before.d); put('AGENT_WORKFORCE_HOME', before.h); });
  process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'support');
  process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'awhome');
  fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });
  fs.mkdirSync(process.env.AGENT_WORKFORCE_HOME, { recursive: true });
  const setup = require('./setup-assistant');
  const bun = path.join(SANDBOX, 'scan', '.bun', 'bin');
  fs.mkdirSync(bun, { recursive: true });
  fs.writeFileSync(path.join(bun, 'bun'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync('bun', path.join(bun, 'bunx'));
  const agent = path.join(SANDBOX, 'scan', 'agent');
  fs.mkdirSync(agent, { recursive: true });
  const pin = { launchFixed: [], ownProgramDirs: [], launchFiles: [], launchConfigDirs: [], launchTemps: [], ownPath: '' };
  const r = setup.launchPathDirs(agent, { ...pin, panePath: ['/usr/bin', bun].join(path.delimiter) });
  const real = fs.realpathSync.native(bun);
  assert.ok(r.dirs.includes(real), `the bun folder is not guarded: ${JSON.stringify(r.dirs)}`);
  assert.deepEqual(r.unsafe, [], 'the bun folder made the guard not whole');
});

test('#10231: no PATH line given to the pane other than the guard\'s reaches a claude agent', () => {
  // The folder reaches a claude pane by inheritance (or through the guard's PATH line). A later -e PATH for claude
  // would replace the inherited PATH and drop it, so every other pane PATH line must stay limited to other runners.
  const lines = SUP.split('\n').filter((l) => /PANE_ENV\+=\(-e "PATH=/.test(l));
  assert.ok(lines.length >= 2, `fixture: expected the guard line and the bridge line, found ${lines.length}`);
  for (const l of lines) {
    if (/PATH=\$_guard_path/.test(l)) continue;
    // The nearest enclosing `if` line above it must be the codex/gemini/grok condition.
    const above = SUP.slice(0, SUP.indexOf(l)).split('\n');
    const cond = [...above].reverse().find((x) => /^\s*if /.test(x)) || '';
    assert.ok(/RUNNER" = codex \] \|\| \[ "\$RUNNER" = gemini \] \|\| \[ "\$RUNNER" = grok \]/.test(cond), `a pane PATH line not limited to other runners: ${l.trim()} (under: ${cond.trim()})`);
  }
});
