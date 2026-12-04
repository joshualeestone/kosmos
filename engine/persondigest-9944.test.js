'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9944: "Your day" for the person (engine/persondigest.js): what finished today and what waits on them, from a
   projects snapshot. The snapshot and the day are given; no store is read. */

const test = require('node:test');
const assert = require('node:assert/strict');
const pd = require('./persondigest');
const fb = require('./feedback');

const DATE = '2026-11-03';
const at = (h, d = 3) => new Date(2026, 10, d, h, 0).toISOString();
const run = (projects) => pd.digest({ projects, date: DATE, dateKey: fb.dateKey });

const P = (id, tasks, extra) => ({ id, name: id.toUpperCase(), agents: ['dana'], tasks, ...(extra || {}) });

test('#9944: a task closed today is finished; one closed yesterday or still open is not', () => {
  const out = run([P('alpha', [
    { number: 1, sentence: 'Ship the thing', closedAt: at(10) },
    { number: 2, sentence: 'Yesterday', closedAt: at(10, 2) },
    { number: 3, sentence: 'Still open' },
  ])]);
  assert.deepEqual(out.finished.map((x) => x.number), [1]);
  assert.equal(out.finished[0].sentence, 'Ship the thing');
  assert.equal(out.finished[0].projectName, 'ALPHA');
  assert.deepEqual(out.waiting, []);
});

test('#9944: a close that is not a completion is not finished (replaced, closed without running)', () => {
  const out = run([P('alpha', [
    { number: 1, sentence: 'replaced', closedAt: at(10), replacedBy: 4 },
    { number: 2, sentence: 'unrun', closedAt: at(10), closedUnrun: true },
    { number: 3, sentence: 'done', closedAt: at(11) },
  ])]);
  assert.deepEqual(out.finished.map((x) => x.number), [3], 'CONTROL: a real close today is kept');
});

test('#9944: a task held for the person waits on them, with its reason and suggested answer', () => {
  const out = run([P('alpha', [
    { number: 5, sentence: 'Pick a name', onHold: true, onHoldForPerson: true, onHoldBecause: 'which name do you want', onHoldSuggest: 'Kosmos' },
    { number: 6, sentence: 'Held by the agent for itself', onHold: true },
    { number: 7, sentence: 'Marked but not held', onHoldForPerson: true },
  ])]);
  assert.deepEqual(out.waiting, [{ project: 'alpha', projectName: 'ALPHA', number: 5, sentence: 'Pick a name', because: 'which name do you want', suggest: 'Kosmos' }]);
});

test('#9944: archived and paused projects are left out of both lists', () => {
  const t = [{ number: 1, sentence: 'done', closedAt: at(10) }, { number: 2, sentence: 'ask', onHold: true, onHoldForPerson: true }];
  const out = run([P('arch', t, { archived: true }), P('pause', t, { paused: true }), P('live', t)]);
  assert.deepEqual(out.finished.map((x) => x.project), ['live']);
  assert.deepEqual(out.waiting.map((x) => x.project), ['live'], 'CONTROL: the live project counts');
});

test('#9944: a task closed through its parts counts on the day its last part closed', () => {
  const out = run([P('alpha', [
    { number: 1, sentence: 'parts', parts: [{ who: 'dana', text: 'a', closedAt: at(9) }, { who: 'eli', text: 'b', closedAt: at(15) }] },
    { number: 2, sentence: 'half', parts: [{ who: 'dana', text: 'a', closedAt: at(9) }, { who: 'eli', text: 'b' }] },
  ])]);
  assert.deepEqual(out.finished.map((x) => x.number), [1], 'a task with an open part is not finished');
});

test('#9944: newest finished first; waiting by project name then number; long lists say how many more', () => {
  const many = [];
  for (let i = 1; i <= pd.MAX_EACH + 3; i++) many.push({ number: i, sentence: 'x' + i, closedAt: at(8 + (i % 12)) });
  const out = run([P('alpha', many)]);
  assert.equal(out.finished.length, pd.MAX_EACH);
  assert.equal(out.more.finished, 3);
  const times = run([P('a', [{ number: 1, sentence: 'early', closedAt: at(8) }, { number: 2, sentence: 'late', closedAt: at(18) }])]);
  assert.deepEqual(times.finished.map((x) => x.number), [2, 1]);
  const w = run([P('zed', [{ number: 2, sentence: 'z', onHold: true, onHoldForPerson: true }]), P('amy', [{ number: 9, sentence: 'a', onHold: true, onHoldForPerson: true }, { number: 3, sentence: 'b', onHold: true, onHoldForPerson: true }])]);
  assert.deepEqual(w.waiting.map((x) => x.project + x.number), ['amy3', 'amy9', 'zed2']);
  assert.equal(w.more.waiting, 0);
});

test('#9944: a task with no sentence is named by its number; nothing the snapshot lacks is invented', () => {
  const out = run([P('alpha', [{ number: 8, closedAt: at(10) }]), { id: 'noname', tasks: [{ number: 1, sentence: 's', closedAt: at(10) }] }, null, { tasks: [] }]);
  assert.equal(out.finished.find((x) => x.number === 8).sentence, 'task #8');
  assert.equal(out.finished.find((x) => x.project === 'noname').projectName, 'noname');
  assert.equal(out.finished.length, 2);
});

test('#9944: the switch is on unless the person turned it off', () => {
  assert.equal(pd.yourDayOn(undefined), true);
  assert.equal(pd.yourDayOn({}), true);
  assert.equal(pd.yourDayOn({ yourDay: true }), true);
  assert.equal(pd.yourDayOn({ yourDay: false }), false);
  assert.equal(pd.yourDayOn({ waitingBadge: false }), true, 'CONTROL: another switch does not turn it off');
});
