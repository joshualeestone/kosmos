'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10791, #10792, #10793: while Gemini's, Grok's or Antigravity's own question is open, nothing is typed into it but the
 * person's own answer. Gemini's screens are real captures of gemini-cli 0.61.0 (2026-12-11, test-support/gemini-screens), and what
 * a message did to the question was measured there. Grok's are captures
 * of the real 1.0.41 (the one Kosmos installs) and 1.0.106, sealed, the same day (test-support/grok-screens). Antigravity's question is read in its hook's contract and not seen, so
 * its screens here are made up.
 *
 *   node --test engine/chat.providerask-10792.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-providerask-10792-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const status = require('./status');
const selfreport = require('./selfreport');
const fleet = require('../test-support/fleet');

const shot = (f) => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'gemini-screens', f + '.txt'), 'utf8');
const QUESTION = shot('question-0.61.0');
const NARROW = shot('question-44cols-0.61.0');
const SEVERAL = shot('question-multiselect-0.61.0');
const PROMPT = shot('after-words-0.61.0');
const PROMPT_NARROW = shot('after-escape-44cols-0.61.0');
const BAR = '─'.repeat(40);
const AGY_PROMPT = '● All set.\n\n' + BAR + '\n>\n' + BAR + '\n? for shortcuts                         Gemini 3.8 Pro\n';
const AGY_OPEN = '  Which colour should the header be?\n\n  > 1. Green\n    2. Blue\n';

test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

function arm(screen) {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: 'node\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') return screen === null ? { ran: true, spawnFailed: false, status: 1, out: '', err: 'no' }
      : { ran: true, spawnFailed: false, status: 0, out: screen, err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  calls.typed = () => calls.filter((a) => a[0] === 'set-buffer' || a[0] === 'paste-buffer' || a[0] === 'send-keys');
  calls.text = () => calls.filter((a) => a[0] === 'set-buffer').map((a) => a[a.length - 1]).join('');
  return calls;
}
async function on(screen, fn, spec = {}) {
  const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'gemini', command: 'node', screen: screen === null ? QUESTION : screen, ...spec })]);
  try { return await fn(board, arm(screen)); } finally { chat.resetForTests(); board.restore(); }
}
const FROM = '[message from your operator at 7:04 AM]';

test('#10792 the reader: the question, its answers, and nothing once the prompt is back', () => {
  assert.deepEqual(status.geminiAskReading(QUESTION), { evidence: 'Which colour should the header be?', from: 16, answers: 2 });
  assert.equal(status.geminiAskReading(NARROW).answers, 2, 'a footer wrapped by a narrow window');
  assert.equal(status.geminiAskReading(NARROW).evidence, 'Which colour should the header be?');
  assert.equal(status.geminiAskReading(SEVERAL).answers, 0, 'several choices at once: one number is not the answer');
  const inView = SEVERAL.split('\n').filter((l) => !/[▲▼]/.test(l)).join('\n');   // a taller window draws no arrows
  assert.equal(status.geminiAskReading(inView).answers, 0, 'nor when all of it is in view');
  // Several questions in one form open with a row of tabs (Gemini's own recorded screen): a number answers only the first.
  const tabs = QUESTION.replace(/^│ Answer Questions .*$/m, ('│ ← □ Framework │ □ Styling │ ≡ Review →').padEnd(79) + '│');
  assert.notEqual(tabs, QUESTION);
  assert.equal(status.geminiAskReading(tabs).answers, 0, 'several questions');
  assert.equal(status.geminiAskReading(tabs).evidence, 'Which colour should the header be?');
  for (const s of [PROMPT, PROMPT_NARROW, '', null]) assert.equal(status.geminiAskReading(s), null);
  assert.equal(status.geminiAskReading(QUESTION + '\n' + PROMPT), null, 'an old question above the prompt');
  const queued = status.geminiAskReading(shot('question-1of2-0.61.0'));
  assert.deepEqual({ evidence: queued.evidence, answers: queued.answers }, { evidence: 'Which colour should the header be?', answers: 0 }, 'one number answered both (measured)');
  assert.equal(status.geminiAskReading(shot('question-1of2-0.61.0').replace('1 of 2', '2 of 2')).answers, 2, 'the last of them');
  assert.equal(status.geminiAskReading(shot('question-free-field-0.61.0')).answers, 0, 'the number would land in the free answer (measured)');
  const below = shot('question-prompt-below-0.61.0');
  assert.equal(status.geminiAskReading(below), null, 'the prompt below it: a copy in a reply looks like this');
  assert.equal(status.geminiAskReading(below, true).answers, 2, 'unless Gemini itself reports a question open');
  const notice = QUESTION + '\n╭────────────────────╮\n│ Update available   │\n╰────────────────────╯\n';
  assert.equal(status.geminiAskReading(notice).answers, 2, 'a notice under it');
  const numbered = status.geminiAskReading(QUESTION.replace('│ Which colour should the header be?   ', '│ 1. Which colour should the header be?'));
  assert.equal(numbered.evidence, '1. Which colour should the header be?');
  // The top of a long question scrolled out of the window: still a question, but no number can be vouched for.
  const cut = QUESTION.split('\n').slice(21).join('\n');
  assert.deepEqual(status.geminiAskReading(cut), { evidence: 'a question on its screen', from: 0, answers: 0 });
});

test('#10792 the card says what Gemini asks, and the page has the question to show', async () => {
  await on(QUESTION, (board) => {
    assert.equal(board.agents[0].state, status.STATE.NEEDS_YOU);
    assert.equal(board.agents[0].because, 'Gemini is asking you: Which colour should the header be?');
    const q = chat.questionIn(QUESTION, 'gemini');
    assert.match(q.text, /^╭/);
    assert.match(q.text, /2\. {2}Blue/);
    assert.equal(chat.optionsIn(q.text), null, 'no buttons: a press is only wired for Claude');
  });
});

for (const [name, screen, says] of [['one answer', QUESTION, /under AI Settings on its page in Kosmos, or send only the number of your answer in its own conversation$/],
  ['a narrow window', NARROW, /send only the number/], ['several answers', SEVERAL, /answer it first, in This agent’s Terminal under AI Settings on its page in Kosmos$/]]) {
  test(`#10792 Gemini's question, ${name}: no words are typed, whoever sends them`, async () => {
    await on(screen, async (board, calls) => {
      for (const words of ['The tests are green, have a look', '2 files are ready for you']) {
        const v = await chat.deliverAsync('casey', words, board.agents, FROM, undefined, { mayAnswer: true });
        assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
        assert.match(v.because, says);
        assert.equal(v.menuOpen, true, 'a room post is kept on this (kosmos#10782)');
        assert.equal(chat.deliver('casey', words, board.agents).menuOpen, true);
        const h = await chat.deliverAutomaticAsync('casey', words, board.agents);
        assert.equal(h.held, true, JSON.stringify(h));
        assert.equal(h.heldBy, 'menu');
      }
      assert.equal(chat.menuHeld('casey', board.agents), true);
      assert.deepEqual(calls.typed(), [], 'something was typed into the question');
    });
  });
}

test('#10792 the person\'s own number answers, as that number alone', async () => {
  await on(QUESTION, async (board, calls) => {
    const v = await chat.deliverAsync('casey', ' 2 ', board.agents, FROM, '', { mayAnswer: true });
    assert.notEqual(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
    assert.equal(calls.text(), '2');
    assert.ok(calls.some((a) => a[0] === 'paste-buffer'), 'it was typed');
    assert.equal(calls.filter((a) => a[0] === 'send-keys').length, 0, 'no Enter: it would answer the next question');
  });
});

test('#10792 a number that is not the person\'s answer types nothing', async () => {
  for (const [why, screen, args] of [
    ['a room post or a colleague: no mayAnswer', QUESTION, ['2', FROM, undefined, {}]],
    ['nothing in front of it and not the person', QUESTION, ['2', undefined, undefined, undefined]],
    ['the row that opens a text field', QUESTION, ['3', FROM, undefined, { mayAnswer: true }]],
    ['no such answer', QUESTION, ['9', FROM, undefined, { mayAnswer: true }]],
    ['a file rides along', QUESTION, ['2', FROM, ' [file: plan.pdf]', { mayAnswer: true }]],
    ['more questions wait behind it', shot('question-1of2-0.61.0'), ['2', FROM, undefined, { mayAnswer: true }]],
    ['the free answer is being written', shot('question-free-field-0.61.0'), ['2', FROM, undefined, { mayAnswer: true }]],
    ['several answers at once', SEVERAL, ['1', FROM, undefined, { mayAnswer: true }]],
  ]) {
    await on(screen, async (board, calls) => {
      const [text, envelope, trailer, opts] = args;
      const v = await chat.deliverAsync('casey', text, board.agents, envelope, trailer, opts);
      assert.equal(v.state, chat.DELIVERY.COULD_NOT, why);
      assert.deepEqual(calls.typed(), [], why);
    });
  }
});

test('#10792 a number on its way when the question closes is not left standing in the prompt', async () => {
  await on(QUESTION, async (board, calls) => {
    let looks = 0;
    chat.setRunner((args) => {
      calls.push(args);
      if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: 'node\t\t0\n', err: '' };
      if (args[0] === 'capture-pane') { looks += 1; return { ran: true, spawnFailed: false, status: 0, out: looks === 1 ? QUESTION : PROMPT, err: '' }; }
      return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    });
    const v = await chat.deliverAsync('casey', '2', board.agents, FROM, undefined, { mayAnswer: true });
    assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
    assert.match(v.because, /^its question closed or changed before your answer went/);
    assert.deepEqual(calls.typed(), []);
  });
});

test('#10792 CONTROL: at its prompt Gemini gets the message, and a number keeps its words in front', async () => {
  for (const [screen, state] of [[PROMPT, 'idle'], [PROMPT_NARROW, 'unknown']]) {
    await on(screen, async (board, calls) => {
      const v = await chat.deliverAsync('casey', '2', board.agents, FROM, undefined, { mayAnswer: true });
      assert.notEqual(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
      assert.equal(calls.text(), FROM + ' 2');
      assert.equal(chat.menuHeld('casey', board.agents), false);
    }, { state });
  }
});

test('#10792 a screen that cannot be read refuses nothing', async () => {
  await on(null, async (board) => { assert.equal(chat.menuHeld('casey', board.agents), false); });
});

test('#10792 Gemini\'s own report lets go when its prompt is back, at any width, and not before', () => {
  const rep = (more = {}) => ({ found: true, state: 'needs_you', by: 'auto', because: 'Tool requires confirmation', ...more });
  const idle = { state: 'idle', because: 'it is sitting at its prompt' };
  for (const s of [PROMPT, PROMPT_NARROW]) {
    const got = status.geminiAskEnded('gemini', rep(), s);
    assert.deepEqual({ state: got.state, because: got.because }, idle);
  }
  const busy = PROMPT.replace('? for shortcuts', '⠋ Thinking... (esc to cancel, 3s)');
  assert.notEqual(busy, PROMPT);
  assert.equal(status.geminiAskEnded('gemini', rep(), busy).state, 'working', 'answered, and the turn goes on');
  for (const [why, args] of [['still open', ['gemini', rep(), QUESTION]], ['the agent asked it in words', ['gemini', rep({ by: 'agent' }), PROMPT]],
    ['another state', ['gemini', rep({ state: 'blocked' }), PROMPT]], ['another program', ['claude', rep(), PROMPT]], ['no screen', ['gemini', rep(), null]]]) {
    assert.equal(status.geminiAskEnded(...args), null, why);
  }
});

/* A real card: built by the real snapshot from a real self-report and this screen. */
let run = 0;
async function reported(runner, command, screen, state, reports, fn) {
  const name = 'ask' + (run += 1);
  const board = fleet.install([fleet.agent(name, { state, runner, command, screen })]);
  try {
    for (const r of reports) assert.equal(selfreport.record(name, r).recorded, true, 'fixture: self-report refused');
    const agents = status.snapshot().agents;
    return await fn(name, agents, agents.find((a) => a.sessionName === name), arm(screen));
  } finally { chat.resetForTests(); board.restore(); }
}
const ASKING = { state: 'needs_you', because: 'Tool requires confirmation', auto: true };

test('#10792 on the board: a question closed with Escape stops showing as waiting', async () => {
  await reported('gemini', 'node', PROMPT_NARROW, 'unknown', [ASKING], (name, agents, card) => {
    assert.equal(card.state, 'idle', card.because);
    assert.equal(chat.menuHeld(name, agents), false);
  });
  await reported('gemini', 'node', QUESTION, 'needs_you', [ASKING], (name, agents, card) => {
    assert.equal(card.state, 'needs_you', card.because);
    assert.equal(card.because, 'Gemini is asking you: Which colour should the header be?', 'the question, not "Tool requires confirmation"');
    assert.equal(chat.menuHeld(name, agents), true);
  });
  // Somebody turned off the setting that hides the prompt: the report stands while the question is in view, and messages wait.
  await reported('gemini', 'node', shot('question-prompt-below-0.61.0'), 'unknown', [ASKING], async (name, agents, card, calls) => {
    assert.equal(card.state, 'needs_you', card.because);
    assert.equal(chat.menuHeld(name, agents), true);
    assert.equal((await chat.deliverAsync(name, 'have a look', agents, FROM, undefined, { mayAnswer: true })).menuOpen, true);
    assert.deepEqual(calls.typed(), []);
  });
});

test('#10793 Antigravity: its own report holds messages, and lets go with the report or when its prompt is back', async () => {
  for (const [why, screen, state, reports, held] of [
    ['open', AGY_OPEN, 'unknown', [ASKING], true],
    ['its prompt is back', AGY_PROMPT, 'idle', [ASKING], false],
    ['the agent asked it in words', AGY_OPEN, 'unknown', [{ ...ASKING, auto: undefined }], false],
    ['the report ended', AGY_OPEN, 'unknown', [ASKING, { state: 'working', because: 'ask_question', auto: true }], false],
    ['no report', AGY_OPEN, 'unknown', [], false],
  ]) {
    await reported('antigravity', 'agy', screen, state, reports, async (name, agents, card, calls) => {
      assert.equal(chat.menuHeld(name, agents), held, why + ': ' + card.state + ' / ' + card.because);
      if (!held) return;
      const v = await chat.deliverAsync(name, 'have a look', agents, FROM, undefined, { mayAnswer: true });
      assert.equal(v.menuOpen, true, JSON.stringify(v));
      assert.match(v.because, /in This agent’s Terminal/);
      assert.deepEqual(calls.typed(), []);
      await chat.deliverAsync(name, '2', agents, FROM, undefined, { mayAnswer: true });
      assert.equal(calls.text(), '2');
      assert.ok(calls.some((a) => a[0] === 'send-keys' && a.includes('Enter')), 'not seen, so its Enter stays');
    });
  }
});

const GROKS = ['1.0.41', '1.0.106'];   // the one Kosmos installs, and the newest when this was written
const grok = (f, v = '1.0.106') => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'grok-screens', f + '-' + v + '.txt'), 'utf8');
const G = { state: 'needs_you', runner: 'grok', command: 'grok-native' };
const GROK_ONE = grok('question');

test('#10791 the reader: each form of Grok\'s question card, on both versions, and nothing once it is answered', () => {
  for (const v of GROKS) {
    const one = { evidence: 'Which colour should the header be?', from: 27, answers: 2, words: true, writing: false, filled: false };
    assert.deepEqual(status.grokAskReading(grok('question', v)), one, v);
    assert.deepEqual(status.grokAskReading(grok('question-44cols', v)), one, v);
    for (const [f, writing] of [['question-multiselect', false], ['question-two', false], ['question-unfocused', false], ['question-answer-typed', true]]) {
      const got = status.grokAskReading(grok(f, v));
      assert.deepEqual({ answers: got.answers, words: got.words, writing: got.writing }, { answers: 0, words: false, writing }, f + ' ' + v);
    }
    const after = grok('after-answer', v);
    for (const s of [after, '', null, GROK_ONE + '\n' + after]) assert.equal(status.grokAskReading(s), null);
  }
  for (const [f, answers, words, writing, filled] of [['question-field-open', 0, true, true, false], ['question-field-open-44cols', 0, true, true, false],
    ['question-answer-typed-44cols', 0, false, true, true], ['question-long-answer-typed', 0, false, true, true], ['question-draft-kept', 2, false, false, true]]) {
    const got = status.grokAskReading(grok(f, '1.0.41'));
    assert.deepEqual([got.answers, got.words, got.writing, got.filled, got.evidence], [answers, words, writing, filled, 'Which colour should the header be?'], f);
  }
  for (const last of ['  some other row', '  ❯ a prompt', '  a word: another']) {
    const other = GROK_ONE.trimEnd().split('\n').slice(0, -1).concat(last, '').join('\n');
    assert.ok(/┃\s*\n\s*\n[^\n┃]+\n$/.test(other), 'PRECONDITION: the card, and under it this row alone');
    assert.equal(status.grokAskReading(other), null, 'only with its row of keys last');
  }
  const bar = grok('question-field-open', '1.0.41').replace(/(z \(●\) ❯)$/m, '$1' + ' '.repeat(60) + '█');
  assert.notEqual(bar, grok('question-field-open', '1.0.41'));
  assert.equal(status.grokAskReading(bar).filled, false, 'the scroll bar is not an answer');
  assert.equal(chat.optionsIn(chat.questionIn(GROK_ONE, 'grok').text), null, 'no buttons');
  assert.match(chat.questionIn(GROK_ONE, 'grok').text, /2 \(○\) Blue/);
});

for (const [f, version] of ['question', 'question-44cols', 'question-multiselect', 'question-two', 'question-unfocused'].flatMap((name) => GROKS.map((v) => [name, v]))) {
  test(`#10791 Grok ${version}, ${f}: nothing is typed into it but the person's own answer`, async () => {
    await on(grok(f, version), async (board, calls) => {
      const agents = board.agents;
      for (const words of ['The tests are green, have a look', '2 files are ready for you', '2']) {
        const v = await chat.deliverAsync('casey', words, agents, '[message from your operator · m12 · project Bakery]', undefined, {});
        assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
        assert.equal(v.menuOpen, true);
        assert.equal((await chat.deliverAutomaticAsync('casey', words, agents)).heldBy, 'menu');
      }
      assert.deepEqual(calls.typed(), []);
      if (f === 'question' || f === 'question-44cols') return;   // the two that take words: the next test
      for (const words of ['Green, like the logo', '2']) {
        assert.equal((await chat.deliverAsync('casey', words, agents, FROM, undefined, { mayAnswer: true })).state, chat.DELIVERY.COULD_NOT, words);
      }
      assert.deepEqual(calls.typed(), []);
    }, G);
  });
}

/* The screen changes as the real one does: at the key that opens the free answer, and at the paste. 1.0.41 drops a paste
   while that field is shut, and an Enter then takes the first answer (both seen on the real program), so the field is opened
   first and the Enter needs our words in it. An Enter in the empty field answers with nothing (seen too). Review 1: with one unchanging screen this test could not see that the look
   before the Enter (kosmos#10797) held the person's own answer back. */
test('#10791 the person\'s words go into the free answer of the question they were sent to, or nowhere', async () => {
  for (const v of GROKS) {
    const ONE = grok('question', v), OPEN = grok('question-field-open', '1.0.41'), TYPED = grok('question-answer-typed', v), DONE = grok('after-answer', v);
    const other = (x) => x.replace(/(┃ {2})Which colour should the header be\?/, '$1Which font should the header use?');
    assert.notEqual(status.grokAskReading(other(TYPED)).evidence, status.grokAskReading(TYPED).evidence, 'PRECONDITION');
    const { PLACED, UNCONFIRMED, COULD_NOT } = chat.DELIVERY;
    for (const [why, before, atKey, atPaste, mayAnswer, keys, state] of [
      ['into the open question', ONE, OPEN, TYPED, true, ['z', 'paste', 'Enter'], PLACED],
      ['the field stands open and empty', OPEN, null, TYPED, true, ['paste', 'Enter'], PLACED],
      ['it closed after the paste', ONE, OPEN, DONE, true, ['z', 'paste'], UNCONFIRMED],
      ['the paste was dropped', ONE, OPEN, OPEN, true, ['z', 'paste'], UNCONFIRMED],
      ['somebody typed there meanwhile', ONE, TYPED, TYPED, true, ['z'], COULD_NOT],
      ['a draft was left there', grok('question-draft-kept', '1.0.41'), null, null, true, [], COULD_NOT],
      ['the field does not open', ONE, ONE, ONE, true, ['z'], COULD_NOT],
      ['another question opens at the key', ONE, other(OPEN), other(OPEN), true, ['z'], COULD_NOT],
      ['the field shut again before the paste', ONE, OPEN, ONE, true, ['z', 'paste'], UNCONFIRMED],
      ['another question took its place', ONE, OPEN, other(TYPED), true, ['z', 'paste'], UNCONFIRMED],
      ['none was open, and one opened', DONE, DONE, ONE, true, ['paste'], UNCONFIRMED],
      ['the same, from somebody else', DONE, DONE, ONE, false, ['paste'], UNCONFIRMED],
    ]) {
      chat.resetForTests();
      let screen = before;
      const board = fleet.install([fleet.agent('casey', { ...G, state: before === DONE ? 'unknown' : 'needs_you', screen: before })]);
      const did = [];
      chat.setRunner((args) => {
        const ok = (out) => ({ ran: true, spawnFailed: false, status: 0, out, err: '' });
        if (args[0] === 'display-message') return ok('node\t\t0\n');
        if (args[0] === 'capture-pane') return ok(screen);
        if (args[0] === 'paste-buffer') { did.push('paste'); screen = atPaste; }
        if (args[0] === 'send-keys') { did.push(args[args.length - 1]); if (args[args.length - 1] === 'z') screen = atKey; }
        return ok('');
      });
      chat.setDryRun(false);
      chat.setPauser(() => {});
      try {
        const got = await chat.deliverAsync('casey', 'Green, like the logo', board.agents, FROM, undefined, mayAnswer ? { mayAnswer: true } : {});
        assert.deepEqual(did, keys, v + ', ' + why + ': ' + JSON.stringify(got));
        assert.equal(got.state, state, v + ', ' + why);
        if (state === COULD_NOT && keys.length) assert.match(got.because, /^its question did not open its field for an answer in words, so yours were not typed; /);
        if (state === UNCONFIRMED && before !== DONE) assert.match(got.because, why === 'the paste was dropped' ? /^your answer is not to be seen in the field it was typed into/ : /^its question closed or changed while your answer was being typed/);
      } finally { board.restore(); }
    }
  }
});

test('#10791 a question that closes before the key gets no key, and the person hears that nothing was sent', async () => {
  const board = fleet.install([fleet.agent('casey', { ...G, screen: GROK_ONE })]);
  const calls = arm(GROK_ONE);
  let looks = 0;
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: 'node\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') { looks += 1; return { ran: true, spawnFailed: false, status: 0, out: looks === 1 ? GROK_ONE : grok('after-answer'), err: '' }; }
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  try {
    const v = await chat.deliverAsync('casey', 'Purple', board.agents, FROM, undefined, { mayAnswer: true });
    assert.equal(v.state, chat.DELIVERY.COULD_NOT);
    assert.equal(v.because, 'its question closed or changed before your answer went, so nothing was sent; look at this page again');
    assert.deepEqual(calls.typed(), []);
  } finally { chat.resetForTests(); board.restore(); }
});

test('#10791 the person\'s number goes as that number, and words without their heading do not go', async () => {
  await on(GROK_ONE, async (board, calls) => {
    const v = await chat.deliverAsync('casey', 'a better idea', board.agents, undefined, undefined, { mayAnswer: true });
    assert.match(v.because, /in This agent’s Terminal under AI Settings on its page in Kosmos, or write your answer as a new message in its own conversation$/);
    assert.deepEqual(calls.typed(), []);
    await chat.deliverAsync('casey', '2', board.agents, FROM, undefined, { mayAnswer: true });
    assert.equal(calls.text(), '2');
    assert.equal(calls.filter((a) => a[0] === 'send-keys').length, 0, 'no Enter: with a second question waiting it landed there (measured)');
  }, G);
});

test('#10791 on the board: Grok files no report of it, so its screen says it, over the turn\'s own "working"', async () => {
  await reported('grok', 'grok-native', GROK_ONE, 'needs_you', [{ state: 'working', because: 'a turn started', auto: true }], (name, agents, card) => {
    assert.equal(card.state, 'needs_you', card.because);
    assert.equal(card.because, 'Grok is asking you: Which colour should the header be?');
    assert.equal(chat.menuHeld(name, agents), true);
  });
  await reported('grok', 'grok-native', grok('after-answer'), 'unknown', [{ state: 'working', because: 'a turn started', auto: true }], (name, agents, card) => {
    assert.equal(card.state, 'working', card.because);
    assert.equal(chat.menuHeld(name, agents), false);
  });
});
