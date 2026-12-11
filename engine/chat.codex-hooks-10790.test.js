'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10790: Codex 0.169.0, the version Kosmos installs, words its hook question's four screens differently from the
 * 0.149.1 ones #4589 and #4607 were built on. Every screen here is a real capture (2026-12-11, the real 0.169.0 in a
 * sealed folder with no account) at the 80 columns Kosmos opens, and at 110 and 44.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-codex-hooks-10790-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const status = require('./status');
const runners = require('./runners');
const fleet = require('../test-support/fleet');

const SCREENS = path.join(__dirname, '..', 'test-support', 'codex-screens');
const read = (name, cols) => fs.readFileSync(path.join(SCREENS, `hook-review-${name}-${cols}cols-0.169.0.txt`), 'utf8');
const MENU = read('menu', 80);
const PICKED = read('menu-picked', 80);
const TABLE = read('table', 80);
const HOOK = read('hook', 80);
const TRUSTED = read('table-trusted', 80);
const IDLE = `  >_ OpenAI Codex (v0.169.0)
     ~/projects/newsletter
  permissions: YOLO mode

› Ask Codex to do anything

  gpt-5.4 default · ~/projects/newsletter
  ← for agents · ? for shortcuts`;
/* Codex's own recorded screen while it writes the trust down (startup_hooks_picker_progress, 0.169.0). */
const SAVING = `
  Hooks need review
  2 hooks are new or changed.
  Hooks can run outside the sandbox
  after you trust them.
  Trusting hooks...


›    Review hooks
     Trust all and continue
     Continue without trusting (hooks
     won't run)`;

const ok = (out) => ({ ran: true, spawnFailed: false, status: 0, out: out || '', err: '' });
/* Scripted tmux: every plain capture takes the next screen and then repeats the last; every key succeeds. */
function arm(screens) {
  const calls = [];
  let last = IDLE;
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok('2.1.212\t\t0\n');
    if (args[0] === 'capture-pane' && args.includes('-e')) return ok();
    if (args[0] === 'capture-pane') { if (screens.length) last = screens.shift(); return ok(last); }
    return ok();
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return {
    keys: () => calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]),
    typed: () => calls.filter((a) => ['set-buffer', 'paste-buffer', 'send-keys'].includes(a[0])),
  };
}
function withCodex(screen, fn) {
  const asks = status.codexHookReview(screen) || status.codexHookTrustedTable(screen);
  const board = fleet.install([fleet.agent('sam', { state: asks ? 'needs_you' : 'idle', runner: 'codex', command: 'node', screen })]);
  return Promise.resolve().then(() => fn(board)).finally(() => board.restore());
}

test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

/* A second try after a failed one: the recorded failed screen, its rows as Codex's source draws them while it saves. */
const SAVING_AGAIN = fs.readFileSync(path.join(SCREENS, 'hook-review-menu-trust-failed-0.169.0.txt'), 'utf8')
  .replace('› 1. Review hooks', '› Review hooks').replace('  2. Trust all', '  Trust all').replace('  3. Continue', '  Continue').replace(/\n[^\n]*enter confirm[^]*$/, '\n');
assert.ok(/› Review hooks\n {2}Trust all and continue\n {2}Continue without trusting \(hooks won't run\)\n+$/.test(SAVING_AGAIN), 'fixture');

const ALL = [];
for (const cols of [44, 80, 110]) {
  for (const [name, kind] of [['menu', 'menu'], ['table', 'table'], ['hook', 'hook'], ['table-trusted', 'trusted']]) ALL.push([`${name} at ${cols}`, read(name, cols), kind]);
}
ALL.push(['menu with a row marked at 80', PICKED, 'menu'], ['menu with a row marked at 44', read('menu-picked', 44), 'menu'], ['while it saves', SAVING, 'menu'], ['while it saves a second time', SAVING_AGAIN, 'menu']);

for (const [name, screen, kind] of ALL) {
  test(`#10790 ${name}: recognised, the card says it waits, and no message reaches it`, async () => {
    const seen = status.codexHookReview(screen);
    assert.equal(seen ? seen.screen : (status.codexHookTrustedTable(screen) ? 'trusted' : null), kind);
    await withCodex(screen, (board) => {
      const card = board.agents.find((a) => a.name === 'sam');
      assert.equal(card.state, status.STATE.NEEDS_YOU);
      assert.equal(card.because, kind === 'trusted' ? 'its Codex hooks are trusted and their list is still open' : 'it is waiting on a Codex hook approval');
    });
    /* The card was read before the question drew (a start): only the fresh look can stop the message. */
    await withCodex(IDLE, (board) => {
      const t = arm([screen]);
      const v = chat.deliver('sam', 'Hello Sam, please summarise the brief', board.agents);
      assert.equal(v.state, chat.DELIVERY.COULD_NOT);
      assert.equal(v.because, kind === 'trusted' ? status.CODEX_HOOK_LIST_SENTENCE : status.CODEX_HOOK_DIALOG_SENTENCE);
      assert.equal(v.menuOpen, true, 'so a person\'s room post is kept');
      const held = chat.deliverAutomatic('sam', 'A timer line', board.agents);
      assert.equal(held.heldBy, 'menu', JSON.stringify(held));
      assert.deepEqual(t.typed(), [], 'nothing reached the pane');
    });
  });
}

/* Codex's own recorded pages (0.169.0 and 0.149.1) that carry no button, and the two cut forms. `t` on the first of two hooks
   leaves the first one up with the second still waiting. */
const PAGE = (line, footer, row = '› [x]  1  Unnamed hook') => `  SubagentStop hooks\n  ${line}\n\n${row}\n  [!]  2  Unnamed hook · new\n\n  Event     SubagentStop\n  Trust     Trusted\n\n  ${footer}`;
const TURN = 'Turn hooks on or off. Your changes are saved automatically.';
const WAITS = '1 hook needs review before it can run.';
const narrow = (text, cols) => text.split('\n').map((l) => l.slice(0, cols)).join('\n');
const OPEN = [
  ['one trusted, one waiting', PAGE(WAITS, 'space/enter toggle · esc back')],
  ['one hook, all trusted', PAGE(TURN, 'space/enter toggle · esc back')],
  ['a managed hook', PAGE(TURN, 'Managed (always on) · esc back')],
  ['no hooks', `  PermissionRequest hooks\n  ${TURN}\n\n  No hooks installed for this event.\n\n  esc back`],
  ['0.149.1, one trusted, one waiting', PAGE(WAITS, 'Press space or enter to toggle; esc to go back', '  [x] Hook 1')],
  ['0.149.1, a managed hook', PAGE(TURN, 'Managed hooks are always on; press esc to go back', '  [x] Hook 1')],
  ['0.149.1, no hooks', `  PermissionRequest hooks\n  ${TURN}\n\n  No hooks installed for this event.\n\n  Press esc to go back`],
  ['the list with its active hooks out of view', TRUSTED.replace(/(SubagentStop\s+1\s+)1/, '$10')],
  ['the waiting list, its footer cut by a 36 column window', narrow(read('table', 44), 36)],
  ['0.149.1, a footer cut at 44', narrow(PAGE(TURN, 'Press space or enter to toggle; esc to go back', '  [x] Hook 1'), 44)],
];
for (const [name, screen] of OPEN) {
  test(`#10790 a hook page without a choice (${name}): no message is typed, and no button is offered`, async () => {
    const waits = /waiting/.test(name);
    assert.equal(status.codexHookSummary(screen), null);
    await withCodex(IDLE, (board) => {
      const t = arm([screen]);
      const v = chat.deliver('sam', 'just tell me', board.agents);
      assert.equal(v.state, chat.DELIVERY.COULD_NOT);
      assert.equal(v.because, waits ? status.CODEX_HOOK_PAGE_WAITS_SENTENCE : status.CODEX_HOOK_PAGE_SENTENCE);
      assert.equal(/until it closes/.test(v.because), !waits, 'closing it all the way would go on without the waiting hooks');
      assert.deepEqual(t.typed(), []);
    });
    const board = fleet.install([fleet.agent('sam', { state: 'needs_you', runner: 'codex', command: 'node', screen })]);
    try {
      assert.equal(board.agents[0].because, 'one of Codex\u2019s hook pages is open on its screen' + (waits
        ? ' with hooks still waiting for review; choose in its Terminal, where Escape on the list of hooks goes on without them'
        : '; press Escape in its Terminal until it closes'));
      const t = arm([screen]);
      const r = await chat.answerCodexHooks('sam', 'trust', board.agents, status.codexHookSummary(MENU));
      assert.equal(r.ok, false);
      assert.deepEqual(t.keys(), []);
    } finally { board.restore(); }
    assert.equal(status.codexHookPageOpen(screen + '\n\n' + IDLE), false, 'the same words above the prompt');
  });
}

test('#10790 CONTROL: the same message is typed at the 0.169.0 prompt', () => withCodex(IDLE, (board) => {
  const t = arm([IDLE]);
  const v = chat.deliver('sam', 'Hello Sam, please summarise the brief', board.agents);
  assert.notEqual(v.state, chat.DELIVERY.COULD_NOT, JSON.stringify(v));
  assert.ok(t.typed().length > 0);
}));

test('#10790: the words of a screen quoted above the prompt are not the screen', () => {
  for (const [name, screen] of ALL) {
    const quoted = screen.trimEnd() + '\n\n' + IDLE;
    assert.equal(status.codexHookReview(quoted), null, name);
    assert.equal(status.codexHookTrustedTable(quoted), false, name);
  }
  // A new footer on its own, as a tool could print it. (The list's footer alone does count, as its older wording does:
  // a false yes there only refuses typing, and no key is pressed without the whole screen.)
  for (const footer of ['enter confirm · esc skip', 't trust · esc back', 'enter details · esc close']) {
    assert.equal(status.codexHookReview('some output\n  ' + footer), null, footer);
    assert.equal(status.codexHookTrustedTable('some output\n  ' + footer), false, footer);
  }
});

test('#10790 what the page is told: only what the screen says', () => {
  assert.deepEqual(status.codexHookSummary(MENU), { screen: 'menu', count: 2, events: [], source: null, command: null });
  /* The list shows eight of its rows: one of the two hooks is out of view, so no event is named and the count is Codex's. */
  assert.deepEqual(status.codexHookSummary(TABLE), { screen: 'table', count: 2, events: [], source: null, command: null });
  const all = TABLE.replace('2 hooks need review', '1 hook needs review');
  assert.deepEqual(status.codexHookSummary(all).events, [{ event: 'SubagentStop', count: 1 }], 'CONTROL: rows that add up are named');
  const hook = status.codexHookSummary(HOOK);
  assert.deepEqual(hook.events, [{ event: 'SubagentStop', count: 1 }]);
  assert.equal(hook.command, 'true');
  for (const cols of [44, 80, 110]) assert.match(status.codexHookSummary(read('hook', cols)).source, /^Project config - \/\S+\/\.codex\/hooks\.json$/, 'the whole path at ' + cols);
});

const CASES = [
  ['menu, trust', 'trust', [MENU, MENU, PICKED, IDLE], ['2', 'Enter']],
  ['menu, skip', 'skip', [MENU, MENU, IDLE], ['3']],
  ['list, trust', 'trust', [TABLE, TABLE, TRUSTED, TRUSTED, IDLE], ['t', 'Escape']],
  ['list, skip', 'skip', [TABLE, TABLE, IDLE], ['Escape']],
  ['one hook, skip', 'skip', [HOOK, HOOK, TABLE, TABLE, IDLE], ['Escape', 'Escape']],
  ['open list, close', 'close', [TRUSTED, TRUSTED, IDLE], ['Escape']],
];
for (const [name, choice, screens, keys] of CASES) {
  test(`#10790 answer: ${name} presses exactly ${JSON.stringify(keys)}`, () => withCodex(screens[0], async (board) => {
    const t = arm(screens.slice());
    const r = await chat.answerCodexHooks('sam', choice, board.agents, status.codexHookSummary(screens[0]));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(t.keys(), keys);
  }));
}

test('#10790 answer: Enter is pressed only when Trust is the marked row of the same question', async () => {
  const other = PICKED.replace('2 hooks are new', '3 hooks are new');
  const wrong = MENU.replace('› 1. Review', '  1. Review').replace('  3. Continue', '› 3. Continue');
  assert.notEqual(other, PICKED); assert.notEqual(wrong, MENU);
  for (const [name, after] of [['not marked', MENU], ['another row marked', wrong], ['another question', other], ['the prompt', IDLE]]) {
    await withCodex(MENU, async (board) => {
      const t = arm([MENU, MENU, after]);
      const r = await chat.answerCodexHooks('sam', 'trust', board.agents, status.codexHookSummary(MENU));
      assert.equal(r.ok, false, name);
      assert.deepEqual(t.keys(), ['2'], name + ': no Enter');
      if (name === 'the prompt') assert.match(r.because, /may already have taken effect/, 'somebody may have answered it at the window');
      else assert.doesNotMatch(r.because, /already have taken effect/, name + ': nothing was trusted yet');
      assert.equal(/Trust is the marked row there now/.test(r.because), name === 'another question', name + ': said only when it is');
    });
  }
});

/* Codex's own recorded screens of a trust it could not write down. */
test('#10790 answer: a trust Codex could not save is said, and the person can still continue without the hooks', async () => {
  for (const [v, trusting] of [['0.169.0', ['2', 'Enter']], ['0.149.1', ['2']]]) {
    const failed = fs.readFileSync(path.join(SCREENS, `hook-review-menu-trust-failed-${v}.txt`), 'utf8');
    const open = v === '0.169.0' ? MENU : fs.readFileSync(path.join(SCREENS, 'hook-review-menu-0.149.1.txt'), 'utf8');
    await withCodex(open, async (board) => {
      const t = arm(v === '0.169.0' ? [open, open, PICKED, failed] : [open, open, failed]);
      const r = await chat.answerCodexHooks('sam', 'trust', board.agents, status.codexHookSummary(open));
      assert.equal(r.ok, false);
      assert.match(r.because, /^Codex says on its screen that it could not trust the hooks; continue without them/, v);
      assert.deepEqual(t.keys(), trusting);
    });
    await withCodex(failed, async (board) => {
      const t = arm([failed, failed, IDLE]);
      const r = await chat.answerCodexHooks('sam', 'skip', board.agents, status.codexHookSummary(failed));
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.deepEqual(t.keys(), ['3']);
    });
  }
});

test('#10790 answer: a second try still being saved is not reported as done', async () => {
  const failed = fs.readFileSync(path.join(SCREENS, 'hook-review-menu-trust-failed-0.169.0.txt'), 'utf8');
  const marked = failed.replace('› 1. Review', '  1. Review').replace('  2. Trust', '› 2. Trust');
  await withCodex(failed, async (board) => {
    const t = arm([failed, failed, marked, SAVING_AGAIN]);
    const r = await chat.answerCodexHooks('sam', 'trust', board.agents, status.codexHookSummary(failed));
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.match(r.because, /may still take effect/);
    assert.deepEqual(t.keys(), ['2', 'Enter']);
  });
  // The screen not redrawn yet: the failure on it is the earlier try's.
  const old = fs.readFileSync(path.join(SCREENS, 'hook-review-menu-trust-failed-0.149.1.txt'), 'utf8');
  for (const [from, screens] of [[failed, [failed, failed, marked, marked]], [old, [old, old, old]]]) {
    await withCodex(from, async (board) => {
      arm(screens);
      const r = await chat.answerCodexHooks('sam', 'trust', board.agents, status.codexHookSummary(from));
      assert.match(r.because, /may still take effect/, JSON.stringify(r));
    });
  }
  await withCodex(failed, async (board) => {
    arm([failed, failed, marked, failed]);
    const r = await chat.answerCodexHooks('sam', 'trust', board.agents, status.codexHookSummary(failed));
    assert.match(r.because, /could not trust the hooks/, 'CONTROL: redrawn, and failed again');
  });
});

test('#10790 answer: landing on another hook page is not reported as done', () => withCodex(TABLE, async (board) => {
  const t = arm([TABLE, TABLE, PAGE(TURN, 'space/enter toggle \u00b7 esc back')]);
  const r = await chat.answerCodexHooks('sam', 'skip', board.agents, status.codexHookSummary(TABLE));
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.deepEqual(t.keys(), ['Escape']);
}));

test('#10790 a footer word at the end of an agent\'s own sentence is not a hook page', () => {
  const page = (end) => '  Stop hooks\n  Turn hooks on or off. Your changes are saved automatically.\n\n' + end;
  assert.equal(status.codexHookPageOpen(page('  esc back')), true);
  assert.equal(status.codexHookPageOpen(page('  space/enter toggle ·\n  esc back')), true, 'wrapped');
  assert.equal(status.codexHookPageOpen(page('  sorted by date, desc back')), false);
});

test('#10790 a screen still starting is refused, but nothing is said to be open on it', async () => {
  await withCodex(IDLE, (board) => {
    arm(['\n\n']);
    const v = chat.deliver('sam', 'Hello', board.agents);
    assert.equal(v.state, chat.DELIVERY.COULD_NOT);
    assert.equal(v.menuOpen, undefined);
    assert.equal(chat.menuHeld('sam', board.agents), false);
  });
});

/* The lesson of #10790: the installed version moved (#8593) and nobody looked at its screens. Each provider Kosmos pins
   says here which version its screens were last looked at on, and how. Moving a pin turns this red: capture the new
   version's screens first, then change the line. `screens` null = nothing recorded; the line says what that leaves open. */
const LOOKED_AT = {
  openai: { version: '0.169.0', screens: ['menu', 'table', 'hook', 'table-trusted'].map((n) => `codex-screens/hook-review-${n}-80cols-0.169.0.txt`) },
  // its quota lines: rows captured on 0.61.0, inside the tests of #4004 and #4034
  gemini: { version: '0.61.0', screens: ['question', 'question-1of2', 'question-44cols', 'question-free-field', 'question-multiselect', 'question-prompt-below', 'after-words', 'after-escape-44cols'].map((n) => `gemini-screens/${n}-0.61.0.txt`) },
  grok: { version: '1.0.41', screens: ['question', 'question-44cols', 'question-two', 'question-multiselect', 'question-unfocused', 'question-field-open', 'question-answer-typed', 'after-answer'].map((n) => `grok-screens/${n}-1.0.41.txt`) },
};
test('#10790: every provider Kosmos pins has had its screens looked at on the pinned version', () => {
  let pins = 0;
  for (const provider of Object.keys(runners.MANIFEST)) {
    if (!runners.MANIFEST[provider].version) continue;   // Claude Code is not pinned
    for (const [plat, arch] of [['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64'], ['linux', 'arm64'], ['win32', 'x64'], ['win32', 'arm64']]) {
      const m = runners.manifestFor(provider, plat, arch);
      if (!m || !m.version) continue;
      pins += 1;
      assert.ok(LOOKED_AT[provider], `${provider} is pinned and nobody wrote down which version's screens were looked at`);
      assert.equal(m.version, LOOKED_AT[provider].version, `${provider} on ${plat} ${arch} moved: capture its screens on ${m.version} first (test-support), then change LOOKED_AT`);
    }
    const rec = LOOKED_AT[provider];
    for (const s of (rec && rec.screens) || []) {
      assert.ok(s.endsWith(`-${rec.version}.txt`) && fs.existsSync(path.join(SCREENS, '..', s)), `no capture of ${s} on ${rec.version}`);
    }
  }
  assert.ok(pins >= 9, 'the pins were really read: ' + pins);
});
