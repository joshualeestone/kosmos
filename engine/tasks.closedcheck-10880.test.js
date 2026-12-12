'use strict';
/**
 * kosmos#10880 slice 2: a done-when check reported again on a CLOSED task, without reopening it. Only with closedCheck
 * (the CLIs send it), only by an agent the task was given to or the one whose report the check carries, never moved;
 * the report it replaces stays on the record in `earlier`, and the activity says check-corrected. engine/tasks.js
 * setCheckResult.
 *
 *   node --test engine/tasks.closedcheck-10880.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-closedcheck-10880-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const projects = require('./projects');
const tasks = require('./tasks');
const taskchat = require('./taskchat');

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

let pid;
let num = 0;
// A task with two checks, given to `who`, written straight to the store: this project has no members to give it through.
function closedTask(who = 'mona') {
  if (!pid) pid = projects.create({ name: 'Checks' }).id;
  const n = tasks.create(pid, { sentence: 'Ship the page ' + (num += 1) }).number;
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n ? { ...t, who } : t)) }));
  tasks.setDoneWhen(pid, n, ['the page loads', 'the tests pass']);
  tasks.setCheckResult(pid, n, 2, false, 'two tests fail', { by: who });
  tasks.close(pid, n, { closedBy: 'person' });
  assert.equal(tasks.progressOf(get(n)).closed, true, 'CONTROL: the task is closed');
  return n;
}
const get = (n) => tasks.byNumber(projects.readAll().find((x) => x.id === pid), n);
const refused = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const events = (n) => taskchat.read(pid, n) || [];

test('without closedCheck a closed task is refused as before (an older CLI)', () => {
  const n = closedTask();
  const e = refused(() => tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona' }));
  assert.ok(e && e.status === 409, String(e));
  assert.match(e.message, /reopen it first/);
  assert.equal(get(n).doneWhenResults[1].met, false, 'unchanged');
});

test('with closedCheck the holder corrects the check; the task stays closed and the earlier report is kept', () => {
  const n = closedTask();
  const out = tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  assert.equal(out.changed, true);
  assert.equal(out.closedCheck, true);
  const t = get(n);
  assert.equal(tasks.progressOf(t).closed, true, 'still closed');
  const r = t.doneWhenResults[1];
  assert.deepEqual([r.met, r.how, r.by, r.afterClose], [true, 'they pass now', 'mona', true]);
  assert.deepEqual(r.earlier.map((x) => [x.met, x.how, x.by]), [[false, 'two tests fail', 'mona']]);
  const again = tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  assert.equal(again.changed, false, 'the same report again records nothing');
  const third = tasks.setCheckResult(pid, n, 2, false, 'one flaky again', { by: 'mona', closedCheck: true });
  assert.equal(third.changed, true);
  assert.deepEqual(get(n).doneWhenResults[1].earlier.map((x) => x.how), ['they pass now', 'two tests fail'], 'newest first, no nesting');
  assert.equal(get(n).doneWhenResults[1].earlier[0].earlier, undefined);
});

test('a reopen clears the reports, the kept earlier ones with them (kosmos#8464)', () => {
  const n = closedTask();
  tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  assert.equal(get(n).doneWhenResults[1].earlier.length, 1, 'CONTROL: one report kept');
  tasks.reopen(pid, n, { person: true, why: 'one more thing' });
  assert.equal(tasks.progressOf(get(n)).closed, false, 'CONTROL: reopened');
  assert.equal(get(n).doneWhenResults, undefined);
});

test('a kept report keeps its moved-to and replaced marks', () => {
  const n = closedTask();
  const o = tasks.create(pid, { sentence: 'Where the rest went ' + n }).number;
  const at = new Date().toISOString();
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n
    ? { ...t, doneWhenResults: [{ met: true, how: 'it loads', by: 'mona', at, replaced: { name: 'a.png', at } }, { met: false, how: 'two tests fail', by: 'mona', at, movedTo: o }] } : t)) }));
  tasks.setCheckResult(pid, n, 1, false, 'it does not load now', { by: 'mona', closedCheck: true });
  tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  const r = get(n).doneWhenResults;
  assert.deepEqual(r[0].earlier[0].replaced, { name: 'a.png', at });
  assert.equal(r[1].earlier[0].movedTo, o);
  assert.equal(r[1].movedTo, undefined, 'the new report moved nothing');
});

test('after an accepted build, the same report again on the closed task still records nothing', () => {
  const n = closedTask();
  tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  const later = new Date(Date.now() + 60000).toISOString();
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n ? { ...t, buildAcceptedAt: later } : t)) }));
  const again = tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  assert.equal(again.changed, false);
  assert.equal(get(n).doneWhenResults[1].earlier.length, 1, 'no duplicate kept');
});

test('a first report on a closed task says nothing was kept; a correction says one was', () => {
  const n = closedTask();
  const first = tasks.setCheckResult(pid, n, 1, true, 'it loads', { by: 'mona', closedCheck: true });
  assert.deepEqual([first.closedCheck, first.keptEarlier], [true, undefined]);
  const corr = tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  assert.deepEqual([corr.closedCheck, corr.keptEarlier], [true, true]);
});

test('an unmet check corrected after the close keeps its move, so the other task keeps its link', () => {
  const n = closedTask();
  const o = tasks.create(pid, { sentence: 'Where the rest went, kept ' + n }).number;
  const at = new Date().toISOString();
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n
    ? { ...t, doneWhenResults: [null, { met: false, how: 'two tests fail', by: 'mona', at, movedTo: o }] } : t)) }));
  tasks.setCheckResult(pid, n, 2, false, 'two tests fail, see task ' + o, { by: 'mona', closedCheck: true });
  assert.equal(get(n).doneWhenResults[1].movedTo, o, 'still moved');
  const same = tasks.setCheckResult(pid, n, 2, false, 'two tests fail, see task ' + o, { by: 'mona', closedCheck: true });
  assert.equal(same.changed, false, 'the same report again records nothing');
  tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  assert.equal(get(n).doneWhenResults[1].movedTo, undefined, 'met: nothing moved');
});

test('the earlier reports are capped at five', () => {
  const n = closedTask();
  for (let i = 0; i < 8; i += 1) tasks.setCheckResult(pid, n, 2, i % 2 === 0, 'report ' + i, { by: 'mona', closedCheck: true });
  const r = get(n).doneWhenResults[1];
  assert.equal(r.how, 'report 7');
  assert.deepEqual(r.earlier.map((x) => x.how), ['report 6', 'report 5', 'report 4', 'report 3', 'report 2']);
});

test('another agent, a move, and an open task: refused or unchanged', () => {
  const n = closedTask();
  const stranger = refused(() => tasks.setCheckResult(pid, n, 2, true, 'looks fine', { by: 'zed', closedCheck: true }));
  assert.ok(stranger && stranger.status === 409);
  assert.match(stranger.message, /only an agent it was given to, or the one whose report this check carries/);
  const moved = refused(() => tasks.setCheckResult(pid, n, 2, false, 'left over', { by: 'mona', movedTo: 99, closedCheck: true }));
  assert.ok(moved && moved.status === 409);
  assert.match(moved.message, /cannot be moved/);
  // The one whose report the check carries may correct it though it holds no part.
  const m = closedTask('mona');
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === m ? { ...t, doneWhenResults: t.doneWhenResults.map((x, i) => (i === 1 ? { ...x, by: 'rev' } : x)) } : t)) }));
  assert.equal(tasks.setCheckResult(pid, m, 2, true, 'rechecked', { by: 'rev', closedCheck: true }).changed, true);
  // An open task: closedCheck changes nothing; no earlier, no afterClose.
  if (!pid) pid = projects.create({ name: 'Checks' }).id;
  const o = tasks.create(pid, { sentence: 'Open one' }).number;
  tasks.setDoneWhen(pid, o, ['a']);
  tasks.setCheckResult(pid, o, 1, false, 'not yet', { by: 'mona' });
  const open = tasks.setCheckResult(pid, o, 1, true, 'now', { by: 'mona', closedCheck: true });
  assert.equal(open.closedCheck, undefined);
  const r = get(o).doneWhenResults[0];
  assert.equal(r.earlier, undefined);
  assert.equal(r.afterClose, undefined);
});

test('the activity says check-corrected with what it was', () => {
  const n = closedTask();
  tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  const evs = events(n);
  const ev = evs.filter((e) => e && e.kind === 'check-corrected').pop();
  assert.ok(ev, 'CONTROL: the event was recorded: ' + JSON.stringify(evs.map((e) => e && e.kind)));
  assert.deepEqual([ev.check, ev.met, ev.wasMet, ev.how, ev.by], [2, true, false, 'they pass now', 'mona']);
  assert.equal(require('./taskactphrase').phrase(ev), 'mona corrected done-when check 2 to met (was not met) after it closed: they pass now');
});

test('a first report on a closed task is worded as a report, not a correction', () => {
  const n = closedTask();
  tasks.setCheckResult(pid, n, 1, true, 'it loads', { by: 'mona', closedCheck: true });
  const ev = events(n).filter((e) => e && e.kind === 'check-corrected').pop();
  assert.ok(ev && !('wasMet' in ev), 'CONTROL: no earlier report: ' + JSON.stringify(ev));
  assert.equal(get(n).doneWhenResults[0].earlier, undefined, 'nothing to keep');
  assert.equal(require('./taskactphrase').phrase(ev), 'mona says done-when check 1 is met after it closed: it loads');
});

test('correcting one check keeps another check\'s earlier reports', () => {
  const n = closedTask();
  tasks.setCheckResult(pid, n, 2, true, 'they pass now', { by: 'mona', closedCheck: true });
  tasks.setCheckResult(pid, n, 1, true, 'it loads', { by: 'mona', closedCheck: true });
  const r = get(n).doneWhenResults;
  assert.equal(r[0].how, 'it loads');
  assert.deepEqual(r[1].earlier.map((x) => x.how), ['two tests fail']);
  assert.equal(r[1].afterClose, true);
});
