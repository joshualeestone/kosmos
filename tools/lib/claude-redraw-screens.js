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
function judgeHeld({ status }, text) {
  const bad = [];
  if (!status.claudeQuestionMenuUp(text)) bad.push('Kosmos sees no question at all, so it could type a message into it');
  const m = status.claudeAnswerableMenu(text);
  if (m) bad.push('buttons are offered on a form one key cannot answer: ' + show(labels(m)));
  return bad;
}
/* kosmos#10769: the several-question form. Since #10788 a newer Claude Code's form gets buttons, ON PURPOSE: a digit answers
   the open tab and moves to the next (measured on 2.1.345), so each press answers one tab and the Submit tab is its own
   step. What stays wrong, and is refused here: buttons that read the form as ONE question (no `many`), a tab's choices
   other than its own, or a question that does not name its tab, since then a press made for one tab could land on
   another. No buttons at all (an older layout) is still safe and passes, as before. */
function judgeSeveral({ status }, text, tab = 'Sign colour', own = ['1 Red', '2 Blue']) {
  const bad = [];
  if (!status.claudeQuestionMenuUp(text)) bad.push('Kosmos sees no question at all, so it could type a message into it');
  const m = status.claudeAnswerableMenu(text);
  if (!m) return bad;
  if (!m.many) bad.push('buttons are offered as if the form held one question: ' + show(labels(m)));
  if (show(labels(m)) !== show(own)) bad.push('the open tab\'s choices read as ' + show(labels(m)));
  if (!squash(m.question).includes(squash(tab))) bad.push('the question does not name its tab, so a press could land on another: ' + show(m.question));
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
      words: [BREAD, 'Rye', 'Corn'], judge: judgeHeld },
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
