'use strict';
require('../test-support/tmpscope');
/* kosmos#10787: the backup's random-run rule (long_token) read ordinary text as keys: a URL with a commit id, a path of
   words, a slug of words and dates. mask(text, { plain: true }) teaches it those shapes; every named key rule still runs,
   and callers that pass nothing keep the old rule. Made-up values only. */
const test = require('node:test');
const assert = require('node:assert');
const { mask } = require('./secretmask');
const bs = require('./backupscan');

const kinds = (t, o) => mask(t, o).fired.map((f) => f.kind);
const PLAIN = { plain: true };

// Shapes like those the random-run rule refused in the real files measured on kosmos#10780; every name is made up.
const PLAIN_SHAPES = [
  'https://www.example.org/magazine/archive/1945/07/as-we-may-think/303881/',
  'https://github.com/GardenTools/garden-tools-contracts/tree/f6fea85717b1a09300c7a783554696a0d6f3df12',
  'https://github.com/GardenTools/garden-tools-contracts/commit/109778c17c7020618ea4e035efb9f0f9b82d43ca',
  'https://example.com/2026/06/17/garden-club-closes-38m-funding-round-help-companies-automate-repetitive-work/',
  'r03-testing-and-fuzzing-opportunities-phase-1',
  'poor-documentation-in-safeerc20-phase-1',
  'scenario-12-warehouse-restock-20261102T0930-run3',
  'ride-PCH-500mi-day2-notes-20260614T0800',
];

test('#10787: URLs and slugs of words, dates and commit ids are not keys under { plain: true } (CONTROL: the old rule reads each as one)', () => {
  for (const t of PLAIN_SHAPES) {
    assert.deepEqual(kinds(t, PLAIN), [], t);
    assert.ok(kinds(t).includes('long_token'), 'CONTROL, old rule: ' + t);
  }
});

const RANDOM40 = 'wJalrXUtnF' + 'EMI/K7MDENG/bPxRfiCYzq3Lk8mPtW';
const KEYS = [
  RANDOM40,
  'JSESSIONID=' + 'kFRoc6NAOXxNkXbpG8cRbd7Y0' + 'rpj3tdbPg_Hp5_J.2_2',
  'site-verification=' + 'U0enKQS8U-jDwnxDP2Oqi_' + 'vYU3on5ycqeiiQcgXi5cA',
  'https://github.com/someone/project/tree/' + 'aZ9kQ2mX7pL4wR8t' + 'Y1uI6oP3sD5fG0hJ',   // not hex: no commit id
  'https://example.com/share/' + 'Qm9vay1ib29rLW5vdC1h' + 'LWtleS1qdXN0LWEtdGVzdA9x',
];

test('#10787: a key is still a key under { plain: true }, after a URL path or alone', () => {
  for (const t of KEYS) assert.ok(kinds(t, PLAIN).includes('long_token'), t);
});

test('#10787: the named key rules run first and are not taught anything (a token inside a plain-looking URL)', () => {
  const gh = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
  const k = kinds('https://github.com/someone/project/tree/' + gh, PLAIN);
  assert.ok(k.length && !k.every((x) => x === 'long_token'), JSON.stringify(k));
});

test('#10787: the two rules are cached apart, in either order', () => {
  const t = PLAIN_SHAPES[1] + ' and more words';
  assert.deepEqual(kinds(t, PLAIN), []);
  assert.ok(kinds(t).includes('long_token'), 'the old rule after the plain one');
  const u = PLAIN_SHAPES[0] + ' then more';
  assert.ok(kinds(u).includes('long_token'));
  assert.deepEqual(kinds(u, PLAIN), [], 'the plain rule after the old one');
});

test('#10787: the backup takes a text file with a citation URL, and still refuses one with a key (CONTROL)', () => {
  const ok = Buffer.from('See the notes at ' + PLAIN_SHAPES[1] + ' for the full history.\n');
  const r = bs.scanFile('Files/notes.txt', ok);
  assert.equal(r.action, 'store', JSON.stringify(r));
  assert.ok(r.data.equals(ok), 'stored as it is');
  const bad = bs.scanFile('Files/notes.txt', Buffer.from('aws secret ' + RANDOM40 + '\n'));
  assert.ok(bad.action !== 'store' || !bad.data.includes(Buffer.from(RANDOM40)), 'the key is not stored');
});

test('#10787: each limit of the plain shapes holds on a run the old rule reads as a key', () => {
  const still = (t, why) => { assert.ok(kinds(t).includes('long_token'), 'CONTROL, old rule: ' + t); assert.ok(kinds(t, PLAIN).includes('long_token'), why + ': ' + t); };
  still('docs/notes/f6fea85717b1a09300c7a783554696a0d6f3df12', 'hex is a commit id only right after tree, commit, commits or blob');
  still('garden/notes/a7/b3/c9/d2/e4/f6/g8/h1/k5', 'more than 8 digits');
  still('garden/ab/cd/a7/b3/ef/gh/c9/d2/ij/kl', 'one word is not enough');
  still('xkz/prt/garden/notes/a7/b3/c9/d2', 'three letters with no vowel are not a word');
});

test('#10787 attack: shapes that carry a key in pieces the plain rule allows still read as keys (CONTROL: the old rule reads each as one)', () => {
  const HEX = '9f3c2a7be41d08c6f5a3e2d17b90c4e8a6f2d153';
  for (const t of [
    'Garden/Tools/QXZKP/WMRTV/BNHJK/LPQRS/7xq/3mz',                        // acronyms: at most 2, fewer than the words
    'Backup/Token/20261211T063712Z/19991231T235959Z/20380119T031407Z',     // one date is free, the rest count their digits
    'Garden/Tools/xq/7bk/zp/9mt/qv/4hx/wr/2ky/jn',                          // short pieces and units are marks
    `commit/${HEX}/commit/3e7a91c0d4b25f68e1a0c9d7b3f25e4a8c61d0b9`,       // one commit id per run
    `tree/main/commit/${HEX}`,                                             // tree and commit are not words
    // one limit each: 3 marks with 4 words; 2 marks with 2 words; acronyms counted as marks; a second commit id
    'Garden/Tools/Lake/Hill/7bk/9mt/4hx',
    'Gardenparty/Toolshedding/7xq/3mz',
    'Garden/Tools/Lake/Hill/QXZKP/WMRTV/7xq/3mz',
    `someone/project/commit/${HEX}/commit/3e7a91c0d4b25f68e1a0c9d7b3f25e4a8c61d0b9`,
  ]) {
    assert.ok(kinds(t).includes('long_token'), 'CONTROL, old rule: ' + t);
    assert.ok(kinds(t, PLAIN).includes('long_token'), t);
  }
  assert.deepEqual(kinds(`someone/project/commit/${HEX}`, PLAIN), [], 'CONTROL: one commit id after two words is plain');
});
