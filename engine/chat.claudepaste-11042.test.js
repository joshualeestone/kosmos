'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11042: the idle reminder and the daily feedback request reached Claude Code agents cut in two, the second half
   shown as separately pasted text. Our pieces went unmarked, and when several reached Claude Code at once it took them as
   one paste and folded them into a "[Pasted text #N]" chip. Marked, each piece is its own paste, smaller than the size
   Claude Code folds. These tests hold who gets the marks and that no marked piece is big enough to fold; what Claude Code
   does with the marks was measured on the real one (the card). */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-claudepaste-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const feedbacknudge = require('./feedbacknudge');
const fleet = require('../test-support/fleet');
const { CHIP_MIN_CHARS } = chat._pasteForTest;
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const done = (out) => ({ ran: true, spawnFailed: false, status: 0, out: out || '', err: '' });
const CODEX_IDLE = '› Ask Codex to do anything\n\n  gpt-5.4 default · ~/proj\n';
/* The feedback request as an agent gets it, and a deliberately long notice: the card's stress case. */
const REQUEST = feedbacknudge.nudgeText();
const STRESS = Array.from({ length: 4 }, () => REQUEST).join(' ');

/* Every set-buffer and paste-buffer call of one delivery to an idle agent. (An agent with no runner recorded reaches
   deliver as runner 'claude' already, so it is not a separate case here.) */
function deliverTo(runner, text) {
  const sets = [];
  const pastes = [];
  const claude = runner === 'claude';
  const opts = { state: 'idle', command: claude ? '2.1.300' : 'node', runner, ...(runner === 'codex' ? { screen: CODEX_IDLE } : {}) };
  const board = fleet.install([fleet.agent('notebot', opts)]);
  try {
    chat.setRunner((argv) => {
      if (argv[0] === 'display-message') return done((claude ? '2.1.300' : 'node') + '\t\t0\n');   // the engine's own VERIFY_FORMAT
      if (argv[0] === 'set-buffer') sets.push(argv[argv.length - 1]);
      if (argv[0] === 'paste-buffer') pastes.push(argv);
      if (argv[0] === 'capture-pane' && runner === 'codex') return done(CODEX_IDLE);
      return done();
    });
    chat.setPauser(() => {});
    chat.setDryRun(false);
    const verdict = chat.deliver('notebot', text, board.agents);
    return { sets, pastes, verdict };
  } finally { chat.resetForTests(); board.restore(); }
}

test('#11042: the feedback request is long enough to go in several pieces (the case this card is about)', () => {
  assert.ok(Buffer.byteLength(REQUEST) > 2 * chat.PASTE_CHUNK_BYTES, 'the request is ' + Buffer.byteLength(REQUEST) + ' bytes');
});

test('#11042: a Claude Code agent gets every piece of a long notice marked as a paste', () => {
  /* A line just over one piece (two pieces) is the smallest that gets marks. */
  const TWO = 'x'.repeat(chat.PASTE_CHUNK_BYTES - 10) + ' ' + 'y'.repeat(30);
  for (const text of [TWO, REQUEST, STRESS]) {
    const { pastes, verdict } = deliverTo('claude', text);
    const label = text.length + ' characters: ';
    assert.equal(verdict.state, chat.DELIVERY.PLACED, label + JSON.stringify(verdict));
    assert.ok(pastes.length >= 2, label + 'the notice did not go in pieces');
    assert.deepEqual(pastes.filter((c) => !c.includes('-p')), [], label + 'a piece went without the marks');
  }
});

test('#11042: no marked piece is big enough for Claude Code to fold, and the pieces join back to the notice', () => {
  /* The control: the smallest size Claude Code is known to fold must be above a piece, or the marks protect nothing. */
  /* Bytes against characters on purpose: a piece never has more characters than bytes, so under the byte cap is under the
     character threshold too. */
  assert.ok(chat.PASTE_CHUNK_BYTES < CHIP_MIN_CHARS, chat.PASTE_CHUNK_BYTES + ' vs ' + CHIP_MIN_CHARS);
  for (const text of [REQUEST, STRESS]) {
    const { sets } = deliverTo('claude', text);
    /* A piece that ends in a semicolon is written escaped (bufferArg, kosmos#10395); tmux stores it unescaped. */
    const stored = sets.map((p) => (p.endsWith('\\;') ? p.slice(0, -2) + ';' : p));
    for (const piece of stored) assert.ok(Buffer.byteLength(piece) <= chat.PASTE_CHUNK_BYTES, 'a piece of ' + Buffer.byteLength(piece) + ' bytes');
    assert.equal(stored.join(''), chat.cleanMessage(text));
  }
});

test('#11042: a short line still goes to Claude Code as one unmarked piece, and Codex still gets no marks', () => {
  const short = deliverTo('claude', 'please read the two files');
  assert.equal(short.verdict.state, chat.DELIVERY.PLACED, JSON.stringify(short.verdict));
  assert.equal(short.pastes.length, 1);
  assert.equal(short.pastes[0].includes('-p'), false);
  const codex = deliverTo('codex', REQUEST);
  assert.ok(codex.pastes.length >= 2, 'the notice did not go to Codex in pieces: ' + JSON.stringify(codex.verdict));
  assert.equal(codex.pastes.some((c) => c.includes('-p')), false, 'Codex was sent marks it was never measured with');
});

/* The composer's count of our pieces (a fold of one several-lines chip per piece, kosmos#8333) follows the cut the paste
   used. Marked pieces are cut by chunkMarked, which can give a different count from chunkUtf8 for the same line. */
test('#11042: a fold of one chip per marked piece is still read as ours when the two cuts count differently', () => {
  const { chunkMarked } = chat._pasteForTest;
  const words = ['alpha', '/tmp/x', '~/notes', './run.sh', 'C:/x', 'a-much-longer-word-here', 'b', '"q"'];
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;   // fixed seed: the same lines every run
  let wire = '';
  for (let t = 0; t < 2000 && !wire; t += 1) {
    const len = 300 + Math.floor(rnd() * 3000);
    let w = '';
    while (w.length < len) w += words[Math.floor(rnd() * words.length)] + ' ';
    w = w.trim();
    if (chunkUtf8Count(w) !== chunkMarked(w, chat.PASTE_CHUNK_BYTES).length) wire = w;
  }
  assert.ok(wire, 'no line found whose two cuts count differently, so this test would prove nothing');
  const n = chunkMarked(wire, chat.PASTE_CHUNK_BYTES).length;
  const box = Array.from({ length: n }, (_, i) => `[Pasted text #${i + 3} +2 lines]`).join('');
  assert.equal(chat.composerHolds(box, wire, true), 'ours', n + ' marked pieces vs ' + chunkUtf8Count(wire) + ' plain');
  /* The control: a chip count that matches neither cut is not ours. */
  const extra = box + `[Pasted text #${n + 3} +2 lines]`;
  assert.equal(chat.composerHolds(extra, wire, true), 'other');
});
function chunkUtf8Count(w) { return chat.chunkUtf8(w, chat.PASTE_CHUNK_BYTES).length; }

/* multiLineFoldOfOurs counts our pieces as a Claude Code line is pasted, because the composer is read only for Claude
   Code panes. If another runner's composer is ever read, it must be marked as Claude Code is, or that count is wrong. */
test('#11042: every runner whose composer is read is marked the way Claude Code is', () => {
  const { pasteMarked, composerReadable } = chat._pasteForTest;
  const runners = ['claude', '', 'codex', 'gemini', 'grok', 'antigravity', 'muse', 'qwen'];
  const read = runners.filter((r) => composerReadable({ runner: r }));
  assert.ok(read.includes('claude'), 'the control: Claude Code\'s composer is read');
  for (const r of read) assert.equal(pasteMarked({ runner: r }), pasteMarked({ runner: 'claude' }), r);
});

/* Claude Code turns a paste made only of image paths into attachments (measured on 2.1.346), so a Claude line is cut as
   Gemini's is: no piece after the first starts with a path, and so no piece is only paths. */
test('#11042: a line full of paths reaches Claude Code in pieces none of which, after the first, starts with a path', () => {
  const { chunkMarked } = chat._pasteForTest;
  const line = 'please look at ' + Array.from({ length: 30 }, (_, i) => `/Users/someone/project/src/file${i}.png`).join(' ') + ' and report back';
  const { sets } = deliverTo('claude', line);
  const stored = sets.map((p) => (p.endsWith('\\;') ? p.slice(0, -2) + ';' : p));
  assert.deepEqual(stored, chunkMarked(chat.cleanMessage(line), chat.PASTE_CHUNK_BYTES));
  const startsWithPath = stored.slice(1).filter((p) => /^\s*(?:["'\\/~.]|[A-Za-z]:)/.test(p));
  assert.deepEqual(startsWithPath, [], 'a piece starts with a path');
  /* The control: the plain cut of the same line does start a piece with a path, so this line can tell the two apart. */
  assert.ok(chat.chunkUtf8(chat.cleanMessage(line), chat.PASTE_CHUNK_BYTES).slice(1).some((p) => /^\s*\//.test(p)));
});

/* Claude Code turns a marked piece whose every word looks like a path into attachments, and chunkMarked cannot move the
   line's own start, so a line whose first piece is only paths goes to Claude Code unmarked, as before (measured on
   2.1.346). Gemini keeps its marks (kosmos#10813). */
test('#11042: a line that starts with only paths goes to Claude Code unmarked; the same line to Gemini stays marked', () => {
  const paths = Array.from({ length: 12 }, (_, i) => `/Users/someone/pictures/holiday/picture-number-${i}.png`).join(' ');
  const claude = deliverTo('claude', paths);
  assert.ok(claude.pastes.length >= 2, 'the line goes in pieces');
  assert.equal(claude.pastes.some((p) => p.includes('-p')), false, 'a piece made only of paths was marked');
  const gemini = deliverTo('gemini', paths);
  assert.ok(gemini.pastes.every((p) => p.includes('-p')), 'Gemini lost its marks');
  /* The control: one word before the paths, and the line is marked again. */
  const worded = deliverTo('claude', 'see ' + paths);
  assert.ok(worded.pastes.every((p) => p.includes('-p')));
  /* The composer counts our pieces the same way it was pasted. */
  const { marksFor } = chat._pasteForTest;
  assert.equal(marksFor({ runner: 'claude' }, paths), false);
  assert.equal(marksFor({ runner: 'claude' }, 'see ' + paths), true);
});
