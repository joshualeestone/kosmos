'use strict';
/* kosmos#11698: Claude Code 2.1.354 asks, at startup, "Turn on cloud memory for local sessions?", with "Yes, turn on"
 * highlighted. Its footer, "enter to select · esc to close", was new, so the board read an agent stopped there as
 * unknown and a message typed into it would have pressed Enter on "Yes". Two parts, each with a control:
 *   1. the card reads the dialog as needs_you, labelled (status.js);
 *   2. a message is not typed into it (chat.js), on a just-started card and on a needs_you one.
 * The screen is the one an agent on this Mac was restarted onto, 2026-12-21, with the account row's address replaced.
 *
 *   node --test engine/cloudmemory-11698.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

require('../test-support/tmpscope');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cloudmemory-11698-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('./status');
const chat = require('./chat');
const fleet = require('../test-support/fleet');

const { STATE } = status;
const NBSP = ' ';
const pane = (over = {}) => ({ name: 'test', session: 'test-discord', target: 'test-discord:0.0', command: '2.1.354', title: '', ...over });

const CLOUD_MEMORY = [
  '▎ Channels (experimental) messages from plugin:discord@claude-plugins-official',
  '▎ inject directly in this session · restart without --channels to stop',
  '',
  '─'.repeat(80),
  '  Turn on cloud memory for local sessions?',
  '',
  '  Keep new and existing local memories in your account, so Claude remembers',
  "  across devices and cloud sessions. If you've used another account or API key",
  '  on this computer, its memories may move too.',
  '',
  '  Account: someone@example.com',
  '  You can turn this off later to keep new memories local. Manage cloud',
  '  memories in Settings.',
  '',
  '  ❯ Yes, turn on',
  '    Not now',
  '',
  '  enter to select · esc to close',
  ...Array(12).fill(''),   // a fresh pane's padding below the dialog
].join('\n');
const NOT_NOW_HIGHLIGHTED = CLOUD_MEMORY.replace('  ❯ Yes, turn on', '    Yes, turn on').replace('    Not now', '  ❯ Not now');
const IDLE = ['⏺ Done.', '', '─'.repeat(40), `❯${NBSP}`, '─'.repeat(40), '  ⏵⏵ bypass permissions on (shift+tab to cycle)'].join('\n');

/* ── 1. the card ─────────────────────────────────────────────────────────── */

test('the cloud memory question reads needs_you, labelled, whichever answer is highlighted', () => {
  assert.notEqual(NOT_NOW_HIGHLIGHTED, CLOUD_MEMORY, 'the fixture edit took');
  for (const screen of [CLOUD_MEMORY, NOT_NOW_HIGHLIGHTED]) {
    const r = status.classify(pane(), screen);
    assert.equal(r.state, STATE.NEEDS_YOU, JSON.stringify(r));
    assert.equal(r.because, status.CLOUD_MEMORY_BECAUSE);
    assert.equal(r.evidence, 'Turn on cloud memory for local sessions?');
    assert.equal(status.startupMenuIn(screen).because, status.CLOUD_MEMORY_BECAUSE, 'the startup reader agrees with classify');
  }
});

test('CONTROL: the footer is what decides; without it the same screen is not a dialog', () => {
  const noFooter = CLOUD_MEMORY.replace('  enter to select · esc to close', '');
  assert.notEqual(noFooter, CLOUD_MEMORY, 'the fixture edit took');
  assert.notEqual(status.classify(pane(), noFooter).state, STATE.NEEDS_YOU);
  assert.equal(status.startupDialogIn(noFooter), null);
});

test('the widened footer is only "enter to select · esc to close": a picker footer ending "esc to cancel" is not the consent family', () => {
  const picker = CLOUD_MEMORY.replace('esc to close', 'esc to cancel');
  assert.notEqual(picker, CLOUD_MEMORY, 'the fixture edit took');
  assert.equal(status.consentPrompt(picker.trimEnd()), null);
  const more = CLOUD_MEMORY.replace('enter to select · esc to close', 'enter to select · esc to close · tab to amend');
  assert.equal(status.consentPrompt(more.trimEnd()), null, 'a longer footer is some other screen');
  const framed = CLOUD_MEMORY.replace('  enter to select · esc to close', '│ enter to select · esc to close │');
  assert.notEqual(framed, CLOUD_MEMORY, 'the fixture edit took');
  assert.equal(status.classify(pane(), framed).because, status.CLOUD_MEMORY_BECAUSE, 'a boxed footer row still reads as this question');
});

test('the heading alone labels nothing: quoted above an idle input box it is idle, and above an unknown dialog it lends no label', () => {
  const quoted = ' It asked "Turn on cloud memory for local sessions?" and I chose Not now.\n' + IDLE;
  assert.equal(status.classify(pane(), quoted).state, STATE.IDLE);
  const unknown = CLOUD_MEMORY.replace('  ❯ Yes, turn on', '  ❯ Sounds good').replace('    Not now', '    Later');
  const r = status.classify(pane(), unknown);
  assert.equal(r.state, STATE.NEEDS_YOU, JSON.stringify(r));
  assert.equal(r.because, 'it is waiting for you to answer a prompt', 'a highlighted row that is not one of its answers keeps the generic reason');
});

/* ── 2. a message is not typed into it ───────────────────────────────────── */

test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

function arm(screen) {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.354\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: screen, err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  calls.typed = () => calls.filter((a) => a[0] === 'set-buffer' || a[0] === 'paste-buffer' || a[0] === 'send-keys');
  return calls;
}
async function card(screen, over, fn) {
  const board = fleet.install([fleet.agent('casey', { state: over.state || 'idle' })]);
  for (const c of board.agents) Object.assign(c, over);
  try { return await fn(board, arm(screen)); } finally { chat.resetForTests(); board.restore(); }
}

test('a just-started idle card behind the question: refused, nothing typed', async () => {
  await card(CLOUD_MEMORY, { neverTurned: true }, async (board, calls) => {
    const v = await chat.deliverAsync('casey', 'hello', board.agents);
    assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
    assert.match(v.because, /memories into its Claude account; a message typed now would answer it/);
    assert.deepEqual(calls.typed(), [], 'something was typed at the dialog');
  });
});

test('a needs_you card behind the question: refused, nothing typed', async () => {
  await card(CLOUD_MEMORY, { state: 'needs_you', neverTurned: false }, async (board, calls) => {
    const v = await chat.deliverAsync('casey', 'hello', board.agents);
    assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
    assert.match(v.because, /a message typed now would answer it/);
    assert.deepEqual(calls.typed(), []);
  });
});

test('CONTROL: the same just-started card at its prompt is typed into', async () => {
  await card(IDLE, { neverTurned: true }, async (board, calls) => {
    const v = await chat.deliverAsync('casey', 'hello', board.agents);
    assert.doesNotMatch(String(v.because || ''), /would answer it/, JSON.stringify(v));
    assert.ok(calls.typed().length > 0, 'the control typed nothing, so it proves nothing');
  });
});
