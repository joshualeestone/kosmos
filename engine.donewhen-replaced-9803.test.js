'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9803 item 1 (a feedback report): replacing a task's delivered file reset the file's review but left the
 * done-when checks reported met against the OLD file reading as met. setBuilt now stamps { name, at } on every check
 * report the task holds when a mark replaces one of its files; checkResultsOf passes it on, checkCounts does not count
 * such a check met, and a fresh report (even in the same words) is written without it.
 *
 *   node --test engine.donewhen-replaced-9803.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-donewhen-9803-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const A = 'sha256:' + 'a'.repeat(64);
const B = 'sha256:' + 'b'.repeat(64);
function fresh() {
  const p = projects.create({ name: 'R ' + Math.random().toString(36).slice(2) });
  projects.mutate(p.id, (x) => ({ ...x, agents: ['mara', 'otto'] }));
  return { id: p.id, n: tasks.create(p.id, { sentence: 'Write the report', made: { via: 'process', by: 'mara' }, doneWhen: ['it reads well', 'the numbers add up'] }).number };
}
const task = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const results = (id, n) => tasks.checkResultsOf(task(id, n));
const files = (name, fp) => [{ name, fingerprint: fp }];
const ok = (r) => assert.equal(r.ok, true, r.because);   // a refused mark would make a control pass for nothing

test('a replaced file marks the checks reported before it; they are not counted met', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the table', { by: 'mara' });
  assert.equal(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) }).ok, true);
  assert.deepEqual(tasks.checkCounts(task(id, n)), { total: 2, reported: 2, met: 2 }, 'CONTROL: the first file replaces nothing');
  assert.ok(results(id, n).every((r) => !r.replaced), 'CONTROL: no mark before a replacement');
  assert.equal(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone' }).ok, true);
  const r = results(id, n);
  assert.deepEqual(r.map((x) => x.replaced && x.replaced.name), ['report.md', 'report.md'], 'the checks still read as met against the new file');
  assert.ok(r.every((x) => x.met === true), 'the report itself is kept, as the agent said it');
  assert.deepEqual(tasks.checkCounts(task(id, n)), { total: 2, reported: 2, met: 0 });
});

test('a fresh report after the replacement, even in the same words, clears the mark for that check only', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the table', { by: 'mara' });
  tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) });
  tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone' });
  const out = tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  assert.equal(out.changed, true, 'the same words again were taken as nothing new');
  const r = results(id, n);
  assert.equal(r[0].replaced, undefined);
  assert.equal(r[1].replaced.name, 'report.md');
  assert.equal(tasks.checkCounts(task(id, n)).met, 1);
});

test('CONTROL: the same file sent again, or a check of it, marks nothing', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A), note: 'one' }));
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A), note: 'again' }));
  ok(tasks.setBuilt(id, n, { by: 'otto', note: 'checked' }));   // another agent's mark without a file: a check of it
  assert.ok(results(id, n).every((x) => !x || !x.replaced));
});

test('a second replacement keeps the first mark', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A), note: 'one' }));
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'two' }));
  const first = results(id, n)[0].replaced.at;
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A), note: 'three' }));
  assert.equal(results(id, n)[0].replaced.at, first);
});

test('review 1: the mark that replaces a file needs a note when checks were met, and says why', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the table', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) }));
  const bare = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B) });
  assert.equal(bare.ok, false);
  assert.equal(bare.needsNote, true);
  assert.match(bare.because, /this mark replaces 'report\.md', and the done-when checks were reported against the old file, so mark it built with a note/);
  assert.doesNotMatch(bare.because, /not met/);
  assert.equal(task(id, n).builtFingerprint, A, 'nothing was written');
  // Review 2: following the advice works; re-reporting first would not (the mark stamps the fresh reports again).
  tasks.setCheckResult(id, n, 1, true, 'read it again', { by: 'mara' });
  assert.equal(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B) }).ok, false, 'CONTROL: re-reporting before the mark is not enough');
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone, checks to follow' }));
  const later = tasks.setBuilt(id, n, { by: 'otto' });
  assert.equal(later.ok, false, 'a later bare mark still needs the checks reported again');
  assert.match(later.because, /reported before 'report\.md' was replaced, so report each one again against the new file/);
  tasks.setCheckResult(id, n, 1, true, 'read the new one', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the new table', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'otto' }));   // the advice, followed, lets it through
  assert.doesNotMatch(later.because, /reported not met/, 'nobody said not met');
});

test('review 1 CONTROL: a check reported not met still gets the not-met wording', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, false, 'one total is off', { by: 'mara' });
  const r = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) });
  assert.equal(r.ok, false);
  assert.match(r.because, /reported not met/);
});


test('review 2: an unmet check keeps its own wording beside a replaced one', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed it', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) }));
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone' }));
  tasks.setCheckResult(id, n, 2, false, 'a total is off', { by: 'mara' });
  const r = tasks.setBuilt(id, n, { by: 'otto' });
  assert.equal(r.ok, false);
  assert.match(r.because, /reported not met/);
});

test('review 3: the documented redo (report each check against the new file, then mark it with --file) needs no note and keeps the reports', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the table', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) }));
  const before = Date.now(); while (Date.now() <= before + 2) { /* the reports below are made after the mark, as in life */ }
  tasks.setCheckResult(id, n, 1, true, 'read the new one', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the new table', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B) }));
  const r = task(id, n).doneWhenResults;
  assert.equal(r.filter((x) => x && x.replaced).length, 0, 'reports made after the previous mark are about the new file');
  assert.deepEqual(tasks.checkCounts(task(id, n)), { total: 2, reported: 2, met: 2 });
});

test('review 3 CONTROL: one report made before the previous mark is stamped beside a fresh one', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the table', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) }));
  const before = Date.now(); while (Date.now() <= before + 2) { /* after the mark */ }
  tasks.setCheckResult(id, n, 2, true, 'summed the new table', { by: 'mara' });
  const bare = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B) });
  assert.equal(bare.ok, false, 'check 1 is still about the old file');
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'check 1 to follow' }));
  const r = task(id, n).doneWhenResults;
  assert.ok(r[0].replaced, 'the old report is stamped');
  assert.equal(r[1].replaced, undefined, 'the fresh one is not');
});

test('review 3: a file name is quoted plainly in the refusal, never raw', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed it', { by: 'mara' });
  const name = 'report "final"\u202e.md';
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files(name, A) }));
  const bare = tasks.setBuilt(id, n, { by: 'mara', files: files(name, B) });
  assert.equal(bare.ok, false);
  assert.doesNotMatch(bare.because, /["\u202e]/);
  assert.match(bare.because, /this mark replaces 'report  final \.md'/);
});
