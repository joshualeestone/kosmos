'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10144: a run from a shell of the binary in the board's own app/Kosmos.app marks that bundle (macOS writes com.apple.macl as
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
const CALL = 'ownBundleRunWarning(arguments: CommandLine.arguments, bundlePath: Bundle.main.bundlePath)';

test('the warning is the first thing the app does with its arguments, and it goes to stderr', () => {
  const call = SRC.indexOf(CALL);
  assert.ok(call > 0, 'the warning is not wired to the process');
  // No hatch can exit before it: nothing above this line reads the arguments at all.
  assert.equal(SRC.indexOf('CommandLine.arguments'), call + 'ownBundleRunWarning(arguments: '.length, 'something reads the arguments before the warning, so a hatch could exit first');
  assert.ok(SRC.indexOf('exit(0)', call) > call && (SRC.match(/CommandLine\.arguments/g) || []).length > 10, 'CONTROL: the hatches that exit are below it');
  assert.match(SRC.slice(call, call + 200), /FileHandle\.standardError\.write/, 'the warning must go to stderr: the build diffs each self-test stdout');
});

test('every row is in the app and in the table the build diffs, in the same order', () => {
  const at = BUILD.indexOf("_ownbundle_table_expected='") + "_ownbundle_table_expected='".length;
  const expected = BUILD.slice(at, BUILD.indexOf("'\n_ownbundle_table_stderr=", at)).replace(/'"'"'/g, "'").split('\n');
  assert.equal(expected.length, 12, 'CONTROL: the table is read whole');
  const blockAt = SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-ownbundle-selftest")');
  const names = [...SRC.slice(blockAt, SRC.indexOf('exit(0)', blockAt)).matchAll(/^        \("([^"]+)", \[/gm)].map((m) => m[1]);
  assert.deepEqual(expected.map((r) => r.split(' -> ')[0]), names.slice(0, expected.length), 'the rows the app prints and the rows the build expects are not the same list');
  assert.equal(names.length, expected.length);
  for (const r of expected) assert.match(r, / -> (?:quiet|warns, naming its bin\/kosmos-app|warns, naming the plain file by where Kosmos keeps it)$/, r);
  const warns = expected.filter((r) => !r.endsWith(' -> quiet')).map((r) => r.split(' -> ')[0]);
  assert.deepEqual(warns, ['own copy, a self-test', 'own copy, another self-test', 'own copy, spelled in other capitals', 'the Applications copy', 'a scratch copy outside an app folder', 'a copy inside any app folder (a build stage)']);
});

test('the bundle build runs the rows through the plain file, and requires the real line from the sealed copy', () => {
  assert.match(BUILD, /"\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-ownbundle-selftest 2>"\$_ownbundle_table_stderr"/, 'the build never runs the rows');
  assert.match(BUILD, /grep -q "\^kosmos-app: this ran from a copy of the Kosmos app" "\$_ownbundle_table_stderr" && \{/, 'a warning from the plain file must fail the build, and only that line (other stderr is not this check)');
  assert.match(BUILD, /\[ "\$_ownbundle_table_actual" = "\$_ownbundle_table_expected" \] \|\| \{/);
  // The one real run: the sealed copy in the stage's app/Kosmos.app, a self-test flag, its stderr kept and required.
  assert.match(BUILD, /"\$_sealed\/Contents\/MacOS\/Kosmos" --kosmos-app-selftest >\/dev\/null 2>"\$_sealed_stderr"/);
  assert.match(BUILD, /grep -q "\^kosmos-app: this ran from a copy of the Kosmos app \(\.\*\/app\/Kosmos\\\.app\)\\\. " "\$_sealed_stderr" && grep -q " through \.\*\/app\/bin\/kosmos-app: " "\$_sealed_stderr" \\\n  \|\| \{/);
  // The app's own runs of this binary (the checks it starts under tmux) carry no self-test flag, so they stay quiet.
  assert.match(SRC, /spawnAxHatchUnderTmux\(kosmosHome: home, hatch: "--kosmos-app-axcheck"\)/, 'CONTROL: the app still starts its own binary with a flag');
  for (const hatch of SRC.match(/hatch: "--kosmos-app-[a-z-]+"/g)) assert.doesNotMatch(hatch, /selftest"$/, hatch + ' would make the app warn about its own run');
  // The words the build greps are the words the app prints.
  assert.ok(SRC.includes('"kosmos-app: this ran from a copy of the Kosmos app'), 'the plain-file check in the build greps these first words');
  assert.ok(SRC.includes('"kosmos-app: this ran from a copy of the Kosmos app (\\(bundlePath)). '));
  assert.ok(SRC.includes('through \\(plain): it is the same program'));
});

test('every flag the app answers is either a self-test by name, which warns, or one the app starts itself', () => {
  const flags = [...new Set(SRC.match(/--kosmos-app-[a-z0-9-]+/g))];
  assert.ok(flags.length >= 20, 'CONTROL: the flags are found (' + flags.length + ')');
  const own = ['--kosmos-app-axcheck', '--kosmos-app-axprompt', '--kosmos-app-fileaccessprompt', '--kosmos-app-scan'];
  // A new flag that is neither would be a check a person runs from a shell that the warning cannot see: name it
  // ...selftest, or add it here with the reason it is not one.
  const other = flags.filter((f) => !f.endsWith('selftest') && !own.includes(f));
  assert.deepEqual(other, [], 'a flag that is not named as a self-test and is not one the app starts itself: ' + other.join(', '));
});

test('the rule is in CLAUDE.md, among the numbered conventions', () => {
  const doc = fs.readFileSync(path.join(__dirname, 'CLAUDE.md'), 'utf8');
  const rule = doc.indexOf("9. **Never run the installed app bundle's binary from a shell, not even a self-test. Run self-tests\n   through `app/bin/kosmos-app`.**");
  assert.ok(rule > 0, 'the rule is gone');
  assert.ok(rule < doc.indexOf('### This list is intentionally incomplete'), 'the rule sits below the heading that closes the list');
});
