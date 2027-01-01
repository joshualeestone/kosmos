/**
 * kosmos#12108: binaryClean took a binary file's printable runs with match(/[\x20-\x7e\t]{8,}/g), which overflows
 * V8's regex stack on one run of 8 MiB or more (the file was refused by an exception, at a length that depends on V8).
 * Runs are now matched as {8} followed by *, and a raw printable run longer than 4 MiB throws RUN_TOO_LONG before
 * mask() sees it, which every caller reports as not checked, as it did the overflow.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('./backupscan');

const MIB = 1024 * 1024;
const text = (len) => Buffer.from('word '.repeat(Math.ceil(len / 5)).slice(0, len));
const run = (len) => Buffer.concat([Buffer.from([0]), text(len)]);
const TOO_LONG = { code: 'RUN_TOO_LONG' };
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.alloc(16)]);

// binaryClean is called directly: scanFile turns an exception into a refusal, so only a direct call shows which.
test('#12108 one 9 MiB run throws RUN_TOO_LONG (not a regex overflow), and scanFile reports it as not checked', () => {
  assert.throws(() => bs.binaryClean(run(9 * MIB)), TOO_LONG);
  assert.deepEqual(bs.scanFile('agents/a/min.bin', run(9 * MIB)), { action: 'skip', why: 'could not be checked' });
});

test('#12108 a clean run of exactly 4 MiB is checked and stored; one byte longer throws', () => {
  assert.equal(bs.binaryClean(run(4 * MIB)), true);
  assert.throws(() => bs.binaryClean(run(4 * MIB + 1)), TOO_LONG);
});

test('#12108 the joined view is not capped: 3 MiB + lone byte + 3 MiB joins into one 6 MiB run, checked as on main', () => {
  const half = text(3 * MIB);
  assert.equal(bs.binaryClean(Buffer.concat([Buffer.from([0]), half, Buffer.from([1]), half])), true);
});

test('#12108 6 MiB of short lines after a NUL is checked and stored, as on main', () => {
  const lines = Buffer.from(('word '.repeat(15) + 'end\n').repeat(Math.ceil((6 * MIB) / 79)));
  assert.equal(bs.binaryClean(Buffer.concat([Buffer.from([0]), lines])), true);
});

test('#12108 the cap applies to the plain runs view alone (a media file, where the joined view does not run)', () => {
  assert.throws(() => bs.binaryClean(Buffer.concat([WAV, Buffer.from([0x80, 0x80]), text(4 * MIB + 1)])), TOO_LONG);
  assert.equal(bs.binaryClean(Buffer.concat([WAV, Buffer.from([0x80, 0x80]), text(4 * MIB)])), true, 'CONTROL: exactly 4 MiB');
});

// The minimum run length, through the product code: a known key cut into 8-character pieces by two-byte gaps (never
// lone, so never joined) is found only because each 8-character run is kept; 7-character pieces are not (control).
const KEY = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
const cut = (n) => KEY.match(new RegExp(`.{1,${n}}`, 'g'));
const gapped = (parts) => Buffer.concat(parts.flatMap((p, i) => (i ? [Buffer.from([1, 1]), p] : [p])));
test('#12108 runs of exactly 8 are kept by the plain runs view (a media file, where the joined view does not run)', () => {
  const at = (n) => Buffer.concat([WAV, Buffer.from([0, 0]), gapped(cut(n).map((p) => Buffer.from(p))), Buffer.from([0, 0])]);
  assert.equal(bs.binaryClean(at(8)), false, '8-character pieces found, not a throw');
  assert.equal(bs.scanFile('agents/a/k.wav', at(8)).action, 'skip', '8-character pieces');
  assert.equal(bs.scanFile('agents/a/k.wav', at(7)).action, 'store', 'CONTROL: 7-character pieces are below the minimum');
});

test('#12108 runs of exactly 8 are kept by the joined view (4 + lone byte + 4, which only it assembles)', () => {
  const lone = (n) => cut(n).map((p) => (p.length > n / 2 ? Buffer.concat([Buffer.from(p.slice(0, Math.floor(n / 2))), Buffer.from([1]), Buffer.from(p.slice(Math.floor(n / 2)))]) : Buffer.from(p)));
  const at = (n) => Buffer.concat([Buffer.from([0, 0]), gapped(lone(n)), Buffer.from([0, 0])]);
  assert.equal(bs.binaryClean(at(8)), false, 'found, not a throw');
  assert.equal(bs.scanFile('agents/a/k.bin', at(8)).action, 'skip');
  assert.equal(bs.scanFile('agents/a/k.bin', at(7)).action, 'store', 'CONTROL: 3 + lone byte + 4 is below the minimum');
});
