'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#9608 part 2b (Josh, 2026-12-01): the agent page's icon rail stays at every desktop width. A phone is narrow AND
// touch (primary pointer coarse, none, or unable to hover), not narrow alone: the Mac app sets no minimum window width, so
// a narrow window with a mouse keeps the desktop layout. One phone query, in eight places; the rail's query covers the
// exact complement below 40rem.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const PHONE = '(max-width: 40rem) and (hover: none), (max-width: 40rem) and (pointer: coarse), (max-width: 40rem) and (pointer: none), (hover: none) and (orientation: landscape) and (max-height: 30rem) and (max-width: 56rem)';
const OLD = '(max-width: 40rem), (hover: none) and (orientation: landscape) and (max-height: 30rem) and (max-width: 56rem)';
const RAIL_BELOW = '(max-width: 40rem) and (hover: hover) and (pointer: fine)';

test('#9608: PNAV_PHONE_MQ is the narrow-and-touch query', () => {
  const m = HTML.match(/const PNAV_PHONE_MQ = '([^']+)';/);
  assert.ok(m, 'PNAV_PHONE_MQ is defined');
  assert.equal(m[1], PHONE);
});

test('#9608: the same query in the six @media rules and PHONE_WIDTH, and the old width-only one nowhere', () => {
  assert.equal(HTML.split(PHONE).length - 1, 8, 'PNAV_PHONE_MQ, PHONE_WIDTH and six @media rules');
  assert.match(HTML, new RegExp("const PHONE_WIDTH = window\\.matchMedia\\('" + PHONE.replace(/[()]/g, '\\$&') + "'\\)"));
  assert.equal(HTML.split(OLD).length - 1, 0, 'no copy of the width-only phone query is left');
});

test('#9608: the rail (#9499) and drailSet cover a narrow window with a fine hover pointer', () => {
  const rails = HTML.split('(min-width: 40.01rem) and (max-width: 56rem) and (orientation: portrait), ' + RAIL_BELOW).length - 1;
  assert.equal(rails, 2, 'the CSS rule and drailSet\'s matchMedia carry the same words');
});

test('#9608: below 40rem the phone and rail arms are exact complements', () => {
  // Every (hover, pointer) pair a browser can report, below 40rem and not a short sideways screen.
  const phone = (h, p) => h === 'none' || p === 'coarse' || p === 'none';
  const rail = (h, p) => h === 'hover' && p === 'fine';
  for (const h of ['hover', 'none']) for (const p of ['fine', 'coarse', 'none']) {
    assert.notEqual(phone(h, p), rail(h, p), 'exactly one layout for hover: ' + h + ', pointer: ' + p);
  }
  // CONTROL: the arms as written are the ones modelled above.
  for (const arm of ['(max-width: 40rem) and (hover: none)', '(max-width: 40rem) and (pointer: coarse)', '(max-width: 40rem) and (pointer: none)']) assert.ok(PHONE.includes(arm), arm);
  assert.ok(!PHONE.includes('(max-width: 40rem),'), 'CONTROL: no bare width arm, which would make every narrow window a phone');
  // The exact list of below-40rem arms, so a fourth (an any-pointer arm, say) cannot slip in and overlap the rail.
  assert.deepEqual(PHONE.split(', ').filter((a) => a.startsWith('(max-width: 40rem)')), ['(max-width: 40rem) and (hover: none)', '(max-width: 40rem) and (pointer: coarse)', '(max-width: 40rem) and (pointer: none)']);
});
