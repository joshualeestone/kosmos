'use strict';
/* kosmos#5036: Claude Code's auto-continue row counts as the footer under its own limit line.

   Since about 2.1.3xx, the row under a limit line is not the "✻ Cooked for 0s" turn footer #5029 gated on, but Claude
   Code's own auto-continue row ("⏺ Usage limit reached · continuing automatically at ..." on the fleet, 2026-11-30;
   "∷ Usage limit reached · set to continue automatically at ..." on 2.1.341). Before this card every such screen read
   idle, unless the bottom notice wrapped a "/usage-credits" onto a line of its own. A team or credits account never
   prints that, so for them the board said idle while the agent sat on a limit.

   THE SCREENS: the four 2.1.341 ones were drawn by the real Claude Code binary, in a sandbox with a fake team-plan
   credential, against a fake API on 127.0.0.1 that answered each message with a 429 and the vendor's
   anthropic-ratelimit-unified-* headers (2026-12-09). The rows are as captured, with the run of blank rows between the
   last turn and the input box cut to one (on a working agent's screen those rows hold history). The #9572 one is the
   fleet's real capture from 2026-11-30 (rows 13, 15 and 20 to 23 verbatim off the card; rows 14 and 16 to 19 are not in
   the card, filled here with a blank and the input box as Claude Code draws it). */
const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('./status');

const pane = { name: 'test', session: 'test-discord', target: 'test-discord:0.0', command: '2.1.341', title: '' };
const RULE = '─'.repeat(80);
const box = ['', RULE, '❯ ', RULE];
const notice = (t) => [`  ⚠ Usage limit reached · limit resets ${t}`, `    Continuing automatically at ${t} · esc to cancel`];
const screen = (limitRow, footerRow, t) => [
  '❯ hi',
  limitRow,
  footerRow,
  ...box,
  ...notice(t),
  '  ⏵⏵ auto mode on (shift+tab to cycle)',
].join('\n');
const AUTO_341 = '∷ Usage limit reached · set to continue automatically at 6:04pm';

test('#5036: a 2.1.341 5-hour limit reads rate_limited, with the limit line as its evidence', () => {
  const r = status.classify(pane, screen("  ⎿  You've hit your 5-hour limit · resets 6:04pm (America/Chicago)", AUTO_341, '6:04pm'));
  assert.equal(r.state, 'rate_limited');
  assert.equal(r.evidence, "You've hit your 5-hour limit · resets 6:04pm (America/Chicago)");
});

test('#5036: 2.1.341 "You\'re out of usage credits" reads rate_limited (the card\'s credits case)', () => {
  const r = status.classify(pane, screen("  ⎿  You're out of usage credits · resets 6:04pm (America/Chicago)", AUTO_341, '6:04pm'));
  assert.equal(r.state, 'rate_limited');
  assert.equal(r.evidence, "You're out of usage credits · resets 6:04pm (America/Chicago)");
});

test('#5036: 2.1.341 individual spend limit reads rate_limited', () => {
  const r = status.classify(pane, screen('  ⎿  You\'ve hit your individual spend limit · ask your admin for a higher limit', AUTO_341, '6:04pm'));
  assert.equal(r.state, 'rate_limited');
  assert.match(r.evidence, /individual spend limit/);
});

test('#5036: the fleet\'s real 11-30 screen (#9572) gives the weekly line as evidence, not the wrapped notice', () => {
  const rows = [
    "  ⎿  You've hit your weekly limit · resets 3am (America/Chicago)",              // 13
    '',                                                                              // 14 (not in the card)
    '⏺ Usage limit reached · continuing automatically at 3am · esc to cancel',      // 15
    '', RULE, '❯ ', RULE,                                                            // 16-19 (not in the card)
    '  ⚠ Usage limit reached · limit resets 3am',                                   // 20
    '    Continuing automatically at 3am · Esc to cancel · /usage-credits to',      // 21
    '    continue now',                                                              // 22
    '  <status line> · 7d 100%',                                                     // 23
  ];
  const r = status.classify(pane, ['❯ next', ...rows].join('\n'));
  assert.equal(r.state, 'rate_limited');
  assert.equal(r.evidence, "You've hit your weekly limit · resets 3am (America/Chicago)");
});

test('#5036 control: the older ✻ footer still makes the limit line count', () => {
  const r = status.classify(pane, screen("  ⎿  You've hit your 5-hour limit · resets 6:04pm (America/Chicago)", '✻ Cooked for 0s · done 5:57 PM', '6:04pm'));
  assert.equal(r.state, 'rate_limited');
});

test('#5036 control: a healthy agent quoting a capped capture in a tool result does not read rate_limited', () => {
  // The quoted rows sit inside the tool result, indented, so neither is at column 0; the turn then goes on.
  const text = [
    '❯ show me the capture',
    '● Bash(cat capture.txt)',
    "  ⎿  You're out of usage credits · resets 6:04pm (America/Chicago)",
    '     ∷ Usage limit reached · set to continue automatically at 6:04pm',
    '● That pane is waiting on its credits.',
    '',
    '✻ Cooked for 2s · done 5:20 PM',
    ...box,
  ].join('\n');
  const r = status.classify(pane, text);
  assert.notEqual(r.state, 'rate_limited');
});

test('#5036 control: the credits words in the agent\'s own prose do not read rate_limited', () => {
  const text = ['❯ what happened', "● You're out of usage credits on the other account, so I moved the task.", '', '✻ Cooked for 1s · done 5:21 PM', ...box].join('\n');
  const r = status.classify(pane, text);
  assert.notEqual(r.state, 'rate_limited');
});
