'use strict';
require('../test-support/tmpscope'); // #4273: first, so this file's temp dirs are contained and removed when it exits
/* kosmos#10775: a row with a long run of blanks before a word made the board slow to read an agent's screen. The cut of
 * trailing blanks (`/\s+$/`, `/[\s│]+$/`) retried from every blank of the run, so the cost grew with its square: about
 * 0.6 s for 20,000 spaces on a Mac, during which the board answered nobody. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-longblank-10775-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('./status');

const SCREENS = path.join(__dirname, '..', 'test-support', 'claude-screens');
const PANE = { command: '2.1.296', title: '✶ x', session: 'x', name: 'x' };
// 40,000 blanks: the old cut took about 2 s here on a Mac (4 times the 20,000 cost), the new one about 1 ms, so the
// limit below leaves a slow CI machine a wide margin and still fails the old code by several times.
const RUN = 40000;
const LIMIT_MS = 250;

/* Row shapes that each took a slow pattern (review 1 measured each at 0.7 to 3.7 s with 40,000 blanks, on these captures):
   a framed row, a waiting-for-agents line, an option row, a question, and blanks before a final word. */
const B = ' '.repeat(RUN);
const SHAPES = {
  framed: '│ a' + B + 'word │',
  waiting: '✻ Waiting for' + B + 'word',
  option: '  ❯ 1. a' + B + 'word',
  'plain option': '  2. a' + B + 'word',
  question: 'Do you want to proceed?' + B + 'x',
  dots: 'a' + ' .'.repeat(RUN / 2),
  // review 2: a row repeating the agent phrase, where two `.*` runs competed for it
  'repeated phrase': '✻ Waiting for' + ' background agents to'.repeat(Math.ceil(RUN / 21)) + ' x',
};
function withRow(screen, row, back) {
  const lines = screen.split('\n');
  const at = Math.max(0, lines.length - back);
  return lines.slice(0, at).concat([row], lines.slice(at)).join('\n');
}

const CAPTURES = [['question-menu-yes-no-2.1.345.txt', 'needs_you'], ['signin-not-logged-in-2.1.332.txt', 'idle'],
  ['permission-prompt-create-amend-no-2.1.345.txt', null], ['folder-trust-2.1.345.txt', null],
  ['permission-prompt-bash-2.1.296.txt', 'needs_you']];   // review 4: the one that reaches claudeSensitiveFileBox
for (const [file, want] of CAPTURES) {
  test(`#10775: ${file} with a ${RUN}-blank row of each shape reads in under ${LIMIT_MS} ms, as the same state`, () => {
    const screen = fs.readFileSync(path.join(SCREENS, file), 'utf8');
    const base = status.classify(PANE, screen).state;
    if (want) assert.equal(base, want, 'CONTROL: the capture reads as this without the long row');
    for (const [shape, row] of Object.entries(SHAPES)) {
      for (const back of [0, 3, 12]) {
        const long = withRow(screen, row, back);
        const t = process.hrtime.bigint();
        status.classify(PANE, long);
        const ms = Number(process.hrtime.bigint() - t) / 1e6;
        assert.ok(ms < LIMIT_MS, `${shape} row ${back} from the bottom: reading took ${ms.toFixed(0)} ms (limit ${LIMIT_MS})`);
      }
    }
    assert.equal(status.classify(PANE, withRow(screen, SHAPES.framed, 12)).state, base, 'the framed row changes nothing it reads');
  });
}

/* Review 2: the codex and gemini readers run only for those panes, so a Claude pane alone would not see their slow cut
   come back. Each reader, called directly, on the codex hook-review captures with every long row. (Review 4: a codex or
   gemini pane object here stopped at classify's not-ours gate and timed nothing, so none is used.) */
const CODEX = path.join(__dirname, '..', 'test-support', 'codex-screens');
const READERS = {
  geminiQuotaReading: (t) => status.geminiQuotaReading(t),
  geminiStopKey: (t) => status.geminiStopKey(t),
  codexHookReview: (t) => status.codexHookReview(t),
  codexHookSummary: (t) => status.codexHookSummary(t),
  codexHookMenuKeys: (t) => status.codexHookMenuKeys(t),
  codexHookTrustedTable: (t) => status.codexHookTrustedTable(t),
};
for (const file of ['hook-review-menu-0.149.1.txt', 'hook-review-table-0.149.1.txt']) {
  test(`#10775: the codex and gemini readers read ${file} with a ${RUN}-blank row in under ${LIMIT_MS} ms`, () => {
    const screen = fs.readFileSync(path.join(CODEX, file), 'utf8');
    for (const [name, read] of Object.entries(READERS)) {
      assert.equal(typeof read, 'function', name);
      for (const [shape, row] of Object.entries(SHAPES)) {
        for (const back of [0, 3]) {
          const long = withRow(screen, row, back);
          const t = process.hrtime.bigint();
          read(long);
          const ms = Number(process.hrtime.bigint() - t) / 1e6;
          assert.ok(ms < LIMIT_MS, `${name}, ${shape} row ${back} from the bottom: took ${ms.toFixed(0)} ms (limit ${LIMIT_MS})`);
        }
      }
    }
  });
}

test(`#10775: claudeAskCut (engine/permgrow.js) reads a question menu with a ${RUN}-blank option row in under ${LIMIT_MS} ms`, () => {
  // Review 4: classify never reaches CLAUDE_ASK_OPTION on these captures; permgrow does, through claudeAskCut.
  const screen = fs.readFileSync(path.join(SCREENS, 'question-menu-2.1.345.txt'), 'utf8');
  // It returns null here (the menu is not cut) but reads every option row first; putting the old pattern back fails this.
  // CLAUDE_ASK_OPTION's own indent: two blanks, then the highlight or a blank, then a blank.
  for (const row of ['    2. a' + B + 'word', '  ❯ 1. a' + B + 'word']) for (const back of [3, 8, 13]) {
    const long = withRow(screen, row, back);
    const t = process.hrtime.bigint();
    status.claudeAskCut(long);
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    assert.ok(ms < LIMIT_MS, `option row ${back} from the bottom: took ${ms.toFixed(0)} ms (limit ${LIMIT_MS})`);
  }
});

test('#10775: BACKGROUND_AGENT_WAIT matches exactly what the old two-run form matched', () => {
  // Built from character codes, so no line separator is written into this file as itself.
  const LS = String.fromCharCode(0x2028);
  const OLD = new RegExp('^\\s*✻\\s*Waiting\\s*for\\s*.*background\\s*agents?.*to\\s*finish(?:\\s*·[^\\n]*)?\\s*$', 'u');
  // Review 3's counterexample first: a later phrase with a line end in its blanks.
  // Compound tokens, so five reach two phrases, a line end inside the second, and the tail.
  const tokens = ['background', ' agents', 'background agents ', 'agent', ' ', '\n', '\r', LS, ' to finish', '·', 'x'];
  let n = 0;
  const walk = (s, depth) => {
    for (const head of ['✻ Waiting for', '✻Waiting for']) {
      const row = head + s;
      n += 1;
      assert.equal(status.BACKGROUND_AGENT_WAIT.test(row), OLD.test(row), JSON.stringify(row));
    }
    if (depth < 5) for (const t of tokens) walk(s + t, depth + 1);
  };
  assert.equal(OLD.test('✻ Waiting for background agents background\nagents to finish'), true, 'CONTROL: the old form matches review 3\'s row');
  for (const sep of ['\n', '\r', LS]) {
    const row = '✻ Waiting for background agents background' + sep + 'agents to finish';
    assert.equal(status.BACKGROUND_AGENT_WAIT.test(row), true, 'review 3: ' + JSON.stringify(row));
  }
  walk('', 0);
  assert.ok(n > 200000, `compared ${n} rows`);
});

test('#10775: trimEndFrame cuts exactly what /[\\s│]+$/ cut', () => {
  const samples = ['', ' ', '│', 'a', 'a │ ', ' a', 'a\t  ﻿　│\n', '│ a │', 'a│b', '│││', 'a b  ', 'é ', '😀 │'];
  const parts = ['a', ' ', '│', '\t', ' ', 'x', ' ', '😀', '​'];
  for (let i = 0; i < 3000; i += 1) {
    let s = '';
    const n = (i * 7) % 12;
    for (let k = 0; k < n; k += 1) s += parts[(i * 31 + k * 17 + (i >> 3)) % parts.length];
    samples.push(s);
  }
  for (const s of samples) assert.equal(status.trimEndFrame(s), s.replace(/[\s│]+$/, ''), JSON.stringify(s));
});
