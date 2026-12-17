'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11311: text left unsent in Claude Code's input box is not the agent's screen state. A message that quoted another
   agent's dialog sat there, and the board said "it is asking you something". */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const status = require('./status');
const chat = require('./chat');

const SCREENS = path.join(__dirname, '..', 'test-support', 'claude-screens');
const PANE = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.345', title: 'A task' };
const RULE = '─'.repeat(80);
const FOOTER = ['  Files', '  ⏵⏵ bypass permissions on (shift+tab to cycle)'];
const QUOTE = ['=== HEADS-UP ===', 'one agent is on a dialog:', '    Do you want to proceed?', '    ❯ 1. Yes', '      2. No', '',
  '    Esc to cancel', '=== END HEADS-UP ==='];
const inBox = (rows, above = ['⏺ Done.', '']) =>
  [...above, RULE, '❯\u00a0' + rows[0], ...rows.slice(1).map((r) => (r ? '  ' + r : '')), RULE, ...FOOTER, '', ''].join('\n');
const stateOf = (text) => status.classify(PANE, text).state;

test('#11311: a dialog quoted in unsent text is not this agent asking', () => {
  const stuck = inBox(QUOTE);
  assert.equal(stateOf(stuck), 'idle');
  assert.equal(chat.questionIn(stuck, 'claude'), null);
  // The text as it was seen: long, so the box had scrolled and its first row was out of sight.
  const scrolled = ['⏺ Done.', '', '─── ↑ 20 more ' + '─'.repeat(66), ...QUOTE.slice(2).map((r) => (r ? '  ' + r : '')), RULE, ...FOOTER, ''].join('\n');
  assert.equal(stateOf(scrolled), 'idle');
  assert.equal(chat.questionIn(scrolled, 'claude'), null);
  assert.equal(status.startupMenuIn(scrolled), null);
  // CONTROLS: the same screen with the box empty, and the same rows as the dialog itself, with no box under them.
  assert.equal(stateOf(inBox([''])), 'idle');
  const real = ['⏺ Done.', '', RULE, ...QUOTE.slice(2, 7).map((r) => r.slice(3))].join('\n');
  assert.equal(stateOf(real), 'needs_you');
  assert.ok(chat.questionIn(real, 'claude'));
  assert.ok(status.startupMenuIn(real));
});

test('#11311: unsent text about a usage limit is not this agent\'s either', () => {
  const said = ["You've reached your Fable 5 limit. Run /usage-credits to continue."];
  assert.equal(stateOf(['⏺ ' + said[0], '', RULE, '❯ ', RULE, ...FOOTER].join('\n')), 'rate_limited', 'CONTROL: the sentence on the screen itself is');
  assert.equal(stateOf(inBox(said)), 'idle');
});

test('#11311: the box hides its own text only: a dialog above it, and a working line, still read', () => {
  const asked = ['Do you want to proceed?', '❯ 1. Yes', '  2. No'];
  assert.equal(stateOf(inBox(QUOTE, asked)), 'needs_you');
  assert.equal(stateOf(inBox(QUOTE, ['· Improvising… (35s · ↓ 1.5k tokens)'])), 'working');
});

const underEdge = (rows, above = []) => [...above, '─── ↑ 20 more ' + '─'.repeat(66), ...rows.map((r) => (r ? '  ' + r : '')), RULE, ...FOOTER, ''].join('\n');

test('#11311: a scrolled box is read by its visible rows, whatever an older box above it shows', () => {
  const older = ['⏺ Done.', '', RULE, '❯\u00a0', RULE];
  assert.deepEqual(status.composerText(underEdge(['the end', 'of it'], older), { rows: true }), { ok: true, text: 'the end of it', cut: true, rows: 2 });
  assert.equal(status.composerText(older.concat(FOOTER).join('\n')).text, '', 'CONTROL: the older box alone reads as empty');
  assert.notEqual(status.composerText(underEdge(['', ''])).text, '', 'blank rows in sight are not an empty box');
});

test('#11311: text in a scrolled box shows on the card like any other', () => {
  const pane = { ...PANE, target: 'made-here:0.0' };
  const screen = underEdge(QUOTE.slice(2));
  const at = Date.parse('2026-12-16T23:00:00Z');
  status.resetUnsentForTests();
  try {
    status.setAnsiCapture(() => screen);
    assert.equal(status.unsentInputOf(pane, screen, at), null);
    assert.deepEqual(status.unsentInputOf(pane, screen, at + status.UNSENT_SHOW_MS), { since: new Date(at).toISOString() });
  } finally { status.setAnsiCapture(null); status.resetUnsentForTests(); }
});

test('#11311: rows are blanked in place, and text outside the box is untouched', () => {
  const stuck = inBox(QUOTE);
  const got = status.withoutUnsentText(stuck).split('\n');
  const was = stuck.split('\n');
  assert.equal(got.length, was.length);
  got.forEach((row, i) => { if (i < 3 || i > 10) assert.equal(row, was[i]); });
  assert.deepEqual(got.slice(3, 11), ['❯\u00a0', '', '', '', '', '', '', '']);
});

test('#11311: a dialog drawn under a box left on the screen still reads as asking', () => {
  for (const box of [inBox(['hello']), underEdge(['hello', 'you'])]) {
    const left = box.trimEnd();
    assert.equal(stateOf(left), 'idle', 'CONTROL: the box alone');
    for (const dialog of [['Do you want to proceed?', '❯ 1. Yes', '  2. No'], [RULE, 'Do you want to proceed?', '❯ 1. Yes', '  2. No', '', 'Esc to cancel']]) {
      const screen = [left, ...dialog].join('\n');
      assert.equal(stateOf(screen), 'needs_you');
      assert.ok(chat.questionIn(screen, 'claude'));
    }
  }
});

test('#11311: what is not plainly the box comes back as it was', () => {
  const same = {
    'a first row that is a numbered option': inBox(['1. Yes', '2. No']),
    'no footer under it': inBox(QUOTE).split('\n').slice(0, -4).join('\n'),
    "a dialog's own footer under it": inBox(QUOTE).replace(FOOTER[1], '  Enter to select · Esc to cancel'),
    'a row that is not indented': inBox(QUOTE).replace('  one agent', 'one agent'),
    'no rule above it': inBox(QUOTE).replace(RULE, ''),
    'only blank rows above the rule': ['', '', RULE, ...FOOTER].join('\n'),
  };
  for (const [what, text] of Object.entries(same)) assert.equal(status.withoutUnsentText(text), text, what);
  for (const x of [null, undefined, '']) assert.equal(status.withoutUnsentText(x), x);
});

test('#11311: the box as Claude Code 2.1.349 draws it with an end out of sight, recorded', () => {
  const recorded = {
    'unsent-box-more-above-80x24-2.1.349.txt': /^quoted line 30 .*closing words of the long message 11311$/,
    'unsent-box-more-above-named-80x24-2.1.349.txt': /^quoted line 25 .*closing words of the long message 11311$/,
    'unsent-box-more-above-longname-60x24-2.1.349.txt': /^quoted line 10 .*quoted line 16$/,
    'unsent-box-more-both-ends-80x24-2.1.349.txt': /^quoted line 8 .*quoted line 14 of the report ↓ 22 more$/,
    'unsent-box-more-below-80x24-2.1.349.txt': /^Report from another agent, .*quoted line 6 of the report ↓ \d+ more$/,
    'unsent-box-taller-than-pane-scrollback40-80x24-2.1.349.txt': /^quoted line 3 of .*1\. Yes 2\. No$/,
    'unsent-box-taller-than-pane-80x24-2.1.349.txt': /^quoted line 16 .*closing words of the long message 11311$/,
  };
  for (const [f, text] of Object.entries(recorded)) {
    const screen = fs.readFileSync(path.join(SCREENS, f), 'utf8');
    const box = status.composerText(screen);
    assert.equal(box.cut, true, f);
    assert.match(box.text, text, f);
    assert.equal(stateOf(screen), 'idle', f);
    assert.equal(chat.questionIn(screen, 'claude'), null, f);
  }
  // CONTROL: the quoted dialog is on the screen, and without the prompt's footer under it, it reads as asking.
  for (const f of ['unsent-box-more-above-80x24-2.1.349.txt', 'unsent-box-taller-than-pane-80x24-2.1.349.txt']) {
    const bare = fs.readFileSync(path.join(SCREENS, f), 'utf8').replace(/^ {2}⏵⏵.*$/m, '');
    assert.equal(stateOf(bare), 'needs_you', f);
  }
});

test('#11311: the box under a session name long enough to fill its top edge, recorded', () => {
  const screen = fs.readFileSync(path.join(SCREENS, 'unsent-box-longname-44x24-2.1.349.txt'), 'utf8');
  assert.equal(stateOf(screen), 'idle');
  assert.equal(chat.questionIn(screen, 'claude'), null);
  assert.match(status.composerText(screen).text, /Do you want to proceed\? ❯ 1\. Yes 2\. No$/);
  assert.equal(stateOf(screen.replace(/^ {2}⏵⏵.*$/m, '')), 'needs_you', 'CONTROL: without the prompt footer it reads as asking');
});

test('#11311: a cut box whose rows in sight are blank is not read as empty', () => {
  for (const [top, low] of [['─── ↑ 20 more ' + '─'.repeat(66), RULE], [RULE, '─── ↓ 5 more ' + '─'.repeat(67)]]) {
    const screen = ['⏺ Done.', '', top, ...(top === RULE ? ['❯\u00a0'] : []), '', '', low, ...FOOTER].join('\n');
    assert.match(status.composerText(screen).text, /^[↑↓] \d+ more$/);
  }
});

test('#11311: a cut box whose first row in sight is a quoted option is still the box', () => {
  const screen = underEdge(['❯ 1. Yes', '  2. No', '', 'Esc to cancel'], ['Do you want to proceed?']);
  assert.equal(status.withoutUnsentText(screen).includes('1. Yes'), false);
});

test('#11311: a screen with nothing above the rule has no box to type into', () => {
  assert.deepEqual(status.composerText(['', '', RULE, ...FOOTER].join('\n')), { ok: false });
});

test('#11311: the reminder sweep does not call a quoted prompt an open one', () => {
  const nudge = require('./stalereport-nudge');
  const prompt = fs.readFileSync(path.join(SCREENS, 'permission-prompt-bash-2.1.345.txt'), 'utf8').trimEnd();
  const real = chat.viewport;
  try {
    chat.viewport = () => ({ text: prompt });
    assert.equal(nudge.screenOpen('x', []), 'a prompt is open on its screen', 'CONTROL: the prompt itself');
    const quoted = ['⏺ Done.', '', RULE, '❯ look at this:', ...prompt.split('\n').map((r) => (r ? '    ' + r : '')), RULE, FOOTER[1]].join('\n');
    assert.ok(status.claudePermissionPromptKind(quoted), 'premise: the raw screen reads as a prompt');
    chat.viewport = () => ({ text: quoted });
    assert.equal(nudge.screenOpen('x', []), null);
  } finally { chat.viewport = real; }
});

test('#11311: no other provider\'s recorded screen is changed', () => {
  const root = path.join(__dirname, '..', 'test-support');
  let marked = 0;
  for (const dir of ['codex-screens', 'gemini-screens', 'grok-screens']) {
    const files = fs.readdirSync(path.join(root, dir)).filter((f) => /\.(txt|ansi)$/.test(f));
    assert.ok(files.length > 0, 'CONTROL: screens were read from ' + dir);
    for (const f of files) {
      const text = fs.readFileSync(path.join(root, dir, f), 'utf8');
      if (/⏵⏵|\? for shortcuts/.test(text)) marked += 1;
      assert.equal(status.withoutUnsentText(text), text, dir + '/' + f);
    }
  }
  assert.ok(marked > 0, 'CONTROL: at least one of them carries a footer mark the rule looks for');
});

test('#11311: no recorded dialog is taken for the box', () => {
  const asking = fs.readdirSync(SCREENS).filter((f) => f.endsWith('.txt')
    && stateOf(fs.readFileSync(path.join(SCREENS, f), 'utf8')) === 'needs_you');
  assert.ok(asking.length >= 50, 'CONTROL: the recorded dialogs were read, ' + asking.length);
  const withFooter = asking.filter((f) => /⏵⏵|\? for shortcuts/.test(fs.readFileSync(path.join(SCREENS, f), 'utf8')));
  assert.deepEqual(withFooter, [], 'a dialog was recorded with the prompt\'s footer still drawn: the rule rests on there being none');
  for (const f of asking) {
    const screen = fs.readFileSync(path.join(SCREENS, f), 'utf8');
    assert.equal(status.withoutUnsentText(screen), screen, f);
  }
});
