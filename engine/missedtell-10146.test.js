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
  lastRunAt: iso(NOW - 3 * D), ...o });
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
  assert.equal(mt.missedForPersonCount(list, NOW, []), 1, 'without a down time only the person-reviewed one');
});

test('#10146: the app icon adds it to what waits on the person', () => {
  assert.equal(waitingTotal({ needsYou: 1, projectsUnread: 2, heldForYou: 1, missedForYou: 3 }, []), 7);
  assert.equal(waitingTotal({ needsYou: 1, projectsUnread: 2, heldForYou: 1 }, []), 4, 'CONTROL: absent counts 0');
});

test('#10146: missedWhileDown is the count missedLine words (the factor kept the words)', () => {
  assert.deepEqual(taskrepeat.missedWhileDown(daily(), NOW, ASLEEP), { count: 3, capped: false });   // Sunday, Monday and today at 9am, all inside the down time
  assert.match(taskrepeat.missedLine(daily(), NOW, ASLEEP), /3 scheduled runs since then did not happen, all due while Kosmos was not running./);
});
