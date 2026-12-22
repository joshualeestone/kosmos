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
const UNDO = /white-space:\s*(normal|pre-wrap|pre-line|break-spaces|unset|initial|revert)|text-wrap(-mode)?:\s*wrap|overflow(-x)?:\s*(visible|unset|initial|revert)|text-overflow:\s*(clip|unset|initial|revert)/;
const undoers = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /#d-talk-label/.test(m[1]) && UNDO.test(m[2])).map((m) => m[1].trim());
test('#9608: no other rule naming #d-talk-label undoes the one-line cut (wrap, overflow shown, or clip)', () => {
  assert.deepEqual(undoers(HTML.slice(0, HTML.indexOf('</style>'))), []);
});

test('#9608 control: that scan sees an undoing rule first in an @media block, across lines', () => {
  assert.equal(undoers('@media (max-width: 9rem) {\n  .x,\n  #d-talk-label {\n  white-space: normal; }\n}').length, 1);
  assert.equal(undoers('#d-talk-label { text-overflow: unset; }').length, 1);
  assert.equal(undoers('#d-talk-label { text-wrap-mode: wrap; }').length, 1);
  assert.equal(undoers('#d-talk-label { white-space: nowrap; overflow: hidden; }').length, 0, 'CONTROL: the rule itself is flagged');
});

test('#9608: the setter gives the label its whole text as the hover title too', () => {
  assert.match(HTML, /talkLabel\.textContent = 'Direct Message to ' \+ name;\s*\n\s*talkLabel\.title = talkLabel\.textContent;/);
});

test('#9608: in the new look, above the phone width, the search then the crumb lead give way before the title', () => {
  // Found by its contents, not its query, so a query edit cannot make this read a neighbouring block (round 6).
  // A rule inside may itself be an at-rule holding rules (kosmos#11485: a coarse-pointer floor and a container query).
  const blocks = [...HTML.matchAll(/(@media [^{]*)\{((?:[^{}]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\})*\s*)\}/g)].filter((m) => /#d-talk-search-wrap \{[^}]*flex-shrink: 100000000/.test(m[2]));
  assert.equal(blocks.length, 1, 'exactly one @media block sets the search to give way first');
  const [, query, inside] = blocks[0];
  // The exact complement of the phone block's query (max-width: 40rem with hover: none, pointer: coarse or
  // pointer: none, or hover: none and landscape and max-height: 30rem and max-width: 56rem; #9608 part 2b), so no
  // width that shows this title, a narrow window with a mouse included, is left with default shrink.
  assert.equal(query.trim(), '@media (min-width: 40.01rem) and (hover: hover), (min-width: 40.01rem) and (orientation: portrait), (min-width: 40.01rem) and (min-height: 30.01rem), (min-width: 56.01rem), (max-width: 40rem) and (hover: hover) and (pointer: fine)');
  assert.match(HTML, /@media \(max-width: 40rem\) and \(hover: none\), \(max-width: 40rem\) and \(pointer: coarse\), \(max-width: 40rem\) and \(pointer: none\), \(hover: none\) and \(orientation: landscape\) and \(max-height: 30rem\) and \(max-width: 56rem\) \{/, 'the phone block this complements');
  assert.match(inside, /#d-talk-box \.d-talk-caprow #d-talk-search-wrap \{[^}]*flex-shrink: 100000000;/);
  // kosmos#11485: its floor is the magnifier and its padding (44 px for a finger), and 8rem while focused or holding a search.
  assert.match(inside, /#d-talk-box \.d-talk-caprow #d-talk-search-wrap \{[^}]*min-width: 34px;/);
  assert.match(inside, /@media \(pointer: coarse\) \{ #d-talk-box \.d-talk-caprow #d-talk-search-wrap \{ min-width: 2\.75rem; \} \}/);
  assert.match(inside, /#d-talk-search-wrap:is\(:focus-within, :has\(#d-talk-search:not\(:placeholder-shown\)\)\) \{ min-width: 8rem; \}/);
  // Its placeholder is hidden, not cut, below 5.75rem of pill (4.5rem of content box): the pill is the query container and the rule reads it.
  assert.match(inside, /#d-talk-box \.d-talk-caprow #d-talk-search-wrap \{[^}]*overflow: hidden;[^}]*container-type: inline-size;/);
  assert.match(inside, /@container \(width < 4\.5rem\) \{ #d-talk-box \.d-talk-caprow #d-talk-search::placeholder \{ color: transparent; \} #d-talk-box \.d-talk-caprow #d-talk-search-wrap \.tsearch-i \{ margin-inline: auto; \} #d-talk-box \.d-talk-caprow #d-talk-search \{ flex: 0 0 0; margin-left: -6px; \} \}/);
  // A click on the pill opens the field, and pressing it does not take focus from an open one.
  assert.match(HTML, /getElementById\('d-talk-search-wrap'\)\.addEventListener\('click', talkSearchOpen\)/);
  assert.match(HTML, /getElementById\('d-talk-search-wrap'\)\.addEventListener\('mousedown', \(e\) => \{\n  if \(e\.button === 0 && e\.target !== document\.getElementById\('d-talk-search'\) && talkSearchShrinks\(\)\) e\.preventDefault\(\);/);
  assert.match(HTML, /querySelector\('#d-talk-box \.d-talk-caprow'\)\.addEventListener\('mousedown', \(e\) => \{\n  const input = document\.getElementById\('d-talk-search'\);\n  if \(e\.button === 0 && document\.activeElement === input && e\.target !== input && e\.target\.closest\('button'\) && talkSearchShrinks\(\)\) e\.preventDefault\(\);/);
  // Both act only where the desktop block made the pill a query container (not on the phone's full-width pill).
  assert.match(HTML, /function talkSearchShrinks\(\) \{\n  return getComputedStyle\(document\.getElementById\('d-talk-search-wrap'\)\)\.containerType === 'inline-size';/);
  assert.match(HTML, /if \(e\.target !== input && talkSearchShrinks\(\)\) input\.focus\(\);/);
  assert.match(inside, /#d-talk-box \.d-crumb-rootwrap \{[^}]*flex-shrink: 1000000;[^}]*min-width: 3rem;/);
  assert.doesNotMatch(inside, /#d-talk-label \{[^}]*max-width:/, 'no size is written into a cap for the title');
  assert.match(inside, /\n  #d-talk-box \.d-talk-caprow #d-talk-search-wrap \{/, 'the search rule is not look-scoped, so the classic look gives way the same (review 7)');
});
