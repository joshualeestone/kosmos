'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup slice c2b: a skip decided by the content's own shape carries a verdict, so only it may be cached
// as SKIPPED; a refusal that could be transient (the catch-all) never carries one (plan review c2b 4 W1, 15 W1, 17 W1).
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('./backupscan');

test('compressed content is skipped with the compressed verdict', () => {
  const gz = Buffer.from('1f8b0800000000000003', 'hex');
  const d = bs.scanFile('Files/data.bin', gz);
  assert.equal(d.action, 'skip');
  assert.equal(d.why, 'compressed content (cannot be scanned)');
  assert.equal(d.verdict, 'compressed');
});

test('the catch-all answer carries no verdict (reached past pathDecision by a Buffer whose subarray throws)', () => {
  const b = Buffer.from('hello world');
  b.subarray = () => { throw new Error('a read that failed part way'); };
  const d = bs.scanFile('notes/a.txt', b);
  assert.deepEqual(d, { action: 'skip', why: 'could not be checked' });
  assert.equal('verdict' in d, false);
});

test('CONTROL: the same text with a working Buffer is stored, so the case above reached the catch and not another skip', () => {
  const d = bs.scanFile('notes/a.txt', Buffer.from('hello world'));
  assert.equal(d.action, 'store');
  assert.equal('verdict' in d, false);
});

test('an unusable path is refused before any scan, with no verdict (it never reaches the catch-all)', () => {
  const d = bs.scanFile(5, Buffer.from('hello world'));
  assert.equal(d.why, 'unusable path');
  assert.equal('verdict' in d, false);
});
