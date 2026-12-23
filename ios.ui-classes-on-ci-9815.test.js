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
  '(?:(?:final|public|open|internal|package|private|fileprivate)\\s+)*' +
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
// What would stop an arm running on CI, as a list of complaints (empty when it runs). Review 1: the printed lists are
// what CI runs only while ios.yml calls each arm with each half. Review 3: no job-level if: or matrix exclude:.
// Review 4/5: no if: or continue-on-error on the run step (other steps, such as the upload on failure, may have one),
// also as the step's first key. Review 6: no job-level continue-on-error either; the arm needs only uibuild.
// kosmos#9889 C: main skips its iPhone run on an ios tree a green pull request run already tested, so uibuild has
// route's skip and each arm follows uibuild's result. A listed class still ran on CI, on that pull request. Those two
// conditions, exactly as written, are the only ones allowed: any other if: is a way for a class to run nowhere.
// kosmos#9889 fix 5: uibuild is also skipped on a pull request push that route's ui step finds is neither the pull
// request's first run nor ui-ready. A listed class still runs on CI: on that first run, on a ui-ready run, or on main
// after the merge (route's ui step never skips a push to main, and main's run tests the UI unless it finds a green
// record for that tree). A skipped head is marked ios-tested-tree failure, but whether that blocks a merge is branch
// protection's and the merge pool's, not this repo's. What this guard cannot see is the ui step itself: that it
// answers false only on a pull request is held by tools/test-ci-ios-uiready-9889.sh, not here.
const ARM_IF = "if: ${{ !cancelled() && needs.uibuild.result == 'success' }}";
const UIBUILD_IF = "if: ${{ !cancelled() && needs.route.outputs.skip != 'true' && needs.route.outputs.ui != 'false' }}";
// An allowed line must also end the condition: the next line is the job's next key, so a continuation cannot add to it.
const otherIf = (block, allowed) => {
  const L = block.split('\n');
  return L.some((l, i) => /^    if:/.test(l) &&
    (l.trim() !== allowed || (i + 1 < L.length && !/^    [A-Za-z0-9_-]+:/.test(L[i + 1]))));
};
function armProblems(y, name, uikit) {
  const b = job(y, name);
  if (!b) return ['the ' + name + ' job was not found'];
  const out = [];
  if (!/^\s+shard: \["1\/2", "2\/2"\]\s*$/m.test(b)) out.push('the ' + name + ' job does not run both halves');
  if (!runsArm(b, uikit)) out.push('the ' + name + ' job does not run its arm by shard');
  if (otherIf(b, ARM_IF) || /^    continue-on-error:/m.test(b) || /^\s+exclude:/m.test(b)) {
    out.push('the ' + name + ' job has an if: of its own, a continue-on-error: or a matrix exclude:');
  }
  const needs = (b.match(/^    needs:\s*(.*)$/m) || [])[1];
  // kosmos#11018: route too, for where each half runs. Its result is read nowhere in ARM_IF, so a failed route skips
  // no arm (the half then runs on macos-latest); any other job beside uibuild could skip it.
  if (needs !== undefined && !['uibuild', '[route, uibuild]'].includes(needs.trim())) out.push('the ' + name + ' job needs more than uibuild');
  if (otherIf(job(y, 'uibuild'), UIBUILD_IF)) out.push('uibuild has an if: other than the skip on a tree already tested');
  const step = stepOf(b, 'ui-sample.sh');
  if (!step.includes('--shard')) out.push('the ' + name + ' job\'s run step was not found');
  else if (/^\s+(?:- )?(?:if|continue-on-error):/m.test(step)) {
    out.push('the ' + name + ' job\'s run step has an if: or a continue-on-error:');
  }
  return out;
}
test('kosmos#9815: the ios workflow runs both arms, each in both halves (else a listed class runs nowhere)', () => {
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  assert.ok(job(y, 'uibuild'), 'CONTROL: the uibuild job was not found');
  assert.deepEqual(armProblems(y, 'ui', false), []);
  assert.deepEqual(armProblems(y, 'uikit', true), []);
});

test('kosmos#9815: CONTROL, each workflow rule turns red on its own change to the real ios.yml', () => {
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  const L = y.split('\n');
  const at = (key) => L.indexOf('  ' + key + ':');
  const runLine = L.findIndex((l) => /ui-sample\.sh --uikit --shard/.test(l) && !/^\s*#/.test(l));
  let stepLine = runLine; while (!/^\s+- /.test(L[stepLine])) stepLine--;
  const pad = (n) => ' '.repeat(L[stepLine].search(/\S/) + n);
  const edit = (i, line) => [...L.slice(0, i + 1), line, ...L.slice(i + 1)].join('\n');
  const swap = (i, line) => L.map((l, k) => (k === i ? line : l)).join('\n');
  const one = (yy) => armProblems(yy, 'uikit', true);
  assert.deepEqual(one(edit(at('uikit'), '    if: false')),
     ['the uikit job has an if: of its own, a continue-on-error: or a matrix exclude:']);
  assert.deepEqual(one(edit(at('uikit'), '    continue-on-error: true')),
    ['the uikit job has an if: of its own, a continue-on-error: or a matrix exclude:']);
  assert.deepEqual(one(edit(at('uibuild'), '    if: false')), ['uibuild has an if: other than the skip on a tree already tested']);
  // kosmos#9889 C: the allowed conditions, each swapped for another, turn red (and as written they are green, above).
  const endOf = (key) => { let j = at(key) + 1; while (j < L.length && !/^  [A-Za-z0-9_-]+:\s*$/.test(L[j])) j++; return j; };
  const ifOf = (key) => L.findIndex((l, k) => k > at(key) && k < endOf(key) && /^    if:/.test(l));
  assert.ok(ifOf('uikit') > at('uikit') && ifOf('uibuild') > at('uibuild'), 'CONTROL: the if: lines were not found');
  assert.deepEqual(one(swap(ifOf('uikit'), "    if: ${{ github.event_name == 'pull_request' }}")),
    ['the uikit job has an if: of its own, a continue-on-error: or a matrix exclude:']);
  assert.deepEqual(one(swap(ifOf('uibuild'), "    if: ${{ github.event_name == 'pull_request' }}")),
    ['uibuild has an if: other than the skip on a tree already tested']);
  // A continuation line under an allowed condition (review: the first line alone would still match).
  assert.deepEqual(one(edit(ifOf('uikit'), '      && false')),
    ['the uikit job has an if: of its own, a continue-on-error: or a matrix exclude:']);
  const needsLine = L.findIndex((l, k) => k > at('uikit') && /^    needs:/.test(l));
  assert.deepEqual(one(swap(needsLine, '    needs: [route, uibuild, build]')), ['the uikit job needs more than uibuild']);
  assert.deepEqual(one(edit(stepLine, pad(2) + 'if: false')),
     ['the uikit job\'s run step has an if: or a continue-on-error:']);
  assert.deepEqual(one(edit(stepLine, pad(2) + 'continue-on-error: true')),
    ['the uikit job\'s run step has an if: or a continue-on-error:']);
  assert.deepEqual(one(swap(stepLine, L[stepLine].replace('- name:', '- if: false\n' + pad(2) + 'name:'))),
    ['the uikit job\'s run step has an if: or a continue-on-error:']);
  const shardLine = L.findIndex((l, k) => k > at('uikit') && /^\s+shard: \[/.test(l));
  assert.deepEqual(one(swap(shardLine, L[shardLine].replace(', "2/2"', ''))),
     ['the uikit job does not run both halves']);
  // A commented-out run line, the wrong arm, and a trailing comment.
  assert.deepEqual(one(swap(runLine, L[runLine].replace(/^(\s*)/, '$1# '))),
    ['the uikit job does not run its arm by shard', 'the uikit job\'s run step was not found']);
  assert.deepEqual(armProblems(y, 'ui', true), ['the ui job does not run its arm by shard']);
  // Review 7: on the plain arm, where a trailing note naming --uikit would make it read as the UIKit arm.
  const uiRun = L.findIndex((l) => /ui-sample\.sh --shard/.test(l) && !/--uikit/.test(l) && !/^\s*#/.test(l));
  assert.ok(uiRun > at('ui') && uiRun < at('uikit'), 'CONTROL: the ui job\'s run line was not found');
  assert.deepEqual(armProblems(swap(uiRun, L[uiRun] + ' # was --uikit'), 'ui', false), []);
  assert.deepEqual(armProblems(edit(at('ui'), '    if: false'), 'ui', false),
    ['the ui job has an if: of its own, a continue-on-error: or a matrix exclude:']);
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

// kosmos#11770: DuoTabsUITests and DuoPanesUITests, which ui-not-on-ci.txt says run in ios-duo.yml (named here, not read
// from that file), must be run there, or those lines read as covered.
// A step found by its name must hold each pinned line whole, once, outside a comment. The job's if: and each step's if:
// are pinned too; the job keeps its three matrix rows, with no exclude: and no continue-on-error:. DuoPanesUITests has
// one want=, its test count, so a test added to the class cannot leave the count short.
const JOB_IF = [
  "    if: >-",
  "      github.event.pull_request.head.repo.full_name == github.repository &&",
  "      contains(github.event.pull_request.labels.*.name, 'ui-ready') &&",
  "      (github.event.action != 'labeled' || github.event.label.name == 'ui-ready')",
].join('\n');
const DUO_ROWS = ['{ xcode: "27.0", arm: duo }', '{ xcode: "27.2", arm: duo }', '{ xcode: "27.2", arm: phone }'];
const DUO_STEPS = {
  'DuoTabsUITests on the': {
    ifs: [],
    lines: [
      'only=KosmosUITests/DuoTabsUITests; want=3',   // kosmos#11800: testWorkingRowKeepsTheWholeName
      'if [ "$ARM" = phone ]; then expect=phone; only=KosmosUITests/DuoTabsUITests/testPhoneSidewaysKeepsTheBar; want=1; fi',
      '-only-testing:"$only" -resultBundlePath "$RUNNER_TEMP/duo.xcresult" > "$RUNNER_TEMP/duo.log" 2>&1 || rc=$?',
      'n="$(grep -c -E "Test Case .*DuoTabsUITests.* passed" "$RUNNER_TEMP/duo.log" || true)"',
      '[ "$rc" -eq 0 ] && [ "$n" -eq "$want" ] && [ "$asserted" = yes ] || { tail -60 "$RUNNER_TEMP/duo.log"; exit 1; }',
    ],
  },
  'DuoPanesUITests on the': {
    ifs: ["if: ${{ !cancelled() && steps.build.outcome == 'success' && matrix.arm == 'phone' }}"],
    lines: [
      '-only-testing:KosmosUITests/DuoPanesUITests -resultBundlePath "$RUNNER_TEMP/panes.xcresult" > "$RUNNER_TEMP/panes.log" 2>&1 || rc=$?',
      'n="$(grep -c -E "Test Case .*DuoPanesUITests.* passed" "$RUNNER_TEMP/panes.log" || true)"',
      '[ "$rc" -eq 0 ] && [ "$n" -eq "$want" ] || { tail -60 "$RUNNER_TEMP/panes.log"; exit 1; }',
    ],
  },
};
function duoProblems(y, panesTests) {
  const out = [];
  if (!y.includes(JOB_IF + '\n')) out.push('the duo job\'s if: is not the ui-ready one');
  if (/^    continue-on-error:/m.test(y)) out.push('the duo job has a continue-on-error:');
  for (const row of DUO_ROWS) if (!new RegExp('^\\s+- ' + row.replace(/[{}.]/g, '\\$&') + '\\s*$', 'm').test(y)) out.push('the duo job has no row ' + row);
  if (/^\s+exclude:/m.test(y)) out.push('the duo job\'s matrix has an exclude:');
  const steps = y.split(/\n(?=\s+- (?:name|uses):)/);
  for (const [name, want] of Object.entries(DUO_STEPS)) {
    const step = steps.find((st) => st.trimStart().startsWith('- name: ' + name));
    if (!step) { out.push('ios-duo.yml has no step "' + name + '"'); continue; }
    const live = step.split('\n').filter((l) => !/^\s*#/.test(l)).map((l) => l.trim());
    const ifs = live.filter((l) => l.startsWith('if:'));
    if (JSON.stringify(ifs) !== JSON.stringify(want.ifs)) out.push('the "' + name + '" step has the if: ' + JSON.stringify(ifs));
    if (live.some((l) => l.startsWith('continue-on-error:'))) out.push('the "' + name + '" step has a continue-on-error:');
    for (const line of want.lines) if (live.filter((l) => l === line).length !== 1) out.push('the "' + name + '" step lacks: ' + line);
  }
  const panes = steps.find((st) => st.trimStart().startsWith('- name: DuoPanesUITests on the')) || '';
  const wants = panes.split('\n').filter((l) => !/^\s*#/.test(l) && /\bwant=/.test(l)).map((l) => l.trim());
  if (wants.length !== 1) out.push('the DuoPanesUITests step sets want= ' + wants.length + ' times');
  else if (wants[0] !== 'want=' + panesTests + '; rc=0') out.push('the DuoPanesUITests step wants ' + wants[0] + ' of ' + panesTests + ' tests');
  return out;
}
test('kosmos#11770: ios-duo.yml runs DuoTabsUITests and all of DuoPanesUITests, as ui-not-on-ci.txt says', () => {
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios-duo.yml'), 'utf8');
  const n = (fs.readFileSync(path.join(DIR, 'DuoPanesUITests.swift'), 'utf8').match(/^\s+func test\w*\(/gm) || []).length;
  assert.ok(n > 0, 'CONTROL: no tests found in DuoPanesUITests.swift');
  assert.deepEqual(duoProblems(y, n), []);
  // CONTROL: every pinned line, taken out on its own, turns the check red, and only for that line.
  const once = (from, to) => { assert.equal(y.split(from).length, 2, 'CONTROL: ' + from + ' is not in ios-duo.yml once'); return y.replace(from, to); };
  for (const [name, want] of Object.entries(DUO_STEPS)) {
    for (const line of want.lines) {
      assert.deepEqual(duoProblems(once(line, 'true'), n), ['the "' + name + '" step lacks: ' + line]);
    }
  }
  assert.deepEqual(duoProblems(once(JOB_IF, '    if: true'), n), ['the duo job\'s if: is not the ui-ready one']);
  assert.deepEqual(duoProblems(once(DUO_STEPS['DuoPanesUITests on the'].ifs[0], 'if: false'), n),
    ['the "DuoPanesUITests on the" step has the if: ["if: false"]']);
  const L = y.split('\n');
  const add = (stepName, line) => { const i = L.findIndex((l) => l.trim().startsWith('- name: ' + stepName));
    assert.ok(i > 0, 'CONTROL: no step ' + stepName); return [...L.slice(0, i + 1), L[i].replace(/- name:.*/, '  ' + line), ...L.slice(i + 1)].join('\n'); };
  assert.deepEqual(duoProblems(add('DuoTabsUITests on the', 'if: false'), n), ['the "DuoTabsUITests on the" step has the if: ["if: false"]']);
  assert.deepEqual(duoProblems(add('DuoPanesUITests on the', 'continue-on-error: true'), n), ['the "DuoPanesUITests on the" step has a continue-on-error:']);
  assert.deepEqual(duoProblems(y, n + 1), ['the DuoPanesUITests step wants want=' + n + '; rc=0 of ' + (n + 1) + ' tests']);
  assert.deepEqual(duoProblems(once('want=' + n + '; rc=0', 'want=' + n + '; rc=0\n          want=$n'), n),
    ['the DuoPanesUITests step sets want= 2 times']);
  for (const row of DUO_ROWS) assert.deepEqual(duoProblems(once('          - ' + row + '\n', ''), n), ['the duo job has no row ' + row]);
  assert.deepEqual(duoProblems(once('        include:\n', '        exclude:\n          - { arm: phone }\n        include:\n'), n),
    ["the duo job's matrix has an exclude:"]);
  // A pinned line kept but made harmless (its verdict always true) is red too: the match is the whole line.
  const verdict = DUO_STEPS['DuoPanesUITests on the'].lines[2];
  assert.deepEqual(duoProblems(once(verdict, verdict + ' || true'), n), ['the "DuoPanesUITests on the" step lacks: ' + verdict]);
  const jobLimit = /^    timeout-minutes:.*\n/m.exec(y);
  assert.ok(jobLimit, 'CONTROL: the duo job has no timeout-minutes: line');
  assert.deepEqual(duoProblems(once(jobLimit[0], jobLimit[0] + '    continue-on-error: true\n'), n), ['the duo job has a continue-on-error:']);
});
