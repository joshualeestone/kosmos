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
// Returns the classes and their reasons, plus any class listed twice (review 1: a Map would keep one silently).
function notOnCi(text) {
  const m = new Map(); const twice = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf(':');
    const c = i < 0 ? line : line.slice(0, i).trim();
    if (m.has(c)) twice.push(c);
    m.set(c, i < 0 ? '' : line.slice(i + 1).trim());
  }
  m.twice = twice;
  return m;
}
// Review 1: the test classes are read from their declarations, not from file names: one file can hold several
// (SignInUITests.swift holds BoardCheckTests and TOTPTests too), and a class need not match its file's name. A test class
// is an XCTestCase descendant that no other class inherits from (DuoPanesCase is a shared base: its subclasses run).
function testClasses(dir) {
  const base = new Map();
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.swift'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/^[ \t]*(?:final[ \t]+)?class[ \t]+(\w+)[ \t]*:[ \t]*(\w+)/gm)) base.set(m[1], m[2]);
  }
  const isTest = (c, seen = new Set()) => base.get(c) === 'XCTestCase' || (base.has(base.get(c)) && !seen.has(c) && isTest(base.get(c), seen.add(c)));
  const parents = new Set(base.values());
  return [...base.keys()].filter((c) => isTest(c) && !parents.has(c));
}
// The rule itself, separate from the repo so the control can hand it a made-up class.
function problems(classes, ci, off) {
  const out = [];
  for (const c of classes) {
    if (ci.has(c) && off.has(c)) out.push(c + ' runs on CI but is also on ui-not-on-ci.txt');
    else if (!ci.has(c) && !off.has(c)) out.push(c + ' is in no CI list and not on ui-not-on-ci.txt');
  }
  for (const [c, why] of off) {
    if (!classes.includes(c)) out.push(c + ' is on ui-not-on-ci.txt but is no test class in ios/KosmosUITests');
    else if (!why) out.push(c + ' is on ui-not-on-ci.txt with no reason');
  }
  for (const c of off.twice || []) out.push(c + ' is on ui-not-on-ci.txt twice');
  // Review 1: a CI name with no class behind it (a misspelling in classes=) runs nothing, and the real class is then off CI.
  for (const c of ci) if (!classes.includes(c)) out.push(c + ' is in a CI list but is no test class in ios/KosmosUITests');
  return out;
}

test('kosmos#9815: every UI test class runs on a CI arm or is on ui-not-on-ci.txt with a reason', () => {
  const classes = testClasses(DIR);
  const ci = ciClasses();
  const off = notOnCi(fs.readFileSync(LIST, 'utf8'));
  assert.ok(classes.length > 40, 'CONTROL: only ' + classes.length + ' test classes were found');
  assert.ok(classes.includes('TOTPTests') && !classes.includes('DuoPanesCase'), 'CONTROL: a second class in a file was missed, or a shared base was counted');
  assert.ok(ci.size > 40, 'CONTROL: the CI arms printed only ' + ci.size + ' classes');
  assert.ok(off.size > 5, 'CONTROL: ui-not-on-ci.txt read as ' + off.size + ' classes');
  assert.deepEqual(problems(classes, ci, off), []);
});

test('kosmos#9815: CONTROL, the rule turns red on each way a class can go missing', () => {
  const classes = testClasses(DIR);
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
  assert.deepEqual(problems(classes, ci, gone), ['RemovedLongAgoUITests is on ui-not-on-ci.txt but is no test class in ios/KosmosUITests']);
  // A class that joins a CI half but keeps its by-hand line.
  const both = new Set([...ci, first]);
  assert.deepEqual(problems(classes, both, off), [first + ' runs on CI but is also on ui-not-on-ci.txt']);
  // A misspelt CI name: the real class leaves CI and the misspelling runs nothing; both are reported.
  const typo = new Set([...fewer, some.slice(0, -1)]);
  assert.deepEqual(problems(classes, typo, off).sort(), [some + ' is in no CI list and not on ui-not-on-ci.txt', some.slice(0, -1) + ' is in a CI list but is no test class in ios/KosmosUITests'].sort());
  // A class listed twice, and the parser's tolerance of an indented comment and Windows line endings.
  const t = notOnCi('A: one\r\n  # an indented note\r\nA: again\n');
  assert.deepEqual([[...t.keys()], t.twice], [['A'], ['A']]);
});

test('kosmos#9815: the ios workflow runs both arms, each in both halves (else a listed class still runs nowhere)', () => {
  // Review 1: the printed lists are what CI runs only while ios.yml calls each arm with each half. The halves' own tests
  // (ios.ui-sample-shard-8453 and -9582) check each job's matrix; this checks the two calls exist together.
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  assert.match(y, /ios\/tools\/ui-sample\.sh --shard "\$\{\{ matrix\.shard \}\}"/, 'the plain arm is not run by shard');
  assert.match(y, /ios\/tools\/ui-sample\.sh --uikit --shard "\$\{\{ matrix\.shard \}\}"/, 'the --uikit arm is not run by shard');
  assert.equal((y.match(/shard: \["1\/2", "2\/2"\]/g) || []).length, 2, 'the two jobs do not each run both halves');
});
