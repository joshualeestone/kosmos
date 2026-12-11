'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10797: Kosmos looks for an open question before it types, and then waits before it presses Enter. A question
 * that opened in between took that Enter as its answer: the marked row of Claude's permission prompt, or of Gemini's
 * question, with the line reported as placed. It looks again right before the Enter, for every provider.
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-looktwice-10797-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const chat = require('./chat');
const status = require('./status');
const selfreport = require('./selfreport');
const fleet = require('../test-support/fleet');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', 'test-support', ...p), 'utf8');
const RULE = '\x1b[38;5;244m' + '─'.repeat(80);
const box = (text) => [RULE, '\x1b[39m❯ ' + text, RULE, '  scratch · Haiku 5.5'].join('\n') + '\n';
const EMPTY = box('\x1b[2mTry "write a test"\x1b[0m');
const CODEX_PROMPT = '› Ask Codex to do anything\n  gpt-5.4\n';
const MSG = 'please read the 2 files';

const CLAUDE = { runner: 'claude', command: 'claude', idle: EMPTY };
const CASES = [
  ['Claude\'s question', { ...CLAUDE, open: read('claude-screens', 'question-menu-2.1.29x.txt') }],
  ['Claude\'s permission prompt', { ...CLAUDE, open: read('claude-screens', 'permission-prompt-bash-2.1.345.txt') }],
  ['Codex\'s hook list', { runner: 'codex', command: 'codex', idle: CODEX_PROMPT, open: read('codex-screens', 'hook-review-table-trusted-80cols-0.169.0.txt') }],
  ['Gemini\'s question', { runner: 'gemini', command: 'node', idle: read('gemini-screens', 'after-escape-44cols-0.61.0.txt'), open: read('gemini-screens', 'question-0.61.0.txt') }],
  ['Grok\'s question', { runner: 'grok', command: 'grok', idle: read('grok-screens', 'after-answer-1.0.106.txt'), open: read('grok-screens', 'question-1.0.106.txt') }],
];

/* The pane shows `idle` until our text is pasted, and `after` from then on. `at.screen` can be changed later. */
async function on({ runner, command, idle, after, state, whenPasted }, fn) {
  const board = fleet.install([fleet.agent('al', { state: state || (runner === 'codex' ? 'idle' : 'unknown'), runner, command, screen: runner === 'claude' ? '' : idle })]);
  const at = { screen: idle };
  const keys = [];
  chat.setRunner((args) => {
    const ok = (out) => ({ ran: true, spawnFailed: false, status: 0, out: out || '', err: '' });
    if (args[0] === 'display-message' && args.includes('#{pane_pid}')) return ok('4242\n');
    if (args[0] === 'display-message') return ok((command === 'claude' ? '2.1.345' : command) + '\t\t0\n');
    if (args[0] === 'capture-pane') return ok(at.screen);
    if (args[0] === 'paste-buffer') { keys.push('paste'); if (after !== undefined) at.screen = after; if (whenPasted) whenPasted(); }
    if (args[0] === 'send-keys') keys.push(args[args.length - 1]);
    return ok();
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  const retries = [];
  chat.setUnsentRetryScheduler((ms, go) => retries.push({ ms, go }));
  chat.setRosterSource(() => board.agents);
  try { return await fn({ roster: board.agents, at, keys, retries }); } finally { board.restore(); }
}
const flush = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setImmediate(r)); };

test.beforeEach(() => { chat.resetForTests(); try { fs.rmSync(selfreport.fileFor('al'), { force: true }); } catch { /* none */ } });
test.after(() => { chat.setRunner(null); chat.setUnsentRetryScheduler(null); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

for (const [name, c] of CASES) {
  test(`#10797 ${name} opens between the text and its Enter: no Enter, and the sender is told it was not sent`, async () => {
    for (const how of ['deliverAsync', 'deliver', 'deliverAutomaticAsync']) {
      chat.resetForTests();
      await on({ ...c, after: c.open }, async ({ roster, keys }) => {
        const v = await chat[how]('al', MSG, roster);
        assert.deepEqual(keys.filter((k) => k !== 'paste'), [], how + ': an Enter there answers the question');
        assert.equal(keys.length, 1, how + ' CONTROL: the text did go in before it opened');
        assert.equal(v.state, chat.DELIVERY.UNCONFIRMED, JSON.stringify(v));
        assert.equal(v.unsubmitted, true);
        assert.match(v.because, /a question opened on its screen .* it was not sent/);
        assert.equal(/Kosmos sends it from there/.test(v.because), c.runner === 'claude', 'promised only where Kosmos can do it');
        assert.equal(/Kosmos does not send it later by itself: /.test(v.because), c.runner !== 'claude', 'what to do where it cannot');
      });
    }
  });

  test(`#10797 CONTROL: ${name} does not open, so the Enter is pressed as ever`, () => on(c, async ({ roster, keys }) => {
    const v = await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual(keys.slice(0, 2), ['paste', 'Enter'], JSON.stringify(v));
  }));
}

test('#10797: a card that says idle is not believed between the text and its Enter', () => on({ ...CLAUDE, idle: EMPTY, after: CASES[1][1].open }, async ({ roster, keys }) => {
  const idle = roster.map((a) => ({ ...a, state: 'idle' }));
  const v = await chat.deliverAsync('al', MSG, idle);
  assert.equal(v.unsubmitted, true, JSON.stringify(v));
  assert.deepEqual(keys, ['paste']);
}));

test('#10797: Claude\'s line is sent once, from its box, after the prompt has closed, and not while it is open', () => on({ ...CLAUDE, after: CASES[1][1].open }, async ({ roster, at, keys, retries }) => {
  const v = await chat.deliverAsync('al', MSG, roster);
  assert.ok(Number.isInteger(v.unsentSeq));
  assert.ok(retries.length > 0, 'nothing would look again');
  retries[0].go(); await flush();
  assert.deepEqual(keys, ['paste'], 'pressed with the prompt still open');
  at.screen = box(MSG);
  retries[1].go(); await flush();
  assert.equal(keys.filter((k) => k === 'Enter').length, 1);
  assert.equal(keys.filter((k) => k === 'paste').length, 1, 'typed a second time');
}));

test('#10797 CONTROL: Claude holds a prompt back while its box holds our text (seen on 2.1.345), and then the Enter sends it', () => {
  const waiting = CASES[1][1].open + '\n  Send or clear your message to answer\n' + box(MSG);
  return on({ ...CLAUDE, after: waiting }, async ({ roster, keys }) => {
    await chat.deliverAsync('al', MSG, roster);
    assert.deepEqual(keys.slice(0, 2), ['paste', 'Enter'], 'held back, the message and the prompt would wait for each other');
  });
});

test('#10797 review 1: an old input box higher up in the scrollback does not hide the prompt below it', () => on({ ...CLAUDE, after: EMPTY + '\n\n\n' + CASES[1][1].open }, async ({ roster, keys }) => {
  const read = chat.composerText(EMPTY + '\n\n\n' + CASES[1][1].open);
  assert.deepEqual([read.ok, read.text], [true, ''], 'PRECONDITION: the old box is read as a live, empty one');
  const v = await chat.deliverAsync('al', MSG, roster);
  assert.deepEqual(keys, ['paste'], JSON.stringify(v));
}));

test('#10797 review 1: a numbered startup menu that opens on an agent that never took a turn gets no Enter', async () => {
  const picker = ['  Select model', '', '  \u276f 1. Default (recommended)', '    2. Opus 5.5', '    3. Fable 5.2', '', '  Enter to confirm \u00b7 Esc to exit'].join('\n');
  for (const neverTurned of [true, false]) {
    chat.resetForTests();
    await on({ ...CLAUDE, after: picker }, async ({ roster, keys }) => {
      await chat.deliverAsync('al', MSG, roster.map((a) => ({ ...a, state: 'idle', neverTurned })));
      // CONTROL (false): on an agent that has worked, that menu is read before typing as it is here, so this stays as it was.
      assert.equal(keys.includes('Enter'), !neverTurned, 'neverTurned ' + neverTurned);
    });
  }
});

test('#10797 review 1: Antigravity\'s question is known from its report, which is read again before the Enter', async () => {
  const PROMPT = '> \n\n  ? for shortcuts\n';
  const ASKING = { state: 'needs_you', because: 'Tool requires confirmation', auto: true };
  for (const [why, after, report, pressed] of [
    ['it asks', 'Which colour should the header be?\n  1. Green\n  2. Blue\n', ASKING, false],
    ['CONTROL: no report', 'Which colour should the header be?\n  1. Green\n  2. Blue\n', null, true],
    ['CONTROL: its prompt is back', PROMPT, ASKING, true],
    ['review 2: a report from before this send, its words hidden by our text', '> ' + MSG + '\n', 'before', true],
  ]) {
    chat.resetForTests();
    try { fs.rmSync(selfreport.fileFor('al'), { force: true }); } catch { /* none yet */ }
    await on({ runner: 'antigravity', command: 'agy', state: 'idle', idle: PROMPT, after, whenPasted: () => { if (report && report !== 'before') assert.equal(selfreport.record('al', report).recorded, true, 'fixture'); } }, async ({ roster, keys }) => {
      if (report === 'before') { assert.equal(selfreport.record('al', ASKING).recorded, true, 'fixture'); await new Promise((r) => setTimeout(r, 15)); }
      const v = await chat.deliverAsync('al', MSG, roster);
      assert.equal(keys.includes('Enter'), pressed, why + ': ' + JSON.stringify(v));
    });
  }
});

test('#10797: a long line whose fold is still being read when the prompt opens gets no Enter either', () => {
  const long = 'please read all of this ' + 'and the next part of it '.repeat(60);
  return on({ ...CLAUDE, after: box('[Pasted text #1]') }, async ({ roster, at, keys, retries }) => {
    let reads = 0;
    const shown = at.screen;
    Object.defineProperty(at, 'screen', { configurable: true, get() { if (!keys.includes('paste')) return shown; reads += 1; return reads === 1 ? box('[Pasted text #1]') : CASES[1][1].open; }, set() {} });
    const v = await chat.deliverAsync('al', long, roster);
    assert.ok(reads >= 2, 'PRECONDITION: the fold was looked at a second time');
    assert.equal(keys.includes('Enter'), false, JSON.stringify(v));
    assert.match(v.because, /a question opened on its screen/);
    // Review 1: the fold was seen as ours, so it is known again once the prompt has closed, and sent.
    Object.defineProperty(at, 'screen', { value: box('[Pasted text #1]'), writable: true });
    retries[0].go(); await flush();
    assert.equal(keys.filter((k) => k === 'Enter').length, 1, 'the fold was not known as ours');
  });
});

test('#10797 CONTROL: a message that quotes a prompt, standing in the box, is not read as one', () => {
  const quoted = 'it showed Do you want to proceed? ❯ 1. Yes 2. No';
  return on({ ...CLAUDE, after: box(quoted) }, async ({ roster, keys }) => {
    await chat.deliverAsync('al', quoted, roster);
    assert.deepEqual(keys.slice(0, 2), ['paste', 'Enter']);
  });
});

/* Review of the whole: Claude's usage-limit menu is why its card says limited, and the person's message may answer it. */
test('#10797 Claude\'s usage-limit menu was there before the text, so the person\'s answer gets its Enter; any other question there gets none', async () => {
  const menu = '  You\'ve hit your session limit · resets 12am\n\n   What do you want to do?\n\n   ❯ 1. Stop and wait for limit to reset\n     2. Upgrade your plan\n\n   Enter to confirm · Esc to cancel\n';
  // Its last row as 2.1.287 drew it (seen), and in lower case as the confirm prompts of later versions are.
  const later = menu.replace('Enter to confirm · Esc', 'enter to confirm · esc');
  assert.equal(status.claudePermissionPromptKind(later), 'shape', 'PRECONDITION: it is read as something open');
  const limited = (roster, neverTurned) => roster.map((a) => ({ ...a, state: 'rate_limited', ...(neverTurned ? { neverTurned } : {}) }));
  for (const [screen, never] of [[menu, false], [later, false], [menu, true], [later, true]]) {
    for (const text of ['1', MSG]) {
      await on({ ...CLAUDE, idle: screen, after: screen }, async ({ roster, keys }) => {
        const v = await chat.deliverAsync('al', text, limited(roster, never));
        assert.notEqual(v.unsubmitted, true, text + ': ' + v.because);
        assert.deepEqual(keys, ['paste', 'Enter'], text);
      });
      chat.resetForTests();
    }
  }
  for (const after of [CASES[0][1].open, CASES[1][1].open, later + CASES[1][1].open]) {
    await on({ ...CLAUDE, idle: menu, after }, async ({ roster, keys }) => {
      const v = await chat.deliverAsync('al', '1', limited(roster));
      assert.equal(v.unsubmitted, true, JSON.stringify(v));
      assert.deepEqual(keys, ['paste']);
    });
    chat.resetForTests();
  }
});

test('#10797: both commands look for the words the engine ends on, kept or not', async () => {
  const WORDS = 'ask whether it arrived before you send it again';
  for (const i of [1, 3]) {
    chat.resetForTests();
    await on({ ...CASES[i][1], after: CASES[i][1].open }, async ({ roster }) => {
      assert.ok((await chat.deliverAsync('al', MSG, roster)).because.endsWith(WORDS), CASES[i][0]);
    });
  }
  for (const f of ['install/kosmos', 'tools/windows/kosmos-cli.js']) assert.ok(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').includes(WORDS), f);
});
