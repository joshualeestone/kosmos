'use strict';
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
  [...above, RULE, '❯ ' + rows[0], ...rows.slice(1).map((r) => (r ? '  ' + r : '')), RULE, ...FOOTER, '', ''].join('\n');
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

test('#11311: rows are blanked in place, and text outside the box is untouched', () => {
  const stuck = inBox(QUOTE);
  const got = status.withoutUnsentText(stuck).split('\n');
  const was = stuck.split('\n');
  assert.equal(got.length, was.length);
  got.forEach((row, i) => { if (i < 3 || i > 10) assert.equal(row, was[i]); });
  assert.deepEqual(got.slice(3, 11), ['❯ ', '', '', '', '', '', '', '']);
});

test('#11311: what is not plainly the box comes back as it was', () => {
  const same = {
    'a first row that is a numbered option': inBox(['1. Yes', '2. No']),
    'no footer under it': inBox(QUOTE).split('\n').slice(0, -4).join('\n'),
    "a dialog's own footer under it": inBox(QUOTE).replace(FOOTER[1], '  Enter to select · Esc to cancel'),
    'a row that is not indented': inBox(QUOTE).replace('  one agent', 'one agent'),
    'no rule above it': inBox(QUOTE).replace(RULE, ''),
    'the top of the box out of sight': inBox(QUOTE).split('\n').slice(5).join('\n'),
  };
  for (const [what, text] of Object.entries(same)) assert.equal(status.withoutUnsentText(text), text, what);
  for (const x of [null, undefined, '']) assert.equal(status.withoutUnsentText(x), x);
});

test('#11311: no recorded dialog is taken for the box', () => {
  const asking = fs.readdirSync(SCREENS).filter((f) => f.endsWith('.txt')
    && stateOf(fs.readFileSync(path.join(SCREENS, f), 'utf8')) === 'needs_you');
  assert.ok(asking.length >= 50, 'CONTROL: the recorded dialogs were read, ' + asking.length);
  for (const f of asking) {
    const screen = fs.readFileSync(path.join(SCREENS, f), 'utf8');
    assert.equal(status.withoutUnsentText(screen), screen, f);
  }
});
