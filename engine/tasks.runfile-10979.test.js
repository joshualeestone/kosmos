'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#10979: a run of a repeating task can name a file in the project's folder as its proof. recordRun keeps the
 * file's name and the time the board read off it, and whether that time falls inside the run: a minute after the run
 * before it (a first run: after it was set to repeat, else after the task was made) and not after the report (a
 * minute's skew allowed); with no known start, or a file dated after that, no verdict. The task and the run's
 * history row both carry it, and the words say it on the CLI's activity.
 *
 *   node --test engine/tasks.runfile-10979.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runfile-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runfile-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');
const { phrase } = require('../engine/taskactphrase');

const T0 = Math.floor(Date.now() / 3600000) * 3600000 + 2 * 3600000;
const MIN = 60000;
function freshRepeating() {
  const p = projects.create({ name: 'Runfile ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Export the weekly report' }).number;
  tasks.setRepeat(p.id, n, { every: 'hour' });
  return { id: p.id, n };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const runs = (id, n) => taskchat.read(id, n).filter((e) => e.kind === 'run');

test('#10979: a file changed between the run before and this report is "in the run"; one changed before is not', () => {
  const { id, n } = freshRepeating();
  tasks.recordRun(id, n, 'mara', 'first export', T0);
  tasks.recordRun(id, n, 'mara', 'second export', T0 + 60 * MIN, { file: { name: 'out/report.csv', mtimeMs: T0 + 30 * MIN } });
  let t = stored(id, n);
  assert.deepEqual(t.lastRunFile, { name: 'out/report.csv', at: new Date(T0 + 30 * MIN).toISOString(), inRun: true }, 'judged from the run before: no since');
  // CONTROL: the same file, unchanged since before the run that came before this one.
  tasks.recordRun(id, n, 'mara', 'third export', T0 + 120 * MIN, { file: { name: 'out/report.csv', mtimeMs: T0 + 30 * MIN } });
  t = stored(id, n);
  assert.equal(t.lastRunFile.inRun, false, 'a file last changed before the previous run is not this run\'s');
  const rows = runs(id, n);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].file, undefined, 'a run that names no file carries none');
  assert.equal(rows[1].file, 'out/report.csv');
  assert.equal(rows[1].fileAt, new Date(T0 + 30 * MIN).toISOString());
  assert.equal(rows[1].fileInRun, true);
  assert.equal(rows[2].fileInRun, false);
});

test('#10979 review 4: a first run is judged from when the repeat was set (else when the task was made); past the report and its minute it gets no verdict', () => {
  const { id, n } = freshRepeating();
  const setAt = Date.parse(stored(id, n).repeatSetAt);
  assert.ok(Number.isFinite(setAt), 'CONTROL: setting the repeat records when');
  tasks.recordRun(id, n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: setAt + 1000 } });
  assert.equal(stored(id, n).lastRunFile.inRun, true, 'changed after the repeat was set, before the report');
  assert.equal(stored(id, n).lastRunFile.since, 'set');
  assert.equal(runs(id, n)[0].fileSince, 'set');
  const b = freshRepeating();
  tasks.recordRun(b.id, b.n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: Date.parse(stored(b.id, b.n).repeatSetAt) - 5 * MIN } });
  assert.equal(stored(b.id, b.n).lastRunFile.inRun, false, 'changed before the repeat was set');
  // A task from before repeatSetAt existed: judged from when it was made.
  const m = freshRepeating();
  projects.mutate(m.id, (p) => { const t = tasks.byNumber(p, m.n); delete t.repeatSetAt; return p; });
  const made = Date.parse(stored(m.id, m.n).createdAt);
  tasks.recordRun(m.id, m.n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: made + 1000 } });
  assert.deepEqual([stored(m.id, m.n).lastRunFile.inRun, stored(m.id, m.n).lastRunFile.since], [true, 'made']);
  const c = freshRepeating();
  tasks.recordRun(c.id, c.n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: T0 + 30 * 1000 } });
  assert.equal(stored(c.id, c.n).lastRunFile.inRun, true, 'half a minute after the report: a clock a little ahead');
  const d = freshRepeating();
  tasks.recordRun(d.id, d.n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: T0 + 5 * MIN } });
  assert.equal('inRun' in stored(d.id, d.n).lastRunFile, false, 'review 5: five minutes after the report is a file dated ahead: no verdict');
  assert.equal(stored(d.id, d.n).lastRunFile.why, 'ahead');
  assert.equal('fileInRun' in runs(d.id, d.n)[0], false);
});

test('#10979: a run without a file clears the last one; a bad file shape is refused and records nothing', () => {
  const { id, n } = freshRepeating();
  tasks.recordRun(id, n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: T0 - MIN } });
  assert.ok(stored(id, n).lastRunFile);
  tasks.recordRun(id, n, 'mara', 'export again', T0 + 60 * MIN);
  assert.equal(stored(id, n).lastRunFile, undefined, 'the last run named no file');
  for (const file of [{ name: '', mtimeMs: T0 }, { name: 'x.csv', mtimeMs: NaN }, { name: 'x.csv' }, { name: 42, mtimeMs: T0 }]) {
    assert.throws(() => tasks.recordRun(id, n, 'mara', 'bad', T0 + 120 * MIN, { file }), /could not be read/, JSON.stringify(file));
  }
  assert.equal(runs(id, n).length, 2, 'a refused run is not recorded');
});

test('#10979: the CLI activity words say what Kosmos saw: changed since the run before (or since the task was made), or not', () => {
  const at = new Date(T0).toISOString();
  const during = phrase({ kind: 'run', by: 'mara', note: 'exported', file: 'out/report.csv', fileAt: at, fileInRun: true });
  assert.match(during, /^mara ran it, named out\/report\.csv \(changed .+, since the run before\): exported$/);
  const before = phrase({ kind: 'run', by: 'mara', file: 'report.csv', fileAt: at, fileInRun: false });
  assert.match(before, /^mara ran it, named report\.csv \(last changed .+, not since the run before\)$/);
  assert.match(phrase({ kind: 'run', by: 'mara', file: 'report.csv', fileAt: at, fileInRun: true, fileSince: 'made' }), /\(changed .+, since the task was made\)$/);
  assert.match(phrase({ kind: 'run', by: 'mara', file: 'report.csv', fileAt: at, fileInRun: true, fileSince: 'set' }), /\(changed .+, since it was set to repeat\)$/);
  assert.equal(phrase({ kind: 'run', by: 'mara', note: 'exported' }), 'mara ran it: exported', 'CONTROL: no file, as before');
});

test('#10979 review 2: a run window starts a minute after the run before, so one write never counts for two runs', () => {
  const { id, n } = freshRepeating();
  tasks.recordRun(id, n, 'mara', 'first', T0);
  tasks.recordRun(id, n, 'mara', 'second', T0 + 60 * MIN, { file: { name: 'r.csv', mtimeMs: T0 + 30 * 1000 } });
  assert.equal(stored(id, n).lastRunFile.inRun, false, 'written 30 s after the run before reported: that run\'s minute');
  tasks.recordRun(id, n, 'mara', 'third', T0 + 120 * MIN, { file: { name: 'r.csv', mtimeMs: T0 + 60 * MIN + 90 * 1000 } });
  assert.equal(stored(id, n).lastRunFile.inRun, true, 'CONTROL: 90 s after the run before is in this run');
});

test('#10979 review 4: with no known start (no repeat time, no creation time) a first run records the file with no verdict', () => {
  const { id, n } = freshRepeating();
  projects.mutate(id, (p) => { const t = tasks.byNumber(p, n); delete t.createdAt; delete t.repeatSetAt; return p; });
  tasks.recordRun(id, n, 'mara', 'export', T0, { file: { name: 'r.csv', mtimeMs: T0 - MIN } });
  const f = stored(id, n).lastRunFile;
  assert.equal('inRun' in f, false, 'no verdict');
  assert.equal(f.since, 'unknown');
  assert.equal(f.why, 'start');
  const row = runs(id, n)[0];
  assert.equal('fileInRun' in row, false);
  assert.match(phrase(row), /^mara ran it, named r\.csv \(last changed [^)]+\): export$/, 'the words claim no window');
});

test('#10979 review 3: clearing the repeat rule drops the last run\'s file with the other last-run fields', () => {
  const { id, n } = freshRepeating();
  tasks.recordRun(id, n, 'mara', 'export', T0, { file: { name: 'r.csv', mtimeMs: T0 - MIN } });
  assert.ok(stored(id, n).lastRunFile, 'CONTROL: the run kept its file');
  tasks.setRepeat(id, n, null);
  const t = stored(id, n);
  assert.equal(t.lastRunAt, undefined, 'CONTROL: the clear dropped the last run');
  assert.equal(t.lastRunFile, undefined);
});

test('#10979 review 7: a run before recorded later than this report (a clock stepped back) gives no verdict', () => {
  const { id, n } = freshRepeating();
  tasks.recordRun(id, n, 'leo', 'first', T0 + 60 * MIN);
  tasks.recordRun(id, n, 'mara', 'second', T0, { file: { name: 'r.csv', mtimeMs: T0 - MIN } });
  assert.equal('inRun' in stored(id, n).lastRunFile, false);
  assert.equal(stored(id, n).lastRunFile.why, 'clock');
  const b = freshRepeating();
  tasks.recordRun(b.id, b.n, 'leo', 'first', T0 + 60 * MIN);
  tasks.recordRun(b.id, b.n, 'mara', 'second', T0, { file: { name: 'r.csv', mtimeMs: T0 + 30 * MIN } });
  assert.equal(stored(b.id, b.n).lastRunFile.why, 'ahead', 'both hold: the file dated ahead is named first');
  const c = freshRepeating();
  tasks.recordRun(c.id, c.n, 'leo', 'first', T0);
  tasks.recordRun(c.id, c.n, 'mara', 'second', T0 + 60 * MIN, { file: { name: 'r.csv', mtimeMs: T0 - MIN } });
  assert.equal(stored(c.id, c.n).lastRunFile.inRun, false, 'CONTROL: a run before in the past still gives its verdict');
});

test('#10979 task 64: a first run whose start (set to repeat) is later than the report gives no verdict', () => {
  const { id, n } = freshRepeating();
  const setAt = Date.parse(stored(id, n).repeatSetAt);
  tasks.recordRun(id, n, 'mara', 'export', setAt - 60 * MIN, { file: { name: 'r.csv', mtimeMs: setAt - 61 * MIN } });
  assert.equal('inRun' in stored(id, n).lastRunFile, false);
  assert.equal(stored(id, n).lastRunFile.why, 'clock');
  const c = freshRepeating();
  const setC = Date.parse(stored(c.id, c.n).repeatSetAt);
  tasks.recordRun(c.id, c.n, 'mara', 'export', setC + 60 * MIN, { file: { name: 'r.csv', mtimeMs: setC - MIN } });
  assert.equal(stored(c.id, c.n).lastRunFile.inRun, false, 'CONTROL: a start before the report still gives its verdict');
});

test('#10979 task 64: the same for a first run judged from when the task was made', () => {
  const { id, n } = freshRepeating();
  projects.mutate(id, (p) => { const t = tasks.byNumber(p, n); delete t.repeatSetAt; return p; });
  const made = Date.parse(stored(id, n).createdAt);
  tasks.recordRun(id, n, 'mara', 'export', made - 60 * MIN, { file: { name: 'r.csv', mtimeMs: made - 61 * MIN } });
  assert.equal(stored(id, n).lastRunFile.since, 'made');
  assert.equal('inRun' in stored(id, n).lastRunFile, false);
  assert.equal(stored(id, n).lastRunFile.why, 'clock');
  const c = freshRepeating();
  projects.mutate(c.id, (p) => { const t = tasks.byNumber(p, c.n); delete t.repeatSetAt; return p; });
  const madeC = Date.parse(stored(c.id, c.n).createdAt);
  tasks.recordRun(c.id, c.n, 'mara', 'export', madeC + 60 * MIN, { file: { name: 'r.csv', mtimeMs: madeC + MIN } });
  assert.deepEqual([stored(c.id, c.n).lastRunFile.inRun, stored(c.id, c.n).lastRunFile.why], [true, undefined], 'CONTROL: a made start before the report gives its verdict');
});

test('#10979 task 64 review 5: a first-run start inside the report\'s minute still gives a verdict', () => {
  const { id, n } = freshRepeating();
  projects.mutate(id, (p) => { const t = tasks.byNumber(p, n); delete t.repeatSetAt; return p; });
  const made = Date.parse(stored(id, n).createdAt);
  tasks.recordRun(id, n, 'mara', 'export', made - 30 * 1000, { file: { name: 'r.csv', mtimeMs: made + 10 * 1000 } });
  assert.deepEqual([stored(id, n).lastRunFile.inRun, stored(id, n).lastRunFile.why], [true, undefined]);
});
