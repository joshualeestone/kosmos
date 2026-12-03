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

const SCRIPT = fs.readFileSync(path.join(__dirname, 'ios', 'tools', 'ui-sample.sh'), 'utf8');
const START = '# kosmos#9811: xcodebuild can give up before ANY test starts';
const END = 'echo "ui-sample: the second try started no test either (xcodebuild exited $rc)"\nfi\n';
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
function run(runs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uiz-'));
  const log = path.join(dir, 'xcodebuild.log');
  runs.forEach(([text], i) => fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.txt'), text));
  runs.forEach(([, rc], i) => fs.writeFileSync(path.join(dir, 'run' + (i + 1) + '.rc'), String(rc)));
  fs.mkdirSync(path.join(dir, 'result.xcresult'));
  const sh = [
    'work=' + JSON.stringify(dir), 'log=' + JSON.stringify(log), 'udid=FIRST', 'n=0', 'made=0',
    // The result bundle's presence at the start of each run: xcodebuild refuses one that is already there.
    'run_xcodebuild() { n=$((n + 1)); [ -e "$work/result.xcresult" ] && echo "BUNDLE-THERE-AT-RUN-$n"; [ -f "$work/run$n.txt" ] || { echo "NO-RUN-$n-SCRIPTED"; return 99; }; cat "$work/run$n.txt" >> "$log"; return "$(cat "$work/run$n.rc")"; }',
    // Both write to one file, in order (the script sends xcrun's own output nowhere).
    'make_simulator() { made=$((made + 1)); udid="NEW$made"; echo "MADE-SIMULATOR $1" >> "$work/sim.txt"; }',
    'xcrun() { echo "XCRUN $*" >> "$work/sim.txt"; }',
    'run_xcodebuild', 'rc=$?',
    block(),
    'echo "RUNS=$n MADE=$made RC=$rc UDID=$udid"',
  ].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000 });
  const out = r.stdout.split('\n').filter(Boolean);
  const last = out[out.length - 1] || '';
  const sim = fs.existsSync(path.join(dir, 'sim.txt')) ? fs.readFileSync(path.join(dir, 'sim.txt'), 'utf8').split('\n').filter(Boolean) : [];
  return { out, last, sim, err: r.stderr, status: r.status, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}
const NOISE = 'Testing started\nxcodebuild: error: Failed to begin testing on the destination.\n';

test('#9811: xcodebuild gave up before any test started: a new simulator and one more try, said in the output', MAC_ONLY, () => {
  const r = run([[NOISE, 70], [started('ConnUITests', 'testOne') + '\n' + passed('ConnUITests', 'testOne') + '\n', 0]]);
  assert.equal(r.err, '');
  assert.equal(r.last, 'RUNS=2 MADE=1 RC=0 UDID=NEW1', r.out.join('\n'));
  assert.ok(r.out.some((l) => /xcodebuild exited 70 before any test started; trying once more on a new simulator/.test(l)), r.out.join('\n'));
  // The first run's last lines are shown, so the job's output says what xcodebuild said before it gave up.
  assert.ok(r.out.some((l) => l.includes('Failed to begin testing on the destination')), r.out.join('\n'));
  // The old simulator is shut down and deleted before the new one is made, and it is the old one by name.
  assert.deepEqual(r.sim, ['XCRUN simctl shutdown FIRST', 'XCRUN simctl delete FIRST', 'MADE-SIMULATOR -again']);
  // The first run's result bundle is gone before the second run (xcodebuild refuses a bundle that is already there).
  assert.deepEqual(r.out.filter((l) => l.startsWith('BUNDLE-THERE')), ['BUNDLE-THERE-AT-RUN-1']);
  // Both runs are in the one log, the first kept: the follower counts its lines.
  assert.ok(r.log.startsWith(NOISE) && r.log.includes(passed('ConnUITests', 'testOne')));
});

test('#9811: never a third run: a second try that starts no test either is the failure it was', MAC_ONLY, () => {
  const r = run([[NOISE, 70], [NOISE, 70], [passed('ConnUITests', 'testOne') + '\n', 0]]);
  assert.equal(r.last, 'RUNS=2 MADE=1 RC=70 UDID=NEW1', r.out.join('\n'));
  assert.ok(r.out.includes('ui-sample: the second try started no test either (xcodebuild exited 70)'), r.out.join('\n'));
});

test('#9811: a real red is never tried away: a failed test, a test that only started, a failed build', MAC_ONLY, () => {
  const again = [passed('ConnUITests', 'testOne') + '\n', 0];   // what a wrong retry would turn the run into
  for (const [name, text, rc] of [
    ['a test failed', started('ConnUITests', 'testOne') + '\n' + failed('ConnUITests', 'testOne') + '\n', 65],
    ['a test started and xcodebuild died under it', NOISE + started('ConnUITests', 'testOne') + '\n', 70],
    ['a test passed and then xcodebuild exited 70', passed('ConnUITests', 'testOne') + '\n' + NOISE, 70],
    ['the test build failed', 'error: cannot find type\n** TEST BUILD FAILED **\n', 65],
    ['the build failed', 'error: cannot find type\n** BUILD FAILED **\n', 65],
  ]) {
    const r = run([[text, rc], again]);
    assert.equal(r.last, 'RUNS=1 MADE=0 RC=' + rc + ' UDID=FIRST', name + ': ' + r.out.join('\n'));
    assert.ok(r.sim.length === 0 && !r.out.some((l) => l.includes('trying once more')), name + ': ' + r.out.concat(r.sim).join('\n'));
  }
});

test('#9811: a clean exit is left alone, even with no test in the log (the count below it fails that run)', MAC_ONLY, () => {
  const r = run([['Testing started\n', 0], [passed('ConnUITests', 'testOne') + '\n', 0]]);
  assert.equal(r.last, 'RUNS=1 MADE=0 RC=0 UDID=FIRST', r.out.join('\n'));
});

test('#9811: the block sits where the script needs it', () => {
  // Straight after the first run, and before the follower is stopped, so the second run's test lines reach the output too.
  const at = SCRIPT.indexOf(START), run1 = SCRIPT.lastIndexOf('run_xcodebuild\nrc=$?\n', at), stop = SCRIPT.indexOf('touch "$work/follow.stop"');
  assert.ok(run1 > 0 && SCRIPT.slice(run1 + 'run_xcodebuild\nrc=$?\n'.length, at).trim() === '', 'the retry block does not follow the first run');
  assert.ok(stop > at + block().length - 1, 'the follower is stopped before the retry');
  // Both ways of running the tests append to the log: a second run that cut the log short would lose the follower's place.
  const fn = SCRIPT.slice(SCRIPT.indexOf('run_xcodebuild() {'), run1);
  assert.equal((fn.match(/>> "\$log" 2>&1 \)/g) || []).length, 2, fn);
  assert.ok(!/[^>]> "\$log"/.test(fn), 'a run still overwrites the log');
  // The first simulator and the retry's are made by the same function.
  assert.ok(/\nmake_simulator\n/.test(SCRIPT) && block().includes('make_simulator "-again"'));
});
