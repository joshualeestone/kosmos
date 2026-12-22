'use strict';
require('../test-support/tmpscope');
/* kosmos#10787 slice 3: a dated document title (PCH-500mi-Big-Opportunities-2026-06-29) was read as a key under
   { plain: true }: the dash date split into a year and two stray numbers, and two marks beside two words were refused.
   A YYYY-MM-DD date is now one date, and a full first date lets marks equal words when there are at most 2 of each.
   Made-up values only. */
const test = require('node:test');
const assert = require('node:assert');
const { mask } = require('./secretmask');

const kinds = (t, o) => mask(t, o).fired.map((f) => f.kind);
const PLAIN = { plain: true };

test('#10787 slice 3: a dated title of two marks and two words is plain (CONTROL: the old rule reads it as a key)', () => {
  for (const t of [
    'PCH-500mi-Big-Opportunities-2026-06-29',
    'PCH-500mi-Big-Opportunities-20260629',
    '2026-06-29-PCH-500mi-Big-Opportunities',
    'PCH_500mi_Big_Opportunities_2026-06-29',
  ]) {
    assert.deepEqual(kinds(t, PLAIN), [], t);
    assert.ok(kinds(t).includes('long_token'), 'CONTROL, old rule: ' + t);
  }
});

test('#10787 slice 3: without a full date, or with a third mark, the same run is still refused', () => {
  for (const t of [
    'PCH-500mi-Big-Opportunities-2026',          // a year alone is not a full date
    'PCH-500mi-Big-Opportunities-2026-06',       // nor a year and month
    'PCH-500mi-Zq-Big-Opportunities-2026-06-29', // three marks, two words
    'PCH-500mi-Big-Opportunities-2026-13-29',    // month 13: not a date
  ]) assert.ok(kinds(t, PLAIN).includes('long_token'), t);
});

test('#10787 slice 3: a key is still a key with a dash date beside it', () => {
  const RANDOM40 = 'wJalrXUtnF' + 'EMI/K7MDENG/bPxRfiCYzq3Lk8mPtW';
  for (const t of [
    RANDOM40 + '-2026-06-29',
    '2026-06-29-' + 'kFRoc6NAOXxNkXbpG8cRbd7Y0',
    'Big-Opportunities-2026-06-29-' + 'aZ9kQ2mX7pL4wR8tY1uI',
  ]) assert.ok(kinds(t, PLAIN).length > 0, t);
});
