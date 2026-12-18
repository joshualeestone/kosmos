'use strict';
/* kosmos#6774: a re-send answered as the copy already kept for the agent's input box. (kosmos#11466: the kept row
 * itself shows nothing, web.heldquiet-11466.test.js.)
 *   node --test web.inputkeep-6774.test.js */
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

test('#6774: a re-send answered as the kept copy empties the box and is not worded as "could not get that to"', () => {
  const at = PAGE.indexOf('} else if (d.duplicateOf && inThread) {');
  assert.ok(at > 0, 'the page has no arm for a re-send answered as the kept copy');
  const arm = PAGE.slice(at, PAGE.indexOf('} else {', at));
  assert.match(arm, /clearSent\(\);/);
  assert.match(arm, /line = pjSentence\(d\.because\);/);
  assert.doesNotMatch(arm, /We could not get that to/);
  // It sits before the could-not arm, which would otherwise take it (and put the words back in the box).
  assert.ok(at < PAGE.indexOf("line = 'We could not get that to ' + name + ': '"), 'the could-not arm answers first');
});

test('#6774: a re-send row is drawn as not sent, not as "Could not deliver", on every reload', () => {
  const verdict = lift('pjVerdict', { pjWhenLive: () => '', esc: (x) => String(x), pjSentence: (x) => String(x) });
  const dup = verdict({ at: 'x', delivery: { state: 'could_not', duplicateOf: 'y', because: 'The same message was already kept above, to be sent once casey\'s input box was clear, so this copy was not sent' } }, 'casey');
  assert.equal(dup.mark, ' held');
  assert.doesNotMatch(dup.said, /Could not deliver/);
  assert.match(dup.said, /so this copy was not sent/);
  // CONTROL: a refusal that is not a re-send still reads as a failure.
  const fail = verdict({ at: 'x', delivery: { state: 'could_not', because: 'it is not running' } }, 'casey');
  assert.equal(fail.mark, ' failed');
  assert.match(fail.said, /^Could not deliver: /);
});

