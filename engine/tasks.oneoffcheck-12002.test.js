'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#12002: `kosmos task ran --unchanged` on an open task that does not repeat records a CHECK: one `run` line with
 * `unchanged` in the task's history, and none of the run fields a repeating task keeps. Without --unchanged, with a
 * reading or a file, or on a closed task, it is refused and nothing is recorded. One command's run id counts once.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/tasks.oneoffcheck-12002.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-chk-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-chk-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');

function freshTask() {
  const p = projects.create({ name: 'Chk ' + Math.random().toString(36).slice(2) });
  const made = tasks.create(p.id, { sentence: 'Watch the supplier page' });
  return { id: p.id, n: made.number };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const runs = (id, n) => taskchat.read(id, n).filter((e) => e.kind === 'run');
const RUN_FIELDS = ['lastRunAt', 'lastRunBy', 'lastRunByPerson', 'lastRunNote', 'lastRunUnchanged', 'unchangedRuns',
  'unchangedInferred', 'lastChangeAt', 'lastChangeNote', 'lastRunLate', 'lastRunRecovered', 'lastRunFile', 'verified'];

test('#12002: an unchanged check of a one-off is one history line and no run field', () => {
  const { id, n } = freshTask();
  const before = stored(id, n);
  const out = tasks.recordRun(id, n, 'ada', '  looked at the   page ', Date.parse('2026-12-30T10:00:00Z'), { unchanged: true, runId: 'aaaaaaaa11111111' });
  assert.equal(out.checked, true, 'the answer says it was a check');
  const t = stored(id, n);
  assert.equal('checked' in t, false, 'checked rides on the answer, never stored');
  for (const f of RUN_FIELDS) assert.equal(f in t, false, f + ' is not set by a check');
  assert.equal(t.repeat, before.repeat, 'still does not repeat');
  assert.deepEqual(t.recentRunIds, ['ada:aaaaaaaa11111111'], 'the run id is kept, so a retry counts once');
  const rows = runs(id, n);
  assert.equal(rows.length, 1, 'one line in the history');
  assert.equal(rows[0].by, 'ada');
  assert.equal(rows[0].note, 'looked at the page', 'its note, one line, trimmed');
  assert.equal(rows[0].unchanged, true, 'worded as nothing new, as an unchanged run is');
  assert.equal('late' in rows[0] || 'missedBefore' in rows[0], false, 'no schedule words on a check');
});

test('#12002: the same command retried counts once; a new command is a second line', () => {
  const { id, n } = freshTask();
  tasks.recordRun(id, n, 'ada', 'looked', Date.now(), { unchanged: true, runId: 'bbbbbbbb22222222' });
  const again = tasks.recordRun(id, n, 'ada', 'looked', Date.now(), { unchanged: true, runId: 'bbbbbbbb22222222' });
  assert.equal(again.duplicate, true, 'the retry is the same check');
  assert.equal(again.checked, true, 'and still said as a check');
  assert.equal(runs(id, n).length, 1, 'one line for one command');
  tasks.recordRun(id, n, 'ada', 'looked', Date.now(), { unchanged: true, runId: 'cccccccc33333333' });
  assert.equal(runs(id, n).length, 2, 'CONTROL: another command is another line');
  tasks.recordRun(id, n, null, '', Date.now(), { unchanged: true, person: true });
  const last = runs(id, n).at(-1);
  assert.equal(last.person, true, 'the person can check it too');
  assert.equal('note' in last, false, 'a check with no note keeps none');
});

test('#12002: refused, recording nothing, without --unchanged, with a reading or a file, or once closed', () => {
  const { id, n } = freshTask();
  assert.throws(() => tasks.recordRun(id, n, 'ada', 'found two'), /does not repeat; record a check that found nothing new with --unchanged/,
    'a one-off that found something is updated or closed, not run');
  assert.throws(() => tasks.recordRun(id, n, 'ada', 'x', Date.now(), { unchanged: true, value: '42' }), /a reading or a file goes with a repeating task/);
  assert.throws(() => tasks.recordRun(id, n, 'ada', 'x', Date.now(), { unchanged: true, file: { name: 'a.csv', mtimeMs: Date.now() } }), /a reading or a file goes with a repeating task/);
  // The route passes fileSent when a file was named but not read (it reads one only for a repeating task), so the refusal
  // happens inside the write even if the task changed between the route's read and this one.
  assert.throws(() => tasks.recordRun(id, n, 'ada', 'x', Date.now(), { unchanged: true, fileSent: true }), /a reading or a file goes with a repeating task/);
  assert.equal(runs(id, n).length, 0, 'none of those left a line');
  assert.equal('recentRunIds' in stored(id, n), false, 'nor stored anything');
  tasks.close(id, n);
  assert.throws(() => tasks.recordRun(id, n, 'ada', 'x', Date.now(), { unchanged: true }), /that task is closed, so a check of it is not recorded/);
  assert.throws(() => tasks.recordRun(id, n, 'ada', 'x'), (e) => e.message === 'that task does not repeat; set how often with kosmos task repeat, or close it when it is done',
    'without --unchanged a closed task keeps its old sentence word for word');
  assert.equal(runs(id, n).length, 0);
});

test('#12002 CONTROL: a repeating task\'s unchanged run still sets the run fields and says no check', () => {
  const { id, n } = freshTask();
  tasks.setRepeat(id, n, { every: 'hour' });
  const out = tasks.recordRun(id, n, 'ada', 'all clear', Date.now(), { unchanged: true });
  assert.equal('checked' in out, false, 'a run is not a check');
  const t = stored(id, n);
  assert.ok(t.lastRunAt, 'lastRunAt set');
  assert.equal(t.lastRunUnchanged, true);
  assert.equal(t.unchangedRuns, 1);
});
