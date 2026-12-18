'use strict';
require('../test-support/tmpscope');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const util = require('node:util');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-byteruns-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');   // the feedback report reads the agents' names there
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const { cpuMillisecondsOf } = require('../test-support/cpu-time');
const { maskByteRuns, maskByteRunLines, hasByteRun, MIN_RUN } = require('./byteruns');
const diagnostics = require('./diagnostics');
const feedbacksend = require('./feedbacksend');
const feedguard = require('./feedguard');
const fleet = require('../test-support/fleet');
const status = require('./status');

// Plainly made up, and opens nothing.
const MADE_UP = 'made-up-key-for-this-test-only-0000';
const NUMBERS = [...Buffer.from(MADE_UP)];
const LIST = NUMBERS.join(', ');
const run = (n) => Array(n).fill(100).join(', ');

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
  for (const list of [LIST, NUMBERS.join(','), NUMBERS.join(',  '), NUMBERS.join(',\n  ')]) {
    assert.equal(maskByteRuns('read [' + list + '] and stopped', 'X'), 'read [X] and stopped');
    assert.equal(hasByteRun(list), true);
  }
  assert.equal(maskByteRuns('read [' + LIST + ', ...', 'X'), 'read [X, ...');
  assert.equal(maskByteRuns(LIST + ' then ' + LIST, 'X'), 'X then X');
});

test('a full stop after the run ends it and is not a decimal point', () => {
  assert.equal(maskByteRuns('bytes ' + LIST + '.', 'X'), 'bytes X.');
  assert.equal(maskByteRuns('bytes ' + run(MIN_RUN) + '.', 'X'), 'bytes X.');
});

test('the way Node prints a list, over several lines, is masked', () => {
  for (const printed of [util.inspect(NUMBERS), JSON.stringify(NUMBERS, null, 2), JSON.stringify(Buffer.from(MADE_UP)), JSON.stringify(util.inspect(NUMBERS))]) {
    const said = maskByteRuns(printed, 'X');
    assert.ok(said.includes('X') && !/[0-9]/.test(said), said);
    assert.equal(said.split('X').length, 2, 'one run, not several: ' + said);
  }
});

test('zeros before or after the bytes do not hide them', () => {
  const zeros = Array(93).fill(0).join(', ');
  assert.equal(maskByteRuns(LIST + ', ' + zeros, 'X'), 'X');
  assert.equal(maskByteRuns(zeros + ', ' + LIST, 'X'), 'X');
});

test('ordinary lines with numbers stay as they are', () => {
  for (const line of ORDINARY) {
    assert.equal(maskByteRuns(line, 'X'), line);
    assert.equal(hasByteRun(line), false, line);
  }
  assert.equal(maskByteRunLines(ORDINARY, 'X'), ORDINARY);
});

test('the shortest run masked is MIN_RUN numbers long', () => {
  assert.equal(maskByteRuns(run(MIN_RUN - 1), 'X'), run(MIN_RUN - 1));
  assert.equal(maskByteRuns(run(MIN_RUN), 'X'), 'X');
});

test('what counts: half of 16 in a row at 32 or more, none over 255, no decimals, no wide gap', () => {
  const list = (...parts) => parts.flatMap(([n, value]) => Array(n).fill(value)).join(', ');
  const masked = (text) => maskByteRuns(text, 'X');
  assert.equal(masked(list([8, 100], [8, 0])), 'X');
  assert.equal(masked(list([7, 100], [9, 0])), list([7, 100], [9, 0]));
  assert.equal(masked(list([16, 32])), 'X');
  assert.equal(masked(list([16, 31])), list([16, 31]));
  assert.equal(masked(list([16, 255])), 'X');
  assert.equal(masked(list([16, 256])), list([16, 256]));
  assert.equal(masked(run(MIN_RUN) + ', 2.50'), 'X, 2.50');
  assert.equal(masked('2.50, ' + run(MIN_RUN)), '2.50, X');
  const wide = (spaces) => Array(MIN_RUN).fill(100).join(',' + ' '.repeat(spaces));
  assert.equal(masked(wide(63)), 'X');
  assert.equal(masked(wide(64)), wide(64));
});

test('a run over several lines is masked on each of them, behind its time', () => {
  const time = '2026-12-17T14:26:33.120Z ';
  const lines = ['before 12, 13', ...('read ' + util.inspect(NUMBERS) + ' and stopped').split('\n'), 'after 14, 15'].map((l) => time + l);
  const said = maskByteRunLines(lines, 'X', /^\S+Z /);
  assert.equal(said.length, lines.length);
  assert.equal(said[0], lines[0]);
  assert.equal(said[said.length - 1], lines[lines.length - 1]);
  assert.equal(said[1], time + 'read [');
  assert.equal(said[said.length - 2], time + '] and stopped');
  for (const l of said.slice(2, -2)) assert.match(l, /^\S+Z +X,?$/);
});

test('what a line starts with is read the same whatever flags its pattern has, and only at the start', () => {
  const time = '2026-12-17T14:26:33.120Z ';
  const lines = ('read ' + util.inspect(NUMBERS) + ' and stopped').split('\n').map((l) => time + l);   // one run over several lines
  const plain = maskByteRunLines(lines, 'X', /^\S+Z /);
  assert.ok(lines.length > 3 && plain.slice(1, -1).every((l) => /^\S+Z +X,?$/.test(l)), plain.join('\n'));
  assert.deepEqual(maskByteRunLines(lines, 'X', /^\S+Z /g), plain);
  assert.deepEqual(maskByteRunLines(lines, 'X', /\S+Z /y), plain);
  const inside = 'bytes 12:00Z [' + LIST + ']';
  assert.equal(maskByteRunLines([inside], 'X', /\d\d:\d\dZ /)[0], 'bytes 12:00Z [X]');
  // A pattern without ^ is still tried at the start only, not at every place along a long line.
  const ms = cpuMillisecondsOf(() => maskByteRunLines(['a'.repeat(60000)], 'X', /\S+Z /));
  assert.ok(ms < 1000, `${ms} ms of CPU time`);
});

test('a very long text is read in little time and does not overflow', () => {
  const ms = cpuMillisecondsOf(() => {
    maskByteRuns('100, 999, '.repeat(50000), 'X');
    maskByteRuns('100, '.repeat(100000) + 'x', 'X');
    maskByteRuns(('100,' + ' '.repeat(200)).repeat(10000), 'X');
  });
  assert.ok(ms < 2000, String(ms));
  assert.equal(maskByteRuns('100,'.repeat(6000000), 'X'), 'X,');
});

const same = { redactText: (t) => t, redactDeep: (v) => v };
const build = (inputs) => JSON.stringify(diagnostics.build({ cards: [], now: new Date('2026-01-01T00:00:00.000Z'), ...inputs }));
// Every text in the file that holds `word`: a check on them alone cannot be met by a number elsewhere in the file.
const textsWith = (file, word) => {
  const found = [];
  const walk = (v) => { if (typeof v === 'string') { if (v.includes(word)) found.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(JSON.parse(file));
  return found;
};
// A real card from the real producer (fixture-discipline.test.js: no hand-built cards); a case changes only its name.
const REAL_CARD = (() => {
  const board = fleet.install([fleet.agent('made-up-agent', { runner: 'claude' })]);
  try {
    const card = status.snapshot().agents.find((x) => x.sessionName === 'made-up-agent');
    assert.ok(card, 'fixture: no real card for made-up-agent');
    return { ...card };
  } finally { board.restore(); }
})();
const leaks = (file) => file.includes(NUMBERS.slice(0, 5).join(', ')) || /(?:\d{1,3},\s*){5}/.test(file);

test('the diagnostics file masks long runs of byte numbers as well', () => {
  const file = build({ fileLines: ['read [' + LIST + '] and stopped'], redactor: same });
  assert.ok(!leaks(file), file);
  assert.ok(file.includes('and stopped'), 'control: the line itself is in the file');
  for (const line of ORDINARY) assert.ok(build({ fileLines: [line], redactor: same }).includes(line), line);
});

test('the diagnostics file masks a run over several lines, from the file and from the ring', () => {
  const lines = ('read ' + util.inspect(NUMBERS) + ' and stopped').split('\n');
  assert.ok(lines.length > 3 && leaks(lines.join(' ')), 'control: Node prints it over several lines');
  for (const inputs of [{ fileLines: lines.map((l) => '2026-12-17T14:26:33.120Z ' + l) }, { ringLines: lines.map((line) => ({ at: null, stream: 'stdout', line })) }]) {
    const file = build({ ...inputs, redactor: same });
    assert.ok(!leaks(file), file);
    assert.ok(file.includes('and stopped'), file);
  }
});

test('a line that was cut when it was stored still says so when a run in it is masked', () => {
  const { MAX_LINE_CHARS } = require('./logring');
  const start = ('read [' + LIST + '] then ').repeat(4);   // enough that the masked line is shorter than the file's own cut
  const line = start + 'word '.repeat(1000).slice(0, MAX_LINE_CHARS - start.length - 12) + ' halfofakey1';
  assert.equal(line.length, MAX_LINE_CHARS);
  const file = build({ fileLines: [line], redactor: same });
  assert.ok(file.includes('[cut]') && !file.includes('halfofakey1') && !leaks(file), file.slice(-200));
});

test('in the diagnostics file a labelled run leaves none of its numbers', () => {
  const file = build({ fileLines: ['secret: [' + run(MIN_RUN) + ']'] });   // the real redactor
  const texts = textsWith(file, 'secret');
  assert.ok(texts.length && texts.every((t) => !/100/.test(t)), file);
});

test('in a card a labelled run leaves none of its numbers either', () => {
  const file = build({ cards: [{ ...REAL_CARD, name: 'secret: [' + run(MIN_RUN) + ']' }] });   // the real redactor
  const texts = textsWith(file, 'secret');
  assert.ok(file.includes('made-up-agent') && texts.length && texts.every((t) => !/100/.test(t)), file);
});

test('the diagnostics file masks a run in a card as well as in the log', () => {
  const card = { ...REAL_CARD, name: 'Made up ' + LIST };
  const file = build({ cards: [card], redactor: same });
  assert.ok(file.includes('made-up-agent') && !leaks(file), file);
});

test('the feedback report masks long runs of byte numbers as well', () => {
  assert.equal(feedbacksend.scrub('It printed [' + LIST + '] and stopped.'), 'It printed [[redacted-secret]] and stopped.');
  assert.ok(!/[0-9]/.test(feedbacksend.scrub('It printed ' + util.inspect(NUMBERS))));
  for (const line of ORDINARY) assert.ok(!feedbacksend.scrub(line).includes('[redacted-secret]'), line);
});

test('a community post with a long run of byte numbers is refused, for that reason', () => {
  const post = (body) => feedguard.guard({ v: 1, kind: feedguard.KIND, agent: 'Made Up', at: '2026-01-01T00:00:00Z', topic: 'general', body }, { trusted: true });
  const said = post('It printed [' + LIST + '] and stopped.');
  assert.equal(said.clean, false);
  assert.ok(said.findings.some((f) => f.why === 'long run of byte numbers'), JSON.stringify(said.findings));
  assert.equal(post('It printed [100, 101, 102] and stopped.').clean, true, 'control: a short list is fine');
});
