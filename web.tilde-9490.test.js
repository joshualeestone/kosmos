'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9490: a single ~ ("about") is a character, never a strike; only ~~ strikes. The board already read it so, the iPhone did
 * not (ios BoardLogic inlineMarkdown, ios/LogicTests/room). This pins the board's two renderers, and that the app's list of
 * samples below is the one the iPhone's tests use, so the two cannot drift apart.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const lift = (names) => names.map((n) => page.lift(SCRIPT, n)).join('\n');
const DEPS = ['esc', 'pjRichSpans', 'pjTableCells', 'pjTableAligns', 'pjTableHtml', 'pjListDepth'];
const PLAIN = ['at ~20% of it (~$65k) a year', 'at ~20% now, "~$65k" later', '~20%/~$65k', 'from ~20%, about $65k~ a year', '~20% ... about ~$65k', '~y~ and x~y~z'];

for (const name of ['pjRich', 'pjProse']) {
  const draw = new Function(lift(DEPS.concat([name])) + '\nreturn ' + name + ';')();
  test('#9490: ' + name + ' never strikes a single tilde, and keeps it', () => {
    for (const s of PLAIN) {
      const html = draw(s);
      assert.ok(!/<s>/.test(html), s + ' -> ' + html);
      assert.equal((html.match(/~/g) || []).length, (s.match(/~/g) || []).length, 'a tilde was lost: ' + html);
    }
  });
  test('#9490 CONTROL: ' + name + ' still strikes ~~', () => {
    assert.match(draw('it is ~~gone~~ now'), /it is <s>gone<\/s> now/);
    assert.match(draw('~20% and ~~gone~~ (~$65k)'), /~20% and <s>gone<\/s> \(~\$65k\)/);
  });
}
test('#9490: the iPhone logic tests read the same samples', () => {
  const swift = fs.readFileSync(path.join(__dirname, 'ios', 'LogicTests', 'room', 'main.swift'), 'utf8');
  for (const s of PLAIN) assert.ok(swift.includes('"' + s.replace(/"/g, '\\"') + '"'), 'not in the iPhone tests: ' + s);
});
