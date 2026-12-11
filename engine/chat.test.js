'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * ⚠️ THE SANDBOX IS SET BEFORE ANY MODULE IS REQUIRED, and all three roots
 * matter. `AGENT_WORKFORCE_DATA` moves the record store off the operator's real
 * app data, `AGENT_WORKFORCE_WORKERS` moves the instruction files the fixture
 * writes off the real fleet's (an unsandboxed write there changes what a live
 * agent boots from), and `chat.resetForTests()` re-arms dry-run so nothing here
 * can reach a real tmux. This is the one module in the product that types into
 * a running agent's session: a test that escaped the seam would put fixture
 * text into somebody's live conversation.
 *
 * ⚠️ AND EVERY CARD COMES FROM `test-support/fleet`, never from an object
 * literal. The first version of this file hand-built its roster and the
 * fixture-discipline lint refused it, correctly: a hand-built card is free to
 * carry fields `snapshot()` does not emit, which is exactly how this feature's
 * neighbour shipped dead for a whole branch. Everything below is what the real
 * producers say about a fleet described to the fixture.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-chat-test-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
// This file requires ./projects, whose default folder path writes real
// directories under ~/Kosmos/Projects. Nothing here reaches that today
// (only the pure describe() is called), but the first projects.create()
// added to this suite would build folders in the operator's home -- so the
// root is sandboxed like its siblings, before the require (round 21).
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
// ⚠️ DRY RUN FROM THE FIRST REQUIRE, before any beforeEach exists. Between
// the require below and the first hook the module used to sit armed
// (DRY_RUN false, runner null) against the real machine's tmux -- latent
// rather than live, but the header's "no ordering of teardowns leaves a
// suite able to send" rested entirely on beforeEach. The spawned writer.js
// children inherit this env and boot the same way.
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
// `strict`, like 13 of this repo's 16 test files (round 37): loose
// `assert.equal(x, null)` passes when the field is undefined, i.e. when the
// producer stops emitting it at all -- the exact class the blocked/exists
// assertions in the projects suite were hardened against.
const assert = require('node:assert/strict');

const chat = require('./chat');
const status = require('./status');
const projects = require('./projects');
const fleet = require('../test-support/fleet');
const NO_CHMOD_LOCK = require('../test-support/skip-on-win32').skipOnWin32('it makes a file or folder unreadable or read-only with chmod, which Windows does not enforce');   // kosmos#8378

/**
 * Install a fleet, run the test against the REAL cards, and always put the
 * seams back. The `finally` is not tidiness: a leaked pane source makes every
 * later test in this process read a fleet it never asked for.
 */
function withFleet(specs, fn) {
  const board = fleet.install(specs);
  try {
    return fn(board);
  } finally {
    board.restore();
  }
}

/**
 * A healthy answer to the just-before-sending probe: a Claude version string,
 * no claim (the fixture's sessions carry the `-discord` suffix instead), not in
 * copy-mode. The field ORDER is the engine's own `VERIFY_FORMAT`.
 */
function okProbe() {
  return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
}

/**
 * Records every tmux call and answers however the test says.
 *
 * ⚠️ THE PROBE IS ANSWERED SEPARATELY FROM THE SCRIPT, and by default it is
 * answered as healthy. `deliver` asks the pane again immediately before typing
 * (see `verifyAtSend`), so without this every test that scripts two answers
 * would have its first one eaten by the probe and would be measuring a refusal
 * rather than the send it was written for. Tests that care about the probe pass
 * `{probe: …}` and say so.
 */
function fakeTmux(answers, opts) {
  const calls = [];
  const hasProbe = opts && Object.prototype.hasOwnProperty.call(opts, 'probe');
  const probe = hasProbe ? opts.probe : okProbe();
  // #3419: deliver() now probes the pane TWICE (verifyAtSend before the paste AND
  // again immediately before the submit Enter, to close the shell-fallback window
  // the multi-round-trip paste widens). A single static `probe` can only make BOTH
  // verifies agree, so it cannot exercise the case the second guard exists for:
  // healthy before the paste, fallen after it. `probeSeq` answers successive
  // display-message calls in order (falling back to `probe`/okProbe once drained),
  // so a test can drive the two verifies independently.
  const probeSeq = opts && Array.isArray(opts.probeSeq) ? opts.probeSeq.slice() : null;
  const fn = (args) => {
    calls.push(args);
    if (args[0] === 'display-message') {
      if (probeSeq && probeSeq.length) return probeSeq.shift();
      return probe;
    }
    /* #6249: the input-box read (capture-pane -e) before the paste and after the Enter is answered apart from the
       script too, as the probe is, and by default with a blank screen: no box to read, so the verdict is the one
       these tests were written for. engine/chat.composer-6249.test.js drives the box itself. */
    if (args[0] === 'capture-pane' && args.includes('-e')) return { ran: true, spawnFailed: false, status: 0, out: (opts && opts.box) || '', err: '' };
    // kosmos#10797: and so is the look for a question between the text and its Enter.
    const last = calls.slice(0, -1).reverse().find((c) => c[0] === 'paste-buffer' || c[0] === 'send-keys');
    if (args[0] === 'capture-pane' && last && last[0] === 'paste-buffer') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    return answers.length ? answers.shift() : { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  };
  fn.calls = calls;
  // The sends only, so a test asserting "nothing was typed" is not confused by
  // the read-only probe that precedes them.
  fn.sends = () => calls.filter((args) => args[0] === 'send-keys');
  // #3419: the body now arrives via set-buffer/paste-buffer chunks rather than a
  // send-keys keystroke stream. These helpers let a test see the paste path the
  // way `sends()` sees the Enter.
  fn.setBuffers = () => calls.filter((args) => args[0] === 'set-buffer');
  fn.pastes = () => calls.filter((args) => args[0] === 'paste-buffer');
  // The full message as tmux STORES it: each set-buffer carries one chunk as its last argv (after `--`), and tmux
  // reads a semicolon that ends an argument as its command separator: a final `\;` is stored as `;` and a final bare
  // `;` is DROPPED (kosmos#10395; measured on a real tmux in chat.semipaste-10395.test.js). This helper used to join
  // the arguments as they were, which is how two tests below could say "the semicolon arrives" while it did not.
  fn.storedChunk = (arg) => (arg.endsWith('\\;') ? arg.slice(0, -2) + ';' : arg.endsWith(';') ? arg.slice(0, -1) : arg);
  fn.pastedText = () => fn.setBuffers().map((args) => fn.storedChunk(args[args.length - 1])).join('');
  // A "was anything put into the pane?" check that spans BOTH the paste path and
  // the Enter — the #3419 successor to asserting `sends().length` alone.
  fn.typedInto = () => calls.filter((args) => args[0] === 'set-buffer' || args[0] === 'paste-buffer' || args[0] === 'send-keys');
  return fn;
}

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
function refused(err) { return { ran: true, spawnFailed: false, status: 1, out: '', err: err || 'no' }; }
/** tmux was executed and did not answer in time: it may have delivered. */
function timedOut() { return { ran: false, spawnFailed: false, status: null, out: '', err: 'timed out' }; }
/** tmux never started, so no keystroke exists. */
function neverRan() { return { ran: false, spawnFailed: true, status: null, out: '', err: 'ENOENT' }; }

/** Arm the seam with a scripted tmux, the only way this suite may "send". */
function arm(answers, opts) {
  const tmux = fakeTmux(answers, opts);
  chat.setRunner(tmux);
  chat.setDryRun(false);
  return tmux;
}

test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

/* ── what may be sent ────────────────────────────────────────────────────── */

test('a message is one line: every run of whitespace collapses, because a newline in the pane is a submit', () => {
  assert.equal(chat.cleanMessage('do the\nsecond thing\n\nplease'), 'do the second thing please');
  assert.equal(chat.cleanMessage('  padded  '), 'padded');
  assert.equal(chat.cleanMessage(null), '');
});

test('an empty message is refused, and so is one that is only whitespace', () => {
  assert.equal(chat.messageProblem(''), 'write something to send');
  assert.equal(chat.messageProblem('   \n  '), 'write something to send');
});

test('a non-string is refused, not coerced into "[object Object]"', () => {
  // What was CHECKED must be what gets TYPED: String({}) would pass every
  // later check and type a coerced artifact nobody wrote into a session.
  assert.equal(chat.messageProblem({}), 'that message is not text');
  assert.equal(chat.messageProblem(['ship it']), 'that message is not text');
  assert.equal(chat.messageProblem(42), 'that message is not text');
  // null/undefined stay on the empty-message path: "write something to send"
  // is the right sentence for an absent field, and cleanMessage(null) is ''.
  assert.equal(chat.messageProblem(null), 'write something to send');
  assert.equal(chat.messageProblem(undefined), 'write something to send');
});

test('a message longer than the cap is refused rather than truncated', () => {
  assert.match(chat.messageProblem('x'.repeat(chat.MAX_TEXT + 1)), /10000 characters or fewer/);
  assert.equal(chat.messageProblem('x'.repeat(chat.MAX_TEXT)), null);
});

test('control characters are REFUSED, not stripped: an ESC would cancel what is on the agent’s screen', () => {
  // The whitespace collapse has already dealt with tab, newline and return, so
  // what is left in this range arrived on purpose or by paste accident. ESC is
  // the one that costs something: in a TUI it is the Escape KEY, so a message
  // carrying one would dismiss the very question it was written to answer.
  assert.match(chat.messageProblem('cancel this \u001b[A and type'), /characters we will not type/);
  assert.match(chat.messageProblem('bell \u0007 here'), /characters we will not type/);
  assert.match(chat.messageProblem('delete \u007f here'), /characters we will not type/);
  // Ordinary text with punctuation, dashes and non-ASCII is fine.
  assert.equal(chat.messageProblem('ship it — the café one, not the other'), null);
});

/* ── who may be sent to ──────────────────────────────────────────────────── */

test('a roster we could not read is NOT permission: nothing is typed anywhere', () => {
  const tmux = arm([]);
  const verdict = chat.deliver('casey', 'hello', null);
  assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
  assert.match(verdict.because, /could not check which agents are running/);
  assert.equal(tmux.sends().length, 0, 'nothing may be typed on the strength of a look that failed');
});

test('a session that is not marked ours is refused: a stranger’s `tmux new -s casey` is not this agent', () => {
  withFleet([fleet.stranger('casey', { state: 'needs_you' })], (board) => {
    const tmux = arm([]);
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /cannot tell that it is this agent/);
    assert.equal(tmux.sends().length, 0);
  });
});

test('the name must match EXACTLY: a spelling that merely sanitises to a live agent is refused', () => {
  // `store.safeKey` STRIPS, so `Ca.sey` resolves to `casey` on every path that
  // goes through it. This repo has fixed that exact hole three times — the
  // profile route, `projects.tellAgent`, `remove` — and here it would type into
  // a conversation rather than edit a file.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([]);
    const verdict = chat.deliver('Ca.sey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /cannot see an agent by exactly this name/);
    assert.equal(tmux.sends().length, 0);
  });
});

test('a pane with no Claude in it is refused, because text sent to a shell is RUN', () => {
  withFleet([fleet.agent('casey', { state: 'stopped' })], (board) => {
    const tmux = arm([]);
    const verdict = chat.deliver('casey', 'rm the old build', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /run as a command instead of read/);
    assert.equal(tmux.sends().length, 0);
  });
});

test('a pane scrolled back in copy-mode is refused, and says which of the two it is', () => {
  // Copy-mode is the quiet one: the keystrokes go to copy-mode bindings and
  // never reach the composer, while tmux answers success — so without this gate
  // the screen would report a delivery that did not happen.
  withFleet([fleet.agent('casey', { state: 'needs_you', inMode: '1' })], (board) => {
    const tmux = arm([]);
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /scrolled back/);
    assert.equal(tmux.sends().length, 0);
  });
});

test('#2100: a dead codex agent (shell pane) is refused with "no Codex running", NOT "no Claude running"', () => {
  // The #2100 scenario: a codex agent whose runner never came up (sibling #2099),
  // so its pane holds a shell. isClaudeCommand is false for a shell, so
  // isAgentSession/isAgentPane are false and it hits the not-addressable branch.
  // The runner is codex, so classify routes to the codex path and (no codex
  // markers on a shell) reads UNKNOWN. Telling its owner "there is no CLAUDE
  // running" is wrong on an agent they created as OpenAI -- it must name Codex.
  // (A RUNNING codex agent fronts as `node`, reads as Claude, and stays
  // messageable -- that path is #571 and is unaffected here.)
  withFleet([fleet.agent('codexbot', { state: 'unknown', runner: 'codex', command: '-zsh' })], (board) => {
    const tmux = arm([]);
    const verdict = chat.deliver('codexbot', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /no Codex running in its window/);
    assert.doesNotMatch(verdict.because, /no Claude running/);
    // 🔑 The composer stays disabled and the send path is NOT enabled by the
    // copy fix: nothing was typed. (The send-path half is #2099 + a codex guard.)
    assert.equal(tmux.sends().length, 0);
  });
});

test('#3296: a dead gemini agent (shell pane) is refused with "no Gemini running", NOT "no Claude running"', () => {
  // The gemini analog of the #2100 codex case: a gemini agent whose runner never came
  // up holds a shell pane, so it hits the not-addressable branch. Its owner must not be
  // told "no Claude running" for an agent they created on Gemini -- it must name Gemini.
  // (A gemini shell pane classifies 'stopped', not 'unknown' like codex -- gemini's
  // classify arm is tag-based and lands with the launcher -- so the fixture asks
  // 'stopped'; either way the not-addressable "no <runner> running" refusal fires.)
  withFleet([fleet.agent('gembot', { state: 'stopped', runner: 'gemini', command: '-zsh' })], (board) => {
    const verdict = chat.deliver('gembot', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /no Gemini running in its window/);
    assert.doesNotMatch(verdict.because, /no Claude running/);
  });
});

test('#3568: a dead Antigravity agent (shell pane) is refused naming Antigravity, not Claude', () => {
  withFleet([fleet.agent('agybot', { state: 'stopped', runner: 'antigravity', command: '-zsh' })], (board) => {
    const verdict = chat.deliver('agybot', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /no Antigravity running in its window/);
    assert.doesNotMatch(verdict.because, /no Claude running/);
  });
});

test('#3939: a dead Muse agent (shell pane) is refused naming Muse Code, not Claude', () => {
  withFleet([fleet.agent('musebot', { state: 'stopped', runner: 'muse', command: '-zsh' })], (board) => {
    const verdict = chat.deliver('musebot', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /no Muse Code running in its window/);
    assert.doesNotMatch(verdict.because, /no Claude running/);
  });
});

/* #3568 round 19: an agy pane read before its runner tag lands still has runner 'antigravity' on its
   card, so chat gives it the non-Claude Enter gap and names Antigravity, not Claude. */
test('#3568: an untagged agy pane carries runner antigravity on its card', () => {
  withFleet([fleet.agent('agyuntagged', { state: 'unknown', command: 'agy' })], (board) => {
    const card = board.agents.find((a) => a.sessionName === 'agyuntagged' || a.name === 'agyuntagged');
    assert.ok(card, 'the fixture agent is not on the board');
    assert.equal(card.runner, 'antigravity');
  });
});

test('#3391: a dead grok agent (shell pane) is refused with "no Grok running", NOT "no Claude running"', () => {
  // The grok analog of the gemini/#2100 case: a grok agent whose runner never came up
  // holds a shell pane, so it hits the not-addressable branch. Its owner must not be
  // told "no Claude running" for an agent they created on Grok -- it must name Grok.
  withFleet([fleet.agent('grokbot', { state: 'stopped', runner: 'grok', command: '-zsh' })], (board) => {
    const verdict = chat.deliver('grokbot', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /no Grok running in its window/);
    assert.doesNotMatch(verdict.because, /no Claude running/);
  });
});

test('#2100 control: a stopped CLAUDE agent KEEPS the "no Claude running" line (provider-aware, not a blanket reword)', () => {
  // The discriminator: identical not-addressable branch, but runner claude vs
  // codex must produce different copy. If this returned the codex line the fix
  // would be a blanket reword; if the codex test above returned this line the
  // fix would be absent. Both must hold.
  withFleet([fleet.agent('claudebot', { state: 'stopped' })], (board) => {
    const verdict = chat.deliver('claudebot', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /no Claude running in its window/);
    assert.doesNotMatch(verdict.because, /Codex/);
  });
});

/* ── the send itself ─────────────────────────────────────────────────────── */

test('a good send PASTES the text then presses Enter, both pinned to the exact pane (#3419)', () => {
  withFleet([fleet.agent('casey', { state: 'needs_you' })], (board) => {
    const tmux = arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'have a look at the lease', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    assert.equal(verdict.because, null);
    const target = '=' + board.card('casey').target;
    // The body goes in by paste, NOT send-keys -l (which a busy pane shreds).
    // It is one short line, so exactly one chunk: one set-buffer + one
    // paste-buffer, then a SEPARATE Enter.
    const setBuffers = tmux.setBuffers();
    const pastes = tmux.pastes();
    assert.equal(setBuffers.length, 1);
    assert.equal(pastes.length, 1);
    assert.equal(tmux.pastedText(), 'have a look at the lease');
    // set-buffer ends option parsing with `--`, and paste-buffer + Enter are
    // pinned to the same exact-match target the set-buffer's paste lands in.
    assert.equal(setBuffers[0][3], '--');
    assert.deepEqual(pastes[0].slice(0, 2), ['paste-buffer', '-b']);
    assert.equal(pastes[0][pastes[0].length - 1], target);
    assert.deepEqual(pastes[0].slice(-3), ['-d', '-t', target]);
    const sends = tmux.sends();
    assert.deepEqual(sends[0], ['send-keys', '-t', target, 'Enter']);
    // The set-buffer buffer name and the paste-buffer name match (same chunk).
    assert.equal(setBuffers[0][2], pastes[0][2]);
    // And the pane was asked about itself FIRST, read-only, before any keystroke. #5743: a needs_you Claude card's
    // screen is also read first (is its question menu up?), which is read-only too.
    const firstKey = tmux.calls.findIndex((c) => c[0] === 'set-buffer' || c[0] === 'paste-buffer' || c[0] === 'send-keys');
    const before = tmux.calls.slice(0, firstKey).map((c) => c[0]);
    // Exactly: the floor's screen read (a needs_you card), then the pane check, then #6249's input-box read (a
    // capture-pane -e: is anything already in the box?), then the first keystroke.
    const named = tmux.calls.slice(0, firstKey).map((c) => (c[0] === 'capture-pane' && c.includes('-e') ? 'capture-pane -e' : c[0]));
    assert.deepEqual(named, ['capture-pane', 'display-message', 'capture-pane -e'], 'the reads before the first keystroke changed: ' + named.join(','));
    assert.deepEqual(before.slice(0, 2), ['capture-pane', 'display-message']);
  });
});

const CODEX_IDLE = `╭────────────────────────────────────────────────╮
│ >_ OpenAI Codex (v0.149.1)                     │
│                                                │
│ model:     gpt-5.6-sol   /model to change      │
│ directory: /private/tmp/…/workers/pixel        │
╰────────────────────────────────────────────────╯
› Ask Codex to do anything
  gpt-5.6-sol default · /private/tmp/somewhere`;

test('a send to a CODEX pane waits at least the codex gap between the paste and Enter (#571), because codex takes an immediate Enter as part of the paste', () => {
  // A codex pane the way the supervisor records one: runner set, the
  // process is node, and the screen is codex's own prompt (status.test.js).
  withFleet([fleet.agent('pixel', { state: 'idle', runner: 'codex', command: 'node', screen: CODEX_IDLE })], (board) => {
    /* #4589: a Codex send first reads the screen fresh; a blank read is refused as still starting, so the pane shows
       codex's prompt (the capture), then the paste and the Enter answer ok. */
    const tmux = arm([ok(CODEX_IDLE), ok(), ok()]);
    // The pause lands in the same call log as the keystrokes, so ORDER is
    // asserted, not just presence: paste, then the wait, then Enter.
    chat.setPauser((ms) => { tmux.calls.push(['<pause>', ms]); });
    const verdict = chat.deliver('pixel', 'answer with: direct works', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    const seq = tmux.calls.filter((c) => c[0] === 'paste-buffer' || c[0] === 'send-keys' || c[0] === '<pause>');
    // paste, pause, Enter — in that order.
    assert.equal(seq.length, 3);
    assert.equal(seq[0][0], 'paste-buffer');
    assert.equal(seq[1][0], '<pause>');
    assert.deepEqual(seq[2].slice(-1), ['Enter']);
    // #3419: the codex gap is a FLOOR on the size-adaptive delay, so a codex
    // send never waits less than the measured 500ms even for a tiny message.
    assert.ok(seq[1][1] >= chat.CODEX_ENTER_GAP_MS, 'codex gap is the minimum');
    assert.ok(chat.CODEX_ENTER_GAP_MS >= 500, 'measured boundary on codex 0.149.1: 0.5s submits, 0 does not');
  });
});

test('#3391: a send to a GROK pane waits at least the codex gap between the paste and Enter, the same floor codex/gemini get', () => {
  // Grok is a non-claude terminal TUI, recognized tag-only (status.js: isGrokPane =
  // runner === 'grok'), so an idle grok pane is addressable without a screen match.
  // It gets the CODEX_ENTER_GAP_MS floor for the same #571 reason gemini does: a
  // composer that can take an immediate Enter as part of a large paste must not race it.
  // #3953: grok is a native binary, and a Mac pane reads `grok-native` (measured, grok 1.0.41).
  withFleet([fleet.agent('grokll', { state: 'idle', runner: 'grok', command: 'grok-native' })], (board) => {
    const tmux = arm([ok(), ok()]);
    chat.setPauser((ms) => { tmux.calls.push(['<pause>', ms]); });
    const verdict = chat.deliver('grokll', 'answer with: direct works', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    const seq = tmux.calls.filter((c) => c[0] === 'paste-buffer' || c[0] === 'send-keys' || c[0] === '<pause>');
    // paste, pause, Enter, in that order, the same as codex.
    assert.equal(seq.length, 3);
    assert.equal(seq[0][0], 'paste-buffer');
    assert.equal(seq[1][0], '<pause>');
    assert.deepEqual(seq[2].slice(-1), ['Enter']);
    assert.ok(seq[1][1] >= chat.CODEX_ENTER_GAP_MS, 'a grok pane must pay the codex floor, not 0');
  });
});

test('a CLAUDE pane still pauses before Enter — the pasted bytes must flush or the Enter races them (#3419)', () => {
  // Before #3419 a claude send paid no pause at all (raw send-keys needs none).
  // The paste transport does: an Enter sent before the pasted bytes have flushed
  // through the tmux/PTY pipeline races the paste and submits a partial line. It
  // is the size-adaptive delay, not the codex gap, and for a short message it is
  // the base delay. (paste-buffer is issued without -p, so there are no tmux
  // bracketed-paste markers to wait on — only the byte flush.)
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()]);
    const pauses = [];
    chat.setPauser((ms) => { pauses.push(ms); });
    const verdict = chat.deliver('casey', 'have a look at the lease', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    assert.equal(pauses.length, 1, 'exactly one pause, before the submit Enter');
    assert.ok(pauses[0] >= chat.pasteToEnterMs(0), 'at least the base paste→Enter delay');
    assert.ok(pauses[0] < chat.CODEX_ENTER_GAP_MS, 'a claude pane does NOT pay the codex floor for a short message');
    // The Enter is the only send-keys; the body went in by paste.
    assert.equal(tmux.sends().length, 1);
    assert.deepEqual(tmux.sends()[0].slice(-1), ['Enter']);
  });
});

test('#4468: one pane serialises async deliveries and refuses a synchronous sweep during the gap', async () => {
  const board = fleet.install([fleet.agent('casey', { state: 'idle' })]);
  try {
    const tmux = arm([]);
    const releases = [];
    const starts = [];
    chat.setPauser(() => new Promise((resolve) => {
      releases.push(resolve);
      const started = starts.shift();
      if (started) started();
    }));

    let firstStarted;
    const firstGap = new Promise((resolve) => { firstStarted = resolve; });
    starts.push(firstStarted);
    const first = chat.deliverAsync('casey', 'first', board.agents);
    await firstGap;

    let secondStarted;
    const secondGap = new Promise((resolve) => { secondStarted = resolve; });
    starts.push(secondStarted);
    const second = chat.deliverAsync('casey', 'second', board.agents);
    const sweep = chat.deliver('casey', 'sweep', board.agents);
    assert.equal(sweep.state, chat.DELIVERY.COULD_NOT);
    assert.match(sweep.because, /another message is still being placed/);
    assert.equal(sweep.busy, true, '#4951: the being-placed refusal says the pane was busy');
    assert.equal(tmux.setBuffers().length, 1, 'the queued delivery pasted before the first Enter');

    releases.shift()();
    await secondGap;
    const wire = tmux.calls.filter((call) => call[0] === 'set-buffer' || call[0] === 'send-keys')
      .map((call) => call[0] === 'set-buffer' ? `paste:${call[call.length - 1]}` : call[call.length - 1]);
    assert.deepEqual(wire, ['paste:first', 'Enter', 'paste:second']);
    releases.shift()();
    assert.equal((await first).state, chat.DELIVERY.PLACED);
    assert.equal((await second).state, chat.DELIVERY.PLACED);
  } finally {
    board.restore();
  }
});

test('the target carries the `=` exact-match pin, which is what stops a send landing on a lookalike session', () => {
  // Measured on tmux 3.6a: with the session killed and a `kchatprobe2` still
  // alive, the pinned form answers "can't find session" instead of typing into
  // the neighbour. Asserted on the ARGUMENT, because that is the half this
  // module controls — and asserted against the REAL card's target, so a change
  // to how the engine addresses panes moves this test rather than passing.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const card = board.card('casey');
    assert.equal(chat.paneTarget(card), '=' + card.target);
    assert.ok(chat.paneTarget(card).startsWith('=casey-discord:'));
  });
});

test('the text is delivered CLEANED, so what was checked is what is pasted', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()]);
    chat.deliver('casey', '  two\nlines  ', board.agents);
    assert.equal(tmux.pastedText(), 'two lines');
  });
});

test('`--` ends set-buffer option parsing, so a message starting with a dash is pasted rather than read as flags (#3419)', () => {
  // Measured on tmux 3.6a: `set-buffer -b b '-n x'` errors "unknown buffer"
  // without the `--`; with it the chunk is literal data.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()]);
    const verdict = chat.deliver('casey', '-n is what broke it', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    const setBuffers = tmux.setBuffers();
    assert.equal(setBuffers[0][3], '--');
    assert.equal(setBuffers[0][4], '-n is what broke it');
    assert.equal(tmux.pastedText(), '-n is what broke it');
  });
});

/* ── the paste transport itself (#3419) ──────────────────────────────────── */

test('#3419 chunkUtf8 splits at the byte budget and NEVER inside a multibyte character', () => {
  // The whole point: a chunk boundary that fell inside a UTF-8 sequence would
  // have bracketed-paste markers inserted mid-codepoint and corrupt the char.
  // A 4-byte emoji straddling the budget must move WHOLE into the next chunk.
  const bytesOf = (s) => Buffer.byteLength(s, 'utf8');

  // Pure ASCII: exact byte-budget chunks, last one short, reassembles verbatim.
  const ascii = 'x'.repeat(600);
  const aChunks = chat.chunkUtf8(ascii, 256);
  assert.deepEqual(aChunks.map(bytesOf), [256, 256, 88]);
  assert.equal(aChunks.join(''), ascii);

  // '🌮' is 4 bytes. Pad so the budget lands mid-emoji, then assert no chunk is
  // ever cut inside one: every chunk is itself valid UTF-8 and the join is exact.
  const taco = '🌮';
  const mixed = 'a'.repeat(254) + taco + 'b'.repeat(254) + taco;
  const mChunks = chat.chunkUtf8(mixed, 256);
  assert.equal(mChunks.join(''), mixed, 'every byte survives, in order');
  for (const c of mChunks) {
    // A round-trip through Buffer cannot introduce U+FFFD unless a real codepoint
    // was severed; equality proves each chunk decoded cleanly.
    assert.equal(Buffer.from(c, 'utf8').toString('utf8'), c, 'no chunk cut a codepoint');
    assert.ok(bytesOf(c) <= 256, 'no chunk exceeds the budget');
  }

  // Degenerate inputs.
  assert.deepEqual(chat.chunkUtf8('', 256), [], 'empty → no chunks');
  assert.deepEqual(chat.chunkUtf8('hi', 256), ['hi'], 'short → one chunk');
});

test('#3419 a message larger than one chunk is pasted whole, in order — the anti-truncation guarantee', () => {
  // A raw send-keys of this into a busy pane loses all but a tail fragment. The
  // paste path puts EVERY byte in, across multiple sub-800B chunks, with NO
  // Enter between them, then one Enter submits it as a single turn.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([]); // all tmux calls succeed by default
    const body = 'the quick brown fox '.repeat(40); // 800 chars > 256B chunk
    assert.ok(body.length <= chat.MAX_TEXT, 'fixture stays within the product cap');
    const verdict = chat.deliver('casey', body, board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    // More than one chunk, and they reassemble to exactly the cleaned wire.
    assert.ok(tmux.setBuffers().length > 1, 'a >256B body is chunked, not one paste');
    assert.equal(tmux.pastes().length, tmux.setBuffers().length, 'one paste per chunk');
    assert.equal(tmux.pastedText(), chat.cleanMessage(body), 'every byte pasted, in order');
    // No Enter until AFTER the last paste — the chunks accumulate into one turn.
    const order = tmux.calls.map((c) => c[0]).filter((c) => c === 'set-buffer' || c === 'paste-buffer' || c === 'send-keys');
    assert.equal(order[order.length - 1], 'send-keys', 'the single Enter is last');
    assert.equal(order.filter((c) => c === 'send-keys').length, 1, 'exactly one Enter for the whole message');
    // Each chunk is at or under the byte budget the PTY tolerates.
    for (const sb of tmux.setBuffers()) {
      assert.ok(Buffer.byteLength(sb[sb.length - 1], 'utf8') <= chat.PASTE_CHUNK_BYTES);
    }
  });
});

test('#3419 a paste that fails AFTER an earlier chunk landed is UNCONFIRMED, not could_not', () => {
  // The multi-chunk partial-residue case: chunk 0 pasted into the composer, then
  // chunk 1's paste-buffer failed. A fragment is now sitting un-submitted, so
  // could_not ("safe to re-send") would be a lie — a re-send pastes the whole body
  // again behind the fragment. The honest verdict is the third state.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const body = 'y'.repeat(300); // > 256B -> two chunks
    // Sequence: set-buffer(0) ok, paste-buffer(0) ok, set-buffer(1) ok,
    // paste-buffer(1) REFUSED. The 5th call (delete-buffer cleanup) falls to the
    // default ok.
    const tmux = arm([ok(), ok(), ok(), refused('lost the pane mid-paste')]);
    const verdict = chat.deliver('casey', body, board.agents);
    assert.equal(verdict.state, chat.DELIVERY.UNCONFIRMED,
      'a fragment left in the composer must not read as safe-to-resend could_not');
    assert.match(verdict.because, /half-typed/);
    // Two chunks were attempted, and NO Enter was pressed after the failure.
    assert.equal(tmux.setBuffers().length, 2);
    assert.ok(!tmux.sends().some((s) => s[s.length - 1] === 'Enter'),
      'no submit Enter after a failed multi-chunk paste');
  });
});

test('#3419 a paste that fails on the FIRST chunk is could_not (nothing landed, safe to re-send)', () => {
  // The control that makes the test above mean something: a first-chunk failure
  // leaves nothing in the composer, so could_not (re-send is safe) is correct.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([refused('no pane at all')]); // set-buffer(0) refused
    const verdict = chat.deliver('casey', 'z'.repeat(300), board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT,
      'nothing was pasted, so this must be the safe-to-resend verdict');
    assert.ok(!tmux.sends().some((s) => s[s.length - 1] === 'Enter'));
  });
});

test('#3419 the pane is re-verified right before the Enter: a pane that fell to a shell after the paste gets NO Enter and is UNCONFIRMED', () => {
  // The single most security-relevant addition: the paste transport opens a wider
  // window between verifyAtSend and the keystroke than the old single send-keys,
  // so the pane is re-checked immediately before the submit Enter. If it fell back
  // to a shell in that window, the body is already pasted into that shell's input
  // line — pressing Enter would EXECUTE it as a command. This proves the second
  // verify refuses the Enter and reports the honest third state.
  const healthy = { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
  const shell = { ran: true, spawnFailed: false, status: 0, out: '-zsh\t\t0\n', err: '' };
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    // First verify (before the paste) healthy; second verify (before the Enter)
    // shows a shell.
    const tmux = arm([ok(), ok()], { probeSeq: [healthy, shell] });
    const verdict = chat.deliver('casey', 'have a look at the lease', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.UNCONFIRMED,
      'a pane that fell to a shell after the paste must not read as placed');
    assert.match(verdict.because, /changed before we could submit/);
    assert.ok(tmux.pastes().length >= 1, 'the body WAS pasted before the pane fell');
    assert.ok(!tmux.sends().some((s) => s[s.length - 1] === 'Enter'),
      'NO Enter fired into the fallen shell — the whole point of the second verify');
  });
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    // CONTROL: both verifies healthy -> the Enter DOES fire and it is placed, so
    // the refusal above is the second verify and not something else.
    const tmux = arm([ok(), ok()], { probeSeq: [healthy, healthy] });
    const verdict = chat.deliver('casey', 'have a look at the lease', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED, 'a pane healthy at both checks delivers');
    assert.ok(tmux.sends().some((s) => s[s.length - 1] === 'Enter'), 'the Enter fires when both verifies pass');
  });
});

test('#3419 a caller-supplied envelope is whitespace-flattened before the pane, so no newline reaches it', () => {
  // The newline-free-wire invariant the paste transport's safety rests on:
  // paste-buffer (no -r) turns an LF into a CR, which in a fallen shell submits at
  // paste time — before the pre-Enter re-verify. `text` is flattened by
  // cleanMessage and the trailer refuses control chars, but the envelope arrives
  // caller-supplied; deliver flattens its whitespace too. Prove a multi-line
  // envelope cannot carry a newline into the paste.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'the body', board.agents, 'line one\nline two');
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    const wire = tmux.pastedText();
    assert.ok(!/[\r\n]/.test(wire), 'a newline reached the pane: ' + JSON.stringify(wire));
    assert.equal(wire, 'line one line two the body',
      'the envelope is flattened to single spaces, then the body follows');
  });
});

test('#3419 the paste→Enter delay grows with body size and is capped', () => {
  assert.equal(chat.pasteToEnterMs(0), 250, 'the base floor');
  assert.ok(chat.pasteToEnterMs(4096) > chat.pasteToEnterMs(0), 'larger body waits longer');
  assert.equal(chat.pasteToEnterMs(10 * 1024 * 1024), 2000, 'capped so a huge body cannot sleep for minutes');
});

test('tmux refusing the text is a could_not that carries what tmux said', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([refused("can't find pane: =casey-discord:0.0")]);
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /could not type it into its window/);
    assert.match(verdict.because, /can't find pane/);
    // The paste failed, so no Enter is pressed — a bare submit into a live
    // composer is exactly what must NOT happen when the text did not land.
    assert.ok(!tmux.sends().some((s) => s[s.length - 1] === 'Enter'),
      'Enter is not pressed after the paste failed to land');
  });
});

test('text that landed but could not be SUBMITTED is UNCONFIRMED, not a failure', () => {
  /**
   * ⚠️ THIS TEST USED TO ASSERT THE OPPOSITE, and it was wrong in the way the
   * third state exists to fix. It expected `could_not` with "it is sitting
   * there unsent" — so the screen told somebody their message had not gone,
   * about a send whose text had demonstrably reached the composer. The obvious
   * next thing a person does is send it again, and now a live agent has it
   * twice; on a permission prompt, the second copy answers a question the first
   * one already answered.
   */
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    // set-buffer OK, paste-buffer OK (the text reached the composer), then the
    // submit Enter fails — that is the "landed but not submitted" case.
    arm([ok(), ok(), refused('no current session')]);
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.UNCONFIRMED);
    assert.match(verdict.because, /may be sitting in its composer unsent/);
  });
});

test('dry run NEVER reports a delivery it did not perform', () => {
  // With no runner installed the module is in dry-run, and a dry-run send has
  // to answer could_not. Reporting "placed" for a keystroke nobody sent is the
  // one lie this whole module is written against.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    chat.resetForTests();
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /without permission to touch/);
  });
});

test('leaving dry-run with no runner installed is refused outright, and dropping the runner re-arms it', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    chat.resetForTests();
    assert.throws(() => chat.setDryRun(false), /refusing to leave dry-run/);
    // Bidirectional: dropping the runner puts dry-run back, so no ordering of
    // teardowns leaves a suite able to send.
    arm([ok(), ok()]);
    chat.setRunner(null);
    /* ⚠️ The FLAG is asserted, then the refusal's own sentence (round 37).
       COULD_NOT alone could not fail from the hazard this test names: with
       the re-arm gone, deliver falls through to the real execFileSync, the
       probe of a pane that does not exist on the host answers non-zero, and
       the verdict is still COULD_NOT -- green in exactly the state where
       the suite can type into live agents. DRY_RUN is exported as a getter
       for precisely this assertion, and the /without permission/ clause is
       the dry-run refusal's wording, which no real tmux failure produces. */
    assert.equal(chat.DRY_RUN, true, 'dropping the runner must re-arm dry-run');
    const rearmed = chat.deliver('casey', 'hello', board.agents);
    assert.equal(rearmed.state, chat.DELIVERY.COULD_NOT);
    assert.match(rearmed.because, /without permission to touch/);
  });
});

/* ── the agent's side ────────────────────────────────────────────────────── */

test('the viewport is the pane text, captured with -J and bounded, and trimmed only at the ends', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok('  first line\nsecond line\n\n\n')]);
    const view = chat.viewport('casey', board.agents);
    assert.equal(view.text, '  first line\nsecond line');
    assert.equal(view.because, null);
    assert.deepEqual(tmux.calls[0],
      ['capture-pane', '-p', '-J', '-t', '=' + board.card('casey').target, '-S', '-60']);
  });
});

test('a viewport we could not capture says so, and never comes back as an empty screen', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    arm([refused('no server running')]);
    const view = chat.viewport('casey', board.agents);
    assert.equal(view.text, null, 'null is "we could not look"; an empty string would be a claim about the screen');
    assert.match(view.because, /could not read its window/);
  });
});

test('#5223: a Windows agent has no window, so the viewport says so and never asks tmux', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    board.card('casey').reachedByChannel = true;
    const tmux = arm([refused('no server running')]);
    const view = chat.viewport('casey', board.agents);
    assert.equal(view.text, null);
    assert.equal(view.because, chat.NO_WINDOW_BECAUSE);
    assert.match(view.because, /^on Windows an agent runs without a window/);
    assert.equal(view.noWindow, true, 'the fact is flagged, so a caller never has to match the wording');
    assert.doesNotMatch(view.because, /could not/, 'a working Windows agent is not reported as unreachable');
    assert.equal(tmux.calls.length, 0, 'nothing is captured for an answer that is known');
  });
});

test('#5223: Stop now on a Windows agent presses nothing, says it was not stopped, and points at Restart, never at a window', () => {
  withFleet([fleet.agent('casey', { state: 'working' })], (board) => {
    board.card('casey').reachedByChannel = true;
    const tmux = arm([ok('')]);
    const r = chat.interrupt('casey', board.agents);
    assert.equal(r.ok, false);
    assert.equal(r.because, chat.WIN32_NO_KEYS_SENTENCE);
    assert.match(r.because, /so it was not stopped/, 'the outcome, said plainly to the person who pressed Stop now');
    assert.match(r.because, /Restart under its AI Settings/);
    assert.match(r.because, /nothing in its memory/, 'Restart is heavier than the key asked for, and says so');
    assert.doesNotMatch(r.because, /own window|its window|the window/i, 'a Windows agent has no window to send the person to');
    assert.equal(tmux.sends().length, 0, 'no key reaches a Windows agent');
  });
});

test('#5223 CONTROL: a Mac agent (no channel mark) is still captured from its pane', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    assert.notEqual(board.card('casey').reachedByChannel, true);
    const tmux = arm([ok('on screen')]);
    const view = chat.viewport('casey', board.agents);
    assert.equal(view.text, 'on screen');
    assert.notEqual(view.noWindow, true);
    assert.equal(tmux.calls.length, 1);
  });
});

test('an untied pane’s screen is not shown under this agent’s name', () => {
  withFleet([fleet.stranger('casey', { state: 'working' })], (board) => {
    const tmux = arm([ok('somebody else’s work')]);
    const view = chat.viewport('casey', board.agents);
    assert.equal(view.text, null);
    assert.match(view.because, /cannot tell that it is this agent/);
    assert.equal(tmux.sends().length, 0, 'we do not even capture a pane we cannot tie to the name');
  });
});

/* ── the question ────────────────────────────────────────────────────────── */

test('the question region is a SLICE of the same screen, taken from the marker the board itself matched', () => {
  const pane = [
    'Reading engine/projects.js',
    'Reading engine/status.js',
    'I want to delete the old build folder.',
    '',
    'Do you want to proceed?',
    '❯ 1. Yes',
    '  2. No',
  ].join('\n');
  const found = chat.questionIn(pane);
  assert.ok(found, 'a pane the board calls needs_you must yield a region');
  assert.match(found.text, /Do you want to proceed\?/);
  assert.match(found.text, /1\. Yes/);
  // The run-up is included, because a permission prompt says what it is asking
  // about above the line that matches.
  assert.match(found.text, /delete the old build folder/);
});

test('the LAST match wins, because a pane accumulates and an answered question can still be on screen', () => {
  const pane = [
    'Do you want to proceed?',
    'Yes, go ahead',
    'ok, done that',
    'reading things', 'more things', 'still going', 'nearly there', 'one more line',
    'Would you like to run the tests?',
  ].join('\n');
  const found = chat.questionIn(pane);
  assert.match(found.text, /Would you like to run the tests\?/);
  assert.ok(!/Do you want to proceed/.test(found.text), 'the stale question above is not the live one');
});

test('#5051: the safeguards model-switch menu is a question the detail page can find, and gets no buttons', () => {
  /* The rows of Claude Code's safeguards menu as Splinter captured them on Angel's pane, 2026-10-02 ~11:07 (blank and
     border rows put back where Claude Code draws them, as #5039's test does). Before #5051, questionIn returned null
     here, so the detail page said it "cannot find the question" right under the board's own evidence of it. */
  const MODAL = [
    'some earlier output',
    '⏺ Opus 5.5\'s safeguards stopped the response above · continuing once',
    '  with that noted',
    '',
    ' ☐ Model switch',
    '',
    '│ Opus 5.5\'s safeguards flagged this session. You may be seeing this for the',
    '│ first time: Opus 5.5 is more capable and has stronger safeguards as a result,',
    '│ which can sometimes flag non-cybersecurity work. We\'re improving these',
    '│ safeguards to reduce the amount of incorrectly flagged messages. Switch to',
    '│ Opus 4.8 and keep going whenever this happens? You can change this later in',
    '│ /config.',
    '',
    '─'.repeat(80),
    '❯ 1. Switch automatically',
    '     Continue on Opus 4.8 now, and switch without asking from now on',
    '  2. Stay on Opus 5.5',
    '     Stop here without switching, and ask me each time a message is flagged',
    '  3. Type something.',
    '  4. Chat about this',
    'Enter to select · ↑/↓ to navigate · Esc to cancel',
  ].join('\n');
  const found = chat.questionIn(MODAL);
  assert.ok(found, 'the safeguards menu yields no question region');
  assert.match(found.text, /^ ☐ Model switch/, 'the region does not start at the menu\'s title: ' + JSON.stringify(found.text.slice(0, 40)));
  assert.match(found.text, /Switch to\n│ Opus 4\.8 and keep going whenever this happens\?/, 'the question itself is cut off');
  assert.match(found.text, /2\. Stay on Opus 5\.5/);
  assert.doesNotMatch(found.text, /some earlier output/, 'the region reaches above the menu');
  /* A narrower pane wraps the question onto more rows, so a fixed run-up would start mid-question: the region still
     starts at the title. (Wrapped width assumed; the rows are the captured words.) */
  const NARROW = MODAL.replace('│ which can sometimes flag non-cybersecurity work.', '│ which can sometimes flag\n│ non-cybersecurity work.')
    .replace('│ first time: Opus 5.5 is more capable', '│ first time: Opus 5.5 is\n│ more capable');
  assert.match(chat.questionIn(NARROW).text, /^ ☐ Model switch/, 'a wrapped question cut the title off');
  /* The options are not on consecutive lines (a description row sits between), so no buttons: the choice is typed by
     the person, never answered by a guessed button. */
  assert.equal(chat.optionsIn(found.text), null, 'buttons were drawn for the safeguards menu');
  /* Review round 1: the same menu WITHOUT description rows (assumed layout) would parse as consecutive options; the
     refusal is a rule, not a property of the captured layout. */
  const BARE = MODAL.split('\n').filter((l) => !/^\s{5}(Continue|Stop) /.test(l)).join('\n');
  assert.equal(chat.optionsIn(chat.questionIn(BARE).text), null, 'buttons were drawn for a compact safeguards menu');
  /* Review round 1: a non-numbered marker line BELOW the live menu must not start the region mid-menu. */
  const BELOW = MODAL + '\n✻ Would you like to keep waiting';
  assert.match(chat.questionIn(BELOW).text, /^ ☐ Model switch/, 'a marker line below the menu cut its question off');
  /* Controls: the menu's words in an agent's prose above a live permission prompt; the permission prompt is the one. */
  const PROSE = ['⏺ The choices are:', '  1. Switch automatically', '  2. Stay on Opus 5.5', '', 'Do you want to proceed?', '❯ 1. Yes', '  2. No'].join('\n');
  assert.doesNotMatch(chat.questionIn(PROSE).text.split('\n').slice(-3).join('\n'), /Switch automatically/);
  assert.match(chat.questionIn(PROSE).text, /Do you want to proceed\?\n❯ 1\. Yes/);
});

test('a screen with no question yields null rather than a guess', () => {
  assert.equal(chat.questionIn('Worked for 3m\n⏵⏵ accept edits on'), null);
  assert.equal(chat.questionIn(''), null);
  assert.equal(chat.questionIn(null), null);
});

test('the question the thread shows comes off the SAME screen the board called needs_you', () => {
  /**
   * ⚠️ THE CONTRADICTION THIS PREVENTS: a card saying "Needs you" over a thread
   * showing no question. It is prevented by sharing one marker list rather than
   * by a comment, so this asserts the two agree on a fleet the real classifier
   * classified — not on a string this test invented and then matched itself.
   */
  assert.ok(Array.isArray(status.NEEDS_YOU_MARKERS) && status.NEEDS_YOU_MARKERS.length);
  withFleet([fleet.agent('casey', { state: 'needs_you' })], (board) => {
    const card = board.card('casey');
    assert.equal(card.state, status.STATE.NEEDS_YOU);
    // The fixture's screen is what the engine classified; the same text is what
    // a capture would hand the viewport.
    const tmux = arm([ok('Do you want to proceed?\n❯ 1. Yes\n  2. No\n')]);
    const view = chat.viewport('casey', board.agents);
    assert.ok(tmux.calls.length === 1);
    const found = chat.questionIn(view.text);
    assert.ok(found, 'the board says it is asking; the thread has to be able to show what');
    assert.match(found.text, /Do you want to proceed\?/);
  });
});

/* ── #3419: the question rendered as a thread message, not only a banner ────── */

test('#3419 withQuestionRow appends the live question as an agent-authored message row', () => {
  const msgs = [{ at: 't1', text: 'hello', from: null, delivery: { state: chat.DELIVERY.PLACED } }];
  const out = chat.withQuestionRow(msgs, 'casey', { text: 'Do you want to proceed?' });
  assert.equal(out.length, 2, 'the question is appended as a new row');
  const row = out[1];
  assert.equal(row.text, 'Do you want to proceed?');
  assert.equal(row.from, 'casey', 'agent-authored, so dmRow renders it as a "theirs" bubble');
  assert.equal(row.delivery, null, 'no delivery verdict on an agent-authored row (matches keepAgentReply)');
  assert.equal(row.kind, 'question', 'marked so the UI can style it and key its dismiss on the needs_you STATE');
  assert.equal(row.reported, false);
  // ⚠️ STABLE id, NO at: a standing question is a state, not a dated event. The
  // stable id keeps dmRow's midOf (id || at) repaint key from churning each poll,
  // and a null at makes the DM_SPOKE_AT "just spoke" loop skip the row (it guards
  // !m.at) so a waiting agent is not re-stamped as having just spoken.
  assert.equal(row.id, 'needs-you-question:casey', 'stable per-agent id, not a per-poll clock');
  assert.equal(row.at, null, 'no timestamp on a live standing question (pjWhen(null) renders nothing)');
  // The input array is not mutated.
  assert.equal(msgs.length, 1, 'the caller-owned array is not mutated');
});

test('#3419 withQuestionRow id is stable across polls and the same-text question is not doubled', () => {
  // Two successive polls of the SAME standing question produce the SAME id (so the
  // repaint anchor holds) and never a per-poll-varying value.
  const a = chat.withQuestionRow([], 'casey', { text: 'proceed?' });
  const b = chat.withQuestionRow([], 'casey', { text: 'proceed?' });
  assert.equal(a[0].id, b[0].id, 'the standing-question id does not vary across polls');
  assert.equal(a[0].at, null);
  // A reported (off-screen) question is tagged so the page can say "the agent told
  // us this" rather than "it is on screen".
  const rep = chat.withQuestionRow([], 'casey', { text: 'ship it?', reported: true });
  assert.equal(rep[0].reported, true);
  // DEDUP: if the trailing real message is already this exact text (the agent typed
  // its own question), no synthetic row is added.
  const already = [{ at: 't1', text: 'ship it?', from: 'casey', delivery: null }];
  const out = chat.withQuestionRow(already, 'casey', { text: 'ship it?' });
  assert.equal(out.length, 1, 'the question is already the trailing message; not doubled');
});

test('#3419 withQuestionRow is a no-op when there is no question (a non-asking poll is untouched)', () => {
  const msgs = [{ at: 't1', text: 'hello', from: null, delivery: null }];
  assert.equal(chat.withQuestionRow(msgs, 'casey', null), msgs, 'same array, untouched');
  assert.equal(chat.withQuestionRow(msgs, 'casey', { text: '' }), msgs, 'empty question text is no question');
  // A non-array messages input degrades to [] rather than throwing.
  assert.deepEqual(chat.withQuestionRow(null, 'casey', null), []);
});

/* ── what is ours to keep ────────────────────────────────────────────────── */

test('an absent thread is an empty conversation; there is nothing to report about it', () => {
  assert.deepEqual(chat.readThread('lease', 'casey').messages, []);
});

test('a path-hostile project id is REFUSED, not sanitised into a different thread’s file', () => {
  for (const bad of ['../../etc', 'a/b', 'Lease', 'has space', '', 'x'.repeat(129), '.']) {
    assert.throws(() => chat.threadFile(bad, 'casey'), /not a project we can read/,
      `expected refusal for ${JSON.stringify(bad)}`);
  }
  assert.ok(chat.threadFile('lease-2', 'casey').endsWith('lease-2.casey.json'));
});

test('an agent name that is not already its own key is refused, so two agents cannot share one thread file', () => {
  // `store.safeKey` collapses `worker.2` and `worker2` to one key.
  // `engine/commitments.js` guards this hazard the same way and for the same
  // reason: here a collision would show one person's messages under another
  // agent's name.
  assert.throws(() => chat.threadFile('lease', 'Casey'), /not an agent name we can keep a thread under/);
  assert.throws(() => chat.threadFile('lease', 'worker.2'), /not an agent name we can keep a thread under/);
  assert.throws(() => chat.threadFile('lease', '../casey'), /not an agent name we can keep a thread under/);
});

test('a message is recorded WITH its delivery verdict, and a failed delivery is recorded too', () => {
  const kept = chat.appendMessage('lease', 'casey', {
    text: 'have a look at the lease',
    delivery: { state: chat.DELIVERY.COULD_NOT, because: 'its window is scrolled back right now' },
  });
  assert.equal(kept.recorded, true);
  const back = chat.readThread('lease', 'casey');
  assert.equal(back.messages.length, 1);
  assert.equal(back.messages[0].text, 'have a look at the lease');
  assert.equal(back.messages[0].delivery.state, chat.DELIVERY.COULD_NOT);
  assert.match(back.messages[0].delivery.because, /scrolled back/);
  assert.ok(back.messages[0].at, 'every message carries when it was sent');
});

test('messages append rather than replace, and each thread is its own file per agent AND per project', () => {
  chat.appendMessage('lease-b', 'casey', { text: 'one', delivery: { state: chat.DELIVERY.PLACED } });
  chat.appendMessage('lease-b', 'casey', { text: 'two', delivery: { state: chat.DELIVERY.PLACED } });
  chat.appendMessage('lease-b', 'mara', { text: 'for mara', delivery: { state: chat.DELIVERY.PLACED } });
  chat.appendMessage('other', 'casey', { text: 'other project', delivery: { state: chat.DELIVERY.PLACED } });
  assert.deepEqual(chat.readThread('lease-b', 'casey').messages.map((m) => m.text), ['one', 'two']);
  assert.deepEqual(chat.readThread('lease-b', 'mara').messages.map((m) => m.text), ['for mara']);
  assert.deepEqual(chat.readThread('other', 'casey').messages.map((m) => m.text), ['other project']);
});

test('an unreadable thread file is an ERROR, never an empty conversation', () => {
  const file = chat.threadFile('damaged', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ not json at all');
  assert.throws(() => chat.readThread('damaged', 'casey'), (err) => err.code === 'UNPARSEABLE');
  // And the shape is checked too: a file that parses but is not a thread must
  // not read as "you have said nothing to this agent".
  fs.writeFileSync(file, JSON.stringify({ agent: 'casey' }));
  assert.throws(() => chat.readThread('damaged', 'casey'), (err) => err.code === 'UNPARSEABLE');
  // ⚠️ And per ELEMENT (round 27): `messages: [null]` passed every gate
  // and threw a TypeError in the page's renderer, outside its try,
  // unawaited -- a blank thread area with the poll re-throwing forever,
  // the exact stranded state this taxonomy exists to remove. A control
  // pins the boundary: an entry with a string text and junk extras must
  // still read (extras are not the page's problem).
  const born = new Date().toISOString();
  for (const badRow of [null, 'a string', 7, { delivery: {} }, { text: 42 }]) {
    fs.writeFileSync(file, JSON.stringify({ project: 'damaged', agent: 'casey', projectBornAt: born, messages: [badRow] }));
    assert.throws(() => chat.readThread('damaged', 'casey', born), (err) => err.code === 'UNPARSEABLE',
      `a ${JSON.stringify(badRow)} element must be damage, not a render crash`);
  }
  fs.writeFileSync(file, JSON.stringify({ project: 'damaged', agent: 'casey', projectBornAt: born, messages: [{ text: 'fine', junk: true }] }));
  assert.equal(chat.readThread('damaged', 'casey', born).messages[0].text, 'fine',
    'the control: a well-shaped entry with extras still reads');
});

test('a thread filed under a different agent is refused rather than rendered as this one’s', () => {
  const file = chat.threadFile('mixed', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ project: 'mixed', agent: 'mara', messages: [{ text: 'not casey’s' }] }));
  assert.throws(() => chat.readThread('mixed', 'casey'), (err) => err.code === 'UNPARSEABLE');
});

test('a full thread ROLLS OVER (kosmos#5841): the next message is kept, and nothing the person wrote is dropped', () => {
  const file = chat.threadFile('full', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const many = Array.from({ length: chat.MAX_MESSAGES }, (_, i) => ({
    at: new Date().toISOString(), text: 'm' + i, delivery: { state: chat.DELIVERY.PLACED, because: null },
  }));
  fs.writeFileSync(file, JSON.stringify({ project: 'full', agent: 'casey', messages: many }));
  const kept = chat.appendMessage('full', 'casey', { text: 'one more', delivery: { state: chat.DELIVERY.PLACED } });
  assert.equal(kept.recorded, true, 'a full thread refused the next message: ' + kept.because);
  const now = chat.readThread('full', 'casey');
  // The new file carries a COPY of the full file's last 200 rows (`carried`), then the new message.
  assert.equal(now.carried, 200, 'the new file does not say how many rows it carried');
  assert.deepEqual([now.messages.length, now.messages[0].text, now.messages[199].text, now.messages[200].text],
    [201, 'm' + (chat.MAX_MESSAGES - 200), 'm' + (chat.MAX_MESSAGES - 1), 'one more'], 'the carried rows, then the new message');
  assert.ok(now.continues, 'the new file does not name the full one it continues');
  // Nothing of the person's was deleted to make room: the full file is set aside whole, oldest first.
  const aside = JSON.parse(fs.readFileSync(path.join(path.dirname(file), now.continues), 'utf8'));
  assert.equal(aside.messages.length, chat.MAX_MESSAGES);
  assert.equal(aside.messages[0].text, 'm0');
  assert.deepEqual(chat.asideChain('full', 'casey', false).map((a) => a.count), [chat.MAX_MESSAGES], 'the chain reaches it');
});

test('kosmos#5900: a conversation from before projectBornAt still reaches its earlier file after it rolls over and is dated', () => {
  const P = 'undated-5900';
  const BORN = '2026-08-01T00:00:00.000Z';
  const file = chat.threadFile(P, 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const many = Array.from({ length: chat.MAX_MESSAGES }, (_, i) => ({
    at: new Date().toISOString(), text: 'u' + i, delivery: { state: chat.DELIVERY.PLACED, because: null },
  }));
  // Written before conversations carried a date: no projectBornAt at all.
  fs.writeFileSync(file, JSON.stringify({ project: P, agent: 'casey', messages: many }));
  assert.equal(chat.appendMessage(P, 'casey', { text: 'rolls over' }, BORN).recorded, true);
  const now = chat.readThread(P, 'casey');
  assert.equal(now.projectBornAt, BORN, 'premise: the fresh file is dated by the send that rolled it over');
  const aside = JSON.parse(fs.readFileSync(path.join(path.dirname(file), now.continues), 'utf8'));
  assert.equal(aside.projectBornAt, undefined, 'premise: the file set aside keeps no date');
  const chain = chat.asideChain(P, 'casey', true);
  assert.deepEqual(chain.map((a) => a.messages.length), [chat.MAX_MESSAGES], 'the dated conversation lost its undated earlier file');
  assert.equal(chain[0].messages[0].text, 'u0');
  // The counting read on its own disk path (a new mtime defeats its cache), then again.
  const asideFile = path.join(path.dirname(file), now.continues);
  fs.utimesSync(asideFile, new Date(), new Date(Date.now() + 1000));
  assert.deepEqual(chat.asideChain(P, 'casey', false).map((a) => a.count), [chat.MAX_MESSAGES], 'the uncached counting read disagrees');
  assert.deepEqual(chat.asideChain(P, 'casey', false).map((a) => a.count), [chat.MAX_MESSAGES], 'a repeated count disagrees');

  // A second rollover, now dated: the chain runs dated file, then undated file, oldest first.
  // Filled straight to the cap on disk (one append per row rewrites the file each time), keeping its link and carry.
  const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
  const fill = Array.from({ length: chat.MAX_MESSAGES - cur.messages.length }, (_, i) => ({ at: new Date().toISOString(), text: 'd' + i }));
  fs.writeFileSync(file, JSON.stringify({ ...cur, messages: [...cur.messages, ...fill] }));
  assert.equal(chat.appendMessage(P, 'casey', { text: 'rolls again' }, BORN).recorded, true);
  const two = chat.asideChain(P, 'casey', true);
  assert.equal(two.length, 2, 'the second rollover cut the chain at the undated file');
  assert.equal(two[0].messages[0].text, 'u0', 'the undated file is not the oldest in the chain');
  assert.equal(two[1].messages.length, chat.MAX_MESSAGES);

  // Once the chain is in undated files only undated files may follow: a file behind the undated one is refused
  // whatever its date, even THIS conversation's own date (a dated file cannot be older than an undated one of the
  // same conversation). Checked on the reading walk and on the counting walk, cached and not.
  const kind = '.' + now.continues.split('.').pop();
  const undatedPath = path.join(path.dirname(file), now.continues);
  for (const date of ['2025-01-01T00:00:00.000Z', BORN]) {
    const foreign = path.basename(file) + '.behind' + date.replace(/[^0-9]/g, '') + kind;
    fs.writeFileSync(path.join(path.dirname(file), foreign),
      JSON.stringify({ project: P, agent: 'casey', projectBornAt: date, messages: [{ text: 'not this conversation' }] }));
    fs.writeFileSync(undatedPath, JSON.stringify({ ...aside, continues: foreign }));
    const guarded = chat.asideChain(P, 'casey', true);
    assert.ok(guarded.every((a) => a.messages.every((m) => m.text !== 'not this conversation')), `the chain followed an undated file into one dated ${date}`);
    assert.equal(guarded.length, 2, `the guard cut more than the file dated ${date}`);
    assert.equal(chat.asideChain(P, 'casey', false).length, 2, `the counting walk followed into the file dated ${date}`);
    assert.equal(chat.asideChain(P, 'casey', false).length, 2, `the cached counting walk followed into the file dated ${date}`);
  }
});

test('kosmos#5900 residuals, pinned so a change to either is deliberate', () => {
  const full = (P, born) => {
    const file = chat.threadFile(P, 'casey');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const many = Array.from({ length: chat.MAX_MESSAGES }, (_, i) => ({ at: new Date().toISOString(), text: P + i }));
    fs.writeFileSync(file, JSON.stringify({ project: P, agent: 'casey', ...(born ? { projectBornAt: born } : {}), messages: many }));
    return file;
  };
  // 1. A project from before dates, deleted and re-created under its name (a new date), reads the old conversation:
  //    readThread adopts an undated file, and the chain now reaches its undated earlier file too.
  const OLD = 'reborn-undated-5900';
  full(OLD, null);
  assert.equal(chat.appendMessage(OLD, 'casey', { text: 'old rolls over undated' }).recorded, true);
  assert.equal(chat.readThread(OLD, 'casey').projectBornAt, null, 'premise: the old conversation is still undated');
  assert.equal(chat.appendMessage(OLD, 'casey', { text: 'the re-created project speaks' }, '2026-09-01T00:00:00.000Z').recorded, true);
  assert.deepEqual(chat.asideChain(OLD, 'casey', false).map((a) => a.count), [chat.MAX_MESSAGES],
    'a re-created pre-date project no longer reaches the old undated file (the accepted residual changed)');

  // 2. A lost current file of a conversation dated after it rolled over does NOT reattach to its undated earlier file:
  //    newestOwnAside keeps the strict date match, because relaxing it would let a re-created project's lost file adopt one.
  const LOST = 'lost-undated-5900';
  const file = full(LOST, null);
  assert.equal(chat.appendMessage(LOST, 'casey', { text: 'rolls over' }, '2026-08-01T00:00:00.000Z').recorded, true);
  fs.rmSync(file);
  assert.equal(chat.appendMessage(LOST, 'casey', { text: 'after a loss' }, '2026-08-01T00:00:00.000Z').recorded, true);
  assert.equal(chat.readThread(LOST, 'casey').continues, null,
    'a lost file reattached to an undated earlier file (the strict newestOwnAside residual changed)');
});

test('a recording failure NEVER throws, so a delivered message cannot come back looking undelivered', () => {
  const kept = chat.appendMessage('../hostile', 'casey', { text: 'hi', delivery: { state: chat.DELIVERY.PLACED } });
  assert.equal(kept.recorded, false);
  assert.match(kept.because, /not a project we can read/);
});

/* ── who answers ─────────────────────────────────────────────────────────── */

/**
 * The members a project row really produces, for a fleet the real engine
 * classified. `defaultAgentFor` reads `role`, which `describe` only started
 * carrying for this feature — so building these by hand would be exactly the
 * "measuring a world the producer does not produce" failure that cost this
 * codebase a whole branch.
 */
function membersOf(board, names) {
  return projects.describe({
    id: 'p', name: 'P', folder: SANDBOX, agents: names,
    everSeen: Object.fromEntries(names.map((n) => [n, true])), told: {},
  }, board.agents).agents;
}

test('the thread opens on the project’s manager, read off the real card', () => {
  withFleet([
    fleet.agent('nils', { displayName: 'Nils', role: 'researcher', state: 'idle' }),
    fleet.agent('mara', { displayName: 'Mara', role: 'project manager', state: 'idle' }),
    fleet.agent('casey', { displayName: 'Casey', role: 'writer', state: 'idle' }),
  ], (board) => {
    const members = membersOf(board, ['nils', 'mara', 'casey']);
    // The control: the roles really did come through, so a green result cannot
    // be "nobody had a role and the first one won by default".
    assert.equal(members.find((m) => m.sessionName === 'mara').role, 'project manager');
    assert.equal(chat.defaultAgentFor(members), 'mara');
  });
});

test('with no manager on the project, the first agent answers', () => {
  withFleet([
    fleet.agent('nils', { displayName: 'Nils', role: 'researcher', state: 'idle' }),
    fleet.agent('casey', { displayName: 'Casey', role: 'writer', state: 'idle' }),
  ], (board) => {
    assert.equal(chat.defaultAgentFor(membersOf(board, ['nils', 'casey'])), 'nils');
  });
});

test('a stranger holding a manager’s name does not inherit the manager’s role, or the message', () => {
  /**
   * ⚠️ THE BORROWED-NAME SHAPE, pointed at who a message is addressed to. The
   * real `mara`'s instruction file stays on disk; a stranger's `tmux new -s
   * mara` then holds the name. `describe` withholds the role for an untied
   * card, so the stranger cannot be preselected as "the manager", and
   * `addressable` refuses the send outright.
   *
   * ⚠️ THE CONTROL COMES FIRST, and without it this proves nothing: `role:
   * null` is also what an agent with no instruction file at all produces. So
   * the tied card is asserted to read the role BEFORE the untied one is
   * asserted not to. Assert presence before absence.
   */
  withFleet([
    fleet.agent('mara', { displayName: 'Mara', role: 'project manager', state: 'idle' }),
  ], (board) => {
    assert.equal(membersOf(board, ['mara']).find((m) => m.sessionName === 'mara').role, 'project manager');
  });
  // Same name, same file on disk, a session that is not ours.
  withFleet([fleet.stranger('mara', { state: 'working' })], (board) => {
    assert.equal(membersOf(board, ['mara']).find((m) => m.sessionName === 'mara').role, null);
    const tmux = arm([]);
    assert.equal(chat.deliver('mara', 'hello', board.agents).state, chat.DELIVERY.COULD_NOT);
    assert.equal(tmux.sends().length, 0);
  });
});

test('describe’s OWN role gate bites: an untied card CARRYING a role still reads null', () => {
  /**
   * ⚠️ A PRODUCED CARD WITH ONE FIELD FLIPPED, and the flip is the point.
   * status.js nulls `role` and `profile` on every untied card before
   * describe runs, so the borrowed-name test above stays green with
   * describe's own gate deleted (measured: ungating `role` fails nothing in
   * the whole suite) -- the shape only the gate can refuse, untied AND
   * role-bearing, is one today's producer never emits. So it is made from a
   * REAL card: the fleet produces mara tied with her role populated, and
   * only `isNamedOurs` is flipped. That is what defence-in-depth means, and
   * a guard nothing can fail is not one: the day status.js stops nulling
   * upstream, this is the test that notices describe was leaning on it.
   */
  withFleet([
    fleet.agent('mara', { displayName: 'Mara', role: 'project manager', state: 'working' }),
  ], (board) => {
    const real = board.agents.find((a) => a.sessionName === 'mara');
    // Presence controls: the produced card really is tied, role-bearing, and
    // read through -- so the nulls below are the gate refusing, not dead
    // fields or an upstream null arriving pre-stripped.
    assert.equal(real.isNamedOurs, true, 'control: the produced card is ours');
    assert.equal(membersOf(board, ['mara']).find((m) => m.sessionName === 'mara').role,
      'project manager', 'control: tied, the role is read');
    const flipped = [{ ...real, isNamedOurs: false }];
    const row = projects.describe({
      id: 'p', name: 'P', folder: SANDBOX, agents: ['mara'],
      everSeen: { mara: true }, told: {},
    }, flipped).agents.find((m) => m.sessionName === 'mara');
    assert.equal(row.role, null, 'an untied card’s role must not decide who a message goes to');
    assert.equal(row.state, 'unknown');
    assert.equal(row.tied, false);
  });
});

test('#4557: the thread opens on the member the others report to, not the first role that says manager', () => {
  /* April (#4555 review): a seeded Marketing team's room opened on the Social Media Manager, not the CMO
     everyone reports to. Real produced cards; only profile.reportsTo is set, where create.js stores it. */
  withFleet([
    fleet.agent('sam', { displayName: 'Sam', role: 'Social Media Manager', state: 'idle' }),
    fleet.agent('cora', { displayName: 'Cora', role: 'Chief Marketing Officer', state: 'idle' }),
    fleet.agent('wes', { displayName: 'Wes', role: 'Writer', state: 'idle' }),
  ], (board) => {
    const reports = { sam: 'cora', wes: 'Cora' }; // the case of the stored name does not matter
    const agents = board.agents.map((a) => (reports[a.sessionName]
      ? { ...a, profile: { ...(a.profile || {}), reportsTo: reports[a.sessionName] } } : a));
    const members = projects.describe({
      id: 'p', name: 'P', folder: SANDBOX, agents: ['sam', 'cora', 'wes'],
      everSeen: { sam: true, cora: true, wes: true }, told: {},
    }, agents).agents;
    // Controls: the reports came through describe, and the role rule alone WOULD pick sam.
    assert.equal(members.find((m) => m.sessionName === 'sam').reportsTo, 'cora');
    assert.equal(chat.looksLikeManager('Social Media Manager'), true);
    assert.equal(chat.defaultAgentFor(members), 'cora');
    // With no reports on the project, the old rule stands.
    assert.equal(chat.defaultAgentFor(members.map((m) => ({ ...m, reportsTo: null }))), 'sam');
    // An untied card's reportsTo is not read, like its role.
    const untied = agents.map((a) => (a.sessionName === 'sam' ? { ...a, isNamedOurs: false } : a));
    const row = projects.describe({
      id: 'p', name: 'P', folder: SANDBOX, agents: ['sam'], everSeen: { sam: true }, told: {},
    }, untied).agents[0];
    assert.equal(row.reportsTo, null);
  });
});

test('#4557: most reports wins, and a tie keeps the project order', () => {
  const m = (sessionName, reportsTo, role) => ({ sessionName, reportsTo: reportsTo || null, role: role || null });
  assert.equal(chat.defaultAgentFor([m('a', 'c'), m('b', 'd'), m('c'), m('d'), m('e', 'd')]), 'd');
  assert.equal(chat.defaultAgentFor([m('a', 'c'), m('b', 'd'), m('c'), m('d')]), 'c');
  // Reporting to someone NOT on the project does not make anybody the head.
  assert.equal(chat.defaultAgentFor([m('a', 'zed'), m('b', null, 'project manager')]), 'b');
});

test('a project with nobody on it has nobody to address', () => {
  assert.equal(chat.defaultAgentFor([]), null);
  assert.equal(chat.defaultAgentFor(null), null);
});

test('the manager match is loose on purpose: a role is a sentence somebody typed, not an enum', () => {
  // Being wrong here costs a preselected dropdown entry, changeable in one
  // click. Being strict costs the person the default the screen exists for.
  assert.ok(chat.looksLikeManager('Project manager'));
  assert.ok(chat.looksLikeManager('PM'));
  assert.ok(chat.looksLikeManager('ops manager'));
  assert.ok(chat.looksLikeManager('project lead'));
  assert.ok(!chat.looksLikeManager('researcher'));
  assert.ok(!chat.looksLikeManager(''));
  assert.ok(!chat.looksLikeManager(null));
});

/* ── three states, and the fact that separates them ──────────────────────── */

/**
 * ⚠️ THE INVARIANT, ASSERTED AS AN INVARIANT rather than as a list of cases.
 *
 * `could_not` means NOTHING of the person's text reached the pane, so
 * re-sending is safe and is what they should do. Anything else that went wrong
 * is `unconfirmed`. An enumeration of today's failure paths would go on passing
 * the day somebody adds a fourth one on the wrong side of that line; this
 * asserts the line itself, over every outcome the seam can produce.
 */
test('could_not NEVER means "we typed it and cannot tell": that is what unconfirmed is for', () => {
  // #3419: the body now goes in as set-buffer → paste-buffer → Enter (three
  // tmux calls), so each row scripts answers in THAT order. A set-buffer or
  // paste-buffer that refused or never ran pasted nothing (COULD_NOT, safe to
  // re-send); one that timed out MAY have landed (UNCONFIRMED); the Enter arm is
  // unchanged (a failed submit is UNCONFIRMED, the text may be in the composer).
  const outcomes = [
    ['set-buffer refused — text never pasted', [refused("can't find pane")], chat.DELIVERY.COULD_NOT, 0],
    ['tmux could not be run at all', [neverRan()], chat.DELIVERY.COULD_NOT, 0],
    ['paste-buffer refused — text never pasted', [ok(), refused('no current session')], chat.DELIVERY.COULD_NOT, 0],
    ['the paste did not answer — it may have landed', [ok(), timedOut()], chat.DELIVERY.UNCONFIRMED, 1],
    ['the text landed and Enter was refused', [ok(), ok(), refused('no current session')], chat.DELIVERY.UNCONFIRMED, 1],
    ['the text landed and Enter did not answer', [ok(), ok(), timedOut()], chat.DELIVERY.UNCONFIRMED, 1],
    ['the text landed and Enter could not be run', [ok(), ok(), neverRan()], chat.DELIVERY.UNCONFIRMED, 1],
    ['all three went through', [ok(), ok(), ok()], chat.DELIVERY.PLACED, 1],
  ];
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    for (const [what, answers, expected, mayHaveLanded] of outcomes) {
      chat.resetForTests();
      arm(answers.slice());
      const verdict = chat.deliver('casey', 'hello', board.agents);
      assert.equal(verdict.state, expected, `${what}: expected ${expected}, got ${verdict.state}`);
      // The invariant, stated the other way round: a could_not is only allowed
      // where nothing could possibly be on that screen.
      if (verdict.state === chat.DELIVERY.COULD_NOT) {
        assert.equal(mayHaveLanded, 0,
          `${what}: answered could_not for a send whose text may have reached the pane`);
      }
    }
  });
});

test('every refusal BEFORE the first keystroke is could_not, because re-sending is the right thing to do', () => {
  // Nothing was typed on any of these paths, so the person should send again —
  // and the verdict has to be the one that says so.
  withFleet([
    fleet.agent('casey', { state: 'stopped' }),
    fleet.agent('mara', { state: 'needs_you', inMode: '1' }),
  ], (board) => {
    const before = [
      ['an empty message', () => chat.deliver('casey', '   ', board.agents)],
      ['a roster we could not read', () => chat.deliver('casey', 'hi', null)],
      ['a name we cannot see', () => chat.deliver('nobody', 'hi', board.agents)],
      ['a pane with no Claude in it', () => chat.deliver('casey', 'hi', board.agents)],
      ['a pane in copy-mode', () => chat.deliver('mara', 'hi', board.agents)],
    ];
    for (const [what, send] of before) {
      chat.resetForTests();
      const tmux = arm([]);
      assert.equal(send().state, chat.DELIVERY.COULD_NOT, what);
      assert.equal(tmux.sends().length, 0, `${what}: something was typed on a path that refuses`);
    }
  });
});

test('an unconfirmed send states the FACT and hedges it, and leaves the instruction to the screen', () => {
  /**
   * ⚠️ TWO THINGS, and the second is a division of labour worth keeping.
   *
   * The sentence this replaced was "it is sitting there unsent" — a settled
   * claim about where somebody's words are, made in the exact case where we
   * could not read the pane to find out. It hedges now.
   *
   * And it stops there. A first version also appended "Its screen is below;
   * look there before sending it again", which is an instruction from a module
   * that does not know what is on the screen — and the page adds its own, so
   * the person got three clauses pointing at three different places. The engine
   * says what happened; the page says what to do about it, once. That split is
   * asserted from both ends: here, and in `docs/browser-checks/render-thread.js`.
   */
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    // set-buffer OK, paste-buffer OK, then the submit Enter is refused.
    arm([ok(), ok(), refused("can't find pane: =casey-discord:0.0")]);
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.UNCONFIRMED);
    assert.match(verdict.because, /may be sitting in its composer unsent/);
    assert.match(verdict.because, /can't find pane/, 'and it still carries what tmux said');
    assert.ok(!/\bis sitting there\b/.test(verdict.because),
      'it states where the words are as a certainty');
    assert.ok(!/screen is below|look there|conversation above/i.test(verdict.because),
      'the engine is telling the person where to look, which is the page’s job and the page also does it');
  });
});

test('a timeout is not a spawn failure, and only one of them may say nothing was typed', () => {
  // ⚠️ Both arrive as `ran: false` from execFileSync, and collapsing them is
  // what turns "tmux was slow" into "your message did not arrive". The engine
  // reads `spawnFailed`, which is set from the SIGNAL rather than inferred from
  // a null exit status.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    chat.resetForTests(); arm([timedOut()]);
    assert.equal(chat.deliver('casey', 'hi', board.agents).state, chat.DELIVERY.UNCONFIRMED);
    chat.resetForTests(); arm([neverRan()]);
    const failed = chat.deliver('casey', 'hi', board.agents);
    assert.equal(failed.state, chat.DELIVERY.COULD_NOT);
    // The spawn-fail arm's paneNote, the third of the three (round 24).
    assert.equal(failed.paneNote, 'it was sitting at its prompt');
    // ⚠️ The spawn-fail sentence keeps the caller's clause (round 20): the
    // clause is what says nothing was typed, and the raw error alone
    // ("ENOENT") sent the reader hunting with no verdict attached.
    assert.ok(failed.because.includes('we could not'), failed.because);
    assert.ok(failed.because.includes('ENOENT'), failed.because);
  });
});

/* ── what the pane was doing when we typed ───────────────────────────────── */

test('the verdict carries what the agent was doing, taken from the board’s own verdict', () => {
  /**
   * ⚠️ WHY THIS LINE EXISTS. "Placed into casey's session just now" is exactly
   * true and invites the wrong inference — that casey is reading it. A Claude
   * that is mid-task does not consume its composer until it finishes, so the
   * message sits there, and without this the person waits, sees nothing, and
   * concludes the feature is broken.
   */
  withFleet([fleet.agent('casey', { state: 'working' })], (board) => {
    arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'have a look at the lease', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    // ⚠️ Against the card the fixture really produced, so the thread and the
    // agent's own card cannot disagree about what it was doing.
    assert.equal(verdict.paneState, board.card('casey').state);
    assert.equal(verdict.paneState, 'working');
    assert.match(verdict.paneNote, /mid-task/);
    assert.match(verdict.paneNote, /will not read this until it finishes/);
  });
});

test('an idle agent says so, so the two cases are told apart rather than both going unsaid', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.paneState, 'idle');
    assert.match(verdict.paneNote, /sitting at its prompt/);
    assert.ok(!/mid-task/.test(verdict.paneNote));
  });
});

test('answering a question says what was OBSERVED, not what the keystroke did to it', () => {
  // "It was waiting on an answer when this was sent" is a claim about a screen
  // we read. "This answered its question" would be a claim about what a TUI did
  // with a keystroke, which nobody watched.
  withFleet([fleet.agent('mara', { state: 'needs_you' })], (board) => {
    arm([ok(), ok()]);
    const verdict = chat.deliver('mara', '1', board.agents);
    assert.equal(verdict.paneState, 'needs_you');
    assert.match(verdict.paneNote, /waiting on an answer when this was sent/);
    assert.ok(!/answered/.test(verdict.paneNote), 'it claims the keystroke answered the question');
  });
});

test('a state we could not read gets a sentence too, and never renders as an idle one', () => {
  // `unknown` is the state that must never read as fine, and silence here would
  // render identically to an agent sitting quietly at its prompt.
  const said = chat.waitingNote('unknown');
  assert.match(said, /could not tell what it was doing/);
  assert.notEqual(said, chat.waitingNote('idle'));
  // And an unrecognised value from a future detector falls to the same honest
  // answer rather than to nothing at all.
  assert.equal(chat.waitingNote('some_future_state'), said);
  assert.equal(chat.waitingNote(null), said);
});

test('#3410 connection_lost gets its own waiting note, not the "could not tell" default', () => {
  const said = chat.waitingNote('connection_lost');
  assert.match(said, /lost its connection to the internet/,
    'a wedged agent whose connection loss the board KNOWS must not read "we could not tell"');
  assert.doesNotMatch(said, /could not tell what it was doing/);
  // The unsure vs certain phrasing branches like rate_limited/auth_failed do
  // (`unsure` = outcome === DELIVERY.UNCONFIRMED).
  const unsureNote = chat.waitingNote('connection_lost', chat.DELIVERY.UNCONFIRMED);
  const certainNote = chat.waitingNote('connection_lost');
  assert.notEqual(unsureNote, certainNote,
    'the unsure and certain phrasings must differ, matching the rate_limited/auth_failed cases');
  assert.match(certainNote, /until it reconnects/);
});

test('#1889: the background-wait note survives the WHOLE PATH, card to sentence', () => {
  /*
   * 🛑 THE SIBLING ROW BELOW CALLS `waitingNote(..., true)`, WHICH TESTS THE
   * FUNCTION AND NOT THE PATH -- exactly what this file's own header forbids
   * ("EVERY CARD COMES FROM `test-support/fleet`, never from an object").
   *
   * Measured before this row existed: hard-coding `stateBackgroundWait: false` at
   * BOTH card builders in status.js left all 296 tests in this repo green, while
   * every pane on a background wait went back to being told "it will not read
   * this until it finishes". The entire user-visible half of the feature could be
   * removed with no signal, because nothing connected the field's PRODUCER to its
   * CONSUMER. Two publish sites, one reader, zero assertions.
   *
   * ⭐ A FIELD IS NOT COVERED BY TESTING THE FUNCTION THAT READS IT. The seam that
   * breaks is the one between the two, and only a test that crosses it can see.
   */
  const wait = ['✻ Waiting for 1 background agent to finish', '',
    '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');

  withFleet([fleet.agent('casey', { state: 'working', screen: wait })], (board) => {
    /* The PRODUCER half: a real card, built by snapshot(), carries the flag. */
    const card = board.card('casey');
    assert.equal(card.stateBackgroundWait, true,
      'the card built from a background-wait pane did not publish the flag');
    assert.equal(card.state, 'working',
      'the fixture stopped being a background wait, so the row below proves nothing');

    /* The CONSUMER half, through deliver(), not through waitingNote(). */
    /* 📌 THE NOTE IS `paneNote`, NOT `because`. My first version of this row
       asserted `because` and went red, and `because` is null on a successful
       delivery, so it read exactly like the feature being broken end to end. The
       code was right and the assertion was aimed at the wrong field. Checked
       which of the harness and the product was wrong BEFORE believing the red. */
    const tmux = arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'have a look at the lease', board.agents);
    assert.equal(verdict.paneState, 'working', 'the delivery did not read the pane as working');
    assert.doesNotMatch(String(verdict.paneNote || ''), /will not read this until it finishes/,
      'a pane at its prompt was told through the real path that its message would go unread');
    assert.match(String(verdict.paneNote || ''), /background agent/,
      'the delivered note lost the background-wait sentence somewhere between card and text');
    void tmux;
  });

});

/* CONTROL FOR THE ROW ABOVE, IN ITS OWN BLOCK ON PURPOSE. `chat.resetForTests()`
   runs in `beforeEach`, not between two `withFleet` calls, so a second delivery to
   the same name inside one test does not start from a clean seam. Splitting it is
   what makes the control a control rather than a second measurement of whatever
   the first delivery left behind. */
test('#1889: CONTROL, an ordinary mid-turn pane keeps the old sentence on the same path', () => {
  withFleet([fleet.agent('casey', { state: 'working' })], (board) => {
    assert.equal(board.card('casey').stateBackgroundWait, false,
      'an ordinary working pane claimed a background wait');
    arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'have a look at the lease', board.agents);
    /* 🛑 ASSERT THE VERDICT BEFORE THE SENTENCE. `waitingNote` deliberately DROPS
       the settled-fact clause on an UNCONFIRMED delivery, so a fixture that fails
       to deliver produces "it was mid-task" and this row reds as though the
       feature were broken. Naming the verdict first makes a harness problem say
       so instead of impersonating a product one. */
    assert.equal(verdict.state, chat.DELIVERY.PLACED,
      'the fixture did not place the message (verdict: ' + verdict.state + '), so the sentence below is the wrong one to read');
    assert.match(String(verdict.paneNote || ''), /will not read this until it finishes/,
      'the ordinary mid-turn sentence was lost, so the background-wait row proves nothing');
  });
});

test('#1889: a pane waiting on a BACKGROUND agent is not told it will go unread', () => {
  /*
   * 🛑 ONE `working` MEANS THE OPPOSITE OF THE OTHER, FOR THIS SENTENCE.
   *
   * #1889 made a pane classify `working` when its screen shows
   * `✻ Waiting for N background agents to finish`. That row means the parent's
   * own turn has ENDED and its REPL is at its prompt, so the composer takes the
   * text immediately. The unqualified WORKING sentence told the person the exact
   * opposite, and they wait on a message that was already read.
   *
   * This is the only one of that family a PERSON reads. The sibling fixes went
   * into `reconcileReport` rule 5 (a decayed report is not a broken reporter) and
   * into #1921's account badge (a frozen wait row is not a witnessed request).
   */
  /* 📌 `backgroundWait` IS THE FOURTH ARGUMENT, NOT THE THIRD. #2107 landed
     `runner` at position 3 while this branch was open, and both were written as
     "the third parameter" independently. The landed one kept its slot.
     ⚠️ THE COLLISION IS SILENT AT THE CALL SITE: `true` in the runner slot still
     runs, `runner === 'codex'` is merely false, and `backgroundWait` arrives
     undefined, so the wrong sentence is produced by a call that throws nothing.
     A positional API with compatible types cannot report its own misuse. */
  const busy = chat.waitingNote('working', chat.DELIVERY.PLACED);
  const bg = chat.waitingNote('working', chat.DELIVERY.PLACED, null, true);

  assert.match(busy, /will not read this until it finishes/,
    'the ordinary mid-turn sentence changed; this row exists to keep it');
  assert.doesNotMatch(bg, /will not read this until it finishes/,
    'a pane at its prompt was told its message would go unread');
  assert.match(bg, /background agent/,
    'the background-wait sentence does not say what it saw');
  assert.notEqual(bg, busy);

  /* 🛑 POLARITY. Absence must keep the OLD sentence, never select the new branch:
     a card built by any path that does not set the field would otherwise flip to
     a claim nobody measured. All three falsey spellings pinned. */
  for (const absent of [undefined, null, false]) {
    assert.equal(chat.waitingNote('working', chat.DELIVERY.PLACED, null, absent), busy,
      'a missing background-wait flag selected the background-wait sentence: ' + String(absent));
  }

  /* And the UNCONFIRMED verdict still drops the settled-fact clause on this arm
     too, the same rule the ordinary WORKING arm follows: we cannot say where a
     message IS when we do not know it arrived. */
  const unsure = chat.waitingNote('working', chat.DELIVERY.UNCONFIRMED, null, true);
  assert.match(unsure, /background agent/);
  assert.doesNotMatch(unsure, /pick this up now/,
    'an unconfirmed delivery still claimed where the message ended up');
});

test('a rate-limited agent is told apart from a busy one, because the wait has a different cause', () => {
  assert.match(chat.waitingNote('rate_limited'), /usage limit/);
  assert.notEqual(chat.waitingNote('rate_limited'), chat.waitingNote('working'));
});

test('#874: an agent whose sign-in failed is told apart from "we could not tell", and from a usage limit', () => {
  // Before this fix, an auth-failed agent fell to the default arm
  // ('we could not tell what it was doing') -- exactly the case where the
  // most was actually known: its Claude sign-in was rejected.
  const said = chat.waitingNote('auth_failed');
  assert.match(said, /sign-in/);
  assert.notEqual(said, chat.waitingNote('unknown'));
  assert.notEqual(said, chat.waitingNote('rate_limited'));
  assert.match(chat.waitingNote('auth_failed', chat.DELIVERY.PLACED), /will not act on this/);
  assert.equal(chat.waitingNote('auth_failed', chat.DELIVERY.UNCONFIRMED), 'its Claude sign-in was not working');
});

test('#2093: a codex agent auth_failed note names OpenAI, not Claude (cross-provider copy leak)', () => {
  // #2093 makes a dead codex agent reach AUTH_FAILED; before the runner arg this note hardcoded
  // "Claude", the exact cross-provider mislabel #2107 tracks. It must match the board's own copy.
  assert.equal(
    chat.waitingNote('auth_failed', chat.DELIVERY.UNCONFIRMED, 'codex'),
    'its OpenAI sign-in was not working');
  assert.match(
    chat.waitingNote('auth_failed', chat.DELIVERY.PLACED, 'codex'),
    /OpenAI sign-in was not working, so it will not act/);
  // A claude runner (and an absent runner, back-compat) still says Claude.
  assert.match(chat.waitingNote('auth_failed', chat.DELIVERY.UNCONFIRMED, 'claude'), /Claude sign-in/);
  assert.match(chat.waitingNote('auth_failed', chat.DELIVERY.UNCONFIRMED), /Claude sign-in/);
});

test('#874: test-support/fleet arranges an auth_failed agent for real, not just a hand-built card', () => {
  // Found in challenge-loop review: SCREEN (test-support/fleet.js) had no
  // entry for the new state, so `fleet.agent('x', { state: 'auth_failed' })`
  // would have fed classify() a null screen (an unreadable pane) and
  // install()'s own verify() step would throw loudly -- not silently wrong,
  // but not usable either. This proves the fixture now works end to end,
  // through the real classifier, the same way every other state in
  // test-support/fleet.js's SCREEN map is proven.
  withFleet([fleet.agent('roger', { state: 'auth_failed' })], (board) => {
    const card = board.card('roger');
    assert.equal(card.state, 'auth_failed');
    assert.equal(card.stateConfidence, 'scraped');
    assert.match(card.stateEvidence, /OAuth access token is invalid/);
  });
});

test('the note is kept WITH the message, so "why did nothing happen" is answerable later', () => {
  const kept = chat.appendMessage('notes', 'casey', {
    text: 'have a look at the lease',
    delivery: {
      state: chat.DELIVERY.PLACED,
      because: null,
      paneState: 'working',
      paneNote: chat.waitingNote('working'),
    },
  });
  assert.equal(kept.recorded, true);
  const back = chat.readThread('notes', 'casey').messages[0];
  assert.equal(back.delivery.paneState, 'working');
  assert.match(back.delivery.paneNote, /mid-task/);
});

test('a slow tmux and a missing tmux are told apart from what execFileSync REALLY throws', () => {
  /**
   * ⚠️ AGAINST REAL ERRORS, not a fixture of what I remember Node throwing.
   * The whole three-state distinction rests on this one boolean, and both of
   * the cases it separates arrive with `status: null` — so a check written from
   * memory, on the exit status or on `killed`, would have called a slow tmux a
   * missing one and reported a delivered message as undelivered.
   *
   * These throw for real, here, so the day Node changes shape this fails
   * instead of quietly reclassifying every timeout.
   */
  const { execFileSync } = require('node:child_process');
  const caught = (fn) => { try { fn(); return null; } catch (err) { return err; } };
  /* kosmos#9265: stand-ins every host has (this ran on POSIX paths only: /definitely/not/tmux, /etc/hosts, /bin/sleep).
     The errors are still thrown for real, by the platform's own spawn. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-spawn-9265-'));
  try {
    const missingPath = path.join(dir, 'no-such-tmux');
    assert.equal(fs.existsSync(missingPath), false, 'CONTROL: the missing binary really is missing');
    const missing = caught(() => execFileSync(missingPath, ['x'], { encoding: 'utf8', timeout: 5000 }));
    assert.ok(missing, 'the control: running a binary that is not there has to throw');
    assert.equal(chat.spawnFailure(missing), true, 'a binary that does not exist did start something');

    const textFile = path.join(dir, 'hosts.txt');   // a plain text file: no exec bit on POSIX, no program on Windows
    fs.writeFileSync(textFile, '127.0.0.1 localhost\n', { mode: 0o644 });
    const notExecutable = caught(() => execFileSync(textFile, [], { encoding: 'utf8', timeout: 5000 }));
    assert.ok(notExecutable, 'the control: running a non-executable has to throw');
    assert.equal(chat.spawnFailure(notExecutable), true);

    // ⚠️ THE ONE THAT MATTERS. A process killed at the timeout WAS RUNNING, and
    // may have done its work before we gave up on it.
    const slow = caught(() => execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { encoding: 'utf8', timeout: 200 }));
    assert.ok(slow, 'the control: a command that outlives its timeout has to throw');
    assert.equal(chat.spawnFailure(slow), false,
      'a tmux that was merely slow is being reported as one that never ran');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/* ── the window between authorising a send and making it ─────────────────── */

/**
 * ⚠️ WHAT THESE ARE ABOUT. `addressable` reads a roster SNAPSHOT taken at the
 * top of the request, and `snapshot()` fans out one capture-pane per agent on
 * the machine before this function is reached — so the authorisation is already
 * hundreds of milliseconds old. Both things it checked can stop being true in
 * that window, and a person scrolling their own terminal is enough to do it.
 */
test('deliver REFUSES a bad message itself, before any tmux call, whoever the caller is', () => {
  // Round 16: nulling deliver's own messageProblem gate left the suite
  // green -- the empty-message refusal was only ever asserted against the
  // ROUTE's separate pre-check, and deliver is exported, so a future second
  // caller would not inherit it. This gate is the last thing between an
  // empty or control-character message and send-keys '' plus a separate
  // Enter: a bare submit into a live composer, taking the highlighted
  // default on the exact permission prompt this feature exists for.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    // Presence control first: a valid message on this same fixture DOES send.
    let tmux = arm([ok(), ok()]);
    assert.equal(chat.deliver('casey', 'hello', board.agents).state, chat.DELIVERY.PLACED);
    assert.ok(tmux.sends().length > 0, 'control: the fixture can deliver at all');
    for (const bad of ['', '   \n  ', 'cancel \u001b[A this', 'x'.repeat(chat.MAX_TEXT + 1)]) {
      chat.resetForTests();
      tmux = arm([ok(), ok()]);
      const verdict = chat.deliver('casey', bad, board.agents);
      assert.equal(verdict.state, chat.DELIVERY.COULD_NOT, JSON.stringify(bad.slice(0, 20)));
      assert.ok(verdict.because, 'and it says why');
      assert.equal(tmux.sends().length, 0, 'nothing may reach the pane for ' + JSON.stringify(bad.slice(0, 20)));
    }
  });
});

test('the pane is asked again immediately before typing, and the probe is read-only', () => {
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()]);
    assert.equal(chat.deliver('casey', 'hello', board.agents).state, chat.DELIVERY.PLACED);
    const first = tmux.calls[0];
    assert.equal(first[0], 'display-message');
    assert.equal(first[1], '-p');
    assert.equal(first[3], '=' + board.card('casey').target, 'the probe is pinned to the same exact pane');
    // ⚠️ Built from the engine's own column list, so a renamed column moves this
    // rather than leaving it asking tmux for a field that no longer exists.
    assert.equal(first[4], chat.VERIFY_FORMAT);
    assert.match(chat.VERIFY_FORMAT, /pane_current_command/);
    assert.match(chat.VERIFY_FORMAT, /pane_in_mode/);
    assert.match(chat.VERIFY_FORMAT, /kosmos_agent/);
    // ⚠️ THE SEPARATOR, as a literal. The equality above compares the argv
    // against the module's own constant, so it passes whatever the constant
    // contains -- round 14 changed the join to spaces and the suite stayed
    // green while every real probe on the machine would have come back as
    // one field and refused every send. TAB is what okProbe()'s fixture
    // answers with, so the two are pinned to each other here.
    assert.equal((chat.VERIFY_FORMAT.match(/\t/g) || []).length, 2,
      'the probe format must be tab-separated, one tab between each of the three fields');
    assert.ok(!/ /.test(chat.VERIFY_FORMAT), 'no space separator can sneak in beside the tabs');
  });
});

test('Claude exiting in the window is caught, so the message is never RUN as a shell command', () => {
  /**
   * ⚠️ THE WORST OUTCOME THIS FEATURE HAS. The roster said "agent"; by the time
   * we type, the pane is a shell — and a shell EXECUTES what it is sent. The
   * message somebody writes about deleting an old build is a sentence in a
   * composer and a command in a shell.
   */
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()], {
      probe: { ran: true, spawnFailed: false, status: 0, out: '-zsh\t\t0\n', err: '' },
    });
    const verdict = chat.deliver('casey', 'rm the old build', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT, 'a refusal here must read as safe to re-send');
    assert.match(verdict.because, /run as a command instead of read/);
    assert.equal(tmux.sends().length, 0, 'the message was typed into a shell');
  });
});

test('the person scrolling their own terminal in the window is caught, and told apart from the above', () => {
  // Copy-mode is the quiet one: tmux answers success and the keystrokes go to
  // copy-mode bindings, so without this the screen would report `placed` for a
  // message that reached nothing.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()], {
      probe: { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t1\n', err: '' },
    });
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /scrolled back/);
    assert.ok(!/run as a command/.test(verdict.because), 'the two causes are collapsed into one sentence');
    assert.equal(tmux.sends().length, 0);
  });
});

test('a session that stops being ours in the window is caught by the claim, not just by the name', () => {
  // ⚠️ A CLAIM NAMING SOMEBODY ELSE is somebody else's claim. This fleet's
  // sessions are tied by the `-discord` suffix, so to exercise the claim arm the
  // fixture uses a session tied by claim alone — and the probe answers with a
  // claim for a different agent, which is what a stranger's session looks like.
  withFleet([fleet.agent('casey', { state: 'idle', ours: 'claim' })], (board) => {
    // The control: with its own claim back, the same fleet sends fine.
    const good = arm([ok(), ok()], {
      probe: { ran: true, spawnFailed: false, status: 0, out: '2.1.212\tcasey\t0\n', err: '' },
    });
    assert.equal(chat.deliver('casey', 'hello', board.agents).state, chat.DELIVERY.PLACED);
    assert.equal(good.pastes().length, 1, 'the text was pasted');
    assert.deepEqual(good.sends()[0].slice(-1), ['Enter'], 'and submitted');

    chat.resetForTests();
    const tmux = arm([ok(), ok()], {
      probe: { ran: true, spawnFailed: false, status: 0, out: '2.1.212\tsomebody-else\t0\n', err: '' },
    });
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /could not still tie its window to this agent/);
    assert.equal(tmux.sends().length, 0);
  });
});

test('a probe we could not run refuses the send rather than waving it through', () => {
  // Fails CLOSED, and it can afford to: nothing has been typed, so `could_not`
  // is both true and the verdict that tells the person to send again.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    for (const answer of [refused('no server running'), timedOut(), neverRan(),
      { ran: true, spawnFailed: false, status: 0, out: 'nonsense\n', err: '' },
      // ⚠️ TOO MANY fields, not just too few: an extra one shifts every value
      // by a column, so a claim would be read as a command.
      { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\textra\n', err: '' },
      // ⚠️ And TOO FEW as its own probe, refused by THIS guard with THIS
      // sentence. The 1-field 'nonsense' probe above is refused downstream by
      // isAgentPane, so relaxing the exact-length check to too-many-only
      // stayed green (round 14) while a short answer earned "its window was
      // scrolled back" -- a claim about a scroll state nothing observed. The
      // sentence is asserted below, not just the refusal.
      { ran: true, spawnFailed: false, status: 0, out: '2.1.212\tcasey\n', err: '' }]) {
      chat.resetForTests();
      const tmux = arm([ok(), ok()], { probe: answer });
      const verdict = chat.deliver('casey', 'hello', board.agents);
      assert.equal(verdict.state, chat.DELIVERY.COULD_NOT, JSON.stringify(answer));
      assert.equal(tmux.sends().length, 0, 'a send went out over a check that did not answer');
    }
    // The too-few sentence, pinned: it must be the shape refusal, never a
    // borrowed claim about scroll state (see the loop comment above).
    chat.resetForTests();
    arm([ok(), ok()], { probe: { ran: true, spawnFailed: false, status: 0, out: '2.1.212\tcasey\n', err: '' } });
    const short = chat.deliver('casey', 'hello', board.agents);
    assert.match(short.because, /shape we do not recognise/,
      'a short probe answer must be refused as a shape, not explained as a scroll state');
  });
});

test('the re-check uses the ENGINE’s rule, so it cannot drift from the one that authorised the send', () => {
  // A second copy of "is this pane typeable" is exactly the two-derivations
  // habit this codebase keeps paying for. `verifyAtSend` hands its fresh fields
  // to `status.isAgentPane`, and this pins that they agree about the same pane.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const card = board.card('casey');
    arm([], { probe: { ran: true, spawnFailed: false, status: 0, out: '-zsh\t\t0\n', err: '' } });
    assert.equal(chat.verifyAtSend(card).ok, false);
    chat.resetForTests();
    arm([], { probe: okProbe() });
    assert.equal(chat.verifyAtSend(card).ok, true);
    // And the engine agrees about the same two panes, read directly.
    assert.equal(status.isAgentPane({ name: 'casey', session: 'casey-discord', claim: '', command: '-zsh', inMode: '0' }), false);
    assert.equal(status.isAgentPane({ name: 'casey', session: 'casey-discord', claim: '', command: '2.1.212', inMode: '0' }), true);
  });
});

/* ── the same name is not the same project ───────────────────────────────── */

test('a NEW project that reuses a removed one’s name does not inherit its conversation', () => {
  /**
   * ⚠️ THE DEFECT: a project id is derived from its NAME, and removing a
   * project frees the id. Make "Henderson lease", say six things to Mara about
   * the lease, remove it, and make a new "Henderson lease" months later for a
   * different building — and the thread opened holding the old conversation,
   * under the new project's heading, as though it had been said about this
   * work. Nothing on screen would have suggested otherwise.
   */
  const born = '2026-01-01T00:00:00.000Z';
  chat.appendMessage('lease-reused', 'casey', {
    text: 'the north building lease',
    delivery: { state: chat.DELIVERY.PLACED },
  }, born);
  // The control: the SAME project reads its own messages back.
  assert.equal(chat.readThread('lease-reused', 'casey', born).messages.length, 1);

  // A different project that happens to have taken the same name.
  const reborn = '2026-08-01T00:00:00.000Z';
  assert.throws(() => chat.readThread('lease-reused', 'casey', reborn),
    (err) => err.code === 'OTHER_PROJECT');
});

test('and the earlier project’s words are KEPT, not deleted, when the new one starts writing', () => {
  const born = '2026-01-01T00:00:00.000Z';
  const reborn = '2026-08-01T00:00:00.000Z';
  chat.appendMessage('lease-kept', 'casey', {
    text: 'said to the FIRST project',
    delivery: { state: chat.DELIVERY.PLACED },
  }, born);
  const file = chat.threadFile('lease-kept', 'casey');

  const kept = chat.appendMessage('lease-kept', 'casey', {
    text: 'said to the SECOND project',
    delivery: { state: chat.DELIVERY.PLACED },
  }, reborn);
  assert.equal(kept.recorded, true, 'a refusal alone would leave the new project unable to keep anything');
  assert.match(kept.supersededBecause, /kept aside/);

  // The new project's thread holds only its own message.
  const now = chat.readThread('lease-kept', 'casey', reborn);
  assert.deepEqual(now.messages.map((m) => m.text), ['said to the SECOND project']);

  // ⚠️ AND NOTHING WAS DELETED. The earlier record is still on disk, beside the
  // new one, with every word in it.
  const aside = fs.readdirSync(path.dirname(file))
    .filter((f) => f.startsWith(path.basename(file)) && f.endsWith('.superseded'));
  assert.equal(aside.length, 1, 'the earlier project’s messages were deleted rather than kept');
  // ⚠️ The stamp sanitiser is pinned here (round 24): projectBornAt is an
  // ISO string, and unsanitised it puts colons into a filename -- the
  // exact Finder-renders-colon-as-slash hazard foldSeparators was extended
  // for one file over. Deleting the replace() was green until this line.
  assert.doesNotMatch(aside[0], /[:*?"<>|\\]/,
    `the aside filename carries filesystem-hostile characters: ${aside[0]}`);
  const was = JSON.parse(fs.readFileSync(path.join(path.dirname(file), aside[0]), 'utf8'));
  assert.deepEqual(was.messages.map((m) => m.text), ['said to the FIRST project']);
});

test('a record written before any of this existed is NOT refused, because we cannot tell', () => {
  // Every thread on disk today has no stamp. Inventing a mismatch for one would
  // refuse a conversation that is very probably this project's own.
  const file = chat.threadFile('legacy-thread', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    project: 'legacy-thread', agent: 'casey',
    messages: [{ at: new Date().toISOString(), text: 'from before', delivery: { state: 'placed' } }],
  }));
  const got = chat.readThread('legacy-thread', 'casey', '2026-08-01T00:00:00.000Z');
  assert.equal(got.messages.length, 1);
  assert.equal(got.projectBornAt, null);
});

test('an existing conversation is not re-stamped by a read that happened to know the date', () => {
  // Carrying the stored stamp forward keeps the record's own history true;
  // overwriting it would quietly re-attach it to whatever asked last.
  const file = chat.threadFile('stamp-keep', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    project: 'stamp-keep', agent: 'casey', projectBornAt: '2026-01-01T00:00:00.000Z',
    messages: [],
  }));
  chat.appendMessage('stamp-keep', 'casey', {
    text: 'another', delivery: { state: chat.DELIVERY.PLACED },
  }, '2026-01-01T00:00:00.000Z');
  const back = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(back.projectBornAt, '2026-01-01T00:00:00.000Z');
});

test('a message ending in a semicolon arrives WITH it: the chunk\'s final semicolon is escaped for tmux (#3419, #10395)', () => {
  /**
   * ⚠️ THIS TEST SAID THE HAZARD WAS GONE WITH THE PASTE TRANSPORT, AND IT WAS NOT (kosmos#10395). tmux reads a
   * semicolon that ENDS an argument as its command separator, for set-buffer after `--` as it did for `send-keys -l`.
   * The send-keys path escaped it to `\;`; that escape was dropped when the body moved to a paste (#3419; its code
   * and table were deleted in #5582), on the belief that a paste carries its content verbatim. This test then
   * asserted that belief on the ARGV, where the bare `;` was indeed present, and never on what tmux stored. Now the
   * argv carries `\;`, and pastedText() reads the arguments the way tmux does.
   */
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    const tmux = arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'const total = 0;', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    assert.equal(tmux.setBuffers()[0].slice(-1)[0], 'const total = 0\\;', 'the argument tmux is given ends in an escaped semicolon');
    assert.equal(tmux.pastedText(), 'const total = 0;', 'so what tmux stores is the whole message');
    // CONTROL: the argument as it used to be sent is stored one character short, by the same reading.
    assert.equal(tmux.storedChunk('const total = 0;'), 'const total = 0');
  });
});

test('a message of exactly ";" pastes the character, so the Enter is not a bare submit (#3419, #10395)', () => {
  /**
   * ⚠️ THE DANGEROUS HALF the old send-keys path had: `;` typed NOTHING (tmux ate it) and the separate Enter still
   * fired, so a bare submit landed on the permission prompt this feature exists for and took the highlighted default.
   * With the paste, a bare `;` argument is refused by tmux ("no data specified", measured), so nothing was pasted;
   * escaped as `\;` it is stored as the character, and the Enter submits the person's `;`.
   */
  withFleet([fleet.agent('casey', { state: 'needs_you' })], (board) => {
    const tmux = arm([ok(), ok()]);
    chat.deliver('casey', ';', board.agents);
    assert.equal(tmux.setBuffers()[0].slice(-1)[0], '\\;', 'the argument is the escaped semicolon');
    assert.equal(tmux.pastedText(), ';', 'the semicolon is actually pasted, not eaten');
    assert.equal(tmux.setBuffers().length, 1, 'one chunk carrying the ;');
    assert.deepEqual(tmux.sends()[0].slice(-1), ['Enter'], 'the control: the Enter still fires, now submitting the ;');
  });
});

test('the record and the screen keep the person’s own text, semicolon and all', () => {
  // The paste escapes a chunk's final `;` for tmux only (kosmos#10395), and the
  // stored/shown copy must stay the person's own text — a stray backslash
  // in their history, thread or length check would be the same defect.
  assert.equal(chat.cleanMessage('const total = 0;'), 'const total = 0;');
  assert.equal(chat.messageProblem(';'), null, 'a semicolon is a message somebody may legitimately send');
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'const total = 0;', board.agents);
    chat.appendMessage('wire', 'casey', { text: 'const total = 0;', at: verdict.at, delivery: verdict });
    assert.equal(chat.readThread('wire', 'casey').messages[0].text, 'const total = 0;',
      'the escape leaked into what we keep and show');
  });
});

test('two windows sending at once do not lose a message', () => {
  /**
   * ⚠️ THE INTERLEAVE, DRIVEN RATHER THAN DESCRIBED. `appendMessage` is a
   * read-modify-write: both windows read a thread of N, both append their own
   * N+1, both rename their file into place, and the second one wins. The first
   * person's message was delivered to the agent and then vanished from the
   * record of it — silent, and unrecoverable from the screen.
   *
   * Two REAL processes, because the lock is a filesystem lock and a same-process
   * test would prove nothing about it: this module is synchronous, so nothing in
   * one process can interleave with itself.
   */
  const { execFileSync } = require('node:child_process');
  const writer = path.join(SANDBOX, 'writer.js');
  fs.writeFileSync(writer, [
    "process.env.AGENT_WORKFORCE_DATA = process.argv[2];",
    "const chat = require(" + JSON.stringify(require.resolve('./chat')) + ");",
    "// #1988: RETRY on a busy give-up. A single appendMessage fails SAFE",
    "// (recorded:false) if it cannot take the lock within filelock's default",
    "// LOCK_WAIT_MS (2s); under a saturated CI the holder's section can outlast",
    "// that, so a single-shot writer gives up and its message is lost -- correct",
    "// production behaviour, but it makes the two-writer invariant tests red for a",
    "// benign TIMEOUT. That is the OBSERVED cause of the flake. (A SEPARATE, harder",
    "// possibility -- a plausible cross-process stale-steal TOCTOU in filelock.js,",
    "// filed as kosmos#1991 -- could ALSO red this test, but as a GENUINE loss: both",
    "// writers recorded:true yet a message missing, which the restored control below",
    "// does NOT mask. This retry only re-fires on a give-up, so it cannot green a",
    "// real double-entry.) Retry until it records or a generous",
    "// total deadline. Each attempt keeps the DEFAULT <2s wait on purpose, and the",
    "// retry RE-ATTEMPTS rather than lengthening one wait -- so a single acquire's",
    "// wait never approaches LOCK_STALE_MS (10s). Raising the single-call budget",
    "// above the stale bound (the reverted AGENT_WORKFORCE_LOCK_MS=30000 fix) would",
    "// make ONE waiter reliably wait past 10s and steal a LIVE holder's lock -- the",
    "// double-entry this test guards. (Age-based staleness can still let a 2s waiter",
    "// cross 10s if the lock was already near-stale when it arrived; that is a",
    "// pre-existing production property, unchanged here, and a resulting double-entry",
    "// loss reds the LENGTH assertion below (both writers recorded:true, so the",
    "// give-up control passes) rather than being masked.)",
    "const deadline = Date.now() + 30000;",
    "let kept;",
    "for (;;) {",
    "  kept = chat.appendMessage(process.argv[4] || 'race', 'casey', {",
    "    text: process.argv[3], delivery: { state: chat.DELIVERY.PLACED },",
    "  });",
    "  if (kept.recorded) break;",
    "  if (Date.now() > deadline) break;",
    "  // Only a lock/busy give-up is retryable; any other refusal would just spin.",
    "  if (!/lock|busy|another window|stopped/i.test(kept.because || '')) break;",
    "}",
    "process.stdout.write(JSON.stringify(kept.recorded));",
  ].join('\n'));

  // Seed the thread, so both writers read a non-empty record and each must add
  // to what the other wrote.
  chat.appendMessage('race', 'casey', { text: 'first', delivery: { state: chat.DELIVERY.PLACED } });

  const both = ['from window A', 'from window B'].map((text) =>
    new Promise((resolve) => {
      const { execFile } = require('node:child_process');
      execFile(process.execPath, [writer, SANDBOX, text], { encoding: 'utf8' }, (err, out) => resolve(out));
    }));

  return Promise.all(both).then((answers) => {
    assert.deepEqual(answers, ['true', 'true'], 'the control: both writers believed they recorded');
    const said = chat.readThread('race', 'casey').messages.map((m) => m.text);
    assert.equal(said.length, 3, `a message was lost: the thread holds ${JSON.stringify(said)}`);
    assert.ok(said.includes('from window A'), 'window A’s message is not in the record');
    assert.ok(said.includes('from window B'), 'window B’s message is not in the record');
  });
});

test('a lock nobody is holding is broken rather than waited on forever', () => {
  // A process killed between mkdir and rmdir would otherwise wedge one
  // conversation permanently. The window the lock protects is two file
  // operations, so anything older than the bound is debris.
  const file = chat.threadFile('stalelock', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(file + '.lock', { recursive: true });
  const old = Date.now() - (60 * 1000);
  fs.utimesSync(file + '.lock', new Date(old), new Date(old));
  const kept = chat.appendMessage('stalelock', 'casey', {
    text: 'after the stale lock', delivery: { state: chat.DELIVERY.PLACED },
  });
  assert.equal(kept.recorded, true, 'a dead writer’s lock wedged the conversation for good');
  assert.equal(chat.readThread('stalelock', 'casey').messages.length, 1);
});

test('a lock somebody IS holding refuses rather than corrupting, and says so', () => {
  // The other side of the same rule: a FRESH lock is a live writer, and the
  // honest answer is that we did not record — never a half-merged file.
  const file = chat.threadFile('heldlock', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(file + '.lock', { recursive: true });
  try {
    const kept = chat.appendMessage('heldlock', 'casey', {
      text: 'while held', delivery: { state: chat.DELIVERY.PLACED },
    });
    assert.equal(kept.recorded, false);
    assert.match(kept.because, /locked by another window, or by one that stopped/);
  } finally {
    fs.rmdirSync(file + '.lock');
  }
});

test('a leftover lock that cannot be REMOVED does not spin forever', () => {
  /**
   * ⚠️ MEASURED AS A HANG BEFORE IT WAS FIXED: >15 seconds of spin, killed by
   * hand. A crash-leftover lock directory with anything inside it — a
   * `.DS_Store` is enough — made `rmdirSync` throw ENOTEMPTY, the catch
   * swallowed it, `continue` re-entered `mkdirSync`, the age was still stale,
   * forever. Inside the synchronous POST handler on a single-threaded server,
   * so it was not one conversation that wedged: it was every request on the
   * machine, behind "Sending…".
   *
   * The deadline now covers the stale branch, and the steal is a rename, which
   * does not care what is inside the directory.
   */
  const file = chat.threadFile('wedged', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(file + '.lock', { recursive: true });
  fs.writeFileSync(path.join(file + '.lock', '.DS_Store'), 'debris');
  const old = Date.now() - (60 * 1000);
  fs.utimesSync(file + '.lock', new Date(old), new Date(old));

  /* kosmos#5727: this asserted the clock first (under 5000 ms) and went red on a Windows runner at 7663 ms, on a pull
     request that changes no JavaScript. A clock cannot tell a spin from slow file calls, and the message could not
     either. What tells a working steal from a broken one is the answer: with the steal by rename the message is
     recorded; with a steal that fails on a non-empty folder the loop turns until its 2-second wait runs out and
     answers "busy", so nothing is recorded. So that is asserted first. The clock stays only as a ceiling for a real
     hang (15 s was measured before the fix). The turns at the lock are counted for the messages alone: every turn
     of the loop begins with a mkdir of the lock (2 here on the fixed engine, 14 or 15 with the old bug), but a Windows
     runner may honestly take more (a refused rename or mkdir is a turn), so the count is not a bound. */
  const lockDir = file + '.lock';
  const realMkdir = fs.mkdirSync;
  let turns = 0;
  fs.mkdirSync = function (target, ...rest) {
    if (String(target) === lockDir) turns += 1;
    return realMkdir.call(this, target, ...rest);
  };
  const started = Date.now();
  let kept;
  try {
    kept = chat.appendMessage('wedged', 'casey', {
      text: 'after the un-removable lock', delivery: { state: chat.DELIVERY.PLACED },
    });
  } finally { fs.mkdirSync = realMkdir; }
  const took = Date.now() - started;
  const how = `${turns} turns at the lock, ${took}ms`;

  assert.equal(kept.recorded, true, `a lock with a file in it wedged the conversation for good (${how}): ${kept.because || ''}`);
  assert.ok(took < 15000, `it hung rather than answering (${how})`);
  assert.equal(chat.readThread('wedged', 'casey').messages.length, 1);
});

test('two writers that both see a stale lock do not both get inside', () => {
  /**
   * ⚠️ THE INTERSECTION THE EARLIER TESTS MISSED — they covered a single break
   * and fresh contention, never both at once. Two writers can measure the same
   * lock as stale in the same instant; when the break was an `rmdir`, both
   * removed it and both proceeded, the second one demolishing the FIRST one's
   * brand-new lock and walking into the critical section beside it. The
   * interleave the lock exists to prevent, reachable only through the path that
   * repairs it.
   *
   * Two REAL processes again, racing a lock that is already stale before either
   * starts, so both take the steal path.
   */
  const file = chat.threadFile('stalerace', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ project: 'stalerace', agent: 'casey', messages: [] }));
  fs.mkdirSync(file + '.lock', { recursive: true });
  const old = Date.now() - (60 * 1000);
  fs.utimesSync(file + '.lock', new Date(old), new Date(old));

  const writer = path.join(SANDBOX, 'writer.js');
  // Inter-test dependency made loud (round 40): run alone, the child died
  // with a bare ENOENT instead of naming the missing prerequisite.
  assert.ok(fs.existsSync(writer),
    'writer.js is written by the two-real-processes test above; this test cannot run without it');
  const both = ['stale A', 'stale B'].map((text) =>
    new Promise((resolve) => {
      const { execFile } = require('node:child_process');
      execFile(process.execPath, [writer, SANDBOX, text, 'stalerace'], { encoding: 'utf8' },
        (err, out) => resolve(out));
    }));

  return Promise.all(both).then((answers) => {
    /* #1988: assert the children's RETURNS, the control this test dropped while
       its non-stale sibling kept it. Without it, a writer that gives up under
       load (recorded:false, message never written) is indistinguishable from a
       lost/overwritten append -- so a benign timeout was misreported as "a
       message was lost breaking a stale lock" and read as a lock-race regression.
       With writer.js's bounded retry (above) a contended writer no longer times
       out, and with this control a genuine loss (both believed they recorded, yet
       a message is missing) is the ONLY thing that reds the length assertion. */
    assert.deepEqual(answers, ['true', 'true'],
      `the control: both writers must believe they recorded (a false here is a give-up under load, not a lock defect): ${JSON.stringify(answers)}`);
    const said = chat.readThread('stalerace', 'casey').messages.map((m) => m.text);
    assert.equal(said.length, 2, `both writers recorded but a message is missing -- a real stale-lock loss: ${JSON.stringify(said)}`);
    assert.ok(said.includes('stale A') && said.includes('stale B'));
  });
});

test('the breaker that LOSES the steal stays outside, forced deterministically', () => {
  /**
   * ⚠️ THE RACE TEST ABOVE CANNOT RELIABLY SEE A REGRESSION. Two real
   * processes only collide inside the steal window sometimes: measured in
   * round 13, reverting the rename-steal to an rmdir-steal failed that test
   * once in five runs -- a coin-flip guard for the exact interleave the lock
   * exists to prevent, in the codebase that already paid for a 1-in-8
   * intermittent once. So the losing interleave is FORCED here: the other
   * breaker wins at the precise moment ours reaches for the stale lock (the
   * rename throws ENOENT and a FRESH lock stands in the stale one's place),
   * and the property asserted is that the loser NEVER enters -- it waits out
   * the fresh lock like any contender and answers the honest refusal, and
   * the winner's lock and the thread file are untouched.
   */
  const file = chat.threadFile('stealloser', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = file + '.lock';
  fs.mkdirSync(lock, { recursive: true });
  const old = new Date(Date.now() - 60 * 1000);
  fs.utimesSync(lock, old, old);
  const realRename = fs.renameSync;
  let steals = 0;
  fs.renameSync = (from, to) => {
    if (from === lock) {
      steals += 1;
      // The other breaker wins EXACTLY here: stale lock replaced by a fresh
      // one before our rename lands. Freshening the mtime is that state.
      const now = new Date();
      fs.utimesSync(lock, now, now);
      const err = new Error('no such file');
      err.code = 'ENOENT';
      throw err;
    }
    return realRename(from, to);
  };
  try {
    const got = chat.appendMessage('stealloser', 'casey', {
      text: 'must not be written', delivery: { state: chat.DELIVERY.PLACED },
    });
    assert.equal(got.recorded, false, 'the LOSER of the steal got inside the critical section');
    assert.match(got.because, /locked by another window/);
    assert.equal(steals, 1, 'control: the steal path really ran, exactly once');
    assert.ok(fs.existsSync(lock), 'the winner’s fresh lock did not survive the loser');
    assert.ok(!fs.existsSync(file), 'the loser wrote the thread file from outside the lock');
  } finally {
    fs.renameSync = realRename;
    fs.rmSync(lock, { recursive: true, force: true });
  }
});

test('an earlier project’s messages being moved aside is reported EVEN when the write then fails', () => {
  /**
   * ⚠️ A RENAME ON SOMEBODY'S DISK WITH NO SENTENCE ANYWHERE. `supersede` moves
   * an earlier project's conversation out of the way BEFORE the new record is
   * written — so a write that then fails left the move done and unreported,
   * because only the success return carried word of it. The person is told the
   * message was not recorded and never told their older conversation moved.
   *
   * Forced through the real path: the save's temp cannot be created, so the write
   * fails after the move aside has already happened. (#5434 slice 18: the save's temp
   * is now securewrite's unique `<file>.kosmos-...tmp`, so a directory planted at the
   * old `<file>.<pid>.new` name no longer blocks it; the failure is injected at the
   * temp's open instead, with an EISDIR so the errno-hiding check below still bites.)
   */
  const born = '2026-01-01T00:00:00.000Z';
  const reborn = '2026-08-01T00:00:00.000Z';
  chat.appendMessage('asidefail', 'casey', {
    text: 'said to the FIRST project', delivery: { state: chat.DELIVERY.PLACED },
  }, born);

  const file = chat.threadFile('asidefail', 'casey');
  const realOpen = fs.openSync;
  let blocked = 0;
  fs.openSync = (p, ...rest) => {
    if (String(p).startsWith(file + '.kosmos-')) { blocked += 1; const e = new Error("EISDIR: illegal operation on a directory, open '" + p + "'"); e.code = 'EISDIR'; throw e; }
    return realOpen.call(fs, p, ...rest);
  };
  try {
    const kept = chat.appendMessage('asidefail', 'casey', {
      text: 'said to the SECOND project', delivery: { state: chat.DELIVERY.PLACED },
    }, reborn);
    assert.equal(kept.recorded, false, 'the control: the write really did fail');
    assert.match(kept.supersededBecause, /kept aside/,
      'an earlier conversation was moved and nothing said so');
    // ⚠️ And the sentence is ours, not an errno. "EISDIR: illegal operation on
    // a directory, open '/var/folders/…new'" is not a thing a person can act on.
    assert.match(kept.because, /could not write this conversation down/);
    assert.ok(!/EISDIR|\/var\/folders|\.new|\.tmp|\.kosmos-/.test(kept.because),
      `an error code and an internal path reached the person: ${kept.because}`);
    assert.ok(blocked >= 1, 'the save never tried to create its temp, so this tested nothing');
  } finally {
    fs.openSync = realOpen;
  }
  // And nothing of the person's was lost: the earlier conversation is beside it.
  const aside = fs.readdirSync(path.dirname(file))
    .filter((f) => f.startsWith(path.basename(file)) && f.endsWith('.superseded'));
  assert.equal(aside.length, 1);
});

test('a holder whose lock was stolen does not delete the successor’s lock on the way out', () => {
  /**
   * ⚠️ THE CLEANUP PUTTING TWO WRITERS INSIDE. If one critical section ever
   * outlives the stale bound, a second writer steals the lock — and the first
   * one's `finally` then removes the SUCCESSOR's brand-new lock, which is the
   * interleave the lock exists to prevent, arriving through the release path.
   *
   * Simulated exactly: the lock is stolen (renamed away and replaced) from
   * INSIDE the critical section, so the original holder's `finally` runs
   * against a lock that is no longer its own.
   */
  const file = chat.threadFile('stolenrelease', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = file + '.lock';

  chat.withThreadLock(file, () => {
    // A successor steals it: the stale path renames the old one away and makes
    // its own. The marker inside is the successor's, not ours.
    fs.renameSync(lock, lock + '.taken');
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, 'owner'), 'the-successor');
  });

  assert.ok(fs.existsSync(lock), 'the original holder deleted the successor’s lock on its way out');
  assert.equal(fs.readFileSync(path.join(lock, 'owner'), 'utf8'), 'the-successor',
    'the successor’s lock was replaced rather than left alone');
  fs.rmSync(lock, { recursive: true, force: true });
  fs.rmSync(lock + '.taken', { recursive: true, force: true });
});

test('the ordinary case still releases its own lock, or the next write would block', () => {
  // The control for the test above: without this, "we did not delete it" would
  // also be satisfied by a release that never deletes anything.
  const file = chat.threadFile('normalrelease', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  chat.withThreadLock(file, () => 'done');
  assert.ok(!fs.existsSync(file + '.lock'), 'the lock was left behind after an ordinary release');
});

test('a DAMAGED thread file does not lock recording out forever', () => {
  /**
   * ⚠️ THE SAME ARGUMENT `supersede` ALREADY MAKES, applied to the case it did
   * not cover: refusing forever is a worse bug than the one being fixed. A
   * thread file that will not parse is not a thread we can add to — and it is
   * also not a reason for this conversation to stop being kept for the rest of
   * time. Every send after the damage was delivered and silently unrecorded.
   */
  const file = chat.threadFile('damagedlockout', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ this will not parse');

  const kept = chat.appendMessage('damagedlockout', 'casey', {
    text: 'after the damage', delivery: { state: chat.DELIVERY.PLACED },
  });
  assert.equal(kept.recorded, true, 'a damaged file locked this conversation out for good');
  assert.match(kept.supersededBecause, /damaged file was set aside/);
  assert.deepEqual(chat.readThread('damagedlockout', 'casey').messages.map((m) => m.text),
    ['after the damage']);

  // ⚠️ NOTHING DELETED, and the aside says WHY it was set aside — a distinct
  // suffix from the projectBornAt one, so the two kinds cannot be confused on
  // disk or collide.
  const aside = fs.readdirSync(path.dirname(file))
    .filter((f) => f.startsWith(path.basename(file)) && f.endsWith('.damaged'));
  assert.equal(aside.length, 1, 'the damaged file was deleted rather than kept');
  assert.equal(fs.readFileSync(path.join(path.dirname(file), aside[0]), 'utf8'), '{ this will not parse');
});

test('a supersede that cannot RENAME reports it, and records nothing', () => {
  /**
   * ⚠️ THE FAILURE ARM OF THE ASIDE, driven rather than reasoned about. If the
   * earlier conversation cannot be moved out of the way, appending would mix
   * two projects' words into one record — so nothing is recorded, and the
   * person is told which of the two things failed.
   *
   * ⚠️ The `existsSync` arm above it is deliberately left untested, and the
   * justification here USED TO BE FALSE — it claimed a millisecond stamp the
   * aside name did not carry (that stamp is on the LOCK name, a different
   * string in a different function), which is how the name was a constant and
   * the second damage was refused for good.
   *
   * The name is `<file>.<stamp>.<pid>.<ms>.<kind>`, with `.2`, `.3` … appended
   * while anything is in the way, up to fifty. So reaching that arm needs fifty
   * asides for one project+agent, in one process, inside one millisecond —
   * which is now genuinely unreachable rather than the second time through. It
   * is kept because overwriting the file it is rescuing is the one way this
   * function could fail at its whole job.
   */
  const born = '2026-01-01T00:00:00.000Z';
  const reborn = '2026-08-01T00:00:00.000Z';
  chat.appendMessage('renamefail', 'casey', {
    text: 'the earlier project’s words', delivery: { state: chat.DELIVERY.PLACED },
  }, born);

  const realRename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (String(to).endsWith('.superseded')) throw new Error('EPERM: operation not permitted');
    return realRename(from, to);
  };
  try {
    const kept = chat.appendMessage('renamefail', 'casey', {
      text: 'the new project’s words', delivery: { state: chat.DELIVERY.PLACED },
    }, reborn);
    assert.equal(kept.recorded, false);
    assert.match(kept.because, /could not move an earlier project’s messages aside/);
    assert.ok(!/EPERM|renameSync/.test(kept.because), `an errno reached the person: ${kept.because}`);
  } finally {
    fs.renameSync = realRename;
  }
  // And the earlier conversation is untouched, exactly as it was.
  assert.deepEqual(chat.readThread('renamefail', 'casey', born).messages.map((m) => m.text),
    ['the earlier project’s words']);
});

test('an unconfirmed send does not also assert WHERE the message is sitting', () => {
  // ⚠️ "It was mid-task, so this sits in its composer until it finishes" is a
  // statement about where the message IS — and the one verdict that cannot make
  // it is the one that exists because we do not know whether it arrived. The
  // two were printed side by side in a single sentence.
  assert.match(chat.waitingNote('working', chat.DELIVERY.PLACED), /will not read this until it finishes/);
  assert.equal(chat.waitingNote('working', chat.DELIVERY.UNCONFIRMED), 'it was mid-task');
  assert.match(chat.waitingNote('rate_limited', chat.DELIVERY.PLACED), /may not act on this/);
  assert.equal(chat.waitingNote('rate_limited', chat.DELIVERY.UNCONFIRMED), 'it was paused on a usage limit');
  // What it was DOING is still true and still useful, so that half stays.
  withFleet([fleet.agent('casey', { state: 'working' })], (board) => {
    // the #5743/#5754 screen read (a working card), set-buffer OK, paste-buffer OK, then the submit Enter is refused (#3419).
    arm([ok(), ok(), ok(), refused('no current session')]);
    const verdict = chat.deliver('casey', 'hello', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.UNCONFIRMED);
    assert.equal(verdict.paneNote, 'it was mid-task');
    /**
     * ⚠️ THIS ASSERTION COULD NOT FAIL, and the reason is one letter of tense.
     * It searched for "sits in its composer" across the note AND the reason —
     * but the reason says "may be SITTING in its composer unsent", which never
     * matched, and the note it was really about no longer contains the clause
     * at all. A negative assertion aimed at text that cannot appear is a green
     * tick for nothing.
     *
     * What it means is: the NOTE stops asserting where the message ended up,
     * while the REASON is still allowed to say "may be sitting" — because that
     * one is hedged, and hedged is the whole difference.
     */
    assert.equal(verdict.paneNote, 'it was mid-task');
    // A REGRESSION GUARD, deliberately redundant with the equality above:
    // it re-fires with its own sentence if the note ever grows the retired
    // "composer" wording back, whatever else the note becomes.
    assert.ok(!/composer/.test(verdict.paneNote),
      'the note still says where the message ended up');
    assert.match(verdict.because, /may be sitting in its composer unsent/,
      'the hedged reason is allowed to say it, and is the control that this text exists at all');
  });
});

test('a file we cannot READ right now is not treated as a file that is DAMAGED', { skip: NO_CHMOD_LOCK }, () => {
  /**
   * ⚠️ THE DESTRUCTIVE CONFLATION, and it was measured before it was fixed:
   * `chmod 000` on a healthy six-message thread plus one send renamed the good
   * conversation aside as `.damaged` and replaced it with an empty one, while
   * the screen asserted damage that nothing had established.
   *
   * `readThread` throws for four reasons and only three of them mean the file
   * is bad. A `readFileSync` that failed — EACCES here, EMFILE or EIO on a
   * loaded machine — says nothing at all about the CONTENTS. The repair for
   * genuine damage is destructive, so it must never fire for a transient
   * problem that the next send will simply not have.
   */
  const file = chat.threadFile('unreadablenow', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const text of ['one', 'two', 'three']) {
    chat.appendMessage('unreadablenow', 'casey', { text, delivery: { state: chat.DELIVERY.PLACED } });
  }
  const before = fs.readFileSync(file, 'utf8');

  fs.chmodSync(file, 0o000);
  let refused;
  try {
    // The control: the read really is failing for this reason, not another.
    assert.throws(() => chat.readThread('unreadablenow', 'casey'), (err) => err.code === 'UNREADABLE');
    refused = chat.appendMessage('unreadablenow', 'casey', {
      text: 'while unreadable', delivery: { state: chat.DELIVERY.PLACED },
    });
  } finally {
    fs.chmodSync(file, 0o644);
  }

  assert.equal(refused.recorded, false, 'a message was recorded over a file we could not read');
  assert.match(refused.because, /cannot read this conversation/);
  // ⚠️ `strictEqual` against `?? null`: `assert.equal(undefined, null)` PASSES,
  // so the loose form could not tell a field that is absent from one that is
  // deliberately null — and 'absent' is exactly what a future refactor dropping
  // the field would produce.
  assert.strictEqual(refused.supersededBecause ?? null, null,
    'a file we merely could not read was reported as an earlier one set aside');
  // ⚠️ NOTHING MOVED. The whole defect was the good file being renamed away.
  const asides = fs.readdirSync(path.dirname(file))
    .filter((f) => f.startsWith(path.basename(file)) && f.endsWith('.damaged'));
  assert.deepEqual(asides, [], 'an intact conversation was set aside as damaged');
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'the conversation was rewritten');

  // And the next send, once the transient problem is gone, just works.
  const after = chat.appendMessage('unreadablenow', 'casey', {
    text: 'after it cleared', delivery: { state: chat.DELIVERY.PLACED },
  });
  assert.equal(after.recorded, true);
  assert.deepEqual(chat.readThread('unreadablenow', 'casey').messages.map((m) => m.text),
    ['one', 'two', 'three', 'after it cleared'], 'the history did not survive the transient failure');
});

test('the RECORD is the STORED shape -- paragraphs kept, space runs collapsed (#1927)', () => {
  // Round 14: replacing the cleaner with raw String() in appendLocked left the
  // suite green, so the record must still go through a cleaner, not raw text.
  //
  // #1927 changed WHICH cleaner: the store keeps paragraph breaks now
  // (`storeText`), because flattening at the store was the defect -- it lost
  // the operator's HTML view's paragraphs for a constraint only the pane has.
  // So the record is deliberately NOT the pane-flattened form any more; the
  // two are different on purpose, and that difference is what this pins.
  const raw = '  spaced\n\nand   broken  ';
  const got = chat.appendMessage('cleanrecord', 'casey', {
    text: raw, delivery: { state: chat.DELIVERY.PLACED },
  });
  assert.equal(got.recorded, true);
  const back = chat.readThread('cleanrecord', 'casey').messages[0].text;
  assert.equal(back, chat.storeText(raw),
    'the recorded text must be the paragraph-preserving stored form');
  // The paragraph break survives (the whole point of #1927)...
  assert.ok(back.includes('\n\n'), 'the blank line between paragraphs is kept in the record');
  // ...while the store still normalises: space runs collapse and ends trim.
  assert.ok(!/  /.test(back) && !/^\s|\s$/.test(back), 'control: storing really normalised this input');
  // And the record is NOT the pane form -- store and pane diverge by design now.
  assert.notEqual(back, chat.cleanMessage(raw),
    'the record must differ from the pane-flattened form (store keeps the newline the pane drops)');
});

test('appendMessage NEVER throws, even when the entry itself throws mid-write', () => {
  // The never-throws contract is the whole reason the try/catch around
  // withThreadLock exists: a throw escaping to the route's 400 handler
  // reports a DELIVERED message as a failed send. Round 14 removed the
  // wrapper and the suite stayed green, because nothing ever made the locked
  // section throw. A poisoned entry does, deterministically.
  const poisoned = {
    get text() { throw new Error('boom from inside the lock'); },
    delivery: { state: chat.DELIVERY.PLACED },
  };
  let got;
  assert.doesNotThrow(() => { got = chat.appendMessage('poisoned', 'casey', poisoned); });
  assert.equal(got.recorded, false, 'a failed write is reported, never raised');
  assert.ok(got.because, 'and it says so in a sentence');
});

test('a project id up to 128 characters records, because ids that long are already on disks', () => {
  // Round 14: tightening PROJECT_ID to {1,64} left the suite green, while
  // the plan records the raised bound as one of the two halves of the
  // silent-no-record fix (projects.js MAX_ID is the other). Pinned at the
  // boundary, with the control just past it.
  const long = 'p'.repeat(128);
  assert.equal(chat.appendMessage(long, 'casey', {
    text: 'long id', delivery: { state: chat.DELIVERY.PLACED },
  }).recorded, true, 'a 128-char id must file');
  const over = chat.appendMessage('p'.repeat(129), 'casey', {
    text: 'too long', delivery: { state: chat.DELIVERY.PLACED },
  });
  assert.equal(over.recorded, false, 'control: the bound itself still exists');
});

test('a SECOND damaged file in one process is set aside too, not refused forever', () => {
  /**
   * ⚠️ THE LOCKOUT REOPENED ONE OCCURRENCE LATER. A damaged file has no
   * `projectBornAt` to read (it will not parse), so the aside name fell back to
   * the literal `earlier` — making `<file>.earlier.<pid>.damaged` a CONSTANT for
   * one project+agent inside one server process. The first damage moved aside
   * fine; the second computed the identical path, hit the existsSync guard, and
   * answered recorded:false for good. The fix for W-corrupt-lockout had a
   * lockout in it.
   */
  const file = chat.threadFile('twicedamaged', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const asides = () => fs.readdirSync(path.dirname(file))
    .filter((f) => f.startsWith(path.basename(file)) && f.endsWith('.damaged'));

  fs.writeFileSync(file, '{ damaged the first time');
  const first = chat.appendMessage('twicedamaged', 'casey', {
    text: 'after the first damage', delivery: { state: chat.DELIVERY.PLACED },
  });
  assert.equal(first.recorded, true, 'the control: the first damage is handled');
  assert.equal(asides().length, 1);

  fs.writeFileSync(file, '{ damaged the second time');
  const second = chat.appendMessage('twicedamaged', 'casey', {
    text: 'after the second damage', delivery: { state: chat.DELIVERY.PLACED },
  });
  assert.equal(second.recorded, true, 'a second damage locked the conversation out for good');
  assert.match(second.supersededBecause, /damaged file was set aside/);

  // ⚠️ TWO DISTINCT ASIDES on disk: neither damaged file was overwritten by the
  // other, which is the whole reason the name has to be unique.
  const kept = asides();
  assert.equal(kept.length, 2, `expected two asides, saw ${JSON.stringify(kept)}`);
  const contents = kept.map((f) => fs.readFileSync(path.join(path.dirname(file), f), 'utf8')).sort();
  assert.deepEqual(contents, ['{ damaged the first time', '{ damaged the second time']);
  assert.deepEqual(chat.readThread('twicedamaged', 'casey').messages.map((m) => m.text),
    ['after the second damage']);
});

test('two asides in the SAME millisecond both keep the kind as the last segment', () => {
  /**
   * ⚠️ The test above only meets this case when its two damages land inside one
   * millisecond, which real runs did about one time in eight — an intermittent
   * red is how the defect was found. Pinning Date.now makes the collision
   * happen every run: with the counter appended AFTER the kind the second
   * aside was named `….damaged.2`, the kind stopped being readable off the end
   * of the name, and the suffix filter above counted one aside instead of two.
   */
  const file = chat.threadFile('samemillisecond', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const asides = () => fs.readdirSync(path.dirname(file))
    .filter((f) => f.startsWith(path.basename(file)) && f.endsWith('.damaged'));

  const realNow = Date.now;
  /* ⚠️ Frozen WITH A WATCHDOG (round 40). withThreadLock derives both its
     2s give-up deadline and its stale-lock age from this same clock, so a
     plain constant made the deadline unexpirable: if a lock directory ever
     leaked into this path, the suite would HANG here rather than fail.
     After 10 real seconds the mock hands back the real clock, so the
     deadline expires and this test fails with a lock error instead of
     wedging the run. The normal path completes in milliseconds and never
     sees the switch, so the same-millisecond aside collision this test
     exists to force is unaffected. */
  const frozeAt = realNow();
  Date.now = () => (realNow() - frozeAt > 10000 ? realNow() : 1755178800000);
  try {
    fs.writeFileSync(file, '{ damaged the first time');
    assert.equal(chat.appendMessage('samemillisecond', 'casey', {
      text: 'one', delivery: { state: chat.DELIVERY.PLACED },
    }).recorded, true, 'the control: the first damage is handled');
    fs.writeFileSync(file, '{ damaged the second time');
    assert.equal(chat.appendMessage('samemillisecond', 'casey', {
      text: 'two', delivery: { state: chat.DELIVERY.PLACED },
    }).recorded, true, 'the same-millisecond second damage was refused');
  } finally {
    Date.now = realNow;
  }

  const kept = asides();
  assert.equal(kept.length, 2, `expected two same-millisecond asides ending in .damaged, saw ${JSON.stringify(kept)}`);
  assert.ok(kept.some((f) => /\.2\.damaged$/.test(f)),
    `the collided aside must carry its counter BEFORE the kind, saw ${JSON.stringify(kept)}`);
});

test('a supersede that cannot move a DAMAGED file says so, rather than blaming a project name', () => {
  // Both failure returns used to say "an earlier project's messages" whatever
  // they had been asked to move — sending somebody to look for a project they
  // never made.
  const file = chat.threadFile('damagedmovefail', 'casey');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ damaged');

  const realRename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (String(to).endsWith('.damaged')) throw new Error('EPERM: operation not permitted');
    return realRename(from, to);
  };
  try {
    const kept = chat.appendMessage('damagedmovefail', 'casey', {
      text: 'while it cannot be moved', delivery: { state: chat.DELIVERY.PLACED },
    });
    assert.equal(kept.recorded, false);
    assert.match(kept.because, /could not move the damaged file aside/);
    assert.ok(!/earlier project/.test(kept.because),
      `a damaged file was reported as a project-name clash: ${kept.because}`);
  } finally {
    fs.renameSync = realRename;
  }
});

/* ── round-24 coverage: branches that mutation-testing found unheld ──────── */

test('a renamed pane column refuses the send with its own sentence, before tmux is asked anything', () => {
  // ⚠️ This guard fails CLOSED for every send on the machine, which is why
  // it says so instead of silently asking tmux for an empty format string
  // that reads as "no Claude running". Deleting the guard was green
  // (round 24): nothing had ever renamed a column at it.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    chat.resetForTests(); arm([]);
    // The renamed column must be one the verify format actually uses
    // ('claim'), not whatever sits at index 0 -- renaming a bystander
    // column fires nothing, which the first version of this test proved
    // by passing with 'placed'.
    const at = status.PANE_COLUMNS.findIndex((c) => c.key === 'claim');
    assert.ok(at >= 0, 'the claim column must exist for this test to rename it');
    const real = status.PANE_COLUMNS[at];
    status.PANE_COLUMNS[at] = { ...real, key: 'renamed_out_from_under_us' };
    try {
      const out = chat.deliver('casey', 'hi', board.agents);
      assert.equal(out.state, chat.DELIVERY.COULD_NOT);
      assert.match(out.because, /cannot work out how to check its window/);
      // This exit is the verifyAtSend arm, the one paneNote of the three
      // that no other test reaches (round 24: nulling it alone was green
      // until this line).
      assert.equal(out.paneNote, 'it was sitting at its prompt');
    } finally {
      status.PANE_COLUMNS[at] = real;
    }
  });
});

test('an agent whose pane we do not know is refused on BOTH paths, send and screen, with the same sentence', () => {
  // Both "do not know which pane" arms were deletable at green (round 24).
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    chat.resetForTests(); arm([]);
    const blind = board.agents.map((a) => (a.sessionName === 'casey' ? { ...a, target: null } : a));
    const sent = chat.deliver('casey', 'hi', blind);
    assert.equal(sent.state, chat.DELIVERY.COULD_NOT);
    assert.match(sent.because, /cannot tell where this agent is running/);
    // paneNote is null HERE by design: this refusal happens at the
    // addressable gate, before the send was authorised against any card,
    // and a pane claim on an unauthorised refusal would be a note about a
    // pane nobody vetted. The authorised arms' notes are pinned in the
    // column-rename and refused-send tests.
    assert.equal(sent.paneNote, null);
    const seen = chat.viewport('casey', blind);
    assert.equal(seen.text, null);
    assert.match(seen.because, /cannot tell where this agent is running/);
  });
});

test('a send that could NOT be delivered still carries what the agent was doing', () => {
  // All three could_not paneNote fields were nullable at green (round 24),
  // so a failed send could silently stop saying the one thing that tells
  // the person whether re-sending will meet the same wall.
  withFleet([fleet.agent('casey', { state: 'idle' })], (board) => {
    chat.resetForTests(); arm([refused('no such window')]);
    const out = chat.deliver('casey', 'hi', board.agents);
    assert.equal(out.state, chat.DELIVERY.COULD_NOT);
    assert.equal(out.paneNote, 'it was sitting at its prompt');
  });
});

test('an unwritable chats directory is a reported keeping-failure, never a throw at a delivered message', { skip: NO_CHMOD_LOCK }, () => {
  // withThreadLock's non-EEXIST arm holds appendMessage's never-throws
  // contract; replacing it with `throw err` was green (round 24). The
  // contract exists because a throw here reports a DELIVERED message as a
  // failed send.
  // The CHATS directory itself (threadFile's parent -- the store is flat),
  // not a level above it: the first version chmodded the data root while
  // chats/ already existed inside it, so every write still succeeded.
  const root = path.dirname(chat.threadFile('lockdenied', 'casey'));
  fs.mkdirSync(root, { recursive: true });
  fs.chmodSync(root, 0o555);
  try {
    const kept = chat.appendMessage('lockdenied', 'casey', {
      text: 'delivered but unkeepable', delivery: { state: chat.DELIVERY.PLACED },
    });
    assert.equal(kept.recorded, false, 'an unwritable store is a keeping failure, not a crash');
    assert.ok(kept.because, 'and it says why');
  } finally {
    fs.chmodSync(root, 0o755);
  }
});

/* ── the direct thread, and the options inside a question ────────────────── */

test('the direct thread is its own file, and a project literally named "Direct" cannot collide with it', () => {
  // ⚠️ PRESENCE BEFORE ABSENCE: both files are written and both are read
  // back, so "they are distinct" is a comparison of two things that exist
  // rather than a pair of ENOENTs agreeing with each other.
  const direct = chat.threadFile(chat.DIRECT, 'casey');
  const project = chat.threadFile('direct', 'casey');
  assert.equal(path.basename(direct), 'direct..casey.json', 'the reserved name is the two-dot one');
  assert.equal(path.basename(project), 'direct.casey.json');
  assert.notEqual(direct, project);

  chat.appendMessage(chat.DIRECT, 'casey', { text: 'just between us', delivery: { state: chat.DELIVERY.PLACED } });
  chat.appendMessage('direct', 'casey', { text: 'about the Direct project', delivery: { state: chat.DELIVERY.PLACED } });

  const mine = chat.readThread(chat.DIRECT, 'casey');
  const theirs = chat.readThread('direct', 'casey');
  assert.equal(mine.messages.length, 1);
  assert.equal(theirs.messages.length, 1);
  assert.equal(mine.messages[0].text, 'just between us');
  assert.equal(theirs.messages[0].text, 'about the Direct project', 'a real project of that name keeps its own thread');
});

test('the direct token is not a spelling any project id can produce', () => {
  // ⚠️ THIS IS ABOUT THE ID RULES, NOT ABOUT A ROUTE — the earlier name
  // claimed the second and the body only ever checked the first. The route-level
  // arm (a project id resolves through `projects.get` and 404s before this
  // module is asked anything) is the server suite's to hold, not this one's.
  // The token is only reachable as the module's own constant; anything shaped
  // like it, arriving as an id from a URL, is refused by the charset check
  // exactly as `..` is.
  assert.throws(() => chat.threadFile('@you-as-typed', 'casey'), /not a project we can read/);
  assert.throws(() => chat.threadFile('..', 'casey'), /not a project we can read/);
  assert.equal(chat.DIRECT, '@you');
});

test('a direct thread carries a time on every message and no project stamp', () => {
  chat.appendMessage(chat.DIRECT, 'mara', { text: 'are you there', delivery: { state: chat.DELIVERY.PLACED } });
  const got = chat.readThread(chat.DIRECT, 'mara');
  assert.equal(got.projectBornAt, null, 'a thread that outlives every project has no project to be born with');
  assert.match(got.messages[0].at, /^\d{4}-\d{2}-\d{2}T/);
});

test('questionAbove is the identity of a question, and never an empty one', () => {
  /**
   * ⚠️ THE ENGINE'S OWN SUITE HAD NONE OF THESE. `questionAbove` shipped with
   * its only coverage in `server.test.js` (agreement with the page's copy) and
   * two route tests, while `optionsIn` -- the function it wraps -- carries a
   * large refusal suite in this file. A new export with no tests beside its
   * sibling is the gap this closes.
   */
  assert.equal(chat.questionAbove('Would you like to say more?'), null,
    'no confident run means there is nothing to be the identity of');
  assert.equal(chat.questionAbove('Edit file src/a.js?\n❯ 1. Yes\n  2. No'), 'Edit file src/a.js?');
  assert.equal(chat.questionAbove('│ boxed?\n│ ❯ 1. Yes\n│   2. No'), '│ boxed?',
    'the frame is what the pane drew, and stripping it here would disagree with the page');
  assert.notEqual(chat.questionAbove('Edit file src/a.js?\n❯ 1. Yes\n  2. No'),
    chat.questionAbove('Edit file src/b.js?\n❯ 1. Yes\n  2. No'),
    'two files with identical labels must not share an identity');

  /* ⚠️ NEVER EMPTY, which is the whole point and was the defect. A run-up
     window of blank lines -- an ordinary pane after `/clear`, where tmux pads
     and only the trailing end is trimmed -- returned '' from the branch
     written to avoid ''. Empty is FALSY, and the route skips its check on a
     falsy value, so the guard turned itself off on exactly the screens
     carrying the least identifying text. */
  const padded = chat.questionIn('Welcome back.' + '\n'.repeat(9) + '❯ 1. Yes\n  2. No\n\n> ');
  assert.ok(padded, 'CONTROL: the padded capture is still a question');
  assert.deepEqual(chat.optionsIn(padded.text), [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }],
    'CONTROL: and still a confident menu, so an identity is required for it');
  /* ⚠️ NULL, AND THE PREVIOUS VERSION OF THIS LINE COULD NOT FAIL. It asserted
     the identity was truthy, at a moment when the fallback returned the whole
     slice -- which `optionsIn` has already guaranteed is non-empty. So it was
     tautological, while the invariant nineteen lines up (two questions with
     identical labels must not share an identity) was BROKEN by that same
     fallback: two padded captures both keyed on the options and collided.
     A blank run-up window means the screen carries nothing that identifies the
     question. Null says so; inventing an identity from the options is the
     collision this function exists to prevent. */
  assert.equal(chat.questionAbove(padded.text), null,
    'a screen with no text above its menu cannot be told from another one, and must say so');
  const paddedB = chat.questionIn('Delete the production database?' + '\n'.repeat(9) + '❯ 1. Yes\n  2. No\n\n> ');
  assert.ok(paddedB, 'CONTROL: the second padded capture is also a question');
  assert.equal(chat.questionAbove(paddedB.text), null,
    'and the collision is closed by refusing to guess rather than by guessing differently');

  /* ⚠️ THE IDENTITY DOES NOT MOVE WITH THE CURSOR, which is why equality is
     safe again. `questionIn` anchors on the LAST needs-you marker and the
     marked option line is itself one, so arrowing from 1 to 2 moves the window
     top. The last meaningful lines above the run do not move with it. */
  /* ⚠️ THE PROSE MARKER IS LOAD-BEARING IN THIS FIXTURE. With the cursor on 2,
     `❯ 1. Yes` no longer matches, so a capture whose only marker was that line
     is not a question at all -- `questionIn` returns null and this case cannot
     be built. "Do you want to proceed?" is a marker in its own right, which is
     what makes the cursor-move case reachable. (Written with "Proceed?" first,
     which is not a marker, and the fixture threw rather than asserting.) */
  const onOne = chat.questionIn('L2\nL3\nL4\nL5\nL6\nsixth\nI will run the tests now.\nDo you want to proceed?\n❯ 1. Yes\n  2. No');
  const onTwo = chat.questionIn('L2\nL3\nL4\nL5\nL6\nsixth\nI will run the tests now.\nDo you want to proceed?\n  1. Yes\n❯ 2. No');
  assert.ok(onOne && onTwo, 'CONTROL: both cursor positions are questions the route can serve');
  assert.notEqual(onOne.text, onTwo.text, 'CONTROL: the two captures really do differ');
  /* ⚠️ THIS ASSERTS THE KNOWN COST, not the behaviour anyone wants. The window
     gains lines at the top when the anchor moves, so the identities differ and
     the route refuses a send answering the question actually on screen. It is
     recorded as a test rather than a comment because the day somebody makes the
     anchor cursor-independent, THIS is the assertion that should start failing
     and tell them the cost is gone. The alternative shapes all failed OPEN --
     see `questionAbove` -- and a false refusal costs one more press where a
     false accept types a digit at a question nobody read. */
  assert.notEqual(chat.questionAbove(onOne.text), chat.questionAbove(onTwo.text),
    'the cursor case is stable now, so the false refusal it causes is gone and this test should be rewritten');
  /* ⚠️ AND THE COST IS BOUNDED BY THE RUN-UP WINDOW. `questionIn` slices from
     `max(0, at - 6)`, so a prompt with six or fewer lines above its menu clamps
     to zero at BOTH cursor positions and the identity does not move. That is
     the ordinary permission prompt, which is why this cost is narrow rather
     than everyday -- and it is measured here rather than asserted in prose. */
  const shortOne = chat.questionIn('I will run the tests now.\nDo you want to proceed?\n❯ 1. Yes\n  2. No');
  const shortTwo = chat.questionIn('I will run the tests now.\nDo you want to proceed?\n  1. Yes\n❯ 2. No');
  assert.equal(chat.questionAbove(shortOne.text), chat.questionAbove(shortTwo.text),
    'a prompt shallower than the run-up window clamps to the same slice, so the cursor cannot move it');

  /* ⚠️ THE DISCRIMINATOR CAN SIT WELL ABOVE THE MENU, which is what broke the
     last-three-lines rule. Claude's own edit-permission prompt puts the PATH
     above a diff hunk, so two files with the same basename and the same hunk
     collided and "1" approved an edit to a file nobody chose. Driven through
     `questionIn` rather than handed a slice, because the slice is the thing
     that was dropping it. */
  const alpha = chat.questionIn('src/alpha/index.js\n\n12 - import { z } from "./z"\n12 + import { z } from "./zz"\n\nDo you want to make this edit to index.js?\n❯ 1. Yes\n  2. No');
  const beta = chat.questionIn('src/beta/index.js\n\n12 - import { z } from "./z"\n12 + import { z } from "./zz"\n\nDo you want to make this edit to index.js?\n❯ 1. Yes\n  2. No');
  assert.ok(alpha && beta, 'CONTROL: both edit prompts are questions the route can serve');
  assert.deepEqual(chat.optionsIn(alpha.text), chat.optionsIn(beta.text),
    'CONTROL: the labels are identical, which is why the label gate cannot tell these apart');
  assert.notEqual(chat.questionAbove(alpha.text), chat.questionAbove(beta.text),
    'two files with the same basename and the same hunk share an identity, so a press approves the wrong one');

  /* ⚠️ AND AN ACCUMULATED NEW QUESTION IS NOT THE SAME ONE, which is what
     containment got wrong: a pane accumulates, so the new window CONTAINS the
     answered one's text. */
  const before = chat.questionIn('Do you want to proceed?\n❯ 1. Yes\n  2. No\n\n> ');
  const after = chat.questionIn('rm -rf /Users/josh/build\nDo you want to proceed?\n❯ 1. Yes\n  2. No');
  assert.notEqual(chat.questionAbove(before.text), chat.questionAbove(after.text),
    'a newer question above the same menu answered as the old one is a wrong digit in a live terminal');

  /* ⚠️ AND A MENU WITH NOTHING ABOVE IT HAS NO IDENTITY EITHER, which is the
     same ruling as the padded case and the opposite of what this assertion
     said when the fallback returned the whole slice. The page's `talkKey`
     DIVERGES here and falls back, deliberately: its collision costs a
     suppressed question for thirty seconds, this one's costs a digit typed
     into a live terminal. */
  assert.equal(chat.questionAbove('❯ 1. Yes\n  2. No'), null,
    'a menu with nothing above it cannot be told from another menu with nothing above it');
});

test('#998: the shared glyph class is regex-SAFE, since it is interpolated into a character class', () => {
  /* The parser this feeds types a digit into a live terminal session, and the
     docblock beside the constant invites future additions ("add to this list
     by OBSERVING"). A `^` added there yields `[^❯›]`, which matches any
     leading character and so sets the menu-vs-prose `marked` gate on plain
     prose -- failing OPEN, in the one parser where that matters most. `]`,
     `-` and `\\` break the class the same way. status.js throws at load on
     those; this asserts the property from outside, so the rule is visible to
     whoever adds the next glyph. */
  assert.equal(typeof status.SELECTOR_GLYPHS, 'string');
  assert.ok(status.SELECTOR_GLYPHS.length > 0, 'an empty class would match nothing');
  assert.doesNotMatch(status.SELECTOR_GLYPHS, /[\\\]^-]/,
    'no character that changes the meaning of a regex character class');
  // And the property that actually matters, asserted through the parser rather
  // than the constant: prose is still not a menu.
  assert.equal(chat.optionsIn('Steps:\nx 1. Yes\n  2. No'), null,
    'a stray leading character must not read as a selector');
});

test("#998: a CODEX menu gets buttons too -- the option parser reads › as well as ❯", () => {
  /* 🛑 THE REGRESSION THIS PINS. `status.js` has known since #249 that Codex
     draws its selector as › (U+203A) and Claude as ❯ (U+276F) -- captured
     from a live codex-cli pane, and the whole reason that card exists. The
     option parser here knew only ❯, so `marked` never went true for a Codex
     menu and `optionsIn` returned null: the board correctly announced "waiting
     on an answer" and then drew NO buttons to answer with. A person was told
     their agent was stuck and handed nothing to unstick it.

     ⚠️ EVERY OTHER FIXTURE IN THIS FILE USES ❯, which is exactly why the suite
     was green while the defect was live. This one is Codex-shaped on purpose. */
  const codex = chat.optionsIn('Do you want to proceed?\n› 1. Yes, continue\n  2. No, quit');
  assert.deepEqual(codex, [{ n: 1, label: 'Yes, continue' }, { n: 2, label: 'No, quit' }],
    'a Codex-shaped menu must produce the same buttons a Claude-shaped one does');

  // The control: the Claude shape still works. A fix that traded one glyph for
  // the other would pass the assertion above and break every agent we have.
  assert.deepEqual(chat.optionsIn('Do you want to proceed?\n❯ 1. Yes\n  2. No'),
    [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }], 'the Claude shape is unchanged');

  // And the marker is still REQUIRED: an unmarked numbered list is prose, not
  // a menu, and widening the glyph class must not have widened that.
  assert.equal(chat.optionsIn('Steps:\n1. Yes\n2. No'), null,
    'a numbered list with no selector is not a menu');
});

test('#998: the two REFUSAL guards are Codex-shaped too, so a widened matcher cannot mis-parse', () => {
  /* ⭐ THESE, NOT THE HAPPY PATH, ARE THE TESTS THAT CATCH A PARTIAL FIX.
     `optionsIn` is one of THREE patterns keyed on the selector glyph. The other
     two are guards that REFUSE a menu rather than read one. Widen only the
     matcher and the three disagree in the one direction that hurts: Codex menus
     start producing buttons while the guards that spot a truncated menu, and
     that find where the run begins, stay blind. This file's own rule is that an
     unparsed menu costs a person one line of typing and a MIS-PARSED one
     answers for them. */

  // 1. The truncation guard. A run of nine with a tenth line below it is a list
  //    this pattern could not read whole, and it must refuse rather than serve
  //    the first nine as if they were all of them.
  const nine = Array.from({ length: 9 }, (_, i) => `${i === 0 ? '›' : ' '} ${i + 1}. option ${i + 1}`).join('\n');
  assert.equal(chat.optionsIn(`Pick one?\n${nine}\n  10. option 10`), null,
    'a Codex menu with a tenth option must be REFUSED, not served as nine');
  // Control: the same run without the tenth line is a real menu and IS read.
  // Without this, the assertion above would pass on a parser that refuses
  // every Codex menu -- which is the bug, not the fix.
  assert.equal((chat.optionsIn(`Pick one?\n${nine}`) || []).length, 9,
    'the same nine-option Codex menu, untruncated, is still read');

  // 2. The run-start guard, via questionAbove: it slices the question off the
  //    top of the option run, so if it cannot find where a Codex run begins it
  //    returns the whole pane as "the question".
  assert.equal(chat.questionAbove('Edit file src/a.js?\n› 1. Yes\n  2. No'), 'Edit file src/a.js?',
    'the question above a Codex menu is found, not the whole pane');
});

test('optionsIn reads a real menu, both the two-option prompt and a long one', () => {
  // The shapes are the captures this repo already holds: engine/chat.test.js's
  // own permission prompt above, and connect.test.js's theme screen, taken
  // from a real claude v2.1.229.
  const yesNo = chat.optionsIn('Do you want to proceed?\n❯ 1. Yes\n  2. No');
  assert.deepEqual(yesNo, [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }]);

  // ⚠️ THE REAL CAPTURE, read out of the file that holds it, not a
  // hand-truncated three-of-seven retyped here. The earlier version claimed to
  // be "the captures this repo already holds" while being a subset somebody
  // typed -- and a fixture that describes itself as real is worse than one that
  // does not, because the next reader stops checking.
  const connectSrc = fs.readFileSync(path.join(__dirname, 'connect.test.js'), 'utf8');
  const at = connectSrc.indexOf('const SCREEN_THEME = `');
  assert.ok(at > -1, 'the real theme capture moved; re-point this fixture');
  const real = connectSrc.slice(connectSrc.indexOf('`', at) + 1, connectSrc.indexOf('`;', at));
  const theme = chat.optionsIn(real);
  assert.equal(theme.length, 7, 'all seven options a real claude v2.1.229 drew');
  assert.equal(theme[1].label, 'Dark mode ✔', 'the label is the option’s own words, marker and all');
});

test('optionsIn sees through the pane frame, and does not eat a label that ends in one', () => {
  const boxed = chat.optionsIn('│ ❯ 1. Yes                 │\n│   2. No, tell me more    │');
  assert.deepEqual(boxed, [{ n: 1, label: 'Yes' }, { n: 2, label: 'No, tell me more' }]);
  // ⚠️ THE TWO ENDS STRIP DIFFERENT SETS. Everything left of the number is
  // frame by definition; the last character of a label is the label's. A
  // symmetric strip took the pipe off this option's own words, silently,
  // against the verbatim rule.
  const piped = chat.optionsIn('\u276f 1. use a pipe |\n  2. do not');
  assert.deepEqual(piped, [{ n: 1, label: 'use a pipe |' }, { n: 2, label: 'do not' }]);
});

test('optionsIn refuses everything it cannot be sure of, and a refusal is the ordinary screen', () => {
  // ⚠️ EVERY CASE BELOW CARRIES THE SELECTION MARKER, deliberately. Once the
  // marker rule existed, a case written without one would be refused for THAT
  // and pass while the rule it is named for did nothing -- a test passing for
  // a reason other than the one on the label, which is how a guard goes dead
  // without anybody noticing.
  // ⚠️ THE FIRST CASE IS THE ONE THAT MATTERS. A pane accumulates, so an
  // already-answered menu can sit above the live one; 1,2,1,2 must not
  // become a two-button panel wired to the older question.
  assert.equal(chat.optionsIn('❯ 1. Yes\n  2. No\nthen later\n❯ 1. Yes\n  2. No'), null, 'a repeated menu is not a menu');
  assert.equal(chat.optionsIn('❯ 1. Yes\n  3. No'), null, 'a gap in the numbering');
  assert.equal(chat.optionsIn('❯ 2. Yes\n  3. No'), null, 'a run that does not start at 1');
  assert.equal(chat.optionsIn('❯ 1. Yes'), null, 'one option is not a choice');
  // ⚠️ REFUSED, NOT TRUNCATED. The pattern reads one digit, so a ten-option
  // menu parses as nine -- and nine buttons over a ten-option prompt reads as
  // the whole choice, which is worse than no buttons at all.
  assert.equal(chat.optionsIn('❯ ' + Array.from({ length: 10 }, (_, i) => `${i + 1}. option`).join('\n  ')), null,
    'a menu longer than we can read is refused whole');
  // ⚠️ AND WITH THE CURSOR ANYWHERE ELSE. The line above puts the marker on
  // option 1, which is the one arrangement where the tenth line is not
  // swallowed: the marker sits a column LEFT of the unmarked rows (measured in
  // this repo's own real capture), so with the cursor further down, line 10 is
  // deeper than line 9 and was folded into it as though it were wrapped text --
  // nine buttons over an eleven-option prompt, reading as the whole choice,
  // with the guard that refuses over-long menus never seeing a tenth line.
  const eleven = Array.from({ length: 11 }, (_, i) => (i === 8 ? '❯ ' : '   ') + (i + 1) + '. item ' + (i + 1));
  assert.equal(chat.optionsIn(eleven.join('\n')), null, 'refused wherever the cursor happens to be');
  // ⚠️ NAMED FOR WHAT ACTUALLY CATCHES IT. This reads like an empty-label
  // guard and there is no empty-label guard: `1. ` does not match at all
  // (the pattern's capture needs a non-space first character), so the two
  // lines produce ZERO options and the length test refuses them. The
  // assertion is right; the name it used to carry pointed at code that
  // could not run.
  assert.equal(chat.optionsIn('❯ 1. \n  2. '), null, 'a numbered line with no words is not an option at all');
  assert.equal(chat.optionsIn('❯ I tried 1. and it did not work'), null, 'prose that mentions a number');
  assert.equal(chat.optionsIn('Do you want to proceed?'), null, 'a question with no menu at all');
  assert.equal(chat.optionsIn(''), null);
  assert.equal(chat.optionsIn(null), null);
});

test('optionsIn refuses PROSE that happens to be numbered, which is the dangerous false positive', () => {
  // ⚠️ MEASURED AGAINST THE EARLIER VERSION, which said yes to both of these.
  // The second is the one that mattered: "Would you like to" is itself a
  // NEEDS_YOU marker, so `asking` is true for exactly this shape, and the page
  // would have drawn a button that types 1 into a live pane and recorded that
  // the person chose "Delete the old build folder".
  assert.equal(chat.optionsIn('Would you like to review the plan?\n 1. Delete the old build folder\n 2. Rebuild from scratch'),
    null, 'a numbered list in prose is not a menu');
  assert.equal(chat.optionsIn('\u276f 1. Do X\n' + Array.from({ length: 40 }, () => 'filler').join('\n') + '\n2. Do Y'),
    null, 'two numbered lines forty lines apart are not one list');
  assert.equal(chat.optionsIn(' 1. Yes\n 2. No'), null, 'nothing drew this: no selection marker');
  assert.equal(chat.optionsIn('\u276f 01. Yes\n  2. No'), null, 'a shape no menu draws');
});

test('optionsIn refuses a whole menu whose label carries what we would not keep', () => {
  // ⚠️ THE WHOLE MENU, not the one option. A label with a control character
  // cannot go into the record (messageProblem refuses it), so the button would
  // send the digit and the bubble would degrade to a bare "1" -- the record
  // describing a mechanism the person did not use.
  const esc = String.fromCharCode(27);
  assert.equal(chat.optionsIn('\u276f 1. Yes' + esc + '[0m\n  2. No'), null);
  // The control: the same menu without it is still a menu.
  assert.deepEqual(chat.optionsIn('\u276f 1. Yes\n  2. No'),
    [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }]);
});

test('a menu whose label WRAPPED is refused whole, and that is a decision with four defects behind it', () => {
  // ⚠️ THIS TEST USED TO ASSERT THE OPPOSITE. Folding a wrapped label back
  // together was attempted three times and produced four defects: an indented
  // follow-up question eaten into a label, a tenth option folded into the
  // ninth, a box footer folded into whatever option it sat under, and finally a
  // fullness rule measured against the widest line in the slice -- which is
  // normally the tool line the prompt is ABOUT, so the real permission prompt
  // got no buttons at any width where wrapping happens.
  //
  // All four were guesses at one unmeasurable quantity: the width the box was
  // drawn at. So a wrapped menu is refused, and the cost is the screen this
  // page shows today.
  const wrapped = ['Do you want to proceed?', '❯ 1. Yes',
    "  2. Yes, and don’t ask again for rm commands in", '     /Users/agent1/work',
    '  3. No, and tell Claude what to do differently'].join('\n');
  assert.equal(chat.optionsIn(wrapped), null, 'refused rather than folded or truncated');

  // ⚠️ THE CONTROL, and it is what stops this being "the parser refuses
  // everything": the same prompt drawn wide enough that nothing wraps reads in
  // full, verbatim, labels and all.
  const unwrapped = ['Do you want to proceed?', '❯ 1. Yes',
    "  2. Yes, and don’t ask again for rm commands in /Users/agent1/work",
    '  3. No, and tell Claude what to do differently'].join('\n');
  const got = chat.optionsIn(unwrapped);
  assert.equal(got.length, 3);
  assert.equal(got[1].label, "Yes, and don’t ask again for rm commands in /Users/agent1/work");
});

test('anything drawn between two options breaks the run, whatever it looks like', () => {
  // ⚠️ NAMED FOR WHAT ACTUALLY CATCHES IT. This used to be called a rule about
  // continuations and to explain how they are recognised; nothing in
  // `optionsIn` recognises continuations any more, and both cases below are
  // refused by the adjacency check alone. The old name would have survived the
  // indent guard being deleted entirely.
  assert.equal(chat.optionsIn('❯ 1. Do X\n' + Array.from({ length: 40 }, () => 'filler').join('\n') + '\n2. Do Y'),
    null, 'unindented lines between options are not a wrapped label');
  assert.equal(chat.optionsIn('❯ 1. Do X\n    line a\n    line b\n    line c\n  2. Do Y'),
    null, 'a page of indented text under a numbered line is a document, not a button');
});

test('a menu with a NEWER question below it is not that question’s menu', () => {
  // ⚠️ THE CASE THE MARKER AND ADJACENCY RULES DO NOT COVER. A pane
  // accumulates: an answered prompt sits above, `questionIn` takes the LAST
  // marker (prose at the bottom) and slices six lines above it, so the stale
  // menu rides along -- adjacent, marked, numbered 1..n. Buttons built from it
  // would answer a question that was already answered, and record the person
  // as having chosen words they were only reading.
  const capture = ['● Bash(rm -rf build)', '  Removed 4 files', '',
    'Do you want to proceed?', '❯ 1. Yes', '  2. No', '',
    'Build cleaned. Would you like to run the tests now?'].join('\n');
  const slice = chat.questionIn(capture);
  assert.ok(slice, 'the control: the capture really does read as a question');
  assert.match(slice.text, /Would you like to run the tests/, 'and it is the LAST question');
  assert.equal(chat.optionsIn(slice.text), null, 'so the older menu is not offered for it');
  // The control that makes the refusal mean something: the same menu with
  // nothing newer under it is still a menu.
  assert.deepEqual(chat.optionsIn('Do you want to proceed?\n❯ 1. Yes\n  2. No'),
    [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }]);
  // And an option's OWN label may contain a marker phrase without refusing.
  const withMarker = chat.optionsIn('Do you want to proceed?\n❯ 1. Yes\n  2. No, and ask permission to continue');
  assert.equal(withMarker.length, 2, 'a marker inside a label is the label’s, not a newer question');
});

test('nothing drawn under a menu is folded into it, wherever it sits', () => {
  // Every one of these was a separate defect when folding existed. They are one
  // rule now: a line under an option, indented past it, refuses the menu.
  const under = (rows) => chat.optionsIn(rows.join('\n'));
  assert.equal(under(['❯ 1. Yes', '  2. No', '     Reading src/index.js']), null,
    'tool output under the last option');
  assert.equal(under(['❯ 1. Yes', '     Reading src/index.js', '  2. No']), null,
    'and under a middle one, which breaks the run');
  assert.equal(under(['│ ❯ 1. Yes    │', '│   2. No     │', '│    esc      │']), null,
    'a box footer');
  assert.equal(under(['Do you want to proceed?', '❯ 1. Yes',
    '  2. No, and tell Claude what to do differently (esc)',
    '     Press esc to go back', '  3. Yes, and do not ask again']), null,
    'and a hint line under the widest option, which the fullness rule could not see');

  // The control: the same menus with nothing under them still read.
  assert.deepEqual(under(['❯ 1. Yes', '  2. No']),
    [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }]);
});

test('what may follow the run, and the reference is the option indent the cursor cannot move', () => {
  // ⚠️ SOMETHING UNINDENTED BELOW IS FINE ON PURPOSE. A live pane always has
  // its composer under the menu, and `questionIn` slices to the end of the
  // capture, so a rule refusing everything below would refuse every real
  // screen.
  const ok = chat.optionsIn('Do you want to proceed?\n❯ 1. Yes\n  2. No\nesc to interrupt');
  assert.equal(ok.length, 2, 'a composer line below the box is not part of the menu');

  // ⚠️ AND THE REFERENCE IS THE DEEPEST OPTION, not the shallowest. The MARKED
  // row is drawn a column left of the others, so the shallowest moves with the
  // cursor: measured, using it refused every real screen. These two differ only
  // in where the cursor sits and must agree.
  const a = chat.optionsIn('Do you want to proceed?\n❯ 1. Yes\n  2. No\n  esc to interrupt');
  const b = chat.optionsIn('Do you want to proceed?\n  1. Yes\n❯ 2. No\n  esc to interrupt');
  assert.equal(a, null);
  assert.equal(b, null, 'the same menu must not answer differently because the cursor moved');

  // A same-indent continuation is refused rather than truncated onto a button:
  // "No, and tell Claude what to do" is not what that option says.
  assert.equal(chat.optionsIn('Do you want to proceed?\n❯ 1. Yes\n  2. No, and tell Claude what to do\n  differently'),
    null);

  // ⚠️ AND A BLANK LINE DOES NOT MAKE A TENTH OPTION DISAPPEAR. The guard used
  // to inspect only the line straight after the run, so one gap restored the
  // nine-buttons-over-a-ten-option defect it exists to prevent.
  const nine = '❯ ' + Array.from({ length: 9 }, (_, i) => (i + 1) + '. j').join('\n  ');
  assert.equal(chat.optionsIn(nine + '\n\n  10. j'), null, 'a gap is not an ending');
  // ⚠️ THE CONTROL, and my first version of it asserted null, which would have
  // made the case above pass for any reason at all. Nine options IS readable,
  // so the refusal above is about the tenth and nothing else.
  assert.equal(chat.optionsIn(nine).length, 9, 'the control: nine alone reads as nine');
  /**
   * ⚠️ AND A COMPOSER LINE DOES NOT MAKE ONE DISAPPEAR EITHER, which is the
   * generalisation the blank-line case stopped one short of.
   *
   * The scan below the run breaks at the first UNINDENTED line on purpose: a
   * live pane always has its composer under the menu, so a rule refusing
   * everything below would refuse every real screen. That left the guard's
   * entire purpose reachable by walking around it. MEASURED on the shipped
   * parser before this fix: a tenth option below "Press esc to cancel" came
   * back as NINE BUTTONS -- the exact "nine over a ten-option prompt reads as
   * the whole choice" harm, one line further down than the previous fix looked.
   *
   * The previous correction generalised from "the line straight after the run"
   * to "skip blanks". This one generalises from "skip blanks" to "the
   * continuation is refused wherever it is", which is a property of the MENU
   * rather than of what happens to sit between its rows.
   */
  assert.equal(chat.optionsIn(nine + '\nPress esc to cancel\n  10. j'), null,
    'a composer line is not an ending either');
  assert.equal(chat.optionsIn(nine + '\nPress esc to cancel\n\n  10. j'), null,
    'nor a composer line and a gap together');
  /* ⚠️ THE CONTROL FOR THE CONTROL: the same capture WITHOUT the tenth option
     still reads as nine. Without this, the two refusals above would pass on a
     parser that simply refused anything with a composer line in it, which is
     every real screen. */
  assert.equal(chat.optionsIn(nine + '\nPress esc to cancel').length, 9,
    'the control: a composer line alone does not refuse a readable menu');
  /* ⚠️ AND NOT ANY NUMBER, only the continuation. `questionIn` slices to the
     end of the capture, so output below a composer routinely contains a "1."
     that has nothing to do with the menu. Refusing on those would refuse real
     menus for unrelated text. Nine options with an ELEVENTH-numbered line
     below is not evidence this list was truncated at nine. */
  assert.equal(chat.optionsIn(nine + '\nPress esc to cancel\n  11. j').length, 9,
    'a number that is not the continuation is not evidence of truncation');
});

test('#1629: the trust dialog is findable as a question, options and all, and gets NO buttons', () => {
  /* OBSERVED 2026-09-01; the same capture engine/status.test.js pins. */
  const pane = [
    'Worked for 3m',
    ' Accessing workspace:',
    ' /Users/somebody/work/workers/rosie',
    ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
    ' project, or work from your team). If not, take a moment to review what\'s in this folder first.',
    ' Claude Code\'ll be able to read, edit, and execute files here.',
    ' Security guide',
    ' ❯ No, exit',
    '   Yes, I trust this folder',
    ' Enter to confirm · Esc to cancel',
  ].join('\n');
  const found = chat.questionIn(pane);
  assert.ok(found, 'a pane the board calls needs_you must yield a region');
  assert.match(found.text, /Quick safety check/);
  assert.match(found.text, /❯ No, exit/, 'the highlighted answer is visible, which is the whole point');
  assert.match(found.text, /Yes, I trust this folder/);
  assert.match(found.text, /Accessing workspace:/, 'the run-up says which folder');
  /* Null because the options carry no digits and optionsIn only reads numbered
     menus; nothing REFUSES this dialog. That is the deliberate outcome today (a
     button types a digit, and nobody has measured what this dialog does with
     one), and this line is what goes red if a numbered variant ever appears or
     optionsIn learns unnumbered menus, so that somebody decides on purpose. */
  assert.equal(chat.optionsIn(found.text), null);
});

test('#1629: a box-framed trust dialog is still findable as a question', () => {
  // A GUESSED shape, both edges, mirroring engine/status.test.js's framed arm:
  // no box-drawn instance of this dialog has been observed. What is pinned is
  // that the finder's marker and the detector's strip agree.
  const pane = [
    'Worked for 3m',
    '│ Quick safety check: Is this a project you created or one you trust?   │',
    '│ ❯ No, exit                                                             │',
    '│   Yes, I trust this folder                                             │',
    '│ Enter to confirm · Esc to cancel                                       │',
  ].join('\n');
  const found = chat.questionIn(pane);
  assert.ok(found, 'the frame does not hide the question from the page');
  assert.match(found.text, /No, exit/);
});

test('#1629: a pasted copy of the trust dialog ABOVE a live question does not hijack the finder', () => {
  // The finder anchors on the LAST marker. A live prompt is the bottom of the
  // screen, so a paste of the dialog (a tool result quoting the card) can only
  // sit above it, and the last match must still be the live question.
  const pane = [
    '⏺ Bash(gh issue view 1629 --repo joshualeestone/kosmos)',
    '  ⎿  He was not unresponsive, he was stopped here:',
    '      Quick safety check: Is this a project you created or one you trust?',
    '      ❯ No, exit',
    '        Yes, I trust this folder',
    '',
    'Delete the old build folder?',
    'Do you want to proceed?',
    '❯ 1. Yes',
    '  2. No',
  ].join('\n');
  const found = chat.questionIn(pane);
  assert.ok(found);
  assert.match(found.text, /Do you want to proceed\?/, 'the live question is the anchor');
  // The slice runs from the anchor to the END of the pane, so the live menu is
  // its tail; the six rows of run-up above the anchor may reach into the paste,
  // which is the finder's documented run-up and not a hijack.
  assert.match(found.text, /2\. No\s*$/, 'the slice ends on the live menu');
  const menu = chat.optionsIn(found.text);
  assert.ok(menu && menu.length === 2, 'and the live menu still gets its two buttons');
  assert.deepEqual(menu.map((o) => o.label), ['Yes', 'No']);
});

test('#1629: deliver refuses to type at an agent whose snapshot shows the trust dialog, and types nothing', () => {
  /* The floor under every caller (both thread routes, the task line, the slash
     command, the auto-handoff sweep): all of them end with an Enter, and on
     that dialog Enter picks "No, exit". Keyed on the roster card, no capture. */
  const screen = [
    'Worked for 2m',
    ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
    ' project, or work from your team). If not, take a moment to review what\'s in this folder first.',
    ' ❯ No, exit',
    '   Yes, I trust this folder',
    ' Enter to confirm · Esc to cancel',
  ].join('\n');
  withFleet([fleet.agent('casey', { state: 'needs_you', screen })], (board) => {
    const card = board.agents.find((a) => a.sessionName === 'casey');
    assert.equal(card.state, 'needs_you', 'fixture: the board reads the dialog');
    assert.match(String(card.stateEvidence || ''), /^Quick safety check/, 'fixture: the card carries the row');
    const tmux = arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'yes', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.COULD_NOT);
    assert.match(verdict.because, /No, exit/);
    assert.equal(tmux.sends().length, 0, 'nothing typed, no Enter');
  });
  // Control: an ordinary question is still typed at.
  withFleet([fleet.agent('casey', { state: 'needs_you' })], (board) => {
    const tmux = arm([ok(), ok()]);
    const verdict = chat.deliver('casey', 'yes', board.agents);
    assert.equal(verdict.state, chat.DELIVERY.PLACED);
    assert.ok(tmux.sends().length > 0);
  });
});

test('#4557 defaultAgentFor: in a deeper chart the TOP opens the room, not a middle manager with more direct reports', () => {
  /* Real produced cards (fixture discipline); only profile.reportsTo is set, where create.js stores it. */
  const membersFor = (names, reports) => withFleet(names.map((n) => fleet.agent(n, { displayName: n, role: 'Writer', state: 'idle' })), (board) => {
    const agents = board.agents.map((a) => (reports[a.sessionName] ? { ...a, profile: { ...(a.profile || {}), reportsTo: reports[a.sessionName] } } : a));
    const everSeen = {}; for (const n of names) everSeen[n] = true;
    return projects.describe({ id: 'p', name: 'P', folder: SANDBOX, agents: names, everSeen, told: {} }, agents).agents;
  });
  // ceo <- vp; vp <- a, b, c (vp has more direct reports than the ceo).
  const deep = membersFor(['vp', 'a', 'b', 'c', 'ceo'], { vp: 'ceo', a: 'vp', b: 'vp', c: 'vp' });
  assert.equal(deep.find((m) => m.sessionName === 'vp').reportsTo, 'ceo', 'control: the reports came through describe');
  assert.equal(chat.defaultAgentFor(deep), 'ceo');
  // Two separate charts on one project (two roots): most direct reports, as before.
  assert.equal(chat.defaultAgentFor(membersFor(['x', 'y', 'x1', 'y1', 'y2'], { x1: 'x', y1: 'y', y2: 'y' })), 'y');
  // Two tops, and a middle manager under one of them with more direct reports than either: a top opens
  // the room (the one with more direct reports; a tie keeps the project order), never the middle manager.
  assert.equal(chat.defaultAgentFor(membersFor(['mid', 'm1', 'm2', 'm3', 'top1', 'top2', 't2a'],
    { mid: 'top1', m1: 'mid', m2: 'mid', m3: 'mid', t2a: 'top2' })), 'top1');
  // A cycle has no root: it falls to most reports, then list order, and never throws.
  assert.equal(chat.defaultAgentFor(membersFor(['p', 'q'], { p: 'q', q: 'p' })), 'p');
});

/* #4934 / #5967: acknowledgementOnly is the pure classifier the room's ack-loop
   hold is judged by. The whole design risk is a word list that would hold a real
   "agreed, and here is the number" post, so the escapes are tested as hard as the
   positives. */
test('#4934: acknowledgementOnly matches whole-post acknowledgements, case- and punctuation-insensitively', () => {
  for (const s of [
    'agreed', 'acknowledged', 'ok', 'yes', 'confirmed', 'sounds good', 'will do',
    'noted', 'sounds good to me', 'yes, agreed', 'confirmed, thanks',
    // case and trailing punctuation must not matter (the fleet's most repeated false zero)
    'AGREED.', 'Agreed', 'Thanks!!', 'THANKS', 'OK.', 'Confirmed!', 'YES',
    // a SINGLE leading @mention is stripped before judging the words (a reply addressing
    // one colleague is still an ack); a further/non-leading mention is content (arm below)
    '@Kano agreed', '@Sub-Zero ok',
    // an acknowledgement emoji, alone or with a word
    '👍', 'thanks 👍',
  ]) {
    assert.equal(chat.acknowledgementOnly(s), true, 'should be acknowledgement-only: ' + JSON.stringify(s));
  }
});

test('#4934: acknowledgementOnly lets a post with new facts escape, by a word outside the lexicon OR a new-info signal', () => {
  for (const s of [
    // the named failure to avoid: "agreed, and here is the number: 42" escapes TWICE
    // over (words outside the lexicon AND a digit) -- prove each escape alone, too.
    'agreed, and here is the number: 42',
    'agreed, and here is the number',        // words outside the lexicon alone
    'ok 42',                                 // a digit alone
    'agreed, the cost is $5',                // currency
    'agreed, it is 100% done',               // percent (and a digit)
    'agreed, what about the edge case?',     // a question
    'agreed, run `kosmos start`',            // inline code
    'agreed, he said "ship it"',             // a quoted span
    'agreed, see https://x.io',              // a url
    'agreed, the fix is in engine/foo.js',   // a path / filename.ext
    'let us ship the new valve logic today', // ordinary content, no ack words
    'fix it', 'do it now',                   // short but not acknowledgement
    'do it', 'got it',                       // a directive / object-reference, not agreement ("it" is out of the lexicon)
    'confirm',                               // a bare request to confirm is content ("confirmed"/"confirms" are the ack)
    'acknowledge',                           // a bare request to acknowledge is content ("acknowledged"/"ack"/"acked" are the ack) -- review round 2
    'done',                                  // a status report, not agreement: "done" answering "is it ready?" is content the room may need -- review round 2
    'agreed and here are six more words past the cap', // over the brevity cap
    '', '   ', '@Kano',                      // nothing said, or only a leading mention
    // a @mention BEYOND the single leading one pulls a colleague in -> a new-info signal
    'ok @Raiden', '@Alice @Bob ok',
    // the dangerous direction, guarded: a word in ANY script that is not in the lexicon is
    // content. A Latin-only trim would strip these to empty and call real non-English
    // content an acknowledgement (which would refuse it with nothing stored).
    '同意', 'Принято',
    'こんにちは', '我不同意这个方案',
    // a symbol that is not a listed acknowledgement emoji is content, not skippable noise:
    // it can carry meaning (often negation), so "ok ❌" must not be held as an agreement --
    // whether the symbol is spaced OR glued to the word ("ok❌" trims to "ok" otherwise).
    'ok ❌', 'yes ✗', 'agreed ⚠️', 'agreed \u{1F680}',
    'ok❌', 'agreed✗', 'thanks⚠',
    // a question is content in any script: the ASCII '?', the full-width CJK '？' and the
    // Arabic '؟' all escape, so a non-English question is never mistaken for an ack.
    'ok?', 'ok？', 'agreed？', 'ok؟',
  ]) {
    assert.equal(chat.acknowledgementOnly(s), false, 'should be content (escape): ' + JSON.stringify(s));
  }
});

test('kosmos#8416: the daily feedback request is pasted in pieces that end on a space, so a split never cuts a word', () => {
  const text = require('./feedbacknudge').nudgeText();
  const chunks = chat.chunkUtf8(text, 256);
  assert.ok(chunks.length > 1, 'CONTROL: the request fits one chunk, so this test shows nothing');
  assert.equal(chunks.join(''), text, 'every byte survives, in order');
  // Every boundary falls between words: the piece ends with a space, or the next one starts with one.
  for (let k = 0; k < chunks.length - 1; k += 1) {
    assert.ok(chunks[k].endsWith(' ') || chunks[k + 1].startsWith(' '), 'a piece ends mid-word: ' + JSON.stringify(chunks[k].slice(-30) + '|' + chunks[k + 1].slice(0, 10)));
  }
  for (const c of chunks) assert.ok(Buffer.byteLength(c, 'utf8') <= 256, 'a piece exceeds the budget');
  // No space within the last 64 bytes (a long word): the cut stays at the budget, on a character boundary.
  assert.deepEqual(chat.chunkUtf8('a b' + 'c'.repeat(600), 256).map((c) => Buffer.byteLength(c, 'utf8')), [256, 256, 91]);
  // Multibyte text with spaces: it rejoins exactly and still meets at a space.
  const wide = ('x ' + '🌮'.repeat(5) + ' ').repeat(40);
  const wc = chat.chunkUtf8(wide, 256);
  assert.equal(wc.join(''), wide);
  for (let k = 0; k < wc.length - 1; k += 1) assert.ok(wc[k].endsWith(' ') || wc[k + 1].startsWith(' '), 'a multibyte piece ends mid-word');
  // A newline is a word boundary too.
  const lined = chat.chunkUtf8('a'.repeat(200) + '\n' + 'b'.repeat(100), 256);
  assert.deepEqual(lined.map((c) => c.length), [201, 100]);
  // A space right at the cut is already a boundary, so the piece keeps its full budget.
  assert.deepEqual(chat.chunkUtf8('a'.repeat(256) + ' b', 256), ['a'.repeat(256), ' b']);
});
