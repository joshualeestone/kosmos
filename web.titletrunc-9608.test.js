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

test('#9608: no other rule naming #d-talk-label undoes the one-line cut (wrap, overflow shown, or clip)', () => {
  const undo = /white-space:\s*(normal|pre-wrap|pre-line|break-spaces)|overflow(-x)?:\s*visible|text-overflow:\s*clip/;
  const css = HTML.slice(0, HTML.indexOf('</style>'));
  const bad = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /#d-talk-label/.test(m[1]) && undo.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(bad, []);
});

test('#9608 control: that scan sees a multi-line rule that would undo the cut', () => {
  const undo = /white-space:\s*(normal|pre-wrap|pre-line|break-spaces)|overflow(-x)?:\s*visible|text-overflow:\s*clip/;
  const planted = '.x,\n#d-talk-label {\n  text-overflow: clip; }';
  assert.equal([...planted.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /#d-talk-label/.test(m[1]) && undo.test(m[2])).length, 1);
});

test('#9608: the setter gives the label its whole text as the hover title too', () => {
  assert.match(HTML, /talkLabel\.textContent = 'Direct Message to ' \+ name;\s*\n\s*talkLabel\.title = talkLabel\.textContent;/);
});

test('#9608: in the new look, above the phone width, the search then the crumb lead give way before the title', () => {
  const m = /@media \(min-width: 40\.01rem\) \{\n  :root\[data-look="new"\] body:not\(\.consolidated\) #d-talk-box \.d-talk-caprow #d-talk-search-wrap \{ flex-shrink: 1000; min-width: 9rem; \}\n  :root\[data-look="new"\] body:not\(\.consolidated\) #d-talk-box \.d-crumb-rootwrap \{ flex-shrink: 100; min-width: 5\.5rem; \}\n\}/.exec(HTML);
  assert.ok(m, 'the new-look shrink order is not in the page');
});
