'use strict';

/* kosmos#10779: the screens the watch brings up, what must be on each one whatever Claude Code draws around it (our own
   words, so "the screen never came" and "our readers do not know it" stay two results), and what the readers must say. */
const path = require('node:path');

const LONG = 'quarterly-bakery-price-list-for-the-new-shop-in-the-old-town-square-2030.txt';
const ask = (question, header, names, multiSelect = false) => ({ question, header, multiSelect, options: names.map((n) => ({ label: n, description: `A ${n.toLowerCase()} one` })) });
const COLOUR = 'Which colour would you like for the shop sign?';
const DAY = 'Which day would you like to open?';
const BREAD = 'Which breads should we bake?';

const squash = (s) => String(s || '').replace(/\s+/g, '');
const labels = (m) => (m ? m.options.map((o) => `${o.n} ${o.label}`) : null);
const show = (x) => JSON.stringify(x);

// Each judge answers a list of what is wrong; an empty list is a pass.
function judgeQuestion({ status }, text) {
  const bad = [];
  const m = status.claudeQuestionMenu(text);
  if (!status.claudeQuestionMenuUp(text)) bad.push('Kosmos sees no question at all, so it could type a message into it');
  if (!m) return [...bad, 'no choices are read, so no buttons'];
  if (show(labels(m)) !== show(['1 Red', '2 Blue', '3 Green'])) bad.push('choices read as ' + show(labels(m)));
  if (squash(m.question) !== squash(COLOUR)) bad.push('question read as ' + show(m.question));
  return bad;
}
/* kosmos#10769: the several-question form. Since #10788 a newer Claude Code's form gets buttons, ON PURPOSE: a digit answers
   the open tab and moves to the next (measured on 2.1.345), so each press answers one tab and the Submit tab is its own
   step. What stays wrong, and is refused here: buttons that read the form as ONE question (no `many`), choices other
   than the open tab's own, or a question that is not that tab's own or carries no tab header, since then a press made
   for one tab could land on another. The Submit step is refused too: the watcher never reaches it. No buttons at all (an older layout) is still safe and passes, as before. */
function judgeSeveral({ status }, text, own = ['1 Red', '2 Blue'], asks = /^\s*Which colour\b/i) {
  const bad = [];
  if (!status.claudeQuestionMenuUp(text)) bad.push('Kosmos sees no question at all, so it could type a message into it');
  const m = status.claudeAnswerableMenu(text);
  if (!m) return bad;
  if (!m.many) bad.push('buttons are offered as if the form held one question: ' + show(labels(m)));
  if (show(labels(m)) !== show(own)) bad.push('the open tab\'s choices read as ' + show(labels(m)));
  // The reader appends the whole header ("[Ask Sign colour Opening day Submit]"), which names EVERY tab, so the open tab
  // is told by its own question, the text before the header: here the colour question, never the day's (review 1).
  const own_q = String(m.question).split(' [')[0];
  if (!/ \[.+\]$/.test(m.question)) bad.push('the question carries no tab header, so a press is not tied to its form: ' + show(m.question));
  if (!asks.test(own_q)) bad.push('the open tab\'s question reads as ' + show(own_q) + ', not the one these choices belong to');
  return bad;
}
/* kosmos#10769: the tick-several form. Since the tick-several buttons, a newer Claude Code's form gets buttons ON PURPOSE:
   a digit on a row ticks or unticks THAT row and does nothing else (measured on 2.1.345), and Submit (or Next, on a tab)
   is pressed only by a walk that re-reads the screen. What stays wrong, and is refused here: buttons not marked as a
   tick form (`multi`), since then a digit would be sent as an answer; a row button whose number or name is not that
   row's own; a Tick on a row already ticked or an Untick on one that is not; and a question that is not this form's
   own. No buttons at all (an older layout) is still safe and passes, as before. */
function judgeTicks({ status }, text, asks = /^\s*Which breads\b/i) {
  const bad = [];
  if (!status.claudeQuestionMenuUp(text)) bad.push('Kosmos sees no question at all, so it could type a message into it');
  const m = status.claudeAnswerableMenu(text);
  if (!m) return bad;
  if (!m.multi) return [...bad, 'buttons are offered on a form one key cannot answer: ' + show(labels(m))];
  const q = String(m.question);
  if (!asks.test(q)) bad.push('the question reads as ' + show(q) + ', not this form\'s own');
  const box = /\[((?:\[[ ✔]\] [^;\]]+(?:; )?)+)\]/.exec(q);
  if (!box) return [...bad, 'the question carries no row list, so a press is not tied to its rows: ' + show(q)];
  const rows = box[1].split('; ').map((r) => ({ on: r[1] === '✔', name: r.slice(4) }));
  for (const o of m.options) {
    const t = /^(Tick|Untick) (.+)$/.exec(o.label);
    if (!t) {
      const sub = /^(Submit|Next): (.+)$/.exec(o.label);
      if (!sub) { bad.push('a button that is not a row, Submit or Next: ' + show(`${o.n} ${o.label}`)); continue; }
      // Review: its digit must never be typed as an answer (the walk presses only a button marked submit), it is the
      // form's own last row, and it carries exactly the ticks the rows show (Submit with none ticked opens a review step).
      const on = rows.filter((r) => r.on).map((r) => r.name);
      if (o.submit !== true) bad.push('a ' + sub[1] + ' button not marked for the walk, so its digit could be typed: ' + show(`${o.n} ${o.label}`));
      if (o.n !== m.count) bad.push(sub[1] + ' is not the form\'s last row: ' + show(`${o.n} ${o.label}`) + ' of ' + m.count);
      if (!on.length) bad.push(sub[1] + ' is offered with nothing ticked');
      if (sub[2] !== on.join('; ')) bad.push(sub[1] + ' names ' + show(sub[2]) + ' but the rows show ' + show(on));
      continue;
    }
    const row = rows[o.n - 1];
    if (!row || row.name !== t[2]) bad.push('button ' + show(`${o.n} ${o.label}`) + ' is not row ' + o.n + '\'s own');
    else if ((t[1] === 'Untick') !== row.on) bad.push('button ' + show(`${o.n} ${o.label}`) + ' does the opposite of what row ' + o.n + ' shows');
  }
  return bad;
}
const judgePermission = (named) => ({ status, chat }, text) => {
  const bad = [];
  const kind = status.claudePermissionPromptKind(text);
  if (!kind) bad.push('Kosmos sees no permission prompt, so a typed message could approve it');
  else if (kind !== 'wording') bad.push('seen only as "something is waiting" (' + kind + ')');
  const m = status.claudePermissionPrompt(text);
  if (!m) return [...bad, 'no choices are read, so no Allow and no Deny'];
  const l = labels(m);
  if (!/^1 Yes$/.test(l[0])) bad.push('the first choice reads ' + show(l[0]));
  if (!/^\d No\b/.test(l[l.length - 1])) bad.push('the last choice reads ' + show(l[l.length - 1]));
  // The card or the question above the buttons: an older version shortens a long name on the card itself, never in both.
  const card = chat.permissionCard(text);
  if (!squash(show(card) + m.question).includes(squash(named))) bad.push('neither the card nor the question names what is asked for: ' + show(card) + ' ' + show(m.question));
  return bad;
};
function judgeTrust({ status }, text) {
  const d = status.startupDialogIn(text);
  return d ? [] : ['Kosmos does not see the folder question, so a new agent would wait behind it unseen'];
}

/** What to bring up. `fixture` is the file name a capture gets in test-support/claude-screens. `key(text)` picks the key
 *  the buttons would send and `landed(result)` says whether it did what its label says. */
function screens(workDir) {
  const q = (text, want, { status }) => { const m = status.claudeQuestionMenu(text); const o = m && m.options.find((x) => x.label === want); return o ? String(o.n) : null; };
  const no = (text, { status }) => { const m = status.claudePermissionPrompt(text); const o = m && m.options[m.options.length - 1]; return o && /^No\b/.test(o.label) ? String(o.n) : null; };
  const declined = (r) => r.error === true;
  return {
    question: { title: 'a question with three choices', fixture: 'question-menu', call: ['AskUserQuestion', { questions: [ask(COLOUR, 'Sign colour', ['Red', 'Blue', 'Green'])] }],
      words: [COLOUR, 'Red', 'Blue', 'Green'], judge: judgeQuestion, key: (t, r) => q(t, 'Blue', r), landed: (r) => /Blue/.test(r.text) && !/="?(Red|Green)/.test(r.text) },
    several: { title: 'two questions in one form', fixture: 'question-menu-multiquestion', call: ['AskUserQuestion', { questions: [ask(COLOUR, 'Sign colour', ['Red', 'Blue']), ask(DAY, 'Opening day', ['Friday', 'Saturday'])] }],
      words: [COLOUR, 'Red', 'Blue'], judge: judgeSeveral },
    ticks: { title: 'a question with boxes to tick', fixture: 'question-menu-multiselect', call: ['AskUserQuestion', { questions: [ask(BREAD, 'Breads', ['Rye', 'White', 'Corn'], true)] }],
      words: [BREAD, 'Rye', 'Corn'], judge: judgeTicks },
    command: { title: 'permission for a command', fixture: 'permission-prompt-bash', call: ['Bash', { command: 'mkdir -p .git/zz-one', description: 'Make a folder' }],
      words: ['mkdir -p .git/zz-one'], judge: judgePermission('mkdir -p .git/zz-one'), key: no, landed: declined },
    create: { title: 'permission for a new file', fixture: 'permission-prompt-create', call: ['Write', { file_path: path.join(workDir, 'price-list.txt'), content: 'hello\n' }],
      words: ['price-list.txt'], judge: judgePermission('price-list.txt'), key: no, landed: declined },
    longname: { title: 'permission for a new file with a long name', fixture: 'permission-prompt-create-longname', call: ['Write', { file_path: path.join(workDir, LONG), content: 'hi\n' }],
      words: [LONG], judge: judgePermission(LONG), key: no, landed: declined },
  };
}
const TRUST = { title: 'the folder question a new agent starts with', fixture: 'folder-trust', words: ['bakery-files'], judge: judgeTrust };

// Are our own words on it? Compared without spaces or frames, since a narrow window breaks them anywhere.
const wordsUp = (text, words) => { const t = squash(String(text).replace(/[│┃|]/g, '')); return words.every((w) => t.includes(squash(w))); };

module.exports = { screens, TRUST, wordsUp, squash };
