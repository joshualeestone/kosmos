'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10478: on a hosted Mac the simulator sometimes does not get the app running ("Failed to launch ... Timed out while
 * launching application via Xcode", then "Failed to get background assertion" on xcodebuild's retry on the same
 * simulator). The job was red for a test that never ran a step, and its summary read like a failed check: 6 of 90 red UI
 * jobs between 11-24 and 12-08, 3 of them on main. ios/tools/ui-sample.sh now gives such tests a new simulator and one
 * more run, only when every still-red test failed only that way, and names any still red that way as APP DID NOT LAUNCH.
 * Like the #9811 test, this lifts the block out of the script and runs it as bash with a scripted xcodebuild; the tally is
 * the real ui-sample-tally.sh. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('./test-support/skip-on-win32');
const MAC_ONLY = { skip: skipOnWin32('it runs a piece of ios/tools/ui-sample.sh with /bin/bash, an absolute POSIX path; that script drives xcodebuild, which is only on a Mac') };

// Only these reach the script's pieces: an exported UI_SAMPLE_* or GITHUB_ACTIONS in the caller would change what they do.
const CLEAN_ENV = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR || '/tmp' };
const TOOLS = path.join(__dirname, 'ios', 'tools');
const SCRIPT = fs.readFileSync(path.join(TOOLS, 'ui-sample.sh'), 'utf8');
const START = '# kosmos#10478 START';
const END = '# kosmos#10478 END\n';
function block() {
  const a = SCRIPT.indexOf(START);
  const b = SCRIPT.indexOf(END, a);
  assert.ok(a > 0 && b > a, 'the relaunch block moved in ui-sample.sh: re-anchor this test');
  return SCRIPT.slice(a, b + END.length);
}
// The summary's FAIL part, from the still-red list to the APP DID NOT LAUNCH lines.
const SUM_START = 'stillred="$(printf';
const SUM_END = "  printf '%s\\n' \"$nolaunch\" | sed 's/^/APP DID NOT LAUNCH /'\n";
function summary() {
  const a = SCRIPT.indexOf(SUM_START);
  const b = SCRIPT.indexOf(SUM_END, a);
  assert.ok(a > 0 && b > a, 'the FAIL summary moved in ui-sample.sh: re-anchor this test');
  const c = SCRIPT.indexOf('fi\n', b);
  return SCRIPT.slice(a, c + 3);
}

const tc = (t, word, secs) => "Test Case '-[KosmosUITests." + t.replace('.', ' ') + "]' " + word + (secs ? ' (' + secs + ' seconds).' : '.');
const err = (t, words) => '/Users/runner/work/kosmos/ios/KosmosUITests/X.swift:42: error: -[KosmosUITests.' + t.replace('.', ' ') + '] : ' + words;
const LAUNCH = 'Failed to launch <XCUIApplicationImpl: 0x10a904540 io.kosmos.app at /Users/runner/work/_temp/ui-products/Debug-iphonesimulator/Kosmos.app> via Xcode: Timed out while launching application via Xcode.';
const ASSERTION = 'Failed to get background assertion for target app with pid 4731: No failure details provided';
const CHECK = 'XCTAssertTrue failed - the stopped post is missing';
const QUERY = 'Failed to get matching snapshots: Timed out while evaluating UI query.';
// A test that ran no step: both attempts (xcodebuild's -retry-tests-on-failure) failed to launch, as in run 47992207443.
const neverLaunched = (t) => [tc(t, 'started'), err(t, LAUNCH), tc(t, 'failed', '65.685'), tc(t, 'started'), err(t, ASSERTION), tc(t, 'failed', '5.219')].join('\n') + '\n';
const red = (t, words) => [tc(t, 'started'), err(t, words), tc(t, 'failed', '12.3'), tc(t, 'started'), err(t, words), tc(t, 'failed', '12.3')].join('\n') + '\n';
const ok = (t) => tc(t, 'started') + '\n' + tc(t, 'passed', '12.3') + '\n';
// launchhang: the cold simulator's retry hung INSIDE the launch until the 7-minute allowance stopped it, as in run
// 49083655211 (12-13). `failedLine` false is the 11-10 shape, where the stopped try prints no "failed" line.
const HANG = 'Test exceeded execution time allowance of 7 minutes';
const STARTED = { title: 'Start Test at 2026-12-13 10:44:24.064', childActivities: [{ title: 'kXCTAttachmentScreenRecording' }] };
const SETUP = { title: 'Set Up' };
const OPEN_EMPTY = { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app' }] };
// A first try that timed out in the launch, as the activities show it.
const LAUNCHED_STEP_FAIL = [STARTED, SETUP, { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app', childActivities: [{ title: LAUNCH }] }] }];
const hungLog = (t, failedLine = true) => [tc(t, 'started'), err(t, LAUNCH), tc(t, 'failed', '65.846'), tc(t, 'started'),
  "Test Case '-[KosmosUITests." + t.replace('.', ' ') + "]' exceeded execution time allowance of 7 minutes."]
  .concat(failedLine ? [tc(t, 'failed', '420.712')] : []).join('\n') + '\n';
// What `xcrun xcresulttool get test-results tests` and `... activities --test-id` answer for test t, shaped like that
// run's bundle: each try is { words, inLaunch } (null for a try that passed; words '' for a try with no message).
// `acts`, when given, replaces the activities of each try (one array per try).
function bundleFor(t, tries, acts) {
  const [cls, name] = t.split('.');
  const id = cls + '/' + name + '()';
  const reps = tries.map((m, i) => ({ nodeType: 'Repetition', name: i ? 'Retry ' + i : 'First Run', nodeIdentifier: String(i + 1),
    result: m ? 'Failed' : 'Passed', children: m && m.words ? [{ nodeType: 'Failure Message', name: m.words }] : [] }));
  const tests = { testNodes: [{ nodeType: 'Test Plan', name: 'kosmos-ui-sample', children: [{ nodeType: 'Unit test bundle', name: 'KosmosUITests',
    children: [{ nodeType: 'Test Suite', name: cls, children: [{ nodeType: 'Test Case', name: name + '()', nodeIdentifier: id, result: 'Failed', children: reps }] }] }] }] };
  const runOf = (m) => {
    const launch = { title: 'Launch io.kosmos.app', childActivities: m && m.words && m.inLaunch ? [{ title: m.words }] : [] };
    const acts = [{ title: 'Set Up' }, { title: 'Open io.kosmos.app', childActivities: [launch] }];
    if (m && m.words && !m.inLaunch) acts.push({ title: 'Tap "AI policies" Button', childActivities: [{ title: m.words }] });
    return { activities: acts };
  };
  return { tests, activities: { testIdentifier: id, testRuns: acts ? acts.map((a) => ({ activities: a })) : tries.map(runOf) } };
}
// The fake xcrun: xcresulttool answers from the fixture (or fails, as an unreadable bundle does), and is kept out of
// sim.txt, which records only what is done to simulators.
// Each bundle folder holds its own two answers ($6 is the --path), so a run with two bundles reads each one's.
// `activities` also answers only for the --test-id ($8) its fixture was made for, as the real tool fails for an id it
// does not hold: a wrong spelling of the id in the script then fails these tests (launchhang review 2).
// A bundle folder holding fx-hang-tests or fx-hang-activities makes that xcresulttool call hang (kosmos#11514: its time limit).
// Every xcresulttool call is also written to xc.txt, so a test can count reads.
const FAKE_XCRUN = 'xcrun() { if [ "$1" = xcresulttool ]; then echo "XC $4" >> "$work/xc.txt"; case "$4" in tests|activities) f="$6/fx-$4.json" ;; *) return 1 ;; esac; '
  + '[ -f "$6/fx-hang-$4" ] && exec sleep 20; '
  + 'if [ "$4" = activities ]; then grep -qF "\\"testIdentifier\\":\\"$8\\"" "$f" 2>/dev/null || return 1; fi; '
  + '[ -f "$f" ] || return 1; cat "$f"; return; fi; echo "XCRUN $*" >> "$work/sim.txt"; }';
function writeBundle(dir, bundle, name = 'result.xcresult') {
  if (!bundle) return;
  fs.mkdirSync(path.join(dir, name), { recursive: true });
  fs.writeFileSync(path.join(dir, name, 'fx-tests.json'), JSON.stringify(bundle.tests));
  fs.writeFileSync(path.join(dir, name, 'fx-activities.json'), JSON.stringify(bundle.activities));
}

// Each run is [what xcodebuild writes to the log, its exit code]; the first has happened when the block starts, as in the
// script. Simulator calls are counted, never made.
function run(runs, { env = {}, seconds = 0, keepFor = false, allow = '', oldUdid = '', bundle = null, hang = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uirl-'));
  const log = path.join(dir, 'xcodebuild.log');
  runs.forEach(([text], i) => fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.txt'), text));
  runs.forEach(([, rc], i) => fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.rc'), String(rc)));
  fs.mkdirSync(path.join(dir, 'result.xcresult'));
  writeBundle(dir, bundle);
  for (const h of hang) fs.writeFileSync(path.join(dir, 'result.xcresult', 'fx-hang-' + h), '');
  const sh = [
    'set -u', 'here=' + JSON.stringify(TOOLS), 'work=' + JSON.stringify(dir), 'log=' + JSON.stringify(log),
    'udid=FIRST', 'old_udid=' + oldUdid, 'n=0', 'made=0', 'only=" -only-testing:KosmosUITests/AllOfThem"', 'allow=' + JSON.stringify(allow), 'SECONDS=' + seconds,
    keepFor ? 'UI_SAMPLE_FAILED_RESULT=' + JSON.stringify(path.join(dir, 'kept.xcresult')) : '',
    'run_xcodebuild() { n=$((n + 1)); echo "RUN-$n-ON-$udid ONLY:$only"; echo "ALLOW-$n:$allow"; [ -e "$work/result.xcresult" ] && echo "BUNDLE-THERE-AT-RUN-$n"; [ -f "$work/run$n.txt" ] || { echo "NO-RUN-$n-SCRIPTED"; return 99; }; cat "$work/run$n.txt" >> "$log"; return "$(cat "$work/run$n.rc")"; }',
    'make_simulator() { made=$((made + 1)); udid="NEW$made"; echo "MADE-SIMULATOR $1" >> "$work/sim.txt"; }',
    FAKE_XCRUN,
    'run_xcodebuild', 'rc=$?',
    block(),
    'echo "RUNS=$n MADE=$made RC=$rc UDID=$udid${old_udid:+ OLD=$old_udid}"', 'echo "RELAUNCHED=$relaunched"', 'echo "ONLY-AFTER:$only ALLOW-AFTER:$allow"', 'echo "RELAUNCHED-TESTS=$relaunched_tests"',
  ].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env: Object.assign({}, CLEAN_ENV, env) });
  const out = r.stdout.split('\n').filter(Boolean);
  const last = out.filter((l) => l.startsWith('RUNS='))[0] || '';
  const sim = fs.existsSync(path.join(dir, 'sim.txt')) ? fs.readFileSync(path.join(dir, 'sim.txt'), 'utf8').split('\n').filter(Boolean) : [];
  const kept = fs.readdirSync(dir).filter((f) => f.endsWith('.xcresult')).sort();
  const xc = fs.existsSync(path.join(dir, 'xc.txt')) ? fs.readFileSync(path.join(dir, 'xc.txt'), 'utf8').split('\n').filter(Boolean) : [];
  return { out, last, sim, kept, xc, err: r.stderr, status: r.status, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', tally: spawnSync('/bin/bash', [path.join(TOOLS, 'ui-sample-tally.sh'), log], { encoding: 'utf8' }).stdout };
}

const MARK = 'ui-sample: kosmos#10478 relaunch run starts here';
const A = 'A11yActionsUITests.testMessageActionsOnAnAgentsMessageOpensCopyWithoutDelete';
const B = 'AutomationUITests.testAutomationRowOpensTheNativeScreen';
const C = 'ChatDragUITests.testADragDown';
const D = 'DraftUITests.testDraft';

test('#10478: the app never launched for the only red test: a new simulator, only that test once more, said in the output', MAC_ONLY, () => {
  const r = run([[neverLaunched(A) + ok(B), 65], [ok(A), 0]]);
  assert.equal(r.err, '');
  assert.equal(r.last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', r.out.join('\n'));
  assert.ok(r.out.some((l) => /the app never launched for 1 test\(s\) \(a launch timeout, not a failed check\); running only them once more on a new simulator/.test(l)), r.out.join('\n'));
  assert.ok(r.out.includes('ui-sample:   ' + A), r.out.join('\n'));
  // Only that test runs again, by its own name; the whole list is back afterwards.
  assert.deepEqual(r.out.filter((l) => l.startsWith('RUN-')), ['RUN-1-ON-FIRST ONLY: -only-testing:KosmosUITests/AllOfThem', 'RUN-2-ON-NEW1 ONLY: -only-testing:KosmosUITests/A11yActionsUITests/testMessageActionsOnAnAgentsMessageOpensCopyWithoutDelete']);
  assert.ok(r.out.includes('ONLY-AFTER: -only-testing:KosmosUITests/AllOfThem ALLOW-AFTER:'), r.out.join('\n'));
  assert.ok(r.out.includes('RELAUNCHED-TESTS=' + A), r.out.join('\n'));
  // Review 1: the lazy arm has no per-test allowance, so the relaunch run gets --uikit's 7 minutes; --uikit's own stays.
  assert.deepEqual(r.out.filter((l) => l.startsWith('ALLOW-')), ['ALLOW-1:', 'ALLOW-2:-test-timeouts-enabled YES -default-test-execution-time-allowance 420 -maximum-test-execution-time-allowance 420']);
  const uk = run([[neverLaunched(A), 65], [ok(A), 0]], { allow: '-test-timeouts-enabled YES -default-test-execution-time-allowance 99' });
  assert.deepEqual(uk.out.filter((l) => l.startsWith('ALLOW-2')), ['ALLOW-2:-test-timeouts-enabled YES -default-test-execution-time-allowance 99']);
  // Review 1: if #9811's second try ran too, its first simulator is deleted again before the relaunch's is made.
  const both = run([[neverLaunched(A), 65], [ok(A), 0]], { oldUdid: 'ZERO' });
  assert.deepEqual(both.sim, ['XCRUN simctl shutdown ZERO', 'XCRUN simctl delete ZERO', 'XCRUN simctl shutdown FIRST', 'XCRUN simctl delete FIRST', 'MADE-SIMULATOR -relaunch']);
  // The old simulator goes before the new one is made, by name.
  assert.deepEqual(r.sim, ['XCRUN simctl shutdown FIRST', 'XCRUN simctl delete FIRST', 'MADE-SIMULATOR -relaunch']);
  assert.ok(r.out.includes('RELAUNCHED= (the app never launched for 1 test(s); they ran once more on a new simulator)'), r.out.join('\n'));
  // The result bundle is moved aside before the second run (xcodebuild refuses one that is there), and kept.
  assert.deepEqual(r.out.filter((l) => l.startsWith('BUNDLE-THERE')), ['BUNDLE-THERE-AT-RUN-1']);
  // The relaunch run's lines come after the mark, on their own line (the report reads what follows it).
  assert.ok(r.log.includes('\n' + MARK + '\n' + ok(A)), JSON.stringify(r.log.slice(-400)));
  assert.ok(block().includes('relaunch_mark="' + MARK + '"'), 'the test\'s mark is not the script\'s');
  assert.deepEqual(r.kept, ['result-launch1.xcresult']);
  assert.deepEqual(run([[neverLaunched(A), 65], [ok(A), 0]], { keepFor: true }).kept, ['kept-launch1.xcresult', 'result-launch1.xcresult']);
  // The tally counts it once, by its last result, and names it as failed once and then not.
  assert.deepEqual(r.tally.trim().split('\n'), [A + ' passed', A + ' flaky', B + ' passed']);
});

test('#10478: never a third run: a test that does not launch on the new simulator either stays red', MAC_ONLY, () => {
  const r = run([[neverLaunched(A), 65], [neverLaunched(A), 65], [ok(A), 0]]);
  assert.equal(r.last, 'RUNS=2 MADE=1 RC=65 UDID=NEW1 OLD=FIRST', r.out.join('\n'));
  assert.ok(r.tally.includes(A + ' failed'), r.tally);
});

test('#10478: a real red is never run again: any other failure line, in that test or beside it', MAC_ONLY, () => {
  const again = [ok(A) + ok(B), 0];   // what a wrong relaunch would turn the run into
  for (const [name, text] of [
    ['a failed check beside a launch failure', neverLaunched(A) + red(B, CHECK)],
    ['a launch failure, then a failed check on the retry', [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.7'), tc(A, 'started'), err(A, CHECK), tc(A, 'failed', '12.3')].join('\n') + '\n'],
    ['a UI query that timed out (not a launch)', red(A, QUERY)],
    // Review 1: a "Failed to launch" with no launch timeout can be the app crashing at launch, the app's own fault.
    ['a launch failure that is not a timeout', red(A, 'Failed to launch <XCUIApplicationImpl: 0x1 io.kosmos.app> via Xcode: The application crashed on launch.')],
    ['only a background assertion, no launch timeout', red(A, ASSERTION)],
    // Review 2: a launch timeout, then a crash at launch on the retry (the bare "Failed to launch" prefix is not enough).
    ['a launch timeout, then a crash at launch', [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.7'), tc(A, 'started'), err(A, 'Failed to launch <XCUIApplicationImpl: 0x1 io.kosmos.app> via Xcode: The application crashed on launch.'), tc(A, 'failed', '1')].join('\n') + '\n'],
    // Review 2: a try that failed with no failure line at all (a crash) beside a launch timeout.
    ['a launch timeout, then a try with no failure line', [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.7'), tc(A, 'started'), tc(A, 'failed', '1')].join('\n') + '\n'],
    // Review 2: a try stopped at its time allowance, with no result bundle that can say where it stopped (launchhang).
    ['a launch timeout and a try stopped at its allowance', neverLaunched(A) + "Test Case '-[KosmosUITests." + A.replace('.', ' ') + "]' exceeded execution time allowance of 7 minutes.\n"],
    ['a failed check only', red(B, CHECK)],
    ['a red test with no failure line at all', tc(A, 'started') + '\n' + tc(A, 'failed', '1.0') + '\n'],
  ]) {
    const r = run([[text, 65], again]);
    assert.equal(r.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', name + ': ' + r.out.join('\n'));
    assert.ok(r.sim.length === 0 && !r.out.some((l) => l.includes('once more')), name + ': ' + r.out.concat(r.sim).join('\n'));
  }
  // A clean run and a run that failed with no test red (a crash after the last test) are left as they are.
  for (const [text, rc] of [[ok(A), 0], [ok(A), 65]]) {
    const r = run([[text, rc], again]);
    assert.equal(r.last, 'RUNS=1 MADE=0 RC=' + rc + ' UDID=FIRST', r.out.join('\n'));
  }
});

test('#10478: the limits: how many tests, how late, and a value that is not a number', MAC_ONLY, () => {
  // One by default (the time sum holds for one test; every sighting had one).
  const two = run([[neverLaunched(A) + neverLaunched(B), 65], [ok(A) + ok(B), 0]]);
  assert.equal(two.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', two.out.join('\n'));
  assert.ok(two.out.includes('ui-sample: 2 tests never launched, more than 1: no new simulator for them (kosmos#10478)'), two.out.join('\n'));
  const four = neverLaunched(A) + neverLaunched(B) + neverLaunched(C) + neverLaunched(D);
  const r = run([[four, 65], [ok(A), 0]], { env: { UI_SAMPLE_RELAUNCH_MAX: '3' } });
  assert.equal(r.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', r.out.join('\n'));
  assert.ok(r.out.includes('ui-sample: 4 tests never launched, more than 3: no new simulator for them (kosmos#10478)'), r.out.join('\n'));
  // Three is within a limit of three (the control).
  const three = run([[neverLaunched(A) + neverLaunched(B) + neverLaunched(C), 65], [ok(A) + ok(B) + ok(C), 0]], { env: { UI_SAMPLE_RELAUNCH_MAX: '3' } });
  assert.equal(three.last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', three.out.join('\n'));
  // Too late in the script: no new simulator, and it says so.
  const late = run([[neverLaunched(A), 65], [ok(A), 0]], { seconds: 2700 });
  assert.equal(late.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', late.out.join('\n'));
  assert.ok(late.out.some((l) => /the app never launched for 1 test\(s\), 45 minutes in: too late for a new simulator/.test(l)), late.out.join('\n'));
  // Half a minute of room, not one second: bash's SECONDS ticks while the block runs, and 2699 was then already 2700 (6 of 150 runs red).
  assert.equal(run([[neverLaunched(A), 65], [ok(A), 0]], { seconds: 2670 }).last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST');
  // A value that is not a number means no new simulator, never an endless window.
  for (const env of [{ UI_SAMPLE_RELAUNCH_BEFORE: 'soon' }, { UI_SAMPLE_RELAUNCH_MAX: 'many' }, { UI_SAMPLE_RELAUNCH_MAX: '0' }]) {
    assert.equal(run([[neverLaunched(A), 65], [ok(A), 0]], { env }).last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', JSON.stringify(env));
  }
});

// The FAIL summary, run with the block's functions and a log, as the script reaches it.
function failSummary(logText, { retried = '', relaunched = '', relaunchedTests = '', actions = false, bundle = null, launch1 = null, noBundle = false, hangLaunch1 = [], env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uirs-'));
  const log = path.join(dir, 'xcodebuild.log');
  fs.writeFileSync(log, logText);
  fs.mkdirSync(path.join(dir, 'result.xcresult'));
  writeBundle(dir, bundle);
  writeBundle(dir, launch1, 'result-launch1.xcresult');
  for (const h of hangLaunch1) fs.writeFileSync(path.join(dir, 'result-launch1.xcresult', 'fx-hang-' + h), '');
  if (noBundle) fs.rmSync(path.join(dir, 'result.xcresult'), { recursive: true });
  const b = block();
  const fns = b.slice(b.indexOf('launch_words='), b.indexOf('relaunched=""'));
  const sh = [
    'set -u', 'here=' + JSON.stringify(TOOLS), 'work=' + JSON.stringify(dir), 'log=' + JSON.stringify(log), FAKE_XCRUN, fns,
    'tally="$("$here/ui-sample-tally.sh" "$log")"', 'ran="$(printf \'%s\\n\' "$tally" | grep -c -E \' (passed|failed|skipped)$\')"',
    'failed="$(printf \'%s\\n\' "$tally" | grep -c \' failed$\')"', 'want=$ran', 'rc=65', 'short=""',
    'retried=' + JSON.stringify(retried), 'relaunched=' + JSON.stringify(relaunched), 'relaunched_tests=' + JSON.stringify(relaunchedTests),
    summary(),
  ].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env: Object.assign({}, CLEAN_ENV, env, actions ? { GITHUB_ACTIONS: 'true' } : {}) });
  const xc = fs.existsSync(path.join(dir, 'xc.txt')) ? fs.readFileSync(path.join(dir, 'xc.txt'), 'utf8').split('\n').filter(Boolean) : [];
  return { out: r.stdout.split('\n').filter(Boolean), err: r.stderr, xc };
}

test('#10478: a test still red only because the app never launched is named as that, apart from a failed check', MAC_ONLY, () => {
  const r = failSummary(neverLaunched(A) + ok(B), { relaunched: ' (the app never launched for 1 test(s); they ran once more on a new simulator)' });
  assert.equal(r.err, '');
  assert.equal(r.out[0], 'FAIL  ui-sample: 2 of 2 ran, 1 failed (xcodebuild exited 65) (the app never launched for 1 test(s); they ran once more on a new simulator); 1 of them never launched (APP DID NOT LAUNCH, below)');
  assert.ok(r.out.includes('STILLRED ' + A) && r.out.includes('APP DID NOT LAUNCH ' + A), r.out.join('\n'));
  // On GitHub Actions it is also an error annotation of its own, which says no check of theirs failed.
  const gh = failSummary(neverLaunched(A), { actions: true });
  assert.ok(gh.out.some((l) => l.startsWith('::error title=ui-sample::the app did not launch on the simulator for ' + A + ': a launch timeout, not a failed check')), gh.out.join('\n'));
  assert.ok(!failSummary(neverLaunched(A)).out.some((l) => l.startsWith('::')), 'an annotation off GitHub Actions');
  // Beside a failed check: both are named, each as what it is.
  const mixed = failSummary(neverLaunched(A) + red(B, CHECK));
  assert.ok(mixed.out[0].endsWith('2 failed (xcodebuild exited 65); 1 of them never launched (APP DID NOT LAUNCH, below)'), mixed.out[0]);
  assert.ok(mixed.out.includes('APP DID NOT LAUNCH ' + A) && !mixed.out.includes('APP DID NOT LAUNCH ' + B), mixed.out.join('\n'));
  // The controls: a failed check, a UI query timeout and a launch failure followed by a failed check are not called that.
  for (const text of [red(B, CHECK), red(A, QUERY), [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.7'), tc(A, 'started'), err(A, CHECK), tc(A, 'failed', '1')].join('\n') + '\n']) {
    const c = failSummary(text);
    assert.ok(/ failed \(xcodebuild exited 65\)$/.test(c.out[0]) && !c.out.some((l) => l.includes('APP DID NOT LAUNCH')), c.out.join('\n'));
  }
  // A test that failed to launch once and then passed is not red, so it is not named (the FLAKY line covers it).
  const flaky = failSummary([tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.7'), tc(A, 'passed', '9.1')].join('\n') + '\n' + red(B, CHECK));
  assert.ok(!flaky.out.some((l) => l.includes('APP DID NOT LAUNCH')), flaky.out.join('\n'));
});

test('#10478: the block sits where the script needs it, and the summary lines carry it', () => {
  // After #9811's retry (so a run that never started is handled first) and before the follower is stopped, so the
  // second run's test lines reach the output too.
  const at = SCRIPT.indexOf(START), z = SCRIPT.indexOf('the second try started no test either'), stop = SCRIPT.indexOf('touch "$work/follow.stop"');
  assert.ok(z > 0 && at > z, 'the relaunch block is not after the zero-ran retry');
  assert.ok(stop > at + block().length - 1, 'the follower is stopped before the relaunch');
  assert.ok(block().includes('make_simulator "-relaunch"') && block().includes('run_xcodebuild\n    rc=$?\n'), block());
  assert.ok(/echo "PASS  ui-sample: .*\$retried\$relaunched"/.test(SCRIPT), 'the PASS line does not carry the relaunch note');
  assert.ok(/echo "FAIL  ui-sample: \$ran of \$want ran, .*\(xcodebuild exited \$rc\)\$retried\$relaunched/.test(SCRIPT), 'the FAIL line does not carry the relaunch note');
  // The workflow decides by the PASS line, so a relaunch that passes turns the job green with nothing else changed.
  const wf = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  assert.ok((wf.match(/grep -q '\^PASS {2}ui-sample:'/g) || []).length >= 2, 'the workflow no longer reads the PASS line');
});

test('#10478 review 1: after a relaunch the summary gives each test its LAST failure words, so a real failure on the new simulator is not hidden', MAC_ONLY, () => {
  const log = neverLaunched(A) + '\n' + red(A, CHECK);
  const after = failSummary(log, { relaunchedTests: A });
  assert.ok(after.out.includes(A + ': ' + CHECK), after.out.join('\n'));
  assert.ok(!after.out.some((l) => l.includes('APP DID NOT LAUNCH')), after.out.join('\n'));
  // The control: with no relaunch, each test keeps its first words, as before.
  const before = failSummary(red(B, CHECK) + red(B, 'second words'));
  assert.ok(before.out.includes(B + ': ' + CHECK) && !before.out.some((l) => l.includes('second words')), before.out.join('\n'));
});

test('#10478 review 1: a test that passed only on the new simulator is named RELAUNCHED, never FLAKY', MAC_ONLY, () => {
  const a = SCRIPT.indexOf('flaky="$(printf'), b = SCRIPT.indexOf('# kosmos#8221 slice 14', a);
  assert.ok(a > 0 && b > a, 'the flaky report moved: re-anchor this test');
  const go = (logText, relaunchedTests) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uirf-'));
    const log = path.join(dir, 'xcodebuild.log');
    fs.writeFileSync(log, logText);
    const sh = ['set -u', 'here=' + JSON.stringify(TOOLS), 'log=' + JSON.stringify(log), 'relaunched_tests=' + JSON.stringify(relaunchedTests), 'relaunch_mark=' + JSON.stringify(MARK),
      'tally="$("$here/ui-sample-tally.sh" "$log")"', SCRIPT.slice(a, b), 'flaky_report'].join('\n');
    const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env: Object.assign({}, CLEAN_ENV, { GITHUB_ACTIONS: 'true' }) });
    return r.stdout.split('\n').filter(Boolean);
  };
  const flakyB = tc(B, 'started') + '\n' + err(B, CHECK) + '\n' + tc(B, 'failed', '1') + '\n' + ok(B);
  const out = go(neverLaunched(A) + '\n' + MARK + '\n' + ok(A) + flakyB, A);
  assert.ok(out.some((l) => l.startsWith('RELAUNCHED ' + A + ': the app did not launch, then it passed on a new simulator')), out.join('\n'));
  assert.ok(!out.some((l) => l.startsWith('FLAKY ' + A)) && !out.some((l) => l.startsWith('::warning') && l.includes(A)), out.join('\n'));
  // A real flaky test beside it is still FLAKY (the control).
  assert.ok(out.some((l) => l.startsWith('FLAKY ' + B + ':')), out.join('\n'));
  // Review 3: a test that failed a real check on the new simulator and then passed on xcodebuild's retry is a real
  // flake: FLAKY, never RELAUNCHED.
  const realFlake = go(neverLaunched(A) + '\n' + MARK + '\n' + [tc(A, 'started'), err(A, CHECK), tc(A, 'failed', '3'), tc(A, 'started'), tc(A, 'passed', '3')].join('\n') + '\n', A);
  assert.ok(realFlake.some((l) => l.startsWith('FLAKY ' + A + ':')) && !realFlake.some((l) => l.startsWith('RELAUNCHED')), realFlake.join('\n'));
  // With no relaunch, the same log names A as FLAKY, as before.
  assert.ok(go(neverLaunched(A) + ok(A), '').some((l) => l.startsWith('FLAKY ' + A + ':')));
});

test('#10478 launchhang: a retry that hung inside the launch until its allowance, as in run 49083655211, gets a new simulator', MAC_ONLY, () => {
  const hung = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  for (const failedLine of [true, false]) {
    const r = run([[hungLog(A, failedLine), 65], [ok(A), 0]], { bundle: hung });
    assert.equal(r.err, '');
    assert.equal(r.last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', 'failed line ' + failedLine + ': ' + r.out.join('\n'));
    assert.ok(r.out.includes('RELAUNCHED-TESTS=' + A), r.out.join('\n'));
    // The bundle is read, never a simulator touched for it.
    assert.deepEqual(r.sim, ['XCRUN simctl shutdown FIRST', 'XCRUN simctl delete FIRST', 'MADE-SIMULATOR -relaunch']);
  }
  // The real bundle's shape in its own words: the stop is the launch's direct child, beside nothing else.
  assert.equal(run([[hungLog(A), 65], [ok(A), 0]], { bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG }], [LAUNCHED_STEP_FAIL,
    [STARTED, SETUP, { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app', childActivities: [{ title: HANG, childActivities: [{ title: '2026-12-13 10:52:30 +0000-Spindump.txt' }] }] }] }]]) }).last,
    'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST');
});

test('#10478 launchhang: a stop at the allowance is a real red unless the bundle shows it inside the launch', MAC_ONLY, () => {
  const again = [ok(A), 0];   // what a wrong relaunch would turn the run into
  // Each control meets every rule but the one it names (a launch timeout and a stop in the launch included), so it
  // fails for its own reason (launchhang review 6).
  for (const [name, bundle] of [
    ['an unreadable bundle (the folder is there, xcresulttool fails)', null],
    ['the hang came after the launch (a real hang)', bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: false }])],
    ['a failed check beside the hang', bundleFor(A, [{ words: LAUNCH }, { words: CHECK }, { words: HANG, inLaunch: true }])],
    ['a try that failed with no message', bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }, { words: '' }])],
    ['the bundle does not hold this test', bundleFor(B, [{ words: LAUNCH }, { words: HANG, inLaunch: true }])],
    ['no try stopped at the allowance in the bundle', bundleFor(A, [{ words: LAUNCH }, { words: LAUNCH }])],
    // Review 1: a later launch in the same test (several tests launch the app again): a step had already run.
    ['the stop came in a later launch, after a step', bundleFor(A, [{ words: LAUNCH }, { words: HANG }], [LAUNCHED_STEP_FAIL,
      [SETUP, STARTED, OPEN_EMPTY, { title: 'Tap "AI policies" Button' }, { title: 'Launch io.kosmos.app', childActivities: [{ title: HANG }] }]])],
    ['one stop inside the launch and one outside it', bundleFor(A, [{ words: LAUNCH }, { words: HANG }], [LAUNCHED_STEP_FAIL,
      [STARTED, SETUP, { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app', childActivities: [{ title: HANG }] }] }, { title: 'Tap "AI policies" Button', childActivities: [{ title: HANG }] }]])],
    // Launchhang review 2: the launch had got as far as waiting for the app to settle, where the app's own start can hang.
    ['the stop came while waiting for the app to idle', bundleFor(A, [{ words: LAUNCH }, { words: HANG }], [LAUNCHED_STEP_FAIL,
      [STARTED, SETUP, { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app', childActivities: [{ title: 'Wait for io.kosmos.app to idle', childActivities: [{ title: HANG }] }] }] }]])],
    // Review 2: two stops and no launch timeout anywhere: nothing says the launch itself failed.
    ['two stops in the launch and no launch timeout', bundleFor(A, [{ words: HANG, inLaunch: true }, { words: HANG, inLaunch: true }])],
    // Review 2: tries showing a stop are counted against the allowance messages: two stops in one try's launch do not
    // make up for a try that shows none.
    ['two stops in one try, none in the other', bundleFor(A, [{ words: LAUNCH }, { words: HANG }, { words: HANG }], [LAUNCHED_STEP_FAIL,
      [STARTED, SETUP, { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app', childActivities: [{ title: HANG }, { title: HANG }] }] }], [STARTED, SETUP, OPEN_EMPTY]])],
    // Review 2: the activities answer belongs to another test id (a wrong spelling in the script reads like this).
    ['the activities are for another test', (() => { const x = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]); x.activities.testIdentifier = 'Other/test()'; return x; })()],
    // Review 3: a retry that passed, so no try in the bundle was stopped at all.
    ['a launch timeout and a retry that passed', bundleFor(A, [{ words: LAUNCH }, null])],
    // Review 3: a stop in the launch, but the only launch failure is the background assertion, not the timeout.
    ['a stop beside a background-assertion failure, no timeout', bundleFor(A, [{ words: 'Failed to get background assertion for target app with pid 4242' }, { words: HANG, inLaunch: true }])],
    // Review 5: a failure message on the test itself, beside its tries, that is a failed check.
    ['a failed check on the test beside its tries', (() => { const x = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
      x.tests.testNodes[0].children[0].children[0].children[0].children.push({ nodeType: 'Failure Message', name: CHECK }); return x; })()],
    ['two tries stopped, only one of them inside the launch', bundleFor(A, [{ words: LAUNCH }, { words: HANG }, { words: HANG }], [LAUNCHED_STEP_FAIL,
      [STARTED, SETUP, { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app', childActivities: [{ title: HANG }] }] }], [STARTED, SETUP, OPEN_EMPTY]])],
  ]) {
    const r = run([[hungLog(A), 65], again], { bundle });
    assert.equal(r.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', name + ': ' + r.out.join('\n'));
    assert.ok(r.sim.length === 0 && !r.out.some((l) => l.includes('once more')), name + ': ' + r.out.concat(r.sim).join('\n'));
  }
});

test('#10478 launchhang: still red after it, the test is named APP DID NOT LAUNCH only when the bundle shows the hang in the launch', MAC_ONLY, () => {
  const named = failSummary(hungLog(A), { bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]) });
  assert.equal(named.err, '');
  assert.ok(named.out.includes('APP DID NOT LAUNCH ' + A), named.out.join('\n'));
  assert.ok(named.out[0].endsWith('; 1 of them never launched (APP DID NOT LAUNCH, below)'), named.out[0]);
  for (const bundle of [null, bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: false }])]) {
    const c = failSummary(hungLog(A), { bundle });
    assert.ok(!c.out.some((l) => l.includes('APP DID NOT LAUNCH')), c.out.join('\n'));
  }
});

test('#10478 launchhang review 1: after a relaunch, both bundles are read: a hang in the first and launch failures in the second is still APP DID NOT LAUNCH', MAC_ONLY, () => {
  const hung = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  const log = hungLog(A) + MARK + '\n' + neverLaunched(A);
  const both = failSummary(log, { relaunchedTests: A, launch1: hung, bundle: bundleFor(A, [{ words: LAUNCH }, { words: ASSERTION }]) });
  assert.ok(both.out.includes('APP DID NOT LAUNCH ' + A), both.out.join('\n'));
  // The control: a failed check on the new simulator is a real red, whatever the first bundle says.
  const real = failSummary(hungLog(A) + MARK + '\n' + red(A, CHECK), { relaunchedTests: A, launch1: hung, bundle: bundleFor(A, [{ words: CHECK }, { words: CHECK }]) });
  assert.ok(!real.out.some((l) => l.includes('APP DID NOT LAUNCH')), real.out.join('\n'));
  // Review 3: a stop in the first bundle and only background-assertion failures in both: no launch TIMEOUT anywhere.
  const BG = 'Failed to get background assertion for target app with pid 4242';
  const bg = failSummary(log, { relaunchedTests: A, launch1: bundleFor(A, [{ words: BG }, { words: HANG, inLaunch: true }]), bundle: bundleFor(A, [{ words: BG }, { words: BG }]) });
  assert.ok(!bg.out.some((l) => l.includes('APP DID NOT LAUNCH')), bg.out.join('\n'));
  // Review 7: a log with only launch failures and a failed check in the relaunch run's bundle: the bundle alone makes
  // it a real red (the log check above cannot, as it sees no other line).
  const inBundle = failSummary(log, { relaunchedTests: A, launch1: hung, bundle: bundleFor(A, [{ words: LAUNCH }, { words: CHECK }]) });
  assert.ok(!inBundle.out.some((l) => l.includes('APP DID NOT LAUNCH')), inBundle.out.join('\n'));
  // Review 7: two copies of the test in one bundle (two configurations): a failed check in the second is a real red.
  const twice = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  const suite = twice.tests.testNodes[0].children[0].children[0];
  suite.children.push(Object.assign(JSON.parse(JSON.stringify(suite.children[0])), { children: [{ nodeType: 'Repetition', name: 'First Run', result: 'Failed', children: [{ nodeType: 'Failure Message', name: CHECK }] }] }));
  assert.ok(!failSummary(hungLog(A), { bundle: twice }).out.some((l) => l.includes('APP DID NOT LAUNCH')));
  assert.ok(failSummary(hungLog(A), { bundle: hung }).out.includes('APP DID NOT LAUNCH ' + A));   // its control
  // Review 4: the relaunch run left no bundle and its log shows a failed check: a real red, not APP DID NOT LAUNCH.
  const nob = failSummary(hungLog(A) + MARK + '\n' + red(A, CHECK), { relaunchedTests: A, launch1: hung, noBundle: true });
  assert.ok(!nob.out.some((l) => l.includes('APP DID NOT LAUNCH')), nob.out.join('\n'));
  // Its control: the same with launch failures in that log is still named, from the first bundle alone.
  const nobOk = failSummary(log, { relaunchedTests: A, launch1: hung, noBundle: true });
  assert.ok(nobOk.out.includes('APP DID NOT LAUNCH ' + A), nobOk.out.join('\n'));
  // No bundle folder at all: nothing decides it, so it is a real red.
  assert.ok(!failSummary(hungLog(A), { noBundle: true }).out.some((l) => l.includes('APP DID NOT LAUNCH')));
  // Neither bundle shows a stop: not decided here (the words rule is for tests with no allowance stop).
  const none = failSummary(log, { relaunchedTests: A, launch1: bundleFor(A, [{ words: LAUNCH }, { words: LAUNCH }]), bundle: bundleFor(A, [{ words: LAUNCH }, { words: ASSERTION }]) });
  assert.ok(!none.out.some((l) => l.includes('APP DID NOT LAUNCH')), none.out.join('\n'));
});

test('#10478 launchhang review 5: a test run once, with its messages on the test itself, is read the same way', MAC_ONLY, () => {
  const one = (words) => { const x = bundleFor(A, [{ words: LAUNCH }], [[STARTED, SETUP, { title: 'Open io.kosmos.app', childActivities: [{ title: 'Launch io.kosmos.app', childActivities: [{ title: HANG }] }] }]]);
    const c = x.tests.testNodes[0].children[0].children[0].children[0]; c.children = words.map((w) => ({ nodeType: 'Failure Message', name: w })); return x; };
  const log = [tc(A, 'started'), err(A, LAUNCH), "Test Case '-[KosmosUITests." + A.replace('.', ' ') + "]' exceeded execution time allowance of 7 minutes.", tc(A, 'failed', '420.1')].join('\n') + '\n';
  assert.ok(failSummary(log, { bundle: one([LAUNCH, HANG]) }).out.includes('APP DID NOT LAUNCH ' + A));
  // Review 5: a failed node with nothing below it, beside the one try's messages, is ignored as before (no tries were
  // found, so the test itself is the try).
  const withNode = one([LAUNCH, HANG]); withNode.tests.testNodes[0].children[0].children[0].children[0].children.push({ nodeType: 'Device', name: 'iPhone', result: 'Failed', children: [] });
  assert.ok(failSummary(log, { bundle: withNode }).out.includes('APP DID NOT LAUNCH ' + A));
  // Its control: the same one try with a failed check among its messages.
  assert.ok(!failSummary(log, { bundle: one([LAUNCH, HANG, CHECK]) }).out.some((l) => l.includes('APP DID NOT LAUNCH')));
});

// kosmos#11514, the leftovers of the launchhang review.
test('#11514 item 1: after a relaunch, a try that failed there with no line is a real red, bundle or not', MAC_ONLY, () => {
  const hung = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  const crashed = [tc(A, 'started'), tc(A, 'failed', '3.2')].join('\n') + '\n';
  const stoppedTry = hungLog(A, false).split('\n').slice(3).join('\n');   // the second try of the 12-13 shape alone
  assert.ok(stoppedTry.startsWith(tc(A, 'started')) && stoppedTry.includes('exceeded execution time allowance') && !stoppedTry.includes('failed'), stoppedTry);
  for (const [name, after] of [
    ['one try that failed with no line', crashed],
    ['a launch timeout, then a try that failed with no line', [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.1'), tc(A, 'started'), tc(A, 'failed', '3.2')].join('\n') + '\n'],
    // Review 1: a try stopped at its allowance carries a line but prints no "failed"; it must not cover a crash beside it.
    ['a try stopped in the launch, then one that failed with no line', stoppedTry + crashed],
  ]) {
    const r = failSummary(hungLog(A) + MARK + '\n' + after, { relaunchedTests: A, launch1: hung, noBundle: true });
    assert.equal(r.err, '', name);
    assert.ok(!r.out.some((l) => l.includes('APP DID NOT LAUNCH')), name + ': ' + r.out.join('\n'));
  }
  // The controls: launch failures there, and the 12-13 shape there (its stopped try has only the allowance line), are
  // still named from the first bundle.
  for (const [name, after] of [['launch failures', neverLaunched(A)], ['a hang in the launch', hungLog(A, false)], ['a hang with its failed line', hungLog(A)]]) {
    const r = failSummary(hungLog(A) + MARK + '\n' + after, { relaunchedTests: A, launch1: hung, noBundle: true });
    assert.ok(r.out.includes('APP DID NOT LAUNCH ' + A), name + ': ' + r.out.join('\n'));
  }
  // Review 6: a relaunch with no allowance stop anywhere: a try killed after its launch-timeout line (no result line)
  // gives an extra line, which must not cover a crashed try beside it.
  const plainLog = neverLaunched(A) + MARK + '\n' + [tc(A, 'started'), err(A, LAUNCH)].join('\n') + '\n' + crashed;
  assert.ok(!failSummary(plainLog, { relaunchedTests: A, bundle: bundleFor(A, [{ words: LAUNCH }, { words: LAUNCH }]) }).out.some((l) => l.includes('APP DID NOT LAUNCH')));
  // Its control: launch failures after the mark, no allowance stop, are named.
  assert.ok(failSummary(neverLaunched(A) + MARK + '\n' + neverLaunched(A), { relaunchedTests: A }).out.includes('APP DID NOT LAUNCH ' + A));
  // Review 4: a relaunch bundle that says launch failure does not cover a try the log shows crashing.
  assert.ok(!failSummary(hungLog(A) + MARK + '\n' + crashed, { relaunchedTests: A, launch1: hung, bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]) })
    .out.some((l) => l.includes('APP DID NOT LAUNCH')));
  // A crashed try BEFORE the mark is not read by this rule (the first run's bundle judges it): with launch failures
  // after the mark, the test is named.
  assert.ok(failSummary(hungLog(A) + crashed + MARK + '\n' + neverLaunched(A), { relaunchedTests: A, launch1: hung, bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]) })
    .out.includes('APP DID NOT LAUNCH ' + A));
});

test('#11514 item 2: tries nested under a node between them and the test are found, and judged the same way', MAC_ONLY, () => {
  const nest = (x, loose) => { const c = x.tests.testNodes[0].children[0].children[0].children[0];
    c.children = [{ nodeType: 'Test Case Run', name: 'Run 1', result: 'Failed', children: c.children.concat(loose ? [{ nodeType: 'Failure Message', name: loose }] : []) }]; return x; };
  const hung = () => bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  assert.equal(run([[hungLog(A), 65], [ok(A), 0]], { bundle: nest(hung()) }).last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST');
  // Review 8: a launch or allowance message repeated on the node between, beside its tries, is allowed.
  for (const loose of [LAUNCH, HANG]) assert.equal(run([[hungLog(A), 65], [ok(A), 0]], { bundle: nest(hung(), loose) }).last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', loose);
  for (const [name, bundle] of [
    ['a failed check on the node between', nest(hung(), CHECK)],
    ['a failed check in a nested try', nest(bundleFor(A, [{ words: LAUNCH }, { words: CHECK }, { words: HANG, inLaunch: true }]))],
    // Review 2: a sibling run that failed with no try and no message below it (a crash).
    ['a failed run beside them with nothing below it', (() => { const x = nest(hung()); x.tests.testNodes[0].children[0].children[0].children[0].children.push({ nodeType: 'Test Case Run', name: 'Run 2', result: 'Failed', children: [] }); return x; })()],
    // Review 3: a failed run with only a launch message below it, no try: no try to read the message against.
    ['a failed run beside them holding only a launch message', (() => { const x = nest(hung()); x.tests.testNodes[0].children[0].children[0].children[0].children.push({ nodeType: 'Test Case Run', name: 'Run 2', result: 'Failed', children: [{ nodeType: 'Failure Message', name: LAUNCH }] }); return x; })()],
  ]) {
    assert.equal(run([[hungLog(A), 65], [ok(A), 0]], { bundle }).last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', name);
  }
});

test('#11514 item 3: a die the program catches itself is not an error; any other is', MAC_ONLY, () => {
  const a = SCRIPT.indexOf("perl -MJSON::PP -e '");
  const b = SCRIPT.indexOf("' \"$id\" \"$tj\" \"$aj\" \"$launch_words\"", a);
  assert.ok(a > 0 && b > a, 'the bundle program moved in ui-sample.sh: re-anchor this test');
  const prog = SCRIPT.slice(a + "perl -MJSON::PP -e '".length, b);
  const handler = '$SIG{__DIE__} = sub { exit 3 unless $^S };';
  assert.ok(prog.includes(handler), 'the die handler changed: re-read this test');
  const lw = /launch_words='([^']*)'/.exec(SCRIPT)[1];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uird-'));
  const x = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  fs.writeFileSync(path.join(dir, 't.json'), JSON.stringify(x.tests));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(x.activities));
  const go = (p) => spawnSync('perl', ['-MJSON::PP', '-e', p, A.replace('.', '/') + '()', path.join(dir, 't.json'), path.join(dir, 'a.json'), lw], { encoding: 'utf8' }).status;
  assert.equal(go(prog), 0, 'the hang in the launch, as it is');
  const caught = prog.replace(handler, handler + ' eval { die "caught\\n" };');
  assert.equal(go(caught), 0, 'a die caught in an eval');
  assert.equal(go(caught.replace(handler, '$SIG{__DIE__} = sub { exit 3 };')), 3, 'the control: the old handler turns it into 3');
  assert.equal(go(prog.replace(handler, handler + ' die "not caught\\n";')), 3, 'a die nothing catches is still 3');
});

test('#11514 item 4: an xcresulttool that hangs is stopped at its time limit, and that is a real red', MAC_ONLY, () => {
  const hung = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  for (const h of [['tests', 'activities'], ['activities']]) {   // review 4: the activities read alone hanging, too
    const t0 = Date.now();
    const r = run([[hungLog(A), 65], [ok(A), 0]], { bundle: hung, hang: h, env: { UI_SAMPLE_XCRESULT_LIMIT: '3' } });
    const took = Date.now() - t0;
    assert.equal(r.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', h + ': ' + r.out.join('\n'));
    // 15 s sits between the limit (3 s) and the fake's hang (sleep 20 in FAKE_XCRUN): keep the hang above it.
    assert.ok(took < 15000, h + ': took ' + took + ' ms: the limit did not stop it');
  }
  // Review 5: after one read runs out of time, the next red test reads nothing (one hanging read, not one per test).
  const two = bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]);
  const bt = two.tests.testNodes[0].children[0].children;
  bt.push(JSON.parse(JSON.stringify(bt[0]).split('A11yActionsUITests').join('AutomationUITests').split('testMessageActionsOnAnAgentsMessageOpensCopyWithoutDelete').join('testAutomationRowOpensTheNativeScreen')));
  const r2 = run([[hungLog(A) + hungLog(B), 65], [ok(A) + ok(B), 0]], { bundle: two, hang: ['tests'], env: { UI_SAMPLE_XCRESULT_LIMIT: '3' } });
  assert.equal(r2.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', r2.out.join('\n'));
  assert.deepEqual(r2.xc, ['XC tests'], r2.xc.join('\n'));
  // Review 7: said once, so a reader can tell the bundles were skipped.
  assert.equal(r2.out.filter((l) => l.includes('the result bundles are not read again in this run')).length, 1, r2.out.join('\n'));
  // Review 8: a hang in the first bundle's activities read stops the reads there: the relaunch bundle is not read.
  const l1 = failSummary(hungLog(A) + MARK + '\n' + neverLaunched(A), { relaunchedTests: A, launch1: bundleFor(A, [{ words: LAUNCH }, { words: LAUNCH }]),
    bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]), hangLaunch1: ['activities'], env: { UI_SAMPLE_XCRESULT_LIMIT: '2' } });
  assert.deepEqual(l1.xc, ['XC tests', 'XC activities'], l1.xc.join('\n'));
  assert.ok(!l1.out.some((l) => l.includes('APP DID NOT LAUNCH')), l1.out.join('\n'));
  // The control: the same bundles, not hanging, are both read (and named, from the stop in the relaunch bundle).
  const l1c = failSummary(hungLog(A) + MARK + '\n' + neverLaunched(A), { relaunchedTests: A, launch1: bundleFor(A, [{ words: LAUNCH }, { words: LAUNCH }]),
    bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]), env: { UI_SAMPLE_XCRESULT_LIMIT: '2' } });
  assert.deepEqual(l1c.xc, ['XC tests', 'XC activities', 'XC tests', 'XC activities'], l1c.xc.join('\n'));
  // The control: the same bundle, not hanging, is read and relaunched under the same limit.
  assert.equal(run([[hungLog(A), 65], [ok(A), 0]], { bundle: hung, env: { UI_SAMPLE_XCRESULT_LIMIT: '3' } }).last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST');
});

test('#11523: before any relaunch, the first run is read try by try too: an extra line from a killed try does not cover a crash', MAC_ONLY, () => {
  const killed = [tc(A, 'started'), err(A, LAUNCH)].join('\n') + '\n';   // killed after its launch-timeout line (#11064): no result line
  const crashed = [tc(A, 'started'), tc(A, 'failed', '3.2')].join('\n') + '\n';
  const launchFailed = [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.1')].join('\n') + '\n';
  // One line, one failed try: equal totals, which is what the old check compared, yet the failed try carried no line.
  const r = run([[killed + crashed, 65], [ok(A), 0]]);
  assert.equal(r.err, '');
  assert.equal(r.last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST', r.out.join('\n'));
  assert.deepEqual(r.sim, []);
  assert.ok(r.out.includes('ui-sample: ' + A + ': a try failed with no error line, so it is a real red and is not run again (kosmos#11523)'), r.out.join('\n'));
  // The same in the summary: not named APP DID NOT LAUNCH.
  assert.ok(!failSummary(killed + crashed).out.some((l) => l.includes('APP DID NOT LAUNCH')));
  // Controls: the killed try beside a try that failed WITH its launch line is still a launch failure, and relaunched,
  // and named so in the summary when it stays red.
  const c = run([[killed + launchFailed, 65], [ok(A), 0]]);
  assert.equal(c.last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', c.out.join('\n'));
  assert.ok(!c.out.some((l) => l.includes('a try failed with no error line')), c.out.join('\n'));
  assert.ok(failSummary(killed + launchFailed).out.includes('APP DID NOT LAUNCH ' + A));
  // A second failed line with no started line between is a try of its own, so one error line cannot cover two failures.
  const noStarts = [err(A, LAUNCH), tc(A, 'failed', '65.1'), tc(A, 'failed', '3.2')].join('\n') + '\n';
  assert.equal(run([[noStarts, 65], [ok(A), 0]]).last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST');
  // The read does not depend on which comes first in a try: an error line printed after its own failed line still counts.
  const lineAfter = [tc(A, 'started'), tc(A, 'failed', '65.1'), err(A, LAUNCH)].join('\n') + '\n';
  assert.equal(run([[lineAfter, 65], [ok(A), 0]]).last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST');
  // With no started lines, a crash's failed line, then a launch line and a failed line, still holds a failed try with no
  // line of its own after the second failed line ends the first: not run again.
  const crashThenLaunch = [tc(A, 'failed', '3.2'), err(A, LAUNCH), tc(A, 'failed', '65.1')].join('\n') + '\n';
  assert.equal(run([[crashThenLaunch, 65], [ok(A), 0]]).last, 'RUNS=1 MADE=0 RC=65 UDID=FIRST');
  // Review 2: with no started lines, a launch timeout and then xcodebuild's retry's background-assertion line are two
  // tries that each carried a line: relaunched.
  const noStartsBoth = [err(A, LAUNCH), tc(A, 'failed', '65.1'), err(A, ASSERTION), tc(A, 'failed', '5.2')].join('\n') + '\n';
  assert.equal(run([[noStartsBoth, 65], [ok(A), 0]]).last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST');
  // Its control: a stop at the allowance followed by its own failed line is ONE try (the 12-13 shape).
  const stopThenFailed = [tc(A, 'started'), err(A, LAUNCH), tc(A, 'failed', '65.8'), tc(A, 'started'), tc(A, 'exceeded execution time allowance'), tc(A, 'failed', '420.1')].join('\n') + '\n';
  assert.ok(failSummary(stopThenFailed, { bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]) }).out.includes('APP DID NOT LAUNCH ' + A));
  // The same with no started lines: the allowance line ends a try that already failed and carried a line, as an error line does.
  const stopThenFailedNoStarts = [err(A, LAUNCH), tc(A, 'failed', '65.8'), tc(A, 'exceeded execution time allowance'), tc(A, 'failed', '420.1')].join('\n') + '\n';
  assert.ok(failSummary(stopThenFailedNoStarts, { bundle: bundleFor(A, [{ words: LAUNCH }, { words: HANG, inLaunch: true }]) }).out.includes('APP DID NOT LAUNCH ' + A));
});

// kosmos#11855: with_limit's watcher used to trap TERM around `sleep "$s" & wait`. A TERM that came just before the wait
// began ran its trap only when the sleep ended, so a command that answered at once waited out the whole limit: 4 runs
// in 1500 under /bin/bash 3.2, and one probe of this file hung to the harness's 30 s kill. The function is lifted out
// of the script and run as it is.
function withLimitFn() {
  const a = SCRIPT.indexOf('with_limit() {');
  const b = SCRIPT.indexOf('\n}\n', a);
  assert.ok(a > 0 && b > a, 'with_limit moved in ui-sample.sh: re-anchor this test');
  return SCRIPT.slice(a, b + 3);
}
test('#11855: with_limit never outlives a quick command, still stops a slow one (a limit of 08 too), and keeps its status', { ...MAC_ONLY, timeout: 240000 }, () => {
  const fn = withLimitFn();
  const code = fn.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '')).join('\n');   // its comments may name the old shape
  assert.ok(!/\btrap\b/.test(code), 'with_limit traps a signal again: a trapped TERM before its wait runs only when the sleep ends (kosmos#11855)');
  const sh = fn + `
slow=0
for i in $(seq 1 400); do t0=$SECONDS; with_limit 5 true; [ $((SECONDS - t0)) -ge 3 ] && slow=$((slow + 1)); done
t0=$SECONDS; with_limit 2 sleep 30 2>/dev/null; rc=$?; took=$((SECONDS - t0))
with_limit 5 sh -c 'exit 3'; kept=$?
t0=$SECONDS; with_limit 08 sleep 30 2>/dev/null; zrc=$?; ztook=$((SECONDS - t0))
echo "SLOW=$slow RC=$rc TOOK=$took KEPT=$kept ZRC=$zrc ZTOOK=$ztook"
`;
  const r = spawnSync('/bin/bash', ['-c', sh], { env: CLEAN_ENV, encoding: 'utf8', timeout: 200000 });
  const last = String(r.stdout || '').trim().split('\n').pop();
  const m = /^SLOW=(\d+) RC=(\d+) TOOK=(\d+) KEPT=(\d+) ZRC=(\d+) ZTOOK=(\d+)$/.exec(last || '');
  assert.ok(m, 'no result line: ' + JSON.stringify({ out: r.stdout, err: r.stderr, status: r.status, signal: r.signal }));
  assert.equal(m[1], '0', 'a quick command waited out the limit');
  assert.ok(Number(m[2]) >= 128, 'the limit gave status ' + m[2] + ', not 128 or more');
  assert.ok(Number(m[3]) >= 1 && Number(m[3]) <= 4, 'a 2 s limit stopped the slow command after ' + m[3] + ' s');
  assert.equal(m[4], '3', 'the command\'s own status was not kept');
  // A limit written with a leading zero is still a limit in seconds (08 is not an octal error).
  assert.ok(Number(m[5]) >= 128 && Number(m[6]) >= 7 && Number(m[6]) <= 10, 'a limit of 08 gave status ' + m[5] + ' after ' + m[6] + ' s');
});
