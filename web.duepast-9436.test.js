'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9436 item 2 (feedback: a task whose date window had closed still read as a live item): an open task whose due
 * date has gone by on this computer's calendar says so, on the Tasks row and the task page, on `kosmos task show`, and on
 * a `kosmos task list --all` row. A date is a whole day: it has passed only once that day has ended. A closed task, a
 * date still to come, today's date and no date print as before.
 *
 * The page's tskDuePassed is a copy of engine/localstamp.js dayPassed; the first test runs both on the same dates.
 *
 *   node --test web.duepast-9436.test.js
 */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');
const { dayPassed } = require('./engine/localstamp');
const tasklist = require('./engine/tasklist');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const tskDuePassed = new Function(page.liftAll(SCRIPT, ['tskDuePassed']) + '\nreturn tskDuePassed;')();
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const NOW = at(2026, 11, 29, 0, 5);   // five past midnight, local: yesterday has just ended

test('the page and the engine agree, date by date; a date passes only once its day has ended', () => {
  const cases = [
    ['2026-11-28', true], ['2026-11-29', false], ['2026-11-30', false], ['2025-12-31', true], ['2027-01-01', false],
    ['2026-1-28', false], ['', false], [undefined, false], [null, false], [20261128, false], ['2026-11-28T00:00', false],
  ];
  for (const [day, want] of cases) {
    assert.equal(dayPassed(day, NOW), want, 'engine ' + String(day));
    assert.equal(tskDuePassed(day, false, NOW), want, 'page ' + String(day));
  }
  // The end of the day itself: a minute before midnight the date has not passed, at midnight it has.
  assert.equal(dayPassed('2026-11-28', at(2026, 11, 28, 23, 59)), false);
  assert.equal(tskDuePassed('2026-11-28', false, at(2026, 11, 28, 23, 59)), false);
  assert.equal(dayPassed('2026-11-28', at(2026, 11, 29, 0, 0)), true);
  assert.equal(tskDuePassed('2026-11-28', false, at(2026, 11, 29, 0, 0)), true);
  assert.equal(tskDuePassed('2026-11-28', true, NOW), false, 'a closed task never reads as past its date');
  assert.equal(dayPassed('2026-11-28', NaN), false, 'no clock, no answer');
  assert.equal(tskDuePassed('2026-11-28', false, NaN), false, 'no clock, no answer (page)');
});

test('the Tasks row says "due <date>, passed" on an open task whose date has gone by, and not otherwise (controls)', () => {
  const row = (t) => new Function('TSK', 'LAST', 'esc', 'agoWords', 'tskKey', 'claimNotReported', 'tskAgentName', 'tskDuePassed', 'TSK_GROUPS',
    page.liftAll(SCRIPT, ['pjChainText', 'pjChainSpoken', 'tskChainOf', 'tskRow']) + '\nreturn tskRow;')({ sel: new Set(), by: 'status', fold: new Set() }, [], (s) => String(s), () => 'just now',
    (x) => x.projectId + '#' + x.number, () => '', (s) => s, tskDuePassed, [])(t, { depth: 0, crumb: false, kids: 0 });
  const base = { number: 4, sentence: 'Send the invoices', projectId: 'p1', projectName: 'Books', createdAt: new Date(NOW).toISOString(), state: 'held', who: 'ada' };
  assert.match(row({ ...base, dueDate: '2020-01-01' }), /<span class="tsk-duepast">due 2020-01-01, passed<\/span>/);
  assert.match(row({ ...base, dueDate: '2099-01-01' }), /<span>due 2099-01-01<\/span>/, 'CONTROL: a date to come prints as before');
  assert.doesNotMatch(row({ ...base, dueDate: '2099-01-01' }), /tsk-duepast|passed/);
  assert.match(row({ ...base, state: 'closed', dueDate: '2020-01-01' }), /<span>due 2020-01-01<\/span>/, 'a closed task prints its date as before');
  assert.doesNotMatch(row({ ...base, state: 'closed', dueDate: '2020-01-01' }), /tsk-duepast/);
  assert.doesNotMatch(row(base), /due /, 'no date, no due words');
});

test('the task page has the note under its due field, hidden until the painter shows it, and the painter reads the date', () => {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(html, /<p class="dhint" id="tk-due-past" hidden[^>]*>This date has passed and the task is still open\.<\/p>/);
  assert.doesNotMatch(html, /id="tk-due"[^>]*aria-describedby/, 'review 2: not described in the markup, where the note starts hidden');
  assert.match(SCRIPT, /\n  if \(typeof tkDuePastPaint === 'function'\) tkDuePastPaint\(t\);/, 'the task page painter calls it');
  const el = { hidden: true };
  const attrs = {};
  const input = { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
  const paint = new Function('document', 'tskDuePassed', page.liftAll(SCRIPT, ['tkDuePastPaint']) + '\nreturn tkDuePastPaint;')(
    { getElementById: (id) => (id === 'tk-due-past' ? el : id === 'tk-due' ? input : null) }, tskDuePassed);
  const check = (t, shown, why) => {
    paint(t, NOW);
    assert.equal(el.hidden, !shown, why);
    assert.equal(attrs['aria-describedby'], shown ? 'tk-due-past' : undefined, why + ': the field is described only while the note shows');
  };
  check({ dueDate: '2026-11-28' }, true, 'an open task past its date shows the note');
  check({ dueDate: '2026-11-29' }, false, 'today: hidden');
  check({ dueDate: '2026-11-28', closedAt: '2026-11-28T10:00:00Z' }, false, 'closed: hidden');
  check({ dueDate: '2026-11-28', progress: { closed: false }, closedAt: 'x' }, true, 'parts: their progress decides');
  check({ dueDate: '2026-11-28', progress: { closed: true } }, false, 'parts all closed: hidden');
  check({}, false, 'no date: hidden');
  assert.match(html, /\.tsk-row \.meta \.tsk-duepast, #tk-due-past \{ color: var\(--danger\); \}/, 'review 3: the row and the page note both in the missed colour');
});

test('kosmos task show says the date has passed on an open task, and not on a closed one or a date to come', () => {
  const show = (x) => tasklist.showLines({ tasks: [{ number: 4, sentence: 'Send the invoices', whoNames: ['ada'], ...x }] }, 4, 'books').lines.find((l) => l.startsWith('Due:'));
  assert.equal(show({ dueDate: '2020-01-01' }), 'Due: 2020-01-01 (the date has passed and the task is still open)');
  assert.equal(show({ dueDate: '2099-01-01' }), 'Due: 2099-01-01', 'CONTROL');
  assert.equal(show({ dueDate: '2020-01-01', isClosed: true }), 'Due: 2020-01-01');
  assert.equal(show({}), undefined);
});

test('a kosmos task list --all row adds "due <date>, passed" after what it waits on', () => {
  const AT = new Date(NOW).toISOString();
  const across = (x, flag = 'open') => tasklist.acrossLines({ all: true, listState: tasklist.COMPACT[flag], tasks: [{ projectId: 'books', number: 4, sentence: 'Send the invoices', whoNames: ['ada'], lastActivityAt: AT, ...x }] }, flag, { now: NOW }).lines[0];
  const plain = across({});
  assert.match(plain, /\(last activity today\)$/, 'CONTROL: a row with no date');
  assert.equal(across({ dueDate: '2026-11-30' }), plain, 'a date to come prints as before');
  assert.equal(across({ dueDate: '2026-11-29' }), plain, 'today\'s date has not passed');
  assert.match(across({ dueDate: '2026-11-28' }), /\(last activity today; due 2026-11-28, passed\)$/);
  assert.match(across({ dueDate: '2026-11-28', onHold: true, onHoldForPerson: true }, 'blocked'), /\(last activity today; waits on the person; due 2026-11-28, passed\)$/,
    'the reported case: held, waiting on the person, its date gone by');
});
