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

test('#9608: no later rule for #d-talk-label lets it wrap again', () => {
  const wraps = HTML.split('\n').filter((l) => /#d-talk-label[^{]*\{[^}]*white-space:\s*(normal|pre-wrap|break-spaces)/.test(l));
  assert.deepEqual(wraps, []);
});

test('#9608: the setter gives the label its whole text as the hover title too', () => {
  assert.match(HTML, /talkLabel\.textContent = 'Direct Message to ' \+ name;\s*\n\s*talkLabel\.title = talkLabel\.textContent;/);
});
