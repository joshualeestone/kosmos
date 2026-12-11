'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10771: the button for a long choice carries the whole choice, or ends in "…"; it never looks whole when it is not.
   Screens: real captures (Claude Code 2.1.341 and 2.1.337, four choices, the window made narrower with the question up). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const status = require('./status');
const chat = require('./chat');

const TRUTH = [
  'The van goes to the second shop first, and the first shop opens half an hour later on weekdays',
  'A cyclist takes the early bread',
  'The second shop bakes its own early bread and gets no delivery on weekdays',
  'Nobody',
];
const screen = (name) => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', `question-menu-long-choices-${name}.txt`), 'utf8');
const labels = (text) => { const m = status.claudeQuestionMenu(text); return m && m.options.map((o) => o.label); };
// As the thread route reads them: the question's own rows, and the window's width the reader saw.
const readOptions = (whole) => { const q = chat.questionIn(whole, 'claude'); return chat.optionsIn(q.text, q.cols); };
const CASES = {
  '80cols-2.1.341': TRUTH,
  // A row that is full by chance before the description cannot be told from a choice that goes on: "…".
  '60cols-2.1.341': ['The van goes to the second shop first, and the…', ...TRUTH.slice(1)],
  '44cols-2.1.341': [TRUTH[0], 'A cyclist takes the early bread…', ...TRUTH.slice(2)],
  '36cols-2.1.341': TRUTH,
  '80cols-2.1.337': [...TRUTH.slice(0, 2), 'The second shop bakes its own early bread and gets no delivery on weekdays…', TRUTH[3]],
  '54cols-2.1.337': ['The van goes to the second shop first, and the…', ...TRUTH.slice(1)],
};
for (const [name, want] of Object.entries(CASES)) {
  test(`#10771: ${name}: each choice is whole, or says it is not`, () => {
    const got = labels(screen(name));
    assert.deepEqual(got, want);
    got.forEach((l, i) => assert.ok(l === TRUTH[i] || (l.endsWith('…') && TRUTH[i].startsWith(l.slice(0, -1))), l));
  });
  test(`#10771: ${name}: the page (the question alone) and the key path (the whole screen) read the same choices`, () => {
    // A wide row above the question, as a transcript has, must not change how wide the question's own rows are taken to be.
    // Without the rule above it (scrolled away) the two still agree, on less.
    for (const whole of [screen(name), 'x'.repeat(200) + '\n' + screen(name), screen(name).split('\n').slice(1).join('\n')]) {
      const page = readOptions(whole);
      assert.deepEqual(page, status.claudeAnswerableMenu(whole).options);
      page.forEach((o, i) => assert.ok(o.label === TRUTH[i] || (o.label.endsWith('…') && TRUTH[i].startsWith(o.label.slice(0, -1))), o.label));
    }
  });
}

/* The newer layout drawn here by the measured rule (words, rows of at most two columns less than the window; under 53 columns the footer says less). */
const cells = (t) => [...t].reduce((n, c) => n + (/[\u2e80-\uffef]/.test(c) ? 2 : 1), 0);
function draw(width, choices) {
  const wrap = (t, first, rest) => {
    const rows = [];
    let cur = first;
    let bare = true;
    for (const w of t.split(' ')) {
      if (!bare && cells(cur) + 1 + cells(w) > width - 2) { rows.push(cur); cur = rest; bare = true; }
      cur += (bare ? '' : ' ') + w; bare = false;
    }
    return [...rows, cur];
  };
  const pad = ' '.repeat(7);
  const body = choices.flatMap(([l, d], i) => [...wrap(l, `  ${i ? ' ' : '❯'} ${i + 1}. `, pad), ...(d ? wrap(d, pad, pad) : [])]);
  return ['─'.repeat(width), '  Ask · Bread', '  Which one?', ...body, `    ${choices.length + 1}. Type something else`, `  ${width < 53 ? '' : '↑/↓ to navigate · '}enter to select · esc to cancel`].join('\n');
}
test('#10771: at every width from 36 to 160 no choice is ever cut without saying so', () => {
  const choices = TRUTH.map((t, i) => [t, ['Short trip.', 'The van delivers to the second shop before it goes anywhere else, so the first one waits.', 'Fewer trips.', 'None at all.'][i]]);
  let whole = 0;
  let all = 0;
  for (let w = 36; w <= 160; w += 1) {
    labels(draw(w, choices)).forEach((l, i) => {
      all += 1;
      if (l === TRUTH[i]) { whole += 1; return; }
      assert.ok(l.endsWith('…') && TRUTH[i].startsWith(l.slice(0, -1)), `${w} columns: ${l}`);
    });
  }
  assert.ok(whole / all > 0.8, `only ${whole} of ${all} whole`);   // it must still be useful: "…" on everything would pass the above
});
test('#10771: short choices are drawn as they are, never with "…"', () => {
  assert.deepEqual(labels(draw(80, [['Yes', 'Do it.'], ['No', 'Leave it.']])), ['Yes', 'No']);
  assert.deepEqual(labels(draw(80, [['Documentation', 'Documentation first.'], ['Tests', '']])), ['Documentation', 'Tests']);
  // The same small question in a narrow window, whose footer says less: it may not be sure, but it never loses a word.
  const narrow = draw(44, [['Documentation', 'Documentation first.'], ['Tests', '']]);
  assert.match(labels(narrow)[0], /^Documentation…?$/);
  assert.deepEqual(labels(draw(80, [['東京', '東京の店でパンを売るという選択です。'], ['大阪', '大阪の店です。']])), ['東京', '大阪']);
});
test('#10771: a long choice that fits its window is whole on the page too, even when it is the widest row of the question', () => {
  const whole = draw(120, [[TRUTH[0], 'Faster.'], ['Nobody', 'No bread.']]);
  assert.deepEqual(labels(whole), [TRUTH[0], 'Nobody']);
  assert.deepEqual(readOptions(whole).map((o) => o.label), [TRUTH[0], 'Nobody']);
});
test('#10771: wide characters take two columns: a Japanese choice of two rows is whole, with no space put in it', () => {
  const want = ['来月から平日の朝早くに二番目のお店へ先にパンを届けてから一番目のお店を三十分遅く開けます', '東京',
    'Ship 🥐 croissants and 🍞 bread to the second shop before the first one opens'];
  assert.deepEqual(labels(screen('japanese-80cols-2.1.341')), want);
  assert.deepEqual(readOptions(screen('japanese-80cols-2.1.341')).map((o) => o.label), want);
});
/* Review: a Korean word is moved whole to the next row, as an English one is, so it is measured whole. */
test('#10771: a Korean choice is never cut without saying so, at any width from 44 to 130', () => {
  const ko = '기존 테스트를 모두 새로운 인터페이스에 맞게 수정하고 이전 버전과의 호환성은 유지하지 않습니다';
  let whole = 0;
  for (let w = 44; w <= 130; w += 1) {
    const [l] = labels(draw(w, [[ko, '이 방법이 가장 빠릅니다'], ['Nobody', 'No bread.']]));
    if (l === ko) { whole += 1; continue; }
    assert.ok(l.endsWith('…') && ko.startsWith(l.slice(0, -1)), `${w} columns: ${l}`);
  }
  assert.ok(whole > 60, `only ${whole} of 87 whole`);
});
test('#10771: an address broken inside itself is put back together without a space', () => {
  const url = 'https://example.com/' + 'bread/'.repeat(15) + 'end';
  const row = `  ❯ 1. ${url}`;
  const screen80 = ['─'.repeat(80), '  Ask · Page', '  Which one?', row.slice(0, 78), '       ' + row.slice(78), '       Slow but whole, and it has all the pictures.',
    '    2. None', '       No page.', '    3. Type something else', '  ↑/↓ to navigate · enter to select · esc to cancel'].join('\n');
  assert.deepEqual(labels(screen80), [url, 'None']);
});
test('#10771: a short Japanese choice above a long description keeps its words alone; "Read" before a long address does not', () => {
  const ja = draw(60, [['東京', '東京のお店でだけ朝のパンを売るという選択です。毎日売ります。'], ['大阪', '大阪です。']]);
  assert.deepEqual(labels(ja), ['東京', '大阪']);
  const read = draw(70, [['Read https://example.com/a/long/path/that/goes/on/index.html now', 'Slow.'], ['None', 'No page.']]);
  assert.deepEqual(labels(read), ['Read https://example.com/a/long/path/that/goes/on/index.html now', 'None']);
});
test('#10771: symbols one column wide (✔, ™) in a description do not make the window look wider than it is', () => {
  const want = 'Rewrite every old test for the new interface, with each file read once and then processed in order';
  for (const rule of ['─'.repeat(80) + '\n', '']) {
    const got = labels(rule + ['  Ask · Tests', '  Which one?', '  ❯ 1. Rewrite every old test for the new interface, with each file read once', '       and then processed in order',
      '       ✔ a ✔ b ✔ c ✔ d ✔ e ✔ f ✔ g ✔ h ✔ i ✔ j and then everything else, in turn', '    2. None', '       Leave them.',
      '    3. Type something else', '  ↑/↓ to navigate · enter to select · esc to cancel'].join('\n'));
    assert.deepEqual(got, [want, 'None']);
  }
});
