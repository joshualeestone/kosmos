'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9815: every iPhone UI test class either runs on CI or says why it does not. A class named by no CI arm
   cannot fail a count or a test, so it reads as covered because its file exists (nine classes, 33 tests, were found
   that way). The CI classes are read from ui-sample.sh's own printed lists (UI_SAMPLE_PRINT_CLASSES=1), the lists the
   ios workflow runs, not from a search for the name: a class named only in a comment or in a script no workflow calls
   (ui-signin.sh) runs nowhere. The lists are read whole, without --shard: ios.ui-sample-shard-8453 and -9582 prove
   the two halves of each arm are exactly its whole list. */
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
    const env = { ...process.env, UI_SAMPLE_PRINT_CLASSES: '1' };
    const r = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env });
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
// (SignInUITests.swift holds BoardCheckTests and TOTPTests too), and a class need not match its file's name.
// Review 2: every folder under the target (Xcode compiles a synchronised folder, subfolders too); attributes and access
// words before `class` (@MainActor public final class X), and a base type on the next line.
// Review 3: comments are not stripped (a "/*" in a string or a line comment would swallow real code and hide a class).
// Review 4: every base a name is declared with is kept, so a declaration quoted in a comment or a string can only add
// a class (and turn the guard red), never replace a real one's base and hide it. Generic classes (X<T>) and a
// module-qualified base (XCTest.XCTestCase) are read too.
const DECL = new RegExp('^[ \\t]*(?:@\\w+(?:\\([^)\\n]*\\))?\\s+)*' +
  '(?:(?:final|public|open|internal|private|fileprivate)\\s+)*' +
  'class\\s+(\\w+)(?:<[^>\\n]*>)?\\s*:\\s*(?:\\w+\\.)?(\\w+)', 'gm');
// Review 3: shared bases with no tests of their own, by name. Every other XCTestCase descendant is a test class, even
// one another class inherits from, so a subclass cannot take its parent out of the check. A new shared base shows up
// red ("in no CI list"), and is added here.
const BASES = new Set(['DuoPanesCase']);
function testClasses(dir) {
  const base = new Map();
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((n) => String(n).endsWith('.swift'))) {
    const src = fs.readFileSync(path.join(dir, String(f)), 'utf8');
    for (const m of src.matchAll(DECL)) (base.get(m[1]) || base.set(m[1], new Set()).get(m[1])).add(m[2]);
  }
  const isTest = (c, seen = new Set()) => !seen.has(c) && seen.add(c) &&
    [...(base.get(c) || [])].some((b) => b === 'XCTestCase' || isTest(b, seen));
  return [...base.keys()].filter((c) => isTest(c) && !BASES.has(c));
}
const UNLISTED = ' is in no CI list and not on ui-not-on-ci.txt';
const NOCLASS = ' is in a CI list but is no test class in ios/KosmosUITests';
const GONE = ' is on ui-not-on-ci.txt but is no test class in ios/KosmosUITests';
// The rule itself, separate from the repo so the control can hand it a made-up class.
function problems(classes, ci, off) {
  const out = [];
  for (const c of classes) {
    if (ci.has(c) && off.has(c)) out.push(c + ' runs on CI but is also on ui-not-on-ci.txt');
    else if (!ci.has(c) && !off.has(c)) out.push(c + UNLISTED);
  }
  for (const [c, why] of off) {
    if (!classes.includes(c)) out.push(c + GONE);
    else if (!why) out.push(c + ' is on ui-not-on-ci.txt with no reason');
  }
  for (const c of off.twice || []) out.push(c + ' is on ui-not-on-ci.txt twice');
  // Review 1: a CI name with no class behind it (a misspelling in classes=) runs nothing, and the real class is then
  // off CI.
  for (const c of ci) if (!classes.includes(c)) out.push(c + NOCLASS);
  return out;
}

test('kosmos#9815: every UI test class runs on a CI arm or is on ui-not-on-ci.txt with a reason', () => {
  const classes = testClasses(DIR);
  const ci = ciClasses();
  const off = notOnCi(fs.readFileSync(LIST, 'utf8'));
  assert.ok(classes.length > 40, 'CONTROL: only ' + classes.length + ' test classes were found');
  assert.ok(classes.includes('TOTPTests') && !classes.includes('DuoPanesCase'),
    'CONTROL: a second class in a file was missed, or a shared base was counted');
  assert.ok(ci.size > 40, 'CONTROL: the CI arms printed only ' + ci.size + ' classes');
  assert.ok(off.size > 5, 'CONTROL: ui-not-on-ci.txt read as ' + off.size + ' classes');
  assert.deepEqual(problems(classes, ci, off), []);
});

test('kosmos#9815: CONTROL, the rule turns red on each way a class can go missing', () => {
  const classes = testClasses(DIR);
  const ci = ciClasses();
  const off = notOnCi(fs.readFileSync(LIST, 'utf8'));
  // A new class file that nobody listed. (Its complaint is spelled out in full, so a change to the message is seen.)
  assert.deepEqual(problems([...classes, 'MadeUpNewUITests'], ci, off),
    ['MadeUpNewUITests is in no CI list and not on ui-not-on-ci.txt']);
  // A class dropped from the CI lists (as a slip in ui-sample.sh's classes= would).
  const some = [...ci][0];
  const fewer = new Set([...ci].filter((c) => c !== some));
  assert.deepEqual(problems(classes, fewer, off), [some + UNLISTED]);
  // A by-hand line with no reason, and one for a class that no longer exists.
  const bare = new Map(off); const first = [...off.keys()][0]; bare.set(first, '');
  assert.deepEqual(problems(classes, ci, bare), [first + ' is on ui-not-on-ci.txt with no reason']);
  const gone = new Map(off); gone.set('RemovedLongAgoUITests', 'by hand');
  assert.deepEqual(problems(classes, ci, gone), ['RemovedLongAgoUITests' + GONE]);
  // A class that joins a CI half but keeps its by-hand line.
  const both = new Set([...ci, first]);
  assert.deepEqual(problems(classes, both, off), [first + ' runs on CI but is also on ui-not-on-ci.txt']);
  // A misspelt CI name: the real class leaves CI and the misspelling runs nothing; both are reported.
  const typo = new Set([...fewer, some.slice(0, -1)]);
  assert.deepEqual(problems(classes, typo, off).sort(), [some + UNLISTED, some.slice(0, -1) + NOCLASS].sort());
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
// The step (from its "- " line to the next one) whose lines contain `what`.
function stepOf(block, what) {
  const steps = block.split(/\n(?=\s+- )/);
  return steps.find((st) => st.includes(what) && /^\s+- /.test(st)) || '';
}
// The run line of an arm: ui-sample.sh with --shard and, for the UIKit arm only, --uikit, read without any trailing
// shell comment (review 3: a "# not --uikit" note would flip the answer).
function runsArm(block, uikit) {
  return block.split('\n').map((l) => l.replace(/\s#.*$/, '')).some((l) =>
    /ios\/tools\/ui-sample\.sh .*--shard "\$\{\{ matrix\.shard \}\}"/.test(l) && /--uikit\b/.test(l) === uikit);
}
test('kosmos#9815: the ios workflow runs both arms, each in both halves (else a listed class runs nowhere)', () => {
  // Review 1: the printed lists are what CI runs only while ios.yml calls each arm with each half.
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  for (const [name, uikit] of [['ui', false], ['uikit', true]]) {
    const b = job(y, name);
    assert.ok(b, 'CONTROL: the ' + name + ' job was not found');
    assert.ok(/^\s+shard: \["1\/2", "2\/2"\]\s*$/m.test(b), 'the ' + name + ' job does not run both halves');
    assert.ok(runsArm(b, uikit), 'the ' + name + ' job does not run its arm by shard');
    // Review 3: nothing that stops the job or a half from running (a job-level if:, a matrix exclude:).
    assert.ok(!/^    if:/m.test(b) && !/^\s+exclude:/m.test(b), 'the ' + name + ' job has an if: or a matrix exclude:');
    // Review 4: nor an if: on the step that runs the arm (other steps, such as the upload on failure, may have one).
    const step = stepOf(b, 'ui-sample.sh');
    assert.ok(step.includes('--shard'), 'CONTROL: the ' + name + ' job\'s run step was not found');
    // Review 5: also as the step's first key (- if:), and no continue-on-error, which turns a red run green.
    assert.ok(!/^\s+(?:- )?(?:if|continue-on-error):/m.test(step), 'the ' + name + ' job\'s run step has an if: or a ' +
      'continue-on-error:');
  }
  // CONTROL: the same reads turn red on a commented-out run line, on the wrong arm, and on a trailing comment.
  const b = job(y, 'ui');
  const lines = b.split('\n');
  const commented = lines.map((l) => (/ui-sample\.sh/.test(l) ? l.replace(/^(\s*)/, '$1# ') : l)).join('\n');
  assert.equal(runsArm(job(commented, 'ui'), false), false, 'a commented-out run line passed');
  assert.equal(runsArm(b, true), false, 'the plain job read as running the UIKit arm');
  const noted = lines.map((l) => (/ui-sample\.sh/.test(l) ? l + ' # not --uikit' : l)).join('\n');
  assert.equal(runsArm(noted, false), true, 'a trailing comment changed which arm the plain job runs');
});

test('kosmos#9815: CONTROL, declarations are found in subfolders, after attributes, past a "/*" in a string', () => {
  const d = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'uiclasses-'));
  fs.mkdirSync(path.join(d, 'Sub'));
  fs.writeFileSync(path.join(d, 'Sub', 'A.swift'), '@MainActor public final class NestedUITests: XCTestCase {}\n');
  // A test class with a subclass stays a test class; only a named shared base is left out. A "/*" in a string does
  // not hide the class after it.
  fs.writeFileSync(path.join(d, 'B.swift'), 'class Base: XCTestCase {}\nfinal class Kid:\n  Base {}\n' +
    'let s = "/*"\nclass DuoPanesCase: XCTestCase {}\nfinal class AfterUITests: DuoPanesCase {}\n// */\n' +
    // Review 4: a generic class and a module-qualified base; and a later quoted declaration of Kid with another base,
    // which must not take Kid out.
    'class GenUITests<T>: XCTest.XCTestCase {}\nlet q = """\nclass Kid: NSObject {}\n"""\n');
  assert.deepEqual(testClasses(d).sort(), ['AfterUITests', 'Base', 'GenUITests', 'Kid', 'NestedUITests']);
});
