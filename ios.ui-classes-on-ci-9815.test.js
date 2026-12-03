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
  const m = new Map(); const twice = []; let last = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    // Review 2: an indented line carries on the reason above it (the file wraps at 120 characters).
    if (/^[ \t]/.test(raw) && last) { m.set(last, (m.get(last) + ' ' + line).trim()); continue; }
    const i = line.indexOf(':');
    const c = i < 0 ? line : line.slice(0, i).trim();
    if (m.has(c)) twice.push(c);
    m.set(c, i < 0 ? '' : line.slice(i + 1).trim()); last = c;
  }
  m.twice = twice;
  return m;
}
// Review 1: the test classes are read from their declarations, not from file names: one file can hold several
// (SignInUITests.swift holds BoardCheckTests and TOTPTests too), and a class need not match its file's name. A test class
// is an XCTestCase descendant that no other class inherits from (DuoPanesCase is a shared base: its subclasses run).
// Review 2: every folder under the target (Xcode compiles a synchronised folder, subfolders too); attributes and access
// words before `class` (@MainActor public final class X), and a base type on the next line; block comments are dropped
// first, so a declaration quoted in one is not read as a class.
const DECL = /^[ \t]*(?:@\w+(?:\([^)\n]*\))?\s+)*(?:(?:final|public|open|internal|private|fileprivate)\s+)*class\s+(\w+)\s*:\s*(\w+)/gm;
function testClasses(dir) {
  const base = new Map();
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((n) => String(n).endsWith('.swift'))) {
    const src = fs.readFileSync(path.join(dir, String(f)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of src.matchAll(DECL)) base.set(m[1], m[2]);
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
  const w = notOnCi('A: one\n  two\nB: three\n');
  assert.deepEqual([...w.entries()], [['A', 'one two'], ['B', 'three']]);
});

// Review 2: one job's lines, from its key to the next job's, with comment lines removed, so a comment cannot pass.
function job(y, name) {
  const lines = y.split('\n'); const i = lines.indexOf('  ' + name + ':');
  if (i < 0) return '';
  let j = i + 1; while (j < lines.length && !/^  [A-Za-z0-9_-]+:\s*$/.test(lines[j])) j++;
  return lines.slice(i, j).filter((l) => !/^\s*#/.test(l)).join('\n');
}
// The run line of an arm: ui-sample.sh with --shard and, for the UIKit arm only, --uikit.
function runsArm(block, uikit) {
  return block.split('\n').some((l) => /ios\/tools\/ui-sample\.sh .*--shard "\$\{\{ matrix\.shard \}\}"/.test(l) && /--uikit\b/.test(l) === uikit);
}
test('kosmos#9815: the ios workflow runs both arms, each in both halves (else a listed class still runs nowhere)', () => {
  // Review 1: the printed lists are what CI runs only while ios.yml calls each arm with each half.
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  for (const [name, uikit] of [['ui', false], ['uikit', true]]) {
    const b = job(y, name);
    assert.ok(b, 'CONTROL: the ' + name + ' job was not found');
    assert.ok(/^\s+shard: \["1\/2", "2\/2"\]\s*$/m.test(b), 'the ' + name + ' job does not run both halves');
    assert.ok(runsArm(b, uikit), 'the ' + name + ' job does not run its arm by shard');
  }
  // CONTROL: the same reads turn red on a commented-out run line and on the wrong arm.
  const b = job(y, 'ui');
  const commented = b.split('\n').map((l) => (/ui-sample\.sh/.test(l) && !/^\s*#/.test(l) ? l.replace(/^(\s*)/, '$1# ') : l)).join('\n');
  assert.equal(runsArm(job('  ui:\n' + commented.split('\n').slice(1).join('\n'), 'ui'), false), false, 'a commented-out run line passed');
  assert.equal(runsArm(b, true), false, 'the plain job read as running the UIKit arm');
});

test('kosmos#9815: CONTROL, declarations are found in subfolders, after attributes, and not inside a block comment', () => {
  const d = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'uiclasses-'));
  fs.mkdirSync(path.join(d, 'Sub'));
  fs.writeFileSync(path.join(d, 'Sub', 'A.swift'), '@MainActor public final class NestedUITests: XCTestCase {}\n');
  fs.writeFileSync(path.join(d, 'B.swift'), 'class Base: XCTestCase {}\nfinal class Kid:\n  Base {}\n/*\nfinal class QuotedUITests: XCTestCase {}\n*/\n');
  assert.deepEqual(testClasses(d).sort(), ['Kid', 'NestedUITests']);
});
