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
  assert.match(row(t), /or leave it for the next run\. <button type="button" class="tsk-leave" data-leave-missed="p1#4" aria-label="Leave it: task 4 of Watch, for its next run">Leave it<\/button> Repeats every day at 9am\./,
    'the button sits right after the sentence that offers it');
  assert.doesNotMatch(row({ ...t, repeatMissedDown: undefined }), /data-leave-missed/, 'a miss the owner answers');
  // Review 6: if the sentence ever changes, the button still shows, at the end of the line.
  const odd = new Function('TSK', 'LAST', 'esc', 'agoWords', 'tskKey', 'claimNotReported', 'tskAgentName', 'tskRepeatSentence', 'tskRepeatMissed', 'TSK_GROUPS',
    page.liftAll(SCRIPT, ['pjChainText', 'pjChainSpoken', 'tskChainOf', 'tskRow']) + '\nreturn tskRow;')({ sel: new Set(), by: 'status', fold: new Set() }, [], (s) => String(s), () => 'just now',
    (x) => x.projectId + '#' + x.number, () => '', (s) => s, () => 'Some other words.', tskRepeatMissed, [])(t, { depth: 0, crumb: false, kids: 0 });
  assert.match(odd, /Some other words\. <button type="button" class="tsk-leave"[^>]*>Leave it<\/button><\/div>/);
  assert.doesNotMatch(row({ ...t, state: 'assigned' }), /data-leave-missed/, 'not in Needs Your Decision');
  // The click is wired, and the button keeps focus across a repaint like the row's other buttons.
  assert.match(SCRIPT, /if \(\(b = el\('\[data-leave-missed\]'\)\)\) \{ tskLeaveMissed\(b\.dataset\.leaveMissed\); return; \}/);
  assert.match(SCRIPT, /const TSK_FOCUS_KEYS = \[[^\]]*'data-leave-missed'/);
  assert.match(SCRIPT, /'\/task\/' \+ number \+ '\/missed-leave'/);
});

test('#10153 review 2: tskLeaveMissed posts the leave, says what happened, and repaints either way', async () => {
  const run = async (answer) => {
    const calls = [];
    const msg = { textContent: '', tabIndex: 0, focus() { this.focused = true; } };
    let loads = 0;
    const TSK = { busy: false };
    const fetch = async (url, opts) => { calls.push({ url, opts }); if (answer === 'down') throw new Error('offline'); return { ok: answer.ok, status: answer.status || (answer.ok ? 200 : 400), json: async () => answer.body }; };
    const fn = new Function('TSK', 'fetch', 'document', 'tskLoad', 'asSentence',
      page.liftAll(SCRIPT, ['tskLeaveMissed']) + '\nreturn tskLeaveMissed;')(TSK, fetch, { getElementById: () => msg }, () => { loads++; }, (s) => s.charAt(0).toUpperCase() + s.slice(1) + '.');
    await fn('p 1#7');
    return { calls, msg, loads, TSK };
  };
  const ok = await run({ ok: true, body: { ok: true } });
  assert.equal(ok.calls.length, 1);
  assert.equal(ok.calls[0].url, '/api/project/p%201/task/7/missed-leave');
  assert.equal(ok.calls[0].opts.method, 'POST');
  assert.equal(ok.msg.textContent, 'Left task 7 for its next run.');
  assert.equal(ok.loads, 1);
  assert.equal(ok.TSK.busy, false, 'busy is released');
  const no = await run({ ok: false, status: 409, body: { error: 'that task is not waiting on you for a missed run' } });
  assert.equal(no.msg.textContent, 'Task 7 is no longer waiting on you.', 'another tab or the run got there first: not an error');
  assert.equal(no.loads, 1, 'a refused leave still repaints, so a stale row goes');
  const gone = await run({ ok: false, status: 409, body: { error: 'that task is closed' } });
  assert.equal(gone.msg.textContent, 'That task is closed.');
  const down = await run('down');
  assert.equal(down.msg.textContent, 'We could not reach Kosmos, so nothing was changed.');
  // A second click while one is in flight sends nothing.
  const calls = [];
  const busy = new Function('TSK', 'fetch', 'document', 'tskLoad', 'asSentence', page.liftAll(SCRIPT, ['tskLeaveMissed']) + '\nreturn tskLeaveMissed;')(
    { busy: true }, async (u) => { calls.push(u); return { ok: true, json: async () => ({}) }; }, { getElementById: () => ({}) }, () => {}, (s) => s);
  await busy('p1#7');
  assert.equal(calls.length, 0);
});
