'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#10979: a run of a repeating task can name a file in the project's folder as its proof. recordRun keeps the
 * file's name and the time the board read off it, and whether that time falls inside the run: after the run before it
 * (a first run: after the task was made) and not after the report (a minute's skew allowed). The task and the run's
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

test('#10979: a first run is judged from when the task was made; a time after the report (past the skew) is not in the run', () => {
  const { id, n } = freshRepeating();
  const made = Date.parse(stored(id, n).createdAt);
  tasks.recordRun(id, n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: made + 1000 } });
  assert.equal(stored(id, n).lastRunFile.inRun, true, 'changed after the task was made, before the report');
  assert.equal(stored(id, n).lastRunFile.since, 'made', 'a first run is judged from when the task was made');
  assert.equal(runs(id, n)[0].fileSince, 'made');
  const b = freshRepeating();
  const madeB = Date.parse(stored(b.id, b.n).createdAt);
  tasks.recordRun(b.id, b.n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: madeB - 5 * MIN } });
  assert.equal(stored(b.id, b.n).lastRunFile.inRun, false, 'changed before the task existed');
  const c = freshRepeating();
  tasks.recordRun(c.id, c.n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: T0 + 30 * 1000 } });
  assert.equal(stored(c.id, c.n).lastRunFile.inRun, true, 'half a minute after the report: a clock a little ahead');
  const d = freshRepeating();
  tasks.recordRun(d.id, d.n, 'mara', 'export', T0, { file: { name: 'report.csv', mtimeMs: T0 + 5 * MIN } });
  assert.equal(stored(d.id, d.n).lastRunFile.inRun, false, 'five minutes after the report is not this run');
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

test('#10979 review 2: a first run on a task with no readable creation time never counts its file as in the run', () => {
  const { id, n } = freshRepeating();
  projects.mutate(id, (p) => { const t = tasks.byNumber(p, n); delete t.createdAt; return p; });
  tasks.recordRun(id, n, 'mara', 'export', T0, { file: { name: 'r.csv', mtimeMs: T0 - MIN } });
  assert.equal(stored(id, n).lastRunFile.inRun, false);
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
