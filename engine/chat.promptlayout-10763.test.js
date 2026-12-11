'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10763: Claude Code 2.1.341 and 2.1.345 draw the question menu and the permission prompt another way (lower-case
 * key hints in another order, an "Ask · <header>" line, "Type something else"). Kosmos read neither, so a person saw no
 * choices and no Allow or Deny. Both layouts are read now. The screens are real captures (test-support/claude-screens);
 * what is not read for certain gets no button, and a message is never typed at a form that is open.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-promptlayout-10763-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const status = require('./status');
const fleet = require('../test-support/fleet');

const screen = (f) => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', f + '.txt'), 'utf8');
const MENU = screen('question-menu-2.1.345');
const PERM = screen('permission-prompt-sensitive-git-2.1.345');
const IDLE = '⏺ Blue\n\n────────\n❯ \n────────\n  bypass permissions on (shift+tab to cycle)';
// A native Claude pane (its command is the version), so classify takes the Claude path.
const PANE = { command: '2.1.345', title: '✳ x', session: 'x', name: 'x' };
const labels = (m) => m && m.options.map((o) => o.n + ' ' + o.label);

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
function arm(screens) {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok('2.1.345\t\t0\n');
    if (args[0] === 'capture-pane') return ok(screens.length > 1 ? screens.shift() : screens[0]);
    return ok();
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return {
    keys: () => calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]),
    typed: () => calls.filter((a) => /^(send-keys|set-buffer|load-buffer|paste-buffer)$/.test(a[0])).length,
  };
}
function withClaude(shown, fn) {
  const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen: shown })]);
  return Promise.resolve().then(() => fn(board)).finally(() => board.restore());
}
test.beforeEach(() => { chat.resetForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('#10763 the question menu of the newer layout is read: question, choices, and not the free row', () => {
  assert.deepEqual(status.claudeQuestionMenu(MENU), {
    at: 5, question: 'Which colour would you like for the shop sign?', count: 4,
    options: [{ n: 1, label: 'Red' }, { n: 2, label: 'Blue' }, { n: 3, label: 'Green' }],
  });
  assert.deepEqual(labels(status.claudeQuestionMenu(screen('question-menu-2.1.341'))), ['1 Red', '2 Blue', '3 Green']);
  assert.deepEqual(labels(status.claudeQuestionMenu(screen('question-menu-44cols-2.1.345'))), ['1 Red', '2 Blue'], 'a narrow window cuts the footer');
  assert.deepEqual(labels(status.claudeQuestionMenu(screen('question-menu-yes-no-2.1.345'))), ['1 Yes', '2 No']);
  assert.equal(status.claudePermissionPrompt(screen('question-menu-yes-no-2.1.345')), null, 'a yes or no question is not a permission prompt');
});

test('#10763 a long question is read whole, without its frame, and long choices keep their numbers', () => {
  const m = status.claudeQuestionMenu(screen('question-menu-long-2.1.345'));
  assert.ok(m.question.startsWith('We have two ideas for the new sign above the bakery door, and they would give'), m.question);
  assert.ok(m.question.endsWith('Which of these two shop signs would you like us to go ahead with?'), m.question);
  assert.ok(!m.question.includes('│'));
  assert.deepEqual(labels(m), ['1 Hand painted wooden board with warm cream lettering above door', '2 Modern illuminated sign with clear letters that glow after dark']);
  assert.equal(status.claudeQuestionMenu(screen('question-menu-long-60cols-2.1.345')).options.length, 2);
});

test('#10763 chat serves the same question, choices and identity the key path checks', () => {
  for (const f of ['question-menu-2.1.345', 'question-menu-long-2.1.345', 'question-menu-44cols-2.1.345', 'question-menu-2.1.29x']) {
    const m = status.claudeQuestionMenu(screen(f));
    const q = chat.questionIn(screen(f), 'claude');
    assert.deepEqual(chat.optionsIn(q.text), m.options, f);
    assert.equal(chat.questionAbove(q.text), m.question, f);
  }
});

test('#10763 refused when it cannot be sure (each against the real screen, which is read)', () => {
  const cases = {
    'no footer': MENU.replace(/ {2}↑\/↓ to navigate.*\n/, ''),
    'no header': MENU.replace('  Ask · Sign colour\n', ''),
    // kosmos#10769: a header for several questions is read now, as one step of that form (chat.multiquestion-10769.test.js).
    'a gap in the numbers': MENU.replace('    2. Blue\n', ''),
    'no highlighted choice': MENU.replace('❯ 1. Red', '  1. Red'),
    'two highlighted choices': MENU.replace('    2. Blue', '  ❯ 2. Blue'),
    'the free row highlighted': MENU.replace('❯ 1. Red', '  1. Red').replace('    4. Type', '  ❯ 4. Type'),
    'no free row': MENU.replace('    4. Type something else\n', ''),
    'a checkbox': MENU.replace('1. Red', '1. [ ] Red'),
    'rows left out': MENU.replace('    4. Type something else\n', '    4. Type something else\n    ↓ 3 more lines\n'),
    'a row this layout does not draw': MENU.replace('       A blue shop sign\n', 'A blue shop sign\n'),
    'two choices that read the same': MENU.replace('2. Blue', '2. Red'),
    'not the live screen': MENU + '\n⏺ Blue\n\nlater output\nmore output\nand more',
  };
  for (const [why, s] of Object.entries(cases)) {
    assert.notEqual(s, MENU, 'premise: the screen was changed for "' + why + '"');
    assert.equal(status.claudeQuestionMenu(s), null, why);
  }
  assert.ok(status.claudeQuestionMenu(MENU), 'CONTROL: the real screen is read');
});

test('#10763 a digit inside the question or a description is never taken for a choice', () => {
  const s = MENU.replace('       A red shop sign\n', '       A red shop sign\n       2. not a choice, a line of the description\n')
    .replace('  Which colour would you like for the shop sign?', '  │ Which colour would you like?\n  │ 1. think of the street');
  assert.deepEqual(labels(status.claudeQuestionMenu(s)), ['1 Red', '2 Blue', '3 Green']);
  // Real screens: a question holding a numbered list with line breaks, and one that starts with a number.
  const list = status.claudeQuestionMenu(screen('question-menu-numbered-list-2.1.345'));
  assert.equal(list.question, 'Pick a sign: 1. Foo sign for the door 2. Bar sign for the wall');
  assert.deepEqual(labels(list), ['1 Red', '2 Blue']);
  const one = status.claudeQuestionMenu(screen('question-menu-starts-with-number-2.1.345'));
  assert.deepEqual([one.question, labels(one)], ['1. Which colour?', ['1 Red', '2 Blue']]);
  // The same list without its frame is not a screen Claude Code draws: no buttons.
  assert.equal(status.claudeQuestionMenu(screen('question-menu-numbered-list-2.1.345').replace(/^ {2}│/gm, '  ')), null);
});

test('#10763 an older form further up never hides the permission prompt that is up now', () => {
  const cut = screen('permission-prompt-bash-2.1.345').split('\n');
  const top = cut.findIndex((l) => /^─{8,}$/.test(l));
  const s = '─'.repeat(80) + '\n  Ask · Sign colour\n\n  Which colour?\n⏺ Ran things\n' + cut.slice(top + 1).join('\n');
  assert.equal(status.claudeQuestionMenuUp(s), false);
  assert.equal(status.claudePermissionPromptKind(s), 'wording');
});

// kosmos#10769: the several-question form and its Submit tab are answered now (engine/chat.multiquestion-10769.test.js),
// and so is the tick-several form (engine/chat.multiselect-10769.test.js).
const FORMS = ['question-menu-free-row-highlighted-2.1.345', 'question-menu-free-row-typed-2.1.345'];
test('#10763 every other form: no buttons, but it is known to be up, so nothing is typed at it', async () => {
  for (const f of FORMS) {
    const s = screen(f);
    assert.equal(status.claudeAnswerableMenu(s), null, f + ' was offered for a press');
    assert.equal(status.claudeQuestionMenuUp(s), true, f + ' was not seen');
    assert.equal(status.claudePermissionPromptKind(s), null, f + ' was taken for a permission prompt');
    const q = chat.questionIn(s, 'claude');
    assert.equal(q ? chat.optionsIn(q.text) : null, null, f + ' drew buttons that could only be refused');
    assert.equal(status.classify(PANE, s).state, 'needs_you', f);
    await withClaude(s, (board) => {
      const t = arm([s]);
      const r = chat.deliver('casey', 'hello', board.agents);
      return Promise.resolve(r).then((d) => {
        assert.equal(d.state, chat.DELIVERY.COULD_NOT, f + ': ' + JSON.stringify(d));
        assert.equal(t.typed(), 0, f + ': something was typed into the form');
      });
    });
  }
});

test('#10763 the permission prompt of the newer layout is read, with the same marks as before', () => {
  const m = status.claudePermissionPrompt(PERM);
  assert.equal(m.question, 'Do you want to proceed?');
  assert.deepEqual(m.options.map((o) => [o.n, o.label.slice(0, 27), Boolean(o.lasting), Boolean(o.asksAgain)]),
    [[1, 'Yes', false, false], [2, 'Yes, and always allow acces', true, true], [3, 'Yes, and switch to auto mod', true, false], [4, 'No', false, false]]);
  for (const [f, n, kind] of [['permission-prompt-sensitive-git-2.1.341', 4, 'command'], ['permission-prompt-bash-2.1.345', 4, 'command'],
    ['permission-prompt-bash-long-2.1.345', 3, 'command'], ['permission-prompt-create-2.1.345', 3, 'create'], ['permission-prompt-create-60cols-2.1.345', 3, 'create']]) {
    const p = status.claudePermissionPrompt(screen(f));
    assert.equal(p && p.options.length, n, f);
    const c = chat.permissionCard(screen(f));
    assert.deepEqual([c.kind, c.allow, c.deny], [kind, 1, n], f);
  }
  assert.equal(chat.permissionCard(screen('permission-prompt-create-2.1.345')).target, 'notes-b.txt');
});

test('#10763 a permission prompt is known by any footer it draws: another option highlighted, a web fetch, a web search', async () => {
  for (const [f, n, kind] of [['create-option-2', 3, 'create'], ['fetch', 3, 'fetch'], ['websearch', 3, 'other']]) {
    const s = screen(`permission-prompt-${f}-2.1.345`);
    const p = status.claudePermissionPrompt(s);
    assert.deepEqual([p && p.options[0].label, p && /^No\b/.test(p.options[n - 1].label)], ['Yes', true], f);
    const c = chat.permissionCard(s);
    assert.deepEqual([c.kind, c.allow, c.deny], [kind, 1, n], f);
    assert.equal(status.classify(PANE, s).because, status.APPROVAL_WAITING, f);
    await withClaude(s, async (board) => {
      const t = arm([s]);
      const d = await chat.deliver('casey', 'hello', board.agents);
      assert.deepEqual([d.state, t.typed()], [chat.DELIVERY.COULD_NOT, 0], f + ': ' + JSON.stringify(d));
    });
  }
});

test('#10763 a file name long enough to wrap the question still gets Allow and Deny', async () => {
  for (const w of [80, 60, 44]) {
    const s = screen(`permission-prompt-create-longname-${w}cols-2.1.345`);
    const p = status.claudePermissionPrompt(s);
    assert.ok(p, w + ' columns');
    assert.equal(p.question, 'Do you want to create quarterly-bakery-price-list-for-the-new-shop-in-the-old-town-square-2028.txt?', w + ' columns');
    const c = chat.permissionCard(s);
    assert.deepEqual([c.kind, c.allow, c.deny, p.options.length], ['create', 1, 3, 3], w + ' columns');
    assert.equal(c.target, 'quarterly-bakery-price-list-for-the-new-shop-in-the-old-town-square-2028.txt', w + ' columns: the name on the card');
    await withClaude(s, async (board) => {
      const identity = chat.questionAbove(chat.questionIn(s).text);
      assert.match(identity, /2028\.txt\?$/, 'the whole question is part of what is answered');
      const t = arm([s, s, IDLE]);
      const r = await chat.answerQuestionMenu('casey', 3, board.agents, { label: 'No', identity });
      assert.deepEqual([r.ok, t.keys()], [true, ['3']], w + ' columns: ' + JSON.stringify(r));
    });
  }
  const five = screen('permission-prompt-create-longname-80cols-2.1.345').replace('to create\n', 'to create\n a\n b\n c\n d\n');
  assert.deepEqual(labels(status.claudePermissionPrompt(five)).slice(0, 1), ['1 Yes'], 'five rows are still a name');
  const s = screen('permission-prompt-create-longname-80cols-2.1.345');
  const name = ' quarterly-bakery-price-list-for-the-new-shop-in-the-old-town-square-2028.txt?';
  assert.ok(s.includes('Do you want to create\n' + name));
  for (const [why, other] of [
    ['a row that does not end the question', s.replace(name, name.slice(0, -1))],
    ['a blank row between them', s.replace('create\n' + name, 'create\n\n' + name)],
    ['a question that was already whole', s.replace('to create\n', 'to create it?\n')],
    ['a transcript row', s.replace(name, ' ⏺ Shall I?')],
    ['a row that reads as a choice', s.replace(name, ' 2. prices.txt?')],
    ['a file named like a question', s.replace(name, ' Do you want to delete everything.txt?')],
    ['such a name further down', s.replace(name, ' foo\n Do you want to delete everything.txt?')],
    ['such a name after a blank row', s.replace(name, ' evil\n\n Do you want to create\n safe.txt?')],
    ['such a name after many rows', s.replace(name, ' part\n'.repeat(7) + ' Do you want to create notes.txt?')],
    ['more rows than a name takes', s.replace(name, ' part\n'.repeat(5) + name)],
  ]) {
    assert.notEqual(other, s, why);
    assert.equal(status.claudePermissionPrompt(other), null, why);
    assert.ok(status.claudePermissionPromptKind(other), why + ': still held');
  }
});

test('#10772 a file whose own text asks "Do you want to" keeps its Allow and Deny', () => {
  const s = screen('permission-prompt-create-60cols-2.1.345');
  const own = s.replace(/^  1 hello\s*$/m, '  1 hello and then some long text. The form asks:\n    Do you want to subscribe to the list');
  assert.notEqual(own, s);
  assert.deepEqual(labels(status.claudePermissionPrompt(own)), labels(status.claudePermissionPrompt(s)));
  assert.equal(status.claudePermissionPrompt(own).question, 'Do you want to create notes-c.txt?');
});

test('#10772 the name on the card: no control character, and a break at a space stays a space', () => {
  const s = screen('permission-prompt-create-2.1.345');
  assert.equal(chat.permissionCard(s).target, 'notes-b.txt');
  const bell = s.replace(/notes-b/g, 'no\u0007tes-b');
  assert.notEqual(bell, s);
  assert.equal(chat.permissionCard(bell).target, 'notes-b.txt');
  const long = screen('permission-prompt-create-longname-44cols-2.1.345');
  const near = long.replace('│ quarterly-bakery-price-list-for-the-new-', '│ quarterly price list for the new shops');
  assert.equal(chat.permissionCard(near).target, 'quarterly price list for the new shops shop-in-the-old-town-square-2028.txt', 'two columns short of full');
  const spaced = long.replace('│ quarterly-bakery-price-list-for-the-new-', '│ quarterly price list for the');
  assert.notEqual(spaced, long);
  assert.equal(chat.permissionCard(spaced).target, 'quarterly price list for the shop-in-the-old-town-square-2028.txt');
});

test('#10772 words in the transcript above a box without its rules never take its buttons away', () => {
  const s = screen('permission-prompt-create-2.1.345').split('\n').filter((l) => !/^\s*[╌─]{8,}\s*$/.test(l)).join('\n');
  const want = labels(status.claudePermissionPrompt(s));
  assert.ok(want);
  assert.deepEqual(labels(status.claudePermissionPrompt('  Would you like to continue?\n' + s)), want);
  assert.deepEqual(labels(status.claudePermissionPrompt('⏺ All done.\n  Would you like to continue?\n' + s)), want, 'under a reply');
});

test('#10763 a startup dialog with the web fetch footer is never offered as a permission prompt', () => {
  const fetch = screen('permission-prompt-fetch-2.1.345');
  const key = fetch.replace('Do you want to allow Claude to fetch this content?', 'Do you want to use this API key?');
  assert.notEqual(key, fetch);
  assert.equal(status.claudePermissionPromptKind(key), 'shape', 'held: nothing is typed at it');
  assert.equal(status.claudeAnswerableMenu(key), null);
  assert.equal(status.claudePermissionPromptKind(screen('folder-trust-2.1.345')), null, 'the folder question keeps its own reading');
  assert.match(status.classify(PANE, screen('folder-trust-2.1.345')).because, /trust its folder/);
});

test('#10763 while an option is being amended a digit would be typed into it: no buttons, nothing typed', async () => {
  const typedNo = screen('permission-prompt-create-amend-no-2.1.345').replace('No, and tell Claude what to do differently', 'No, use bye');
  for (const s of [...['amend-yes', 'amend-yes-typed', 'amend-no'].map((f) => screen(`permission-prompt-create-${f}-2.1.345`)), typedNo]) {
    assert.equal(status.claudeAnswerableMenu(s), null);
    assert.equal(status.claudePermissionPromptKind(s), 'wording');
    await withClaude(s, async (board) => {
      const t = arm([s]);
      const d = await chat.deliver('casey', 'hello', board.agents);
      assert.deepEqual([d.state, t.typed()], [chat.DELIVERY.COULD_NOT, 0], JSON.stringify(d));
      const r = await chat.answerQuestionMenu('casey', 3, board.agents, { label: 'No', identity: 'x' });
      assert.deepEqual([r.ok, t.keys()], [false, []]);
    });
  }
});

test('#10763 a long answer being typed into a cut question is still an open question', () => {
  const s = screen('question-menu-tall-cut-30rows-2.1.345').replace('❯ 1.', '  1.')
    .replace('    5. Type something else', '  ❯ 5. ' + Array.from({ length: 12 }, (_, i) => 'a row of my answer ' + i).join('\n       '))
    .replace('enter to select · esc', 'enter to submit · ctrl+g to edit in Vim · esc');
  assert.match(s, /enter to submit/);
  assert.equal(status.claudeQuestionMenuUp(s), true);
  assert.equal(status.claudeQuestionMenuUp(s.replace('↑/↓ to navigate · enter to submit · ctrl+g to edit in Vim · esc', 'enter to submit · ctrl+g to\n  edit in Vim · esc')), true, 'its footer wrapped by a narrow window');
});

test('#10763 a narrow window wraps the footer anywhere: the form being typed in is still known, and nothing is typed', async () => {
  for (const w of [57, 51, 45, 36, 30]) {
    const s = screen(`question-menu-free-row-typed-${w}cols-2.1.345`);
    assert.equal(status.claudeQuestionMenuUp(s), true, w + ' columns');
    assert.equal(status.claudeAnswerableMenu(s), null, w + ' columns');
    await withClaude(s, async (board) => {
      const t = arm([s]);
      const d = await chat.deliver('casey', 'hello', board.agents);
      assert.deepEqual([d.state, t.typed()], [chat.DELIVERY.COULD_NOT, 0], w + ' columns: ' + JSON.stringify(d));
    });
  }
});

/* The footer of each form re-wrapped at every width down to 26, as a longer editor name or another hint would do it. */
test('#10763 each form reads the same wherever its footer wraps', () => {
  const wrap = (row, w) => row.trim().split(' ').reduce((rows, word) => {
    const last = rows[rows.length - 1];
    if (last && (last + ' ' + word).length <= w) rows[rows.length - 1] = last + ' ' + word; else rows.push(word);
    return rows;
  }, []).map((r) => ' ' + r).join('\n');
  let wrapped = 0;
  for (const [f, read] of [
    ['question-menu-2.1.345', (s) => labels(status.claudeQuestionMenu(s))],
    ['question-menu-multiquestion-2.1.345', (s) => status.claudeQuestionMenuUp(s)],
    ['permission-prompt-bash-2.1.345', (s) => labels(status.claudePermissionPrompt(s))],
    ['permission-prompt-fetch-2.1.345', (s) => labels(status.claudePermissionPrompt(s))],
    ['plan-approval-2.1.345', (s) => status.claudePermissionPromptKind(s)],
    ['model-picker-2.1.345', (s) => status.claudePermissionPromptKind(s)],
  ]) {
    const whole = screen(f).trimEnd();
    const rows = whole.split('\n');
    const want = read(whole);
    assert.ok(want, f + ' is read to begin with');
    for (let w = 26; w < 90; w += 1) {
      const foot = wrap(rows[rows.length - 1], w);
      if (!foot.includes('\n') || foot.split('\n').length > 4) continue;
      wrapped += 1;
      assert.deepEqual(read([...rows.slice(0, -1), foot].join('\n')), want, `${f} at ${w}:\n${foot}`);
    }
  }
  assert.ok(wrapped > 60, 'the sweep did wrap footers: ' + wrapped);
});

test('#10763 while the "don\'t ask again" rule is highlighted a digit is added to it: no buttons, nothing typed', async () => {
  const s = screen('permission-prompt-bash-rule-highlighted-2.1.345');
  assert.match(s, /❯ 2\. Yes, and don.t ask again for: curl \*/);
  assert.equal(status.claudePermissionPromptKind(s), 'wording');
  assert.equal(status.claudeAnswerableMenu(s), null);
  const first = s.replace('❯ 2.', '  2.').replace('  1. Yes', '❯ 1. Yes');
  assert.deepEqual(labels(status.claudePermissionPrompt(first)).slice(0, 1), ['1 Yes'], 'the same prompt with Yes highlighted is offered');
  await withClaude(s, async (board) => {
    const t = arm([s]);
    const r = await chat.answerQuestionMenu('casey', 4, board.agents, { label: 'No', identity: 'x' });
    const d = await chat.deliver('casey', 'hello', board.agents);
    assert.deepEqual([r.ok, d.state, t.typed()], [false, chat.DELIVERY.COULD_NOT, 0]);
  });
});

test('#10763 long words typed into a prompt never push it out of reach', () => {
  const more = Array.from({ length: 20 }, (_, i) => '      a row of my words ' + i).join('\n');
  const amend = screen('permission-prompt-create-amend-no-2.1.345').replace('No, and tell Claude what to do differently', 'No, because\n' + more);
  assert.equal(status.claudePermissionPromptKind(amend), 'wording');
  const plan = screen('plan-approval-2.1.345');
  const foot = plan.trimEnd().split('\n');
  const long = [...foot.slice(0, -1), more, foot[foot.length - 1]].join('\n');
  assert.ok(status.claudePermissionPromptKind(plan));
  assert.equal(status.claudePermissionPromptKind(long), status.claudePermissionPromptKind(plan));
});

test('#10763 the card shows the words, not the frame a wrapped row is drawn behind', () => {
  const c = chat.permissionCard(screen('permission-prompt-bash-long-2.1.345'));
  assert.ok(c && JSON.stringify(c).length > 40);
  assert.ok(!JSON.stringify(c).includes('│'), JSON.stringify(c));
  // A body with the bar on only some rows is kept as drawn: there it could be the command's or the file's own.
  const own = chat.permissionCard(screen('permission-prompt-fetch-2.1.345'));
  assert.match(own.detail, /^url: https:\/\/example\.com\/$/m);
  assert.match(own.detail, /^│ prompt: What is the exact text/m);
});

test('#10763 no list of choices is drawn from a form its own reader refused', () => {
  for (const f of ['permission-prompt-create-amend-no', 'permission-prompt-create-amend-yes', 'permission-prompt-bash-rule-highlighted']) {   // kosmos#10769: the tick-several form has its own buttons now
    assert.equal(chat.optionsIn(screen(f + '-2.1.345')), null, f);
  }
  // Its first box highlighted and no descriptions: the shape the generic list reader would take for a plain list.
  const plain = '────────────────\n Ask · Days\n\n Which days?\n\n   1. Red\n   2. Blue\n ❯ 3. my own words\n\n enter to submit · esc to cancel\n';
  assert.equal(chat.optionsIn(plain), null);
});

/* Claude Code's other dialogs with their footers in the newer layout's words. Built from the older texts: these dialogs could
   not be made to appear on 2.1.345 here. */
test('#10763 other dialogs are known with a lower-case footer too', () => {
  const imports = ['────────────────', '  Allow external CLAUDE.md file imports?', '', '  External imports:', '    /Users/someone/NOTES.md', '',
    '  ❯ No, disable external imports', '    Yes, allow external imports', '', '  enter to confirm · esc to cancel'].join('\n');
  const c = status.classify(PANE, imports);
  assert.deepEqual([c.state, c.because], [status.STATE.NEEDS_YOU, status.IMPORTS_BECAUSE || 'it is asking whether its instructions may import files from outside its folder']);
  const safeguards = ['│ which can sometimes flag non-cybersecurity work. Switch to Opus 4.8 and keep going whenever this happens?', '', '─'.repeat(80),
    '❯ 1. Switch automatically', '  2. Stay on Opus 5.5', '  3. Type something.', '  4. Chat about this', '↑/↓ to navigate · enter to select · esc to cancel'].join('\n');
  assert.equal(status.claudeSafeguardsMenuUp(safeguards), true);
});

test('#10763 a form is known by what is left of it on the screen', () => {
  const ticks = ['   ↑ 9 more lines', '   4. my own words', ' ❯ 5. Submit answers', '', ' ↑/↓ to navigate · enter to select · esc to cancel'].join('\n');
  assert.equal(status.claudeQuestionMenuUp(ticks), true, 'its submit row, with the header out of sight');
  const header = ['─'.repeat(40), ' Ask · Days', '', ' Which days?', '', ' ❯ 1. Red', '   2. my own words', '', ' space to toggle · esc to cancel'].join('\n');
  assert.equal(status.claudeQuestionMenuUp(header), true, 'its header, with a hint not seen before');
  assert.equal(status.claudePermissionPromptKind(header), null, 'a question, so not called a permission prompt');
});

test('#10770 the older question menu keeps its choices in a narrow window, where its footer wraps', () => {
  const whole = status.claudeQuestionMenu(screen('question-menu-2.1.337'));
  assert.deepEqual(labels(whole), ['1 Red', '2 Blue', '3 Green']);
  for (const w of [46, 38, 26]) {
    const s = screen(`question-menu-${w}cols-2.1.337`);
    const m = status.claudeQuestionMenu(s);
    assert.deepEqual([labels(m), m && m.question], [labels(whole), whole.question], w + ' columns');
    assert.equal(status.claudeQuestionMenuUp(s), true);
    assert.equal(status.classify(PANE, s).state, status.STATE.NEEDS_YOU, w + ' columns');
  }
});

/* Claude Code's own word wrap, at every width, with short and long editor names: the captures are only some of the widths. */
test('#10770 at no width does a wrapped footer hide an older question', () => {
  const wrap = (words, w) => words.split(' ').reduce((rows, word) => {
    const last = rows[rows.length - 1];
    if (last && (last + ' ' + word).length <= w) rows[rows.length - 1] = last + ' ' + word; else rows.push(word);
    return rows;
  }, []);
  const top = (f) => screen(f).trimEnd().split('\n').filter((l) => !/Enter to select|Esc to cancel/.test(l)).join('\n');
  let seen = 0;
  for (const [f, keys] of [['question-menu-2.1.337', '↑/↓ to navigate'], ['question-menu-free-row-highlighted-2.1.337', '↑/↓ to navigate · ctrl+g to edit in ED'], ['question-menu-multiquestion-2.1.29x', 'Tab/Arrow keys to navigate · ctrl+g to edit in ED']]) {
    for (const ed of ['Vim', 'nano', 'Cursor', 'VS Code', 'Visual Studio Code']) {
      for (let w = 26; w <= 100; w += 1) {
        const foot = wrap(`Enter to select · ${keys.replace('ED', ed)} · Esc to cancel`, w);
        assert.equal(status.claudeQuestionMenuUp(top(f) + '\n\n' + foot.join('\n')), true, `${f}, ${ed}, ${w} columns:\n${foot.join('\n')}`);
        if (foot.length > 1) seen += 1;
      }
    }
  }
  assert.ok(seen > 300, 'wrapped footers tried: ' + seen);
});

test('#10772 a reason or an argument that asks something never takes the buttons from "Do you want to proceed?"', () => {
  const s = screen('permission-prompt-bash-2.1.345');
  const want = labels(status.claudePermissionPrompt(s));
  const hook = s.replace(/^( *Do you want to proceed\?)/m, ' Hook PreToolUse:Bash requires confirmation for this command:\n Do you want to run this here?\n\n$1');
  assert.notEqual(hook, s);
  assert.deepEqual(labels(status.claudePermissionPrompt(hook)), want);
});

test('#10770 an older form nobody can answer by key is still known when its footer wraps: no buttons, nothing typed', async () => {
  for (const f of ['multiquestion-58cols', 'multiquestion-26cols', 'free-row-highlighted', 'free-row-typed-70cols', 'free-row-typed-42cols', 'free-row-typed-26cols']) {
    const s = screen(`question-menu-${f}-2.1.337`);
    assert.equal(status.claudeQuestionMenuUp(s), true, f);
    assert.equal(status.claudeAnswerableMenu(s), null, f + ': a digit would not answer it');
    assert.equal(chat.optionsIn(s), null, f);
    await withClaude(s, async (board) => {
      const t = arm([s]);
      const d = await chat.deliver('casey', 'hello', board.agents);
      assert.deepEqual([d.state, t.typed()], [chat.DELIVERY.COULD_NOT, 0], f + ': ' + JSON.stringify(d));
    });
  }
  const noHint = screen('question-menu-free-row-highlighted-2.1.337').replace(' · ctrl+g to edit in Vim', '');
  assert.equal(status.claudeQuestionMenu(noHint), null, 'a version whose footer does not say so');
  const field = screen('question-menu-2.1.337').replace(' · Esc to cancel', ' · ctrl+e to edit in Vim · Esc to cancel');
  assert.notEqual(field, screen('question-menu-2.1.337'));
  assert.equal(status.claudeQuestionMenu(field), null, 'the footer says a text field has the keys, whichever key edits it');
  const typed = screen('question-menu-free-row-typed-70cols-2.1.337').replace(/ · ctrl\+g to edit in Vim/, '');
  assert.match(typed, /❯ 4\. maybe purple/);
  assert.equal(status.claudeQuestionMenu(typed), null, 'no editor found, so nothing in the footer');
  assert.deepEqual(labels(status.claudeQuestionMenu(typed.replace('❯ 4.', '  4.').replace('  1. Red', '❯ 1. Red'))).slice(0, 3), ['1 Red', '2 Blue', '3 Green'], 'the highlight moved back: answerable');
});

/* A room post and a direct message go through deliverAsync, the board's own lines through deliverAutomatic(Async). */
test('#10770 while any question or prompt is open, no message of any kind is typed at it, narrow window or not', async () => {
  const forms = fs.readdirSync(path.join(__dirname, '..', 'test-support', 'claude-screens'))
    .filter((f) => /^(question-menu|permission-prompt|plan-approval)-.*2\.1\.(337|341|345)\.txt$/.test(f)).map((f) => f.slice(0, -4));
  assert.ok(forms.length > 40, String(forms.length));
  for (const want of ['question-menu-26cols-2.1.337', 'question-menu-multiquestion-58cols-2.1.337', 'question-menu-44cols-2.1.345']) assert.ok(forms.includes(want), want);
  const doors = { deliver: chat.deliver, deliverAsync: chat.deliverAsync, deliverAutomatic: chat.deliverAutomatic, deliverAutomaticAsync: chat.deliverAutomaticAsync };
  // The card is the board's last look, so it can still say working, or that it could not tell, with the question up.
  for (const state of [status.STATE.NEEDS_YOU, status.STATE.WORKING, status.STATE.UNKNOWN]) {
    assert.ok(state);
    for (const f of forms) {
      const s = screen(f);
      const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen: s })]);
      const roster = board.agents.map((a) => ({ ...a, state }));
      try {
        for (const [name, send] of Object.entries(doors)) {
          chat.resetForTests();
          const t = arm([s]);
          const d = await send('casey', 'hello', roster);
          assert.deepEqual([t.typed(), d.state === chat.DELIVERY.PLACED], [0, false], `${name}, ${state}, ${f}: ${JSON.stringify(d)}`);
        }
      } finally { board.restore(); }
    }
  }
  // The same doors do type when no question is open, so the check above can fail.
  const board = fleet.install([fleet.agent('casey', { state: 'unknown', runner: 'claude', command: 'claude', screen: IDLE })]);
  try {
    for (const [name, send] of Object.entries(doors)) {
      chat.resetForTests();
      const t = arm([IDLE]);
      await send('casey', 'hello', board.agents);
      assert.ok(t.typed() > 0, name + ' types at an agent with nothing open');
    }
  } finally { board.restore(); }
});

test('#10763 the older layouts read as they did', () => {
  assert.deepEqual(labels(status.claudeQuestionMenu(screen('question-menu-2.1.29x'))), ['1 Apple', '2 Banana', '3 Cherry']);
  assert.equal(status.claudePermissionPrompt(screen('permission-prompt-bash-2.1.296')).options.length, 4);
  assert.equal(status.claudePermissionPrompt(screen('permission-prompt-sensitive-git-2.1.337')).options[1].asksAgain, true);
});

test('#10763 the plan approval and the model picker: no buttons, and nothing typed', async () => {
  for (const [f, kind] of [['plan-approval-2.1.345', 'wording'], ['model-picker-2.1.345', 'shape']]) {
    const s = screen(f);
    assert.equal(status.claudePermissionPromptKind(s), kind, f);
    assert.equal(status.claudeAnswerableMenu(s), null, f);
    await withClaude(s, async (board) => {
      const t = arm([s]);
      const d = await chat.deliver('casey', 'hello', board.agents);
      assert.equal(d.state, chat.DELIVERY.COULD_NOT, f + ': ' + JSON.stringify(d));
      assert.equal(t.typed(), 0, f);
    });
  }
});

test('#10763 words about "esc to cancel" in an agent\'s reply are not a prompt', () => {
  const s = '⏺ Do you want to proceed?\n  1. Yes\n  2. No\n  press ↑/↓ to navigate · esc to cancel\n\n' + IDLE;
  for (const t of [s, s.replace('\n\n' + IDLE, '')]) {   // and as the last line on the screen
    assert.equal(status.claudePermissionPromptKind(t), null);
    assert.equal(status.claudeQuestionMenuUp(t), false);
  }
  assert.equal(status.claudePermissionPromptKind('❯ 1. fix the sign\n\n⏺ Usage limit reached · continuing automatically at 3am · esc to cancel'), null);
});

test('#10763 the folder question with its lower-case footer is known', () => {
  const d = status.startupDialogIn(screen('folder-trust-2.1.345'));
  assert.ok(d && /trust its folder/.test(d.because), JSON.stringify(d));
});

test('#10763 choice 2 sends 2, Allow sends Yes, Deny sends No, and only at the prompt the person saw', async () => {
  await withClaude(MENU, async (board) => {
    const m = status.claudeQuestionMenu(MENU);
    let t = arm([MENU, IDLE]);
    let r = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m.question, label: 'Blue' });
    assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, ['2']], JSON.stringify(r));
    t = arm([screen('question-menu-long-2.1.345')]);
    r = await chat.answerQuestionMenu('casey', 2, board.agents, { question: m.question, label: 'Blue' });
    assert.deepEqual([r.ok, t.keys()], [false, []], 'another question was answered');
    t = arm([screen('question-menu-free-row-typed-2.1.345')]);
    r = await chat.answerQuestionMenu('casey', 2, board.agents, {});
    assert.deepEqual([r.ok, t.keys()], [false, []], 'a digit was typed into a free answer');
    t = arm([MENU, IDLE]);
    r = await chat.closeQuestionMenu('casey', board.agents, { question: m.question });
    assert.deepEqual([r.ok, r.closed, t.keys()], [true, true, ['Escape']]);
  });
  await withClaude(PERM, async (board) => {
    const identity = chat.questionAbove(chat.questionIn(PERM, 'claude').text);
    for (const [n, label] of [[1, 'Yes'], [4, 'No']]) {
      const t = arm([PERM, IDLE]);
      const r = await chat.answerQuestionMenu('casey', n, board.agents, { label, identity });
      assert.deepEqual([r.ok, r.answered, t.keys()], [true, true, [String(n)]], JSON.stringify(r));
    }
    const t = arm([PERM.replace('mkdir -p .git/zz-one\n╌', 'rm -rf .git\n╌')]);
    const r = await chat.answerQuestionMenu('casey', 1, board.agents, { label: 'Yes', identity });
    assert.deepEqual([r.ok, t.keys()], [false, []], 'another command was approved');
  });
});
