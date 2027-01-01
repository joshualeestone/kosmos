'use strict';
require('../test-support/tmpscope');
/* kosmos#12112: mask() does bounded work on any input. A text longer than MASK_TEXT_MAX is refused before any search
   runs (UNCHECKED, counted as split_search_limit, which every caller already refuses on), and the three regexes that
   overflowed V8's regex stack on one long run are written so they do not. */
const test = require('node:test');
const assert = require('node:assert');
const sm = require('./secretmask');

const { MASK_TEXT_MAX, UNCHECKED, _testRegexes: RE } = sm;
const HELD = 'Zq8vLm3p' + 'Wx7kRt2yUi9o';   // made up, joined so no scanner reads it whole

test('the cap is the size measured on the card (8 MiB of UTF-16 units)', () => {
  assert.strictEqual(MASK_TEXT_MAX, 8 * 1024 * 1024);
});

for (const held of [false, true]) {
  test(`a text one unit over the cap is refused at once, with nothing searched (${held ? 'a value held' : 'none held'})`, () => {
    sm.setKnownSecrets(held ? [HELD] : []);
    for (const fn of [sm.mask, sm.maskUncached]) {
      const t0 = process.hrtime.bigint();
      const r = fn(' '.repeat(MASK_TEXT_MAX) + 'x', { plain: true });
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      assert.strictEqual(r.text, UNCHECKED);
      assert.deepStrictEqual(r.fired, [{ kind: 'split_search_limit', count: 1 }]);
      assert.ok(ms < 2000, `refused in ${ms} ms`);   // the searches on this text take seconds; the refusal, a length check
    }
  });

  test(`control: a text exactly at the cap is searched, not refused (${held ? 'a value held' : 'none held'})`, () => {
    sm.setKnownSecrets(held ? [HELD] : []);
    const at = ' '.repeat(MASK_TEXT_MAX - 1) + 'x';
    const r = sm.maskUncached(at, { plain: true });
    assert.strictEqual(r.text, at);
    assert.deepStrictEqual(r.fired, []);
    // and a held value inside a text at the cap is still masked, so the searches ran
    if (held) {
      const withKey = ' '.repeat(MASK_TEXT_MAX - HELD.length) + HELD;
      const m = sm.maskUncached(withKey, { plain: true });
      assert.notStrictEqual(m.text, UNCHECKED);
      assert.ok(!m.text.includes(HELD));
      assert.ok(m.fired.length > 0);   // split_secret here: the split-key copies find it before the known-value pass
    }
  });
}

/* The regexes, on one run four times the cap: the old {N,} forms threw there (measured at 8 MiB for the first two and
   16 MiB for the spaced one, at the top of the stack; deeper on the board's thread, sooner). */
const BIG = 4 * MASK_TEXT_MAX;
const SHAPES = [
  ['FRAGMENT_RUN', RE.FRAGMENT_RUN, /[A-Za-z0-9_+/=-]{12,}/g, () => 'A'.repeat(BIG)],
  ['CONSONANT_RUN', RE.CONSONANT_RUN, /[b-df-hj-np-tv-xz]{4,}/i, () => 'b'.repeat(BIG)],
  ['SPACED_RUN', RE.SPACED_RUN, /(?<!\S)(?:\S ){8,}\S(?!\S)/g, () => 'a '.repeat(BIG >> 1) + 'a'],
];
const firstMatch = (re, s) => { const r = new RegExp(re.source, re.flags.replace('g', '')); const m = r.exec(s); return m && [m.index, m[0].length]; };

for (const [name, now, old, make] of SHAPES) {
  test(`${name} matches a run of ${BIG / 1048576} MiB whole, without a RangeError`, () => {
    const s = make();
    assert.deepStrictEqual(firstMatch(now, s), [0, s.length]);
  });
  test(`control: ${name}'s old {N,} form throws on that same run, so the size above is one that matters`, () => {
    assert.throws(() => firstMatch(old, make()), RangeError);
  });
  test(`${name} finds exactly what its old {N,} form found, on short texts`, () => {
    const samples = ['', 'A', 'AAAAAAAAAAA', 'AAAAAAAAAAAA', 'x AAAAAAAAAAAAA y', 'Ab3d-Ef7h_Ij2k+Lm9n/Op=', 'bcd', 'bcdf', 'rhythms',
      'strengths', 'a b c d e f g h', 'a b c d e f g h i', ' s k - a n t - a p i ', 'I am a person', 'x  y z a b c d e f g h i j'];
    for (const t of samples) {
      const all = (re) => [...t.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))].map((m) => [m.index, m[0]]);
      assert.deepStrictEqual(all(now), all(old), JSON.stringify(t));
    }
  });
}

test.after(() => sm.setKnownSecrets([]));
