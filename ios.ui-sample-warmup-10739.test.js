'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10739: the first test of a half met a cold simulator, and the app not starting there read as that test's failure.
 * ios/tools/ui-sample.sh now opens the app once, in a run of its own, before the checks, and makes a new simulator if it
 * did not open. This lifts that block out of the script and runs it as bash with a scripted xcodebuild, as the #10478 and
 * #9811 tests do, so it needs no simulator; it cannot show that a hosted Mac's simulator is in fact warm afterwards. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('./test-support/skip-on-win32');
const MAC_ONLY = { skip: skipOnWin32('it runs a piece of ios/tools/ui-sample.sh with /bin/bash, an absolute POSIX path; that script drives xcodebuild, which is only on a Mac') };

const CLEAN_ENV = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR || '/tmp' };
const SCRIPT = fs.readFileSync(path.join(__dirname, 'ios', 'tools', 'ui-sample.sh'), 'utf8');
const START = '# kosmos#10739 START';
const END = '# kosmos#10739 END\n';
function block() {
  const a = SCRIPT.indexOf(START);
  const b = SCRIPT.indexOf(END, a);
  assert.ok(a > 0 && b > a, 'the warm-up block moved in ui-sample.sh: re-anchor this test');
  return SCRIPT.slice(a, b + END.length);
}

const T = "Test Case '-[KosmosUITests.AIPoliciesUITests testAIPoliciesRowOpensTheNativeList]' ";
const err = (words) => '/x/AIPoliciesUITests.swift:9: error: -[KosmosUITests.AIPoliciesUITests testAIPoliciesRowOpensTheNativeList] : ' + words;
const LAUNCH = err('Failed to launch <XCUIApplicationImpl: 0x1 io.kosmos.app at /x/Kosmos.app> via Xcode: Timed out while launching application via Xcode.');
const ASSERTION = err('Failed to get background assertion for target app with pid 5190: Timed out while acquiring background assertion.');
const CHECK = err('XCTAssertTrue failed - no AI policies row in Settings');
const CRASHED = err('Failed to launch <XCUIApplicationImpl: 0x1 io.kosmos.app> via Xcode: The application crashed on launch.');
const tries = (...t) => t.map((x) => T + 'started (Iteration 1 of 2).\n' + x + '\n').join('');
const PASSED = T + 'passed (20.1 seconds).';
const failed = (e) => e + '\n' + T + 'failed (75.3 seconds).';
const STOPPED = T + 'exceeded execution time allowance of 3 minutes.';

// Each entry is what one warm-up run writes to its log, and xcodebuild's exit code. The checks' own run is the last line.
function run(runs, { env = {}, seconds = 0, runFile = '/x/Kosmos.xctestrun', newSim = 0, uikit = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uiwarm-'));
  runs.forEach(([text, rc], i) => { fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.txt'), text); fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.rc'), String(rc)); });
  const sh = [
    'set -u', 'work=' + JSON.stringify(dir), 'log="$work/xcodebuild.log"', 'udid=FIRST', 'old_udid=', 'n=0', 'run_file=' + runFile, 'uikit=' + uikit,
    'only=" -only-testing:KosmosUITests/AllOfThem"', 'skip=" -skip-testing:KosmosUITests/One"', 'allow="ITS-OWN"', 'SECONDS=' + seconds,
    'run_xcodebuild() { n=$((n + 1)); [ "${log##*/}" = xcodebuild.log ] || SECONDS=$((SECONDS + 100)); echo "RUN-$n ON=$udid LOG=${log##*/} ONLY=$only SKIP=$skip ALLOW=$allow"; [ -e "$work/result.xcresult" ] && echo "BUNDLE-THERE-AT-RUN-$n"; mkdir -p "$work/result.xcresult"; [ -f "$work/run$n.txt" ] || return 0; cat "$work/run$n.txt" >> "$log"; return "$(cat "$work/run$n.rc")"; }',
    // newSim: 0 made; 1 not even created (no id); 2 created, but it did not boot.
    'new_simulator() { echo "SIM new $1" >> "$work/sim.txt"; [ ' + newSim + ' = 1 ] && { udid=""; echo "FAIL  ui-sample: no simulator could be made (for the second try)" >&2; return 1; }; udid="NEW$1"; [ ' + newSim + ' = 0 ] || { echo "FAIL  ui-sample: the simulator did not boot" >&2; return 1; }; }',
    'make_simulator() { echo "NEVER-THE-ONE-THAT-EXITS"; exit 1; }',
    'xcrun() { echo "SIM $*" >> "$work/sim.txt"; }',
    block(),
    'echo "SPENT=$warm_spent"', 'run_xcodebuild; echo "CHECKS-RC=$? UDID=$udid OLD=$old_udid"', 'cat "$work/sim.txt" 2>/dev/null; :',
  ].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env: Object.assign({}, CLEAN_ENV, env) });
  return { out: r.stdout.split('\n').filter(Boolean), err: r.stderr, checksLog: fs.existsSync(path.join(dir, 'xcodebuild.log')) };
}
const runsOf = (r) => r.out.filter((l) => l.startsWith('RUN-'));
const WARM = 'ONLY= -only-testing:KosmosUITests/AIPoliciesUITests SKIP= ALLOW=-test-timeouts-enabled YES -default-test-execution-time-allowance 180 -maximum-test-execution-time-allowance 180';
const CHECKS = 'LOG=xcodebuild.log ONLY= -only-testing:KosmosUITests/AllOfThem SKIP= -skip-testing:KosmosUITests/One ALLOW=ITS-OWN';

test('#10739: the app opened: one warm-up, then the checks, on the same simulator with their own arguments and log', MAC_ONLY, () => {
  const r = run([[tries(PASSED), 0]], { seconds: 50 });
  assert.equal(r.err, '');
  assert.ok(r.out.some((l) => /^SPENT=10[0-9]$/.test(l)), 'the warm-up\'s own time, not the script\'s: ' + r.out.join('\n'));
  assert.deepEqual(runsOf(r), ['RUN-1 ON=FIRST LOG=warm.log ' + WARM, 'RUN-2 ON=FIRST ' + CHECKS]);
  assert.ok(r.out.some((l) => /^ui-sample: warm-up: the simulator is not cold, after \d+ s$/.test(l)), r.out.join('\n'));
  assert.ok(!r.out.some((l) => l.startsWith('SIM')), r.out.join('\n'));
  assert.ok(r.out.includes('CHECKS-RC=0 UDID=FIRST OLD='), r.out.join('\n'));
  // Said before the run, so a job cut off inside it names it (kosmos#9346's reason).
  assert.ok(r.out.indexOf('ui-sample: warm-up: opening the app once before the checks (kosmos#10739)') === 0, r.out.join('\n'));
  // Its lines never reach the log the tally reads, and its result bundle is gone before the checks' run needs the name.
  assert.equal(r.checksLog, false);
  assert.ok(!r.out.some((l) => l.startsWith('BUNDLE-THERE')), r.out.join('\n'));
});

test('#10739: whether the simulator is cold is read from the last try, not from the test passing', MAC_ONLY, () => {
  for (const [name, text, rc] of [
    ['a failed check of its own', tries(failed(CHECK), failed(CHECK)), 65],
    ['a launch timeout, then it passed', tries(failed(LAUNCH), PASSED), 0],
    ['a launch timeout, then a failed check', tries(failed(LAUNCH), failed(CHECK)), 65],
    ['a try stopped at its time limit, then a failed check', tries(STOPPED, failed(CHECK)), 65],
    ['the app crashed at launch: the app\'s own fault, for the checks to say', tries(failed(CRASHED)), 65],
  ]) {
    const r = run([[text, rc]]);
    assert.equal(runsOf(r).length, 2, name + ': ' + r.out.join('\n'));
    assert.ok(r.out.some((l) => l.includes('warm-up: the simulator is not cold')), name + ': ' + r.out.join('\n'));
  }
});

test('#10739: the app did not open: a new simulator, warmed in its turn, before any check runs', MAC_ONLY, () => {
  for (const [name, text, rc] of [
    ['a launch timeout, then no background assertion (12-09)', tries(failed(LAUNCH), failed(ASSERTION)), 65],
    ['only background assertions (12-10)', tries(failed(ASSERTION), failed(ASSERTION)), 65],
    ['a try stopped at its time limit', tries(failed(LAUNCH), STOPPED), 65],
    ['a try stopped at its time limit, its own failure printed after', tries(failed(LAUNCH), STOPPED + '\n' + CHECK), 65],
    ['a try with no end', tries(failed(LAUNCH), ''), 65],
    ['no test started', 'Testing started\n', 70],
    ['an empty log', '', 65],
  ]) {
    const r = run([[text, rc], [tries(PASSED), 0]]);
    assert.equal(r.err, '', name);
    assert.deepEqual(runsOf(r), ['RUN-1 ON=FIRST LOG=warm.log ' + WARM, 'RUN-2 ON=NEW-warm LOG=warm-again.log ' + WARM, 'RUN-3 ON=NEW-warm ' + CHECKS], name + ': ' + r.out.join('\n'));
    assert.deepEqual(r.out.filter((l) => l.startsWith('SIM')), ['SIM simctl shutdown FIRST', 'SIM new -warm', 'SIM simctl delete FIRST'], name);
    assert.ok(r.out.includes('CHECKS-RC=0 UDID=NEW-warm OLD=FIRST'), name + ': ' + r.out.join('\n'));
    assert.ok(r.out.some((l) => l.includes('warm-up-again: the simulator is not cold')), name + ': ' + r.out.join('\n'));
  }
});

test('#10739: one new simulator at most, none past the time limit, and the checks run all the same', MAC_ONLY, () => {
  const cold = [tries(failed(LAUNCH), failed(ASSERTION)), 65];
  const twice = run([cold, cold]);
  assert.deepEqual(runsOf(twice).map((l) => l.split(' ')[1]), ['ON=FIRST', 'ON=NEW-warm', 'ON=NEW-warm'], twice.out.join('\n'));
  assert.ok(runsOf(twice)[2].endsWith(CHECKS), twice.out.join('\n'));
  for (const [name, opts] of [['past 10 minutes', { seconds: 600 }], ['a limit that is not a number', { env: { UI_SAMPLE_WARM_BEFORE: 'soon' } }]]) {
    const late = run([cold], opts);
    assert.deepEqual(runsOf(late).map((l) => l.split(' ')[1]), ['ON=FIRST', 'ON=FIRST'], name + ': ' + late.out.join('\n'));
    assert.ok(runsOf(late)[1].endsWith(CHECKS), name + ': ' + late.out.join('\n'));
    assert.ok(late.out.some((l) => l.includes('too late for a new simulator, so the checks run on this one')), name + ': ' + late.out.join('\n'));
  }
  assert.equal(runsOf(run([cold, [tries(PASSED), 0]], { seconds: 490 })).length, 3, 'control: inside the limit it is replaced');
});

test('#10739: no new simulator to be had: the checks run on the first one, started again', MAC_ONLY, () => {
  const cold = [tries(failed(LAUNCH), failed(ASSERTION)), 65];
  for (const [newSim, gone, why] of [[1, [], 'no simulator could be made'], [2, ['SIM simctl shutdown NEW-warm', 'SIM simctl delete NEW-warm'], 'the simulator did not boot']]) {
    const r = run([cold], { newSim });
    assert.equal(r.err, '');
    assert.deepEqual(runsOf(r).map((l) => l.split(' ')[1]), ['ON=FIRST', 'ON=FIRST'], r.out.join('\n'));
    assert.ok(runsOf(r)[1].endsWith(CHECKS), r.out.join('\n'));
    assert.ok(r.out.includes('ui-sample:   ' + why) && !r.out.some((l) => l.startsWith('FAIL')), r.out.join('\n'));
    assert.deepEqual(r.out.filter((l) => l.startsWith('SIM')), ['SIM simctl shutdown FIRST', 'SIM new -warm', ...gone, 'SIM simctl boot FIRST', 'SIM simctl bootstatus FIRST -b']);
    assert.ok(r.out.includes('CHECKS-RC=0 UDID=FIRST OLD='), r.out.join('\n'));
  }
});

test('#10739: no warm-up without a shared build (a failed build would read as cold), nor on the lazy list (it has its opener)', MAC_ONLY, () => {
  for (const opts of [{ runFile: '' }, { uikit: 0 }]) {
    const r = run([], opts);
    assert.deepEqual(runsOf(r), ['RUN-1 ON=FIRST ' + CHECKS], r.out.join('\n'));
    assert.ok(!r.out.some((l) => l.includes('warm-up')) && r.out.includes('SPENT=0'), r.out.join('\n'));
  }
});


test('#10739: what a cold try said is in the output, as its log goes with the run', MAC_ONLY, () => {
  const r = run([[tries(failed(LAUNCH), failed(ASSERTION)), 65], [tries(PASSED), 0]]);
  for (const words of ['Timed out while launching application via Xcode.', 'Timed out while acquiring background assertion.']) assert.equal(r.out.filter((l) => l.startsWith('ui-sample:   ') && l.includes(words)).length, 1, r.out.join('\n'));
});

test('#10739: #9811 deletes the first simulator again before it forgets its id', () => {
  const a = SCRIPT.indexOf('if no_test_started "$log" "$rc"; then');
  const b = SCRIPT.indexOf('make_simulator "-again"', a);
  const part = SCRIPT.slice(a, b);
  const again = part.indexOf('[ -n "$old_udid" ] && { xcrun simctl shutdown "$old_udid"');
  assert.ok(a > 0 && b > a && again > 0 && again < part.indexOf('old_udid="$udid"'), 'the second try loses the first simulator\'s id');
});

test('#10739: the warm-up comes after the simulator is made and before the checks, and its test is one the app has', () => {
  const at = SCRIPT.indexOf(START);
  assert.ok(SCRIPT.indexOf('\nmake_simulator\n') > 0 && SCRIPT.indexOf('\nmake_simulator\n') < at, 'the simulator is not made before the warm-up');
  assert.ok(SCRIPT.slice(at).includes(END + 'run_xcodebuild\nrc=$?\n'), 'the checks do not run straight after the warm-up');
  const swift = fs.readFileSync(path.join(__dirname, 'ios', 'KosmosUITests', 'AIPoliciesUITests.swift'), 'utf8');
  assert.equal((swift.match(/^ {4}func test/gm) || []).length, 1, 'the warm-up class no longer holds one test: name one test in warm_up');
});
