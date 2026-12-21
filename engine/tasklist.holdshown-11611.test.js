'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11611: what both CLIs print about whether the person's screen has shown a for-you hold's question
   (engine/tasklist.js shownWords, from the board's onHoldShownAt: a time, or null for not yet; no key is an older board).

     node --test engine/tasklist.holdshown-11611.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const tasklist = require('./tasklist');

const row = (extra) => ({ number: 3, sentence: 'pick a price', state: 'open', onHold: true, onHoldForPerson: true, onHoldBecause: 'which price?', ...extra });
const show = (t) => tasklist.showLines({ tasks: [t] }, 3, 'shop').lines.find((l) => l.startsWith('State: '));
const compact = (t) => tasklist.compactLines({ tasks: [t], count: 1, listState: 'held' }, 'blocked', 'shop').lines[0];

test('not shown yet: task show and the held list say so', () => {
  assert.match(show(row({ onHoldShownAt: null })), /, waiting on the person \(.*\), its question not shown on the person's screen yet$/);
  assert.match(compact(row({ onHoldShownAt: null })), /  \(its question not shown on the person's screen yet\)/);
});

test('shown: the time it was first shown, on this computer\'s clock', () => {
  const at = '2026-12-20T15:04:00.000Z';
  const d = new Date(at);
  const p = (n) => String(n).padStart(2, '0');
  const local = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  assert.ok(show(row({ onHoldShownAt: at })).endsWith(', its question shown on the person\'s screen at ' + local));
  assert.ok(compact(row({ onHoldShownAt: at })).includes('  (its question shown on the person\'s screen at ' + local + ')'));
});

test('an older board (no key), an ordinary hold, the person\'s own hold and a closed task say nothing about it', () => {
  for (const t of [row(), row({ onHoldForPerson: false, onHoldShownAt: null }), row({ onHoldByPerson: true, onHoldShownAt: null }),
    row({ isClosed: true, onHoldShownAt: null }), row({ closedAt: '2026-12-20T10:00:00.000Z', onHoldShownAt: null })]) {
    assert.doesNotMatch(show(t) || '', /person's screen/);
    assert.doesNotMatch(compact(t), /person's screen/);
  }
  assert.match(show(row()), /waiting on the person/, 'control: the older board\'s row still says what it waits on');
});
