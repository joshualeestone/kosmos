'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * kosmos#12007: the Windows watchdog in tools/run-tests.sh (rt_wd_loop_win) walks /proc and reads each process's ppid,
 * cmdline and winpid. A process can exit between the glob and the read. Bash applies redirections left to right, so in
 * `read x < "$f" 2>/dev/null` the open of $f fails before stderr is pointed away, and "No such file or directory"
 * reached the run's output, where tools.run-tests-only-4929.test.js read it as a lib that did not load. The loop runs
 * only on Windows, so this reads its source, and a control shows the bash behaviour the rule rests on.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SRC = fs.readFileSync(path.join(__dirname, 'tools', 'run-tests.sh'), 'utf8');
const loop = (SRC.match(/\nrt_wd_loop_win\(\) \{\n[\s\S]*?\n\}\n/) || [''])[0];
// A /proc read in the loop: an input redirect from "$d/<name>".
const procReads = loop.split('\n').filter((l) => /<\s*"\$d\/[a-z]+"/.test(l));
const SKIP = process.platform === 'win32' && 'the control runs /bin/bash with a path that does not exist on Windows';

test('kosmos#12007: every /proc read in the Windows watchdog sends the open\'s error away too', () => {
  assert.ok(loop, 'rt_wd_loop_win is gone from tools/run-tests.sh');
  assert.ok(procReads.length >= 3, 'fewer than three /proc reads found; the pattern no longer finds them: ' + JSON.stringify(procReads));
  for (const l of procReads) {
    assert.match(l, /\{\s*(read|tr)\b[^}]*<\s*"\$d\/[a-z]+";\s*\}\s*2>\/dev\/null/, 'a /proc read whose open can still print to stderr: ' + l.trim());
  }
});

test('CONTROL: in bash a trailing 2>/dev/null does not hide a failed input redirect, and braces do', { skip: SKIP }, () => {
  const missing = '/nonexistent-12007/ppid';
  const run = (s) => spawnSync('/bin/bash', ['-c', s], { encoding: 'utf8' }).stderr;
  assert.match(run(`read -r x < ${missing} 2>/dev/null`), /No such file or directory/, 'this bash hides it already; the rule above guards nothing here');
  assert.equal(run(`{ read -r x < ${missing}; } 2>/dev/null`), '');
  assert.equal(run(`x="$( { tr '\\0' ' ' < ${missing}; } 2>/dev/null)"`), '');
});
