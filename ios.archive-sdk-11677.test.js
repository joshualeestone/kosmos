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

test('archive.sh checks the archive it signs with archive-sdk-ok: a taken one when unpacked, every one before the export', () => {
  const src = fs.readFileSync(path.join(__dirname, 'ios/tools/archive.sh'), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const def = src.search(/archive_sdk_or_stop\(\) \{\n\s*local sdk\n\s*sdk=\$\(plutil -extract DTSDKName raw "\$archive\/Products\/Applications\/Kosmos\.app\/Info\.plist"[^\n]*\n\s*"\$here\/archive-sdk-ok\.sh" "\$sdk" \|\| \{[^\n]*exit 1; \}/);
  assert.ok(def > -1, 'archive.sh does not define a check that reads the archive\'s own SDK and stops');
  const adopt = src.indexOf('version=$("$here/adopt-archive.sh"');
  const afterAdopt = src.indexOf('archive_sdk_or_stop', adopt);
  assert.ok(adopt > def && afterAdopt > adopt && afterAdopt < src.indexOf('else', adopt), 'a taken archive must be checked right after it is unpacked');
  const exp = src.indexOf('xcodebuild -exportArchive');
  const compileEnd = src.indexOf('archive\nfi', src.indexOf('-archivePath "$archive"'));
  const beforeExport = src.lastIndexOf('archive_sdk_or_stop', exp);
  assert.ok(compileEnd > -1 && beforeExport > compileEnd && beforeExport < exp, 'every archive must be checked after the compile and before the export');
});

test('the workflow names an unreadable SDK as unreadable, not as too old', () => {
  const wf = fs.readFileSync(path.join(__dirname, '.github/workflows/ios-archive.yml'), 'utf8');
  assert.match(wf, /\[ "\$rc" -ne 1 \] \|\| \{ echo "::error::built against \$sdk:/);
  assert.match(wf, /\[ "\$rc" -eq 0 \] \|\| \{ echo "::error::the archived app names no iOS SDK/);
});

test('archive.sh refuses to compile here with an older SDK before the compile and before App Store Connect is asked', () => {
  const src = fs.readFileSync(path.join(__dirname, 'ios/tools/archive.sh'), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const early = src.search(/here_v=\$\(xcrun --sdk iphoneos --show-sdk-version[^\n]*\n\s*here_sdk="iphoneos\$here_v"\n[^\n]*\n\s*"\$here\/archive-sdk-ok\.sh" "\$here_sdk" \|\| \{[^\n]*exit 1; \}/);
  assert.ok(early > -1, 'archive.sh does not check the selected Xcode\'s SDK');
  assert.ok(early < src.indexOf('node "$here/asc-open.js"'), 'the early check must come before App Store Connect is asked');
  assert.ok(early < src.indexOf('-archivePath "$archive"'), 'the early check must come before the compile');
});
