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

test('#11034: the app icon counts it once, whatever the number of runs; a task nobody is on is not counted', () => {
  const list = [{ id: 'a', tasks: [weekly(3, { number: 1 }), weekly(1, { number: 2 }), weekly(3, { number: 3, parts: [] })] }];
  assert.equal(mt.missedForPersonCount(list, NOW, []), 1);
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
  // Daily at the local time three hours ago, rule set 50 hours back: two runs missed (yesterday's and today's).
  const three = new Date(Date.now() - 3 * H);
  tasks.setRepeat(p.id, n, { every: 'day', at: String(three.getHours()).padStart(2, '0') + ':' + String(three.getMinutes()).padStart(2, '0') });
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeatSetAt: iso(Date.now() - 50 * H), parts: [{ id: 1, who: 'ada-1' }] } : t)) }));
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

test('#11034 review 1: runs due while Kosmos was not running are not counted here; two outside a down still are', () => {
  // weekly(3) missed three Sundays at 9am: 14 days, 7 days and 3 hours back.
  const slots = taskrepeat.missedSlots(weekly(3), NOW);
  assert.deepEqual(slots, [NOW - 14 * D - 3 * H, NOW - 7 * D - 3 * H, NOW - 3 * H], 'CONTROL: the slots are the three Sundays');
  const overTwo = [{ from: NOW - 15 * D, to: NOW - 6 * D }];      // a computer off for nine days over the first two
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, overTwo), false, 'two of its misses were in a down time');
  const overOne = [{ from: NOW - 15 * D, to: NOW - 13 * D }];     // off over the first one only
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, overOne), true, 'CONTROL: two misses while Kosmos ran');
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, []), true, 'CONTROL: no down time at all');
  // The middle Sunday missed while off, the first and the last while Kosmos ran: still two, still the person's.
  const overMiddle = [{ from: NOW - 8 * D, to: NOW - 6 * D }];
  assert.equal(mt.unreviewedMissedRepeat(weekly(3), NOW, overMiddle), true, 'a down between two misses broke the count');
  // An hourly task across a night asleep: every slot inside the down, and the wake was minutes ago.
  const hourly = weekly(0, { repeat: { every: 'hour', minute: 0 }, lastRunAt: iso(NOW - 10 * H) });
  assert.ok(taskrepeat.missedSlots(hourly, NOW).length >= 8, 'CONTROL: it missed the night');
  assert.equal(mt.unreviewedMissedRepeat(hourly, NOW, [{ from: NOW - 10 * H + 60000, to: NOW - 5 * 60000 }]), false);
  assert.equal(mt.unreviewedMissed(hourly, NOW, [{ from: NOW - 10 * H + 60000, to: NOW - 5 * 60000 }]), false,
    'the combined rule leaves a just-ended sleep to its own wake window');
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
  assert.match(src, /seedMark: path\.join\(store\.ROOT, 'missedpush-seeded-11034'\)/);
  assert.doesNotMatch(src, /'missedpush-seeded'\)/, 'the old mark is not read any more');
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
