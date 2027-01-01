/**
 * kosmos#12108: binaryClean took a binary file's printable runs with match(/[\x20-\x7e\t]{8,}/g), which overflows
 * the regex stack on one run of 8 MiB or more, so a file with a NUL and one long line was refused as unchecked.
 * Runs are now taken with split and a length filter.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('./backupscan');

const MIB = 1024 * 1024;

test('#12108 a file with a NUL and one 8 MiB line is stored, not refused as unchecked', () => {
  const file = Buffer.concat([Buffer.from([0]), Buffer.from(`{"a":"${'word '.repeat((8 * MIB) / 5)}"}`)]);
  const r = bs.scanFile('agents/a/min.json', file);
  assert.equal(r.action, 'store', r.why || '');
});

test('#12108 CONTROL: a key at the end of that 8 MiB line is still refused', () => {
  const key = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
  const file = Buffer.concat([Buffer.from([0]), Buffer.from(`{"a":"${'word '.repeat((8 * MIB) / 5)}${key}"}`)]);
  assert.equal(bs.scanFile('agents/a/min.json', file).action, 'skip');
});

test('#12108 split and filter give the same runs as the match form on mixed input', () => {
  const s = 'ab\x01abcdefgh\x00\x00abcdefg\x02\tabcdefghij\nxyzxyzxyz\x7f12345678\x80';
  const viaMatch = (s.match(/[\x20-\x7e\t]{8,}/g) || []).join('\n');
  const viaSplit = s.split(/[^\x20-\x7e\t]+/).filter((r) => r.length >= 8).join('\n');
  assert.equal(viaSplit, viaMatch);
  assert.equal(viaMatch, 'abcdefgh\n\tabcdefghij\nxyzxyzxyz\n12345678');
});
