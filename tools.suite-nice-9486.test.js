'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9486: a full suite runs below the live board. The helper is run for real in a shell of its own; run-tests.sh is
   read for where it calls it (starting a real suite here would queue behind the one running this). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const LIB = path.join(__dirname, 'tools', 'lib', 'suite-nice.sh').replace(/\\/g, '/');

// This suite may itself be at nice 10 already (run-tests.sh did it), so every arm says where it starts from.
function bash(script, extra = {}) {
  const env = { ...process.env, ...extra };
  if (!('CI' in extra)) delete env.CI;
  if (!('KOSMOS_SUITE_NICE' in extra)) delete env.KOSMOS_SUITE_NICE;
  const r = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split(/\s+/);
}
const ME = 'ps -o nice= -p $$ 2>/dev/null || echo none';
const started = bash(ME)[0];
const can = bash('command -v renice >/dev/null 2>&1 && echo yes || echo no')[0] === 'yes' && /^-?\d+$/.test(started);
const below = can ? String(Math.max(10, Number(started))) : started;

test('#9486: the suite and what it starts run at nice 10, and never at a higher priority than they had', () => {
  const [mine, child] = bash(`. "${LIB}"; kosmos_suite_nice; ${ME}; bash -c 'ps -o nice= -p $$ 2>/dev/null || echo none'`);
  assert.equal(mine, below);
  assert.equal(child, below, 'a process the suite starts did not inherit it');
  if (can) assert.equal(bash(`renice -n 15 -p $$ >/dev/null 2>&1; a=$(${ME}); . "${LIB}"; kosmos_suite_nice; ${ME}; echo $a`)[0],
    String(Math.min(20, Number(started) + 15)), 'a lower priority was raised');
});

test('#9486: not on CI, and KOSMOS_SUITE_NICE=0 turns it off', () => {
  assert.equal(bash(`. "${LIB}"; kosmos_suite_nice; ${ME}`, { CI: '1' })[0], started);
  assert.equal(bash(`. "${LIB}"; kosmos_suite_nice; ${ME}`, { KOSMOS_SUITE_NICE: '0' })[0], started);
});

test('#9486: no renice (Windows) and a strict shell are a no-op, never a failure', () => {
  assert.equal(bash(`set -euo pipefail; . "${LIB}"; command() { [ "\${2:-}" = renice ] && return 1; builtin command "$@"; }; kosmos_suite_nice; ${ME}`)[0], started);
  assert.equal(bash(`set -euo pipefail; . "${LIB}"; renice() { return 1; }; kosmos_suite_nice; echo fine`)[0], 'fine');
});

test('#9486: run-tests.sh calls it after its queue wait, and not for a --only run', () => {
  const s = fs.readFileSync(path.join(__dirname, 'tools', 'run-tests.sh'), 'utf8');
  const call = s.indexOf('[ "$KOSMOS_ONLY" = 1 ] || ! command -v kosmos_suite_nice >/dev/null 2>&1 || kosmos_suite_nice');
  assert.ok(call > -1, 'run-tests.sh no longer lowers its own priority');
  assert.ok(call > s.lastIndexOf('kosmos_wait_until_clear "this test run"'), 'it is called before the queue wait');
  assert.ok(call < s.indexOf('--- one temp root for this run'), 'it is called after the tests could have started');
});
