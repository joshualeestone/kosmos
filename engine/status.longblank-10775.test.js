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

function withLongRow(screen) {
  const lines = screen.split('\n');
  const at = Math.max(0, lines.length - 12);
  return lines.slice(0, at).concat(['│ a' + ' '.repeat(RUN) + 'word │'], lines.slice(at)).join('\n');
}

for (const [file, want] of [['question-menu-yes-no-2.1.345.txt', 'needs_you'], ['signin-not-logged-in-2.1.332.txt', 'idle']]) {
  test(`#10775: ${file} with a ${RUN}-blank row reads in under ${LIMIT_MS} ms, as the same state`, () => {
    const screen = fs.readFileSync(path.join(SCREENS, file), 'utf8');
    assert.equal(status.classify(PANE, screen).state, want, 'CONTROL: the capture reads as this without the long row');
    const long = withLongRow(screen);
    const t = process.hrtime.bigint();
    const got = status.classify(PANE, long);
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    assert.ok(ms < LIMIT_MS, `reading took ${ms.toFixed(0)} ms (limit ${LIMIT_MS})`);
    assert.equal(got.state, want);
  });
}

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
