'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9815: every iPhone UI test class either runs on CI or says why it does not. A class named by no CI arm cannot fail
   a count or a test, so it reads as covered because its file exists (nine classes, 33 tests, were found that way). The CI
   classes are read from ui-sample.sh's own printed lists (UI_SAMPLE_PRINT_CLASSES=1), the lists the ios workflow runs, not
   from a search for the name: a class named only in a comment or in a script no workflow calls (ui-signin.sh) runs nowhere. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SCRIPT = path.join(__dirname, 'ios', 'tools', 'ui-sample.sh');
const DIR = path.join(__dirname, 'ios', 'KosmosUITests');
const LIST = path.join(__dirname, 'ios', 'tools', 'ui-not-on-ci.txt');

function ciClasses() {
  const names = new Set();
  for (const args of [[], ['--uikit']]) {
    const r = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, UI_SAMPLE_PRINT_CLASSES: '1' } });
    assert.equal(r.status, 0, r.stderr);
    for (const line of r.stdout.split('\n').filter(Boolean)) names.add(line.split(':')[0]);
  }
  return names;
}
function notOnCi(text) {
  const m = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const i = line.indexOf(':');
    m.set(i < 0 ? line.trim() : line.slice(0, i).trim(), i < 0 ? '' : line.slice(i + 1).trim());
  }
  return m;
}
function classFiles(files) {
  return files.filter((f) => /UITests\.swift$/.test(f)).map((f) => f.replace(/\.swift$/, ''));
}
// The rule itself, separate from the repo so the control can hand it a made-up class.
function problems(classes, ci, off) {
  const out = [];
  for (const c of classes) {
    if (ci.has(c) && off.has(c)) out.push(c + ' runs on CI but is also on ui-not-on-ci.txt');
    else if (!ci.has(c) && !off.has(c)) out.push(c + ' is in no CI list and not on ui-not-on-ci.txt');
  }
  for (const [c, why] of off) {
    if (!classes.includes(c)) out.push(c + ' is on ui-not-on-ci.txt but has no file in ios/KosmosUITests');
    else if (!why) out.push(c + ' is on ui-not-on-ci.txt with no reason');
  }
  return out;
}

test('kosmos#9815: every UI test class runs on a CI arm or is on ui-not-on-ci.txt with a reason', () => {
  const classes = classFiles(fs.readdirSync(DIR));
  const ci = ciClasses();
  const off = notOnCi(fs.readFileSync(LIST, 'utf8'));
  assert.ok(classes.length > 40, 'CONTROL: only ' + classes.length + ' class files were found');
  assert.ok(ci.size > 40, 'CONTROL: the CI arms printed only ' + ci.size + ' classes');
  assert.ok(off.size > 5, 'CONTROL: ui-not-on-ci.txt read as ' + off.size + ' classes');
  assert.deepEqual(problems(classes, ci, off), []);
});

test('kosmos#9815: CONTROL, the rule turns red on each way a class can go missing', () => {
  const classes = classFiles(fs.readdirSync(DIR));
  const ci = ciClasses();
  const off = notOnCi(fs.readFileSync(LIST, 'utf8'));
  // A new class file that nobody listed.
  assert.deepEqual(problems([...classes, 'MadeUpNewUITests'], ci, off), ['MadeUpNewUITests is in no CI list and not on ui-not-on-ci.txt']);
  // A class dropped from the CI lists (as a slip in ui-sample.sh's classes= would).
  const some = [...ci][0];
  const fewer = new Set([...ci].filter((c) => c !== some));
  assert.deepEqual(problems(classes, fewer, off), [some + ' is in no CI list and not on ui-not-on-ci.txt']);
  // A by-hand line with no reason, and one for a class that no longer exists.
  const bare = new Map(off); const first = [...off.keys()][0]; bare.set(first, '');
  assert.deepEqual(problems(classes, ci, bare), [first + ' is on ui-not-on-ci.txt with no reason']);
  const gone = new Map(off); gone.set('RemovedLongAgoUITests', 'by hand');
  assert.deepEqual(problems(classes, ci, gone), ['RemovedLongAgoUITests is on ui-not-on-ci.txt but has no file in ios/KosmosUITests']);
  // A class that joins a CI half but keeps its by-hand line.
  const both = new Set([...ci, first]);
  assert.deepEqual(problems(classes, both, off), [first + ' runs on CI but is also on ui-not-on-ci.txt']);
});
