'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9398: 6 of 55 release-check first messages to a just-started Claude agent were recorded placed and never
 * reached it (no prompt hook, no transcript). A placed verdict is kept when the box emptied after the Enter
 * (confirm 'sent') and also when the box could not be read at all (confirm 'unread', kosmos#6436), and the stored row
 * dropped `confirm`, so the losses could not say which.
 *
 * Pins: the stored row keeps `confirm` (only the words chat.js writes) and `enterRetried`; a placed line whose box could not be
 * read after the Enter writes one board-log line, describing the screen by counts and fixed labels only (no text of
 * it) for an agent that has never taken a turn; a box that emptied writes nothing.
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-unreadbox-9398-'));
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
const EMPTY = [RULE, '\x1b[39m❯ \x1b[2mTry "write a test"\x1b[0m', RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
const IDLE_PLAIN = ['─'.repeat(80), '❯ ', '─'.repeat(80), '  scratch · Haiku 5.5'].join('\n') + '\n';
/* A screen with no input box on it: a dialog drawn over the box after the Enter. */
const DIALOG = ['Do you want to proceed?', '\u276f 1. Yes', '  2. Yes, and don\'t ask again', '  3. No, and tell Claude what to do',
  '', 'Esc to cancel'].join('\n') + '\n';
/* Everything a person's words can be on a never-turned agent's screen (review rounds 1 to 6): their prompt as Claude Code
   echoes it ("\u276f ..." with its continuation rows), a numbered list in it, a display and an organization name, a
   client folder and a person named in an option, a home path, an email, common words. No word of it may reach the log. */
const PERSONAL = ['Welcome back Roo Pixel!', 'Opus 5.5 \u00b7 Max \u00b7 Pixelworks Holdings\'s Organization',
  '\u276f I trust you: update the terms, then log in and fix the error', '  and call Quillfeather back',
  '\u276f 1. Yes, I trust ' + os.homedir() + '/Kosmos/Projects/Zebrafin Bid', '  2. Use zebra-crm (Dana Quillfeather, Zebrafin Corp)',
  'Write to pat@example.com', 'Enter to confirm'].join('\n') + '\n';
const ALLOWED = /^delivery: al placed with its input box unreadable after Enter \(kosmos#9398\); it has never taken a turn; screen: \d+ rows; \d+ option rows(?: \((?:numbered 1 to \d+|not numbered in order)(?:, selected: position \d+)?\))?\n$/;

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
/* Before the Enter the box reads empty; after it, `after` (a screen with or without a box). */
function arm(after) {
  const calls = [];
  let entered = false;
  const fn = (args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok('2.1.302\t\t0\n');
    if (args[0] === 'send-keys' && args[args.length - 1] === 'Enter') { entered = true; return ok(); }
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok(entered ? after.box : EMPTY);
    if (args[0] === 'capture-pane') return ok(entered ? after.plain : IDLE_PLAIN);
    return ok();
  };
  fn.calls = calls;
  chat.setRunner(fn);
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return fn;
}
function withAgent(fn) {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try { return fn(board.agents); } finally { board.restore(); }
}
function withStderr(fn) {
  const lines = [];
  const orig = process.stderr.write;
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  try { fn(); } finally { process.stderr.write = orig; }
  return lines.filter((l) => l.includes('kosmos#9398')).map(unmark);
}
/* Review 7: each line names the line's `at`; the exact-text checks compare without it, and one test pins it. */
const MARK = / \(the line at [^)]+\)/;
const unmark = (l) => l.replace(MARK, '');
function withTurnTaken(value, fn) {
  const orig = selfreport.turnTakenOf;
  selfreport.turnTakenOf = () => value;
  try { return fn(); } finally { selfreport.turnTakenOf = orig; }
}

test('kosmos#9398: a box that cannot be read after the Enter is placed, says unread, and describes the screen of a never-turned agent', () => withAgent((roster) => {
  arm({ box: DIALOG, plain: DIALOG });
  let v;
  const lines = withTurnTaken(false, () => withStderr(() => { v = chat.deliver('al', 'hello there', roster); }));
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
  assert.equal(v.confirm, 'unread', 'PRECONDITION: this is the unread branch');
  assert.equal(lines.length, 1, lines.join(''));
  assert.equal(lines[0], 'delivery: al placed with its input box unreadable after Enter (kosmos#9398); it has never taken a turn; '
    + 'screen: 5 rows; 3 option rows (numbered 1 to 3, selected: position 1)\n');
}));

test('kosmos#9398 review 4: no word of the screen reaches the log, whatever is on it; only counts', () => withAgent((roster) => {
  arm({ box: PERSONAL, plain: PERSONAL });
  const lines = withTurnTaken(false, () => withStderr(() => { chat.deliver('al', 'Can you do these: 1. call the plumber 2. Sam', roster); }));
  assert.equal(lines.length, 1);
  assert.match(lines[0], ALLOWED, 'the whole line is counts and fixed labels');
  const said = lines[0].split('screen: ')[1];
  const words = new Set(PERSONAL.split(/[^A-Za-z0-9@._-]+/).filter((w) => w.length >= 2));
  for (const w of words) {
    if (['rows', 'option', 'not', 'numbered', 'order', 'selected', 'position', 'to', 'in'].includes(w.toLowerCase())) continue;   // the line's own words
    assert.ok(!said.toLowerCase().includes(w.toLowerCase()), 'not in the log: ' + w);
  }
  assert.equal(said, '8 rows; 2 option rows (numbered 1 to 2, selected: position 1)\n');
}));

test('kosmos#9398 review 5: an option\'s own number is never printed (a list can spell a phone number)', () => withAgent((roster) => {
  const LIST = ['55. one', '51. two', '21. three', '23. four', '45. five', 'designing the plan'].join('\n') + '\n';
  arm({ box: LIST, plain: LIST });
  const lines = withTurnTaken(false, () => withStderr(() => { chat.deliver('al', 'hello there', roster); }));
  assert.equal(lines.length, 1);
  const said = lines[0].split('screen: ')[1];
  assert.equal(said, '6 rows; 5 option rows (not numbered in order)\n');
  for (const n of ['55', '51', '21', '23', '45']) assert.ok(!said.includes(n), 'no option number: ' + n);
}));

/* Review 6: the screen cannot tell a dialog from the echo of a line the agent took; one look at the turn later can. */
function laterLine(turnLater) {
  return withAgent((roster) => {
    test.mock.timers.enable({ apis: ['setTimeout'] });
    try {
      arm({ box: DIALOG, plain: DIALOG });
      const orig = selfreport.turnTakenOf;
      let now = false;
      selfreport.turnTakenOf = () => now;
      const lines = [];
      const w = process.stderr.write;
      process.stderr.write = (x) => { lines.push(String(x)); return true; };
      try {
        chat.deliver('al', 'hello there', roster);
        test.mock.timers.tick(19999);
        const before = lines.filter((l) => l.includes('kosmos#9398')).length;
        now = turnLater;
        test.mock.timers.tick(1);
        const raw = lines.filter((l) => l.includes('kosmos#9398'));
        return { before, raw, lines: raw.map(unmark) };
      } finally { process.stderr.write = w; selfreport.turnTakenOf = orig; }
    } finally { test.mock.timers.reset(); }
  });
}
test('kosmos#9398 review 6: still no turn 20 s later says the line was most likely lost', () => {
  const { before, lines } = laterLine(false);
  assert.equal(before, 1, 'nothing more before the 20 s');
  assert.equal(lines.length, 2);
  assert.equal(lines[1], 'delivery: al has still taken no turn 20 s after it was placed: it was most likely lost (kosmos#9398)\n');
});
test('kosmos#9398 review 7: both lines name the same line by its time, so they pair up', () => {
  const { raw } = laterLine(false);
  const marks = raw.map((l) => (l.match(MARK) || [''])[0]);
  assert.ok(marks[0] && /\d{4}-\d\d-\d\dT/.test(marks[0]), raw[0]);
  assert.equal(marks[1], marks[0]);
});
test('kosmos#9398 review 7: a record that cannot say 20 s later is said as that, never as went', () => {
  const { lines } = laterLine(null);
  assert.equal(lines[1], 'delivery: al: 20 s later its record cannot say whether it took a turn (kosmos#9398)\n');
});
test('kosmos#9398 review 6: a turn by then says the line went', () => {
  const { lines } = laterLine(true);
  assert.equal(lines[1], 'delivery: al took a turn since it was placed: a line went, this one or another (kosmos#9398)\n');
});

test('kosmos#9398 review 2: a screen with no option rows says so', () => withAgent((roster) => {
  const PLAIN = ['Something about ' + os.homedir(), 'more text here'].join('\n') + '\n';
  arm({ box: PLAIN, plain: PLAIN });
  const lines = withTurnTaken(false, () => withStderr(() => { chat.deliver('al', 'hello there', roster); }));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].split('screen: ')[1], '2 rows; 0 option rows\n');
}));

test('kosmos#9398 review 1: the async path (a room post, a page send) writes the same line', async () => {
  const board = fleet.install([fleet.agent('al', { state: 'idle' })]);
  try {
    arm({ box: DIALOG, plain: DIALOG });
    const orig = selfreport.turnTakenOf;
    selfreport.turnTakenOf = () => false;
    const lines = [];
    const w = process.stderr.write;
    process.stderr.write = (x) => { lines.push(String(x)); return true; };
    let v;
    try { v = await chat.deliverAsync('al', 'hello there', board.agents); } finally { process.stderr.write = w; selfreport.turnTakenOf = orig; }
    assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
    assert.equal(v.confirm, 'unread');
    const mine = lines.filter((l) => l.includes('kosmos#9398')).map(unmark);
    assert.equal(mine.length, 1, mine.join(''));
    assert.ok(mine[0].endsWith('screen: 5 rows; 3 option rows (numbered 1 to 3, selected: position 1)\n'), mine[0]);
  } finally { board.restore(); }
});

test('kosmos#9398: an agent that has taken a turn gets the line without its screen', () => withAgent((roster) => {
  for (const taken of [true, null]) {
    arm({ box: DIALOG, plain: DIALOG });   // review 1: armed again, so each pass reads an empty box before its paste
    let v;
    const lines = withTurnTaken(taken, () => withStderr(() => { v = chat.deliver('al', 'hello again', roster); }));
    assert.equal(v.confirm, 'unread', 'PRECONDITION: ' + String(taken));
    assert.equal(lines.length, 1, String(taken));
    assert.equal(lines[0], 'delivery: al placed with its input box unreadable after Enter (kosmos#9398)\n', String(taken));
  }
}));

test('kosmos#9398 CONTROL: a box that empties after the Enter is placed, says sent, and logs nothing', () => withAgent((roster) => {
  arm({ box: EMPTY, plain: IDLE_PLAIN });
  let v;
  const lines = withTurnTaken(false, () => withStderr(() => { v = chat.deliver('al', 'hello there', roster); }));
  assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
  assert.equal(v.confirm, 'sent');
  assert.deepEqual(lines, []);
}));

test('kosmos#9398: the stored row keeps confirm (only the words chat.js writes) and enterRetried', () => {
  const at = (i) => new Date(Date.UTC(2026, 10, 29, 12, 0, i)).toISOString();
  const put = (i, delivery) => chat.appendMessage(chat.DIRECT, 'al', { text: 'm' + i, at: at(i), delivery: { state: 'placed', at: at(i), ...delivery } });
  put(1, { confirm: 'unread' });
  put(2, { confirm: 'sent', enterRetried: true });
  put(3, { confirm: 'something else', enterRetried: 'yes' });
  put(4, {});
  put(5, { state: 'unconfirmed', confirm: 'not-pressed' });
  const rows = chat.readThread(chat.DIRECT, 'al').messages.filter((m) => /^m\d$/.test(m.text));
  const d = (t) => rows.find((m) => m.text === t).delivery;
  assert.equal(d('m1').confirm, 'unread');
  assert.equal(d('m2').confirm, 'sent');
  assert.equal(d('m2').enterRetried, true);
  assert.ok(!('confirm' in d('m3')), 'an unknown word is not kept');
  assert.ok(!('enterRetried' in d('m3')), 'only true is kept');
  assert.ok(!('confirm' in d('m4')) && !('enterRetried' in d('m4')), 'a row with neither is unchanged');
  assert.equal(d('m5').confirm, 'not-pressed', 'review 1: the fifth word');
});
