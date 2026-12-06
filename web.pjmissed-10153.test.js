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

test('#10153 Leave it: the row offers it only while it waits on the person for a run missed while Kosmos was off', () => {
  const { tskRepeatSentence, tskRepeatMissed } = new Function('tskAgentName',
    page.liftAll(SCRIPT, ['agoWords', 'tskRepeatMissed', 'tskToldSentence', 'tskRepeatSentence']) + '\nreturn { tskRepeatSentence, tskRepeatMissed };')((s) => s);
  const row = (t) => new Function('TSK', 'LAST', 'esc', 'agoWords', 'tskKey', 'claimNotReported', 'tskAgentName', 'tskRepeatSentence', 'tskRepeatMissed', 'TSK_GROUPS',
    page.liftAll(SCRIPT, ['pjChainText', 'pjChainSpoken', 'tskChainOf', 'tskRow']) + '\nreturn tskRow;')({ sel: new Set(), by: 'status', fold: new Set() }, [], (s) => String(s), () => 'just now',
    (x) => x.projectId + '#' + x.number, () => '', (s) => s, tskRepeatSentence, tskRepeatMissed, [])(t, { depth: 0, crumb: false, kids: 0 });
  const t = { number: 4, sentence: 'Daily report', projectId: 'p1', projectName: 'Watch', createdAt: new Date().toISOString(), state: 'decision', who: 'ada',
    repeat: { every: 'day', at: '09:00' }, repeatWords: 'every day at 9am', repeatMissed: 1, repeatMissedWords: 'today at 9am', repeatMissedDown: true };
  assert.match(row(t), /<button type="button" class="tsk-leave" data-leave-missed="p1#4" aria-label="Leave task 4 for its next run">Leave it<\/button><\/div>/);
  assert.doesNotMatch(row({ ...t, repeatMissedDown: undefined }), /data-leave-missed/, 'a miss the owner answers');
  assert.doesNotMatch(row({ ...t, state: 'assigned' }), /data-leave-missed/, 'not in Needs Your Decision');
  // The click is wired, and the button keeps focus across a repaint like the row's other buttons.
  assert.match(SCRIPT, /if \(\(b = el\('\[data-leave-missed\]'\)\)\) \{ tskLeaveMissed\(b\.dataset\.leaveMissed\); return; \}/);
  assert.match(SCRIPT, /const TSK_FOCUS_KEYS = \[[^\]]*'data-leave-missed'/);
  assert.match(SCRIPT, /'\/task\/' \+ number \+ '\/missed-leave'/);
});
