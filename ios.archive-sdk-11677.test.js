'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#11677: the TestFlight archive is built with an Xcode whose iOS SDK the iPhone Duo gives its whole inner display
// to (27.1 or later), and the workflow refuses an archive built against an older one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, 'ios/tools/archive-sdk-ok.sh');
const ok = (name) => spawnSync('bash', [script, name], { encoding: 'utf8' }).status;

test('archive-sdk-ok passes 27.1 and later and refuses older or unreadable SDK names', () => {
  for (const name of ['iphoneos27.1', 'iphoneos27.2', 'iphoneos27.10', 'iphoneos28', 'iphoneos28.0']) assert.equal(ok(name), 0, name);
  // A bare major reads as .0, so iphoneos27 is 27.0, not 27.27.
  for (const name of ['iphoneos27.0', 'iphoneos27', 'iphoneos26.5', 'iphoneos9.9']) assert.equal(ok(name), 1, name);
  for (const name of ['', 'macosx27.2', 'iphonesimulator27.2', 'iphoneos27.x', 'iphoneos']) assert.equal(ok(name), 2, name);
});

test('the archive workflow selects Xcode 27.1 or later and checks the archived app with archive-sdk-ok', () => {
  const text = fs.readFileSync(path.join(__dirname, '.github/workflows/ios-archive.yml'), 'utf8');
  const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  const picks = [...code.matchAll(/xcode-select -s \/Applications\/Xcode_(\d+)\.(\d+)\.app/g)];
  assert.equal(picks.length, 1, 'exactly one Xcode is selected');
  const [major, minor] = [Number(picks[0][1]), Number(picks[0][2])];
  assert.ok(major > 27 || (major === 27 && minor >= 1), `Xcode ${major}.${minor} is older than 27.1`);
  const archive = code.indexOf(' archive > ');
  const check = code.indexOf('ios/tools/archive-sdk-ok.sh "$sdk"');
  assert.ok(archive > 0 && check > archive, 'the SDK check runs after the archive');
  assert.match(code, /DTSDKName raw "\$RUNNER_TEMP\/out\/Kosmos\.xcarchive\/Products\/Applications\/Kosmos\.app\/Info\.plist"/);
});

test('archive.sh checks the archive it signs with archive-sdk-ok before the export, on both routes', () => {
  const src = fs.readFileSync(path.join(__dirname, 'ios/tools/archive.sh'), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const check = src.search(/"\$here\/archive-sdk-ok\.sh" "\$sdk" \|\| \{[^\n]*exit 1; \}/);
  const read = src.indexOf('plutil -extract DTSDKName raw "$archive/Products/Applications/Kosmos.app/Info.plist"');
  const exp = src.indexOf('xcodebuild -exportArchive');
  assert.ok(read > -1 && check > read, 'archive.sh does not read the archive\'s own SDK and check it');
  assert.ok(exp > check, 'the SDK check must come before the export');
  const fromIf = src.indexOf('if [ -z "$from" ]; then\n  echo "== archive');
  assert.ok(fromIf > -1 && fromIf < check, 'the check must sit after the compile, outside the compile-here branch, so both routes reach it');
});

test('the workflow names an unreadable SDK as unreadable, not as too old', () => {
  const wf = fs.readFileSync(path.join(__dirname, '.github/workflows/ios-archive.yml'), 'utf8');
  assert.match(wf, /\[ "\$rc" -ne 1 \] \|\| \{ echo "::error::built against \$sdk:/);
  assert.match(wf, /\[ "\$rc" -eq 0 \] \|\| \{ echo "::error::the archived app names no iOS SDK/);
});

test('archive.sh refuses to compile here with an older SDK before the compile and before App Store Connect is asked', () => {
  const src = fs.readFileSync(path.join(__dirname, 'ios/tools/archive.sh'), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const early = src.search(/here_sdk="iphoneos\$\(xcrun --sdk iphoneos --show-sdk-version[^\n]*\n\s*"\$here\/archive-sdk-ok\.sh" "\$here_sdk" \|\| \{[^\n]*exit 1; \}/);
  assert.ok(early > -1, 'archive.sh does not check the selected Xcode\'s SDK');
  assert.ok(early < src.indexOf('node "$here/asc-open.js"'), 'the early check must come before App Store Connect is asked');
  assert.ok(early < src.indexOf('-archivePath "$archive"'), 'the early check must come before the compile');
});
