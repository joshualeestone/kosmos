'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10769: Claude Code's question form with several questions (one tab per question, then a Submit tab) had no
 * buttons in Kosmos, and a typed reply was refused, so a person away from the computer could not answer it. Each tab is
 * now read as one question with its choices, and the Submit tab as "Submit answers" / "Cancel". The screens are real
 * captures (test-support/claude-screens, Claude Code 2.1.345); the second tab is the first one as Claude Code redraws it
 * after an answer (its name ticked, the next question), built from the capture.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-multiquestion-10769-'));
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
const TAB1 = screen('question-menu-multiquestion-2.1.345');
const REVIEW = screen('question-menu-multiquestion-review-2.1.345');
const TAB2 = TAB1.replace('Ask  Sign colour   Opening day   Submit', 'Ask  Sign colour ✔   Opening day   Submit')
  .replace('Which colour would you like for the sign?', 'Which day would you like to open?')
  .replace('1. Red', '1. Friday').replace('A red sign', 'Open on Friday')
  .replace('2. Blue', '2. Saturday').replace('A blue sign', 'Open on Saturday');
const FREE_HIGHLIGHTED = TAB1.replace('  ❯ 1. Red', '    1. Red').replace('    3. Type something else', '  ❯ 3. Type something else');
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

test('#10769 each tab is one question with its choices, and the Submit tab is Submit answers or Cancel', () => {
  assert.deepEqual(labels(status.claudeQuestionMenu(TAB1)), ['1 Red', '2 Blue']);
  assert.deepEqual(labels(status.claudeQuestionMenu(TAB2)), ['1 Friday', '2 Saturday']);
  const r = status.claudeQuestionMenu(REVIEW);
  // Review 2: Cancel throws every answer away, so it is not a button; only Submit answers is offered.
  assert.deepEqual(labels(r), ['1 Submit answers']);
  assert.equal(r.count, 2);
  assert.match(r.question, /Sign colour: Red; Opening day: Saturday/);
  for (const s of [TAB1, TAB2, REVIEW]) {
    assert.equal(status.claudeQuestionMenuUp(s), true);
    assert.equal(status.classify(PANE, s).state, 'needs_you');
    const q = chat.questionIn(s, 'claude');
    assert.ok(q && /Ask {2}Sign colour/.test(q.text), 'the page shows the form from its header');
    assert.deepEqual(chat.optionsIn(q.text), status.claudeQuestionMenu(s).options.map((o) => ({ n: o.n, label: o.label })));
  }
});

test('#10769 the same words on another tab, or after a tick, are another question to a press', () => {
  const same = TAB1.replace('Ask  Sign colour   Opening day   Submit', 'Ask  Sign colour ✔   Opening day   Submit');
  assert.notEqual(status.claudeQuestionMenu(same).question, status.claudeQuestionMenu(TAB1).question);
  assert.notEqual(status.claudeQuestionMenu(TAB1).question, status.claudeQuestionMenu(TAB2).question);
});

test('#10769 a digit answers the open tab, the next tab reads answered, and a stale press is refused', async () => {
  await withClaude(TAB1, async (board) => {
    const m1 = status.claudeQuestionMenu(TAB1);
    let t = arm([TAB1, TAB2]);
    let r = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m1.question, label: 'Blue' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['2']], JSON.stringify(r));
    // The page still shows tab 1, the screen has moved on to tab 2: nothing is pressed.
    t = arm([TAB2]);
    r = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m1.question, label: 'Blue' });
    assert.deepEqual([r.ok, t.keys()], [false, []]);
    const rv = status.claudeQuestionMenu(REVIEW);
    t = arm([REVIEW, IDLE]);
    r = await chat.answerQuestionMenu('casey', 1, board.agents, { question: rv.question, label: 'Submit answers' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['1']], JSON.stringify(r));
    // A press that stays on the same tab is reported as not confirmed.
    t = arm([TAB1, TAB1]);
    r = await chat.answerQuestionMenu('casey', 1, board.agents, { question: m1.question, label: 'Red' });
    assert.deepEqual([r.ok, r.answered], [true, false]);
  });
});

test('#10769 review 6: a typed reply is refused, with nothing pressed, on a form the reader cannot answer', async () => {
  await withClaude(FREE_HIGHLIGHTED, async (board) => {
    const t = arm([FREE_HIGHLIGHTED, IDLE]);
    const r = await chat.closeQuestionMenu('casey', board.agents, { question: 'anything' });
    assert.deepEqual([r.ok, t.keys()], [false, []]);
  });
  await withClaude(FREE_HIGHLIGHTED, async (board) => {   // the control: a screen with no form up is still nothing to close
    const t = arm([IDLE]);
    const r = await chat.closeQuestionMenu('casey', board.agents, { question: 'anything' });
    assert.deepEqual([r.ok, r.closed, t.keys()], [true, false, []]);
  });
});

test('#10769 a typed reply never closes a several-question form, answered or not: nothing is pressed', async () => {
  await withClaude(TAB1, async (board) => {
    const m = status.claudeQuestionMenu(TAB1);
    assert.equal(m.answered, 0);
    const t = arm([TAB1, IDLE]);
    const r = await chat.closeQuestionMenu('casey', board.agents, { question: m.question });
    assert.deepEqual([r.ok, t.keys()], [false, []]);
    assert.match(r.because, /several questions.*needs your own words still needs its computer/);
  });
});

test('#10769 review 1: after Escape on the one-question form, any form of the menu still up refuses', async () => {
  const one = fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', 'question-menu-2.1.345.txt'), 'utf8');
  await withClaude(one, async (board) => {
    const m = status.claudeQuestionMenu(one);
    const t = arm([one, FREE_HIGHLIGHTED]);
    const r = await chat.closeQuestionMenu('casey', board.agents, { question: m.question });
    assert.deepEqual([r.ok, t.keys()], [false, ['Escape']], 'a form left up in a shape without buttons was taken for closed');
  });
});

test('#10769 a typed reply never closes a form that already holds an answer: nothing is pressed', async () => {
  await withClaude(TAB2, async (board) => {
    const m = status.claudeQuestionMenu(TAB2);
    assert.equal(m.answered, 1);
    const t = arm([TAB2, IDLE]);
    const r = await chat.closeQuestionMenu('casey', board.agents, { question: m.question });
    assert.deepEqual([r.ok, t.keys()], [false, []]);
    assert.match(r.because, /throw them away/);
  });
});

test('#10769 shapes of a tab: a highlighted free row is refused; other footers, a wrap and three tabs are read', () => {
  for (const s of [FREE_HIGHLIGHTED, FREE_HIGHLIGHTED.replace('enter to select', 'enter to submit')]) {
    assert.notEqual(s, TAB1);
    assert.equal(status.claudeQuestionMenu(s), null, 'a digit could be typed into the free answer');
    assert.equal(status.claudeQuestionMenuUp(s), true);
  }
  const switchOnly = TAB1.replace('↑/↓ to navigate · ←/→ to switch', '←/→ to switch');
  const wrapped = TAB1.replace('  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel',
    '  ↑/↓ to navigate ·\n  ←/→ to switch · enter to select ·\n  esc to cancel');
  const three = TAB1.replace('Ask  Sign colour   Opening day   Submit', 'Ask  Sign colour   Opening day   Size   Submit');
  for (const [name, s] of [['switch only', switchOnly], ['wrapped over three rows', wrapped], ['three tabs', three]]) {
    assert.notEqual(s, TAB1, name + ': the variant changed nothing');
    assert.deepEqual(labels(status.claudeQuestionMenu(s)), ['1 Red', '2 Blue'], name);
  }
});

test('#10769 a cut tab is known for growing, with its header in sight or not', () => {
  const cut = TAB1.replace('    2. Blue\n       A blue sign\n    3. Type something else\n', '    ↓ 2 more\n');
  assert.notEqual(cut, TAB1);
  assert.ok(status.claudeAskCut(cut), 'with its header');
  const headless = cut.replace(/^.*Ask {2}Sign colour.*\n/m, '');
  assert.notEqual(headless, cut);
  assert.ok(status.claudeAskCut(headless), 'with its header out of sight');
});

test('#10769 a Submit tab that is not exactly Submit answers over Cancel, highlighted on Submit, is not answered', () => {
  const variants = [
    REVIEW.replace('❯ 1. Submit answers', '  1. Submit answers').replace('    2. Cancel', '  ❯ 2. Cancel'),
    REVIEW.replace('2. Cancel', '2. Go back'),
    REVIEW.replace(/\n {2}Sign colour: {2}Red\n {2}Opening day: {2}Saturday\n/, '\n'),
    REVIEW.replace('    2. Cancel', '    2. Cancel\n    3. Type something else'),
    // Review 1: a question left unanswered (its tab not ticked), or fewer answers than questions.
    REVIEW.replace('Opening day ✔', 'Opening day'),
    REVIEW.replace(/\n {2}Opening day: {2}Saturday\n/, '\n'),
    // Review 2: an answer row that names no tab, or a tick an agent wrote into a tab's name.
    REVIEW.replace('Opening day:  Saturday', 'Closing day:  Saturday'),
    // Review 7: an answer holding the separator could make two sets of answers read alike.
    REVIEW.replace('Sign colour:  Red', 'Sign colour:  Red; Opening day: Friday'),
    REVIEW.replace('Ask  Sign colour ✔   Opening day ✔   Submit', 'Ask  Sign ✔ colour ✔   Opening day   Submit'),
  ];
  for (const v of variants) {
    assert.notEqual(v, REVIEW, 'the variant changed nothing');
    assert.equal(status.claudeQuestionMenu(v), null, v);
  }
});

/* Reviews 2 and 5: the known limit, pinned. The open tab is drawn in colour only, so any two tabs with the same words and
   the same choices, answered or not, read alike, and a press for one is accepted on the other. Nothing is final until the Submit tab, which
   lists every answer under its tab's name and is the only place an answer is sent. */
// The limit itself (two tabs of one form reading alike) is not shown here: one capture has one open tab. This pins its
// cause, that the identity is the header row and the question, never which tab is open.
test('#10769 the identity is the header row and the question, not which tab is open (the cause of the known limit)', () => {
  const a = TAB1.replace('Ask  Sign colour   Opening day   Submit', 'Ask  Front   Back   Submit');
  assert.match(status.claudeQuestionMenu(a).question, /\[Ask Front Back Submit\]$/, 'the identity is the header, not the open tab');
  const b = TAB1.replace('Ask  Sign colour   Opening day   Submit', 'Ask  Front ✔   Back   Submit');
  assert.match(status.claudeQuestionMenu(b).question, /\[Ask Front ✔ Back Submit\]$/);
});

test('#10769 review 5: no refusal offers a typed number on a step of several (only a page press answers it)', async () => {
  const one = fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', 'question-menu-2.1.345.txt'), 'utf8');
  for (const [screen, offered] of [[TAB1, false], [one, true]]) {
    await withClaude(screen, async (board) => {
      const t = arm([screen]);
      const v = await chat.deliverAsync('casey', 'A room post for Casey.', board.agents);
      assert.match(v.because, /showing a question on its screen/);
      if (offered) assert.match(v.because, /by its number in its direct messages/, 'the control: the one-question form keeps it');
      else assert.doesNotMatch(v.because, /by its number/);
      assert.deepEqual(t.keys(), []);
    });
  }
});

// The tick-several form has its own buttons since its keys were measured: engine/chat.multiselect-10769.test.js.
test('#10769 the tick-several form is read as that form, never as a step of several questions', () => {
  for (const f of ['question-menu-multiselect-2.1.345', 'question-menu-multiselect-submit-highlighted-2.1.345']) {
    const m = status.claudeQuestionMenu(screen(f));
    assert.equal(m && m.multi, true, f);
    assert.equal(m.many, undefined, f);
    assert.equal(status.claudeQuestionMenuUp(screen(f)), true, f);
  }
});
