'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9811: on 2026-12-03 an iPhone UI job on a hosted Mac ended "0 of 44 ran (xcodebuild exited 70)": xcodebuild gave
 * up before any test started, and the job was red for a PR whose tests never ran. ios/tools/ui-sample.sh now gives such a
 * run a new simulator and ONE more try. This lifts that block out of the script and runs it, as bash, with a scripted
 * xcodebuild: it tries again only when no test case started and nothing failed to build, and never more than once. A
 * test that failed, a test that only started, a failed build and a clean exit all stand as they are. */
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

const SCRIPT = fs.readFileSync(path.join(__dirname, 'ios', 'tools', 'ui-sample.sh'), 'utf8');
const START = '# kosmos#9811: xcodebuild can give up before ANY test starts';
const END = 'echo "ui-sample: the second try started no test either (xcodebuild exited $rc)"\n  fi\nfi\n';
function block() {
  const a = SCRIPT.indexOf(START);
  const b = SCRIPT.indexOf(END, a);
  assert.ok(a > 0 && b > a, 'the zero-ran retry moved in ui-sample.sh: re-anchor this test');
  return SCRIPT.slice(a, b + END.length);
}

const started = (c, t) => "Test Case '-[KosmosUITests." + c + ' ' + t + "]' started.";
const passed = (c, t) => "Test Case '-[KosmosUITests." + c + ' ' + t + "]' passed (12.3 seconds).";
const failed = (c, t) => "Test Case '-[KosmosUITests." + c + ' ' + t + "]' failed (12.3 seconds).";

// Each run is [what xcodebuild writes to the log, its exit code]. The first has already happened when the block starts,
// as in the script (run_xcodebuild; rc=$?; then the block), so it is written before the block; the rest are what
// run_xcodebuild does when the block calls it. Simulator calls are counted, never made.
function run(runs, { before = '', simFails = false, keepFor = false, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uiz-'));
  const log = path.join(dir, 'xcodebuild.log');
  runs.forEach(([text], i) => fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.txt'), text));
  runs.forEach(([, rc], i) => fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.rc'), String(rc)));
  fs.mkdirSync(path.join(dir, 'result.xcresult'));
  const sh = [
    'set -u', 'work=' + JSON.stringify(dir), 'log=' + JSON.stringify(log), 'udid=FIRST', 'old_udid=', 'n=0', 'made=0',
    before, keepFor ? 'UI_SAMPLE_FAILED_RESULT=' + JSON.stringify(path.join(dir, 'kept.xcresult')) : '',
    // The result bundle's presence at the start of each run: xcodebuild refuses one that is already there.
    'trap \'echo "AT-EXIT RUNS=$n"\' EXIT',
    'run_xcodebuild() { n=$((n + 1)); echo "RUN-$n-ON-$udid"; [ -e "$work/result.xcresult" ] && echo "BUNDLE-THERE-AT-RUN-$n"; [ -f "$work/run$n.txt" ] || { echo "NO-RUN-$n-SCRIPTED"; return 99; }; cat "$work/run$n.txt" >> "$log"; return "$(cat "$work/run$n.rc")"; }',
    // Both write to one file, in order (the script sends xcrun's own output nowhere).
    'make_simulator() { made=$((made + 1)); udid="NEW$made"; echo "MADE-SIMULATOR $1" >> "$work/sim.txt";' + (simFails ? ' echo "FAIL  ui-sample: the simulator did not boot" >&2; exit 1;' : '') + ' }',
    'xcrun() { echo "XCRUN $*" >> "$work/sim.txt"; }',
    'run_xcodebuild', 'rc=$?',
    block(),
    'echo "RUNS=$n MADE=$made RC=$rc UDID=$udid${old_udid:+ OLD=$old_udid}"', 'echo "RETRIED=$retried"',
  ].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env: Object.assign({}, CLEAN_ENV, env) });
  const out = r.stdout.split('\n').filter(Boolean);
  const last = out.filter((l) => l.startsWith('RUNS='))[0] || '';
  const sim = fs.existsSync(path.join(dir, 'sim.txt')) ? fs.readFileSync(path.join(dir, 'sim.txt'), 'utf8').split('\n').filter(Boolean) : [];
  const kept = fs.readdirSync(dir).filter((f) => f.endsWith('.xcresult')).sort();
  return { out, last, sim, kept, err: r.stderr, status: r.status, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}
// Invented lines: the 12-03 job printed only its summary, and xcodebuild's own log went with the runner. The retry now
// prints the log's last lines when it fires, so the next real one can replace these.
const NOISE = 'Testing started\nxcodebuild: error: Failed to begin testing on the destination.\n';

test('#9811: xcodebuild gave up before any test started: a new simulator and one more try, said in the output', MAC_ONLY, () => {
  const r = run([[NOISE, 70], [started('ConnUITests', 'testOne') + '\n' + passed('ConnUITests', 'testOne') + '\n', 0]]);
  assert.equal(r.err, '');
  assert.equal(r.last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', r.out.join('\n'));
  assert.ok(r.out.some((l) => /xcodebuild exited 70 before any test started; trying once more on a new simulator/.test(l)), r.out.join('\n'));
  // The first run's last lines are shown, so the job's output says what xcodebuild said before it gave up.
  assert.ok(r.out.some((l) => l.includes('Failed to begin testing on the destination')), r.out.join('\n'));
  // The old simulator is shut down and deleted before the new one is made, and it is the old one by name.
  assert.deepEqual(r.sim, ['XCRUN simctl shutdown FIRST', 'XCRUN simctl delete FIRST', 'MADE-SIMULATOR -again']);
  // What the PASS or FAIL line then adds, and nothing when there was no second try.
  assert.ok(r.out.includes('RETRIED= (on a second try, a new simulator: xcodebuild exited 70 before any test started the first time)'), r.out.join('\n'));
  assert.ok(run([[passed('ConnUITests', 'testOne') + '\n', 0]]).out.includes('RETRIED='));
  // The second run starts on its own line, even if the first died mid-line.
  const cut = run([['Testing star', 70], [passed('ConnUITests', 'testOne') + '\n', 0]]);
  assert.ok(cut.log.includes('Testing star\n' + passed('ConnUITests', 'testOne')), JSON.stringify(cut.log));
  // The second run is on the new simulator, not the deleted one.
  assert.deepEqual(r.out.filter((l) => l.startsWith('RUN-')), ['RUN-1-ON-FIRST', 'RUN-2-ON-NEW1']);
  // The first run's result bundle is gone before the second run (xcodebuild refuses a bundle that is already there).
  assert.deepEqual(r.out.filter((l) => l.startsWith('BUNDLE-THERE')), ['BUNDLE-THERE-AT-RUN-1']);
  // Both runs are in the one log, the first kept: the follower counts its lines.
  assert.ok(r.log.startsWith(NOISE) && r.log.includes(passed('ConnUITests', 'testOne')));
  // The first try's result is moved aside, not deleted: it is the only record of why xcodebuild gave up.
  assert.deepEqual(r.kept, ['result-try1.xcresult']);
  const k = run([[NOISE, 70], [passed('ConnUITests', 'testOne') + '\n', 0]], { keepFor: true });
  assert.deepEqual(k.kept, ['kept-try1.xcresult', 'result-try1.xcresult'], k.out.join('\n'));
});

test('#9811: never a third run: a second try that starts no test either is the failure it was', MAC_ONLY, () => {
  const r = run([[NOISE, 70], [NOISE, 70], [passed('ConnUITests', 'testOne') + '\n', 0]]);
  assert.equal(r.last, 'RUNS=2 MADE=1 RC=70 UDID=NEW1 OLD=FIRST', r.out.join('\n'));
  assert.ok(r.out.includes('ui-sample: the second try started no test either (xcodebuild exited 70)'), r.out.join('\n'));
});

test('#9811: a real red is never tried away: a failed test, a test that only started, a failed build', MAC_ONLY, () => {
  const again = [passed('ConnUITests', 'testOne') + '\n', 0];   // what a wrong retry would turn the run into
  for (const [name, text, rc] of [
    ['a test failed', started('ConnUITests', 'testOne') + '\n' + failed('ConnUITests', 'testOne') + '\n', 65],
    ['a test started and xcodebuild died under it', NOISE + started('ConnUITests', 'testOne') + '\n', 70],
    ['a test was skipped and then xcodebuild exited 70', "Test Case '-[KosmosUITests.ConnUITests testOne]' skipped (0.1 seconds).\n" + NOISE, 70],
    ['a test passed and then xcodebuild exited 70', passed('ConnUITests', 'testOne') + '\n' + NOISE, 70],
    // Exit 70 on each of these too, so it is the log's words that hold the retry back, not only the exit code.
    ['the test build failed', 'error: cannot find type\n** TEST BUILD FAILED **\n', 70],
    ['the build failed', 'error: cannot find type\n** BUILD FAILED **\n', 70],
    ['xcodebuild test could not build', 'Testing failed:\n\tCannot find x in scope\n\tTesting cancelled because the build failed.\n\n** TEST FAILED **\n', 70],
    // Any exit but the measured one stands, with no test started: 65 is a failed build or a test bundle that would not load.
    ['exit 65 with no test started', 'Testing failed:\n** TEST FAILED **\n', 65],
    ['exit 1 with no test started', NOISE, 1],
  ]) {
    const r = run([[text, rc], again]);
    assert.equal(r.last, 'RUNS=1 MADE=0 RC=' + rc + ' UDID=FIRST', name + ': ' + r.out.join('\n'));
    assert.ok(r.sim.length === 0 && !r.out.some((l) => l.includes('trying once more')), name + ': ' + r.out.concat(r.sim).join('\n'));
  }
});

test('#9811: a clean exit is left alone, even with no test in the log', MAC_ONLY, () => {
  const r = run([['Testing started\n', 0], [passed('ConnUITests', 'testOne') + '\n', 0]]);
  assert.equal(r.last, 'RUNS=1 MADE=0 RC=0 UDID=FIRST', r.out.join('\n'));
});

test('#9811: on CI the second try is also a warning on the run, and the cut-off can be moved', MAC_ONLY, () => {
  const again = [passed('ConnUITests', 'testOne') + '\n', 0];
  const ci = run([[NOISE, 70], again], { env: { GITHUB_ACTIONS: 'true' } });
  assert.ok(ci.out.includes('::warning title=ui-sample::xcodebuild exited 70 before any test started; trying once more on a new simulator'), ci.out.join('\n'));
  // Control: by hand there is no such line.
  assert.ok(!run([[NOISE, 70], again]).out.some((l) => l.startsWith('::warning')));
  // A cut-off that is not a number means no second try.
  const bad = run([[NOISE, 70], again], { env: { UI_SAMPLE_RETRY_BEFORE: 'soon' } });
  assert.equal(bad.last, 'RUNS=1 MADE=0 RC=70 UDID=FIRST', bad.out.join('\n'));
  const moved = run([[NOISE, 70], again], { before: 'SECONDS=300', env: { UI_SAMPLE_RETRY_BEFORE: '200' } });
  assert.equal(moved.last, 'RUNS=1 MADE=0 RC=70 UDID=FIRST', moved.out.join('\n'));
});

test('#9811: the real cleanup deletes both simulators', MAC_ONLY, () => {
  const a = SCRIPT.indexOf('cleanup() {'), b = SCRIPT.indexOf('\n}\n', a);
  assert.ok(a > 0 && b > a, 'cleanup moved in ui-sample.sh: re-anchor this test');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uic-'));
  // The calls are written to a file: cleanup sends xcrun's own output nowhere.
  const go = (old) => {
    const calls = path.join(dir, 'calls' + old + '.txt');
    spawnSync('/bin/bash', ['-c', [
      'set -u', 'work=' + JSON.stringify(path.join(dir, 'w' + old)), 'mkdir -p "$work"', 'keep=0', 'follower=', 'udid=SECOND', 'old_udid=' + old,
      'xcrun() { echo "XCRUN $*" >> ' + JSON.stringify(calls) + '; }', SCRIPT.slice(a, b + 3), 'cleanup',
    ].join('\n')], { encoding: 'utf8', timeout: 30000, env: CLEAN_ENV });
    return fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter(Boolean) : [];
  };
  assert.deepEqual(go('FIRST'), ['XCRUN simctl shutdown FIRST', 'XCRUN simctl delete FIRST', 'XCRUN simctl shutdown SECOND', 'XCRUN simctl delete SECOND']);
  // Control: with no second simulator made, only the one.
  assert.deepEqual(go(''), ['XCRUN simctl shutdown SECOND', 'XCRUN simctl delete SECOND']);
});

test('#9811: too late in the job there is no second try, and the output says so', MAC_ONLY, () => {
  const again = [passed('ConnUITests', 'testOne') + '\n', 0];
  const late = run([[NOISE, 70], again], { before: 'SECONDS=600' });
  assert.equal(late.last, 'RUNS=1 MADE=0 RC=70 UDID=FIRST', late.out.join('\n'));
  assert.ok(late.out.some((l) => /10 minutes in: too late for a second try/.test(l)) && late.sim.length === 0, late.out.join('\n'));
  // Control: well inside the window it tries again (600 itself is the first second that is too late).
  // kosmos#10739: the time the warm-up took is left out, so it cannot take the second try away.
  assert.equal(run([[NOISE, 70], again], { before: 'SECONDS=900; warm_spent=400' }).last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', 'the warm-up\'s time was counted');
  assert.equal(run([[NOISE, 70], again], { before: 'SECONDS=1000; warm_spent=400' }).last, 'RUNS=1 MADE=0 RC=70 UDID=FIRST', 'control: past the limit without it');
  const early = run([[NOISE, 70], again], { before: 'SECONDS=300' });
  assert.equal(early.last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1 OLD=FIRST', early.out.join('\n'));
});

test('#9811: a new simulator that cannot be made ends the run red, with no second xcodebuild', MAC_ONLY, () => {
  const r = run([[NOISE, 70], [passed('ConnUITests', 'testOne') + '\n', 0]], { simFails: true, keepFor: true });
  assert.equal(r.status, 1);
  assert.ok(r.out.includes('AT-EXIT RUNS=1') && r.last === '', r.out.join('\n'));
  // The first try's result was already copied out for CI: it is the only record once the new simulator cannot be made.
  assert.deepEqual(r.kept, ['kept-try1.xcresult', 'result-try1.xcresult']);
});

test('#9811: the real make_simulator: the second simulator has its own name, and a failure says which try it was', MAC_ONLY, () => {
  // kosmos#10739: new_simulator does the work and returns 1 when it cannot; make_simulator is the same, ending the script.
  const LAST = 'make_simulator() { new_simulator "$@" || exit 1; }\n';
  const a = SCRIPT.indexOf('new_simulator() {'), b = SCRIPT.indexOf(LAST, a);
  assert.ok(a > 0 && b > a, 'make_simulator moved in ui-sample.sh: re-anchor this test');
  const fn = SCRIPT.slice(a, b + LAST.length);
  const go = (fail, secondOnly = false, calls = ['make_simulator', 'first=$udid', 'make_simulator "-again"', 'echo "FIRST=$first SECOND=$udid"']) => spawnSync('/bin/bash', ['-c', [
    'set -u', 'dtype=com.apple.CoreSimulator.SimDeviceType.iPhone-17e', 'runtime=com.apple.CoreSimulator.SimRuntime.iOS-26-5',
    // create prints the new simulator's id (its name, here); boot can be made to fail.
    'xcrun() { echo "XCRUN $*" >&2; case "$2" in create) echo "ID-OF-$3";; boot) ' + (fail === 'boot' ? (secondOnly ? 'case "$3" in *-again) return 1;; esac' : 'return 1') : 'return 0') + ';; esac; ' + (fail === 'create' ? '[ "$2" != create ]' : 'true') + '; }',
    fn, ...calls,
  ].join('\n')], { encoding: 'utf8', timeout: 30000, env: CLEAN_ENV });
  const ok = go('');
  const m = /^FIRST=ID-OF-(kosmos-ui-sample-\d+) SECOND=ID-OF-(kosmos-ui-sample-\d+-again)$/m.exec(ok.stdout);
  assert.ok(m && m[2] === m[1] + '-again', ok.stdout + ok.stderr);
  assert.ok(ok.stderr.includes('XCRUN simctl bootstatus ID-OF-' + m[2] + ' -b'), ok.stderr);
  // A failure on the first call names no try (stops there); the wording for the second is checked on the source.
  const noBoot = go('boot');
  assert.equal(noBoot.status, 1);
  assert.ok(/FAIL {2}ui-sample: the simulator did not boot\n/.test(noBoot.stderr) && !noBoot.stdout.includes('FIRST='), noBoot.stderr);
  // The real function, failing on the second simulator only: the line says which try it was.
  const noBoot2 = go('boot', true);
  assert.equal(noBoot2.status, 1);
  assert.ok(/FAIL {2}ui-sample: the simulator did not boot \(for the second try\)\n/.test(noBoot2.stderr) && !noBoot2.stdout.includes('FIRST='), noBoot2.stderr);
  const noMake = go('create');
  assert.equal(noMake.status, 1);
  assert.ok(/simulator could be made on .*iOS-26-5\n/.test(noMake.stderr), noMake.stderr);
  // kosmos#10739: the one that returns leaves the script running, with the id of a simulator that would not boot to delete.
  const softly = ['new_simulator "-warm" 2>/dev/null || echo "STILL-HERE ID=$udid"'];
  assert.match(go('boot', false, softly).stdout, /^STILL-HERE ID=ID-OF-kosmos-ui-sample-\d+-warm$/m);
  assert.match(go('create', false, softly).stdout, /^STILL-HERE ID=/m);
  assert.equal((fn.match(/\$\{1:\+ \(for the second try\)\}/g) || []).length, 2, fn);
});

test('#9811: the block sits where the script needs it', () => {
  // Straight after the first run, and before the follower is stopped, so the second run's test lines reach the output too.
  const at = SCRIPT.indexOf(START), run1 = SCRIPT.lastIndexOf('run_xcodebuild\nrc=$?\n', at), stop = SCRIPT.indexOf('touch "$work/follow.stop"');
  assert.ok(run1 > 0 && SCRIPT.slice(run1 + 'run_xcodebuild\nrc=$?\n'.length, at).trim() === '', 'the retry block does not follow the first run');
  assert.ok(stop > at + block().length - 1, 'the follower is stopped before the retry');
  // Both ways of running the tests append to the log: a second run that cut the log short would lose the follower's place.
  // The first simulator is deleted again at the end, in case its delete failed when the second was made.
  assert.ok(/\[ -n "\$old_udid" \] && \{ xcrun simctl shutdown "\$old_udid" .*xcrun simctl delete "\$old_udid"/.test(SCRIPT), 'cleanup does not delete the first simulator again');
  const fn = SCRIPT.slice(SCRIPT.indexOf('run_xcodebuild() {'), run1);
  assert.equal((fn.match(/>> "\$log" 2>&1 \)/g) || []).length, 2, fn);
  assert.ok(!/[^>]> "\$log"/.test(fn), 'a run still overwrites the log');
  // The first simulator and the retry's are made by the same function.
  assert.ok(/\nmake_simulator\n/.test(SCRIPT) && block().includes('make_simulator "-again"'));
  // A pass after a second try says so on the PASS line itself.
  // kosmos#10478's relaunch note may follow it.
  assert.ok(/echo "PASS  ui-sample: .*\$note\$retried(\$relaunched)?"/.test(SCRIPT), 'the PASS line does not carry the retry note');
  assert.ok(/echo "FAIL  ui-sample: \$ran of \$want ran, .*\(xcodebuild exited \$rc\)\$retried/.test(SCRIPT), 'the FAIL line does not carry the retry note');
});
