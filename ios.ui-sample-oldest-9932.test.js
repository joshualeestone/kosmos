'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9932 way 2 (Splinter 12-11): ui-sample.sh --oldest draws the app on the OLDEST iOS runtime the runner carries (at
   or below the selected Xcode's simulator SDK), on a phone that runtime can make; --only keeps named classes of the arm.
   A stand-in xcrun answers the runtime and device lists, so nothing here boots a simulator. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SCRIPT = path.join(__dirname, 'ios', 'tools', 'ui-sample.sh');
const POSIX = process.platform === 'win32' ? 'it runs a bash script with a stand-in xcrun on PATH' : false;

function run(args, env = {}) {
  const r = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const names = (out) => out.split('\n').filter(Boolean);
const WF = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios-oldest.yml'), 'utf8');

test('kosmos#9932: --only keeps the named classes of the arm, each with its own count, and refuses a name the arm does not run', { skip: POSIX }, () => {
  const whole = names(run(['--uikit'], { UI_SAMPLE_PRINT_CLASSES: '1' }).out);
  const key = whole.find((c) => c.startsWith('KeyboardSlideUITests:'));
  const room = whole.find((c) => c.startsWith('RoomListUITests:'));
  assert.ok(key && room, 'CONTROL: the UIKit arm no longer runs these: ' + whole.join(' '));
  const r = run(['--uikit', '--only', 'RoomListUITests,KeyboardSlideUITests,RoomListUITests'], { UI_SAMPLE_PRINT_CLASSES: '1' });
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(names(r.out), [room, key], 'not exactly the named classes, once each, with the arm\'s counts');
  const bad = run(['--uikit', '--only', 'KeyboardSlideUITests,KeybordSlideUITests'], { UI_SAMPLE_PRINT_CLASSES: '1' });
  assert.equal(bad.status, 2);
  assert.match(bad.err, /--only names KeybordSlideUITests, which the UIKit arm does not run/);
  assert.equal(run(['--uikit', '--only'], {}).status, 2, 'an empty --only was taken');
  const none = run(['--uikit', '--only', ','], { UI_SAMPLE_PRINT_CLASSES: '1' });
  assert.equal(none.status, 2, '"--only ," ran (it would run the whole UI target)');
  assert.match(none.err, /--only named no class/);
});

test('kosmos#9932: --oldest takes the oldest runtime at or below the SDK, and a phone it can make; without it, the newest (control)', { skip: POSIX }, () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-oldest-'));
  // The stand-in: SDK 18.5; runtimes 15.5 (below the app's iOS 16 minimum, so never taken), 17.5, 18.5 and 26.0 (above
  // the SDK, so never taken); the newest phones cannot be
  // made on 17.5, as on a real runner.
  fs.writeFileSync(path.join(bin, 'xcrun'), `#!/bin/bash
case "$*" in
  "--sdk iphonesimulator --show-sdk-version") echo 18.5 ;;
  "simctl list runtimes available") printf '%s\\n' "iOS 26.0 (26.0 - 23A1) - com.apple.CoreSimulator.SimRuntime.iOS-26-0" "iOS 15.5 (15.5 - 19F70) - com.apple.CoreSimulator.SimRuntime.iOS-15-5" "iOS 17.5 (17.5 - 21F79) - com.apple.CoreSimulator.SimRuntime.iOS-17-5" "iOS 18.5 (18.5 - 22F76) - com.apple.CoreSimulator.SimRuntime.iOS-18-5" ;;
  "simctl list devicetypes") printf '%s\\n' "iPhone 15 (com.apple.CoreSimulator.SimDeviceType.iPhone-15)" "iPhone 16 (com.apple.CoreSimulator.SimDeviceType.iPhone-16)" "iPhone 16e (com.apple.CoreSimulator.SimDeviceType.iPhone-16e)" ;;
  "simctl create "*) case "$4:$5" in *iPhone-16*:*iOS-17-5) echo "incompatible" >&2; exit 1 ;; esac; echo FAKE-UDID ;;
  *) exit 0 ;;
esac
`, { mode: 0o755 });
  const env = { PATH: bin + path.delimiter + process.env.PATH, UI_SAMPLE_PRINT_RUNTIME: '1' };
  const old = run(['--uikit', '--oldest'], env);
  assert.equal(old.status, 0, old.err);
  assert.equal(old.out.trim(), 'com.apple.CoreSimulator.SimRuntime.iOS-17-5 com.apple.CoreSimulator.SimDeviceType.iPhone-15',
    'not the oldest runtime, or not the phone it can make');
  const newest = run(['--uikit'], env);
  assert.equal(newest.status, 0, newest.err);
  assert.equal(newest.out.trim(), 'com.apple.CoreSimulator.SimRuntime.iOS-18-5 com.apple.CoreSimulator.SimDeviceType.iPhone-16e',
    'CONTROL: the default run no longer takes the newest runtime at or below the SDK with the smallest phone');
});

test('kosmos#9932: --build-only refuses --oldest and --only (they choose what runs, not what is built)', { skip: POSIX }, () => {
  for (const extra of [['--oldest'], ['--only', 'AttachMenuUITests']]) {
    const r = run(['--build-only', path.join(os.tmpdir(), 'never-made-9932'), ...extra]);
    assert.equal(r.status, 2, extra.join(' '));
    assert.match(r.err, /--build-only takes no other option/);
  }
});

test('kosmos#9932: the ios-oldest workflow names classes the UIKit arm runs', { skip: POSIX }, () => {
  const m = WF.match(/ui-sample\.sh --uikit --oldest \\\n\s+--only (\S+)/);
  assert.ok(m, 'the workflow no longer runs ui-sample.sh --uikit --oldest --only');
  const r = run(['--uikit', '--oldest', '--only', m[1]], { UI_SAMPLE_PRINT_CLASSES: '1' });
  assert.equal(r.status, 0, r.err);
  assert.equal(names(r.out).length, m[1].split(',').length, 'a class was dropped or doubled');
});

// Review 1: text only, so it runs on Windows too (a file whose every test skips there is red on the windows job).
test('kosmos#9932: the ios-oldest job fails unless every test passed, and runs only nightly, by hand and on its own changes', () => {
  assert.ok(/ui-sample\.sh --uikit --oldest \\\n\s+--only \S+/.test(WF), 'the workflow no longer runs ui-sample.sh --uikit --oldest --only');
  assert.ok(/grep -q '\^PASS {2}ui-sample:' "\$RUNNER_TEMP\/ui-oldest\.log"/.test(WF), 'the job does not require the PASS line (a filter matching nothing also exits 0)');
  assert.ok(!/^\s+push:/m.test(WF) && /pull_request:\n\s+paths:\n\s+- "\.github\/workflows\/ios-oldest\.yml"\n\s+- "ios\/tools\/ui-sample\.sh"\n/.test(WF), 'it runs on more than its own changes, nightly and by hand');
  assert.ok(/schedule:/.test(WF) && /workflow_dispatch:/.test(WF), 'not nightly and by hand');
});

// kosmos#11397: when iOS 17.5 cannot be downloaded the job tests nothing and says so, instead of falling back to a newer
// runtime where checks fail on unchanged code. Text only, so it runs on Windows too.
test('kosmos#11397: ios-oldest tries only iOS 17.5, and without it skips the UI step and says it could not test', () => {
  const dl = WF.match(/\n {6}- name: download[^\n]*\n {8}id: runtime\n {8}run: \|\n([\s\S]*?)\n {6}- name:/);
  assert.ok(dl, 'no download step with id runtime');
  const body = dl[1];
  assert.deepEqual([...body.matchAll(/-downloadPlatform iOS -buildVersion ([0-9.]+)/g)].map((m) => m[1]), ['17.5'],
    'the download tries a runtime other than 17.5 (a newer one is not the oldest iOS)');
  assert.equal((body.match(/-downloadPlatform/g) || []).length, 1, 'a second download (a fallback) is back');
  assert.ok(!/\bfor v in\b/.test(body) && !/\b18\.\d/.test(body), 'a fallback to a newer runtime is back');
  assert.ok(/then\n\s+echo "tested=true" >> "\$GITHUB_OUTPUT"/.test(body), 'a download does not mark the run tested');
  assert.ok(/else\n\s+echo "tested=false" >> "\$GITHUB_OUTPUT"/.test(body), 'a failed download does not mark the run untested');
  assert.ok(/::warning::could not test the oldest iOS/.test(body) && /NOT TESTED: could not test the oldest iOS/.test(body),
    'a failed download does not say it could not test the oldest iOS');
  assert.ok(!/\bexit\s+[1-9]/.test(body) && !/::error::/.test(body), 'a failed download makes the job red again');
  const ui = WF.match(/\n {6}- name: keyboard and chat list on the oldest iOS runtime[^\n]*\n {8}if: (.*)\n/);
  assert.ok(ui, 'the UI step runs even when the oldest iOS could not be downloaded');
  assert.equal(ui[1], "${{ steps.runtime.outputs.tested == 'true' }}");
  // Review 1: green only when the checks were drawn on 17.5 (ui-sample.sh prints "ui-sample: <phone> on iOS-17-5, ...").
  assert.ok(/grep -qE '\^ui-sample: \[\^ \]\+ on iOS-17-5,' "\$RUNNER_TEMP\/ui-oldest\.log" \\\n\s+\|\| \{ echo "::error::[^"]*"; exit 1; \}/.test(WF),
    'the UI step can go green on a runtime other than 17.5');
});

// kosmos#11349 (review 7), kosmos#11440: the checks excused below iOS 18 are exactly the one still failing there (a room jump;
// the second end pull is no longer excused, since kosmos#11440's rest slack). A call added to any other test would silently excuse it on
// the oldest runtime. Text only, so it runs on Windows too.
test('kosmos#11440: knownToFailBelowIOS18 excuses exactly the listed check, not strictly', () => {
  const dir = path.join(__dirname, 'ios', 'KosmosUITests');
  const want = {
    RoomListUITests: 1,
  };
  const got = {};
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.swift') && n !== 'KnownBelowIOS18.swift')) {
    const n = (fs.readFileSync(path.join(dir, f), 'utf8').match(/knownToFailBelowIOS18\(/g) || []).length;
    if (n) got[f.replace(/\.swift$/, '')] = n;
  }
  assert.deepEqual(got, want, 'the excused checks changed: update this list on purpose, naming why');
  const helper = fs.readFileSync(path.join(dir, 'KnownBelowIOS18.swift'), 'utf8');
  assert.match(helper, /#unavailable\(iOS 18\)/, 'the excuse must apply only below iOS 18');
  assert.match(helper, /XCTExpectFailure\(.*, strict: false\)/, 'not strict: it has passed once');
  assert.match(helper, /UI-NOTE kosmos#11440/, 'every excused run must say so');
});
