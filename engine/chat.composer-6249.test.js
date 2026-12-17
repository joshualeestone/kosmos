'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #6249: a line typed into an idle Claude Code agent was left in its input box, unsent, and the log said placed.
 * The board now reads the box (an ANSI capture) before it pastes and after the Enter. The screens in
 * test-support/composer-6249/ are real captures (`capture-pane -e`) of Claude Code 2.1.300 at 80x24, trimmed to the
 * input box.
 *
 * Pins: the reader finds the LIVE box and ignores dim text (the placeholder, the queued hint, suggestions), prompts
 * already sent, queued lines and menus; nothing is pasted behind text already in the box; a box that empties is
 * placed; a box still holding only ours gets ONE more Enter; a box holding anything besides ours never gets one; a
 * box that cannot be read keeps today's verdict; a non-Claude runner is not read at all.
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-composer-6249-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const chat = require('./chat');
const fleet = require('../test-support/fleet');

const SCREENS = path.join(__dirname, '..', 'test-support', 'composer-6249');
const screen = (name) => fs.readFileSync(path.join(SCREENS, name + '.ansi'), 'utf8');
const RULE = '\x1b[38;5;244m' + '─'.repeat(80);
/* A box drawn as Claude Code draws it (❯, a no-break space, the text, wrapped rows indented, a rule under it). */
function box(text) {
  const rows = [];
  let rest = String(text);
  rows.push('\x1b[39m❯ ' + rest.slice(0, 76));
  rest = rest.slice(76);
  while (rest) { rows.push('  ' + rest.slice(0, 76)); rest = rest.slice(76); }
  return [RULE, ...rows, RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
}
const EMPTY = screen('empty-after-turn');

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
const okProbe = () => ok('2.1.300\t\t0\n');
/* Every `capture-pane -e` (the input-box read) answers the next of `boxes` (the last one repeats); every other tmux
   call succeeds. */
function arm(boxes, plain) {
  const calls = [];
  const queue = boxes.slice();
  const fn = (args) => {
    calls.push(args);
    if (args[0] === 'display-message') return okProbe();
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok(queue.length > 1 ? queue.shift() : queue[0]);
    if (args[0] === 'capture-pane' && plain) return ok(plain);   // a plain screen read (the Codex gate's)
    return ok();
  };
  fn.calls = calls;
  fn.reads = () => calls.filter((a) => a[0] === 'capture-pane' && a.includes('-e')).length;
  fn.pasted = () => calls.filter((a) => a[0] === 'paste-buffer').length;
  fn.enters = () => calls.filter((a) => a[0] === 'send-keys' && a[a.length - 1] === 'Enter').length;
  chat.setRunner(fn);
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return fn;
}
function withAgent(opts, fn) {
  const board = fleet.install([fleet.agent('al', { state: 'idle', ...opts })]);
  try { return fn(board.agents); } finally { board.restore(); }
}
const MSG = 'Kosmos here: please read the ruling on the card and carry on with the fix you described this morning.';
const LOOKS = Math.ceil(chat.SUBMIT_SETTLE_MS / chat.SUBMIT_LOOK_MS);

test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { chat.setRunner(null); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('#6249 reader: the live box on the real screens, dim text not counted as typed', () => {
  assert.deepEqual(chat.composerText(screen('empty-placeholder')), { ok: true, text: '' }, 'the dim placeholder is not typed text');
  assert.deepEqual(chat.composerText(screen('empty-after-turn')), { ok: true, text: '' });
  assert.deepEqual(chat.composerText(screen('typed-short')), { ok: true, text: 'hello there unsent words' });
  assert.deepEqual(chat.composerText(screen('ghost-at')), { ok: true, text: 'look at @READ' });
  assert.deepEqual(chat.composerText(screen('ghost-slash')), { ok: true, text: '/comp' }, 'the slash menu under the box (its own indented ❯) is not the box');
  assert.deepEqual(chat.composerText(screen('busy-queued')), { ok: true, text: '' },
    'a busy turn: the prompt already sent and the line queued behind it draw ❯ with a plain space, and the queued hint is dim');
  const long = chat.composerText(screen('typed-long'));
  assert.equal(long.ok, true);
  assert.match(long.text, /^jumps over the lazy dog .*the quick brown fox jumps over the lazy dog$/, 'a long box shows only its last rows');
  assert.equal(chat.composerText(screen('after-turn')).ok, false, 'a question menu on screen: no live box to read');
  assert.deepEqual(chat.composerText(''), { ok: false });
});

test('#6249 reader (Liu Kang m5853): ghost text reads as typed in a plain capture, and not in the ANSI read', () => {
  const ghost = screen('empty-placeholder');
  const plain = ghost.replace(/\x1b\[[0-9;]*m/g, '');
  assert.match(plain, /❯ Try "how do I log an error\?"/, 'CONTROL: without the colours, the placeholder looks like text in the box');
  assert.equal(chat.composerText(ghost).text, '', 'with them, it is dim and not counted');
  // A suggestion drawn dim AFTER typed text (the inline autocomplete form): only the typed part counts.
  const inline = '\x1b[39m❯ please check\x1b[2m the logs\x1b[0m\n' + RULE + '\n';
  assert.equal(chat.composerText(inline).text, 'please check');
  // A colour's own numbers are not SGR 2: 38;5;2 is green, not dim.
  assert.equal(chat.composerText('\x1b[39m❯ \x1b[38;5;2mgreen words\x1b[39m\n' + RULE + '\n').text, 'green words');
});

test('#6249 holds: ours by its tail, wrapping ignored; anything else is other', () => {
  const wire = '[message from your colleague liukang · m1] ' + MSG;
  assert.equal(chat.composerHolds('', wire), 'empty');
  assert.equal(chat.composerHolds(wire, wire), 'ours');
  assert.equal(chat.composerHolds('carry on with the fix you de scribed this morning.', wire), 'ours', 'a row break inside a word');
  assert.equal(chat.composerHolds('hello ' + wire, wire), 'other', 'the person typed before ours');
  // Round 3: a box Claude is still drawing shows our START; a box that scrolled shows our END; both are ours.
  assert.equal(chat.composerHolds('[message from your colleague liukang · m1] Kosmos here: please read', wire), 'ours', 'a prefix (still drawing)');
  assert.equal(chat.composerHolds('please read the ruling on the card and carry on', wire), 'ours', 'a middle run');
  assert.equal(chat.composerHolds(wire + ' and one more', wire), 'other', 'something after ours');
  assert.equal(chat.composerHolds('look at @READ', wire), 'other');
});

test('#6249: nothing is pasted behind text already in the box', () => withAgent({}, (roster) => {
  const t = arm([box('a reminder from earlier that nobody sent')]);
  const v = chat.deliver('al', MSG, roster);
  assert.equal(v.state, chat.DELIVERY.COULD_NOT);
  assert.equal(v.inputHeld, true);
  assert.equal(v.busy, true, 'round 2: busy, so a sweep that counts tries waits instead of spending them');
  assert.match(v.because, /already holds text that was not sent/);
  assert.equal(t.pasted(), 0, 'nothing typed');
  assert.equal(t.enters(), 0, 'and no Enter');
}));

test('#6249: a box that empties after the Enter is placed, with one Enter', () => withAgent({}, (roster) => {
  const t = arm([EMPTY, box(MSG), EMPTY]);
  const v = chat.deliver('al', MSG, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
  assert.equal(t.pasted() > 0, true, 'CONTROL: it was typed');
  assert.equal(t.enters(), 1);
  assert.equal(v.unsubmitted, undefined);
}));

test('#6249 (round 2): the synchronous path only watches: ours still there after the settle is unsubmitted, one Enter', () => withAgent({}, (roster) => {
  const t = arm([EMPTY, box(MSG)]);   // the box keeps our message whatever is pressed
  const v = chat.deliver('al', MSG, roster);
  assert.equal(t.enters(), 1, 'no retry while the board is held; the next delivery sends it');
  assert.equal(v.state, chat.DELIVERY.UNCONFIRMED);
  assert.equal(v.unsubmitted, true);
  assert.match(v.because, /went into its input box and was not sent/);
  assert.equal(t.reads(), 1 + 1 + (LOOKS + 1), 'before the paste, before the Enter, then through one settle');
}));

test('#6249: the async path retries once: still there after it is unsubmitted, emptied by it is placed', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    let t = arm([EMPTY, box(MSG)]);
    let v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(t.enters(), 2, 'one Enter, and one retry, never a third');
    assert.equal(v.unsubmitted, true);
    chat.resetForTests();
    t = arm([EMPTY, box(MSG), ...Array(LOOKS + 1).fill(box(MSG)), box(MSG), EMPTY]);   // before the paste, before the Enter, the settle, right before the retry, after it
    v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
    assert.equal(v.enterRetried, true);
    assert.equal(t.enters(), 2);
  } finally { board.restore(); }
});

test('#6249 (Liu Kang m5853): a box holding anything besides ours after the Enter never gets another', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    const t = arm([EMPTY, box(MSG), box('the person was typing this ' + MSG)]);
    const v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(t.enters(), 1, 'only the first Enter: never one over text that is not ours');
    assert.equal(v.unsubmitted, true);
    assert.match(v.because, /held other text too, so Enter was not pressed again/);
  } finally { board.restore(); }
});

test('#6249 (round 2): someone typing during the gap: the first Enter is not pressed at all', () => withAgent({}, (roster) => {
  const t = arm([EMPTY, box('the person was typing this ' + MSG)]);
  const v = chat.deliver('al', MSG, roster);
  assert.equal(t.enters(), 0);
  assert.equal(v.state, chat.DELIVERY.UNCONFIRMED);
  assert.equal(v.unsubmitted, true);
  assert.match(v.because, /by then held other text too, so Enter was not pressed/);
}));

/* kosmos#8333: a box that read as other text is never pressed, whatever it reads next; the log says what it read next. */
function warned(fn) {
  const real = console.warn; const lines = [];
  console.warn = (x) => lines.push(String(x));
  try { fn(); } finally { console.warn = real; }
  return lines;
}
test('kosmos#8333: a box read as other is not pressed even if it then reads as ours, or empty', () => withAgent({}, (roster) => {
  for (const later of [box(MSG), EMPTY]) {
    chat.resetForTests();
    const t = arm([EMPTY, box('someone else was typing this'), later]);
    let v;
    const lines = warned(() => { v = chat.deliver('al', MSG, roster); });
    assert.equal(t.enters(), 0);
    assert.equal(v.confirm, 'not-pressed');
    assert.equal(lines.length, 1);
    assert.match(lines[0], /after 1 more looks it read (ours|empty);/);
  }
}));
test('kosmos#8333: a box that stays other says so after every look', () => withAgent({}, (roster) => {
  const t = arm([EMPTY, box('someone else was typing this')]);
  const lines = warned(() => chat.deliver('al', MSG, roster));
  assert.equal(t.enters(), 0);
  assert.match(lines[0], /after 5 more looks it read other;/);
  // kosmos#8333: the line says the agent's state and that the box was empty before our paste, read where it happened.
  assert.match(lines[0], /; box empty before the paste yes, agent idle$/);
}));
test('kosmos#8333: the line measures how much of the box is ours, and the kind of what breaks it, never the character', () => {
  const ours = '[message from your colleague x · m1] Baron -> all: the cut is done and the holds are lifted now [This room has been talking]';
  // Ours with a person's words after it: a long run of ours from the start, then a letter that is not ours.
  const added = chat.notPressedLine(ours, ours + ' and something of mine', 'other', 5, { emptyBefore: true, paneState: 'working' });
  assert.match(added, /; ours from its start 100 then a letter, ours at its end under 8; box empty before the paste yes, agent working$/);
  // Ours drawn with one character changed: the run breaks at that character, said as its kind, and resumes after it.
  const drawn = chat.notPressedLine(ours, ours.replace('·', '•'), 'other', 5, { emptyBefore: true, paneState: 'idle' });
  assert.match(drawn, /; ours from its start 26 then a non-ascii symbol, ours at its end 73;/);
  assert.equal(drawn.includes('•'), false, 'the breaking character itself reached the log');
  // The squashed length is never said: beside the box's own length it would count the box's spaces.
  assert.equal(/squashed/.test(drawn), false);
  // A person's own words that share a few letters with ours by chance: no run, and no kind of what follows it.
  const theirs = chat.notPressedLine(ours, 'the password is hunter2', 'other', 5);
  assert.match(theirs, /; ours from its start under 8, ours at its end under 8;/);
  // A box wholly inside ours: the run covers it and nothing breaks it.
  const inside = chat.notPressedLine(ours, ours.slice(10, 90), 'other', 5, { emptyBefore: null, paneState: null, stateRemembered: true });
  assert.match(inside, /; ours from its start (\d+) then nothing, ours at its end \1; box empty before the paste unknown, agent remembered, not read now$/);
  // An emoji is one character: a run never ends halfway through one, even when ours holds an emoji of the same block.
  const withEmoji = 'the cut is done 🎉 and the holds are lifted';
  assert.match(chat.notPressedLine(withEmoji, 'the cut is done 🎊 and more', 'other', 5), /ours from its start 12 then a non-ascii symbol,/);
  // And at the box's end: U+1F30D and U+1F70D share their second half, so a run counted from the end must stop before
  // the emoji, never start inside it (20 is "theholdsareliftednow", squashed).
  const [globe, other] = [String.fromCodePoint(0x1F30D), String.fromCodePoint(0x1F70D)];
  assert.equal(globe.charCodeAt(1), other.charCodeAt(1), 'the two emoji no longer share their second half');
  assert.match(chat.notPressedLine('x ' + other + ' the holds are lifted now', 'y ' + globe + ' the holds are lifted now', 'other', 5), /ours at its end 20;/);
  // A control character is said as one, never as a non-ascii symbol.
  assert.match(chat.notPressedLine(ours, ours.slice(0, 40) + '\x07' + ours.slice(40), 'other', 5), /then a control character,/);
  // A state made only of stripped characters is unread, never blank. ("no" before the paste: a direct call only; the
  // delivery refuses a box that held text before it ever pastes.)
  assert.match(chat.notPressedLine(ours, '', 'other', 0, { emptyBefore: false, paneState: '!!' }), /ours from its start under 8, ours at its end under 8; box empty before the paste no, agent unread$/);
});
test('kosmos#8333: the async path never presses either', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  const real = console.warn; console.warn = () => {};
  try {
    const t = arm([EMPTY, box('someone else was typing this'), box(MSG)]);
    const v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(t.enters(), 0);
    assert.equal(v.confirm, 'not-pressed');
  } finally { console.warn = real; board.restore(); }
});
test('kosmos#8333: the log line carries shape, never the words', () => {
  const secret = 'hunter2-Tökén ключ 秘密 password';
  const line = chat.notPressedLine('w'.repeat(9), secret + ' [Pasted text #1]', 'other', 10);
  for (const word of ['hunter2', 'Tökén', 'ключ', '秘密', 'password', 'Pasted', 'text']) assert.equal(line.includes(word), false, word);
  assert.match(line, /\[x+#x\]/, 'a fold is still recognisable');
  assert.equal(/ x+ x+ /.test(line.split('starts')[1]), false, 'no word lengths');
  assert.match(line, /wire 9 chars/);
});

test('#6249: ghost text after the Enter is an empty box, not our text still there', () => withAgent({}, (roster) => {
  const t = arm([EMPTY, screen('empty-placeholder')]);
  const v = chat.deliver('al', MSG, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED);
  assert.equal(t.enters(), 1);
}));

test('#6249: a box that cannot be read keeps today\'s verdict', () => withAgent({}, (roster) => {
  const t = arm([screen('after-turn')]);   // a menu where the box would be, before and after
  const v = chat.deliver('al', MSG, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED);
  assert.equal(t.enters(), 1);
}));

test('#6249: the async path confirms the same way', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    const t = arm([EMPTY, box(MSG)]);
    const v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(v.state, chat.DELIVERY.UNCONFIRMED);
    assert.equal(v.unsubmitted, true);
    assert.equal(t.enters(), 2);
  } finally { board.restore(); }
});

test('#6249: text in a Codex pane holds nothing back (its prompt is read for our own line only, kosmos#10797)', () => withAgent({ runner: 'codex', command: 'node', screen: '› Ask Codex to do anything' }, (roster) => {
  arm([box('anything')], '› Ask Codex to do anything\n  gpt-5.6-sol default');
  const v = chat.deliver('al', MSG, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
}));

test('#6249 round 1 (reworked in round 7): the line the board left unsent is sent first by the next delivery, then that one', () => withAgent({}, (roster) => {
  const t1 = arm([EMPTY, box(MSG)]);
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION: the first line was left in the box');
  assert.equal(t1.enters(), 1);
  // Still there when the next line comes: Enter on it, the box empties, then the next line goes as usual.
  const NEXT = 'a second line for later, long enough to read';
  const t2 = arm([box(MSG), EMPTY, EMPTY, box(NEXT), EMPTY]);
  const v = chat.deliver('al', NEXT, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
  assert.equal(v.earlierSubmitted, true);
  assert.equal(t2.enters(), 2, 'one Enter for the earlier line, one for this');
  assert.equal(t2.pasted() > 0, true, 'this line was typed after the earlier one went');
  const firstPaste = t2.calls.findIndex((c) => c[0] === 'paste-buffer');
  const firstEnter = t2.calls.findIndex((c) => c[0] === 'send-keys');
  assert.ok(firstEnter < firstPaste, 'the earlier line is sent before this one is typed');
  // Once only: a line left again is refused plainly if the memory no longer holds it.
  const t3 = arm([box(MSG)]);
  const again = chat.deliver('al', 'a third line', roster);
  assert.equal(again.inputHeld, true);
  assert.equal(t3.enters(), 0);
}));

test('#6249 round 7: if the earlier line does not go, this one is refused with the sentence that says the box holds text', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG)]);
  chat.deliver('al', MSG, roster);
  const t = arm([box(MSG)]);   // still there after the Enter
  const v = chat.deliver('al', 'a later line', roster);
  assert.equal(t.enters(), 1, 'the one Enter on the earlier line');
  assert.equal(t.pasted(), 0);
  assert.equal(v.inputHeld, true);
  assert.match(v.because, /already holds text that was not sent/);
}));

test('#6249 round 1: text the board did not leave there is never submitted by a later delivery', () => withAgent({}, (roster) => {
  const t = arm([box('the person is writing something long here')]);
  const v = chat.deliver('al', MSG, roster);
  assert.equal(v.inputHeld, true);
  assert.equal(t.enters(), 0);
}));

test('#6249 round 1: a short tail is not taken for ours unless it is the whole message', () => {
  assert.equal(chat.composerHolds('ok', 'please reply ok'), 'other', 'two letters that end ours could be anyone\'s');
  assert.equal(chat.composerHolds('reply ok', 'reply ok'), 'ours', 'all of a short message');
  assert.equal(chat.composerHolds('the fix you described this morning.', MSG), 'ours');
});

test('#6249 round 1: dim in a combined code, and the other reset forms', () => {
  const RULE80 = '\n' + RULE + '\n';
  const cases = [
    ['\x1b[39m❯ typed\x1b[2;38;5;246m suggestion\x1b[0m', 'typed'],
    ['\x1b[39m❯ \x1b[0;2mghost\x1b[22m kept', 'kept'],
    ['\x1b[39m❯ \x1b[2mghost\x1b[m kept', 'kept'],
    ['\x1b[39m❯ \x1b[38:5:246mcolon colour\x1b[39m', 'colon colour'],
    ['\x1b[39m❯ \x1b[2mdim \x1b[39mstill dim\x1b[0m', ''],
  ];
  for (const [row, want] of cases) assert.equal(chat.composerText(row + RULE80).text, want, JSON.stringify(row));
});

/* The rows below are Claude Code 2.1.351's, captured by tmux in an 80x24 window with its own cursor (no native cursor). */
test('#11430: a suggestion under the cursor Claude Code draws is not typed text, and typed text under it still is', () => {
  const RULE80 = '\n' + RULE + '\n';
  const M = '\x1b[39m\u276f\u00a0';
  const cases = [
    [M + '\x1b[7mO\x1b[0;2mnce fixed, resend your message\x1b[0m', ''],
    [M + '\x1b[2mOnce fixed, resend your message\x1b[0m', ''],   // the native cursor
    [M + '\x1b[7m \x1b[0m', ''],
    [M + 'O\x1b[7m \x1b[0m', 'O'],
    [M + '\x1b[7mO\x1b[0m', 'O'],   // one typed letter, the cursor moved back onto it
    [M + '\x1b[7my\x1b[0mes', 'yes'],
    [M + '/com\x1b[7mp\x1b[0m', '/comp'],
  ];
  for (const [row, want] of cases) assert.deepEqual(chat.composerText(row + RULE80), { ok: true, text: want }, JSON.stringify(row));
  // Not captured, the same suggestion with other codes round it.
  assert.equal(chat.composerText(M + '\x1b[0;7m\x1b[38;5;231mO\x1b[0;2mnce\x1b[0m' + RULE80).text, '');
  assert.equal(chat.composerText(M + '\x1b[7mO\x1b[2mnce\x1b[0m' + RULE80).text, '');
  // Further on it can be a letter a person typed, with a hint after it: kept, even where it is the suggestion's.
  assert.equal(chat.composerText(M + '/compac\x1b[7mt\x1b[0;2m [instructions]\x1b[0m' + RULE80).text, '/compact');
});

test('#6249 round 1: no retry Enter once the pane is no longer an agent\'s (async, where the retry lives)', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    const roster = board.agents;
  const calls = [];
  let probes = 0;
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') { probes += 1; return ok(probes <= 2 ? '2.1.300\t\t0\n' : 'zsh\t\t0\n'); }   // fell to a shell after the Enter
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok(calls.filter((a) => a[0] === 'send-keys').length ? box(MSG) : EMPTY);
    return ok();
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  const v = await chat.deliverAsync('al', MSG, roster);
  assert.equal(calls.filter((a) => a[0] === 'send-keys').length, 1, 'never an Enter into what it became');
  assert.equal(v.unsubmitted, true);
  } finally { board.restore(); }
});

test('#6249 round 2, reversed by kosmos#6436: a remembered line hours old is still sent first (refusing left the agent idle for good)', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG)]);
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION');
  const realNow = Date.now;
  Date.now = () => realNow() + 3 * 60 * 60 * 1000;
  try {
    const t = arm([box(MSG), EMPTY, EMPTY, box('a later line'), EMPTY]);
    const v = chat.deliver('al', 'a later line', roster);
    assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
    assert.equal(v.earlierSubmitted, true, 'the old line went first: nothing newer could have got in while it held the box');
    assert.equal(t.enters(), 2);
  } finally { Date.now = realNow; }
}));

/* Round 2 forgot a line that met other text, so nothing ever sent it (Angel, 11-16: the agent never heard it). It is
   remembered now, and pressed only when the box shows exactly all of it (engine/chat.notpressed-6249.test.js). */
test('#6249 round 2, reversed 11-16 (see chat.notpressed-6249.test.js): a line that met other text is never pressed while the other text is there', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG), box('the person typed ' + MSG)]);
  assert.ok(Number.isInteger(chat.deliver('al', MSG, roster).unsentSeq), 'PRECONDITION: the line was kept');
  const t = arm([box('the person typed ' + MSG)]);
  const v = chat.deliver('al', 'a later line', roster);
  assert.equal(v.inputHeld, true);
  assert.equal(t.enters(), 0, 'nothing pressed: the box is not the board\'s line alone');
}));

test('#6249 round 2: the earlier-line Enter is withheld once the pane is no longer an agent\'s', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG)]);
  chat.deliver('al', MSG, roster);
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok(calls.filter((a) => a[0] === 'display-message').length <= 1 ? '2.1.300\t\t0\n' : 'zsh\t\t0\n');
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok(box(MSG));
    return ok();
  });
  const v = chat.deliver('al', 'a later line', roster);
  assert.equal(calls.filter((a) => a[0] === 'send-keys').length, 0);
  assert.equal(v.state, chat.DELIVERY.COULD_NOT);
}));

test('#6249 round 3: a box Claude is still drawing (our start only) gets the Enter, and a box that then empties is placed', () => withAgent({}, (roster) => {
  const start = MSG.slice(0, 60);
  const t = arm([EMPTY, box(start), EMPTY]);
  const v = chat.deliver('al', MSG, roster);
  assert.equal(t.enters(), 1, 'our own start is not someone else\'s text');
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
}));

test('#6249 round 3: a later delivery that finds the box empty forgets the line left there', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG)]);
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION: left there, remembered');
  arm([EMPTY, box('another line'), EMPTY]);
  assert.equal(chat.deliver('al', 'another line', roster).state, chat.DELIVERY.PLACED, 'someone cleared it; this one went');
  const t = arm([box(MSG)]);   // the old text appears again (recalled by hand)
  const v = chat.deliver('al', 'a third line', roster);
  assert.equal(v.inputHeld, true);
  assert.equal(t.enters(), 0, 'not sent: the board no longer holds it as its own');
}));

test('#6249 round 4: for an automatic sender, text in the box is a HOLD (a room keeps the post), not a line that reached nothing', () => withAgent({}, (roster) => {
  arm([box('the person is writing something long here')]);
  const v = chat.deliverAutomatic('al', MSG, roster);
  assert.equal(v.state, chat.DELIVERY.COULD_NOT);
  assert.equal(v.held, true);
  assert.equal(v.heldBy, 'input');
  // A person's own send keeps the plain refusal and its sentence.
  arm([box('the person is writing something long here')]);
  const own = chat.deliver('al', MSG, roster);
  assert.equal(own.held, undefined);
  assert.equal(own.inputHeld, true);
}));

test('#6249 round 7: on the automatic path the earlier line goes first and the new one is placed, never a hold that says the box holds text', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    arm([EMPTY, box(MSG)]);
    chat.deliver('al', MSG, board.agents);   // left there, remembered
    const POST = 'a room post that is long enough to read';
    const t = arm([box(MSG), EMPTY, EMPTY, box(POST), EMPTY]);
    const v = await chat.deliverAutomaticAsync('al', POST, board.agents);
    assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
    assert.equal(v.earlierSubmitted, true);
    assert.equal(v.held, undefined);
    assert.equal(t.enters(), 2);
  } finally { board.restore(); }
});

test('#6249 round 4: the start of ours, however short, is ours (Claude still drawing it)', () => {
  assert.equal(chat.composerHolds('[mess', '[message from your colleague liukang · m1] hello there'), 'ours');
  assert.equal(chat.composerHolds('hello', '[message from your colleague liukang · m1] hello there'), 'other', 'CONTROL: a short piece that is not the start');
});

test('#6249 round 4: the retry reads the box right before its Enter: text typed meanwhile is not sent with ours', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    const t = arm([EMPTY, box(MSG), ...Array(LOOKS + 1).fill(box(MSG)), box('typed meanwhile ' + MSG)]);
    const v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(t.enters(), 1, 'the retry Enter was not pressed');
    assert.equal(v.unsubmitted, true);
  } finally { board.restore(); }
});


test('#6249 round 6: a person rewriting the board\'s earlier line (cut down to its start) is not sent', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG)]);
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION: left there, remembered');
  const t = arm([box(MSG.slice(0, 50))]);   // the end deleted, to rewrite it
  const v = chat.deliver('al', 'a later line', roster);
  assert.equal(t.enters(), 0, 'never an Enter on a half-edited line');
  assert.equal(v.inputHeld, true);
  // CONTROL: the whole line still there is sent, and then the new one.
  arm([EMPTY, box(MSG)]);
  chat.deliver('al', MSG, roster);
  const LATER = 'a later line that is long enough to read';
  const t2 = arm([box(MSG), EMPTY, EMPTY, box(LATER), EMPTY]);
  assert.equal(chat.deliver('al', LATER, roster).earlierSubmitted, true);
  assert.equal(t2.enters(), 2);
}));

test('#6249 round 6: a box that cannot be read right before the retry keeps today\'s verdict, not "other text"', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    const t = arm([EMPTY, box(MSG), ...Array(LOOKS + 1).fill(box(MSG)), screen('after-turn')]);   // a menu by then
    const v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(t.enters(), 1);
    assert.equal(v.state, chat.DELIVERY.PLACED);
    assert.equal(v.unsubmitted, undefined);
  } finally { board.restore(); }
});

test('#6249 round 8: the board\'s earlier line with its START cut (a rewrite begun) is not sent', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG)]);
  chat.deliver('al', MSG, roster);
  const t = arm([box(MSG.slice(30))]);
  const v = chat.deliver('al', 'a later line', roster);
  assert.equal(t.enters(), 0);
  assert.equal(v.inputHeld, true);
}));

test('#6249 round 8: a colon group is one parameter: 4:2 (an underline style) and a colour with its colour space are not dim', () => {
  const RULE80 = '\n' + RULE + '\n';
  assert.equal(chat.composerText('\x1b[39m❯ \x1b[4:2munderlined\x1b[24m' + RULE80).text, 'underlined');
  assert.equal(chat.composerText('\x1b[39m❯ \x1b[38:2:0:10:20:2mcoloured\x1b[39m' + RULE80).text, 'coloured');
  assert.equal(chat.composerText('\x1b[39m❯ \x1b[2;4:3mghost\x1b[0m' + RULE80).text, '', 'CONTROL: a 2 among the parameters is still dim');
});

test('#6249 round 9: ours went and the person started typing within a look: placed, not "sitting there unsent"', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    const t = arm([EMPTY, box(MSG), box('i am typing something new now')]);
    const v = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
    assert.equal(t.enters(), 1);
    // CONTROL: ours still there with the other text is unsent.
    chat.resetForTests();
    arm([EMPTY, box(MSG), box('i am typing ' + MSG)]);
    const u = await chat.deliverAsync('al', MSG, board.agents);
    assert.equal(u.unsubmitted, true);
  } finally { board.restore(); }
});

test('#6249 round 10: after the earlier line goes, a box someone has started typing in is not pasted behind', () => withAgent({}, (roster) => {
  arm([EMPTY, box(MSG)]);
  chat.deliver('al', MSG, roster);
  // The watch reads the person's new words (none of our ending): the earlier line went. The box is read again: theirs.
  const t = arm([box(MSG), box('can you also look at'), box('can you also look at')]);
  const v = chat.deliver('al', 'a later line that is long enough', roster);
  assert.equal(t.enters(), 1, 'only the Enter on our own earlier line');
  assert.equal(t.pasted(), 0, 'nothing pasted behind the person\'s words');
  assert.equal(v.inputHeld, true);
}));
