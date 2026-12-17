'use strict';
/**
 * kosmos#11353: a call a permission rule refused stays on the agent's screen, and its words ("Permission to use Bash ...",
 * or a command quoting "Do you want to proceed") were read as a live question. An agent that then asked the person about
 * it (`kosmos report needs_you "..."`) had its own question replaced by its raw screen.
 *
 * The screens are Claude Code 2.1.351's own, drawn with a stand-in model: a short command, one long enough that Claude Code
 * cuts the refusal's closing words off, and one of several lines, each at 80 and 44 columns.
 */
require('../test-support/tmpscope');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const chat = require('./chat');
const status = require('./status');

const DIR = path.join(__dirname, '..', 'test-support', 'claude-screens');
const REFUSED = fs.readdirSync(DIR).filter((f) => f.startsWith('call-refused-by-rule-')).sort();
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const marked = (text) => text.split('\n').some((l) => status.ALL_NEEDS_YOU_MARKERS.some((re) => re.test(l)));

test('#11353 a refused call on the screen is not a question', () => {
  assert.equal(REFUSED.length, 6, 'the six recorded screens are there');
  for (const f of REFUSED) {
    assert.ok(/Not run · permission denied/.test(read(f)), f + ' shows the refusal');
    assert.ok(marked(read(f)), f + ' holds a phrase a live question uses, or it proves nothing here');
    assert.equal(chat.questionIn(read(f), 'claude'), null, f);
  }
  const count = (re, f) => (read(f).match(re) || []).length;
  assert.ok(REFUSED.some((f) => count(/has\s+(?:│\s+)?been denied/g, f) < count(/Not run · permission denied/g, f)), 'a refusal with its closing words cut off is among them');
});

test('#11353 CONTROL: a live prompt under a refused call is still the question', () => {
  const prompt = read('permission-prompt-bash-2.1.296.txt');
  const alone = chat.questionIn(prompt, 'claude');
  assert.ok(alone, 'the prompt alone is read');
  for (const f of REFUSED) {
    const both = read(f).trimEnd() + '\n\n' + prompt;
    const q = chat.questionIn(both, 'claude');
    assert.ok(q, f + ': the prompt below it is read');
    assert.equal(q.text, alone.text, f + ': and it is the prompt, whole');
    assert.ok(status.claudePermissionPrompt(both), f + ': still an answerable permission prompt');
  }
});

test('#11353 CONTROL: only the refused call\'s own rows are passed over', () => {
  const screen = read('call-refused-by-rule-long-80x50-2.1.351.txt');
  // The agent's own words after the refusal, outside the block.
  const after = chat.questionIn(screen.replace('⏺ Done.', '⏺ Would you like to keep the old sign?'), 'claude');
  assert.ok(after && /Would you like to keep the old sign\?/.test(after.text), 'a phrase below the block still counts');
  // The same command, not refused: the rows are read as before.
  const ran = chat.questionIn(screen.replace(/Not run · permission denied[^\n]*/, 'Running'), 'claude');
  assert.ok(ran, 'without the refusal\'s own head row nothing is passed over');
  // A block that is not a command, above a refusal, is not swallowed.
  const other = chat.questionIn(['  ⎿  Would you like to keep it?', '  ⎿  Not run · permission denied', '     │ Reason: Permission to use Read has been denied.'].join('\n'), 'claude');
  assert.ok(other && /Would you like to keep it\?/.test(other.text), 'only a command block belongs to the refusal');
});
