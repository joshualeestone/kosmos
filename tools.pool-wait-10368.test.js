'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10368: a whole suite does not hold the Mac while the merge pool has heads waiting. tools/lib/pool-wait.sh
 * reads the pool's marker (<marker dir>/merge-pool-waiting: epoch, pid, heads waiting) and refuses; run-tests.sh
 * asks it at the suite's start and again right after it takes its turn. Each refusal case has its control: the same
 * marker with only the deciding detail changed reads as no pool. The pid is the bash that reads it ($$, alive) or a
 * child that has already exited (dead), so no process outside this test is involved.
 *
 *   node --test tools.pool-wait-10368.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const LIB = path.join(__dirname, 'tools', 'lib', 'pool-wait.sh');
const RUNNER = path.join(__dirname, 'tools', 'run-tests.sh');

// One bash: writes the marker (epoch offset in seconds, "self" or "dead" for the pid, the count), sources the lib,
// and runs the refusal. Prints "rc=<n>" last; the refusal's words are on stderr.
function ask({ age = 0, pid = 'self', count = '3', marker = true, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-'));
  const script = [
    'set -u',
    `. ${JSON.stringify(LIB)}`,
    'kosmos_holds_machine_claim() { return 1; }',
    pid === 'dead' ? '( exit 0 ) & P=$!; wait "$P"' : 'P=$$',
    marker ? `printf '%s\\n%s\\n%s\\n' "$(( $(date +%s) - ${Number(age)} ))" "$P" ${JSON.stringify(count)} > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"` : ':',
    'kosmos_refuse_whole_suite_if_pool_waiting "at its start"; echo "rc=$?"',
  ].join('\n');
  const r = spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: { ...process.env, KOSMOS_RUN_MARKER_DIR: dir, KOSMOS_FULL_SUITE_DESPITE_POOL: '', KOSMOS_POOL_WAIT_FRESH_S: '', ...env },
  });
  const rc = (/rc=(\d+)\s*$/.exec(r.stdout) || [])[1];
  return { rc, err: r.stderr };
}

test('kosmos#10368: a live pool with heads waiting refuses the whole suite, and names the pool and what to run instead', () => {
  const r = ask();
  assert.equal(r.rc, '1', 'a live pool with 3 heads waiting did not refuse: ' + r.err);
  assert.match(r.err, /refusing the whole suite at its start: the merge pool has 3 head\(s\) waiting/);
  assert.match(r.err, /yarn test:pre-pr/);
  assert.match(r.err, /KOSMOS_FULL_SUITE_DESPITE_POOL=1/);
});

test('kosmos#10368 CONTROLS: no marker, a dead pid, an old write, a count of 0 or junk each read as no pool', () => {
  assert.equal(ask({ marker: false }).rc, '0', 'no marker refused');
  assert.equal(ask({ pid: 'dead' }).rc, '0', 'a dead pool pid refused');
  assert.equal(ask({ age: 901 }).rc, '0', 'a write 901 s old refused (the default freshness is 900 s)');
  assert.equal(ask({ age: 899 }).rc, '1', 'CONTROL: a write 899 s old is fresh and refuses');
  assert.equal(ask({ count: '0' }).rc, '0', 'a pool with 0 heads waiting refused');
  assert.equal(ask({ count: 'many' }).rc, '0', 'a junk count refused');
  assert.equal(ask({ age: 60, env: { KOSMOS_POOL_WAIT_FRESH_S: '30' } }).rc, '0', 'KOSMOS_POOL_WAIT_FRESH_S=30 did not shorten the freshness');
});

test('kosmos#10368: KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs anyway and says so; a holder of the machine claim is never refused', () => {
  const o = ask({ env: { KOSMOS_FULL_SUITE_DESPITE_POOL: '1' } });
  assert.equal(o.rc, '0', 'the override still refused');
  assert.match(o.err, /KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs the whole suite anyway/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-'));
  const script = `. ${JSON.stringify(LIB)}; kosmos_holds_machine_claim() { return 0; }; printf '%s\\n%s\\n3\\n' "$(date +%s)" "$$" > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"; kosmos_refuse_whole_suite_if_pool_waiting x; echo "rc=$?"`;
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, KOSMOS_RUN_MARKER_DIR: dir, KOSMOS_FULL_SUITE_DESPITE_POOL: '' } });
  assert.match(r.stdout, /rc=0\s*$/, 'a release cut holding the claim was refused: ' + r.stderr);
});

test('kosmos#10368: run-tests.sh asks at its start and again right after it takes its turn, for a whole suite only', () => {
  const src = fs.readFileSync(RUNNER, 'utf8');
  assert.match(src, /\. "\$REPO\/tools\/lib\/pool-wait\.sh" 2>\/dev\/null \|\| true/, 'run-tests.sh does not source the lib (fail-open)');
  assert.match(src, /_rt_refuse_if_pool_waiting "at its start" \|\| exit 2/, 'no check at the start');
  const wait = src.indexOf('kosmos_wait_until_clear "this test run" --suite-queue _rt_box_clear || exit 1');
  const turn = src.indexOf('_rt_refuse_if_pool_waiting "as it took its turn" || exit 2');
  const took = src.indexOf('_rt_took_turn=1', wait);
  assert.ok(wait > 0 && turn > wait && turn < took, 'the second check is not between taking the turn and marking it taken');
  // The whole-suite condition: not --only, not a CI part, not the canary, not inside a test.
  assert.match(src, /\[ "\$KOSMOS_ONLY" = 0 \] && \[ "\$KOSMOS_TEST_PART" = all \] && \[ "\$KOSMOS_QUEUE_CLASS" != canary \]/);
});
