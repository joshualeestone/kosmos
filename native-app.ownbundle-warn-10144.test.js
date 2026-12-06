'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10144: a self-test run from the board's own app/Kosmos.app marks that bundle (macOS writes com.apple.macl as
 * its binary starts), and App Management then refuses the board's updater (kosmos#10082). The app cannot refuse, so it
 * says what happened on stderr and names app/bin/kosmos-app, the same program as a plain file, which marks nothing.
 *
 * The decision is a Swift function, so its arms are rows the bundle build runs and diffs
 * (--kosmos-app-ownbundle-selftest). This file pins what the rows cannot: that the warning is wired to the real
 * arguments and the real bundle path before any self-test can exit, that the build runs the rows and fails on a
 * warning from the plain file, and that the rule is in CLAUDE.md.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const BUILD = fs.readFileSync(path.join(__dirname, 'tools', 'build-kosmos-bundle.sh'), 'utf8');

test('the warning is decided from the real arguments and bundle path, before the first self-test can exit', () => {
  const call = SRC.indexOf('selftestFromOwnBundleWarning(arguments: CommandLine.arguments, bundlePath: Bundle.main.bundlePath)');
  assert.ok(call > 0, 'the warning is not wired to the process');
  const firstHatch = SRC.search(/\nif (?:let [a-zA-Z]+ = )?CommandLine\.arguments\.(?:contains|firstIndex)\((?:of: )?"--kosmos-app-[a-z-]*selftest"\)/);
  assert.ok(firstHatch > 0, 'CONTROL: a self-test hatch is found');
  assert.ok(call < firstHatch, 'a self-test hatch exits before the warning is printed');
  assert.match(SRC.slice(call, call + 200), /FileHandle\.standardError\.write/, 'the warning must go to stderr: the build diffs each self-test stdout');
});

test('the function: only a self-test flag, only the bundle named app/Kosmos.app, and it names the plain file', () => {
  const at = SRC.indexOf('func selftestFromOwnBundleWarning(arguments: [String], bundlePath: String) -> String? {');
  assert.ok(at > 0);
  const fn = SRC.slice(at, SRC.indexOf('\n}\n', at) + 2);
  assert.match(fn, /arguments\.dropFirst\(\)\.contains\(where: \{ \$0\.hasPrefix\("--kosmos-app-"\) && \$0\.hasSuffix\("selftest"\) \}\)/);
  assert.match(fn, /let suffix = "\/app\/Kosmos\.app"\n    guard bundlePath\.hasSuffix\(suffix\) else \{ return nil \}/);
  assert.match(fn, /\+ "bin\/kosmos-app"/);
  assert.match(fn, /the next automatic update on this computer will be refused until the install line is pasted in Terminal/);
});

test('the bundle build runs the rows through the plain file, diffs them, and fails if the plain file warns', () => {
  assert.match(BUILD, /"\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-ownbundle-selftest/, 'the build never runs the rows');
  for (const row of ['own copy, a self-test -> warns, naming app/bin/kosmos-app', 'own copy, opened normally -> quiet', 'own copy, another flag -> quiet', 'the plain file -> quiet', 'the Applications copy -> quiet', 'a scratch copy -> quiet', 'the flag only as the program name -> quiet']) {
    assert.ok(BUILD.includes(row), 'the build does not pin: ' + row);
    assert.ok(SRC.includes('("' + row.split(' -> ')[0] + '"'), 'the app has no such row: ' + row);
  }
  assert.match(BUILD, /\[ -s "\$_ownbundle_table_stderr" \] && \{ echo "the native app warned about its own bundle when run as the plain file/);
  assert.match(BUILD, /\[ "\$_ownbundle_table_actual" = "\$_ownbundle_table_expected" \] \|\| \{/);
});

test('the rule is in CLAUDE.md, where every agent in this repo reads it', () => {
  const doc = fs.readFileSync(path.join(__dirname, 'CLAUDE.md'), 'utf8');
  assert.match(doc, /Never run the installed app bundle's binary, not even a self-test\. Run self-tests through\n   `app\/bin\/kosmos-app`\./);
});
