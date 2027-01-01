/**
 * kosmos#12118: mask() refuses a text over MASK_TEXT_MAX (kosmos#12112), and binaryClean handed it each view of a
 * binary whole, so a binary whose printable runs came to more than 8 MiB was left out of the backup as not checked.
 * Each view is now masked in parts (maskBatches): whole runs where it can, each part after the first starting with
 * the text before it back to 64 KiB of non-whitespace (the carry is at most half a part), so a find that spans at most
 * 64 KiB of non-whitespace and at most half a part in length is not cut in two. Longer spreads are a stated trade-off
 * (.claude/plans/maskbatch-12118.md). A binary with any view over 16 MiB is refused as not checked before masking.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('./backupscan');
const sm = require('./secretmask');

const MiB = 1024 * 1024;
// One binary: n MiB of ordinary lines, each MiB after a NUL (PigeonPete's shape in secretmask-bounded-12112.test.js).
const line = Buffer.from('the quick brown fox jumps over a lazy dog.\n'.repeat(Math.ceil(MiB / 43)).slice(0, MiB), 'latin1');
const binaryOf = (n, tail = Buffer.alloc(0)) => {
  const parts = [];
  for (let i = 0; i < n; i++) parts.push(Buffer.from([0]), line);
  parts.push(tail);
  return Buffer.concat(parts);
};

test('maskBatches: a text within the limit is one part, unchanged', () => {
  assert.deepEqual(bs.maskBatches('short\ntext', 100, 10), ['short\ntext']);
  assert.deepEqual(bs.maskBatches('x'.repeat(100), 100, 10), ['x'.repeat(100)]);
});

test('maskBatches: every part is within the limit, together they hold every character, and every stretch of up to the overlap is whole in some part', () => {
  // Lines of many lengths, one longer than a part (a joined view is not capped), so both cut paths run.
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const lines = [];
  for (let i = 0; i < 400; i++) lines.push(String.fromCharCode(97 + (i % 26)).repeat(8 + rnd(120)));
  lines.splice(200, 0, 'L'.repeat(2500));
  const s = lines.join('\n');
  const MAX = 1000, OVER = 150;
  const parts = bs.maskBatches(s, MAX, OVER);
  assert.ok(parts.length > s.length / MAX);
  for (const p of parts) assert.ok(p.length <= MAX, `part of ${p.length}`);
  for (let at = 0; at + OVER <= s.length; at += 1) {
    const w = s.slice(at, at + OVER);
    assert.ok(parts.some((p) => p.includes(w)), `window at ${at}`);
  }
  assert.ok(parts.some((p) => p.endsWith(s.slice(-OVER))));
});

test('maskBatches: on text that is nearly all blanks the carry stops at half a part, so parts stay within the limit and move forward', () => {
  // Spaces are printable, so a binary padded with them has long runs of them; the carry would reach back through all
  // of them for its non-whitespace characters without the half-part limit.
  const MAX = 1000, OVER = 150;
  const s = `${' '.repeat(5000)}abc${' '.repeat(5000)}def\n${' '.repeat(3000)}`;
  const parts = bs.maskBatches(s, MAX, OVER);
  for (const p of parts) assert.ok(p.length <= MAX, `part of ${p.length}`);
  assert.ok(parts.length <= Math.ceil((2 * s.length) / MAX) + 1, `${parts.length} parts`);
  assert.ok(parts[parts.length - 1].endsWith(s.slice(-50)));
});

test('maskBatches: a part ends after a line break where one is in reach, so runs stay whole', () => {
  const s = Array.from({ length: 50 }, (_, i) => `run${String(i).padStart(2, '0')}xxxxxxxx`).join('\n');
  const parts = bs.maskBatches(s, 100, 20);
  for (const p of parts.slice(0, -1)) assert.ok(p.endsWith('\n'), JSON.stringify(p.slice(-20)));
});

// A held value split across two runs at a part's end is found because the next part carries the first half
// (secretmask joins a held value across a line break). Each half alone finds nothing (checked), and each is under the
// fragment search's 12 characters, so only the joined value can fire. Small parts keep mask() fast.
const HELD = 'Qw8eRt2yUi4oPa6sDf3g';
const HALF1 = HELD.slice(0, 10);
const HALF2 = HELD.slice(10);
// A whole key for the last-part test: one secretmask finds on its own, with nothing held.
const GHP = 'ghp_Zq8vLm3pRt6wXy9kHb2nWc4dTf7gJs5hQe1rUy';
test('a held value split across two runs at a part boundary is found; with no overlap it is not (control)', () => {
  sm.setKnownSecrets([HELD]);
  const MAX = 4096;
  const filler = [];
  for (let len = 0; len < MAX - HALF1.length - 1 - 60;) { const l = 'plain words in a line'; filler.push(l); len += l.length + 1; }
  let head = filler.join('\n') + '\n';
  head += 'x'.repeat(MAX - head.length - HALF1.length - 2) + '\n';
  const s = `${head}${HALF1}\n${HALF2}\nmore plain words after it\n`;
  assert.equal(s.indexOf(HALF1) + HALF1.length + 1, MAX);   // the first part ends right after the first half
  const fires = (parts) => parts.some((p) => sm.mask(p, { plain: true }).fired.length > 0);
  assert.equal(fires([HALF1]), false);
  assert.equal(fires([HALF2]), false);
  assert.equal(fires([s.slice(0, MAX), s.slice(MAX)]), false);          // cut with nothing carried: missed
  assert.equal(fires(bs.maskBatches(s, MAX, 1024)), true);              // carried: found
  assert.equal(fires([s]), true);                                       // as one text (main before #12112): found
});

test('a binary with 9 MiB of printable runs is checked and stored (before this change: not checked)', () => {
  sm.setKnownSecrets([]);
  const cached = sm.fragmentIndexStats().maskCacheEntries;
  assert.equal(bs.binaryClean(binaryOf(9)), true);
  // The parts of a split view go uncached (kosmos#11911): the short last part would otherwise take a cache slot.
  assert.equal(sm.fragmentIndexStats().maskCacheEntries, cached);
  assert.equal(bs.scanFile('notes/data.bin', binaryOf(9)).action, 'store');
});

test('a held value split around a blank stretch longer than the overlap is still found (carry counted without whitespace)', () => {
  sm.setKnownSecrets([HELD]);
  const MAX = 8192, OVER = 1024;
  const gap = `${' '.repeat(99)}\n`.repeat(30);          // 3,000 characters of blank lines: more than OVER, under MAX / 2
  let head = 'plain words in a line\n'.repeat(Math.floor((MAX - 1500) / 22));
  const s = `${head}${HALF1}\n${gap}${HALF2}\nmore plain words after it\n`;
  const a = s.indexOf(HALF1), b = s.indexOf(HALF2);
  assert.ok(a < MAX && b > MAX, 'the first part ends inside the gap');
  const fires = (parts) => parts.some((p) => sm.mask(p, { plain: true }).fired.length > 0);
  assert.equal(fires([s]), true);                                        // as one text: found
  const cut = s.lastIndexOf('\n', MAX - 1) + 1;
  assert.equal(fires([s.slice(0, cut), s.slice(cut - OVER)]), false);   // control: 1,024 characters carried, missed
  assert.equal(fires(bs.maskBatches(s, MAX, OVER)), true);              // counted without whitespace: found
});

test('through binaryClean: a held value split across the first 8 MiB part boundary of a binary is found', () => {
  sm.setKnownSecrets([HELD]);
  // Lines of 42 characters after one NUL; every view keeps them as runs joined by line breaks, so a view's text is
  // the lines themselves. The halves are split by two control bytes, which no view deletes (the joined views delete
  // only a LONE byte, the NUL-removed view only NULs), so only a part that holds both halves can find the value.
  const MAX = sm.MASK_TEXT_MAX;
  const l = 'the quick brown fox jumps over a lazy dog.\n';
  const lines = Math.floor((MAX - HALF1.length - 1) / l.length);
  let head = l.repeat(lines);
  head += 'x'.repeat(MAX - head.length - HALF1.length - 2) + '\n';   // the first part ends right after HALF1's line break
  const file = Buffer.from(`\0${head}${HALF1}\x01\x01${HALF2}\n${l.repeat(MiB / l.length)}`, 'latin1');
  assert.equal(bs.binaryClean(file), false);
  // control: the same file with the halves apart is stored, so the find above is the joined value
  const apart = Buffer.from(`\0${head}${HALF1}\n${l}${l}\x01\x01${HALF2}\n${l.repeat(MiB / l.length)}`, 'latin1');
  assert.equal(bs.binaryClean(apart), true);
});

test('a key in the last part of a 9 MiB binary is found, and the file is not stored', () => {
  sm.setKnownSecrets([]);
  const file = binaryOf(9, Buffer.from(`\0token ${GHP} end\n`, 'latin1'));
  assert.equal(bs.binaryClean(file), false);
  assert.equal(bs.scanFile('notes/data.bin', file).action, 'skip');
});

// The cap on one view's text: a longer view throws TEXT_TOO_LONG before any masking (a long synchronous scan on the
// board's thread), which scanFile reports as not checked. The 9 MiB tests above are the stored side of it.
test('a binary with more than 16 MiB of printable runs throws TEXT_TOO_LONG, and scanFile reports it as not checked', () => {
  sm.setKnownSecrets([]);
  const file = binaryOf(17);
  assert.throws(() => bs.binaryClean(file), { code: 'TEXT_TOO_LONG' });
  assert.deepEqual(bs.scanFile('notes/data.bin', file), { action: 'skip', why: 'could not be checked' });
});

test('a view of exactly 16 MiB plus one character throws (the 9 MiB store tests show the cap is per view, not a sum)', () => {
  sm.setKnownSecrets([]);
  // One NUL, then lines of 42 characters and their line breaks up to exactly MAX_VIEW + 1 characters of view text.
  const l = 'the quick brown fox jumps over a lazy dog.\n';
  const want = 2 * sm.MASK_TEXT_MAX + 1;
  let body = l.repeat(Math.floor(want / l.length));
  body += 'y'.repeat(want - body.length);
  assert.throws(() => bs.binaryClean(Buffer.from(`\0${body}`, 'latin1')), { code: 'TEXT_TOO_LONG' });
});

test('every view is measured before any is masked: a joined view over the cap refuses at once, though the runs views are under it', () => {
  sm.setKnownSecrets([HELD]);   // a held value makes masking slow enough to see (about a second a MiB)
  // About 12 MiB of lines (the runs views: seconds to mask), then 7-letter words each after ONE control byte, which the
  // runs views drop (under 8) and the joined views glue into one run, taking them well over 16 MiB.
  const lines = 'the quick brown fox jumps over a lazy dog.\n'.repeat(Math.floor((12 * MiB) / 43));
  const file = Buffer.concat([Buffer.from(`\0${lines}`, 'latin1'), Buffer.from('abcdefg\x01'.repeat((12 * MiB) / 8), 'latin1')]);
  const t = Date.now();
  assert.throws(() => bs.binaryClean(file), { code: 'TEXT_TOO_LONG' });
  assert.ok(Date.now() - t < 4500, `thrown before masking (${Date.now() - t} ms)`);
});

test('maskBatches refuses a limit that is not more than twice the overlap (the half-part limit would cut the overlap short)', () => {
  assert.throws(() => bs.maskBatches('x\n'.repeat(100), 20, 10), RangeError);
});

test.after(() => sm.setKnownSecrets([]));
