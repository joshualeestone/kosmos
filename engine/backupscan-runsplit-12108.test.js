/**
 * kosmos#12108: binaryClean took a binary file's printable runs with match(/[\x20-\x7e\t]{8,}/g), which overflows
 * V8's regex stack on one run of 8 MiB or more, so a file with a NUL and one long line was refused as unchecked.
 * Runs are now matched as {8} then *, which gives the same runs without the overflow.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('./backupscan');
const sm = require('./secretmask');

const MIB = 1024 * 1024;
const line = (extra) => Buffer.concat([Buffer.from([0]), Buffer.from(`{"a":"${'word '.repeat((12 * MIB) / 5)}${extra}"}`)]);

// binaryClean is called directly: scanFile turns an exception into the same refusal as a credential, so only a
// direct call can tell "checked" from "threw".
test('#12108 a file with a NUL and one 12 MiB line is checked and clean, and stored', () => {
  const file = line('');
  assert.equal(bs.binaryClean(file), true);
  assert.equal(bs.scanFile('agents/a/min.json', file).action, 'store');
});

test('#12108 CONTROL: a key at the end of that 12 MiB line is found (not an exception), and refused', () => {
  const file = line('sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0');
  assert.equal(bs.binaryClean(file), false);
  assert.equal(bs.scanFile('agents/a/min.json', file).action, 'skip');
});

test('#12108 {8} then * gives the same runs as {8,} on mixed input', () => {
  const inputs = ['', '\x01', 'abcdefgh', '\x01abcdefgh', 'abcdefgh\x01', 'abcdefg',
    'ab\x01abcdefgh\x00\x00abcdefg\x02\tabcdefghij\nxyzxyzxyz\x7f12345678\x80'];
  for (const s of inputs) {
    for (const [a, b] of [[/[\x20-\x7e\t]{8,}/g, /[\x20-\x7e\t]{8}[\x20-\x7e\t]*/g], [/[\x20-\x7e\t\n]{8,}/g, /[\x20-\x7e\t\n]{8}[\x20-\x7e\t\n]*/g]]) {
      assert.deepEqual(s.match(b), s.match(a), JSON.stringify(s));
    }
  }
});

test('#12108 the masker does not overflow either: one 12 MiB key-character run, with a secret held, and a 12 MiB spaced line', () => {
  const run = Buffer.concat([Buffer.from([0]), Buffer.alloc(12 * MIB, 0x41)]);
  const spaced = Buffer.concat([Buffer.from([0]), Buffer.from('a '.repeat(6 * MIB))]);
  assert.equal(bs.binaryClean(spaced), true, "spaced letters ((?:\\S ){8,} overflowed)");
  sm.setKnownSecrets(['Dummyheld9Value7Xq2']);   // fragment search runs only while a secret is held
  try {
    assert.equal(bs.binaryClean(run), true, 'key-character run with a held secret (FRAGMENT_RUN {12,} overflowed)');
  } finally {
    sm.setKnownSecrets([]);
  }
});
