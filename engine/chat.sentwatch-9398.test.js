'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9398 slice 2. Measured on 0.8.36 (Mortals, 11-29): a first message to a just-started Claude agent read as
 * placed with its box emptied after the Enter (confirm 'sent'), then 65 s later the box "holds text not yet sent", and
 * the agent never took a turn. So the line left the box and came back into it unsent.
 *
 * Pins: after a sent verdict, a line to an agent that has never taken a turn is watched lightly; a look that finds
 * exactly that line in the box presses Enter, and says so in one board-log line (no box text); an empty box keeps the
 * watch; a turn ends it; other text in the box is never pressed; an agent that has taken a turn is not watched.
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sentwatch-9398-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const chat = require('./chat');
const selfreport = require('./selfreport');
const fleet = require('../test-support/fleet');

const RULE = '\x1b[38;5;244m' + '─'.repeat(80);
const rowsOf = (text) => { const rows = []; let rest = String(text); while (rest) { rows.push(rest.slice(0, 76)); rest = rest.slice(76); } return rows; };
/* A box drawn as Claude Code draws it; `keep` rows at most (a long line scrolls and shows only its end). */
function box(text, keep) {
  let rows = rowsOf(text);
  if (keep && rows.length > keep) rows = rows.slice(-keep);
  return [RULE, ...rows.map((r, i) => (i === 0 ? '\x1b[39m❯ ' : '  ') + r), RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
}
const EMPTY = [RULE, '\x1b[39m❯ \x1b[2mTry "write a test"\x1b[0m', RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
const MSG = 'A release check: reply here with the single word ready, and do nothing else.';
const OTHER = 'some other words a person is typing into the box';

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
/* Each -e read takes the next box in the queue, the last one repeating. */
function arm(boxes) {
  const calls = [];
  const queue = boxes.slice();
  const fn = (args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok('2.1.302\t\t0\n');
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok(queue.length > 1 ? queue.shift() : queue[0]);
    return ok();
  };
  fn.enters = () => calls.filter((a) => a[0] === 'send-keys' && a[a.length - 1] === 'Enter').length;
  fn.pasted = () => calls.filter((a) => a[0] === 'paste-buffer').length;
  chat.setRunner(fn);
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return fn;
}
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
let turned = false;
const realTurnTaken = selfreport.turnTakenOf;
test.beforeEach(() => { chat.resetForTests(); turned = false; selfreport.turnTakenOf = () => turned; });
test.after(() => { selfreport.turnTakenOf = realTurnTaken; });
function withAgent(fn) {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  let out;
  try { out = fn(board.agents); } catch (e) { board.restore(); throw e; }
  if (out && typeof out.then === 'function') return out.finally(() => board.restore());
  board.restore();
  return out;
}
function logLines(fn) {
  const lines = [];
  const orig = process.stderr.write;
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  return Promise.resolve().then(fn).finally(() => { process.stderr.write = orig; }).then(() => lines.filter((l) => l.includes('kosmos#9398') && l.includes('read as sent')));
}
/* Send MSG: the box empties after the Enter (a sent verdict), and the watch's looks are collected, not run. */
function sendWatched(roster) {
  const scheduled = [];
  arm([EMPTY, EMPTY]);
  chat.setUnsentRetryScheduler((ms, fn) => scheduled.push({ ms, fn }));
  chat.setRosterSource(() => roster);
  const v = chat.deliver('al', MSG, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
  assert.equal(v.confirm, 'sent', 'PRECONDITION: the box emptied after the Enter');
  return scheduled;
}

test('kosmos#9398: a line that comes back into a never-turned agent\'s box after reading as sent is pressed again, and said', () => withAgent(async (roster) => {
  const scheduled = sendWatched(roster);
  assert.deepEqual(scheduled.map((s) => s.ms), [20000, 45000, 90000], 'the watch is set');
  // The first look: the box is still empty. The watch is kept (the loss measured is the line coming back later).
  const t0 = arm([EMPTY]);
  scheduled[0].fn();
  await flush();
  assert.equal(t0.enters(), 0);
  // The second look: our line is back in the box, unsent. Enter, and it empties.
  const t1 = arm([box(MSG), box(MSG), EMPTY]);
  const lines = await logLines(async () => { scheduled[1].fn(); await flush(); });
  assert.equal(t1.enters(), 1, 'the line that came back was pressed');
  assert.equal(t1.pasted(), 0, 'nothing was typed again');
  assert.equal(lines.length, 1, lines.join(''));
  assert.match(lines[0], /^delivery: al \(the line at [^)]+\) read as sent to an agent that had never taken a turn; it came back into its input box unsent and was pressed again; it went \(kosmos#9398\)\n$/);
  assert.ok(!lines[0].includes(MSG.slice(0, 20)), 'no text of the box in the log');
  // The third look: nothing left to watch.
  const t2 = arm([box(MSG)]);
  scheduled[2].fn();
  await flush();
  assert.equal(t2.enters(), 0, 'a line pressed and gone is not pressed again');
}));

test('kosmos#9398: a turn ends the watch, so a line in the box after it is never pressed', () => withAgent(async (roster) => {
  const scheduled = sendWatched(roster);
  turned = true;   // the agent took its turn: the line went
  const t = arm([box(MSG), box(MSG), EMPTY]);
  scheduled[1].fn();
  await flush();
  assert.equal(t.enters(), 0);
  turned = false;   // even if the record reads not-turned again later, the watch is gone
  scheduled[2].fn();
  await flush();
  assert.equal(t.enters(), 0);
}));

test('kosmos#9398: other text in the box is never pressed, and the look says so', () => withAgent(async (roster) => {
  const scheduled = sendWatched(roster);
  const t = arm([box(OTHER)]);
  const lines = await logLines(async () => { scheduled[0].fn(); await flush(); });
  assert.equal(t.enters(), 0, 'a person\'s words were pressed');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /its input box does not hold our line alone, so it was left as it is; .*neither end of our line is readable in it; other characters: 10 to 49 \(kosmos#9398\)\n$/);
  assert.ok(!lines[0].includes('person is typing'), 'no text of the box in the log');
}));

test('kosmos#9398 slice 3: our words beside others, or a folded paste, are left, and the look says the shape in bands and no words', async () => {
  const LONG = 'x'.repeat(260);
  for (const [why, text, want] of [
    ['after ours', MSG + ' ' + OTHER, /our whole line is in it 1 time\(s\); other characters before it: none, between copies: none, after it: 10 to 49/],
    ['before ours', OTHER + ' ' + MSG, /1 time\(s\); other characters before it: 10 to 49, between copies: none, after it: none/],
    ['twice', MSG + MSG, /in it 2 time\(s\); other characters before it: none, between copies: none, after it: none/],
    ['twice, words between and after', MSG + 'abc' + MSG + LONG, /2 time\(s\); other characters before it: none, between copies: under 10, after it: 200 or more/],
    ['our end after words', OTHER + ' ' + MSG.slice(-40), /not whole in it: its start none, its end 10 to 49; other characters before those: 10 to 49, between: none, after: none/],
    ['our end before words', MSG.slice(-40) + ' ' + OTHER, /its start none, its end 10 to 49; other characters before those: none, between: none, after: 10 to 49/],
    ['a piece missing from the middle', MSG.slice(0, 25) + MSG.slice(30), /its start 10 to 49, its end 10 to 49; other characters before those: none, between: none, after: none/],
    ['our start only', MSG.slice(0, 40), /its start 10 to 49, its end none; other characters before those: none, between: none, after: none/],
    ['a part of ours', MSG.slice(-40), /its start none, its end 10 to 49; other characters before those: none, between: none, after: none/],
    ['one other row', 'abc', /left as it is; one row; folded pastes: 0 of one line, 0 of several; neither end of our line is readable in it; other characters: under 10/],
    ['a folded paste of several lines', '[Pasted text #1 +3 lines]', /folded pastes: 0 of one line, 1 of several; neither end of our line is readable in it; other characters: none/],
    ['a fold inside ours', MSG.slice(0, 30) + '[Pasted text #1]' + MSG.slice(30), /folded pastes: 1 of one line, 0 of several; our line is not whole in it: its start 10 to 49, its end 10 to 49; other characters before those: none, between: none, after: none/],
    ['our words beside two folds', MSG + ' [Pasted text #1] [Pasted text #2 +9 lines]', /folded pastes: 1 of one line, 1 of several; our whole line is in it 1 time\(s\); other characters before it: none, between copies: none, after it: none/],
  ]) {
    await withAgent(async (roster) => {
      const scheduled = sendWatched(roster);
      const t = arm([box(text)]);
      const lines = await logLines(async () => { scheduled[0].fn(); await flush(); });
      assert.equal(t.enters(), 0, why + ': pressed');
      assert.equal(lines.length, 1, why);
      assert.match(lines[0], /does not hold our line alone, so it was left as it is; (?:one row|several rows|tall enough to have scrolled); folded pastes: \d of one line, \d of several; /, why);
      assert.match(lines[0], want, why);
      for (const word of ['person', 'typing', 'release', 'ready', 'Pasted']) assert.ok(!lines[0].includes(word), why + ': a word of the box in the log: ' + word);
    });
  }
});

test('kosmos#9398 CONTROL: an agent that has taken a turn is not watched after a sent verdict', () => withAgent(async (roster) => {
  turned = true;
  const scheduled = sendWatched(roster);
  assert.deepEqual(scheduled, [], 'a watch was set for an agent that has already worked');
}));

test('kosmos#9398: the next message finds the line that came back and presses it first (the earlier-line path)', () => withAgent(async (roster) => {
  sendWatched(roster);
  // The line is back in the box; the next message to the agent presses it, watches it go, then types its own.
  const NEXT = 'a second message to the same agent';
  const t = arm([box(MSG), box(MSG), EMPTY, EMPTY, box(NEXT), EMPTY]);
  const v = chat.deliver('al', NEXT, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
  assert.equal(v.earlierSubmitted, true, 'the line that came back went first');
  assert.equal(t.enters(), 2);
}));

test('kosmos#9398 review 1: once the agent has taken a turn, the next message never presses text like the line (a recall, a prompt Esc put back)', () => withAgent(async (roster) => {
  sendWatched(roster);
  turned = true;   // the line went
  const t = arm([box(MSG)]);
  const v = chat.deliver('al', 'a second message', roster);
  assert.equal(t.enters(), 0, 'the line was sent a second time');
  assert.equal(v.inputHeld, true, 'the box is the person\'s now, held as text not ours');
  assert.notEqual(v.earlierSubmitted, true);
}));

test('kosmos#9398 review 1: a watched long line is never pressed on its scrolled end alone', () => withAgent(async (roster) => {
  const LONG = 'Kosmos here: ' + Array.from({ length: 12 }, (_, i) => `point ${i} about the plan for the first run`).join(', ');
  assert.ok(LONG.length > 400, 'PRECONDITION: long enough to scroll');
  const scheduled = [];
  arm([EMPTY, EMPTY]);
  chat.setUnsentRetryScheduler((ms, fn) => scheduled.push({ ms, fn }));
  chat.setRosterSource(() => roster);
  assert.equal(chat.deliver('al', LONG, roster).confirm, 'sent', 'PRECONDITION: read as sent');
  const scrolled = box(LONG, 4);
  assert.notEqual(chat.composerText(scrolled).text.replace(/\s+/g, ''), LONG.replace(/\s+/g, ''), 'PRECONDITION: the box shows only its end');
  const t = arm([scrolled]);
  scheduled[0].fn();
  await flush();
  assert.equal(chat.deliver('al', 'a second message', roster).inputHeld, true);
  assert.equal(t.enters(), 0, 'pressed on a visible end alone');
}));

test('kosmos#9398 review 1: a look after the watch has ended presses nothing', () => withAgent(async (roster) => {
  const scheduled = sendWatched(roster);
  const realNow = Date.now;
  const later = realNow() + 101 * 1000;
  Date.now = () => later;   // past the watch's 100 s life
  try {
    const t = arm([box(MSG), box(MSG), EMPTY]);
    scheduled[2].fn();
    await flush();
    assert.equal(t.enters(), 0, 'a line past its watch was pressed');
  } finally { Date.now = realNow; }
}));

/* Review 2: the watch's own life (100 s), not the plain light record's (60 s): a look at 95 s still presses. */
test('kosmos#9398 review 2: a look at 95 s still presses the line (the watch lives 100 s, past its 90 s look)', () => withAgent(async (roster) => {
  const scheduled = sendWatched(roster);
  const realNow = Date.now;
  const later = realNow() + 95 * 1000;
  Date.now = () => later;
  try {
    const t = arm([box(MSG), box(MSG), EMPTY]);
    scheduled[2].fn();
    await flush();
    assert.equal(t.enters(), 1, 'the 90 s look found its watch gone');
  } finally { Date.now = realNow; }
}));

test('kosmos#9398 review 2: a press that does not take keeps the watch\'s time, so it still ends at 100 s', () => withAgent(async (roster) => {
  const scheduled = sendWatched(roster);
  const realNow = Date.now;
  const sentAt = realNow();
  try {
    Date.now = () => sentAt + 50 * 1000;   // the 45 s look, a little late
    const t = arm([box(MSG)]);   // pressed, and the line stays in the box
    scheduled[1].fn();
    await flush();
    assert.equal(t.enters(), 1, 'PRECONDITION: the look pressed it');
    Date.now = () => sentAt + 101 * 1000;   // past 100 s from the send, only 51 s after that press
    const t2 = arm([box(MSG), box(MSG), EMPTY]);
    scheduled[2].fn();
    await flush();
    assert.equal(t2.enters(), 0, 'the failed press restarted the watch');
  } finally { Date.now = realNow; }
}));

test('kosmos#9398 review 2: the next message that presses the line first says so in the log', () => withAgent(async (roster) => {
  sendWatched(roster);
  arm([box(MSG), box(MSG), EMPTY, EMPTY, box('a second message'), EMPTY]);
  const lines = await logLines(() => { chat.deliver('al', 'a second message', roster); });
  assert.equal(lines.length, 1, lines.join(''));
  assert.match(lines[0], /the next message pressed it first; it went \(kosmos#9398\)\n$/);
}));
