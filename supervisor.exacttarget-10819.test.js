'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10819: a tmux read aimed at an agent whose session has just closed answers nothing, never another agent's.
 *
 * tmux resolves a target it cannot find exactly by PREFIX, and a pane or window target also by WINDOW NAME. `=name` stops
 * that for has-session and kill-session but NOT for list-panes, and show-options / set-option reject it; `=name:` is exact
 * for all of them. So with "sam" gone and "samantha" running, `list-panes -s -t =sam` listed samantha's panes, and the
 * supervisor could take samantha's program for sam's and wait instead of starting sam again.
 *
 * Every check here runs against a REAL tmux on a private socket in this test's own folder (never the person's server),
 * with "samantha" running and a session "bob" holding a window called "sam":
 *
 *   SUPERVISOR  every tmux read and write the SHIPPED bin/agent-supervisor.sh aims at its session by name (list-panes,
 *               show-options, set-option), copied out of the script and run as it is written there: with "sam" gone
 *               each reads nothing and writes nothing; with "sam" there each reads sam's own panes and mark (so an
 *               exact form that never matches, as "=name" did for show-options, fails here too). On today's main
 *               (`list-panes -s -t "$TARGET"`) the first half fails: it reads samantha's panes.
 *   BOARD       engine/status.js's pane reads (capture, colour capture, pane pid) with a row's `<session>:<w>.<p>` target.
 *   UNINSTALL   install/setup.sh's ownership read (show-options on "=$_name:" and "=$_sname:"), copied out of the script.
 *
 *   node --test supervisor.exacttarget-10819.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { killServerAt } = require('./test-support/tmux-kill');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs a real tmux through /bin/bash');

const REPO = __dirname;
const SHIPPED = process.env.SUPERVISOR_UNDER_TEST || path.join(REPO, 'bin', 'agent-supervisor.sh');
const SETUP = path.join(REPO, 'install', 'setup.sh');
const REAL_TMUX = (() => {
  for (const p of ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) if (fs.existsSync(p)) return p;
  const r = spawnSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
})();
const SKIP = SKIP_POSIX_SHELL || (REAL_TMUX ? false : 'no tmux on this machine');

/* A private server: a two-line wrapper adds `-S <socket>`, so nothing here can reach another tmux server. */
function server(t) {
  /* A short root: a tmux socket path must fit in sun_path (104 bytes on macOS). */
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xt-')));
  const sock = path.join(root, 's');
  const tmux = path.join(root, 'tmux.sh');
  fs.writeFileSync(tmux, `#!/bin/sh\nexec '${REAL_TMUX}' -S '${sock}' "$@"\n`, { mode: 0o755 });
  const env = { ...process.env };
  delete env.TMUX; delete env.TMUX_PANE;
  const tx = (...a) => spawnSync(tmux, a, { encoding: 'utf8', env });
  t.after(() => { killServerAt(REAL_TMUX, sock); });
  /* Each pane prints its own name first, so a capture of the wrong pane is never blank (a pane running only `cat` is,
     and a blank capture reads the same as no capture). */
  const shows = (who) => `printf '%s\\n' '${who} SCREEN'; exec cat`;
  assert.equal(tx('-f', '/dev/null', 'new-session', '-d', '-s', 'samantha', '-x', '80', '-y', '24', shows('SAMANTHA')).status, 0, 'samantha did not start');
  tx('set-option', '-t', '=samantha:', '@kosmos_agent', 'samantha');
  assert.equal(tx('new-session', '-d', '-s', 'bob', shows('BOB')).status, 0, 'bob did not start');
  assert.equal(tx('new-window', '-d', '-t', '=bob:', '-n', 'sam', shows('BOBS-SAM-WINDOW')).status, 0, 'the window called sam did not open');
  const startSam = () => {
    assert.equal(tx('new-session', '-d', '-s', 'sam', shows('SAM')).status, 0, 'sam did not start');
    tx('set-option', '-t', '=sam:', '@kosmos_agent', 'sam');
  };
  const opt = (session, name) => tx('show-options', '-t', `=${session}:`, '-v', name).stdout.trim();
  const drawn = (target, word) => {
    for (let i = 0; i < 50; i++) {
      if ((tx('capture-pane', '-p', '-t', target).stdout || '').includes(word)) return;
      spawnSync('/bin/sleep', ['0.1']);
    }
    assert.fail(`${target} never showed ${word}`);
  };
  drawn('=samantha:', 'SAMANTHA SCREEN'); drawn('=bob:sam', 'BOBS-SAM-WINDOW SCREEN');
  return { root, tmux, tx, env, startSam: () => { startSam(); drawn('=sam:', 'SAM SCREEN'); }, opt };
}

/* Run one command the way a script writes it, in bash, with the script's own variables. */
function runAs(s, vars, cmd) {
  const r = spawnSync('/bin/bash', ['-c', `${vars}\n${cmd}`], { encoding: 'utf8', env: { ...s.env, TMUX_BIN: s.tmux } });
  return { rc: r.status, out: (r.stdout || '').trim() };
}

/* Every tmux command in the supervisor that names its session (by $TARGET or $SESSION; a session id `$_sid` and a pane id
   `$_p` are exact already), as written, up to where its redirection or its line ends. */
function supervisorCommands() {
  const src = fs.readFileSync(SHIPPED, 'utf8');
  const target = src.match(/^TARGET="[^"\n]*"$/m);
  assert.ok(target, 'the supervisor no longer sets TARGET on a line of its own');
  const cmds = [];
  const re = /"\$TMUX_BIN" ((list-panes|show-options|set-option)\b[^\n]*?-t "\$(?:TARGET|SESSION)[^"]*"[^\n]*?)(?= 2>| \\$| \|\||\)|$)/gm;
  for (let m; (m = re.exec(src));) cmds.push({ verb: m[2], cmd: '"$TMUX_BIN" ' + m[1] });
  return { target: target[0], cmds };
}

test('#10819 SUPERVISOR: with sam gone, every read of sam answers nothing and no write lands on samantha', { skip: SKIP }, (t) => {
  const s = server(t);
  const { target, cmds } = supervisorCommands();
  /* Six list-panes reads, two show-options reads of the claim, two set-option writes of it (kosmos#10819's count). A
     command this pattern stops finding would leave the test passing over code it never ran, so the count is held. */
  const by = (v) => cmds.filter((c) => c.verb === v).length;
  assert.deepEqual({ lp: by('list-panes'), so: by('show-options'), set: by('set-option') }, { lp: 6, so: 2, set: 2 },
    'the commands found: ' + cmds.map((c) => c.cmd).join('\n'));
  const vars = `SESSION=sam\nRUNNER=claude\n${target}`;
  for (const c of cmds) {
    const got = runAs(s, vars, c.cmd + ' 2>/dev/null');
    if (c.verb === 'set-option') continue;   // what it wrote is read below
    assert.equal(got.out, '', `with sam gone, this read answered another session's: ${c.cmd}\n  -> ${got.out}`);
  }
  assert.equal(s.opt('samantha', '@kosmos_agent'), 'samantha', 'a claim for sam was written onto samantha');
  assert.equal(s.opt('samantha', '@kosmos_runner'), '', 'a runner for sam was written onto samantha');
  assert.equal(s.opt('bob', '@kosmos_agent'), '', 'a claim for sam was written onto bob, which holds a window called sam');
});

test('#10819 SUPERVISOR control: with sam there, the same commands read and write sam\'s own', { skip: SKIP }, (t) => {
  const s = server(t);
  s.startSam();
  const { target, cmds } = supervisorCommands();
  const vars = `SESSION=sam\nRUNNER=claude\n${target}`;
  const samPanes = s.tx('list-panes', '-s', '-t', '=sam:', '-F', '#{pane_id}').stdout.trim();
  assert.match(samPanes, /^%\d+$/, 'sam has no pane to compare with');
  for (const c of cmds) {
    const got = runAs(s, vars, c.cmd + ' 2>/dev/null');
    if (c.verb === 'list-panes') {
      assert.notEqual(got.out, '', `sam's own read answered nothing: ${c.cmd}`);
      if (c.cmd.includes("-F '#{pane_id}")) assert.ok(got.out.startsWith(samPanes + ' ') || got.out === samPanes, `sam's own read answered another pane: ${c.cmd}\n  -> ${got.out}`);
    }
    if (c.verb === 'show-options') assert.equal(got.out, 'sam', `sam's claim was not read: ${c.cmd}`);
    if (c.verb === 'set-option') assert.equal(got.rc, 0, `sam's mark could not be written: ${c.cmd}`);
  }
  assert.equal(s.opt('sam', '@kosmos_runner'), 'claude', 'the runner was not written onto sam');
  assert.equal(s.opt('samantha', '@kosmos_runner'), '', 'the runner was written onto samantha as well');
});

test('#10819 BOARD: a row\'s pane reads with sam gone read nothing; with sam there they read sam', { skip: SKIP }, async (t) => {
  const s = server(t);
  const before = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = s.tmux;
  t.after(() => { if (before === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = before; });
  const status = require('./engine/status');
  /* A row's target, as engine/status.js builds it: `${session}:${window_index}.${pane_index}`. */
  const row = 'sam:0.0';
  const blank = (v) => v === null || v === undefined || String(v).trim() === '';
  assert.ok(blank(status.capturePane(row)), 'with sam gone, its capture read another session\'s screen');
  assert.ok(blank(status.captureAnsi(row)), 'with sam gone, its colour capture read another session\'s screen');
  assert.equal(status.panePid(row), '', 'with sam gone, its pane pid was another session\'s');
  assert.equal(await status.panePidAsync(row), '', 'with sam gone, its pane pid (async) was another session\'s');
  assert.ok(blank(await status.captureAnsiAsync(row)), 'with sam gone, its colour capture (async) read another session\'s screen');
  s.startSam();
  const samPid = s.tx('list-panes', '-t', '=sam:', '-F', '#{pane_pid}').stdout.trim();
  assert.match(samPid, /^\d+$/);
  assert.equal(status.panePid(row), samPid, 'sam\'s own pane pid was not read');
  assert.equal(await status.panePidAsync(row), samPid, 'sam\'s own pane pid (async) was not read');
  assert.match(String(status.capturePane(row)), /^SAM SCREEN$/m, 'sam\'s own screen was not read');
  assert.match(String(status.captureAnsi(row)), /SAM SCREEN/, 'sam\'s own colour capture was not read');
  /* The board's other reads of a row (session record, login, account and config reads) answer nothing for a pane that
     runs only `cat` whichever pane they read, so a live read cannot tell them apart. Every tmux `-t` in status.js goes
     through exactPane instead, and the count is held so a new read is looked at too. */
  const src = fs.readFileSync(path.join(REPO, 'engine', 'status.js'), 'utf8');
  const targets = [...src.matchAll(/'-t', ([^,\]]+)/g)].map((m) => m[1].trim());
  assert.equal(targets.length, 10, 'status.js has a different number of tmux -t calls than kosmos#10819 checked: ' + targets.join(' | '));
  for (const t of targets) assert.match(t, /^exactPane\(/, `a status.js tmux read is not pinned with exactPane: -t ${t}`);
  /* An exact target or an id is passed through unchanged, not given a second '='. */
  assert.equal(status.panePid('=' + row), samPid, 'a target already exact was not read');
  const samPane = s.tx('list-panes', '-t', '=sam:', '-F', '#{pane_id}').stdout.trim();
  assert.equal(status.panePid(samPane), samPid, 'a pane id was not read');
});

test('#10819 UNINSTALL: the ownership read finds a session\'s own mark and reads nothing once it is gone', { skip: SKIP }, (t) => {
  const s = server(t);
  const src = fs.readFileSync(SETUP, 'utf8');
  const reads = [...src.matchAll(/"\$KOSMOS_HOME\/tmux\/bin\/tmux" (show-options -t "[^"]*" -v @kosmos_agent)/g)].map((m) => m[1]);
  assert.equal(reads.length, 2, 'the uninstall has a different number of ownership reads than the plist loop and the sweep: ' + reads.join(' | '));
  for (const r of reads) {
    const vars = '_name=sam\n_sname=sam';
    assert.equal(runAs(s, vars, `"$TMUX_BIN" ${r} 2>/dev/null`).out, '', `with sam gone, the ownership read answered: ${r}`);
  }
  s.startSam();
  for (const r of reads) {
    assert.equal(runAs(s, '_name=sam\n_sname=sam', `"$TMUX_BIN" ${r} 2>/dev/null`).out, 'sam', `sam's own mark was not read, so the uninstall can never stop it: ${r}`);
  }
});
