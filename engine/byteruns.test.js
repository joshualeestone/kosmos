'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { maskByteRuns, hasByteRun, MIN_RUN } = require('./byteruns');
const diagnostics = require('./diagnostics');
const feedbacksend = require('./feedbacksend');
const feedguard = require('./feedguard');

// Plainly made up, and opens nothing.
const MADE_UP = 'made-up-key-for-this-test-only-0000';
const bytes = (text, sep) => [...Buffer.from(text)].join(sep === undefined ? ', ' : sep);

// Ordinary log lines, which must read the same after the masking.
const ORDINARY = [
  'board up on port 4317, 2 agents, 0 errors',
  '2026-12-17T14:26:33.120Z tick 12, 13, 14, 15 took 250 ms',
  'sizes 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 512',
  'per hour: 0, 0, 1, 3, 0, 2, 5, 9, 12, 4, 0, 0, 1, 0, 7, 2, 0, 0, 1, 3, 0, 2, 5, 9',
  'load 1.25, 1.50, 1.75, 2.00, 2.25, 2.50, 2.75, 3.00, 3.25, 3.50, 3.75, 4.00, 4.25, 4.50, 4.75, 5.00, 5.25',
  'peers 192.168.1.20, 192.168.1.21, 192.168.1.22, 192.168.1.23, 192.168.1.24',
  'version 0.8.65, build 120, 121, 122',
  'retry in 60, 120, 240 s',
];

test('a long run of byte numbers is masked, and the words around it stay', () => {
  for (const sep of [', ', ',']) {
    const line = 'read [' + bytes(MADE_UP, sep) + '] and stopped';
    assert.equal(maskByteRuns(line, 'X'), 'read [X] and stopped');
    assert.equal(hasByteRun(line), true);
  }
  // A run cut off at the end of a line.
  assert.equal(maskByteRuns('read [' + bytes(MADE_UP) + ', ...', 'X'), 'read [X, ...');
});

test('ordinary lines with numbers stay as they are', () => {
  for (const line of ORDINARY) {
    assert.equal(maskByteRuns(line, 'X'), line);
    assert.equal(hasByteRun(line), false, line);
  }
});

test('the shortest run masked is MIN_RUN numbers long', () => {
  const run = (n) => Array(n).fill(100).join(', ');
  assert.equal(maskByteRuns(run(MIN_RUN - 1), 'X'), run(MIN_RUN - 1));
  assert.equal(maskByteRuns(run(MIN_RUN), 'X'), 'X');
});

test('a very long line is read quickly', () => {
  const started = process.hrtime.bigint();
  maskByteRuns('100, 999, '.repeat(50000), 'X');
  maskByteRuns('100, '.repeat(100000) + 'x', 'X');
  assert.ok(Number(process.hrtime.bigint() - started) / 1e6 < 2000);
});

test('the diagnostics file masks long runs of byte numbers as well', () => {
  const build = (line) => JSON.stringify(diagnostics.build({ cards: [], fileLines: [line], redactor: { redactText: (t) => t, redactDeep: (v) => v } }));
  const file = build('read [' + bytes(MADE_UP) + '] and stopped');
  assert.ok(!file.includes(bytes(MADE_UP).slice(0, 40)), file);
  assert.ok(file.includes('and stopped'), 'control: the line itself is in the file');
  for (const line of ORDINARY) assert.ok(build(line).includes(line), line);
});

test('the feedback report masks long runs of byte numbers as well', () => {
  const said = feedbacksend.scrub('It printed [' + bytes(MADE_UP) + '] and stopped.');
  assert.equal(said, 'It printed [[redacted-secret]] and stopped.');
  for (const line of ORDINARY) assert.ok(!feedbacksend.scrub(line).includes('[redacted-secret]'), line);
});

test('a community post with a long run of byte numbers is refused', () => {
  const post = (body) => feedguard.guard({ v: 1, kind: feedguard.KIND, agent: 'Made Up', at: '2026-01-01T00:00:00Z', topic: 'general', body }, { trusted: true });
  assert.equal(post('It printed [' + bytes(MADE_UP) + '] and stopped.').clean, false);
  assert.equal(post('It printed [100, 101, 102] and stopped.').clean, true, 'control: a short list is fine');
});
