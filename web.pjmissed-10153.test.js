'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10153: the project card's pill and the Issue tile's filter read summary.missedForYou (pjPillOf, pjNeedsPerson).
 *   node --test web.pjmissed-10153.test.js */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const { pjPillOf, pjNeedsPerson } = new Function('GLYPH', page.liftAll(SCRIPT, ['pjPillOf', 'pjNeedsPerson']) + '\nreturn { pjPillOf, pjNeedsPerson };')({ question: '?', paused: 'P', restarting: 'R' });
const proj = (summary, extra = {}) => ({ id: 'p1', name: 'Launch', summary, ...extra });

test('#10153: a missed run waiting on the person reads Missed run, calm, and needs no roster', () => {
  const pill = pjPillOf(proj({ missedForYou: 1 }), false);
  assert.equal(pill.label, 'Missed run');
  assert.equal(pill.cls, 'question');
  assert.equal(pjPillOf(proj({ missedForYou: 1 }), true).label, 'Missed run', 'with the agents unreadable too');
  assert.equal(pjPillOf(proj({ missedForYou: 1 }, { paused: true }), false).label, 'Missed run', 'above Paused');
  assert.notEqual(pjPillOf(proj({}), false).label, 'Missed run', 'CONTROL: none');
});

test('#10153: an agent\'s Issue or Question, and a task held for you, outrank it; held questions are not "Question held" over it', () => {
  assert.equal(pjPillOf(proj({ missedForYou: 1, needsYou: 1, needsYouQuestions: 0 }), false).label, 'Issue');
  assert.equal(pjPillOf(proj({ missedForYou: 1, needsYou: 1, needsYouQuestions: 1 }), false).label, 'Question');
  assert.equal(pjPillOf(proj({ missedForYou: 1, heldForYou: 1 }), false).label, 'Question');
  assert.equal(pjPillOf(proj({ missedForYou: 1, needsYou: 1, needsYouQuestions: 1, needsYouHeld: 1 }), false).label, 'Question');
  assert.equal(pjPillOf(proj({ needsYou: 1, needsYouQuestions: 1, needsYouHeld: 1 }), false).label, 'Question held', 'CONTROL');
});

test('#10153: the Issue tile counts the project (pjNeedsPerson), and not while the agents are unreadable', () => {
  assert.equal(pjNeedsPerson(proj({ missedForYou: 1 }), false), true);
  assert.equal(pjNeedsPerson(proj({}), false), false, 'CONTROL');
  assert.equal(pjNeedsPerson(proj({ missedForYou: 1 }), true), false, 'as for a held task, the tile says nothing it cannot read');
});
