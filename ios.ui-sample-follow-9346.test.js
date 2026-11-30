'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9346: ios/tools/ui-sample.sh copies each UI test case's start and end to the job's output as it happens, so a
 * job cancelled at its time limit (a hang) still names the test that was running. This lifts the follower out of the
 * script (from its kosmos#9346 comment to `follower=$!`) and runs it, as bash, on a log that grows while it watches:
 * every case line once and in order, nothing else, never half a line; then the script's own after-the-run drain. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('./test-support/skip-on-win32');
const MAC_ONLY = { skip: skipOnWin32('it runs a piece of ios/tools/ui-sample.sh with /bin/bash, an absolute POSIX path; that script drives xcodebuild, which is only on a Mac') };   // kosmos#8378

const SCRIPT = fs.readFileSync(path.join(__dirname, 'ios', 'tools', 'ui-sample.sh'), 'utf8');

function block(startMark, endMark) {
  const a = SCRIPT.indexOf(startMark);
  const b = SCRIPT.indexOf(endMark, a);
  assert.ok(a > 0 && b > a, 'the follower moved in ui-sample.sh: re-anchor this test');
  return SCRIPT.slice(a, b + endMark.length);
}

const FOLLOW = block('# kosmos#9346: xcodebuild writes to $log', 'follower=$!');
const DRAIN = block('# kosmos#9346: the run ended, so stop following', 'show_new\n');

const started = (c, t) => "Test Case '-[KosmosUITests." + c + ' ' + t + "]' started.";
const passed = (c, t) => "Test Case '-[KosmosUITests." + c + ' ' + t + "]' passed (12.3 seconds).";

function run(steps, { slowGrep = 0 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uif-'));
  // kosmos#9366: a slow print path, on purpose: a grep that waits before it runs, so the run can end mid-print.
  let env = process.env;
  if (slowGrep) {
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    // Review 1: it leaves a mark as it starts, so the run can end exactly mid-print (not merely around it).
    fs.writeFileSync(path.join(bin, 'grep'), '#!/bin/bash\ntouch ' + JSON.stringify(path.join(dir, 'grep.started')) + '\nsleep ' + slowGrep + '\nexec /usr/bin/grep "$@"\n', { mode: 0o755 });
    env = Object.assign({}, process.env, { PATH: bin + ':' + process.env.PATH });
  }
  const log = path.join(dir, 'xcodebuild.log');
  // The script's own block, then a writer that grows the log like xcodebuild would, then the script's own drain.
  // A step of null prints MID-RUN to the job's output itself, so a test can see what was printed while the run went on.
  // A step of 'mid-print' waits (up to 5 s) until the slow grep has started, so the run ends while it prints.
  const mark = JSON.stringify(path.join(dir, 'grep.started'));
  const step = (text) => text === null ? 'echo MID-RUN'
    : text === 'mid-print' ? 'n=0; while [ ! -f ' + mark + ' ] && [ "$n" -lt 100 ]; do sleep 0.05; n=$((n + 1)); done'
    : "printf '%b' " + JSON.stringify(text).replace(/\$/g, '\\$') + ' >> "$log"';
  const writer = steps.map(([text, wait]) => step(text) + '; sleep ' + wait).join('\n');
  const sh = [
    'set -u', 'work=' + JSON.stringify(dir), 'log=' + JSON.stringify(log), 'UI_SAMPLE_FOLLOW_STEP=0.05', 'UI_SAMPLE_FOLLOW_TICKS=2',
    FOLLOW, writer, 'rc=0', DRAIN,
  ].join('\n');
  const r = spawnSync('/bin/bash', ['-c', sh], { encoding: 'utf8', timeout: 30000, env });
  return { out: r.stdout.split('\n').filter(Boolean), status: r.status, err: r.stderr };
}

test('#9346: each test case\'s start and end reaches the output as the log grows, once, in order, and nothing else', MAC_ONLY, () => {
  const r = run([
    ['Build settings from command line:\n', 0.15],
    [started('ConnUITests', 'testOne') + '\n', 0.3],
    ['    t =     1.02s Tap "Save" Button\n', 0.15],
    [passed('ConnUITests', 'testOne') + '\n' + started('ModelsUITests', 'testTwo') + '\n', 0.3],
  ]);
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.out, [
    'ui-sample: ' + started('ConnUITests', 'testOne'),
    'ui-sample: ' + passed('ConnUITests', 'testOne'),
    'ui-sample: ' + started('ModelsUITests', 'testTwo'),
  ]);
});

test('#9346: a hang\'s last line is its "started" (the stuck test), printed WHILE the run goes on, not at its end', MAC_ONLY, () => {
  // The log stops growing after a start, as a hung test's does. The line must be out before the run ends (a job cancelled
  // at its limit never reaches the end): it comes before MID-RUN, which is printed while the run is still going.
  const r = run([[started('AutomationUITests', 'testStuck') + '\n', 0.6], [null, 0.1]]);
  assert.deepEqual(r.out, ['ui-sample: ' + started('AutomationUITests', 'testStuck'), 'MID-RUN'],
    'the stuck test was only named after the run, or twice');
});

test('#9346: half a line is never printed; it is printed once it is whole', MAC_ONLY, () => {
  const line = started('HalfUITests', 'testHalf');
  const r = run([[line.slice(0, 20), 0.4], [line.slice(20) + '\n', 0.3]]);
  assert.deepEqual(r.out, ['ui-sample: ' + line]);
});

test('#9366: the run ending while the follower is mid-print still prints each line once (it is stopped, not killed)', MAC_ONLY, () => {
  // The line is written, the follower starts a look (its grep takes 0.4 s), and the run ends once that grep has begun, mid-print. A
  // follower killed there would leave its count unsaved, and the drain would print the line again (#9366, seen once
  // under load). Several times, as the timing is the point.
  for (let i = 0; i < 4; i++) {
    const line = started('SlowUITests', 'testSlow' + i);
    const r = run([[line + '\n', 0], ['mid-print', 0.05]], { slowGrep: 0.4 });
    assert.equal(r.status, 0, r.err);
    assert.deepEqual(r.out, ['ui-sample: ' + line], 'round ' + i + ': not printed exactly once');
  }
});

test('#9346: a run that wrote no case at all prints nothing (and the drain does not fail)', MAC_ONLY, () => {
  const r = run([['nothing to see\n', 0.2]]);
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.out, []);
});

test('#9346: the script follows before xcodebuild starts and stops after it ends', () => {
  const a = SCRIPT.indexOf('follower=$!');
  const x = SCRIPT.indexOf('xcodebuild test-without-building');
  const d = SCRIPT.indexOf('# kosmos#9346: the run ended, so stop following');
  const rc = SCRIPT.indexOf('rc=$?', x);
  assert.ok(a > 0 && x > a && rc > x && d > rc, 'the follower must start before the run and stop after rc is taken');
  assert.match(SCRIPT, /cleanup\(\) \{\n {2}\[ -n "\$follower" \] && kill "\$follower" 2>\/dev\/null/, 'an early exit must stop the follower too');
});
