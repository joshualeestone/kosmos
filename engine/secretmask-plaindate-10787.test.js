'use strict';
require('../test-support/tmpscope');
/* kosmos#10787 slice 3: a dated document title (PCH-500mi-Big-Opportunities-2026-06-29) was read as a key under
   { plain: true }: the dash date split into a year and two stray numbers, and two marks beside two words were refused.
   A YYYY-MM-DD date is now one date, and beside a full first date marks may equal words as one acronym (PCH) and one
   number with a listed unit (500mi). Made-up values only. */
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
    'Garden/Tools/2026-06-29/PCH-500mi',                   // the dash date between slashes
    // The admitted shape in any order and with / (the residual the plan states):
    'Opportunities-QX-1m-Big-2026-06-29',
    'Big/XKQZP/Opportunities/99mi/20260629',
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
    'PCH-500MI-Big-Opportunities-2026-06-29',                   // an uppercase unit is not a listed unit
    '7xq-3mz-Big-Opportunities-2026-06-29',                     // letters after a number that are not a unit
    'QXZKP-WMRTV-Big-Opportunities-2026-06-29',                 // two acronyms
    'QXZKP-4821qzx-Big-Opportunities-2026-06-29',               // an acronym and a number with no unit
    '50mi-64km-Big-Opportunities-2026-06-29',                   // two units (short ones: no heavy mark)
    // The equal case takes nothing else free or counted:
    'QXZKP-4821mi-9306-Big-Opportunities-2026-06-29',            // another number
    'QXZKP-4821mi-Big-Opportunities-20380119T031407Z',           // a timestamp, not a bare date
    'QXZKP/99mi/482193077/Big/Opportunities/2026-06-29',          // a site id
    'QXZKP/99mi/tree/9f3c2a7be41d08c6f5a3e2d17b90c4e8a6f2d153/Big/Opportunities/2026-06-29',   // a commit id
    'QXZKP-99mi-Big482-Opportunities937-2026-06-29',             // digits on the words
  ]) assert.ok(kinds(t, PLAIN).includes('long_token'), t);
  // Seeded random pairs in the shapes marks take: none passes. Before the shape limit, 138 of 3000 mixed-case pairs
  // did; before the one-acronym, one-unit limit, every pair of 5 capitals did.
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (set, n) => Array.from({ length: n }, () => set[Math.floor(rnd() * set.length)]).join('');
  const LOWER = 'abcdefghijklmnopqrstuvwxyz'; const UPPER = LOWER.toUpperCase(); const DIG = '0123456789';
  const shapes = {
    mixed12: () => pick(LOWER + UPPER, 12),
    caps5: () => pick(UPPER, 5),
    numLetters: () => pick(DIG, 1 + Math.floor(rnd() * 4)) + pick(LOWER, 3),
  };
  // Only runs the non-plain rule flags are counted (random capitals with vowels read as words and are never flagged),
  // and each shape must yield some, so the count below cannot be zero for want of candidates.
  for (const [name, chunk] of Object.entries(shapes)) {
    const passed = [];
    let flagged = 0;
    for (let i = 0; i < 1000; i += 1) {
      const t = chunk() + '-' + chunk() + '-Big-Opportunities-2026-06-29';
      if (!kinds(t).includes('long_token')) continue;
      flagged += 1;
      if (!kinds(t, PLAIN).length) passed.push(t);
    }
    assert.ok(flagged >= 100, name + ': only ' + flagged + ' candidates');
    assert.deepEqual(passed, [], name);
  }
});

test('#10787 slice 3: a dash date gives back only its own digits; the digit cap and the heavy-mark limit still hold', () => {
  for (const t of [
    'Big-Opportunities-Now-Here-Wide-Open-ab12-cd34-ef56-Gate789-2026-06-29',  // 9 digits besides the date
    'Big-Opportunities-Now-Here-Wide-500mi-640km-2026-06-29',      // two marks with 3 digits
  ]) assert.ok(kinds(t, PLAIN).includes('long_token'), t);
  // CONTROL: the same run with 8 digits besides the date is plain, so the cap above is what refused it.
  assert.deepEqual(kinds('Big-Opportunities-Now-Here-Wide-Open-ab12-cd34-ef56-Gate78-2026-06-29', PLAIN), []);
});

test('#10787 slice 3: smoke: a long random key is still a key with a dash date beside it', () => {
  const RANDOM40 = 'wJalrXUtnF' + 'EMI/K7MDENG/bPxRfiCYzq3Lk8mPtW';
  for (const t of [
    RANDOM40 + '-2026-06-29',
    '2026-06-29-' + 'kFRoc6NAOXxNkXbpG8cRbd7Y0',
    'Big-Opportunities-2026-06-29-' + 'aZ9kQ2mX7pL4wR8tY1uI',
  ]) assert.ok(kinds(t, PLAIN).length > 0, t);
});

test('#10787 slice 3: a merged dash date is not taken as the one commit id, so the real commit id after it still is', () => {
  const t = 'https://github.com/GardenTools/garden-tools/tree/2026-06-29/commit/109778c17c7020618ea4e035efb9f0f9b82d43ca/Garden-Tools';
  assert.deepEqual(kinds(t, PLAIN), [], t);
  assert.ok(kinds(t).includes('long_token'), 'CONTROL, non-plain rule: ' + t);
});
