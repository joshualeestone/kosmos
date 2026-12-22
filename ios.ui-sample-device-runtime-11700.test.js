'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11700: the xcode-27 image carries iOS-27-2 and iOS-27-2-iPhone19-4 (a runtime made for the iPhone Duo only).
   ui-sample.sh read the second as "iOS-27-2-", sorted it last, and on an image carrying it failed every run with Xcode 27.2
   selected: "no simulator could be made on com.apple.CoreSimulator.SimRuntime.iOS-27-2-". It must take the general runtime. A stand-in xcrun
   answers the lists, so nothing here boots a simulator. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SCRIPT = path.join(__dirname, 'ios', 'tools', 'ui-sample.sh');
const SKIP_ON_WIN32 = process.platform === 'win32' ? 'it runs a bash script with a stand-in xcrun on PATH' : false;

/* The runtime ids below are the image's own, as the Duo job printed them on 12-22; the rest of each line is made up. */
function standIn(runtimes) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-devrt-'));
  const lines = runtimes.map((r) => JSON.stringify(r)).join(' ');
  fs.writeFileSync(path.join(bin, 'xcrun'), `#!/bin/bash
case "$*" in
  "--sdk iphonesimulator --show-sdk-version") echo 27.2 ;;
  "simctl list runtimes available") printf '%s\\n' ${lines} ;;
  "simctl list devicetypes") printf '%s\\n' "iPhone 17 (com.apple.CoreSimulator.SimDeviceType.iPhone-17)" "iPhone 17e (com.apple.CoreSimulator.SimDeviceType.iPhone-17e)" ;;
  "simctl create "*) case "$5" in *.iOS-27-2|*.iOS-27-1|*.iOS-27-0) echo FAKE-UDID ;; *) echo "Invalid runtime: $5" >&2; exit 1 ;; esac ;;
  *) exit 0 ;;
esac
`, { mode: 0o755 });
  return spawnSync('bash', [SCRIPT, '--uikit'], { encoding: 'utf8',
    env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, UI_SAMPLE_PRINT_RUNTIME: '1' } });
}
const RT = (v, id) => `iOS ${v} (${v} - X) - com.apple.CoreSimulator.SimRuntime.${id}`;
const GENERAL = [RT('27.0', 'iOS-27-0'), RT('27.1', 'iOS-27-1'), RT('27.2', 'iOS-27-2')];

test('#11700: a runtime made for one device is never taken; the newest general one is', { skip: SKIP_ON_WIN32 }, () => {
  const r = standIn([...GENERAL, RT('27.2', 'iOS-27-2-iPhone19-4')]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'com.apple.CoreSimulator.SimRuntime.iOS-27-2 com.apple.CoreSimulator.SimDeviceType.iPhone-17e');
});

test('#11700: CONTROL, the same lists without the Duo runtime take the same runtime', { skip: SKIP_ON_WIN32 }, () => {
  const r = standIn(GENERAL);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'com.apple.CoreSimulator.SimRuntime.iOS-27-2 com.apple.CoreSimulator.SimDeviceType.iPhone-17e');
});

test('#11700: only device runtimes at or below the SDK is a refusal that says so, not a cut-off name', { skip: SKIP_ON_WIN32 }, () => {
  const r = standIn([RT('27.2', 'iOS-27-2-iPhone19-4')]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /no iOS simulator runtime at or below the iphonesimulator SDK 27\.2/);
  assert.doesNotMatch(r.stderr, /iOS-27-2-[^i]|iOS-27-2-$/m);
});

// Text only, so it runs on Windows too (a file whose every test skips there is red on the windows job).
test('kosmos#11700: the runtime pick reads whole runtime ids and keeps only general iOS runtimes', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.ok(src.includes("SimRuntime\\.iOS-[0-9A-Za-z-]*"), 'the pick no longer reads the whole runtime id');
  assert.ok(src.includes("grep -E '[.]iOS-[0-9]+(-[0-9]+)*$'"), 'the pick no longer drops device-only runtimes such as iOS-27-2-iPhone19-4');
});
