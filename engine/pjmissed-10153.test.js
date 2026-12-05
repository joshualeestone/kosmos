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
  const ago = new Date(Date.now() - 2 * 24 * H).toISOString();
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
