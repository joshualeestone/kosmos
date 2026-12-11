'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10769: Claude Code's tick-several question form (multiSelect) had no buttons in Kosmos, and a typed reply was
 * refused, so a person away from the computer could not answer it. Its keys were measured on Claude Code 2.1.345 (the
 * comments on #10769): a digit ticks or unticks its row and the highlight stays; Enter on a row toggles it; Down stops at
 * Submit; Enter on Submit submits (with nothing ticked it opens a review step instead). So each row gets a Tick or Untick
 * button (its digit), and Submit, offered once something is ticked, walks the highlight down to Submit and presses
 * Enter only there. The screens are real captures (test-support/claude-screens, 2.1.345) and states built from them.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-multiselect-10769-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const status = require('./status');
const fleet = require('../test-support/fleet');

const screen = (f) => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', f + '.txt'), 'utf8');
const PICK = screen('question-menu-multiselect-2.1.345');   // nothing ticked, highlight on Rye
const SUB = screen('question-menu-multiselect-submit-highlighted-2.1.345');   // Rye ticked, highlight on Submit
const ROWS = ['1. [ ] Rye', '2. [ ] Wheat', '3. [ ] Spelt', '4. [ ] Type something else'];
const FOOT = '↑/↓ to navigate · space to toggle · esc to cancel';
/* PICK with the boxes in `ticks` ticked and the highlight on row `hl` (1 to 4) or 'submit', with that place's footer. */
function form(ticks, hl) {
  let s = PICK.replace('  ❯ 1. [ ] Rye', '    1. [ ] Rye');
  for (const r of ROWS) {
    const label = r.slice(7);
    const drawn = ticks.includes(label) ? r.replace('[ ]', '[✔]') : r;
    const n = Number(r[0]);
    s = s.replace('    ' + r, (hl === n ? '  ❯ ' : '    ') + drawn);
  }
  if (hl === 'submit') s = s.replace('       Submit', '  ❯    Submit').replace(FOOT, '↑/↓ to navigate · enter to confirm · esc to cancel');
  if (hl === 4) s = s.replace(FOOT, '↑/↓ to navigate · enter to confirm · ctrl+g to edit in Vim · esc to cancel');
  return s;
}
const IDLE = '⏺ Done\n\n────────\n❯ \n────────\n  bypass permissions on (shift+tab to cycle)';
const PANE = { command: '2.1.345', title: '✳ x', session: 'x', name: 'x' };
const labels = (m) => m && m.options.map((o) => o.n + ' ' + o.label);

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
function arm(screens) {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok('2.1.345\t\t0\n');
    if (args[0] === 'capture-pane') return ok(screens.length > 1 ? screens.shift() : screens[0]);
    return ok();
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return { keys: () => calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]) };
}
function withClaude(shown, fn) {
  const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen: shown })]);
  return Promise.resolve().then(() => fn(board)).finally(() => board.restore());
}
test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('#10769 the built states match the captures they come from', () => {
  assert.equal(form([], 1), PICK);
  assert.equal(form(['Rye'], 'submit'), SUB);
});

test('#10769 a tick-several form: Tick or Untick per row, and Submit once something is ticked', () => {
  assert.deepEqual(labels(status.claudeQuestionMenu(PICK)), ['1 Tick Rye', '2 Tick Wheat', '3 Tick Spelt'], 'nothing ticked: no Submit');
  const one = status.claudeQuestionMenu(form(['Rye'], 2));
  assert.deepEqual(labels(one), ['1 Untick Rye', '2 Tick Wheat', '3 Tick Spelt', '5 Submit: Rye']);
  assert.equal(one.options[3].submit, true);
  assert.deepEqual(one.ticked, ['Rye']);
  assert.deepEqual(labels(status.claudeQuestionMenu(form(['Rye', 'Spelt'], 1))).slice(-1), ['5 Submit: Rye; Spelt']);
  // With the highlight on Submit a digit does nothing (measured), so only Submit is offered there.
  assert.deepEqual(labels(status.claudeQuestionMenu(SUB)), ['5 Submit: Rye']);
  for (const s of [PICK, form(['Rye'], 2), SUB]) {
    assert.equal(status.claudeQuestionMenuUp(s), true);
    assert.equal(status.classify(PANE, s).state, 'needs_you');
    const q = chat.questionIn(s, 'claude');
    assert.ok(q && /Ask · Breads/.test(q.text), 'the page shows the form from its header');
    assert.deepEqual(chat.optionsIn(q.text), status.claudeQuestionMenu(s).options.map((o) => ({ n: o.n, label: o.label })));
  }
});

test('#10769 the identity carries every box but not the highlight', () => {
  const q = (s) => status.claudeQuestionMenu(s).question;
  assert.notEqual(q(form(['Rye'], 1)), q(PICK), 'a tick is another question to a press');
  assert.equal(q(form(['Rye'], 1)), q(form(['Rye'], 3)), 'moving the highlight is not');
  assert.equal(q(form(['Rye'], 1)), q(SUB));
  assert.equal(status.claudeAskMultiWhere(form(['Rye'], 4)).question, q(SUB), 'the walk reads the free row too');
});

test('#10769 a Tick press sends its digit, reads answered when the box changes, and a stale press is refused', async () => {
  await withClaude(PICK, async (board) => {
    const m = status.claudeQuestionMenu(PICK);
    let t = arm([PICK, form(['Wheat'], 1)]);
    let r = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m.question, label: 'Tick Wheat' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['2']], JSON.stringify(r));
    // The page still shows nothing ticked; the screen has Wheat ticked now: nothing is pressed.
    t = arm([form(['Wheat'], 1)]);
    r = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m.question, label: 'Tick Wheat' });
    assert.deepEqual([r.ok, t.keys()], [false, []]);
    // A digit that changed nothing reads as not confirmed.
    t = arm([PICK, PICK]);
    r = await chat.answerQuestionMenu('casey', 1, board.agents, { question: m.question, label: 'Tick Rye' });
    assert.deepEqual([r.ok, r.answered], [true, false]);
  });
});

test('#10769 Submit walks down to Submit, one Down at a time, and presses Enter only there', async () => {
  const start = form(['Rye'], 1);
  await withClaude(start, async (board) => {
    const m = status.claudeQuestionMenu(start);
    const t = arm([start, start, form(['Rye'], 2), form(['Rye'], 3), form(['Rye'], 4), SUB, IDLE]);
    const r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['Down', 'Down', 'Down', 'Down', 'Enter']], JSON.stringify(r));
    assert.equal(r.label, 'Submit: Rye');
  });
  await withClaude(SUB, async (board) => {   // already on Submit: Enter at once
    const m = status.claudeQuestionMenu(SUB);
    const t = arm([SUB, SUB, IDLE]);
    const r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['Enter']]);
  });
});

/* Review 1: where the walk stands comes from the highlight, never the footer. The free row's "ctrl+g to edit" hint is not
   drawn when no editor is found (#10770's note), and then its footer reads exactly as Submit's. */
const SUB_FOOT = '↑/↓ to navigate · enter to confirm · esc to cancel';
const FREE_NO_EDITOR = form(['Rye'], 4).replace('↑/↓ to navigate · enter to confirm · ctrl+g to edit in Vim · esc to cancel', SUB_FOOT);
const CHOICE_UNDER_SUBMIT_FOOT = form(['Rye'], 2).replace(FOOT, SUB_FOOT);
test('#10769 review 1: Submit is where the highlight is, whatever the footer says', () => {
  assert.notEqual(FREE_NO_EDITOR, form(['Rye'], 4));
  assert.notEqual(CHOICE_UNDER_SUBMIT_FOOT, form(['Rye'], 2));
  assert.equal(status.claudeAskMultiWhere(FREE_NO_EDITOR).where, 'free', 'passed on the walk, never Submit');
  assert.equal(status.claudeAskMultiWhere(CHOICE_UNDER_SUBMIT_FOOT), null);
  assert.equal(status.claudeAskMultiWhere(form(['Rye'], 'submit').replace('  ❯    Submit', '       Submit')), null, 'no highlight');
  assert.equal(status.claudeQuestionMenu(CHOICE_UNDER_SUBMIT_FOOT), null);
  // Review 2: on the free row only Submit is offered (a digit there is not measured), with either footer.
  const vsCode = form(['Rye'], 4).replace('edit in Vim', 'edit in VS Code');
  assert.notEqual(vsCode, form(['Rye'], 4));
  for (const s of [FREE_NO_EDITOR, form(['Rye'], 4), vsCode]) assert.deepEqual(labels(status.claudeQuestionMenu(s)), ['5 Submit: Rye']);
  assert.equal(status.claudeAskMultiWhere(vsCode).where, 'free', 'review 3: an editor name of two words');
});

test('#10769 review 1: the walk passes a free row with no editor hint, and never presses Enter on a row', async () => {
  const start = form(['Rye'], 1);
  await withClaude(start, async (board) => {
    const m = status.claudeQuestionMenu(start);
    let t = arm([start, start, form(['Rye'], 2), form(['Rye'], 3), FREE_NO_EDITOR, SUB, IDLE]);
    let r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, t.keys()], [true, ['Down', 'Down', 'Down', 'Down', 'Enter']], JSON.stringify(r));
    t = arm([start, start, CHOICE_UNDER_SUBMIT_FOOT]);
    r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, t.keys()], [false, ['Down']]);
  });
});

test('#10769 the walk stops with no Enter when a box changes on the way, or Submit is never reached', async () => {
  const start = form(['Rye'], 1);
  await withClaude(start, async (board) => {
    const m = status.claudeQuestionMenu(start);
    let t = arm([start, start, form(['Rye', 'Wheat'], 2)]);   // somebody at the computer ticked Wheat
    let r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, t.keys()], [false, ['Down']], JSON.stringify(r));
    assert.match(r.because, /nothing was submitted/);
    t = arm([start]);   // the highlight never moves
    r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.equal(r.ok, false);
    assert.ok(!t.keys().includes('Enter'), 'Enter was pressed on a choice row, which toggles it');
    assert.ok(t.keys().length <= m.count + 1, 'the walk is bounded by the form');
    t = arm([start, start, IDLE]);   // the form went away on the way
    r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, t.keys()], [false, ['Down']]);
  });
});

test('#10769 Submit is not offered, or pressed, with nothing ticked', async () => {
  await withClaude(PICK, async (board) => {
    const m = status.claudeQuestionMenu(PICK);
    const t = arm([PICK]);
    const r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, t.keys()], [false, []]);
  });
});

test('#10769 a typed reply never closes the tick-several form: nothing is pressed', async () => {
  const s = form(['Rye'], 2);
  await withClaude(s, async (board) => {
    const m = status.claudeQuestionMenu(s);
    const t = arm([s, IDLE]);
    const r = await chat.closeQuestionMenu('casey', board.agents, { question: m.question });
    assert.deepEqual([r.ok, t.keys()], [false, []]);
    assert.match(r.because, /tick from a list/);
  });
});

test('#10769 no refusal offers a typed number on the tick-several form', async () => {
  const s = form(['Rye'], 2);
  await withClaude(s, async (board) => {
    const t = arm([s]);
    const v = await chat.deliverAsync('casey', 'A room post for Casey.', board.agents);
    assert.match(v.because, /showing a question on its screen/);
    assert.doesNotMatch(v.because, /by its number/);
    assert.deepEqual(t.keys(), []);
  });
});

test('#10769 shapes that are not this form exactly are refused', () => {
  const base = form(['Rye'], 2);
  assert.notEqual(form([], 4), form([], 1));
  const variants = [
    ['the free row highlighted with nothing ticked', form([], 4)],
    ['a footer that disagrees with the highlight', base.replace(FOOT, '↑/↓ to navigate · enter to confirm · esc to cancel')],
    ['Submit highlighted under the choice footer', SUB.replace('enter to confirm', 'space to toggle')],
    ['two highlights', base.replace('    1. [✔] Rye', '  ❯ 1. [✔] Rye')],
    ['no Submit row', base.replace('       Submit\n', '')],
    ['a row with no box', base.replace('3. [ ] Spelt', '3. Spelt')],
    ['the free row ticked', base.replace('4. [ ] Type something else', '4. [✔] Type something else')],
    ['a row after Submit', base.replace('       Submit\n', '       Submit\n    5. [ ] Oat\n')],
    ['a label holding the separator', base.replace('3. [ ] Spelt', '3. [ ] Spelt; Rye')],
    ['a tab of a several-question form', base.replace('Ask · Breads', 'Ask  Breads   Size   Submit')],
    ['a cut form (refused by the cut rule and by the row rules alike)', base.replace('    3. [ ] Spelt\n           Show spelt bread\n', '    ↓ 1 more\n')],
    ['two rows with the same words', base.replace('3. [ ] Spelt', '3. [ ] Wheat')],
  ];
  for (const [name, v] of variants) {
    assert.notEqual(v, base, name + ': the variant changed nothing');
    assert.equal(status.claudeQuestionMenu(v), null, name);
  }
  // Nine rows would make Submit's number two keys wide: refused. Eight are read (the control).
  const rows = (k) => Array.from({ length: k }, (_, i) => `    ${i + 1}. [ ] Bread ${i + 1}\n`).join('');
  const many = (k) => PICK.replace(/ {2}❯ 1\. \[ \] Rye[\s\S]*?(?= {4}4\. \[ \] Type)/, '  ❯' + rows(k - 1).slice(3)).replace('4. [ ] Type something else', `${k}. [ ] Type something else`);
  assert.equal(status.claudeQuestionMenu(many(8)).options.length, 7, 'seven choices, nothing ticked');
  assert.equal(status.claudeQuestionMenu(many(8)).count, 9);
  assert.equal(status.claudeQuestionMenu(many(9)), null);
});

test('#10769 review 2: a walk stopped on the free row leaves Submit to press, and Submit from there walks on', async () => {
  const start = form(['Rye'], 1);
  await withClaude(start, async (board) => {
    const m = status.claudeQuestionMenu(start);
    let t = arm([start, start, form(['Rye'], 2), form(['Rye'], 3), IDLE]);   // the third Down put the highlight on the free row; then a screen that is not the form stops the walk
    let r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, t.keys()], [false, ['Down', 'Down', 'Down']], JSON.stringify(r));
    const left = form(['Rye'], 4);
    const again = status.claudeQuestionMenu(left);
    assert.deepEqual(labels(again), ['5 Submit: Rye'], 'the form is not left without buttons');
    assert.equal(again.question, m.question, 'the same form to a press');
    t = arm([left, left, SUB, IDLE]);
    r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: again.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['Down', 'Enter']]);
  });
});

test('#10769 review 2: an Enter on Submit that leaves the form up reads as not confirmed', async () => {
  await withClaude(SUB, async (board) => {
    const m = status.claudeQuestionMenu(SUB);
    const t = arm([SUB, SUB, SUB]);
    const r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Submit: Rye' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, false, ['Enter']]);
  });
});

/* A tick-several question as a TAB of a form of several questions (Mona Lisa 12-11, on #10769: no buttons there, on
   #10788 and on public 0.8.57). Measured on 2.1.345 (real captures below): the tab ends in "Next", not "Submit"; its
   choice rows' footer adds "←/→ to switch"; a digit ticks its row; a digit on Next does nothing; Enter on Next opens the
   Submit tab, which #10788's buttons already answer. */
const TAB = screen('question-menu-multiselect-tab-choice-2.1.345');   // first question answered, nothing ticked here
const TAB_T = screen('question-menu-multiselect-tab-ticked-2.1.345');   // Rye ticked, highlight on Rye
const TAB_NEXT = screen('question-menu-multiselect-tab-next-highlighted-2.1.345');   // Rye ticked, highlight on Next
const TAB_FREE = screen('question-menu-multiselect-tab-free-highlighted-2.1.345');   // Rye ticked, highlight on the free row
const SUBMIT_TAB = TAB_NEXT.replace(/ {2}Which breads[\s\S]*$/, '  Sign colour:  Red\n  Breads:       Rye\n\n  ❯ 1. Submit answers\n    2. Cancel\n\n  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel\n');

test('#10769 a tick-several tab of several questions: Tick or Untick per row, and Next once something is ticked', () => {
  assert.deepEqual(labels(status.claudeQuestionMenu(TAB)), ['1 Tick Rye', '2 Tick Wheat', '3 Tick Spelt']);
  assert.deepEqual(labels(status.claudeQuestionMenu(TAB_T)), ['1 Untick Rye', '2 Tick Wheat', '3 Tick Spelt', '5 Next: Rye']);
  assert.deepEqual(labels(status.claudeQuestionMenu(TAB_NEXT)), ['5 Next: Rye']);
  assert.deepEqual(labels(status.claudeQuestionMenu(TAB_FREE)), ['5 Next: Rye']);
  const m = status.claudeQuestionMenu(TAB_T);
  assert.equal(m.multi, true);
  assert.match(m.question, /Ask {2}Sign colour ✔ {3}Breads ✔ {3}Submit/, 'the tab header is part of the identity');
  // the highlight is not: every place in the tab reads as the same form
  assert.equal(status.claudeQuestionMenu(TAB_NEXT).question, m.question);
  assert.equal(status.claudeAskMultiWhere(TAB_NEXT).question, m.question);
  assert.deepEqual([TAB_T, TAB_NEXT, TAB_FREE].map((s) => status.claudeAskMultiWhere(s).where), ['choice', 'submit', 'free']);
  // the Submit tab after Next is #10788's, not this form
  assert.equal(status.claudeAskMultiWhere(SUBMIT_TAB), null);
  assert.deepEqual(labels(status.claudeQuestionMenu(SUBMIT_TAB)), ['1 Submit answers']);
  /* Mona's second case: with no question read off the screen, the page fell back to an older question the agent had
     reported itself. The screen's reader now finds the tab, and the live screen wins over a report (server.js #2456). */
  for (const s of [TAB, TAB_T, TAB_NEXT, TAB_FREE]) assert.ok(chat.questionIn(s, 'claude'), 'questionIn finds the tab');
});

test('#10769 Next on a tab walks down to Next and presses Enter there; the Submit tab after it reads answered', async () => {
  const mid = TAB_T.replace('  ❯ 1. [✔] Rye', '    1. [✔] Rye').replace('    2. [ ] Wheat', '  ❯ 2. [ ] Wheat');
  const low = TAB_T.replace('  ❯ 1. [✔] Rye', '    1. [✔] Rye').replace('    3. [ ] Spelt', '  ❯ 3. [ ] Spelt');
  await withClaude(TAB_T, async (board) => {
    const m = status.claudeQuestionMenu(TAB_T);
    const t = arm([TAB_T, TAB_T, mid, low, TAB_FREE, TAB_NEXT, SUBMIT_TAB]);
    const r = await chat.answerQuestionMenu('casey', 5, board.agents, { question: m.question, label: 'Next: Rye' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['Down', 'Down', 'Down', 'Down', 'Enter']], JSON.stringify(r));
  });
});

test('#10769 a tab must end in Next and one question in Submit: either the other way is refused', () => {
  assert.notEqual(TAB_T.replace('       Next', '       Submit'), TAB_T);
  assert.equal(status.claudeQuestionMenu(TAB_T.replace('       Next', '       Submit')), null, 'a tab ending in Submit');
  assert.equal(status.claudeQuestionMenu(form(['Rye'], 2).replace('       Submit', '       Next')), null, 'one question ending in Next');
  assert.equal(status.claudeQuestionMenu(TAB_NEXT.replace('  ❯    Next', '  ❯    Next step')), null, 'another word on the end row');
});
