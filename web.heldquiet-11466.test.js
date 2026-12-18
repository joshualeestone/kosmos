'use strict';
/* kosmos#11466 (Josh 12-18): a message Kosmos holds and sends by itself shows nothing under it on the board page: no
 * words, no reason, no button. States that need the person (failed, not confirmed) keep their notes.
 *   node --test web.heldquiet-11466.test.js */
require('./test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

/* The page's own function, lifted out of index.html and run (not a copy of it). */
function lift(name, scope) {
  const m = PAGE.match(new RegExp('\\n(async )?function ' + name + '\\([\\s\\S]*?\\n\\}\\n'));
  assert.ok(m, 'CONTROL: ' + name + ' was not found in the page');
  const keys = Object.keys(scope);
  return new Function(...keys, m[0] + '\nreturn ' + name + ';')(...keys.map((k) => scope[k]));
}
const verdict = lift('pjVerdict', {
  pjWhenLive: () => '', esc: (x) => String(x), pjSentence: (x) => String(x), placedWords: () => '',
});

test('kosmos#11466: a held message says nothing on its row, whatever it waits for', () => {
  const holds = [
    { state: 'held', held: true, heldBy: 'limit', heldUntil: null, because: 'held: it is out of usage; Kosmos sends it after the reset' },
    { state: 'held', heldFor: 'input', because: 'held: its input box holds text not yet sent; Kosmos sends it once the box is clear' },
    { state: 'held', behind: true, behindFor: 'input' },
    { state: 'held', heldFor: 'signin' },
    { state: 'held', stuck: { because: 'no window', at: 'x' } },
  ];
  for (const d of holds) {
    const v = verdict({ at: '2026-12-18T13:00:00.000Z', delivery: d }, 'casey');
    assert.equal(v.said, '', 'a held row says something: ' + JSON.stringify(d));
    assert.equal(v.mark, '', 'a held row still carries a mark a sent row does not: ' + JSON.stringify(d));
  }
});

test('kosmos#11466 CONTROL: failed and not-confirmed rows keep their notes', () => {
  const failed = verdict({ at: 'x', delivery: { state: 'could_not', because: 'Kosmos kept it for a day and could not type it' } }, 'casey');
  assert.equal(failed.mark, ' failed');
  assert.match(failed.said, /^Could not deliver: Kosmos kept it for a day/);
  const unsure = verdict({ at: 'x', delivery: { state: 'unconfirmed' } }, 'casey');
  assert.equal(unsure.mark, ' unsure');
  assert.match(unsure.said, /^Could not confirm casey got that/);
});

test('kosmos#11466: the page offers no Send now anyway, and a held send is said as a sent one', () => {
  assert.doesNotMatch(PAGE, /dm-held-send|Send now anyway/, 'the held row still has a button');
  // The send's answer: held in the thread takes the placed arm, and there is no arm of its own left.
  assert.match(PAGE, /if \(d\.state === 'placed' \|\| \(d\.state === 'held' && inThread\)\) \{\n\s*clearSent\(\);/);
  assert.doesNotMatch(PAGE, /\} else if \(d\.state === 'held' && inThread\) \{/, 'a held send still has its own words');
  // CONTROL: the failed line is still drawn under a message that did not go.
  assert.match(PAGE, /const failedLine = \(m\.delivery && \(m\.delivery\.state === 'could_not'/);
});
