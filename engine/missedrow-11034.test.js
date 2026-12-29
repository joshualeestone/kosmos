'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)
/* kosmos#11034: a repeating task with no reviewer named whose last two or more runs did not happen, while Kosmos was
 * running, waits on the person (missedtell.unreviewedMissedRepeat), as a run missed while Kosmos was not running does:
 * in the app icon's count, the project's summary, one phone notification, and Leave it.
 *   node --test engine/missedrow-11034.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mr11034-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mr11034-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const mt = require('./missedtell');
const taskrepeat = require('./taskrepeat');

const H = 60 * 60 * 1000;
const D = 24 * H;
const NOW = new Date(2026, 11, 13, 12, 0).getTime();   // a Sunday noon
const iso = (ms) => new Date(ms).toISOString();
/* The card's case: a weekly task (Sundays at 9am). `weeks` is how many weeks ago it last ran, at 11am: 1 means only
   today's run is missed, 3 means today's and the two Sundays before it. */
const weekly = (weeks, o = {}) => ({ number: 1, repeat: { every: 'week', day: 0, at: '09:00' }, createdAt: iso(NOW - 90 * D),
  repeatSetAt: iso(NOW - 90 * D), lastRunAt: iso(NOW - weeks * 7 * D - 2 * H + H), parts: [{ id: 1, who: 'ada-1' }], ...o });

test('#11034 fixture: the weekly rule is real, and the counts are what the names say', () => {
  assert.equal(taskrepeat.repeatProblem(weekly(1).repeat), null);
  assert.equal(taskrepeat.missedRuns(weekly(1), NOW).count, 1);
  assert.equal(taskrepeat.missedRuns(weekly(2), NOW).count, 2);
  assert.equal(taskrepeat.missedRuns(weekly(3), NOW).count, 3);
});

test('#11034: two or more runs missed in a row with no reviewer are the person\'s; one is not (control); a run clears it', () => {
  assert.equal(mt.unreviewedMissedRepeat(weekly(1), NOW), false, 'one missed run was put on the person');
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), NOW), true);
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW), true);
  assert.equal(mt.unreviewedMissedRepeat(weekly(2, { lastRunAt: iso(NOW - H) }), NOW), false, 'a task that has run since');
  // The combined rule every reader asks: true for runs in a row with no down time, and for a sleep alone.
  assert.equal(mt.unreviewedMissed(weekly(2), NOW, []), true);
  assert.equal(mt.unreviewedMissed(weekly(1), NOW, []), false);
  assert.equal(mt.unreviewedMissed(weekly(1), NOW, [{ from: NOW - 10 * H, to: NOW - 2 * H }]), true, 'CONTROL: a sleep over its one miss');
});

test('#11034: a named reviewer, a hold, a paused or archived project, or a task every few minutes: not this rule', () => {
  assert.equal(mt.unreviewedMissedRepeat(weekly(3, { repeatReviewer: 'ada' }), NOW), false, 'its reviewer is told instead');
  assert.equal(mt.unreviewedMissedRepeat(weekly(3, { repeatReviewerPerson: true }), NOW), false, 'personReviewMissed has it');
  assert.equal(mt.unreviewedMissedRepeat(weekly(3, { onHold: true }), NOW), false);
  assert.equal(mt.unreviewedMissedRepeat(weekly(3, { projectPaused: true }), NOW), false);
  assert.equal(mt.unreviewedMissedRepeat(weekly(3, { projectArchived: true }), NOW), false);
  assert.equal(mt.unreviewedMissedRepeat(weekly(3, { closedAt: iso(NOW - H) }), NOW), false);
  const quarter = weekly(3, { repeat: { every: 'minutes', n: 15 }, lastRunAt: iso(NOW - 2 * H) });
  assert.equal(taskrepeat.repeatProblem(quarter.repeat), null, 'CONTROL: a real every-15-minutes rule');
  assert.ok(taskrepeat.missedRuns(quarter, NOW).count >= 2, 'CONTROL: it did miss runs in a row');
  assert.equal(mt.unreviewedMissedRepeat(quarter, NOW), false);
  assert.equal(mt.unreviewedMissedRepeat(weekly(3, { projectPaused: false }), NOW), true, 'CONTROL');
});

test('#11034: the app icon counts it once, whatever the number of runs; kosmos#11974: a task nobody is on counts too', () => {
  const list = [{ id: 'a', tasks: [weekly(3, { number: 1 }), weekly(1, { number: 2 }), weekly(3, { number: 3, parts: [] })] }];
  assert.equal(mt.missedForPersonCount(list, NOW, []), 2);
  assert.equal(mt.missedForPersonCount([{ id: 'a', tasks: [weekly(1, { number: 3, parts: [] })] }], NOW, []), 0,
    'CONTROL: one run missed on a task nobody is on is not the person\'s');
});

test('#11034: one phone notification for the stall, nothing more on the next sweeps; none for a single miss', () => {
  const list = [{ id: 'garden', name: 'Garden', tasks: [weekly(2, { number: 4 }), weekly(1, { number: 5 })] }];
  const mutate = (id, fn) => { const i = list.findIndex((p) => p.id === id); list[i] = fn(list[i]); };
  const sweep = (now) => {
    const sent = [];
    mt.missedPushSweep({ projects: list, now, downs: [], mutate, seed: false, happened: (ev) => { sent.push(ev); return true; },
      acked: () => true, nameOf: (sn) => sn });
    return sent;
  };
  const first = sweep(NOW);
  assert.equal(first.length, 1, 'sent: ' + JSON.stringify(first));
  assert.match(JSON.stringify(first[0]), /:4:garden/, 'the two-miss task, not the one-miss one');
  assert.deepEqual(sweep(NOW + 60 * 1000), [], 'sent again on the next sweep');
});

test('#11034: Leave it takes the runs missed so far off the person; two more misses in a row bring it back', () => {
  const projects = require('./projects');
  const tasks = require('./tasks');
  const p = projects.create({ name: 'mr leave ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Weekly digest' }).number;
  // Daily at the local time three hours ago, rule set 40 hours back: two runs missed (yesterday's and today's), with room
  // either side of the day before's slot for a clock change.
  const three = new Date(Date.now() - 3 * H);
  tasks.setRepeat(p.id, n, { every: 'day', at: String(three.getHours()).padStart(2, '0') + ':' + String(three.getMinutes()).padStart(2, '0') });
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: iso(Date.now() - 40 * H), parts: [{ id: 1, who: 'ada-1' }] } : t)) }));
  const summary = () => projects.list([]).find((x) => x.id === p.id).summary;
  assert.equal(summary().missedForYou, 1, 'CONTROL: two runs missed while Kosmos ran count on the project');
  const out = mt.leaveMissed(p.id, n, Date.now(), []);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(summary().missedForYou, 0, 'left, still counted');
  const t = tasks.byNumber(projects.get(p.id), n);
  assert.equal(mt.unreviewedMissed(t, Date.now(), []), false);
  assert.equal(mt.unreviewedMissed(t, Date.now() + D + H, []), false, 'one later miss is the owner\'s to answer');
  assert.equal(mt.unreviewedMissed(t, Date.now() + 2 * D + H, []), true, 'two later misses in a row come back');
});

test('#11034: a long down time holds its runs back until an hour after Kosmos came back; a short nap is Kosmos running', () => {
  // weekly(3) missed three Sundays at 9am: 14 days, 7 days and 3 hours back.
  const slots = taskrepeat.missedSlots(weekly(3), NOW);
  assert.deepEqual(slots, [NOW - 14 * D - 3 * H, NOW - 7 * D - 3 * H, NOW - 3 * H], 'CONTROL: the slots are the three Sundays');
  // Off for 15 days and back 30 minutes ago: every run was in the down, and the owner has not had their hour yet.
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, [{ from: NOW - 15 * D, to: NOW - 30 * 60000 }]), false);
  // The same down, back two hours ago: the owner had their hour, so the runs count.
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, [{ from: NOW - 15 * D, to: NOW - 2 * H }]), true, 'held past the wake window');
  // Back 30 minutes ago from a down over the last two only: one run (14 days back) still counts, one is not two.
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, [{ from: NOW - 8 * D, to: NOW - 30 * 60000 }]), false);
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, []), true, 'CONTROL: no down time at all');
  // The card's silence: a run missed while Kosmos ran, then one missed in a ten-minute nap at its time. Still two.
  // A 55-minute nap over that run's time, read 80 minutes after the run (past the owner's hour), 30 minutes after the
  // nap ended (inside the wake window, so only its length can let the run count).
  const nap = [{ from: NOW - 3 * H - 5 * 60000, to: NOW - 3 * H + 50 * 60000 }];
  const soon = NOW - 3 * H + 80 * 60000;
  assert.equal(taskrepeat.missedSlots(weekly(2), soon).length, 2, 'CONTROL: both runs are missed by then');
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), soon, nap), true, 'a short nap hid a missed run');
  assert.equal(mt.unreviewedMissed(weekly(2), soon, nap), true);
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), soon, [{ from: NOW - 4 * H, to: NOW - 3 * H + 50 * 60000 }]), false,
    'CONTROL: the same timing after an hour-long down is held');
  // Asleep five minutes AFTER the run's time, inside its grace, and back ten minutes ago: the owner's nudge only went
  // out at the wake, so it is not counted yet; an hour later it is.
  const afterSlot = [{ from: NOW - 3 * H + 5 * 60000, to: NOW - 10 * 60000 }];
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), NOW, afterSlot), false, 'a run whose grace ran into a sleep alarmed at once');
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), NOW + 2 * H, afterSlot), true, 'CONTROL: after the wake window it counts');
  // Asleep from well after the grace: that run was nudged while Kosmos ran, so it counts at once.
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), NOW, [{ from: NOW - 2 * H, to: NOW - 10 * 60000 }]), true);
  // An hourly task across a night asleep, back five minutes ago: not counted yet.
  const hourly = weekly(0, { repeat: { every: 'hour', minute: 0 }, lastRunAt: iso(NOW - 10 * H) });
  assert.ok(taskrepeat.missedSlots(hourly, NOW).length >= 8, 'CONTROL: it missed the night');
  assert.equal(mt.unreviewedMissed(hourly, NOW, [{ from: NOW - 10 * H + 60000, to: NOW - 5 * 60000 }]), false,
    'a just-ended sleep is left to its wake window');
});

test('#11034 review 5: the latest run counts only an hour after its grace, so a run its agent is doing is not counted', () => {
  // weekly(2): last Sunday's run and today's (9am) missed. Today's grace ends 9:15.
  const at = (m) => NOW - 3 * H + m * 60000;
  assert.equal(taskrepeat.missedSlots(weekly(2), at(20)).length, 2, 'CONTROL: both are missed at 9:20');
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), at(20), []), false, 'a run maybe under way at 9:20 was put on the person');
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), at(74), []), false, 'one minute before the owner\'s hour ends');
  assert.equal(mt.unreviewedMissedRepeat(weekly(2), at(75), []), true, 'the owner\'s hour is over');
  // Two older misses are already the person's whatever the latest one is doing.
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), at(20), []), true, 'CONTROL: two earlier misses');
});

test('#11034 review 1: excluded by the gap between runs, not by the rule kind', () => {
  const minutes = (n) => weekly(0, { repeat: { every: 'minutes', n }, lastRunAt: iso(NOW - 30 * H) });
  assert.equal(taskrepeat.repeatProblem(minutes(360).repeat), null, 'CONTROL: a real every-6-hours rule');
  assert.equal(mt.unreviewedMissedRepeat(minutes(360), NOW), true, 'every 6 hours is far apart, so it counts');
  assert.equal(mt.unreviewedMissedRepeat(minutes(30), NOW), false, 'every 30 minutes is restarted within minutes');
  const halfHourPair = weekly(0, { repeat: { every: 'day', at: ['09:00', '09:30'] }, lastRunAt: iso(NOW - 3 * D) });
  assert.equal(taskrepeat.repeatProblem(halfHourPair.repeat), null, 'CONTROL: a real two-times daily rule');
  assert.ok(taskrepeat.missedSlots(halfHourPair, NOW).length >= 2, 'CONTROL: it missed runs');
  assert.equal(mt.unreviewedMissedRepeat(halfHourPair, NOW), false, 'two times 30 minutes apart');
  const hourly = weekly(0, { repeat: { every: 'hour', minute: 0 }, lastRunAt: iso(NOW - 5 * H) });
  assert.equal(mt.unreviewedMissedRepeat(hourly, NOW), true, 'CONTROL: hourly is an hour apart and counts');
  // The boundary: every 60 minutes is an hour apart, as hourly is, and counts; every 45 minutes does not.
  assert.equal(taskrepeat.repeatProblem(minutes(60).repeat), null, 'CONTROL: a real every-60-minutes rule');
  assert.equal(mt.unreviewedMissedRepeat(minutes(60), NOW), true);
  assert.equal(mt.unreviewedMissedRepeat(minutes(45), NOW), false);
});

test('#11034 review 1: the board seeds the phone notification under a new mark, so stalls found at update are not each sent', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /seedMark: path\.join\(store\.ROOT, 'missedpush-seeded-11974'\)/);   // kosmos#11974 bumped it again
  assert.doesNotMatch(src, /'missedpush-seeded'\)/, 'the old mark is not read any more');
  assert.doesNotMatch(src, /'missedpush-seeded-11034'\)/, 'kosmos#11974: nor the #11034 mark, which boards already wrote');
  const list = [{ id: 'g2', name: 'G', tasks: [weekly(3, { number: 7 })] }];
  const mutate = (id, fn) => { const i = list.findIndex((p) => p.id === id); list[i] = fn(list[i]); };
  const sent = [];
  mt.missedPushSweep({ projects: list, now: NOW, downs: [], mutate, seed: true, happened: (ev) => { sent.push(ev); return true; },
    acked: () => true, nameOf: (sn) => sn });
  assert.deepEqual(sent, [], 'a seeding sweep sends nothing');
  mt.missedPushSweep({ projects: list, now: NOW + 60000, downs: [], mutate, seed: false, happened: (ev) => { sent.push(ev); return true; },
    acked: () => true, nameOf: (sn) => sn });
  assert.deepEqual(sent, [], 'and the stall it recorded is not sent on the next sweep');
});

test('kosmos#11974: a repeating task nobody is on reads decision while a missed-run rule puts it on the person', () => {
  const tasks = require('./tasks');
  const nobody = weekly(3, { parts: [] });
  assert.equal(tasks.taskState(nobody), 'scheduled', 'CONTROL: not waiting, it is On a schedule as before (#5456)');
  assert.equal(tasks.taskState({ ...nobody, waitingOnPerson: mt.unreviewedMissed(nobody, NOW, []) }), 'decision');
  assert.equal(mt.unreviewedMissed(weekly(1, { parts: [] }), NOW, []), false, 'CONTROL: one missed run is not the person\'s');
  assert.equal(tasks.taskState({ number: 2, sentence: 'once', parts: [], waitingOnPerson: true }), 'nobody',
    'CONTROL: a task that does not repeat with nobody on it is unchanged');
  assert.equal(tasks.taskState({ ...nobody, waitingOnPerson: true, projectPaused: true }), 'held', 'CONTROL: a paused project flags nobody (#7812)');
});

test('kosmos#11974 review 2: a task nobody is on that has never reported a run waits on nobody; an owned one still does', () => {
  const never = (o) => { const t = weekly(3, o); delete t.lastRunAt; return t; };
  assert.equal(mt.unreviewedMissed(never({ parts: [] }), NOW, []), false, 'a schedule that never reported cannot be shown to have stopped');
  assert.equal(mt.unreviewedMissed(never({}), NOW, []), true, 'CONTROL: an owned task that never ran still waits (#11034)');
  assert.equal(mt.unreviewedMissed(weekly(3, { parts: [] }), NOW, []), true, 'CONTROL: once it has reported a run, it waits');
  assert.equal(mt.missedForPersonCount([{ id: 'a', tasks: [never({ parts: [] })] }], NOW, []), 0);
});
