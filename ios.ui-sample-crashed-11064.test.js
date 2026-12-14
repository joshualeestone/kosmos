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
  const sh = ['set -u', 'log=' + JSON.stringify(log), block(), 'echo "N=$ncrashed"', 'crashed_report', 'killed_once_report'].join('\n');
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
  assert.deepEqual(r.out, ['N=1', 'CRASHED ' + B + ': started, then no result line (killed mid-test; the result bundle says why, kosmos#11064)']);
});

test('#11064: CONTROL, every kind of result line counts as a result, on either try', MAC_ONLY, () => {
  const r = run([tc(A, 'started (Iteration 1 of 2).'), tc(A, 'failed (12.3 seconds).'), tc(A, 'started (Iteration 2 of 2).'), tc(A, 'passed (12.3 seconds).'),
    tc(B, 'started (Iteration 1 of 2).'), tc(B, 'skipped (0.1 seconds).'),
    tc(C, 'started (Iteration 1 of 2).'), tc(C, 'exceeded execution time allowance of 7 minutes.'),
    // A crash on the first try that was run again and passed is not CRASHED: it is named KILLED ONCE (review 3).
    tc('GoToRowUITests.testX', 'started (Iteration 1 of 2).'), tc('GoToRowUITests.testX', 'started (Iteration 2 of 2).'), tc('GoToRowUITests.testX', 'passed (1.0 seconds).')]);
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.out, ['N=0', 'KILLED ONCE GoToRowUITests.testX: a try ended with no result line (killed mid-test), then a retry had a result (kosmos#11064)'],
    'a failed then passed test (A) is FLAKY, not KILLED ONCE: only a try with no result line is a kill');
});

test('#11064 review 2: a test killed on its retry, after a failed first try, is named, in a normal run and in the relaunch run', MAC_ONLY, () => {
  assert.deepEqual(run([tc(A, 'started (Iteration 1 of 2).'), tc(A, 'failed (12.3 seconds).'), tc(A, 'started (Iteration 2 of 2).')]).out.slice(0, 2),
    ['N=1', 'CRASHED ' + A + ': started, then no result line (killed mid-test; the result bundle says why, kosmos#11064)']);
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

/* Review 1: in the #10478 relaunch run a test is judged by its lines in that run alone, so one killed there is CRASHED
 * (it kept its first run's "failed" line), and is not called APP DID NOT LAUNCH. Run as the script reaches the FAIL summary:
 * the #10478 functions, this block, then the summary. */
const MARK = 'ui-sample: kosmos#10478 relaunch run starts here';
const LAUNCH = 'Failed to launch <XCUIApplicationImpl: 0x1 io.kosmos.app> via Xcode: Timed out while launching application via Xcode.';
const err = (t, words) => '/Users/runner/work/kosmos/ios/KosmosUITests/X.swift:42: error: -[KosmosUITests.' + t.replace('.', ' ') + '] : ' + words;
function failSummary(lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uicf-'));
  const log = path.join(dir, 'xcodebuild.log');
  fs.writeFileSync(log, lines.join('\n') + '\n');
  const relaunch = SCRIPT.slice(SCRIPT.indexOf('# kosmos#10478 START'), SCRIPT.indexOf('# kosmos#10478 END'));
  const fns = relaunch.slice(relaunch.indexOf('launch_words='), relaunch.indexOf('relaunched=""'));
  const a = SCRIPT.indexOf('stillred="$(printf');
  const b = SCRIPT.indexOf("  printf '%s\\n' \"$nolaunch\" | sed 's/^/APP DID NOT LAUNCH /'\n", a);
  assert.ok(fns.length > 0 && a > 0 && b > a, 'the #10478 functions or the FAIL summary moved: re-anchor this test');
  const summary = SCRIPT.slice(a, SCRIPT.indexOf('fi\n', b) + 3);
  const sh = ['set -u', 'here=' + JSON.stringify(path.join(__dirname, 'ios', 'tools')), 'log=' + JSON.stringify(log), fns,
    'relaunch_mark=' + JSON.stringify(MARK), 'tally="$("$here/ui-sample-tally.sh" "$log")"',
    'ran="$(printf \'%s\\n\' "$tally" | grep -c -E \' (passed|failed|skipped)$\')"', 'failed="$(printf \'%s\\n\' "$tally" | grep -c \' failed$\')"',
    'want=$ran', 'rc=65', 'short=""', 'retried=""', 'relaunched=""', 'relaunched_tests=' + JSON.stringify(A), block(), summary, 'crashed_report'].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env: CLEAN_ENV });
  return { out: r.stdout.split('\n').filter(Boolean), err: r.stderr };
}
const firstRunNoLaunch = [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed (65.7 seconds).'), tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed (65.7 seconds).'), MARK];

test('#11064 review 1: a test killed in the relaunch run is CRASHED, not APP DID NOT LAUNCH', MAC_ONLY, () => {
  const r = failSummary([...firstRunNoLaunch, tc(A, 'started')]);
  assert.equal(r.err, '');
  assert.match(r.out[0], /^FAIL {2}ui-sample: 1 of 1 ran, 1 failed, 1 crashed \(named below\) \(xcodebuild exited 65\)$/);
  assert.ok(r.out.includes('CRASHED ' + A + ': started, then no result line (killed mid-test; the result bundle says why, kosmos#11064)'), r.out.join('\n'));
  assert.ok(!r.out.some((l) => l.startsWith('APP DID NOT LAUNCH')), r.out.join('\n'));
});

test('#11064 review 2: in the relaunch run, a launch failure and then a kill on the retry is CRASHED, not APP DID NOT LAUNCH', MAC_ONLY, () => {
  const r = failSummary([...firstRunNoLaunch, tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed (65.7 seconds).'), tc(A, 'started')]);
  assert.equal(r.err, '');
  assert.ok(r.out.includes('CRASHED ' + A + ': started, then no result line (killed mid-test; the result bundle says why, kosmos#11064)'), r.out.join('\n'));
  assert.ok(!r.out.some((l) => l.startsWith('APP DID NOT LAUNCH')), r.out.join('\n'));
});

test('#11064 review 1: CONTROL, a test that failed to launch again in the relaunch run is APP DID NOT LAUNCH, not CRASHED', MAC_ONLY, () => {
  const r = failSummary([...firstRunNoLaunch, tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed (65.7 seconds).')]);
  assert.equal(r.err, '');
  assert.ok(r.out.includes('APP DID NOT LAUNCH ' + A), r.out.join('\n'));
  assert.ok(!r.out.some((l) => l.startsWith('CRASHED')) && !/crashed/.test(r.out[0]), r.out.join('\n'));
});

test('#11064 review 3: a kill then a passing retry is named KILLED ONCE on a green run, with a warning on CI, and the PASS path calls it', MAC_ONLY, () => {
  const r = run([tc(A, 'started (Iteration 1 of 2).'), tc(A, 'started (Iteration 2 of 2).'), tc(A, 'passed (9.0 seconds).'), tc(B, 'started (Iteration 1 of 2).'), tc(B, 'passed (2.0 seconds).')],
    { GITHUB_ACTIONS: 'true' });
  assert.deepEqual(r.out, ['N=0', '::warning title=ui-sample::KILLED ONCE, then passed on its retry: ' + A,
    'KILLED ONCE ' + A + ': a try ended with no result line (killed mid-test), then a retry had a result (kosmos#11064)']);
  const pass = SCRIPT.slice(SCRIPT.indexOf('echo "PASS  ui-sample:'), SCRIPT.indexOf('exit 0', SCRIPT.indexOf('echo "PASS  ui-sample:')));
  assert.match(pass, /\n {2}killed_once_report\n/, 'a green run no longer names a test killed once');
});
