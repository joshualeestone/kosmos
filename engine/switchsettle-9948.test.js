'use strict';
/* kosmos#9948: after a model switch an agent sat behind a one-time question from Claude Code (its new auto-compact
 * default) while the switch said it was starting and would look idle. Three parts, each with a control:
 *   1. the card reads that dialog, and any confirm dialog with a highlighted option, as needs_you (status.js);
 *   2. a message is not typed into it on a just-started (idle, never-turned) card (chat.js);
 *   3. the switch watches the NEW session and says where it got to (switchsettle.js).
 * The dialog's words are the CLI's own strings (Claude Code 2.1.337); its layout follows the trust dialog captured on
 * the same version the same day (un-numbered rows, the highlighted one as "❯ " + option, the confirm footer last).
 *
 *   node --test engine/switchsettle-9948.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

require('../test-support/tmpscope');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-switchsettle-9948-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('./status');
const chat = require('./chat');
const settle = require('./switchsettle');
const fleet = require('../test-support/fleet');

const { STATE } = status;
const NBSP = ' ';
const pane = (over = {}) => ({ name: 'test', session: 'test-discord', target: 'test-discord:0.0', command: '2.1.337', title: '', ...over });

const AUTOCOMPACT = [
  '────────────────────────────────────────────────────────',
  '  Autocompact now defaults to 400K tokens',
  '',
  '  Auto will now compact near 400K tokens instead of 1M. Quality should stay the same for most tasks at lower',
  "  usage and cost, especially on long sessions. You can change your model's compaction threshold at any time",
  '  with /autocompact.',
  '',
  '  ❯ Use 400K',
  '    Keep 1M',
  '',
  '  Enter to confirm · Esc to cancel',
  ...Array(20).fill(''),   // a fresh pane's padding below the dialog
].join('\n');
/* A confirm dialog in words nobody has taught Kosmos: no "Yes", no "No, exit". */
const UNKNOWN_NOTICE = [
  '  Something new is on by default',
  '',
  '  ❯ Sounds good',
  '    Show me the settings',
  '    Turn it off',
  '',
  '  Enter to confirm · Esc to cancel',
].join('\n');
const IDLE = ['⏺ Done.', '', '─'.repeat(40), `❯${NBSP}`, '─'.repeat(40), '  ⏵⏵ bypass permissions on (shift+tab to cycle)'].join('\n');
const IDLE_PLACEHOLDER = ['─'.repeat(40), `❯${NBSP}Try "how does <filepath> work?"`, '─'.repeat(40), '  repro · Opus 5.5'].join('\n');

/* ── 1. the card ─────────────────────────────────────────────────────────── */

test('the auto-compact notice reads needs_you, labelled', () => {
  const r = status.classify(pane(), AUTOCOMPACT);
  assert.equal(r.state, STATE.NEEDS_YOU, JSON.stringify(r));
  assert.equal(r.because, status.AUTOCOMPACT_BECAUSE);
  assert.equal(r.evidence, 'Autocompact now defaults to 400K tokens');
});

test('a confirm dialog in unknown words reads needs_you, generically', () => {
  const r = status.classify(pane(), UNKNOWN_NOTICE);
  assert.equal(r.state, STATE.NEEDS_YOU, JSON.stringify(r));
  assert.equal(r.because, 'it is waiting for you to answer a prompt');
});

test('CONTROL: without the generic rule the unknown notice was not needs_you (the rows it keys on are what decide)', () => {
  // The same screen with its highlighted row un-highlighted: only the footer is left, which never counted alone.
  const noHighlight = UNKNOWN_NOTICE.replace('  ❯ Sounds good', '    Sounds good');
  assert.notEqual(noHighlight, UNKNOWN_NOTICE);
  assert.equal(status.startupDialogIn(noHighlight), null);
  assert.notEqual(status.classify(pane(), noHighlight).state, STATE.NEEDS_YOU);
  // And the footer moved off the bottom row (output under it): not a live dialog.
  assert.equal(status.startupDialogIn(UNKNOWN_NOTICE + '\n⏺ I answered it.\n'), null);
});

test('NEGATIVE: the live input box (❯ and a no-break space) is never an option row', () => {
  for (const screen of [IDLE, IDLE_PLACEHOLDER, `${IDLE}\n`, ['quoted: Enter to confirm · Esc to cancel', '❯ Use 400K', '─'.repeat(40), `❯${NBSP}`, '─'.repeat(40)].join('\n')]) {
    assert.equal(status.startupDialogIn(screen), null, screen);
    assert.notEqual(status.classify(pane(), screen).state, STATE.NEEDS_YOU, screen);
  }
});

test('the labelled dialogs keep their own words (trust, bypass, imports are matched before the generic rule)', () => {
  const bypass = [' WARNING: Claude Code running in Bypass Permissions mode', '', ' ❯ No, exit', '   Yes, I accept', '', ' Enter to confirm · Esc to cancel'].join('\n');
  assert.match(status.startupDialogIn(bypass).because, /Bypass Permissions/);
  assert.match(status.startupDialogIn(AUTOCOMPACT.replace(/\x1b/g, '')).because, /compacted/);
  // An ANSI capture reads the same as a plain one.
  const ansi = AUTOCOMPACT.replace('❯ Use 400K', '\x1b[38;5;12m❯ Use 400K\x1b[0m');
  assert.equal(status.startupDialogIn(ansi).because, status.AUTOCOMPACT_BECAUSE);
});

test('the folder-trust dialog keeps its own sentence (its default answer exits), as classify words it', async () => {
  // The captured dialog (engine/status.test.js TRUST_DIALOG_LIVE).
  const trust = [' Accessing workspace:', ' /Users/somebody/work/workers/rosie',
    ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
    " project, or work from your team). If not, take a moment to review what's in this folder first.",
    " Claude Code'll be able to read, edit, and execute files here.", ' Security guide',
    ' \u276f No, exit', '   Yes, I trust this folder', ' Enter to confirm \u00b7 Esc to cancel', ''].join('\n');
  assert.match(status.startupDialogIn(trust).because, /trust its folder, and the default answer exits/);
  const got = await settle.settle('=casey:0.0', '100', fakePane([['200', trust]]).opts);
  assert.match(settle.startWords(got), /trust its folder, and the default answer exits/);
});

test('an input box left in the scrollback above an unread screen is not a prompt; one on screen is', async () => {
  // A boxed notice the rules do not read (the plan's residual), drawn below an old input box from the capture's history.
  const boxed = ['\u256d' + '\u2500'.repeat(30) + '\u256e', '\u2502 Something new \u2502', '\u2502 \u276f OK \u2502', '\u2570' + '\u2500'.repeat(30) + '\u256f'];
  const scrolled = [IDLE, ...Array(30).fill('\u23fa older output'), ...boxed].join('\n');
  assert.equal((await settle.settle('=casey:0.0', '100', fakePane([['200', scrolled]]).opts)).at, 'unsure');
  // CONTROL: the same box at the bottom of the screen is a prompt.
  assert.deepEqual(await settle.settle('=casey:0.0', '100', fakePane([['200', [...Array(30).fill('\u23fa older output'), IDLE].join('\n')]]).opts), { at: 'prompt' });
});

test('a numbered picker over a confirm footer is left to the numbered-menu reading, not this rule', () => {
  const picker = ['  Select model', '', '  \u276f 1. Default (recommended)', '    2. Opus 5.5', '    3. Fable 5.2', '', '  Enter to confirm \u00b7 Esc to exit'].join('\n');
  assert.equal(status.startupDialogIn(picker), null, 'the generic rule took a numbered picker');
  // CONTROL: the same rows un-numbered are taken.
  assert.notEqual(status.startupDialogIn(picker.replace('1. ', '').replace('2. ', '').replace('3. ', '')), null);
});

test('a highlighted row far above the footer does not count (reach)', () => {
  const far = ['  \u276f Use 400K', ...Array(10).fill('  some line of output'), '  Enter to confirm \u00b7 Esc to cancel'].join('\n');
  assert.equal(status.startupDialogIn(far), null);
  // CONTROL: within reach it does.
  const near = ['  \u276f Use 400K', ...Array(3).fill('  some line of output'), '  Enter to confirm \u00b7 Esc to cancel'].join('\n');
  assert.notEqual(status.startupDialogIn(near), null);
});

/* ── 2. a message is not typed into it ───────────────────────────────────── */

test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

function arm(screen) {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.337\t\t0\n', err: '' };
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

test('a just-started idle card behind the notice: refused, nothing typed', async () => {
  await card(AUTOCOMPACT, { neverTurned: true }, async (board, calls) => {
    const v = await chat.deliverAsync('casey', 'hello', board.agents);
    assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
    assert.match(v.because, /compacted.*a message typed now would answer it/);
    assert.deepEqual(calls.typed(), [], 'something was typed at the dialog');
  });
});

test('a just-started idle card behind a NUMBERED startup menu is refused too (as the watch reads it)', async () => {
  const numbered = AUTOCOMPACT.replace('  \u276f Use 400K', '  \u276f 1. Use 400K').replace('    Keep 1M', '    2. Keep 1M');
  await card(numbered, { neverTurned: true }, async (board, calls) => {
    const v = await chat.deliverAsync('casey', 'hello', board.agents);
    assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
    assert.deepEqual(calls.typed(), [], 'the hello was typed into a numbered menu');
  });
});

test('a needs_you card behind an unknown notice: refused, nothing typed', async () => {
  await card(UNKNOWN_NOTICE, { state: 'needs_you', neverTurned: false }, async (board, calls) => {
    const v = await chat.deliverAsync('casey', 'hello', board.agents);
    assert.equal(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
    assert.match(v.because, /waiting for you to answer a prompt; a message typed now would answer it/);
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

/* ── 3. the switch watches the new session ───────────────────────────────── */

/* A fake pane: `frames` are [pid, screen] per read; the clock moves one step per sleep. */
function fakePane(frames) {
  let i = 0; let t = 0;
  const at = () => frames[Math.min(i, frames.length - 1)];
  return {
    opts: {
      pid: () => at()[0],
      read: () => at()[1],
      now: () => t,
      sleep: async (ms) => { t += ms; i += 1; },
      budgetMs: 10000, stepMs: 1000, steadyMs: 3000,
    },
  };
}

test('a steady box spread over two new sessions (the pid changed again) does not add up to prompt', async () => {
  // 2 s of box under pid 200, then a relaunch under 300 with the box for 2 s: never 3 s under one session.
  const frames = [['200', IDLE], ['200', IDLE], ['200', IDLE], ['300', IDLE], ['300', IDLE], ['300', IDLE], ['300', '']];
  const got = await settle.settle('=casey:0.0', '100', { ...fakePane(frames).opts, budgetMs: 6000 });
  assert.equal(got.at, 'unsure', JSON.stringify(got));
  // CONTROL: the same box kept for 3 s under the second pid does read prompt.
  const kept = [['200', IDLE], ['300', IDLE], ['300', IDLE], ['300', IDLE], ['300', IDLE]];
  assert.deepEqual(await settle.settle('=casey:0.0', '100', { ...fakePane(kept).opts, budgetMs: 6000 }), { at: 'prompt' });
});

test('the new session at a steady prompt reads prompt, and the switch says what it always said', async () => {
  const p = fakePane([['200', ''], ['200', IDLE], ['200', IDLE], ['200', IDLE], ['200', IDLE]]);
  const got = await settle.settle('=casey:0.0', '100', p.opts);
  assert.deepEqual(got, { at: 'prompt' });
  assert.equal(settle.startWords(got), 'It is starting again now, and it will look idle until you say something to it.');
});

test('a box drawn for a moment, then the notice over it, reads dialog', async () => {
  const p = fakePane([['200', IDLE], ['200', AUTOCOMPACT], ['200', AUTOCOMPACT]]);
  const got = await settle.settle('=casey:0.0', '100', p.opts);
  assert.equal(got.at, 'dialog', JSON.stringify(got));
  assert.equal(got.because, status.AUTOCOMPACT_BECAUSE);
  const words = settle.startWords(got);
  assert.match(words, /^It started again, but it stopped at a question: it is asking whether to keep its old setting/);
  assert.match(words, /answer it in its terminal on the computer it runs on first\.$/);
  assert.doesNotMatch(words, /look idle/);
});

test('the OLD session\'s last frame never counts as the prompt (same pid), said as unsure', async () => {
  const p = fakePane([['100', IDLE]]);
  const got = await settle.settle('=casey:0.0', '100', p.opts);
  assert.equal(got.at, 'unsure', JSON.stringify(got));
  assert.match(settle.startWords(got), /did not see it reach its prompt within 10 seconds, so look at it before you send it anything\.$/);
});

test('CONTROL: the same frames under a NEW pid read prompt', async () => {
  const p = fakePane([['101', IDLE]]);
  assert.deepEqual(await settle.settle('=casey:0.0', '100', p.opts), { at: 'prompt' });
});

test('a window that never comes back (no pid, no screen) is unsure, never prompt; a read that throws too', async () => {
  assert.equal((await settle.settle('=casey:0.0', '100', fakePane([['', null]]).opts)).at, 'unsure');
  const boom = { ...fakePane([['101', IDLE]]).opts, read: () => { throw new Error('tmux went away'); } };
  assert.equal((await settle.settle('=casey:0.0', '100', boom)).at, 'unsure');
});

test('a NUMBERED dialog on the new session reads dialog too (the consent rule leaves numbered rows to the menu reading)', async () => {
  const numbered = AUTOCOMPACT.replace('  \u276f Use 400K', '  \u276f 1. Use 400K').replace('    Keep 1M', '    2. Keep 1M');
  assert.equal(status.startupDialogIn(numbered), null, 'premise: the consent rule does not take it');
  const got = await settle.settle('=casey:0.0', '100', fakePane([['200', numbered]]).opts);
  assert.equal(got.at, 'dialog', JSON.stringify(got));
  assert.equal(got.because, 'it is waiting for you to answer a prompt');
  // CONTROL: numbered rows in old output above a live input box are not a dialog.
  const scrolled = ['  \u276f 1. Use 400K', '    2. Keep 1M', IDLE].join('\n');
  assert.deepEqual(await settle.settle('=casey:0.0', '100', fakePane([['200', scrolled]]).opts), { at: 'prompt' });
});

test('the newest dialog names it: an answered auto-compact heading above a live Bypass dialog does not relabel it', () => {
  const bypass = [' WARNING: Claude Code running in Bypass Permissions mode', '', ' \u276f No, exit', '   Yes, I accept', '', ' Enter to confirm \u00b7 Esc to cancel'];
  const stacked = ['  Autocompact now defaults to 400K tokens', '    Keep 1M', '', ...bypass].join('\n');
  assert.match(status.startupDialogIn(stacked).because, /Bypass Permissions mode before it can start, and the default answer exits/);
  // CONTROL: the other way round (an answered Bypass dialog above the live notice) keeps the notice's own label.
  const other = [...bypass.slice(0, 1), '', ...AUTOCOMPACT.split('\n')].join('\n');
  assert.equal(status.startupDialogIn(other).because, status.AUTOCOMPACT_BECAUSE);
});

test('words above an unknown notice do not lend it a label', () => {
  const said = ['\u23fa I turned on bypass permissions for this repo.', '', '  Something new', '  \u276f Sounds good', '    Turn it off', '', '  Enter to confirm \u00b7 Esc to cancel'].join('\n');
  const got = status.startupDialogIn(said);
  assert.ok(got, 'premise: the unknown notice is still a dialog');
  assert.equal(got.because, status.CONSENT_PROMPT_GENERIC_BECAUSE, 'the agent\'s sentence labelled it as the Bypass dialog');
  const left = ['  Autocompact now defaults to 400K tokens', '    Keep 1M', '', '  New thing', '  \u276f OK', '', '  Enter to confirm \u00b7 Esc to cancel'].join('\n');
  assert.equal(status.startupDialogIn(left).because, status.CONSENT_PROMPT_GENERIC_BECAUSE, 'a leftover auto-compact heading labelled another dialog');
  // CONTROL: the real Bypass dialog keeps its label, and the live auto-compact notice keeps its own.
  const bypass = [' WARNING: Claude Code running in Bypass Permissions mode', '', ' \u276f No, exit', '   Yes, I accept', '', ' Enter to confirm \u00b7 Esc to cancel'].join('\n');
  assert.match(status.startupDialogIn(bypass).because, /the default answer exits/);
  assert.equal(status.startupDialogIn(AUTOCOMPACT).because, status.AUTOCOMPACT_BECAUSE);
});

test('a picker over a confirm footer waits on Enter (needs_you, intended); quoted output above the box does not', () => {
  const picker = ['  Select model', '  \u276f Default (recommended) \u2714', '    Opus 5.5', '', '  Enter to confirm \u00b7 Esc to exit'].join('\n');
  assert.ok(status.startupDialogIn(picker), 'a picker left open waits on Enter, so a message must not be typed into it');
  // CONTROL: the same rows quoted in the agent's output, with its live input box drawn below, are not a dialog.
  const quoted = ['\u23fa Here is what it printed:', '  \u276f npm test', '  Enter to confirm \u00b7 Esc to cancel', '', IDLE].join('\n');
  assert.equal(status.startupDialogIn(quoted), null);
});

test('a set but empty budget is not a zero budget', () => {
  const was = process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS;
  try {
    process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS = '';
    assert.match(settle.startWords({ at: 'unsure' }), /within 25 seconds/);
    process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS = '0';   // CONTROL: an explicit 0 is honoured (the tests' own seam)
    assert.match(settle.startWords({ at: 'unsure' }), /within 0 seconds/);
  } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS; else process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS = was; }
});

test('an OSC hyperlink in a colour capture does not hide the dialog', () => {
  const osc = AUTOCOMPACT.replace('  Enter to confirm', '\x1b]8;;https://x\x07\x1b]8;;\x07  Enter to confirm');
  assert.equal(status.startupDialogIn(osc).because, status.AUTOCOMPACT_BECAUSE);
});

test('no watch at all (another runner, a Windows agent) keeps the old words', () => {
  assert.equal(settle.startWords(null), 'It is starting again now, and it will look idle until you say something to it.');
});

/* The routes, from source, beside server.switch-model-5429's end-to-end drive of both: each reads the pane BEFORE its
   restart, settles AFTER it, words the start with startWords, and sends `reached` for the page. */
test('the callers that wait (the page, both CLIs) ask for the watch; a route that holds its answer watches only when asked', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const page = read('web/index.html');
  assert.match(page, /body: JSON\.stringify\(\{ model: want, watch: true \}\)/, 'the page\'s model switch does not ask for the watch');
  assert.match(page, /\.\.\.\(pickedModel \? \{ model: pickedModel\.key \} : \{\}\),[^\n]*\n\s*watch: true,/, 'the page\'s provider switch does not ask for the watch');
  assert.match(read('install/kosmos'), /JSON\.stringify\(\{model:process\.env\.KOSMOS_MD_WANT,watch:true\}\)/, 'kosmos agent model does not ask for the watch');
  assert.match(read('tools/windows/kosmos-cli.js'), /'\/model', \{ model: want, watch: true \}/, 'the Windows CLI does not ask for the watch');
  const src = read('server.js');
  /* kosmos#9984: three routes hold their answer for the watch, each only when asked: the model switch, the provider
     switch, and one agent's account move (through its own read, moveOneWatchBefore). (The several-agents move holds no request: its record is read by polling,
     so it always watches; engine/accountmove-settle-9984.test.js and server.movesettle-9984.test.js cover it.) */
  assert.match(page, /body: JSON\.stringify\(\{ dir: want, watch: true \}\)/, 'the page\'s one-agent account move does not ask for the watch');
  assert.equal((src.match(/switchWatchWanted\(body\) && runsClaudeCode\(name\)/g) || []).length, 2, 'a route watches without being asked');
  assert.match(src, /const watch = switchWatchWanted\(body\) \? moveOneWatchBefore\(name\) : null;/, 'the one-agent account move watches without being asked');
  assert.equal((src.match(/moveOneWatchBefore\(name\)/g) || []).length, 2, 'CONTROL: its definition and that one call, no unasked caller');
});

test('both switch routes watch the new session and say where it got to', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const why of ['model', 'provider']) {
    const restart = src.indexOf(`try { back = removal.restart(name, '${why}'); }`);
    assert.ok(restart > 0, `CONTROL: the ${why} restart was not found`);
    const before = src.lastIndexOf('switchWatchBefore(name)', restart);
    assert.ok(before > 0 && restart - before < 2000, `the ${why} switch does not read the pane before its restart`);
    // Decided by the runner the job names (Claude, or a vendor run through Claude Code), never by the provider string.
    assert.match(src.slice(before - 200, before), /runsClaudeCode\(name\)/, `the ${why} switch does not decide the watch by the runner`);
    const after = src.slice(restart, restart + 15000);
    assert.match(after.slice(0, 600), /const settled = await switchSettled\(watch, back\);/, `the ${why} switch does not watch after its restart`);
    assert.match(after, /switchsettle\.startWords\(settled\)/, `the ${why} switch does not word the start from the watch`);
    assert.match(after, /\.\.\.\(settled \? \{ reached: settled\.at \} : \{\}\)/, `the ${why} switch does not send reached`);
    assert.doesNotMatch(after.slice(0, after.indexOf('switchsettle.startWords(settled)')), /will look idle until you say something/, `the ${why} switch still says it unconditionally`);
  }
  // The provider route's account-not-applied partial sends the watch's answer too, and words a non-prompt start from it.
  const partial = src.indexOf('if (wrote.outcome === create.OUTCOME.PARTIAL) {');
  assert.ok(partial > 0, 'CONTROL: the partial branch was not found');
  const branch = src.slice(partial, src.indexOf('return;', partial));
  assert.match(branch, /\.\.\.\(settled \? \{ reached: settled\.at \} : \{\}\)/, 'the partial does not send reached');
  assert.match(branch, /settled && settled\.at !== 'prompt' \? switchsettle\.startWords\(settled\) : 'It is starting again now\.'/, 'the partial does not word the start from the watch');
});
