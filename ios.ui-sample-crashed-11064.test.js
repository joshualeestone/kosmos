'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11064: a UI test killed mid-test (run 49174149491: the simulator restarted under it, so every process in it got
 * signal 15) leaves a "started" line and no result line, and ui-sample.sh's summary read "75 of 76 ran, 0 failed" with the
 * cause only in the result bundle. The script now names such a test CRASHED. This lifts that block out of the script and
 * runs it as bash over a written log, as the #10478 test does with its block. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('./test-support/skip-on-win32');
const MAC_ONLY = { skip: skipOnWin32('it runs a piece of ios/tools/ui-sample.sh with /bin/bash, an absolute POSIX path') };

const CLEAN_ENV = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR || '/tmp' };
const SCRIPT = fs.readFileSync(path.join(__dirname, 'ios', 'tools', 'ui-sample.sh'), 'utf8');
const START = '# kosmos#11064 START';
const END = '# kosmos#11064 END\n';
function block() {
  const a = SCRIPT.indexOf(START);
  const b = SCRIPT.indexOf(END, a);
  assert.ok(a > 0 && b > a, 'the crashed block moved in ui-sample.sh: re-anchor this test');
  return SCRIPT.slice(a, b + END.length);
}
const tc = (t, word) => "Test Case '-[KosmosUITests." + t.replace('.', ' ') + "]' " + word;
function run(lines, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uicr-'));
  const log = path.join(dir, 'xcodebuild.log');
  fs.writeFileSync(log, lines.join('\n') + '\n');
  const sh = ['set -u', 'log=' + JSON.stringify(log), block(), 'echo "N=$ncrashed"', 'crashed_report'].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env: Object.assign({}, CLEAN_ENV, env) });
  return { out: r.stdout.split('\n').filter(Boolean), err: r.stderr, status: r.status };
}
const A = 'GoToRowUITests.testGoingToARowNearTheEndGoesToTheEnd';
const B = 'GoToRowUITests.testGoingToARowThatIsNotThereMovesNothing';
const C = 'GoToRowUITests.testWithNoMoveTheRowAboveStaysOffTheScreen';

test('#11064: a test that started and has no result line is named CRASHED, once, and nothing else is', MAC_ONLY, () => {
  // The lines of run 49174149491's job log, in order: B starts and C starts straight after.
  const r = run([tc(A, 'started (Iteration 1 of 2).'), tc(A, 'passed (20.838 seconds).'), tc(B, 'started (Iteration 1 of 2).'),
    tc(C, 'started (Iteration 1 of 2).'), tc(C, 'passed (22.328 seconds).')]);
  assert.equal(r.status, 0, r.err);
  assert.equal(r.err, '');
  assert.deepEqual(r.out, ['N=1', 'CRASHED ' + B + ': started, then no passed, failed or skipped line (killed mid-test; the result bundle says why, kosmos#11064)']);
});

test('#11064: CONTROL, every kind of result line counts as a result, on either try', MAC_ONLY, () => {
  const r = run([tc(A, 'started (Iteration 1 of 2).'), tc(A, 'failed (12.3 seconds).'), tc(A, 'started (Iteration 2 of 2).'), tc(A, 'passed (12.3 seconds).'),
    tc(B, 'started (Iteration 1 of 2).'), tc(B, 'skipped (0.1 seconds).'),
    tc(C, 'started (Iteration 1 of 2).'), tc(C, 'exceeded execution time allowance of 7 minutes.'),
    // A crash on the first try that was run again and passed is a pass, not a crash.
    tc('GoToRowUITests.testX', 'started (Iteration 1 of 2).'), tc('GoToRowUITests.testX', 'started (Iteration 2 of 2).'), tc('GoToRowUITests.testX', 'passed (1.0 seconds).')]);
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.out, ['N=0']);
});

test('#11064: two crashed are each named once, in the order they first started, and on CI as one error on the run', MAC_ONLY, () => {
  // C is killed on both tries: still named once.
  const r = run([tc(C, 'started (Iteration 1 of 2).'), tc(A, 'started (Iteration 1 of 2).'), tc(C, 'started (Iteration 2 of 2).'), tc(B, 'started (Iteration 1 of 2).'), tc(B, 'failed (2.0 seconds).')],
    { GITHUB_ACTIONS: 'true' });
  assert.equal(r.out[0], 'N=2');
  assert.equal(r.out[1], '::error title=ui-sample::CRASHED (started, then no result line; the result bundle has the reason): ' + C + ' ' + A);
  assert.match(r.out[2], new RegExp('^CRASHED ' + C + ': '));
  assert.match(r.out[3], new RegExp('^CRASHED ' + A + ': '));
  assert.equal(r.out.length, 4);
});

test('#11064: the FAIL summary says how many crashed, and calls the report', () => {
  assert.match(SCRIPT, /echo "FAIL  ui-sample: \$ran of \$want ran, \$failed failed\$\{crashed:\+, \$ncrashed crashed \(named below\)\} \(xcodebuild exited \$rc\)/);
  const at = SCRIPT.indexOf('echo "FAIL  ui-sample: $ran of $want ran');
  assert.ok(at > 0, 'the FAIL summary moved: re-anchor this test');
  const fail = SCRIPT.slice(at);
  assert.match(fail, /\ncrashed_report\n/, 'the FAIL path no longer names the crashed tests');
  assert.ok(SCRIPT.indexOf(END) < at, 'the crashed block must run before the FAIL summary reads it');
});
