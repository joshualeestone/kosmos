'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9945 slice 2, the printed half: a built row the board says has new input since its latest mark
 * (`builtInputAt`) says so on every task list an agent prints, in fixed words and with no time:
 *   - the compact list (`kosmos task list <project> --built`) and the across lists (`--all --built`, `--mine --built`):
 *     "  (new input since built)" after the row's other built words (engine/tasklist.js inputWords);
 *   - the long list (both CLIs: install/kosmos's inline program, and tools/windows/kosmos-cli.js taskList):
 *     "[new input since built] " straight after the "[built ...]" tag, before "[project paused]" and the title.
 * A row with no such field (no new input, or a board from before it), a time that is no date, a row with no mark and a
 * closed row print byte for byte as they did. The open group never prints it; the blocked group does on a held row
 * that carries a mark (a task both held and marked built is listed there).
 *
 * The board's half (which lists carry the field) is in server.tasks-builtinput-9945.test.js. That a title cannot print
 * these words as a mark of its own is cli.task-listmarks-render-9203.test.js (its fixtures set the field).
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-list-builtinput-9945.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-list-builtinput-9945-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const tasklist = require('./engine/tasklist');
const cli = require('./tools/windows/kosmos-cli');

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const BUILT = '2026-11-20T10:00:00.000Z';
const INPUT = '2026-11-22T10:00:00.000Z';
const NOW = Date.parse('2026-11-27T12:00:00.000Z');
const WORDS = 'new input since built';
const base = (n, title, f) => ({ number: n, sentence: title, projectId: 'p', whoNames: ['otto'], lastActivityAt: INPUT, ...f });
/* One row per case. Titles carry no mark word, so no printer quotes them. */
const LIT = base(1, 'Price sheet', { builtAt: BUILT, builtBy: 'otto', builtWaitingOn: 'review', builtInputAt: INPUT });
const IDLE = base(2, 'Cover page', { builtAt: BUILT, builtBy: 'otto', builtWaitingOn: 'review' });
const NO_DATE = base(3, 'Back page', { builtAt: BUILT, builtInputAt: 'soon' });
const NOT_TEXT = base(4, 'Index page', { builtAt: BUILT, builtInputAt: 1763805600000 });
const UNMARKED = base(5, 'Spine text', { builtInputAt: INPUT });
const CLOSED = base(6, 'Old draft', { isClosed: true, builtAt: BUILT, builtInputAt: INPUT });
const PAUSED = base(7, 'Flyer text', { builtAt: BUILT, builtInputAt: INPUT, projectPaused: true });
const HELD = base(8, 'Poster text', { builtAt: BUILT, builtInputAt: INPUT, onHold: true });
const ROWS = [LIT, IDLE, NO_DATE, NOT_TEXT, UNMARKED, CLOSED, PAUSED, HELD];
const without = (x) => { const y = { ...x }; delete y.builtInputAt; return y; };
const rowFor = (lines, x) => {
  const hit = lines.filter((l) => l.includes(x.sentence));
  assert.equal(hit.length, 1, 'expected one line for "' + x.sentence + '": ' + JSON.stringify(lines));
  return hit[0];
};
const count = (text) => text.split(WORDS).length - 1;

async function windowsLines(rows) {
  const out = [];
  const ctx = {
    call: async () => ({ reached: true, json: { tasks: rows, count: rows.length } }),
    refusedBy: () => null, unreachable: () => 1, out: (s) => out.push(s), err: (s) => out.push(s),
  };
  assert.equal(await cli.taskList(ctx, ['p', '--all']), 0, out.join('\n'));   // kosmos#11181: --all, so the closed row is listed as the Mac program lists it
  return out;
}
/* install/kosmos's long list is one inline node program (its only `KOSMOS_MARKWORDS=` line), lifted out and fed the
   JSON the board sends, as cli.task-listmarks-render-9203.test.js runs it. */
const KOSMOS_SRC = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8');
function macLines(rows) {
  const m = KOSMOS_SRC.match(/KOSMOS_MARKWORDS="\$\(kosmos_engine_module markwords\)\.js" KOSMOS_TASKLIST="\$\(kosmos_engine_module tasklist\)\.js" "\$NODE" -e '([^']*)'/);
  assert.ok(m, 'install/kosmos long task list program not found: the test can no longer reach that printer');
  assert.match(m[1], /console\.log\("\["\+/, 'the program found is not the long task list');
  return execFileSync(process.execPath, ['-e', m[1]], {
    input: JSON.stringify({ tasks: rows }),
    env: { ...process.env, KOSMOS_MARKWORDS: path.join(__dirname, 'engine', 'markwords.js'), KOSMOS_TASKLIST: path.join(__dirname, 'engine', 'tasklist.js') },
    encoding: 'utf8',
  }).split('\n');
}

test('inputWords: the fixed words for a marked row with a time that is a date, nothing otherwise', () => {
  assert.equal(tasklist.inputWords(LIT), '  (' + WORDS + ')');
  for (const x of [IDLE, NO_DATE, NOT_TEXT, UNMARKED, null, undefined, {}]) assert.equal(tasklist.inputWords(x), '', JSON.stringify(x));
  assert.equal(tasklist.inputWords({ builtAt: '', builtInputAt: INPUT }), '', 'an empty mark time is no mark');
  assert.equal(tasklist.inputWords({ ...LIT, builtForCaller: false }), '', 'review 2: a mark that does not cover the caller says nothing');
  assert.equal(tasklist.inputWords(LIT, 'built'), '  (' + WORDS + ')');
  assert.equal(tasklist.inputWords(LIT, 'held'), '  (marked built, ' + WORDS + ')', 'review 3');
  assert.equal(tasklist.inputWords({ ...LIT, builtForCaller: true }), '  (' + WORDS + ')', 'CONTROL: one that does, says it');
});

test('the compact built list says it last on the lit row, and prints every other row as without the field', () => {
  const rows = [LIT, IDLE, NO_DATE, NOT_TEXT, PAUSED];
  const lines = tasklist.compactLines({ tasks: rows, count: rows.length, listState: 'built' }, 'built', 'p').lines;
  const plain = tasklist.compactLines({ tasks: rows.map(without), count: rows.length, listState: 'built' }, 'built', 'p').lines;
  assert.equal(rowFor(lines, LIT), rowFor(plain, LIT) + '  (' + WORDS + ')', 'the lit row is not its plain row plus the words');
  assert.equal(rowFor(lines, PAUSED), rowFor(plain, PAUSED) + '  (' + WORDS + ')');
  for (const x of [IDLE, NO_DATE, NOT_TEXT]) assert.equal(rowFor(lines, x), rowFor(plain, x), 'a row with no readable time changed: ' + x.sentence);
  assert.equal(count(lines.join('\n')), 2, lines.join('\n'));
  assert.equal(lines[lines.length - 1], plain[plain.length - 1], 'the count line changed');
});

test('the open compact group never prints it; the blocked group says it on a held row that carries a mark (review 1)', () => {
  const open = tasklist.compactLines({ tasks: ROWS, count: ROWS.length, listState: 'open' }, 'open', 'p').lines;
  assert.equal(count(open.join('\n')), 0, open.join('\n'));
  const heldPlain = base(9, 'Banner text', { onHold: true, builtInputAt: INPUT });   // held, never marked built
  const rows = [HELD, heldPlain, base(10, 'Label text', { onHold: true, builtAt: BUILT })];
  const lines = tasklist.compactLines({ tasks: rows, count: rows.length, listState: 'held' }, 'blocked', 'p').lines;
  const plain = tasklist.compactLines({ tasks: rows.map(without), count: rows.length, listState: 'held' }, 'blocked', 'p').lines;
  assert.equal(rowFor(lines, HELD), rowFor(plain, HELD) + '  (marked built, ' + WORDS + ')', 'review 3: a held row says the mark too');
  assert.equal(count(lines.join('\n')), 1, lines.join('\n'));
  const across = tasklist.acrossLines({ tasks: rows, listState: 'held', all: true }, 'blocked', { now: NOW, project: '' }).lines;
  assert.equal(count(across.join('\n')), 1, across.join('\n'));
  assert.match(rowFor(across, HELD), /\(marked built, new input since built\)$/);
});

test('the across lists (--all, --mine) say it on a built row only, after whether the person saw it', () => {
  for (const [what, opts, extra] of [['--all', { project: '' }, { all: true }], ['--mine', { project: 'p', mine: true }, { mine: true }]]) {
    const seenRows = [LIT, IDLE].map((x) => ({ ...x, seenByPerson: null }));
    const body = (rows) => ({ tasks: rows, listState: 'built', all: false, mine: false, ...extra });
    const lines = tasklist.acrossLines(body(seenRows), 'built', { now: NOW, ...opts }).lines;
    const plain = tasklist.acrossLines(body(seenRows.map(without)), 'built', { now: NOW, ...opts }).lines;
    assert.equal(rowFor(lines, LIT), rowFor(plain, LIT) + '  (' + WORDS + ')', what);
    assert.match(rowFor(lines, LIT), /\(not seen by the person since built\) {2}\(new input since built\)$/, what + ': not after the seen words');
    assert.equal(rowFor(lines, IDLE), rowFor(plain, IDLE), what + ': the idle row changed');
    const open = tasklist.acrossLines({ ...body(ROWS), listState: 'open' }, 'open', { now: NOW, ...opts }).lines;
    assert.equal(count(open.join('\n')), 0, what + ' --open: ' + open.join('\n'));
  }
});

for (const [name, printer] of [['Windows', windowsLines], ['Mac', async (rows) => macLines(rows)]]) {
  test('the ' + name + ' long list puts the mark straight after the built tag, and only on a marked open row with a readable time', async () => {
    const lines = await printer(ROWS);
    const plain = await printer(ROWS.map(without));
    // The tag says since when in this computer's time (kosmos#9347), so it is taken from builtTag, not typed here.
    const [lit, paused, held] = [LIT, PAUSED, HELD].map((x) => tasklist.builtTag(x));
    assert.match(lit, /^\[built, waiting on a review, since \d{4}-\d\d-\d\d \d\d:\d\d\] $/, 'CONTROL: the tag itself');
    assert.equal(rowFor(lines, LIT), '[1] ' + lit + '[' + WORDS + '] Price sheet (otto)');
    assert.equal(rowFor(plain, LIT), '[1] ' + lit + 'Price sheet (otto)', 'CONTROL: the same row without the field');
    assert.equal(rowFor(lines, PAUSED), '[7] ' + paused + '[' + WORDS + '] [project paused] Flyer text (otto)');
    assert.equal(rowFor(lines, HELD), '[8] [on hold] ' + held + '[' + WORDS + '] Poster text (otto)');
    for (const x of [IDLE, NO_DATE, NOT_TEXT, UNMARKED, CLOSED]) assert.equal(rowFor(lines, x), rowFor(plain, x), 'a row that must not say it changed: ' + x.sentence);
    assert.equal(count(lines.join('\n')), 3, lines.join('\n'));
    // review 2: a mark that does not cover the caller (kosmos#9177) prints no new-input mark.
    const notMine = await printer([{ ...LIT, builtForCaller: false }]);
    assert.equal(count(notMine.join('\n')), 0, notMine.join('\n'));
  });
}

test('both long lists print the same rows for the same answer', async () => {
  const mac = macLines(ROWS).filter((l) => l !== '');
  const win = (await windowsLines(ROWS)).filter((l) => l !== '');
  assert.deepEqual(ROWS.map((x) => rowFor(win, x)), ROWS.map((x) => rowFor(mac, x)));
});
