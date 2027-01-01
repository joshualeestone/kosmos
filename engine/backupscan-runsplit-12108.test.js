/**
 * kosmos#12108: binaryClean took a binary file's printable runs with match(/[\x20-\x7e\t]{8,}/g), which overflows
 * V8's regex stack on one run of 8 MiB or more, so a file with a NUL and one long line was refused as unchecked.
 * Runs are now matched as {8} followed by *, which gives the same runs without the overflow.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('./backupscan');
const sm = require('./secretmask');

const MIB = 1024 * 1024;
const line = (extra) => Buffer.concat([Buffer.from([0]), Buffer.from(`{"a":"${'word '.repeat((9 * MIB) / 5)}${extra}"}`)]);

// binaryClean is called directly: scanFile turns an exception into the same refusal as a credential, so only a
// direct call can tell "checked" from "threw".
test('#12108 a file with a NUL and one 9 MiB line is checked and clean, and stored', () => {
  const file = line('');
  assert.equal(bs.binaryClean(file), true);
  assert.equal(bs.scanFile('agents/a/min.json', file).action, 'store');
});

test('#12108 CONTROL: a key at the end of that 9 MiB line is found (not an exception), and refused', () => {
  const file = line('sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0');
  assert.equal(bs.binaryClean(file), false);
  assert.equal(bs.scanFile('agents/a/min.json', file).action, 'skip');
});

// The minimum run length, through the product code: a known key cut into 8-character pieces by two-byte gaps (never
// lone, so never joined) is found only because each 8-character run is kept; 7-character pieces are not (control).
const KEY = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
const cut = (n) => KEY.match(new RegExp(`.{1,${n}}`, 'g'));
const gapped = (parts) => Buffer.concat(parts.flatMap((p, i) => (i ? [Buffer.from([1, 1]), p] : [p])));
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.alloc(16)]);

test('#12108 runs of exactly 8 are kept by the plain runs view (a media file, where the joined view does not run)', () => {
  const at = (n) => Buffer.concat([WAV, Buffer.from([0, 0]), gapped(cut(n).map((p) => Buffer.from(p))), Buffer.from([0, 0])]);
  assert.equal(bs.binaryClean(at(8)), false, '8-character pieces found, not a throw');
  assert.equal(bs.scanFile('agents/a/k.wav', at(8)).action, 'skip', '8-character pieces');
  assert.equal(bs.scanFile('agents/a/k.wav', at(7)).action, 'store', 'CONTROL: 7-character pieces are below the minimum');
});

test('#12108 runs of exactly 8 are kept by the joined view (4 + lone byte + 4, which only it assembles)', () => {
  const lone = (n) => cut(n).map((p) => (p.length > n / 2 ? Buffer.concat([Buffer.from(p.slice(0, n / 2)), Buffer.from([1]), Buffer.from(p.slice(n / 2))]) : Buffer.from(p)));
  const f = Buffer.concat([Buffer.from([0, 0]), gapped(lone(8)), Buffer.from([0, 0])]);
  assert.equal(bs.binaryClean(f), false, 'found, not a throw');
  assert.equal(bs.scanFile('agents/a/k.bin', f).action, 'skip');
});

test('#12108 the 9 MiB line is also checked while the board holds a secret (the fragment search runs then)', () => {
  sm.setKnownSecrets(['Dummyheld9Value7Xq2']);
  try {
    assert.ok(sm.knownSecretCount() > 0, 'precondition: the secret is held');
    assert.equal(bs.binaryClean(line('')), true);
  } finally {
    sm.setKnownSecrets([]);
  }
});
