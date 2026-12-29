'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)
/* kosmos#10146: a repeating task with no reviewer whose run was missed while Kosmos was not running waits on the person
 * (missedtell.unreviewedMissedDown), and the app icon counts it (missedForPersonCount, status.waitingTotal).
 *   node --test engine/missedtell-10146.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mt10146-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mt10146-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const mt = require('./missedtell');
const taskrepeat = require('./taskrepeat');
const { waitingTotal } = require('./status');

const H = 60 * 60 * 1000;
const D = 24 * H;
const NOW = new Date(2026, 11, 1, 12, 0).getTime();   // noon, so the 9am slots are plainly before it
const iso = (ms) => new Date(ms).toISOString();
const daily = (o) => ({ repeat: { every: 'day', at: '09:00' }, createdAt: iso(NOW - 60 * D), repeatSetAt: iso(NOW - 60 * D),
  lastRunAt: iso(NOW - 3 * D), parts: [{ id: 1, who: 'ada-1' }], ...o });   // someone is on it, as a real repeating task
const ASLEEP = [{ from: NOW - 2.5 * D, to: NOW - H }];   // the computer asleep over the last two 9am slots
const AWAKE_ONLY = [{ from: NOW - 40 * D, to: NOW - 39 * D }];   // a down time long before the missed slots

test('#10146: missed while asleep, no reviewer: on the person; missed while awake: not', () => {
  assert.equal(mt.unreviewedMissedDown(daily(), NOW, ASLEEP), true);
  assert.equal(mt.unreviewedMissedDown(daily(), NOW, AWAKE_ONLY), false, 'a miss while Kosmos ran was put on the person');
  assert.equal(mt.unreviewedMissedDown(daily(), NOW, []), false);
  assert.equal(mt.unreviewedMissedDown(daily({ lastRunAt: iso(NOW - 2 * H) }), NOW, ASLEEP), false, 'a task that has run since');
});

test('#10146: a named reviewer (agent or person), a hold, a paused or archived project: not this rule', () => {
  assert.equal(mt.unreviewedMissedDown(daily({ repeatReviewer: 'ada' }), NOW, ASLEEP), false);
  assert.equal(mt.unreviewedMissedDown(daily({ repeatReviewerPerson: true }), NOW, ASLEEP), false);
  assert.equal(mt.unreviewedMissedDown(daily({ onHold: true }), NOW, ASLEEP), false);
  assert.equal(mt.unreviewedMissedDown(daily({ projectPaused: true }), NOW, ASLEEP), false);
  assert.equal(mt.unreviewedMissedDown(daily({ projectArchived: true }), NOW, ASLEEP), false);
  assert.equal(mt.unreviewedMissedDown(daily({ projectPaused: false }), NOW, ASLEEP), true, 'CONTROL');
});

test('#10146: the icon count: one per task, the person-reviewed ones too, never a paused or archived project', () => {
  const list = [
    { id: 'a', tasks: [daily({ number: 1 }), daily({ number: 2, repeatReviewerPerson: true }), daily({ number: 3, repeatReviewer: 'ada' }), daily({ number: 4, onHold: true })] },
    { id: 'b', paused: true, tasks: [daily({ number: 1 })] },
    { id: 'c', archived: true, tasks: [daily({ number: 1 })] },
  ];
  assert.equal(mt.missedForPersonCount(list, NOW, ASLEEP), 2);
  /* kosmos#11034: task 1 has missed two runs in a row (3 days since its last run), so it waits on the person without a
     down time too; with only ONE missed run it does not, and only the person-reviewed one counts. */
  assert.equal(mt.missedForPersonCount(list, NOW, []), 2, 'without a down time: the person-reviewed one and the two-miss one');
  const oneMiss = list.map((p) => ({ ...p, tasks: p.tasks.map((t) => ({ ...t, lastRunAt: iso(NOW - D + H) })) }));
  assert.equal(mt.missedForPersonCount(oneMiss, NOW, []), 1, 'one missed run while Kosmos ran put a no-reviewer task on the person');
});

test('#10146 review 1: a closed task, or one whose holder already asks the person: not on the icon (kosmos#11974: nobody on it IS)', () => {
  assert.equal(mt.missedForPersonCount([{ id: 'a', tasks: [daily({ number: 1, parts: [] })] }], NOW, ASLEEP), 1, 'kosmos#11974: a task nobody is on counts');
  assert.equal(mt.missedForPersonCount([{ id: 'a', tasks: [daily({ number: 1, closedAt: iso(NOW - H) })] }], NOW, ASLEEP), 0, 'a closed task was counted');
  const list = [{ id: 'a', tasks: [daily({ number: 1 })] }];
  assert.equal(mt.missedForPersonCount(list, NOW, ASLEEP, new Map([['ada-1', 'a']])), 0, 'counted twice: its holder asks about this project');
  assert.equal(mt.missedForPersonCount(list, NOW, ASLEEP, new Map([['ada-1', '*']])), 0, 'counted twice: its holder needs the person for itself');
  assert.equal(mt.missedForPersonCount(list, NOW, ASLEEP, new Map([['ada-1', 'elsewhere']])), 1, 'CONTROL: a question about another project');
  assert.equal(mt.missedForPersonCount(list, NOW, ASLEEP, new Map()), 1, 'CONTROL: nobody asking');
});

test('#10146 review 1: a task every few minutes is not put on the person, even for a long sleep', () => {
  const quarter = daily({ repeat: { every: 'minutes', n: 15 }, lastRunAt: iso(NOW - 4 * H) });
  const sleep = [{ from: NOW - 2.5 * H, to: NOW - H }];   // 9:30 to 11:00, back an hour ago: the other rules pass
  assert.equal(taskrepeat.repeatProblem(quarter.repeat), null, 'CONTROL: a real every-15-minutes rule');
  assert.equal(mt.unreviewedMissedDown(quarter, NOW, sleep), false);
  assert.equal(mt.unreviewedMissedDown(daily({ repeat: { every: 'hour' }, lastRunAt: iso(NOW - 4 * H) }), NOW, sleep), true,
    'CONTROL: the same sleep puts an hourly task on the person');
});

test('#10146 review 4: a sleep split by a brief wake is measured whole', () => {
  const M = 60 * 1000;
  const END = NOW - H;   // 11am: the latest missed hourly run, the sleep's last minute
  const split = [{ from: END - 85 * M, to: END - 43 * M }, { from: END - 42 * M, to: END }];
  const t = daily({ repeat: { every: 'hour' }, lastRunAt: iso(NOW - 4.5 * H) });
  assert.equal(mt.unreviewedMissedDown(t, NOW, split), true, 'two 42-minute pieces a minute apart were not one sleep');
  assert.deepEqual(mt.joinedDowns(split), [{ from: END - 85 * M, to: END }]);
  const apart = [{ from: END - 102 * M, to: END - 60 * M }, split[1]];   // up for 18 minutes between
  assert.equal(mt.joinedDowns(apart).length, 2, 'CONTROL: Kosmos up for 18 minutes between is two stops');
  assert.equal(mt.unreviewedMissedDown(t, NOW, apart), false, 'CONTROL: neither stop is an hour');
});

test('#10146: the app icon adds it to what waits on the person', () => {
  // kosmos#9745: unread room posts (projectsUnread) are not on the icon, so they add nothing here.
  assert.equal(waitingTotal({ needsYou: 1, projectsUnread: 2, heldForYou: 1, missedForYou: 3 }, []), 5);
  assert.equal(waitingTotal({ needsYou: 1, projectsUnread: 2, heldForYou: 1 }, []), 2, 'CONTROL: absent counts 0');
});

test('#10146: missedWhileDown is the count missedLine words (the factor kept the words)', () => {
  assert.deepEqual(taskrepeat.missedWhileDown(daily(), NOW, ASLEEP), { count: 3, capped: false });   // Sunday, Monday and today at 9am, all inside the down time
  assert.match(taskrepeat.missedLine(daily(), NOW, ASLEEP), /3 scheduled runs since then did not happen, all due while Kosmos was not running./);
});

test('#10146 review 2: a nap under an hour does not put an hourly task on the person; a long sleep does', () => {
  const M = 60 * 1000;
  const hourly = daily({ repeat: { every: 'hour' }, lastRunAt: iso(NOW - 140 * M) });   // ran at 9:40
  assert.equal(taskrepeat.repeatProblem(hourly.repeat), null, 'CONTROL: a real hourly rule');
  const nap = [{ from: NOW - 75 * M, to: NOW - 60 * M }];   // 10:45 to 11:00, over the 11am slot, 15 minutes
  assert.ok(taskrepeat.missedWhileDown(hourly, NOW, nap).count >= 1, 'CONTROL: the nap did cover a slot');
  assert.equal(mt.unreviewedMissedDown(hourly, NOW, nap), false);
  const sleep = [{ from: NOW - 130 * M, to: NOW - 60 * M }];   // 9:50 to 11:00, 70 minutes
  assert.equal(mt.unreviewedMissedDown(hourly, NOW, sleep), true, 'CONTROL: an hour and more counts');
});

test('#10146 review 3: just after waking the owner is told first; an hour later, still not run, it is on the person', () => {
  const night = [{ from: NOW - 13 * H, to: NOW - 5 * 60 * 1000 }];   // 11pm to 11:55am: the 9am slot, woke 5 minutes ago
  assert.equal(mt.unreviewedMissedDown(daily({ lastRunAt: iso(NOW - D) }), NOW, night), false, 'red at the moment the owner is told');
  assert.equal(mt.unreviewedMissedDown(daily({ lastRunAt: iso(NOW - D) }), NOW + H, night), true, 'CONTROL: an hour after waking, not run');
});

test('#10146 review 7: only a latest missed run due while Kosmos was not running puts it on the person', () => {
  const t = daily({ lastRunAt: iso(NOW - 3 * D) });   // missed Sunday, Monday and today at 9am
  const sunday = [{ from: NOW - 2 * D - 4 * H, to: NOW - 2 * D }];   // asleep over Sunday's 9am only
  assert.equal(taskrepeat.missedWhileDown(t, NOW, sunday).count, 1, 'CONTROL: one missed run fell in the sleep');
  assert.equal(mt.unreviewedMissedDown(t, NOW, sunday), false, 'the latest run, missed while Kosmos ran, was said to be in a sleep');
  const thisMorning = [{ from: NOW - 6 * H, to: NOW - 2 * H }];   // asleep over today's 9am
  assert.equal(mt.unreviewedMissedDown(t, NOW, thisMorning), true, 'CONTROL: the latest run in the sleep');
});
