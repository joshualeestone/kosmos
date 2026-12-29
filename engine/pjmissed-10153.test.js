'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)
/* kosmos#10153: a project's summary counts its repeating tasks waiting on the person for a missed run (missedForYou),
 * by the app icon's own rule (missedtell.missedForPersonCount).
 *   node --test engine/pjmissed-10153.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pjm-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pjm-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const tasks = require('./tasks');
const boardup = require('./boardup');

const H = 3600000;
/* A daily rule at the local time three hours ago, so its latest run is always inside a down time that ends two hours
   ago, whatever the hour this runs at. */
function dailyThreeHoursAgo() {
  const three = new Date(Date.now() - 3 * H);
  return { every: 'day', at: String(three.getHours()).padStart(2, '0') + ':' + String(three.getMinutes()).padStart(2, '0') };
}
function missedTask(name, extra = {}) {
  const p = projects.create({ name: name + ' ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Morning summary' }).number;
  tasks.setRepeat(p.id, n, dailyThreeHoursAgo());
  /* kosmos#11034: the rule was set 20 hours ago, so ONE run (three hours ago) is missed: two misses in a row would put
     it on the person while Kosmos ran too (missedtell.unreviewedMissedRepeat), and these cases are about the sleep. */
  const ago = new Date(Date.now() - (extra.setHoursAgo || 20) * H).toISOString();
  delete extra.setHoursAgo;
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: ago, parts: [{ id: 1, who: 'ada-1' }], ...extra } : t)) }));
  return { id: p.id, n };
}
const asleep = () => {
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(),
    downs: [{ from: new Date(Date.now() - 3 * 24 * H).toISOString(), to: new Date(Date.now() - 2 * H).toISOString() }] }));
  boardup.atStart(Date.now());
};
const awake = () => {
  fs.writeFileSync(boardup.file(), JSON.stringify({ lastBeatAt: new Date().toISOString(), downs: [] }));
  boardup.atStart(Date.now());
};
const summaryOf = (id) => projects.list([]).find((p) => p.id === id).summary;

test('#10153: a run missed while Kosmos was not running counts on its project; while awake it does not', () => {
  const { id } = missedTask('pjm one');
  awake();
  assert.equal(summaryOf(id).missedForYou, 0, 'a miss while Kosmos ran');
  asleep();
  assert.equal(summaryOf(id).missedForYou, 1);
});

test('#10153: none on an archived or paused project, a held or closed task, or a task someone reviews', () => {
  asleep();
  const a = missedTask('pjm archived');
  assert.equal(summaryOf(a.id).missedForYou, 1, 'CONTROL');
  projects.mutate(a.id, (x) => ({ ...x, archived: true }));
  assert.equal(summaryOf(a.id).missedForYou, 0, 'archived');
  const p = missedTask('pjm paused');
  projects.mutate(p.id, (x) => ({ ...x, paused: true }));
  assert.equal(summaryOf(p.id).missedForYou, 0, 'paused');
  assert.equal(summaryOf(missedTask('pjm held', { onHold: true }).id).missedForYou, 0, 'held');
  assert.equal(summaryOf(missedTask('pjm agent reviews', { repeatReviewer: 'rex' }).id).missedForYou, 0, 'an agent reviews it');
  const c = missedTask('pjm closed');
  assert.ok(tasks.close(c.id, c.n), 'fixture: close refused');
  assert.equal(summaryOf(c.id).missedForYou, 0, 'closed');
});

test('#10153 review 1: a missed run the person reviews counts too, Kosmos running or not', () => {
  awake();
  const before = new Date(Date.now() - 2 * 24 * H).toISOString();
  const { id } = missedTask('pjm person reviews', { repeatReviewerPerson: true, repeatReviewerSetAt: before });
  assert.equal(summaryOf(id).missedForYou, 1, 'the person-reviewed miss (#4787) lost its pill');
});

test('#10153: an unreadable down-time record leaves the summary whole', () => {
  const { id } = missedTask('pjm broken');
  fs.writeFileSync(boardup.file(), '{not json');
  boardup.atStart(Date.now());
  const s = summaryOf(id);
  assert.equal(s.missedForYou, 0);
  assert.equal(typeof s.total, 'number', 'the summary still built');
});

test('#10153 Leave it: clears the wait for the runs missed so far; refused for a task not waiting for one', () => {
  asleep();
  const mt = require('./missedtell');
  const { id, n } = missedTask('pjm leave', { setHoursAgo: 48 });   // two runs missed, both while Kosmos was off
  assert.equal(summaryOf(id).missedForYou, 1, 'CONTROL');
  const downs = boardup.downs(Date.now());
  const out = mt.leaveMissed(id, n, Date.now(), downs);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(summaryOf(id).missedForYou, 0, 'left, still counted');
  const t = tasks.byNumber(projects.get(id), n);
  assert.equal(mt.unreviewedMissedDown(t, Date.now(), downs), false);
  // A later miss, also while Kosmos was off, puts it back: the leave covers the runs missed so far, not the next.
  const later = Date.now() + 24 * H + 2 * H;
  const longer = [{ from: Date.now() - 3 * 24 * H, to: later - H - 1 }];
  assert.equal(mt.unreviewedMissedDown(t, later, longer), true, 'a later missed run comes back');
  // Review 3: the left run is not missed (the row is not red) and not due (its agent is not nudged for it).
  const taskrepeat = require('./taskrepeat');
  assert.equal(taskrepeat.missedRuns(t, Date.now()), null, 'the row still says the left run was missed');
  assert.ok(taskrepeat.dueSlot(t, Date.now()) > Date.parse(t.repeatMissedLeftAt), 'the agent is still due the left run');
  assert.equal(taskrepeat.waitingForNextRun(t, Date.now()), true);
  // ...and the person's choice is in the task's history, worded on both sides.
  const ev = require('./taskchat').read(id, n).find((e) => e.kind === 'missed-left');
  assert.ok(ev, 'no history line for the leave');
  assert.equal(ev.via, 'screen');
  assert.equal(ev.count, 2, 'yesterday\'s and today\'s runs');
  assert.equal(require('./taskactphrase').phrase(ev), '2 missed runs left for the next run');
  // Review 4: a run recorded now answers a left slot, so it is not late; stopping the repeat takes the leave with it.
  assert.equal(taskrepeat.runIsLate(t, Date.now()), false, 'a run for a left slot was called late');
  assert.equal(taskrepeat.runIsLate({ ...t, repeatMissedLeftAt: undefined }, Date.now()), true, 'CONTROL: late without the leave');
  tasks.setRepeat(id, n, null);
  assert.equal('repeatMissedLeftAt' in tasks.byNumber(projects.readAll().find((x) => x.id === id), n), false, 'the leave outlived its rule');
  assert.equal(mt.leaveMissed(id, n, Date.now(), downs).ok, false, 'nothing is waiting now');
  assert.match(mt.leaveMissed(id, 999, Date.now(), downs).error, /no task/);
  awake();
  const w = missedTask('pjm leave awake');
  assert.equal(mt.leaveMissed(w.id, w.n, Date.now(), []).ok, false, 'a miss while Kosmos ran is not the person\'s to leave');
});

test('#10153 review 2: a refused leave writes nothing (kosmos#11974: a task nobody is on is NOT refused)', () => {
  asleep();
  const mt = require('./missedtell');
  const { id, n } = missedTask('pjm refused');
  const downs = boardup.downs(Date.now());
  const before = fs.readFileSync(path.join(require('./store').ROOT, 'projects.json'), 'utf8');
  assert.match(mt.leaveMissed(id, 999, Date.now(), downs).error, /no task/);
  assert.match(mt.leaveMissed('no-such-project', 1, Date.now(), downs).error, /no project/);
  assert.equal(fs.readFileSync(path.join(require('./store').ROOT, 'projects.json'), 'utf8'), before, 'a refused leave wrote the store');
});

test('kosmos#11974: Leave it works on a task nobody is on (it waits on the person too)', () => {
  asleep();
  const mt = require('./missedtell');
  // It has reported a run before (review 2: one that never has waits on nobody), 20 hours ago, before the missed one.
  const { id, n } = missedTask('pjm nobody', { parts: [], lastRunAt: new Date(Date.now() - 20 * H).toISOString() });
  const downs = boardup.downs(Date.now());
  const r = mt.leaveMissed(id, n, Date.now(), downs);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(projects.readAll().find((x) => x.id === id).tasks.find((t) => t.number === n).repeatMissedLeftAt, 'the leave was not stored');
});

test('#10153 review 5: no leave on a paused or archived project (the person was never shown that wait); closing drops a leave', () => {
  asleep();
  const mt = require('./missedtell');
  const downs = boardup.downs(Date.now());
  for (const flag of ['paused', 'archived']) {
    const { id, n } = missedTask('pjm leave ' + flag);
    projects.mutate(id, (x) => ({ ...x, [flag]: true }));
    assert.equal(mt.leaveMissed(id, n, Date.now(), downs).ok, false, 'left on a ' + flag + ' project');
    projects.mutate(id, (x) => ({ ...x, [flag]: false }));
    assert.equal(mt.leaveMissed(id, n, Date.now(), downs).ok, true, 'CONTROL: ' + flag + ' taken off');
  }
  const c = missedTask('pjm leave then close');
  assert.equal(mt.leaveMissed(c.id, c.n, Date.now(), downs).ok, true);
  assert.ok(tasks.close(c.id, c.n), 'fixture: close refused');
  assert.equal('repeatMissedLeftAt' in tasks.byNumber(projects.readAll().find((x) => x.id === c.id), c.n), false, 'the leave outlived the closed rule');
});

test('#10153 review 5: after a leave, kosmos task show does not read as if the left runs ran', () => {
  const taskrepeat = require('./taskrepeat');
  const D = 24 * H;
  const now = Date.parse('2026-12-10T18:00:00Z');
  const t = { number: 1, repeat: { every: 'day', at: '09:00' }, repeatSetAt: new Date(now - 10 * D).toISOString(),
    lastRunAt: new Date(now - 4 * D).toISOString() };
  const before = taskrepeat.missedLine(t, now);
  assert.match(before, /since then did not happen\.$/, 'CONTROL: ' + before);
  const left = taskrepeat.missedRuns({ ...t }, now - D - 1).lastAt;   // the person left everything missed before yesterday's
  const after = taskrepeat.missedLine({ ...t, repeatMissedLeftAt: new Date(left).toISOString() }, now);
  assert.match(after, /\(earlier missed runs were left for the next run\)\.$/, after);
  assert.doesNotMatch(after, /since then/);
});

test('#10153 review 6: the task\'s run list still shows a left run as missed (it did not happen); the history says it was left', () => {
  const taskrepeat = require('./taskrepeat');
  const D = 24 * H;
  const now = Date.parse('2026-12-10T18:00:00Z');
  const t = { number: 1, repeat: { every: 'day', at: '09:00' }, repeatSetAt: new Date(now - 3 * D).toISOString() };
  const left = taskrepeat.missedRuns(t, now).lastAt;
  const rows = taskrepeat.occurrences({ ...t, repeatMissedLeftAt: new Date(left).toISOString() }, [], now);
  assert.ok(rows.some((r) => r.kind === 'missed' && Date.parse(r.due) === left), JSON.stringify(rows));
});

test('#10153 review 7: a task never run says its left runs were left; a run after a leave is on time in the run list too', () => {
  const taskrepeat = require('./taskrepeat');
  const D = 24 * H;
  const now = Date.parse('2026-12-10T18:00:00Z');
  const t = { number: 1, repeat: { every: 'day', at: '09:00' }, repeatSetAt: new Date(now - 6 * D).toISOString() };
  assert.doesNotMatch(taskrepeat.missedLine(t, now), /were left/, 'CONTROL');
  const leftAt = new Date(taskrepeat.missedRuns(t, now - 2 * D).lastAt).toISOString();
  const lt = { ...t, repeatMissedLeftAt: leftAt };
  assert.match(taskrepeat.missedLine(lt, now), /^No run yet; .*\(earlier missed runs were left for the next run\)/, taskrepeat.missedLine(lt, now));
  // Left everything up to today's run, then the agent ran it late: not late on the task, nor in the run list.
  const today = taskrepeat.missedRuns(t, now).lastAt;
  const all = { ...t, repeatMissedLeftAt: new Date(today).toISOString() };
  const ranAt = now + 10 * 60 * 1000;
  assert.equal(taskrepeat.runIsLate(all, ranAt), false);
  const row = taskrepeat.occurrences(all, [{ kind: 'run', at: new Date(ranAt).toISOString(), by: 'ada' }], ranAt).find((r) => r.kind === 'delivered');
  assert.ok(row, 'no delivered row');
  assert.equal(row.late, false, 'the run list called it late');
  const ctl = taskrepeat.occurrences(t, [{ kind: 'run', at: new Date(ranAt).toISOString(), by: 'ada' }], ranAt).find((r) => r.kind === 'delivered');
  assert.equal(ctl.late, true, 'CONTROL: late without the leave');
});
