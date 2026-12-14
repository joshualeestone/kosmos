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
  for (const text of [REQUEST, STRESS]) {
    const { pastes, verdict } = deliverTo('claude', text);
    const label = text.length + ' characters: ';
    assert.equal(verdict.state, chat.DELIVERY.PLACED, label + JSON.stringify(verdict));
    assert.ok(pastes.length >= 2, label + 'the notice did not go in pieces');
    assert.deepEqual(pastes.filter((c) => !c.includes('-p')), [], label + 'a piece went without the marks');
  }
});

test('#11042: no marked piece is big enough for Claude Code to fold, and the pieces join back to the notice', () => {
  /* The control: the smallest size Claude Code is known to fold must be above a piece, or the marks protect nothing. */
  assert.ok(chat.PASTE_CHUNK_BYTES < CHIP_MIN_CHARS, chat.PASTE_CHUNK_BYTES + ' vs ' + CHIP_MIN_CHARS);
  for (const text of [REQUEST, STRESS]) {
    const { sets } = deliverTo('claude', text);
    for (const piece of sets) assert.ok(Buffer.byteLength(piece) <= chat.PASTE_CHUNK_BYTES, 'a piece of ' + Buffer.byteLength(piece) + ' bytes');
    /* A piece that ends in a semicolon is written escaped (bufferArg, kosmos#10395); tmux stores it unescaped. */
    assert.equal(sets.map((p) => (p.endsWith('\\;') ? p.slice(0, -2) + ';' : p)).join(''), chat.cleanMessage(text));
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
