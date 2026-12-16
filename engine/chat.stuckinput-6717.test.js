'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#6717: text stuck unsent in an idle agent's input box is cleared by Kosmos itself, not by a person opening the
 * agent and pressing Enter. The board's own line is pressed; anything else is saved as a draft for the person first and
 * only then cleared, and never sent. Ghost (dim) text is not text.
 *
 * Pins: an idle agent with a person's text stuck in its box hears the next message after the sweep, and does NOT
 * without it (the deaf mutant); the draft is written before the first clearing key; a draft that cannot be written
 * leaves the box alone; the board's own line is pressed even after a restart; dim text, a folded paste, a busy card
 * and a box someone types into meanwhile are not cleared; the draft is drawn in the conversation and dismissable.
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-stuck-6717-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378

const chat = require('./chat');
const drafts = require('./unsentdrafts');
const stuck = require('./stuckinput');
const fleet = require('../test-support/fleet');

const RULE = '\x1b[38;5;244m' + '─'.repeat(80);
const WIDTH = 76;
/* Rows as Claude Code wraps them (measured): at a space, the space not drawn; a word longer than a row is cut. */
function wrap(text, width = WIDTH) {
  const rows = [];
  let row = '';
  for (const word of String(text).split(' ')) {
    let w = word;
    while (w.length > width) { if (row) { rows.push(row); row = ''; } rows.push(w.slice(0, width)); w = w.slice(width); }
    if (!row) row = w;
    else if (row.length + 1 + w.length <= width) row += ' ' + w;
    else { rows.push(row); row = w; }
  }
  if (row) rows.push(row);
  return rows;
}
/* `keep`: the rows a scrolled box shows (measured: its last 7, ❯ on the first of them). */
function draw(text, keep, width) {
  if (!text) return [RULE, '\x1b[39m❯ \x1b[2mTry "write a test"\x1b[0m', RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
  let rows = wrap(text, width);
  if (keep && rows.length > keep) rows = rows.slice(-keep);
  return [RULE, ...rows.map((r, i) => (i === 0 ? '\x1b[39m❯ ' : '  ') + r), RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
}
/* A pane whose box behaves as Claude Code's did when measured: Enter sends it (the box empties), one round of the
   clearing keys removes its last row, a paste lands at its end. `onClear(i)` runs after the i-th round (a person typing). */
function pane(initial, opts = {}) {
  const calls = [];
  const state = { text: initial, rounds: 0, sent: [] };
  const fn = (args) => {
    calls.push(args);
    if (args[0] === 'display-message' && args.includes('#{session_attached}')) return ok(opts.attached ? '1\n' : '0\n');
    if (args[0] === 'display-message') return ok('2.1.303\t\t0\n');
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok(opts.raw ? opts.raw : draw(state.text, opts.keep, opts.width));
    if (args[0] === 'capture-pane') return ok('');
    if (args[0] === 'send-keys' && args[args.length - 1] === 'Enter') { if (state.text) state.sent.push(state.text); state.text = ''; return ok(); }
    if (args[0] === 'send-keys' && args.includes('C-u')) {
      state.text = wrap(state.text, opts.width).slice(0, -1).join(' ');
      state.rounds += 1;
      if (opts.onClear) opts.onClear(state.rounds, state);
      return ok();
    }
    if (args[0] === 'set-buffer' || args[0] === 'load-buffer') { state.buffer = args[args.length - 1]; return ok(); }
    if (args[0] === 'paste-buffer') { state.text += state.buffer || ''; return ok(); }
    return ok();
  };
  fn.calls = calls;
  fn.state = state;
  fn.enters = () => calls.filter((a) => a[0] === 'send-keys' && a[a.length - 1] === 'Enter').length;
  fn.clears = () => calls.filter((a) => a[0] === 'send-keys' && a.includes('C-u')).length;
  chat.setRunner(fn);
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return fn;
}
function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }

const SINCE = new Date(Date.now() - 11 * 60 * 1000).toISOString();
function withAgent(fn, card = {}) {
  const board = fleet.install([fleet.agent('al', { state: 'idle', ...card })]);
  const roster = board.agents.map((c) => ({ ...c, unsentInput: { since: SINCE } }));
  chat.setRosterSource(() => roster);
  let out;
  try { out = fn(roster, roster[0]); } catch (e) { board.restore(); throw e; }
  if (out && typeof out.then === 'function') return out.finally(() => board.restore());
  board.restore();
  return out;
}
let saved = [];
function saveInto(calls) {
  chat.setDraftSaver((session, text, opts) => {
    saved.push({ session, text, opts, atCall: calls ? calls.calls.length : -1 });
    return drafts.add(session, text, opts);
  });
}
const PERSON = 'can you also look at the second invoice from the supplier before lunch';

test.beforeEach(() => {
  chat.resetForTests();
  chat.setDraftSaver(null);
  saved = [];
  try { fs.rmSync(path.dirname(drafts.fileFor('al')), { recursive: true, force: true }); } catch { /* fresh */ }
});
test.after(() => { chat.setRunner(null); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('kosmos#6717: a person\'s text stuck in an idle box is saved as a draft, then cleared, never sent; the next message then lands', () => withAgent(async (roster, card) => {
  const p = pane(PERSON);
  saveInto(p);
  // PRECONDITION: while it sits there, a message to this agent is refused, typed nowhere (the agent is deaf).
  const before = chat.deliver('al', 'hello from the person', roster);
  assert.equal(before.inputHeld, true, 'PRECONDITION: the stuck text holds the agent');
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted', JSON.stringify(r));
  assert.equal(p.enters(), 0, 'never Enter on text Kosmos did not type');
  assert.equal(p.state.sent.length, 0);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].text, PERSON, 'the whole text is kept');
  assert.equal(saved[0].opts.since, SINCE);
  const firstClear = p.calls.findIndex((a) => a[0] === 'send-keys' && a.includes('C-u'));
  assert.ok(firstClear >= 0 && saved[0].atCall <= firstClear, 'the draft is written before the first clearing key');
  assert.deepEqual(p.calls[firstClear].slice(3), ['C-e', 'C-u', 'C-k'], 'the measured keys, never C-c or Escape');
  assert.ok(!p.calls.some((a) => a[0] === 'send-keys' && (a.includes('C-c') || a.includes('Escape'))));
  assert.equal(p.state.text, '', 'the box is empty');
  const kept = drafts.list('al');
  assert.equal(kept.length, 1);
  assert.equal(kept[0].text, PERSON);
  // The agent hears again: the next message is typed and sent.
  const after = chat.deliver('al', 'hello from the person', roster);
  assert.equal(after.state, chat.DELIVERY.PLACED, after.because);
  assert.equal(p.state.sent.length, 1, 'only the new message was sent');
  assert.equal(p.state.sent[0].includes(PERSON), false, 'the draft rode on nothing');
}));

test('kosmos#6717 MUTANT: with no recovery the agent stays deaf (the sweep is what makes it hear)', () => withAgent(async (roster) => {
  const p = pane(PERSON);
  const tick = stuck.makeTick({ allowed: () => true, roster: () => roster, recover: async () => ({ outcome: 'waiting', because: 'mutant' }), stuckMs: chat.STUCK_INPUT_MS, log: () => {} });
  await tick();
  assert.equal(chat.deliver('al', 'are you there', roster).inputHeld, true, 'deaf without the recovery');
  assert.equal(p.state.text, PERSON);
  // The real recovery through the same tick: the agent hears.
  saveInto(p);
  const lines = [];
  const real = stuck.makeTick({ allowed: () => true, roster: () => roster, recover: (c, s) => chat.recoverStuckInput(c, s), stuckMs: chat.STUCK_INPUT_MS, log: (l) => lines.push(l) });
  await real();
  assert.equal(chat.deliver('al', 'are you there', roster).state, chat.DELIVERY.PLACED);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^stuck-input: .*\(al\) text unsent in its input box ~11 min: saved the text as a draft/);
}));

test('kosmos#6717: a draft that cannot be written leaves the box exactly as it is', () => withAgent(async (roster, card) => {
  const p = pane(PERSON);
  chat.setDraftSaver(() => ({ ok: false, because: 'disk full' }));
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left');
  assert.match(r.because, /the draft could not be saved \(disk full\)/);
  assert.equal(p.clears(), 0, 'nothing cleared without a saved copy');
  assert.equal(p.enters(), 0);
  assert.equal(p.state.text, PERSON);
  // CONTROL: no saver at all is the same.
  chat.setDraftSaver(null);
  assert.equal((await chat.recoverStuckInput(card, SINCE)).outcome, 'waiting');
  assert.equal(p.clears(), 0);
}));

test('kosmos#6717: the board\'s own line is pressed, even after a restart that left it no retries; nothing is drafted', () => withAgent(async (roster, card) => {
  const MSG = 'Kosmos here: please read the ruling on the card and carry on with the fix you described this morning.';
  const first = pane('');
  first.calls.length = 0;
  // A delivery whose Enter does not take: the box keeps the line (the pane ignores this one Enter).
  const fn = (args) => {
    if (args[0] === 'send-keys' && args[args.length - 1] === 'Enter') return ok();
    return first(args);
  };
  chat.setRunner(fn);
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION: left in the box');
  chat.restartUnsentForTests();
  const p = pane(MSG);
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'pressed', JSON.stringify(r));
  assert.equal(p.enters(), 1);
  assert.deepEqual(p.state.sent, [MSG]);
  assert.equal(saved.length, 0, 'the board\'s own line is not a draft');
  assert.equal(p.clears(), 0);
}));

/* The 0.7.83 report (#7784 item 1): a delivery sat unsent over 15 minutes with posts held behind it. A long line
   scrolls in the box, so it is remembered by the end it showed; a pane resized since wraps the same end to a different
   length, the exact rule no longer knows it, and the delivery whose wider rule would press it never comes (posts wait
   while the box holds text). The sweep decides it by the wider rule, as a delivery would. */
const LONG = Array.from({ length: 30 }, (_, i) => `Kosmos here, point ${i} of the release ruling for the room`).join(', ') + '.';
function leaveLong(roster, width) {
  const first = pane('', { keep: 7, width });
  const fn = (args) => (args[0] === 'send-keys' && args[args.length - 1] === 'Enter' ? ok() : first(args));
  chat.setRunner(fn);
  assert.equal(chat.deliver('al', LONG, roster).unsubmitted, true, 'PRECONDITION: left in the box');
}
test('kosmos#6717: the board\'s own long line, scrolled in a pane resized since, is pressed by the sweep', () => withAgent(async (roster, card) => {
  leaveLong(roster, 76);
  const p = pane(LONG, { keep: 7, width: 60 });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'pressed', JSON.stringify(r));
  assert.equal(p.enters(), 1);
  assert.deepEqual(p.state.sent, [LONG]);
  assert.equal(saved.length, 0, 'the board\'s own line is not a draft');
  assert.equal(p.clears(), 0);
}));
test('kosmos#6717: a short box showing only part of the board\'s long line is a person\'s cut: drafted, never pressed', () => withAgent(async (roster, card) => {
  leaveLong(roster, 76);
  const CUT = LONG.slice(-300).replace(/^\S*\s/, '');   // 4 to 6 rows at this width, all of it drawn
  const p = pane(CUT, { width: 76 });
  assert.ok(wrap(CUT, 76).length >= 4 && wrap(CUT, 76).length <= 6, 'PRECONDITION: a 4 to 6 row box, rows: ' + wrap(CUT, 76).length);
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted', JSON.stringify(r));
  assert.equal(p.enters(), 0, 'nothing pressed');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].text.replace(/\s+/g, ' ').trim(), CUT);
}));
test('kosmos#6717: a long line cut down to a short box between the sweep\'s look and the Enter is not pressed', () => withAgent(async (roster, card) => {
  leaveLong(roster, 76);
  const CUT = LONG.slice(-300).replace(/^\S*\s/, '');
  const p = pane(LONG, { keep: 7, width: 60 });
  let looks = 0;
  const fn = (args) => {
    if (args[0] === 'capture-pane' && args.includes('-e')) { looks += 1; if (looks >= 3) p.state.text = CUT; }
    return p(args);
  };
  chat.setRunner(fn);
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.ok(looks >= 3, 'PRECONDITION: the box was read again before the Enter, looks: ' + looks);
  assert.notEqual(r.outcome, 'pressed', JSON.stringify(r));
  assert.equal(p.enters(), 0, 'nothing pressed');
}));
test('kosmos#6717: a long text that only ends like the board\'s line, with words of a person\'s after it, is left', () => withAgent(async (roster, card) => {
  leaveLong(roster, 76);
  const p = pane(LONG + ' and ' + PERSON, { keep: 7, width: 60 });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left', JSON.stringify(r));
  assert.equal(r.because, 'it is too long to read whole');
  assert.equal(p.enters() + p.clears(), 0);
  assert.equal(saved.length, 0);
}));

test('kosmos#6717: the board\'s own line on an agent that is no longer idle is not pressed', () => withAgent(async (roster, card) => {
  const MSG = 'Kosmos here: please read the ruling on the card and carry on with the fix you described this morning.';
  const first = pane('');
  chat.setRunner((args) => (args[0] === 'send-keys' && args[args.length - 1] === 'Enter' ? ok() : first(args)));
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION');
  const p = pane(MSG);
  roster[0].state = 'working';
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'waiting');
  assert.equal(r.because, 'not idle');
  assert.equal(p.enters(), 0);
  // CONTROL: idle again, it is pressed.
  roster[0].state = 'idle';
  assert.equal((await chat.recoverStuckInput(card, SINCE)).outcome, 'pressed');
}));

test('kosmos#6717: the board\'s line with the person\'s words added is not the board\'s: drafted whole, not sent', () => withAgent(async (roster, card) => {
  const MSG = 'Kosmos here: please read the ruling on the card and carry on with the fix you described this morning.';
  const first = pane('');
  chat.setRunner((args) => (args[0] === 'send-keys' && args[args.length - 1] === 'Enter' ? ok() : first(args)));
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION');
  const p = pane(MSG + ' and also the invoice');
  saveInto(p);
  const lines = () => { try { return JSON.parse(fs.readFileSync(path.join(require('./store').ROOT, 'unsent-lines.json'), 'utf8')); } catch { return {}; } };
  assert.equal(Object.keys(lines()).length, 1, 'PRECONDITION: the board remembers its line');
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted');
  assert.equal(p.enters(), 0);
  assert.equal(saved[0].text, MSG + ' and also the invoice');
  assert.deepEqual(lines(), {}, 'its line went with the box, so it is forgotten');
}));

test('kosmos#6717: ghost (dim) text is not text: nothing is pressed, saved or cleared', () => withAgent(async (roster, card) => {
  const ghost = [RULE, '\x1b[39m❯ \x1b[2m@src/engine/chat.js\x1b[0m', RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
  const p = pane('', { raw: ghost });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'waiting');
  assert.equal(r.because, 'empty');
  assert.equal(p.clears() + p.enters(), 0);
  assert.equal(saved.length, 0);
}));

test('kosmos#6717: a folded paste or image is left in the box (its words are not on screen to save)', () => withAgent(async (roster, card) => {
  for (const folded of ['[Pasted text #1]', 'see this [Pasted text #2 +40 lines] please', '[Image #1] what is this']) {
    chat.resetForTests();
    chat.setRosterSource(() => roster);
    const p = pane(folded);
    saveInto(p);
    const r = await chat.recoverStuckInput(card, SINCE);
    assert.equal(r.outcome, 'left', folded);
    assert.equal(p.clears() + p.enters(), 0, folded);
  }
  assert.equal(saved.length, 0);
}));

test('kosmos#6717: a card that is not idle, or a held one, is not touched', () => withAgent(async (roster, card) => {
  const p = pane(PERSON);
  saveInto(p);
  roster[0].state = 'working';
  assert.equal((await chat.recoverStuckInput(card, SINCE)).outcome, 'waiting');
  assert.equal(p.clears(), 0);
  chat.setRosterSource(() => null);
  roster[0].state = 'idle';
  assert.equal((await chat.recoverStuckInput(card, SINCE)).outcome, 'waiting', 'no roster: nothing done');
  assert.equal(p.clears(), 0);
  assert.equal(saved.length, 0);
}));

test('kosmos#6717: someone typing while the box is cleared stops the clearing, and their words stay', () => withAgent(async (roster, card) => {
  const LONG = PERSON + ' ' + 'and the third one, and a note on the fourth. '.repeat(6);
  const p = pane(LONG, { onClear: (n, s) => { if (n === 1) s.text += ' WAIT'; } });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted-not-cleared', JSON.stringify(r));
  assert.equal(p.clears(), 1, 'stopped after the round that showed new words');
  assert.ok(p.state.text.endsWith('WAIT'));
  assert.equal(saved[0].text.replace(/\s+/g, ''), LONG.replace(/\s+/g, ''), 'the draft still holds all of the stuck text');
}));

test('kosmos#6717: a stuck text of several rows is cleared row by row and kept word for word', () => withAgent(async (roster, card) => {
  const LONG = Array.from({ length: 9 }, (_, i) => `line ${i} of what the person wrote out at length`).join(' ');
  assert.equal(wrap(LONG).length, 6, 'PRECONDITION: six rows, the most a box can draw and still show all it holds');
  const p = pane(LONG);
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted');
  assert.equal(p.clears(), wrap(LONG).length, 'one round a row');
  assert.equal(saved[0].text, LONG, 'word for word');
}));

test('kosmos#6717: a box drawing seven rows may be hiding its start (a pasted line scrolls), so it is left whole', () => withAgent(async (roster, card) => {
  const PASTED = Array.from({ length: 40 }, (_, i) => `point ${i} about the release plan`).join(', ');
  for (const keep of [7, 0]) {   // scrolled to its last 7 rows; and typed slowly, all of it drawn
    chat.resetForTests();
    chat.setRosterSource(() => roster);
    const p = pane(PASTED, { keep });
    saveInto(p);
    const r = await chat.recoverStuckInput(card, SINCE);
    assert.equal(r.outcome, 'left', 'rows kept: ' + keep);
    assert.equal(r.because, 'it is too long to read whole');
    assert.equal(p.clears() + p.enters(), 0);
  }
  assert.equal(saved.length, 0, 'no fragment saved as if it were the whole text');
}));

test('kosmos#11311: a box under a "more" edge hides its start however few rows it shows, so it is left whole', () => withAgent(async (roster, card) => {
  const calls = [];
  const drawn = ['─── ↑ 2 more ' + '─'.repeat(66), '  the last words', '  of a person', RULE, '  ⏵⏵ bypass permissions on'].join('\n') + '\n';
  chat.setRosterSource(() => roster);
  chat.setRunner((args) => { calls.push(args); return { ran: true, spawnFailed: false, status: 0, out: args[0] === 'capture-pane' ? drawn : '0\n', err: '' }; });
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left');
  assert.equal(r.because, 'it is too long to read whole');
  assert.equal(calls.filter((a) => a[0] === 'send-keys').length, 0);
}));

test('kosmos#6717: an agent whose terminal window someone has open is left alone (the text is in front of them)', () => withAgent(async (roster, card) => {
  const p = pane(PERSON, { attached: true });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left');
  assert.match(r.because, /terminal window is open/);
  assert.equal(p.clears() + p.enters(), 0);
  assert.equal(saved.length, 0);
}));

test('kosmos#6717: a clearing that tmux refused is tried again next minute, and the text is kept once', () => withAgent(async (roster) => {
  const p = pane(PERSON);
  let refuse = true;
  chat.setRunner((args) => (refuse && args[0] === 'send-keys' && args.includes('C-u') ? { ran: true, spawnFailed: false, status: 1, out: '', err: 'no' } : p(args)));
  saveInto(p);
  const lines = [];
  const tick = stuck.makeTick({ allowed: () => true, roster: () => roster, recover: (c, s) => chat.recoverStuckInput(c, s), stuckMs: chat.STUCK_INPUT_MS, log: (l) => lines.push(l) });
  await tick(); await tick();
  assert.equal(lines.length, 1, 'said once');
  assert.match(lines[0], /tmux refused the keys/);
  refuse = false;
  await tick();
  assert.equal(p.state.text, '', 'cleared once tmux took the keys');
  assert.equal(drafts.list('al').length, 1, 'one draft for the three tries');
}));

test('kosmos#6717: the sweep picks idle Claude Code cards whose box has held text ten minutes, and says a left text once', async () => {
  const now = Date.now();
  const at = (min) => ({ since: new Date(now - min * 60000).toISOString() });
  const board = fleet.install([
    fleet.agent('a', { state: 'idle' }), fleet.agent('b', { state: 'idle' }), fleet.agent('c', { state: 'working' }),
    fleet.agent('d', { state: 'idle', runner: 'codex', command: 'node', screen: '› Ask Codex to do anything\n  gpt-5.6-sol default · ~/Kosmos/agents/d' }), fleet.agent('e', { state: 'idle' }), fleet.agent('f', { state: 'idle' }),
  ]);
  let cards;
  try {
    const box = { a: at(11), b: at(9), c: at(30), d: at(30), f: at(10) };
    cards = board.agents.map((c) => (box[c.sessionName] ? { ...c, unsentInput: box[c.sessionName] } : c));
  } finally { board.restore(); }
  assert.deepEqual(cards.map((c) => c.sessionName).sort(), ['a', 'b', 'c', 'd', 'e', 'f'], 'PRECONDITION: the fleet cards');
  assert.deepEqual(stuck.stuckCards(cards, now, chat.STUCK_INPUT_MS).map((c) => c.sessionName).sort(), ['a', 'f']);
  const lines = [];
  const tick = stuck.makeTick({ allowed: () => true, roster: () => cards, now: () => now, stuckMs: chat.STUCK_INPUT_MS,
    recover: async () => ({ outcome: 'left', because: 'it holds a pasted block' }), log: (l) => lines.push(l) });
  await tick(); await tick();
  assert.equal(lines.length, 2, 'once per card, not every minute');
  const off = stuck.makeTick({ allowed: () => false, roster: () => cards, stuckMs: chat.STUCK_INPUT_MS, recover: async () => { throw new Error('ran'); }, log: () => {} });
  await off();
});

test('kosmos#6717: a draft is drawn in the conversation at its time as Kosmos\'s line, never as a message, and dismissed by id', () => {
  const a = drafts.add('al', PERSON, { since: SINCE });
  assert.equal(a.ok, true);
  const t0 = Date.parse(drafts.list('al')[0].at);
  const rows = [
    { at: new Date(t0 - 1000).toISOString(), text: 'earlier', from: null },
    { at: new Date(t0 + 1000).toISOString(), text: 'later', from: 'al' },
  ];
  const out = chat.withDraftRows(rows, drafts.list('al'));
  assert.equal(out.length, 3);
  assert.equal(out[1].kind, 'kosmos');
  assert.equal(out[1].draft, true);
  assert.equal(out[1].draftId, a.id);
  assert.equal(out[1].text, PERSON);
  assert.equal(out[1].from, null);
  assert.equal(rows.length, 2, 'the stored rows are untouched');
  // An undated row (a question read off the screen) stays last: drafts go among dated rows only.
  const q = { id: 'needs-you-question:al', at: null, text: 'which one?', from: 'al', kind: 'question' };
  const withQ = chat.withDraftRows(rows.concat([q]), drafts.list('al'));
  assert.equal(withQ[withQ.length - 1], q);
  assert.equal(drafts.dismiss('al', 'nope00000000'), false);
  assert.equal(drafts.dismiss('al', a.id), true);
  assert.deepEqual(drafts.list('al'), []);
  assert.equal(chat.withDraftRows(rows, drafts.list('al')), rows);
  // Kept privately, and one agent's drafts are not another's.
  drafts.add('al', 'x');
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(drafts.fileFor('al')).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(drafts.fileFor('al'))).mode & 0o777, 0o700, 'the folder too');
  }
  assert.deepEqual(drafts.list('Al'), []);
});

test('kosmos#6717: a box the keys do not empty is saved once and not cleared at again for the same text', () => withAgent(async (roster) => {
  const p = pane(PERSON, { onClear: (n, s) => { s.text = PERSON; } });   // keys rebound (vim mode, a newer Claude Code)
  saveInto(p);
  const lines = [];
  const tick = stuck.makeTick({ allowed: () => true, roster: () => roster, recover: (c, s) => chat.recoverStuckInput(c, s), stuckMs: chat.STUCK_INPUT_MS, log: (l) => lines.push(l) });
  await tick();
  const rounds = p.clears();
  assert.ok(rounds > 0 && rounds <= 2 * 1 + 6, 'bounded: ' + rounds);
  await tick();
  await tick();
  assert.equal(p.clears(), rounds, 'not cleared at again every minute');
  assert.equal(drafts.list('al').length, 1, 'one draft, not one a minute');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /the box was not cleared \(the box did not empty\)/);
  assert.equal(p.enters(), 0);
  // The same text saved again (a later attempt) is the same draft, never a second copy.
  assert.equal(drafts.add('al', PERSON).id, drafts.list('al')[0].id);
  assert.equal(drafts.list('al').length, 1);
}));

test('kosmos#6717: with the most drafts already kept, none is dropped: the box is left and the log says why', () => withAgent(async (roster, card) => {
  for (let i = 0; i < drafts.MAX_KEPT; i += 1) assert.equal(drafts.add('al', 'kept ' + i).ok, true);
  const p = pane(PERSON);
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left', JSON.stringify(r));
  assert.match(r.because, /20 drafts are already kept/);
  assert.equal(p.clears() + p.enters(), 0, 'the box is untouched');
  const kept = drafts.list('al');
  assert.equal(kept.length, drafts.MAX_KEPT);
  assert.equal(kept[0].text, 'kept 0', 'the oldest unseen draft is still there');
}));

test('kosmos#6717: a box read empty once mid-redraw is not taken as cleared: the next read decides', () => withAgent(async (roster, card) => {
  const LONG = PERSON + ' and the remainder that is still in the box after the first round of keys';
  let reads = 0;
  const p = pane(LONG, {});
  const real = p;
  chat.setRunner((args) => {
    if (args[0] === 'capture-pane' && args.includes('-e') && real.state.rounds === 1 && reads++ === 0) return ok(draw(''));   // one redraw
    return real(args);
  });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted');
  assert.equal(p.state.text, '', 'it carried on until the box really was empty');
  assert.ok(p.clears() >= 2);
}));

test('kosmos#6717: what a round leaves must be the old text with a row taken out; a letter typed is not, even one it holds', () => {
  assert.equal(chat.stuckShrunk('a1b2c3', 'a1b2'), true, 'the last row');
  assert.equal(chat.stuckShrunk('a1b2c3', 'b2c3'), true, 'the first row');
  assert.equal(chat.stuckShrunk('a1b2c3', 'a1c3'), true, 'a middle row (cursor on it)');
  assert.equal(chat.stuckShrunk('a1b2c3', 'a1b2e'), false, 'a letter typed after what was left');
  assert.equal(chat.stuckShrunk('abcabc', 'abca'), true);
  assert.equal(chat.stuckShrunk('a1b2c3', 'a1b2c3'), false, 'nothing taken out');
  assert.equal(chat.stuckShrunk('a1b2c3', 'a1b2c3x'), false, 'longer');
});

test('kosmos#6717: a letter typed during the clearing, one the old text already holds, stops it', () => withAgent(async (roster, card) => {
  const LONG = PERSON + ' ' + 'and the third one, and a note on the fourth. '.repeat(6);
  const p = pane(LONG, { onClear: (n, s) => { if (n === 1) s.text += 'e'; } });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted-not-cleared', JSON.stringify(r));
  assert.equal(p.clears(), 1);
  assert.ok(p.state.text.endsWith('e'), 'their letter is still there');
}));

test('kosmos#6717: words typed between two rounds are seen before the next keys, which are then not sent', () => withAgent(async (roster, card) => {
  const LONG = PERSON + ' ' + 'and the third one, and a note on the fourth. '.repeat(6);
  const p = pane(LONG);
  let looks = 0;
  chat.setRunner((args) => {
    if (args[0] === 'capture-pane' && args.includes('-e') && p.state.rounds === 1 && ++looks === 2) p.state.text += ' hold on';   // typed after the round was read
    return p(args);
  });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted-not-cleared', JSON.stringify(r));
  assert.equal(p.clears(), 1, 'no keys after the words appeared');
  assert.ok(p.state.text.endsWith('hold on'));
}));

test('kosmos#6717: the board\'s own line whose Enter does not take is said once in the log, and nothing is drafted', () => withAgent(async (roster) => {
  const MSG = 'Kosmos here: please read the ruling on the card and carry on with the fix you described this morning.';
  const first = pane('');
  chat.setRunner((args) => (args[0] === 'send-keys' && args[args.length - 1] === 'Enter' ? ok() : first(args)));
  assert.equal(chat.deliver('al', MSG, roster).unsubmitted, true, 'PRECONDITION');
  const p = pane(MSG);
  let enters = 0;
  chat.setRunner((args) => { if (args[0] === 'send-keys' && args[args.length - 1] === 'Enter') { enters += 1; return ok(); } return p(args); });   // Enter rebound
  saveInto(p);
  const lines = [];
  const tick = stuck.makeTick({ allowed: () => true, roster: () => roster, recover: (c, s) => chat.recoverStuckInput(c, s), stuckMs: chat.STUCK_INPUT_MS, log: (l) => lines.push(l) });
  await tick(); await tick(); await tick();
  assert.equal(lines.length, 1, lines.join(''));
  assert.match(lines[0], /left the text in the box \(Enter on the line Kosmos had left there did not send it\)/);
  assert.equal(enters, 1,
    'pressed once by this sweep, not every minute (the #6436 retries keep their own day bound)');
  assert.equal(saved.length, 0);
  assert.equal(p.clears(), 0);
}));

test('kosmos#6717: a text given up on stays given up through a minute busy, and a new text is tried', async () => {
  const now = Date.now();
  const board = fleet.install([fleet.agent('a', { state: 'idle' })]);
  const card = { ...board.agents[0], unsentInput: { since: new Date(now - 11 * 60000).toISOString() } };
  board.restore();
  const roster = [card];
  let tries = 0;
  const tick = stuck.makeTick({ allowed: () => true, roster: () => roster, now: () => now, stuckMs: chat.STUCK_INPUT_MS,
    recover: async () => { tries += 1; return { outcome: 'drafted-not-cleared', because: 'the box did not empty' }; }, log: () => {} });
  await tick();
  card.state = 'working'; await tick();
  card.state = 'idle'; await tick();
  assert.equal(tries, 1, 'not tried again for the same text');
  card.unsentInput = { since: new Date(now - 12 * 60000).toISOString() };
  await tick();
  assert.equal(tries, 2, 'a new text is a new try');
});

test('kosmos#6717: a round that only takes out a line break (the text reads the same) is not given up on; the next round goes on', () => withAgent(async (roster, card) => {
  const p = pane(PERSON + ' and the rest of it, which runs onto a second row of the box');
  let before = null;
  chat.setRunner((args) => {
    if (args[0] === 'send-keys' && args.includes('C-u') && p.state.rounds === 0 && before === null) { before = p.state.text; p.state.rounds += 1; return ok(); }   // a line break only
    return p(args);
  });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted', JSON.stringify(r));
  assert.equal(p.state.text, '');
  assert.ok(before !== null, 'PRECONDITION: the first round changed nothing on screen');
}));

test('kosmos#6717: a piece of a text already kept (a clearing that stopped partway) is not kept again', () => {
  const whole = drafts.add('al', 'first row of it and second row of it');
  assert.equal(whole.ok, true);
  const piece = drafts.add('al', 'first row of it and second row');
  assert.equal(piece.id, whole.id, 'the start, rows cut from the end');
  assert.equal(piece.already, true);
  assert.equal(drafts.list('al').length, 1);
  assert.equal(drafts.add('al', 'row of it and second row of it').id, whole.id, 'the end, rows cut from the start');
  // CONTROL: different words are a new draft, and so is a short text the kept one merely contains.
  assert.notEqual(drafts.add('al', 'something else entirely').id, whole.id);
  const short = drafts.add('al', 'row');
  assert.notEqual(short.id, whole.id, 'a short text is never taken for a piece');
  assert.equal(short.already, undefined);
  assert.notEqual(drafts.add('al', 'row of it and second').id, whole.id, 'from the middle of the kept text: not what a clear leaves');
  assert.equal(drafts.list('al').length, 4);
  // CONTROL: a draft kept more than an hour ago is not where a leftover comes from.
  const file = drafts.fileFor('al');
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  rec.drafts = rec.drafts.map((d) => (d.id === whole.id ? { ...d, at: new Date(Date.now() - 61 * 60 * 1000).toISOString() } : d));
  fs.writeFileSync(file, JSON.stringify(rec));
  assert.notEqual(drafts.add('al', 'first row of it and second row').id, whole.id, 'an old draft that starts the same way is another text');
  const again = drafts.add('al', 'first row of it and second row of it');
  assert.equal(again.id, whole.id, 'the exact same text is still the same draft');
  const movedAt = Date.parse(drafts.list('al').find((d) => d.id === whole.id).at);
  assert.ok(Date.now() - movedAt < 60 * 1000, 'and it moves to now, so today\'s clear is seen today');
});

test('kosmos#6717: a store that keeps refusing the draft is said once in the log, and the box is never cleared', () => withAgent(async (roster) => {
  const p = pane(PERSON);
  chat.setDraftSaver(() => ({ ok: false, because: 'the drafts kept for this agent cannot be read right now' }));
  const lines = [];
  const tick = stuck.makeTick({ allowed: () => true, roster: () => roster, recover: (c, s) => chat.recoverStuckInput(c, s), stuckMs: chat.STUCK_INPUT_MS, log: (l) => lines.push(l) });
  await tick(); await tick();
  assert.equal(lines.length, 1);
  assert.match(lines[0], /left the text in the box \(the draft could not be saved/);
  assert.equal(p.clears(), 0);
}));

test('kosmos#6717: rounds that only empty blank rows (the text reads the same, the box draws fewer rows) are progress, not a stall', () => withAgent(async (roster, card) => {
  const p = pane('first line of it');
  let blanks = 2;
  const drawn = () => [RULE, '\x1b[39m❯\u00a0' + (p.state.text || ''), ...Array.from({ length: blanks }, () => '  '), RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
  chat.setRunner((args) => {
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok(p.state.text || blanks ? drawn() : draw(''));
    if (args[0] === 'send-keys' && args.includes('C-u') && blanks > 0) { blanks -= 1; p.state.rounds += 1; return ok(); }
    return p(args);
  });
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted', JSON.stringify(r));
  assert.equal(blanks, 0);
  assert.equal(p.state.text, '');
}));

/* kosmos#9947 (Mortals, 12-04): a long line of Kosmos's own, logged as sent, came back into the box (or never left it),
   with no record left to press. Over STUCK_ROWS_MAX rows the sweep left it for six days. The board now keeps a hash of
   each long line it pastes, so a box that is exactly one of them is saved and cleared like a short box. */
const NOTICE = 'Kosmos here: your instructions file has changed since you started. Read the section headed "The Kosmos+ community" in it now. What it says now replaces anything you read there when you started. To help you find what changed, the changed lines are listed in a file beside your instructions, under Notice 1 (a pointer only: still read the sections themselves). Do not take part in the community now because of this notice. How to take part is printed by the community guide: read it there before you next take part. Apart from that reading, this notice is not itself a task: follow the new text from here wherever it applies.';
const TYPED_FILE = () => path.join(require('./store').ROOT, 'typed-lines.json');
const squashed = (t) => String(t).replace(/\s+/g, '');
function typedBack(roster, keep) {
  const p = pane('', { keep });
  const v = chat.deliver('al', NOTICE, roster);
  assert.equal(v.state, chat.DELIVERY.PLACED, 'PRECONDITION: the board saw it go');
  assert.deepEqual(p.state.sent, [NOTICE]);
  chat.restartUnsentForTests();   // a board restart: nothing held in memory, and no unsent record for it
  p.calls.length = 0;
  return p;
}

test('kosmos#9947: a long line the board pasted, back in the box after it read as sent, is saved and cleared after a restart, never pressed', () => withAgent(async (roster, card) => {
  const p = typedBack(roster, 0);
  assert.ok(wrap(NOTICE).length > 8, 'PRECONDITION: more rows than STUCK_ROWS_MAX, and than a scrolled box shows');
  p.state.text = NOTICE;   // Claude Code put it back
  p.calls.length = 0;
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'drafted', JSON.stringify(r));
  assert.equal(p.enters(), 0, 'a stale line of ours is not pressed');
  assert.equal(saved.length, 1);
  assert.equal(squashed(saved[0].text), squashed(NOTICE), 'kept word for word');
  assert.equal(p.state.text, '', 'the box is empty, so the agent hears again');
}));

test('kosmos#9947 CONTROL: the same long box with one word not ours is still left as too long to read whole', () => withAgent(async (roster, card) => {
  const p = typedBack(roster, 0);
  p.state.text = NOTICE.replace('community', 'kommunity');
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left');
  assert.equal(r.because, 'it is too long to read whole');
  assert.equal(p.clears() + p.enters(), 0);
  assert.equal(saved.length, 0);
}));

/* Held 'left' by two causes at once (a 7-row box, and an end is not the whole): the row gate alone is pinned by the seven-row test,
   whole-only matching by the person's-words-after test. This one is the case as it looks on screen. */
test('kosmos#9947: a scrolled box showing only the end of a line the board pasted is still left (its start may be hidden)', () => withAgent(async (roster, card) => {
  const p = typedBack(roster, 7);
  assert.ok(wrap(NOTICE).length > 7, 'PRECONDITION: the box scrolls');
  p.state.text = NOTICE;
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left');
  assert.equal(r.because, 'it is too long to read whole');
  assert.equal(p.clears(), 0);
}));

test('kosmos#9947: the kept record holds hashes, never words, nothing for a short line, and nothing past its days', () => withAgent(async (roster, card) => {
  const p = typedBack(roster, 0);
  const raw = fs.readFileSync(TYPED_FILE(), 'utf8');
  for (const word of ['Kosmos', 'instructions', 'community', 'Notice']) assert.equal(raw.includes(word), false, 'a word of the line is on disk: ' + word);
  const kept = JSON.parse(raw);
  const entries = Object.values(kept).flat();
  assert.equal(entries.length, 1);
  assert.match(entries[0].h, /^[0-9a-f]{64}$/);
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(TYPED_FILE()).mode & 0o777, 0o600);
  // A short line is not kept.
  chat.deliver('al', 'a short line', roster);
  assert.equal(Object.values(JSON.parse(fs.readFileSync(TYPED_FILE(), 'utf8'))).flat().length, 1, 'a short line was kept');
  // Past its days the same line is left again.
  for (const list of Object.values(kept)) for (const e of list) e.at = Date.now() - 15 * 24 * 60 * 60 * 1000;
  fs.writeFileSync(TYPED_FILE(), JSON.stringify(kept));
  chat.restartUnsentForTests();
  p.state.text = NOTICE;
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left', 'a record past its days still cleared the box');
}));

/* Round 1: a pasted line scrolls at 7 rows, so a box drawing exactly 7 may be a longer text showing only its end. If that
   end is all of one of ours, the words above it are a person's and out of sight: left, never cleared. */
test('kosmos#9947: a box of exactly seven rows that reads as a line of ours is left (it may be the end of a longer text)', () => withAgent(async (roster, card) => {
  let SEVEN = 'Kosmos here: a reminder about the release plan.';
  for (let i = 0; wrap(SEVEN + ' implementation-checkpoint-' + i + '.').length <= 7; i++) SEVEN += ' implementation-checkpoint-' + i + '.';
  assert.equal(wrap(SEVEN).length, 7, 'PRECONDITION: seven rows');
  assert.ok(squashed(SEVEN).length >= 400, 'PRECONDITION: long enough to be kept');
  const p = pane('');
  chat.deliver('al', SEVEN, roster);
  chat.restartUnsentForTests();
  p.calls.length = 0;
  p.state.text = SEVEN;   // on screen the same as a person's longer text scrolled to show only this end
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left', JSON.stringify(r));
  assert.equal(p.clears() + p.enters(), 0);
  assert.equal(saved.length, 0);
  // CONTROL: one sentence more, eight rows, and the same line of ours is saved and cleared.
  chat.resetForTests();
  chat.setRosterSource(() => roster);
  const EIGHT = SEVEN + ' And one more sentence to make it reach an eighth row of the box.';
  assert.equal(wrap(EIGHT).length, 8, 'PRECONDITION: eight rows');
  const q = pane('');
  chat.deliver('al', EIGHT, roster);
  chat.restartUnsentForTests();
  q.state.text = EIGHT;
  saveInto(q);
  assert.equal((await chat.recoverStuckInput(card, SINCE)).outcome, 'drafted');
}));

test('kosmos#9947: a line of ours kept in memory past its days, with no restart, is left', () => withAgent(async (roster, card) => {
  const p = typedBack(roster, 0);
  chat.deliver('al', NOTICE.replace('Kosmos here', 'Kosmos again'), roster);   // loads the record into memory before the clock moves
  const realNow = Date.now;
  const later = realNow() + 15 * 24 * 60 * 60 * 1000;
  Date.now = () => later;
  try {
    p.state.text = NOTICE;
    saveInto(p);
    const r = await chat.recoverStuckInput(card, SINCE);
    assert.equal(r.outcome, 'left');
  } finally { Date.now = realNow; }
}));

test('kosmos#9947: a hash past its days is dropped from the record the next time it is saved', () => withAgent(async (roster) => {
  typedBack(roster, 0);
  const kept = JSON.parse(fs.readFileSync(TYPED_FILE(), 'utf8'));
  for (const list of Object.values(kept)) for (const e of list) e.at = Date.now() - 15 * 24 * 60 * 60 * 1000;
  fs.writeFileSync(TYPED_FILE(), JSON.stringify(kept));
  chat.restartUnsentForTests();
  const OTHER = NOTICE.replace('Kosmos here', 'Kosmos again');
  pane('');
  chat.deliver('al', OTHER, roster);
  const now = Object.values(JSON.parse(fs.readFileSync(TYPED_FILE(), 'utf8'))).flat();
  assert.equal(now.length, 1, 'only the new line: the old hash is gone from disk');
}));

test('kosmos#9947: a record that cannot be written never fails the delivery', () => withAgent(async (roster) => {
  const dir = path.dirname(TYPED_FILE());
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(TYPED_FILE(), { force: true });
  fs.mkdirSync(TYPED_FILE());   // a folder where the file goes: every write fails
  try {
    const p = pane('');
    const v = chat.deliver('al', NOTICE, roster);
    assert.equal(v.state, chat.DELIVERY.PLACED, v.because);
    assert.deepEqual(p.state.sent, [NOTICE]);
    assert.equal(fs.statSync(TYPED_FILE()).isDirectory(), true, 'PRECONDITION: the save had nowhere to go');
    // The save was tried and failed, and this run still holds the hash in memory.
    const panes = new Set(p.calls.filter((c) => c[0] === 'paste-buffer').map((c) => c[c.indexOf('-t') + 1]));
    assert.ok([...panes].some((t) => chat.typedForTests.whole(t, NOTICE)), 'the line was recorded');
  } finally { fs.rmSync(TYPED_FILE(), { recursive: true, force: true }); }
}));

test('kosmos#9947: a pane keeps its last five lines, and past 200 panes the one typed into longest ago is dropped', () => {
  chat.resetForTests();
  const T = chat.typedForTests;
  const line = (i) => 'Kosmos here, line ' + i + ': ' + 'abcdefghij'.repeat(45);
  for (let i = 0; i < 6; i++) T.remember('s:0.0', line(i));
  assert.equal(T.whole('s:0.0', line(0)), false, 'the oldest of six is dropped');
  for (let i = 1; i < 6; i++) assert.equal(T.whole('s:0.0', line(i)), true, 'line ' + i + ' kept');
  assert.equal(T.whole('other:0.0', line(5)), false, 'kept for its own pane only');
  for (let i = 0; i < 200; i++) T.remember('p' + i + ':0.0', line(i));
  assert.equal(T.whole('s:0.0', line(5)), false, 'the pane typed into longest ago is dropped');
  assert.equal(T.whole('p0:0.0', line(0)), true);
  T.remember('p0:0.0', line(1));   // p0 typed into again: now newest
  T.remember('q:0.0', line(2));
  assert.equal(T.whole('p0:0.0', line(0)), true, 'a pane typed into again is not the one dropped');
  assert.equal(T.whole('p1:0.0', line(1)), false);
  const kept = JSON.parse(fs.readFileSync(TYPED_FILE(), 'utf8'));
  assert.equal(Object.keys(kept).length, 200, 'the same on disk');
});

test('kosmos#9947: a person\'s words after our whole line, in a box over seven rows, are left', () => withAgent(async (roster, card) => {
  const p = typedBack(roster, 0);
  p.state.text = NOTICE + ' and please also check the invoice';
  saveInto(p);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left');
  assert.equal(p.clears() + p.enters(), 0);
  assert.equal(saved.length, 0);
}));

test('kosmos#9947: a running board drops a hash past its days from disk at its next save', () => {
  chat.resetForTests();
  const T = chat.typedForTests;
  const line = (i) => 'Kosmos here, line ' + i + ': ' + 'abcdefghij'.repeat(45);
  T.remember('a:0.0', line(1));
  const realNow = Date.now;
  const later = realNow() + 15 * 24 * 60 * 60 * 1000;
  Date.now = () => later;
  try { T.remember('b:0.0', line(2)); } finally { Date.now = realNow; }
  const kept = JSON.parse(fs.readFileSync(TYPED_FILE(), 'utf8'));
  assert.deepEqual(Object.keys(kept), ['b:0.0']);
});

test('kosmos#9947: a paste tmux refused is not recorded (only a line it took whole can match a box)', () => withAgent(async (roster) => {
  const p = pane('');
  const fn = (args) => (args[0] === 'paste-buffer' ? { ran: true, spawnFailed: false, status: 1, out: '', err: 'no pane' } : p(args));
  chat.setRunner(fn);
  const v = chat.deliver('al', NOTICE, roster);
  assert.notEqual(v.state, chat.DELIVERY.PLACED, 'PRECONDITION: the paste failed');
  const panes = new Set(p.calls.filter((c) => c[0] === 'display-message' || c[0] === 'capture-pane').map((c) => c[c.indexOf('-t') + 1]).filter(Boolean));
  assert.ok(panes.size > 0, 'PRECONDITION: the pane is known');
  for (const t of panes) assert.equal(chat.typedForTests.whole(t, NOTICE), false, 'recorded on a failed paste: ' + t);
  // CONTROL: the same line pasted whole into the same pane is recorded.
  chat.setRunner(p);
  chat.deliver('al', NOTICE, roster);
  assert.ok([...panes].some((t) => chat.typedForTests.whole(t, NOTICE)), 'recorded when the paste lands');
}));

test('kosmos#9947: a line of 399 letters is not kept and one of 400 is (spaces not counted)', () => {
  chat.resetForTests();
  const T = chat.typedForTests;
  const of = (n) => ('a b ').repeat(n).slice(0, 2 * n);   // n letters, a space after each
  assert.equal(of(399).replace(/\s/g, '').length, 399, 'PRECONDITION');
  assert.equal(of(400).replace(/\s/g, '').length, 400, 'PRECONDITION');
  T.remember('s:0.0', of(399));
  T.remember('s:0.0', of(400));
  assert.equal(T.whole('s:0.0', of(399)), false);
  assert.equal(T.whole('s:0.0', of(400)), true);
});

test('kosmos#9947: a long line of ours in a box whose terminal someone has open is left alone', () => withAgent(async (roster, card) => {
  typedBack(roster, 0);
  const q = pane(NOTICE, { attached: true });
  saveInto(q);
  const r = await chat.recoverStuckInput(card, SINCE);
  assert.equal(r.outcome, 'left', JSON.stringify(r));
  assert.equal(q.clears() + q.enters(), 0);
  assert.equal(saved.length, 0);
  // CONTROL: detached, the same box is saved and cleared.
  const d = pane(NOTICE);
  saveInto(d);
  assert.equal((await chat.recoverStuckInput(card, SINCE)).outcome, 'drafted');
}));
