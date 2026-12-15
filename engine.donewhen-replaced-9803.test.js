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
  const before = Date.now(); while (Date.now() <= before + 2) { /* review 5: a re-stamp would carry a later time */ }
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
  assert.match(bare.because, /this mark replaces 'report\.md', and 2 done-when checks were reported met against the old file, so mark it built with a note.*the same --file arguments/);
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

test('review 4: a report made after the previous mark is still stamped (nothing says which file it was made against)', () => {
  const { id, n } = fresh();
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A), note: 'checks to follow' }));
  const before = Date.now(); while (Date.now() <= before + 2) { /* the reports below come after the mark */ }
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the table', { by: 'mara' });
  assert.deepEqual(tasks.checkCounts(task(id, n)), { total: 2, reported: 2, met: 2 }, 'CONTROL: met against report.md as sent');
  const bare = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B) });
  assert.equal(bare.ok, false, 'a different file with no note');
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone, checks to follow' }));
  assert.equal(task(id, n).doneWhenResults.filter((x) => x && x.replaced).length, 2);
  assert.deepEqual(tasks.checkCounts(task(id, n)), { total: 2, reported: 2, met: 0 });
});

test('review 4: the order the rules give for a changed file (mark it with a note, then report) ends met', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the table', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) }));
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone, checks to follow' }));
  tasks.setCheckResult(id, n, 1, true, 'read the new one', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed the new table', { by: 'mara' });
  assert.deepEqual(tasks.checkCounts(task(id, n)), { total: 2, reported: 2, met: 2 });
  assert.equal(task(id, n).doneWhenResults.filter((x) => x && x.replaced).length, 0);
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

test('review 5: a replacing mark says how many reports it set aside; a mark that replaces nothing says none', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, false, 'a total is off', { by: 'mara' });
  const first = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A), note: 'first cut' });
  ok(first);
  assert.equal(first.stampedReports, undefined, 'CONTROL: the first file replaces nothing');
  const again = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone' });
  ok(again);
  assert.deepEqual(again.stampedReports, { count: 1, name: "'report.md'" }, 'the met report only; the unmet one was never counted met');
});

test('review 5: with reports already set aside, a mark that sends files is asked for a note first', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, true, 'summed it', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) }));
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B), note: 'redone' }));
  const r = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) });
  assert.equal(r.ok, false);
  assert.match(r.because, /and this mark sends files, so mark it built with a note saying how each went \(the same command, with a note\), then report each one again/);
  const noFile = tasks.setBuilt(id, n, { by: 'otto' });
  assert.match(noFile.because, /so report each one again against the new file/, 'CONTROL: a mark with no file is told to report first');
});

test('review 7: a mark that sends a file in place of the one the task holds is asked for a note first; a first file may report first', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  const firstFile = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) });
  assert.equal(firstFile.ok, false);
  assert.match(firstFile.because, /so report each one first .*or mark it built with a note saying how each went \(the same command, with its --file arguments and a note\)/, 'CONTROL: no file held, reporting first works');
  ok(tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A), note: 'check 2 to follow' }));
  const again = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', B) });
  assert.equal(again.ok, false);
  assert.match(again.because, /this mark sends a file in place of one it holds, so mark it built with a note .*the same command, with its --file arguments and a note.*then report/);
  assert.doesNotMatch(again.because, /kosmos task built \S+ \d+ '/, 'no command without --file to copy');
});

test('review 7: a not-met refusal for a mark that sends files keeps the files in the command', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  tasks.setCheckResult(id, n, 2, false, 'a total is off', { by: 'mara' });
  const r = tasks.setBuilt(id, n, { by: 'mara', files: files('report.md', A) });
  assert.equal(r.ok, false);
  assert.match(r.because, /reported not met, so mark it built with a note saying what is left \(the same command, with its --file arguments and a note\)/);
  const noFile = tasks.setBuilt(id, n, { by: 'mara' });
  assert.match(noFile.because, /kosmos task built \S+ \d+ '<what is left>'/, 'CONTROL: a mark with no file keeps its example');
});

test('review 8: after a withdrawal, a different file is a replacement, so the note comes first', () => {
  const { id, n } = fresh();
  tasks.setCheckResult(id, n, 1, true, 'read it through', { by: 'mara' });
  ok(tasks.setBuilt(id, n, { by: 'mara', fingerprint: A, note: 'check 2 to follow' }));
  ok(tasks.setBuilt(id, n, { by: 'mara', note: 'not that file', noFile: true }));
  assert.ok(task(id, n).builtReplaces, 'CONTROL: the file was withdrawn');
  const r = tasks.setBuilt(id, n, { by: 'mara', fingerprint: B });
  assert.equal(r.ok, false);
  assert.match(r.because, /this mark sends a file in place of one it holds, so mark it built with a note/);
});
