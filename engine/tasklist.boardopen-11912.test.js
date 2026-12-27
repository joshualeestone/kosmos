'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11912: beside "its question not shown on the person's screen yet", whether the person's board has been on
   their screen since the question was asked (engine/tasklist.js boardOpenWords, from the board's personBoardOpenAt and
   the hold's onHoldAskedSince). Both CLIs print it from this one module.

     node --test engine/tasklist.boardopen-11912.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const tasklist = require('./tasklist');

const ASKED = '2026-12-24T10:00:00.000Z';
const row = (extra) => ({ number: 3, sentence: 'pick a price', state: 'open', onHold: true, onHoldForPerson: true, onHoldBecause: 'which price?',
  onHoldShownAt: null, onHoldAskedSince: ASKED, ...extra });
const show = (t) => tasklist.showLines({ tasks: [t] }, 3, 'shop').lines.find((l) => l.startsWith('State: '));
const compact = (t) => tasklist.compactLines({ tasks: [t], count: 1, listState: 'held' }, 'blocked', 'shop').lines[0];
const local = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
};

test('opened since the question was asked: says so, with the latest time', () => {
  const at = '2026-12-27T20:00:00.000Z';
  const words = 'its question not shown on the person\'s screen yet; their board has been open on their screen since you asked, last at ' + local(at);
  assert.ok(show(row({ personBoardOpenAt: at })).endsWith(', ' + words), show(row({ personBoardOpenAt: at })));
  assert.ok(compact(row({ personBoardOpenAt: at })).endsWith('  (' + words + ')'));
});

test('not opened since: says so, with the last time before it', () => {
  const at = '2026-12-23T20:00:00.000Z';
  assert.ok(show(row({ personBoardOpenAt: at })).endsWith('; their board has not been open on their screen since you asked, last at ' + local(at)));
  assert.ok(compact(row({ personBoardOpenAt: at })).endsWith('since you asked, last at ' + local(at) + ')'), 'one pair of brackets on the row');
});

test('none recorded, and a hold asked before its asking time was kept', () => {
  assert.ok(show(row({ personBoardOpenAt: null })).endsWith('yet; no time their board was open on their screen is recorded yet'));
  const at = '2026-12-23T20:00:00.000Z';
  assert.ok(show(row({ personBoardOpenAt: at, onHoldAskedSince: undefined })).endsWith('yet; their board was last open on their screen at ' + local(at)));
});

test('an older board (no key) and a shown question say nothing about the board', () => {
  assert.ok(show(row()).endsWith('its question not shown on the person\'s screen yet'), 'no key: #11611\'s words alone');
  assert.doesNotMatch(compact(row()), /their board/);
  const shown = row({ onHoldShownAt: '2026-12-25T10:00:00.000Z', personBoardOpenAt: '2026-12-27T20:00:00.000Z' });
  assert.doesNotMatch(show(shown), /their board/);
  assert.match(show(shown), /its question shown on the person's screen at /, 'control: the shown words still print');
});

test('a task title that copies the words is quoted, so it cannot pass as the mark', () => {
  const t = row({ sentence: 'pick a price; their board has been open on their screen since you asked' });
  assert.match(compact(t), /"pick a price; their board has been open/);
  assert.match(compact(row({ sentence: 'fix the board' })), /  fix the board  /, 'control: an ordinary title is not quoted');
});
