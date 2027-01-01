'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)

/**
 * kosmos#10944: a repeating task whose due slot an EARLY run already answered holds no work, for the Assigner as for
 * the missed count. An hourly run reported at 09:50 answers 10:00 (taskrepeat.firstUnanswered, missedRuns' rule), so
 * from 10:00 to 11:00 nothing is owed and the agent is free for other work; before this the Assigner counted it busy.
 * waitingForNextRun keeps its own answer (its tests pin a 09:55 run as leaving 10:00 due); the Assigner asks
 * holdsNoWorkNow instead.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/assignerslot-10944.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-slot-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-slot-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const r = require('../engine/taskrepeat');
const assigner = require('../engine/assigner');

const HOURLY = { every: 'hour', minute: 0 };
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime();
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60000;

test('kosmos#10944: an hourly run 10 minutes before its slot answers it: no work until the next slot', () => {
  const t = { repeat: HOURLY, repeatSetAt: iso(at(2026, 10, 6, 6, 0)), lastRunAt: iso(at(2026, 10, 6, 9, 50)) };
  const now = at(2026, 10, 6, 10, 5);
  assert.equal(r.missedRuns(t, now), null, 'fixture: the missed count does not take 09:50 as answering 10:00');
  assert.equal(r.waitingForNextRun(t, now), false, 'waitingForNextRun changed its answer (its own pins say 10:00 is due)');
  assert.equal(r.holdsNoWorkNow(t, now), true, 'a slot answered early still holds work at 10:05');
  assert.equal(r.holdsNoWorkNow(t, at(2026, 10, 6, 10, 59)), true, 'a slot answered early holds work at 10:59');
  assert.equal(r.holdsNoWorkNow(t, at(2026, 10, 6, 11, 0)), false, 'CONTROL: the 11:00 slot, never answered, holds no work');
});

test('kosmos#10944: a run outside the early window (20 minutes before) leaves the slot due, as before', () => {
  const t = { repeat: HOURLY, repeatSetAt: iso(at(2026, 10, 6, 6, 0)), lastRunAt: iso(at(2026, 10, 6, 9, 40)) };
  const now = at(2026, 10, 6, 10, 5);
  assert.equal(r.holdsNoWorkNow(t, now), false, 'a run 20 minutes early (outside the window) was taken as answering 10:00');
  assert.equal(r.holdsNoWorkNow(t, at(2026, 10, 6, 9, 45)), true, 'CONTROL: just after a run, the task holds work');
  assert.equal(r.holdsNoWorkNow({ sentence: 'one-off' }, now), false, 'CONTROL: a task that does not repeat was freed by this');
});

test('kosmos#10944: the early window\'s edge: 15 minutes before an hourly slot answers it, 16 does not', () => {
  const t = (hh, mm) => ({ repeat: HOURLY, repeatSetAt: iso(at(2026, 10, 6, 6, 0)), lastRunAt: iso(at(2026, 10, 6, hh, mm)) });
  assert.equal(r.holdsNoWorkNow(t(9, 45), at(2026, 10, 6, 10, 5)), true, 'a run exactly 15 minutes early did not answer 10:00');
  assert.equal(r.holdsNoWorkNow(t(9, 44), at(2026, 10, 6, 10, 5)), false, 'CONTROL: a run 16 minutes early answered 10:00');
});

/* A daily rule: its run grace equals its early window (2 hours since #12130), so waitingForNextRun already covers an early run and
   holdsNoWorkNow's second arm adds nothing there (the comment on holdsNoWorkNow says so). */
test('kosmos#10944: a daily rule: 20 minutes early is between runs already; past the 2-hour window answers nothing (#12130)', () => {
  const D = { every: 'day', at: '09:00' };
  const t = (hh, mm) => ({ repeat: D, repeatSetAt: iso(at(2026, 10, 5, 0, 0)), lastRunAt: iso(at(2026, 10, 6, hh, mm)) });
  assert.equal(r.waitingForNextRun(t(8, 40), at(2026, 10, 6, 9, 5)), true, 'fixture: a daily run 20 minutes early no longer reads as between runs');
  assert.equal(r.holdsNoWorkNow(t(8, 40), at(2026, 10, 6, 9, 5)), true, 'a daily run 20 minutes early left its slot due');
  assert.equal(r.holdsNoWorkNow(t(6, 50), at(2026, 10, 6, 9, 5)), false, 'CONTROL: a daily run 2 hours 10 minutes early answered 09:00');
});

test('kosmos#10944: a run made before the rule was set answers nothing, so its slot stays due', () => {
  const t = { repeat: HOURLY, repeatSetAt: iso(at(2026, 10, 6, 9, 55)), lastRunAt: iso(at(2026, 10, 6, 9, 50)) };
  assert.equal(r.holdsNoWorkNow(t, at(2026, 10, 6, 10, 5)), false, 'a run from before the rule answered its first slot');
  const under = { ...t, repeatSetAt: iso(at(2026, 10, 6, 9, 0)) };
  assert.equal(r.holdsNoWorkNow(under, at(2026, 10, 6, 10, 5)), true, 'CONTROL: the same run under the rule did not answer 10:00');
});

/* hasOpenWork and stallable take a clock, but whoMayGet and the busyHold calls under it read the real one, so each
   Assigner test pins it (tc.mock.timers, as agentnudge.test.js does) at
   10:05, five minutes after the 10:00 slot: past the 2-minute run grace, inside the 15-minute miss grace. The run is
   10 minutes before the slot (inside the 15-minute early window) or 20 minutes before (outside it). */
const PINNED = at(2026, 10, 6, 10, 5);
function pin(tc) { tc.mock.timers.enable({ apis: ['Date'], now: PINNED }); }
function hourlyTaskRanBefore(minutesBefore, { agents = ['ada'], sub = false } = {}) {
  const now = Date.now();
  assert.equal(now, PINNED, 'fixture: the clock is not pinned');
  const slot = at(2026, 10, 6, 10, 0);
  const p = projects.create({ name: 'Slot ' + Math.random().toString(36).slice(2), agents });
  const made = tasks.create(p.id, { sentence: 'Hourly check', who: 'ada' });
  tasks.setRepeat(p.id, made.number, HOURLY);
  const child = sub ? tasks.create(p.id, { sentence: 'a subtask under it', parent: made.number }) : null;
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === made.number
    ? { ...t, repeatSetAt: iso(now - 6 * 3600000), lastRunAt: iso(slot - minutesBefore * MIN) } : t)) }));
  return { p, n: made.number, sub: child ? child.number : null };
}

test('kosmos#10944: the Assigner offers the agent other work while an early run has answered the slot', (tc) => {
  pin(tc);
  const { p, n } = hourlyTaskRanBefore(10);
  const proj = () => projects.readAll().filter((x) => x.id === p.id);
  // step passes its own clock: at the 11:00 slot the same task is work again, whatever the pinned clock says.
  assert.equal(assigner.hasOpenWork('ada', proj(), at(2026, 10, 6, 11, 5)), true, 'hasOpenWork ignored the clock it was given');
  const t = proj()[0].tasks.find((x) => x.number === n);
  assert.equal(r.waitingForNextRun(t), false, 'precondition: the old test calls this slot due');
  assert.equal(assigner.hasOpenWork('ada', proj()), false, 'answered early: ada is not busy, so she can be given other work');
  assert.equal(assigner.stallable(t), false, 'and nothing of it is moved to another agent as stalled');
});

test('kosmos#10944: CONTROL: a slot the last run did not answer keeps the agent busy', (tc) => {
  pin(tc);
  const { p } = hourlyTaskRanBefore(20);
  const proj = () => projects.readAll().filter((x) => x.id === p.id);
  assert.equal(assigner.hasOpenWork('ada', proj()), true, 'a due run the last run did not answer stopped keeping ada busy');
  const t = proj()[0].tasks.find((x) => x.repeat);
  assert.equal(assigner.stallable(t), true, 'CONTROL: an unanswered due run can no longer be moved as stalled');
});

/* busyHold decides whether a holder locks its tree away from other builders (assigner.whoMayGet, through the tree
   holders): answered early, the repeating task's holder is not busy with it, so its subtask is open to the others. */
test('kosmos#10944: an early-answered slot does not lock its tree; an unanswered one does', (tc) => {
  pin(tc);
  for (const [before, want] of [[10, ['ada', 'bo']], [20, ['ada']]]) {
    const { p, sub } = hourlyTaskRanBefore(before, { agents: ['ada', 'bo'], sub: true });
    const pp = projects.readAll().find((x) => x.id === p.id);
    const st = pp.tasks.find((x) => x.number === sub);
    assert.equal(st.parent !== undefined && st.parent !== null, true, 'fixture: the subtask sits under the hourly task');
    assert.deepEqual(assigner.whoMayGet(pp, st), want, before === 10
      ? 'answered early: ada still locks the tree away from bo (busyHold)'
      : 'CONTROL: an unanswered due run no longer locks the tree');
  }
});
