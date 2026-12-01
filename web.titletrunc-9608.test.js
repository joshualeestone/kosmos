'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9608 (Josh, 2026-12-01): the agent page's "Direct Message to <agent>" title is one line at every width, cut
 * with an ellipsis, and carries the whole title as its hover title. The paint itself is
 * docs/browser-checks/render-titletrunc-9608.js; this pins the rule and the setter in the page's source.
 *
 *   node --test web.titletrunc-9608.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

test('#9608: the #d-talk-label rule keeps the title on one line and cuts it with an ellipsis', () => {
  const m = /\n#d-talk-label \{([^}]*)\}/.exec(HTML);
  assert.ok(m, 'the #d-talk-label rule was not found');
  for (const decl of [/white-space:\s*nowrap/, /overflow:\s*hidden/, /text-overflow:\s*ellipsis/]) assert.match(m[1], decl);
});

/* The innermost rules only (`[^{}]*` inside the braces), so the first rule in an @media block is read as itself, not
   swallowed with the block's opening line. */
const UNDO = /white-space:\s*(normal|pre-wrap|pre-line|break-spaces|unset|initial|revert)|overflow(-x)?:\s*(visible|unset|initial|revert)|text-overflow:\s*(clip|unset|initial|revert)/;
const undoers = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /#d-talk-label/.test(m[1]) && UNDO.test(m[2])).map((m) => m[1].trim());
test('#9608: no other rule naming #d-talk-label undoes the one-line cut (wrap, overflow shown, or clip)', () => {
  assert.deepEqual(undoers(HTML.slice(0, HTML.indexOf('</style>'))), []);
});

test('#9608 control: that scan sees an undoing rule first in an @media block, across lines', () => {
  assert.equal(undoers('@media (max-width: 9rem) {\n  .x,\n  #d-talk-label {\n  white-space: normal; }\n}').length, 1);
  assert.equal(undoers('#d-talk-label { text-overflow: unset; }').length, 1);
  assert.equal(undoers('#d-talk-label { white-space: nowrap; overflow: hidden; }').length, 0, 'CONTROL: the rule itself is flagged');
});

test('#9608: the setter gives the label its whole text as the hover title too', () => {
  assert.match(HTML, /talkLabel\.textContent = 'Direct Message to ' \+ name;\s*\n\s*talkLabel\.title = talkLabel\.textContent;/);
});

test('#9608: in the new look, above the phone width, the search then the crumb lead give way before the title', () => {
  const block = /@media \(min-width: 40\.01rem\) \{([^]*?)\n\}/g;
  const inside = [...HTML.matchAll(block)].map((m) => m[1]).join('\n');
  assert.match(inside, /#d-talk-box \.d-talk-caprow #d-talk-search-wrap \{[^}]*flex-shrink: 1000;[^}]*min-width: 5\.5rem;/);
  assert.match(inside, /#d-talk-box \.d-crumb-rootwrap \{[^}]*flex-shrink: 100;[^}]*min-width: 3rem;/);
  assert.match(inside, /#d-talk-box \.d-talk-caprow > #d-talk-label \{ flex-shrink: 0; max-width: min\(calc\(100% - 40px - 3rem - 5\.5rem - 36px\), 60%\); \}/, 'the title is capped, not shrunk');
});
