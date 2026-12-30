'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11311: text left unsent in Claude Code's input box is not the agent's screen state. A message that quoted another
   agent's dialog sat there, and the board said "it is asking you something". */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-unsenttext-11311-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const status = require('./status');
const chat = require('./chat');

const SCREENS = path.join(__dirname, '..', 'test-support', 'claude-screens');
const PANE = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.345', title: 'A task' };
const RULE = '─'.repeat(80);
const FOOTER = ['  Files', '  ⏵⏵ bypass permissions on (shift+tab to cycle)'];
const QUOTE = ['=== HEADS-UP ===', 'one agent is on a dialog:', '    Do you want to proceed?', '    ❯ 1. Yes', '      2. No', '',
  '    Esc to cancel', '=== END HEADS-UP ==='];
const inBox = (rows, above = ['⏺ Done.', '']) =>
  [...above, RULE, '❯\u00a0' + rows[0], ...rows.slice(1).map((r) => (r ? '  ' + r : '')), RULE, ...FOOTER, '', ''].join('\n');
const stateOf = (text) => status.classify(PANE, text).state;

test('#11311: a dialog quoted in unsent text is not this agent asking', () => {
  const stuck = inBox(QUOTE);
  assert.equal(stateOf(stuck), 'idle');
  assert.equal(chat.questionIn(stuck, 'claude'), null);
  // The text as it was seen: long, so the box had scrolled and its first row was out of sight.
  const scrolled = ['⏺ Done.', '', '─── ↑ 20 more ' + '─'.repeat(66), ...QUOTE.slice(2).map((r) => (r ? '  ' + r : '')), RULE, ...FOOTER, ''].join('\n');
  assert.equal(stateOf(scrolled), 'idle');
  assert.equal(chat.questionIn(scrolled, 'claude'), null);
  assert.equal(status.startupMenuIn(scrolled), null);
  // CONTROLS: the same screen with the box empty, and the same rows as the dialog itself, with no box under them.
  assert.equal(stateOf(inBox([''])), 'idle');
  const real = ['⏺ Done.', '', RULE, ...QUOTE.slice(2, 7).map((r) => r.slice(3))].join('\n');
  assert.equal(stateOf(real), 'needs_you');
  assert.ok(chat.questionIn(real, 'claude'));
  assert.ok(status.startupMenuIn(real));
});

test('#11311: unsent text about a usage limit is not this agent\'s either', () => {
  const said = ["You've reached your Fable 5 limit. Run /usage-credits to continue."];
  assert.equal(stateOf(['⏺ ' + said[0], '', RULE, '❯ ', RULE, ...FOOTER].join('\n')), 'rate_limited', 'CONTROL: the sentence on the screen itself is');
  assert.equal(stateOf(inBox(said)), 'idle');
});

test('#11311: the box hides its own text only: a dialog above it, and a working line, still read', () => {
  const asked = ['Do you want to proceed?', '❯ 1. Yes', '  2. No'];
  assert.equal(stateOf(inBox(QUOTE, asked)), 'needs_you');
  assert.equal(stateOf(inBox(QUOTE, ['· Improvising… (35s · ↓ 1.5k tokens)'])), 'working');
});

const underEdge = (rows, above = []) => [...above, '─── ↑ 20 more ' + '─'.repeat(66), ...rows.map((r) => (r ? '  ' + r : '')), RULE, ...FOOTER, ''].join('\n');

test('#11311: a scrolled box is read by its visible rows, whatever an older box above it shows', () => {
  const older = ['⏺ Done.', '', RULE, '❯\u00a0', RULE];
  assert.deepEqual(status.composerText(underEdge(['the end', 'of it'], older), { rows: true }), { ok: true, text: 'the end of it', cut: true, rows: 2 });
  assert.equal(status.composerText(older.concat(FOOTER).join('\n')).text, '', 'CONTROL: the older box alone reads as empty');
  assert.notEqual(status.composerText(underEdge(['', ''])).text, '', 'blank rows in sight are not an empty box');
});

test('#11311: text in a scrolled box shows on the card like any other', () => {
  const pane = { ...PANE, target: 'made-here:0.0' };
  const screen = underEdge(QUOTE.slice(2));
  const at = Date.parse('2026-12-16T23:00:00Z');
  status.resetUnsentForTests();
  try {
    status.setAnsiCapture(() => screen);
    assert.equal(status.unsentInputOf(pane, screen, at), null);
    assert.deepEqual(status.unsentInputOf(pane, screen, at + status.UNSENT_SHOW_MS), { since: new Date(at).toISOString() });
  } finally { status.setAnsiCapture(null); status.resetUnsentForTests(); }
});

test('#11311: rows are blanked in place, and text outside the box is untouched', () => {
  const stuck = inBox(QUOTE);
  const got = status.withoutUnsentText(stuck).split('\n');
  const was = stuck.split('\n');
  assert.equal(got.length, was.length);
  got.forEach((row, i) => { if (i < 3 || i > 10) assert.equal(row, was[i]); });
  assert.deepEqual(got.slice(3, 11), ['❯\u00a0', '', '', '', '', '', '', '']);
});

test('#11311: a dialog drawn under a box left on the screen still reads as asking', () => {
  for (const box of [inBox(['hello']), underEdge(['hello', 'you'])]) {
    const left = box.trimEnd();
    assert.equal(stateOf(left), 'idle', 'CONTROL: the box alone');
    for (const dialog of [['Do you want to proceed?', '❯ 1. Yes', '  2. No'], [RULE, 'Do you want to proceed?', '❯ 1. Yes', '  2. No', '', 'Esc to cancel']]) {
      const screen = [left, ...dialog].join('\n');
      assert.equal(stateOf(screen), 'needs_you');
      assert.ok(chat.questionIn(screen, 'claude'));
    }
  }
});

test('#11311: what is not plainly the box comes back as it was', () => {
  const same = {
    'a first row that is a numbered option': inBox(['1. Yes', '2. No']),
    'no footer under it': inBox(QUOTE).split('\n').slice(0, -4).join('\n'),
    "a dialog's own footer under it": inBox(QUOTE).replace(FOOTER[1], '  Enter to select · Esc to cancel'),
    'a row that is not indented': inBox(QUOTE).replace('  one agent', 'one agent'),
    'no rule above it': inBox(QUOTE).replace(RULE, ''),
    'only blank rows above the rule': ['', '', RULE, ...FOOTER].join('\n'),
  };
  for (const [what, text] of Object.entries(same)) assert.equal(status.withoutUnsentText(text), text, what);
  for (const x of [null, undefined, '']) assert.equal(status.withoutUnsentText(x), x);
});

test('#11311: the box as Claude Code 2.1.349 draws it with an end out of sight, recorded', () => {
  const recorded = {
    'unsent-box-more-above-80x24-2.1.349.txt': /^quoted line 30 .*closing words of the long message 11311$/,
    'unsent-box-more-above-named-80x24-2.1.349.txt': /^quoted line 25 .*closing words of the long message 11311$/,
    'unsent-box-more-above-longname-60x24-2.1.349.txt': /^quoted line 10 .*quoted line 16$/,
    'unsent-box-more-both-ends-80x24-2.1.349.txt': /^quoted line 8 .*quoted line 14 of the report ↓ 22 more$/,
    'unsent-box-more-below-80x24-2.1.349.txt': /^Report from another agent, .*quoted line 6 of the report ↓ \d+ more$/,
    'unsent-box-taller-than-pane-scrollback40-80x24-2.1.349.txt': /^quoted line 3 of .*1\. Yes 2\. No$/,
    'unsent-box-taller-than-pane-80x24-2.1.349.txt': /^quoted line 16 .*closing words of the long message 11311$/,
  };
  for (const [f, text] of Object.entries(recorded)) {
    const screen = fs.readFileSync(path.join(SCREENS, f), 'utf8');
    const box = status.composerText(screen);
    assert.equal(box.cut, true, f);
    assert.match(box.text, text, f);
    assert.equal(stateOf(screen), 'idle', f);
    assert.equal(chat.questionIn(screen, 'claude'), null, f);
  }
  // CONTROL: the quoted dialog is on the screen, and without the prompt's footer under it, it reads as asking.
  for (const f of ['unsent-box-more-above-80x24-2.1.349.txt', 'unsent-box-taller-than-pane-80x24-2.1.349.txt']) {
    const bare = fs.readFileSync(path.join(SCREENS, f), 'utf8').replace(/^ {2}⏵⏵.*$/m, '');
    assert.equal(stateOf(bare), 'needs_you', f);
  }
});

test('#11311: the box under a session name long enough to fill its top edge, recorded', () => {
  const screen = fs.readFileSync(path.join(SCREENS, 'unsent-box-longname-44x24-2.1.349.txt'), 'utf8');
  assert.equal(stateOf(screen), 'idle');
  assert.equal(chat.questionIn(screen, 'claude'), null);
  assert.match(status.composerText(screen).text, /Do you want to proceed\? ❯ 1\. Yes 2\. No$/);
  assert.equal(stateOf(screen.replace(/^ {2}⏵⏵.*$/m, '')), 'needs_you', 'CONTROL: without the prompt footer it reads as asking');
});

test('#11311: a cut box whose rows in sight are blank is not read as empty', () => {
  for (const [top, low] of [['─── ↑ 20 more ' + '─'.repeat(66), RULE], [RULE, '─── ↓ 5 more ' + '─'.repeat(67)]]) {
    const screen = ['⏺ Done.', '', top, ...(top === RULE ? ['❯\u00a0'] : []), '', '', low, ...FOOTER].join('\n');
    assert.match(status.composerText(screen).text, /^[↑↓] \d+ more$/);
  }
});

test('#11311: a cut box whose first row in sight is a quoted option is still the box', () => {
  const screen = underEdge(['❯ 1. Yes', '  2. No', '', 'Esc to cancel'], ['Do you want to proceed?']);
  assert.equal(status.withoutUnsentText(screen).includes('1. Yes'), false);
});

test('#11311: a screen with nothing above the rule has no box to type into', () => {
  assert.deepEqual(status.composerText(['', '', RULE, ...FOOTER].join('\n')), { ok: false });
});

test('#11311: the reminder sweep does not call a quoted prompt an open one', () => {
  const nudge = require('./stalereport-nudge');
  const prompt = fs.readFileSync(path.join(SCREENS, 'permission-prompt-bash-2.1.345.txt'), 'utf8').trimEnd();
  const real = chat.viewport;
  try {
    chat.viewport = () => ({ text: prompt });
    assert.equal(nudge.screenOpen('x', []), 'a prompt is open on its screen', 'CONTROL: the prompt itself');
    const quoted = ['⏺ Done.', '', RULE, '❯ look at this:', ...prompt.split('\n').map((r) => (r ? '    ' + r : '')), RULE, FOOTER[1]].join('\n');
    assert.ok(status.claudePermissionPromptKind(quoted), 'premise: the raw screen reads as a prompt');
    chat.viewport = () => ({ text: quoted });
    assert.equal(nudge.screenOpen('x', []), null);
  } finally { chat.viewport = real; }
});

test('#11311: the footers of the manual and plan modes are the prompt\'s too', () => {
  for (const foot of ['  ⏸ manual mode on', '  ⏸ plan mode on (shift+tab to cycle)']) {
    const screen = (...text) => ['⏺ Done.', '', RULE, '❯\u00a0look:', ...text, RULE, foot].join('\n');
    const quoted = screen('  Do you want to proceed?', '  ❯ 1. Yes', '    2. No', '  Esc to cancel');
    assert.notEqual(stateOf(quoted), 'needs_you', foot);
    assert.equal(stateOf(quoted), stateOf(screen('  ordinary words')), foot + ': it reads as ordinary text there does');
    assert.equal(chat.questionIn(quoted, 'claude'), null, foot);
  }
});

test('#11311: a box whose first row is the first row captured', () => {
  const rows = ['❯\u00a0look:', '  Do you want to proceed?', '  ❯ 1. Yes', '    2. No', '  Esc to cancel', RULE, ...FOOTER];
  assert.equal(stateOf(rows.join('\n')), 'idle');
  assert.equal(stateOf(rows.slice(0, 6).join('\n')), 'needs_you', 'CONTROL: without the prompt footer it reads as asking');
});

test('#11311: a background job is counted under a box taller than it shows', () => {
  const foot = '  ⏵⏵ bypass permissions on · 1 shell · ↓ to manage';
  for (const [top, low] of [['─── ↑ 20 more ' + '─'.repeat(66), RULE], [RULE, '─── ↓ 5 more ' + '─'.repeat(67)]]) {
    assert.equal(status.backgroundShellsIn(['⏺ Done.', '', top, ...(top === RULE ? ['❯\u00a0a'] : []), '  text', low, foot].join('\n')), 1, top);
  }
});

test('#11311: no key is pressed at a menu that is only quoted in unsent text', async () => {
  const fleet = require('../test-support/fleet');
  const ok = (out) => ({ ran: true, spawnFailed: false, status: 0, out: out || '', err: '' });
  const menu = fs.readFileSync(path.join(SCREENS, 'question-menu-2.1.29x.txt'), 'utf8').trimEnd();
  const keysAt = async (screen, act) => {   // the card is asking; `screen` is what the pane shows at the press
    const calls = [];
    const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen: menu })]);
    try {
      chat.resetForTests();
      chat.setRunner((args) => {
        calls.push(args);
        if (args[0] === 'display-message') return ok('2.1.349\t\t0\n');
        return ok(args[0] === 'capture-pane' ? screen : '');
      });
      chat.setDryRun(false);
      chat.setPauser(() => {});
      await act(board);
    } finally { board.restore(); chat.resetForTests(); }
    return calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]);
  };
  const menus = fs.readdirSync(SCREENS).filter((f) => f.endsWith('.txt') && status.claudeAnswerableMenu(fs.readFileSync(path.join(SCREENS, f), 'utf8')));
  assert.ok(menus.length >= 20, 'CONTROL: recorded menus were read, ' + menus.length);
  // One footer row: the menu readers look at the last three rows, so a taller footer would hide the quote from them.
  const quote = (shown, foot = FOOTER[1]) => ['⏺ Done.', '', RULE, '❯\u00a0look at this:', ...shown.trimEnd().split('\n').map((r) => (r ? '  ' + r : '')), RULE, foot].join('\n');
  let fooled = 0;
  for (const f of menus) {
    const shown = fs.readFileSync(path.join(SCREENS, f), 'utf8');
    if (status.claudeAnswerableMenu(quote(shown, '  no prompt footer'))) fooled += 1;
    const quoted = quote(shown);
    assert.equal(status.claudeAnswerableMenu(quoted), null, f);
    assert.equal(status.claudeQuestionMenuUp(quoted), false, f);
  }
  assert.ok(fooled >= 10, 'CONTROL: the same rows with another footer do read as a menu, ' + fooled);
  const question = status.claudeQuestionMenu(menu);
  const answer = (board) => chat.answerQuestionMenu('casey', 1, board.agents, { question: question.question, label: question.options[0].label });
  const close = (board) => chat.closeQuestionMenu('casey', board.agents, {});
  assert.deepEqual(await keysAt(quote(menu), answer), []);
  assert.deepEqual(await keysAt(quote(menu), close), []);
  assert.deepEqual(await keysAt(menu, answer), ['1'], 'CONTROL: the menu itself is answered');
  assert.deepEqual(await keysAt(menu, close), ['Escape'], 'CONTROL: and closed');
});

test('#11311: no other provider\'s recorded screen is changed', () => {
  const root = path.join(__dirname, '..', 'test-support');
  let marked = 0;
  for (const dir of ['codex-screens', 'gemini-screens', 'grok-screens']) {
    const files = fs.readdirSync(path.join(root, dir)).filter((f) => /\.(txt|ansi)$/.test(f));
    assert.ok(files.length > 0, 'CONTROL: screens were read from ' + dir);
    for (const f of files) {
      const text = fs.readFileSync(path.join(root, dir, f), 'utf8');
      if (/⏵⏵|\? for shortcuts/.test(text)) marked += 1;
      assert.equal(status.withoutUnsentText(text), text, dir + '/' + f);
    }
  }
  assert.ok(marked > 0, 'CONTROL: at least one of them carries a footer mark the rule looks for');
});

test('#11311: no recorded dialog is taken for the box', () => {
  const asking = fs.readdirSync(SCREENS).filter((f) => f.endsWith('.txt')
    && stateOf(fs.readFileSync(path.join(SCREENS, f), 'utf8')) === 'needs_you');
  assert.ok(asking.length >= 50, 'CONTROL: the recorded dialogs were read, ' + asking.length);
  const withFooter = asking.filter((f) => /⏵⏵|⏸ (manual|plan) mode on|\? for shortcuts/.test(fs.readFileSync(path.join(SCREENS, f), 'utf8')));
  assert.deepEqual(withFooter, [], 'a dialog was recorded with the prompt\'s footer still drawn: the rule rests on there being none');
  for (const f of asking) {
    const screen = fs.readFileSync(path.join(SCREENS, f), 'utf8');
    assert.equal(status.withoutUnsentText(screen), screen, f);
  }
});

test('kosmos#11999 review 4: the footer counts monitors and every item of a comma list (measured wordings)', () => {
  const RULE = '\u2500'.repeat(80);
  const at = (footer) => status.backgroundShellsIn(['\u23fa Done.', '', RULE, '\u276f\u00a0', RULE, '  ada \u00b7 Opus 5.5 \u00b7 ctx 24%', footer].join('\n'));
  assert.equal(at('  \u23f5\u23f5 bypass permissions on \u00b7 1 monitor \u00b7 esc to interrupt \u00b7 \u2193 to manage'), 1);
  assert.equal(at('  \u23f5\u23f5 bypass permissions on \u00b7 1 shell, 1 monitor \u00b7 esc to interrupt \u00b7 \u2193 to man\u2026'), 2);
  assert.equal(at('  \u23f5\u23f5 bypass permissions on \u00b7 2 shells, 3 monitors \u00b7 \u2193 to manage'), 5);
  assert.equal(at('  \u23f5\u23f5 bypass permissions on \u00b7 1 shell, 1 mon\u2026'), 2, 'a cut last item');
  assert.equal(at('  \u23f5\u23f5 bypass permissions on \u00b7 2 m\u2026'), 2, 'review 11: a cut this short counts whatever the word (fails toward not moving or restarting)');
  assert.equal(at('  \u23f5\u23f5 bypass permissions on \u00b7 1 shell \u00b7 \u2193 to manage'), 1, 'CONTROL: the #8846 wording');
  assert.equal(at('  \u23f5\u23f5 bypass permissions on (shift+tab to cycle)'), 0, 'CONTROL: nothing running');
  assert.equal(at('  \u23f5\u23f5 bypass permissions on \u00b7 1 monitoring tip \u00b7 \u2193 to manage'), 0, 'a word that starts like one is not one');
});

test('kosmos#11999 review 12: a running background agent\'s task-list row counts as a job; the list gone, it does not (measured)', () => {
  const RULE = '\u2500'.repeat(80);
  const footer = '  \u23f5\u23f5 bypass permissions on \u00b7 /tasks to see subagents \u00b7 esc to interrupt \u00b7 \u2193 t\u2026';
  const base = ['\u23fa Done.', '', RULE, '\u276f\u00a0', RULE, '  ada \u00b7 Opus 5.5 \u00b7 ctx 35%', footer];
  const running = [...base, '', '  \u23fa main', '  \u25ef general-purpose  Footer probe: sleep 60s              9s \u00b7 \u2193 103.8k tokens'];
  assert.equal(status.backgroundTasksIn(running.join('\n')), 1, 'a running background agent read as nothing running');
  assert.equal(status.backgroundShellsIn(running.join('\n')), 0, 'review 13: a helper agent counted as a background command');
  const two = [...running, '  \u25ef Explore  read files, 2 s\u2026'];
  assert.equal(status.backgroundTasksIn(two.join('\n')), 2);
  assert.equal(status.backgroundShellsIn(two.join('\n')), 0, 'review 13: a task description with a comma counted as shells');
  assert.equal(status.backgroundTasksIn([...running, '', '  a later row that is not a task'].join('\n')), 1, 'rows after the list\'s end counted as tasks');
  assert.equal(status.backgroundTasksIn(base.join('\n')), 0, 'CONTROL: the list gone (finished), the persisting /tasks hint is not a job');
});

test('kosmos#11999 review 14: the task list in its other glyphs and focused forms still counts, and keeps the footer readable', () => {
  const RULE = '\u2500'.repeat(80);
  const base = ['\u23fa Done.', '', RULE, '\u276f\u00a0', RULE, '  ada \u00b7 Opus 5.5 \u00b7 ctx 35%', '  \u23f5\u23f5 bypass permissions on \u00b7 1 shell \u00b7 \u2193 to manage', ''];
  const task = '  \u25ef general-purpose  probe  9s \u00b7 \u2193 1k tokens';
  for (const head of ['  \u25cf main', '  \u276f \u23fa main', '\u276f \u23fa main', '  \u25ef main']) {
    const text = [...base, head, task].join('\n');
    assert.equal(status.backgroundTasksIn(text), 1, JSON.stringify(head) + ': a running helper read as none');
    assert.equal(status.backgroundShellsIn(text), 1, JSON.stringify(head) + ': the footer above the list was lost');
  }
  assert.equal(status.backgroundTasksIn([...base, '\u276f \u25ef general-purpose  probe'].join('\n')), 0, 'CONTROL: no head, no list');
});

test('kosmos#11999 review 15: a wrapped task description is not another task', () => {
  const RULE = '\u2500'.repeat(80);
  const text = ['x', '', RULE, '\u276f\u00a0', RULE, '  ada', '  \u23f5\u23f5 bypass permissions on', '', '  \u23fa main', '  \u25ef general-purpose  a long description that', '    wraps onto a second row  9s', '  \u25ef Explore  b'].join('\n');
  assert.equal(status.backgroundTasksIn(text), 2);
  assert.equal(status.footerReadIn(text), true);
  assert.equal(status.footerReadIn('no composer here'), false);
  assert.equal(status.footerReadIn(null), null);
});

test('kosmos#11999 review 17: a statusline reading "● main" does not hide the footer; an empty rule is not a read; five tasks still read', () => {
  const RULE = '\u2500'.repeat(80);
  const top = ['x', '', RULE, '\u276f\u00a0', RULE];
  const branch = [...top, '  \u25cf main', '  \u23f5\u23f5 bypass permissions on \u00b7 1 shell \u00b7 \u2193 to manage'].join('\n');
  assert.equal(status.backgroundShellsIn(branch), 1, 'a "● main" statusline hid the shell in the footer');
  assert.equal(status.backgroundTasksIn(branch), 0);
  assert.equal(status.backgroundTasksIn([...top, '  \u25cf main', '  \u25cf 2 files changed', '  \u23f5\u23f5 bypass permissions on'].join('\n')), 0, 'statusline rows read as tasks');
  assert.equal(status.footerReadIn(top.join('\n')), false, 'a rule with nothing under it read as a footer');
  const many = [...top, '  ada', '  \u23f5\u23f5 bypass permissions on \u00b7 1 shell', '', '\u276f \u23fa main'];
  for (let i = 0; i < 6; i++) many.push('  \u25ef general-purpose  task ' + i);
  const t = many.join('\n');
  assert.equal(status.backgroundTasksIn(t), 6, 'a long list with a focused head read as none');
  assert.equal(status.backgroundShellsIn(t), 1);
  assert.equal(status.footerReadIn(t), true);
});
