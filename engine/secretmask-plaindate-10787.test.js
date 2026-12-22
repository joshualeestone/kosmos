'use strict';
require('../test-support/tmpscope');
/* kosmos#10787 slice 3: a dated document title (PCH-500mi-Big-Opportunities-2026-06-29) was read as a key under
   { plain: true }: the dash date split into a year and two stray numbers, and two marks beside two words were refused.
   A YYYY-MM-DD date is now one date, and beside a full first date marks may equal words when every mark is an
   acronym (PCH) or a number with a lowercase unit (500mi). Made-up values only. */
const test = require('node:test');
const assert = require('node:assert');
const { mask } = require('./secretmask');

const kinds = (t, o) => mask(t, o).fired.map((f) => f.kind);
const PLAIN = { plain: true };

test('#10787 slice 3: a dated title of two marks and two words is plain (CONTROL: the non-plain rule reads it as a key)', () => {
  for (const t of [
    'PCH-500mi-Big-Opportunities-2026-06-29',
    'PCH-500mi-Big-Opportunities-20260629',
    '2026-06-29-PCH-500mi-Big-Opportunities',
    'PCH_500mi_Big_Opportunities_2026-06-29',
  ]) {
    assert.deepEqual(kinds(t, PLAIN), [], t);
    assert.ok(kinds(t).includes('long_token'), 'CONTROL, non-plain rule: ' + t);
  }
});

test('#10787 slice 3: without a full date, or with a third mark, the same run is still refused', () => {
  for (const t of [
    'PCH-500mi-Big-Opportunities-2026',          // a year alone is not a full date
    'PCH-500mi-Big-Opportunities-2026-06',       // nor a year and month
    'PCH-500mi-Zq-Big-Opportunities-2026-06-29', // three marks, two words
  ]) assert.ok(kinds(t, PLAIN).includes('long_token'), t);
});

test('#10787 slice 3: random marks beside two words and a full date are still refused', () => {
  for (const t of [
    'eEjUkNTUVxWB-NGiAOOVLpYbs-Big-Opportunities-2026-06-29',   // mixed-case chunks that read as marks
    'Xq-PCH-Big-Opportunities-2026-06-29',                      // a two-letter mark is not an acronym or a unit
    'PCH-500MI-Big-Opportunities-2026-06-29',                   // an uppercase unit is not the lowercase shape
  ]) assert.ok(kinds(t, PLAIN).includes('long_token'), t);
  // 3000 seeded pairs of random 12-letter mixed-case chunks: none passes (before the mark-shape limit, 138 did).
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const L = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const chunk = () => Array.from({ length: 12 }, () => L[Math.floor(rnd() * L.length)]).join('');
  const passed = [];
  for (let i = 0; i < 3000; i += 1) {
    const t = chunk() + '-' + chunk() + '-Big-Opportunities-2026-06-29';
    if (!kinds(t, PLAIN).length) passed.push(t);
  }
  assert.deepEqual(passed, []);
});

test('#10787 slice 3: a dash date gives back only its own digits; the digit cap and the heavy-mark limit still hold', () => {
  for (const t of [
    'Big-Opportunities-Now-Here-Wide-Open-ab12-cd34-ef56-Gate789-2026-06-29',  // 9 digits besides the date
    'Big-Opportunities-Now-Here-Wide-500mi-640km-2026-06-29',      // two marks with 3 digits
  ]) assert.ok(kinds(t, PLAIN).includes('long_token'), t);
  // CONTROL: the same run with 8 digits besides the date is plain, so the cap above is what refused it.
  assert.deepEqual(kinds('Big-Opportunities-Now-Here-Wide-Open-ab12-cd34-ef56-Gate78-2026-06-29', PLAIN), []);
});

test('#10787 slice 3: a key is still a key with a dash date beside it', () => {
  const RANDOM40 = 'wJalrXUtnF' + 'EMI/K7MDENG/bPxRfiCYzq3Lk8mPtW';
  for (const t of [
    RANDOM40 + '-2026-06-29',
    '2026-06-29-' + 'kFRoc6NAOXxNkXbpG8cRbd7Y0',
    'Big-Opportunities-2026-06-29-' + 'aZ9kQ2mX7pL4wR8tY1uI',
  ]) assert.ok(kinds(t, PLAIN).length > 0, t);
});
