'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * kosmos#12007: the Windows watchdog in tools/run-tests.sh (rt_wd_loop_win) walks /proc and reads each process's ppid,
 * cmdline and winpid. A process can exit between the glob and the read. Bash applies redirections left to right, so in
 * `read x < "$f" 2>/dev/null` the open of $f fails before stderr is pointed away, and "No such file or directory"
 * reached the run's output, where tools.run-tests-only-4929.test.js read it as a lib that did not load. The loop runs
 * only on Windows, so this reads its source, and a control shows the bash behaviour the rule rests on. The tools.windows-
 * name puts this file on the Windows PR job (tools/windows-tests.js), so the control runs in Git Bash there too.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SRC = fs.readFileSync(path.join(__dirname, 'tools', 'run-tests.sh'), 'utf8');
const loop = (SRC.match(/\nrt_wd_loop_win\(\) \{\n[\s\S]*?\n\}\n/) || [''])[0];
// A /proc read in the loop: an input redirect from a path under "$d" (or "${d}") or a literal /proc/.
const P = '"(?:\\$\\{?d\\}?/|/proc/)[^"]*"';
const procReads = loop.split('\n').filter((l) => new RegExp('<\\s*' + P).test(l));

test('kosmos#12007: every /proc read in the Windows watchdog sends the open\'s error away too', () => {
  assert.ok(loop, 'rt_wd_loop_win is gone from tools/run-tests.sh');
  assert.ok(procReads.length >= 3, 'fewer than three /proc reads found; the pattern no longer finds them: ' + JSON.stringify(procReads));
  // Safe: braces around the read with 2>/dev/null after them, or 2>/dev/null BEFORE the < (as rt_stop_own_node_win
  // writes it). Every /proc read on a line must be one of those, so a second, bare read on the same line is caught.
  const all = new RegExp('<\\s*' + P, 'g');
  const safe = new RegExp('\\{\\s*(?:read|tr)\\b[^}]*<\\s*' + P + ';\\s*\\}\\s*2>/dev/null|\\b(?:read|tr)\\b[^<;]*2>/dev/null[^<;]*<\\s*' + P, 'g');
  for (const l of procReads) {
    assert.equal((l.match(safe) || []).length, (l.match(all) || []).length, 'a /proc read whose open can still print to stderr: ' + l.trim());
  }
});

// A bare bash, so on Windows it is Git Bash, where the watchdog runs (skip-on-win32.js: an absolute /bin/bash is not there).
test('CONTROL: in bash a trailing 2>/dev/null does not hide a failed input redirect, and braces do', () => {
  const missing = '/nonexistent-12007/ppid';
  const run = (s) => spawnSync('bash', ['-c', s], { encoding: 'utf8' }).stderr;
  assert.match(run(`read -r x < ${missing} 2>/dev/null`), /No such file or directory/, 'this bash hides it already; the rule above guards nothing here');
  assert.equal(run(`{ read -r x < ${missing}; } 2>/dev/null`), '');
  assert.equal(run(`read -r x 2>/dev/null < ${missing}`), '');
  assert.equal(run(`x="$( { tr '\\0' ' ' < ${missing}; } 2>/dev/null)"`), '');
});
