'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#12106: one root of 500,000 files made listRoots throw RangeError (out.files.push(...mine) passed every file as
// an argument), so the whole snapshot failed and that person got no backup. The walk runs on a fake fs here (one flat
// folder of small files), so the test costs seconds, not 500,000 real files.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const snap = require('./backupsnapshot');

const ROOT = path.resolve('/fake/root-12106');
const isRoot = (p) => path.resolve(p) === ROOT;   // the walker joins paths, which gives backslashes on Windows
const N = snap.MAX_FILES;   // the most one snapshot lists: the case a person can actually reach

function flatFolder(n) {
  const names = Array.from({ length: n }, (_, i) => `f${String(i).padStart(7, '0')}.txt`);
  const st = (dir) => ({ dev: 1n, ino: dir ? 1n : 2n, size: 10n, nlink: 1n, mtimeNs: 1n, ctimeNs: 1n,
    isDirectory: () => dir, isFile: () => !dir, isSymbolicLink: () => false });
  return {
    realpathSync: (p) => path.resolve(p),
    statSync: (p) => st(isRoot(p)),
    lstatSync: (p) => st(isRoot(p)),
    readdirSync: (p) => { if (!isRoot(p)) throw new Error('not a folder in this fake'); return names.slice(); },
  };
}

test('kosmos#12106: the spread form this replaced throws on a listing this size (the control)', () => {
  // If this stops throwing, the test below no longer proves anything about the old failure on this runtime.
  assert.throws(() => [].push(...new Array(N).fill(0)), RangeError);
});

test('kosmos#12106: one root of MAX_FILES files lists in full instead of throwing', async () => {
  const listed = await snap.listRoots([{ name: 'big', path: ROOT }], flatFolder(N));
  assert.equal(typeof listed, 'object', `listRoots refused: ${listed}`);
  assert.equal(listed.files.length, N);
  assert.equal(listed.over, false);
  // First and last in sorted order, each under the root's name: every file arrived, in order.
  assert.equal(listed.files[0].path, 'big/f0000000.txt');
  assert.equal(listed.files[N - 1].path, `big/f${String(N - 1).padStart(7, '0')}.txt`);
});
