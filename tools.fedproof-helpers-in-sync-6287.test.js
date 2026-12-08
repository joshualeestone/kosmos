'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#6287: tools/family-e2e-6239.js (#6239's end-to-end proof) carries a copy of tools/fed-own-e2e.js's (#4693)
 * harness helpers: the sandbox and free-port logic, process start, teardown and the orphan sweep, the HTTP helper,
 * dev-code reading and boardSignin. A fix made in one copy must reach the other, or one proof keeps a bug the other
 * lost.
 *
 * The card proposed extracting them into a shared module. Decided against (on the card, and in
 * .claude/plans/proofharness-6287.md): the helpers close
 * over each harness's own module state (results, halted, the process table, the sandbox), so sharing them means a
 * factory, and re-proving every harness against freshly built relay binaries (decided when there were two files; there
 * are four now). This guard keeps the copies identical instead: change one, and this fails until the others match.
 *
 * Each helper is cut from its definition line to the first line that is exactly `}` (how a top-level function ends in
 * these files), or is its own line when it is a one-liner. The module state the helpers share (the process list, the
 * teardown flags, the exit handler, SCREEN) is cut the same way, to the first line that is exactly `});` or the
 * statement's own line. Lines that are only a `//` comment are left out of the comparison, so one copy may explain
 * more than the other; code may not differ. A trailing `// ...` on a code line, and a block comment, ARE compared.
 *
 * Identical code is not identical behaviour: some inputs differ between the harnesses on purpose, and are not
 * guarded. They are BIN_DIR and BIN (where the binaries are; fed-own falls back to a default, family exits without
 * one), SANDBOX (its temp prefix), freePort's range, boardEnv, startBoard, main, and the uncaughtException,
 * unhandledRejection and signal handlers (family labels each failure for its step table). ownedAlive's orphan sweep
 * matches command lines against BIN and SANDBOX, so the same code sweeps each harness's own paths. Every name must
 * be found exactly once in the original and in each copy (family, companybackup, fed-two), and no cut may run
 * past MAX_LINES, so a rename, a removal or a wrong cut fails here rather than shrinking what is compared.
 *
 *   node --test tools.fedproof-helpers-in-sync-6287.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FED = path.join(__dirname, 'tools', 'fed-own-e2e.js');
const FAMILY = path.join(__dirname, 'tools', 'family-e2e-6239.js');
// kosmos#8529: a third copy, the company backup proof, made from FAMILY. Held to the same helpers.
const COMPANY = path.join(__dirname, 'tools', 'companybackup-e2e-8529.js');
// kosmos#9740: a fourth copy, the two-account proof, made from FED.
const TWO = path.join(__dirname, 'tools', 'fed-two-e2e-9740.js');
// kosmos#7404: a fifth copy, the personal backup drill, made from COMPANY.
const PBDRILL = path.join(__dirname, 'tools', 'personalbackup-drill-7404.js');

/* The helpers whose code is the same in the original and every copy (measured 2026-10-16 on main; ownedAlive, the orphan sweep,
   differs only by a comment). freePort, boardEnv, startBoard and main differ on purpose (each harness's own boards
   and ports) and are not here. */
const SHARED = [
  'chk', 'info', 'sleep', 'waitFor', 'fedproofPortFreeOn', 'fedproofPortFree', 'start', 'fedproofReadLog', 'stripAnsi',
  'serviceEnv', 'psTable', 'descendantsOf', 'alive', 'stopPids', 'isLive', 'ownedDescendants', 'ownedAlive',
  'fedproofCleanup', 'http', 'devCodes', 'nextCode', 'boardSignin', 'fedproofFinish',
];
/* The module state those helpers read and write, by the start of its first line. */
const SHARED_STATE = [
  'let stopping =', 'const started =', 'const taken =', 'let cleaned =', 'let cleanedDone =', "process.on('exit',",
  'const SCREEN =', 'let finishing =', 'const KEEP =', 'const LOGS =', 'const T0 =', 'const results =', 'let halted =',
  'let coord =',
];
/* No helper or statement here is longer than this; a cut that is, ran past its end. */
const MAX_LINES = 40;

/* The code of a cut, without the lines that are only a `//` comment. (A template-literal line starting with `//` would
   be dropped too; no cut holds one today.) */
const code = (text) => text.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

/** Every top-level statement starting with `prefix`, each as its text (to the first `});` line, or its own line). A
    multi-line `const X = {` ending in `};` would run on, and the MAX_LINES cap would fail it: add a terminator then. */
function statements(src, prefix) {
  const lines = src.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith(prefix)) continue;
    if (!lines[i].trimEnd().endsWith('{')) { out.push(lines[i]); continue; }
    let j = i + 1;
    while (j < lines.length && lines[j] !== '});') j += 1;
    out.push(lines.slice(i, j + 1).join('\n'));
  }
  return out;
}

/** Every top-level definition of `name` in `src`, each as its text. */
function definitions(src, name) {
  const lines = src.split('\n');
  const head = new RegExp('^(?:async\\s+)?function\\s+' + name + '\\s*\\(|^const\\s+' + name + '\\s*=');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!head.test(lines[i])) continue;
    const line = lines[i].trimEnd();
    if (line.endsWith(';') || (line.endsWith('}') && !line.endsWith('{}') && line.split('{').length === line.split('}').length)) {
      out.push(lines[i]);
      continue;
    }
    let j = i + 1;
    while (j < lines.length && lines[j] !== '}') j += 1;
    out.push(lines.slice(i, j + 1).join('\n'));
  }
  return out;
}

test('kosmos#6287: the extractor sees a one-character change (control)', () => {
  const a = 'function f(x) {\n  return x + 1;\n}\nconst g = (y) => y;\n';
  const b = 'function f(x) {\n  return x + 2;\n}\nconst g = (y) => y;\n';
  assert.equal(definitions(a, 'f').length, 1);
  assert.notEqual(definitions(a, 'f')[0], definitions(b, 'f')[0], 'a changed body read as the same');
  assert.equal(definitions(a, 'g')[0], definitions(b, 'g')[0]);
  assert.equal(definitions(a, 'missing').length, 0);
  // A comment-only line may differ; code may not.
  assert.equal(code(definitions('function h() {\n  // one\n  return 1;\n}\n', 'h')[0]),
    code(definitions('function h() {\n  // two, longer\n  return 1;\n}\n', 'h')[0]));
  const s1 = "process.on('exit', () => {\n  a();\n});\nconst X = 1;\n";
  const s2 = "process.on('exit', () => {\n  b();\n});\nconst X = 1;\n";
  assert.notEqual(statements(s1, "process.on('exit',")[0], statements(s2, "process.on('exit',")[0]);
  assert.equal(statements(s1, 'const X =')[0], 'const X = 1;');
});

/* Each copy against fed-own-e2e.js, the original: a fix to one copy must be made to every other. */
for (const [title, file] of [
  ['kosmos#6287: the shared harness helpers are identical in fed-own-e2e.js and family-e2e-6239.js', FAMILY],
  ['kosmos#8529: the shared harness helpers are identical in fed-own-e2e.js and companybackup-e2e-8529.js', COMPANY],
  ['kosmos#9740: the shared harness helpers are identical in fed-own-e2e.js and fed-two-e2e-9740.js', TWO],
  ['kosmos#7404: the shared harness helpers are identical in fed-own-e2e.js and personalbackup-drill-7404.js', PBDRILL],
]) {
  test(title, () => {
    const fed = fs.readFileSync(FED, 'utf8');
    const copy = fs.readFileSync(file, 'utf8');
    const rel = path.relative(__dirname, file);
    for (const name of SHARED) {
      const a = definitions(fed, name);
      const b = definitions(copy, name);
      assert.equal(a.length, 1, `${name}: expected one definition in tools/fed-own-e2e.js, found ${a.length}`);
      assert.equal(b.length, 1, `${name}: expected one definition in ${rel}, found ${b.length}`);
      for (const cut of [a[0], b[0]]) {
        assert.ok(cut.split('\n').length <= MAX_LINES, `${name}: the cut ran past ${MAX_LINES} lines, so it did not stop at the helper's end`);
      }
      assert.equal(code(b[0]), code(a[0]), `${name} differs between tools/fed-own-e2e.js and ${rel}: a fix to one copy must be made to the other (kosmos#6287)`);
    }
    for (const prefix of SHARED_STATE) {
      const a = statements(fed, prefix);
      const b = statements(copy, prefix);
      assert.equal(a.length, 1, `${prefix}: expected one in tools/fed-own-e2e.js, found ${a.length}`);
      assert.equal(b.length, 1, `${prefix}: expected one in ${rel}, found ${b.length}`);
      for (const cut of [a[0], b[0]]) assert.ok(cut.split('\n').length <= MAX_LINES, `${prefix}: the cut ran past ${MAX_LINES} lines`);
      assert.equal(code(b[0]), code(a[0]), `${prefix} differs between the two harnesses: the state the shared helpers use must stay the same (kosmos#6287)`);
    }
  });
}
