require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10148: an agent sending text past a limit learns the limit before it hits it, and how far over it was when
 * it does.
 *
 *  1. Every over-length refusal in the task engine ends "; this one was N", N counted the way that check counts.
 *  2. Every text verb's usage line, in both CLIs (install/kosmos, tools/windows/kosmos-cli.js), names its limit, and
 *     the number it names is the engine's constant, read here, so a change to one without the other turns this red.
 *
 *   node --test engine/limits-10148.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-limits-'));
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-limits-data-'));
const projects = require('./projects');
const tasks = require('./tasks');
const taskrepeat = require('./taskrepeat');

const ROOT = path.join(__dirname, '..');
const MAC = fs.readFileSync(path.join(ROOT, 'install', 'kosmos'), 'utf8');
const WIN = fs.readFileSync(path.join(ROOT, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');

const wasN = (n) => new RegExp(`; this one was ${n}$`);
const refusal = (fn) => { try { fn(); } catch (e) { return String(e.message); } assert.fail('it was not refused'); };

function freshTask(name) {
  const p = projects.create({ name });
  const t = tasks.create(p.id, { sentence: 'Real work' });
  return { id: p.id, n: t.n };
}

// ── 1. the refusal says how long the text was ───────────────────────────────

test('task detail, message, reopen reason, done-when check and part title: each refusal ends with the length', () => {
  const p = projects.create({ name: 'Limits one' });
  assert.match(refusal(() => tasks.create(p.id, { sentence: 'Real work', detail: 'y'.repeat(tasks.DETAIL_MAX + 7) })), wasN(tasks.DETAIL_MAX + 7));
  assert.match(String(tasks.doneWhenProblem(['z'.repeat(tasks.DONE_CHECK_MAX + 3)])), wasN(tasks.DONE_CHECK_MAX + 3));
  const { id, n } = freshTask('Limits two');
  assert.match(refusal(() => tasks.say(id, n, 'm'.repeat(tasks.MESSAGE_MAX + 11))), wasN(tasks.MESSAGE_MAX + 11));
  assert.match(refusal(() => tasks.reopen(id, n, { why: 'w'.repeat(tasks.REOPEN_WHY_MAX + 5) })), wasN(tasks.REOPEN_WHY_MAX + 5));
  const part = tasks.addPart(id, n, { sentence: 'p'.repeat(tasks.SENTENCE_MAX + 2) });
  assert.equal(part.ok, false);
  assert.match(part.because, wasN(tasks.SENTENCE_MAX + 2));
});

test('a hold reason and a suggested answer: the refusal ends with the length', () => {
  const { id, n } = freshTask('Limits hold');
  assert.match(refusal(() => tasks.setOnHold(id, n, true, { because: 'b'.repeat(tasks.HOLD_BECAUSE_MAX + 4) })), wasN(tasks.HOLD_BECAUSE_MAX + 4));
  assert.match(refusal(() => tasks.setOnHold(id, n, true, { because: 'why', forPerson: true, suggest: 's'.repeat(tasks.HOLD_BECAUSE_MAX + 6) })), wasN(tasks.HOLD_BECAUSE_MAX + 6));
});

test('a run note and a reading: the refusal ends with the length', () => {
  assert.match(String(taskrepeat.noteProblem('r'.repeat(taskrepeat.NOTE_MAX + 9))), wasN(taskrepeat.NOTE_MAX + 9));
  assert.match(String(taskrepeat.valueProblem('v'.repeat(taskrepeat.VALUE_MAX + 8))), wasN(taskrepeat.VALUE_MAX + 8));
  // At the limit, no refusal: the count is the check's own, not one off.
  assert.equal(taskrepeat.noteProblem('r'.repeat(taskrepeat.NOTE_MAX)), null);
});

test('a built note counts characters, not UTF-16 units, and says so in the same count', () => {
  const { id, n } = freshTask('Limits built');
  const over = tasks.setBuilt(id, n, { by: 'leo', note: '\u{1F600}'.repeat(tasks.BUILT_NOTE_MAX + 1) });
  assert.equal(over.ok, false);
  assert.match(over.because, wasN(tasks.BUILT_NOTE_MAX + 1));   // not 2002: the check counts code points
});

// ── 2. the usage lines name the engine's numbers ────────────────────────────

/* Each row: the usage text that must carry the limit (a fragment unique to that verb's usage), the phrase naming it,
   and the engine's constant. Read from the source text, so a usage line that loses its limit, or names a number the
   engine no longer enforces, fails here. */
const ROWS = [
  ['task ran', /kosmos task ran <project-id>[^\n]*\(a run note and a reading: up to (\d+) characters each\)/, taskrepeat.NOTE_MAX],
  ['task ran (the reading)', /kosmos task ran <project-id>[^\n]*\(a run note and a reading: up to (\d+) characters each\)/, taskrepeat.VALUE_MAX],
  ['task told', /kosmos task told <project-id>[^\n]*\(or --value [^\n]*?\)\s+\(up to (\d+) characters\)/, taskrepeat.VALUE_MAX],
  ['task message', /kosmos task message <project-id>[^\n]*"<what to say>\\?"\s+\(up to (\d+) characters\)/, tasks.MESSAGE_MAX],
  ['task reopen', /kosmos task reopen <project-id>[^\n]*\(the reason: up to (\d+) characters;/, tasks.REOPEN_WHY_MAX],
  ['task built', /kosmos task built <project-id>[^\n]*if it has checks, up to (\d+) characters;/, tasks.BUILT_NOTE_MAX],
  ['task hold', /kosmos task hold <project-id>[^\n]*\(--because and --suggest: up to (\d+) characters each\)/, tasks.HOLD_BECAUSE_MAX],
  ['task check', /kosmos task check <project-id>[^\n]*how you checked it is one line, up to (\d+) characters\)/, tasks.CHECK_HOW_MAX],
];

test('task ran names one number for the run note and the reading, so the two limits must stay equal', () => {
  // Review 1: the ran row is read once for both. If the two limits ever differ, the usage wording must split first.
  assert.equal(taskrepeat.NOTE_MAX, taskrepeat.VALUE_MAX, 'the run note and reading limits differ: give each its own number in the task ran usage');
});

for (const [cli, text] of [['the Mac CLI', MAC], ['the Windows CLI', WIN]]) {
  test(`${cli}: every text verb's usage names the engine's limit`, (t) => {
    for (const [verb, re, max] of ROWS) {
      if (verb === 'task check' && cli === 'the Mac CLI') continue;   // the Mac's check usage words it its own way: below
      const m = text.match(re);
      assert.ok(m, `${cli}: the usage for ${verb} does not name its limit`);
      assert.equal(Number(m[1]), max, `${cli}: the usage for ${verb} says ${m[1]}, the engine enforces ${max}`);
    }
  });
}

test('every copy of a usage line carries its limit, not only the first (the Mac CLI repeats several)', () => {
  for (const [label, re] of [
    ['task message', /Usage: kosmos task message <project-id> <task-number> \[--to <agent> \.\.\.\] \\"<what to say>\\"(.{0,40})/g],
    ['task reopen', /Usage: kosmos task reopen <project-id> <task-number> \[\\"why\\"\]   \((.{0,40})/g],
  ]) {
    const all = [...MAC.matchAll(re)];
    assert.ok(all.length >= 2, `${label}: expected the repeated copies (found ${all.length})`);
    for (const m of all) assert.match(m[1], /up to \d+ characters/, `${label}: a copy without its limit`);
  }
});

test('the Mac CLI: task check names the same limit as the engine', () => {
  const lines = MAC.split('\n').filter((l) => /Usage: kosmos task check /.test(l));
  assert.ok(lines.length >= 1, 'no task check usage in the Mac CLI');
  for (const l of lines) {
    const m = l.match(/up to (\d+) characters/);
    assert.ok(m, 'a task check usage without its limit');
    assert.equal(Number(m[1]), tasks.CHECK_HOW_MAX);
  }
});
