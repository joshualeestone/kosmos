'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)
// kosmos#12106: one root of 500,000 files made listRoots throw RangeError (out.files.push(...mine) passed every file as
// an argument), so the whole snapshot failed and that person got no backup. The walk runs on a fake fs here (one flat
// folder of small files), so the test costs seconds, not 500,000 real files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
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

test('kosmos#12106: a restore with no list of rooms still brings back every direct message (the list is refilled in place)', () => {
  // restoreworld.finishBoard keeps only the direct-message files of such a backup; this pins that each one survives the
  // in-place refill that replaced a spread into splice(). A small case: the size limit itself is proven above.
  const restoreworld = require('./restoreworld');
  const world = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pushspread-12106-'));
  const restoreDir = path.join(world, 'restored'), dataDir = path.join(world, 'Kosmos');
  fs.mkdirSync(dataDir, { recursive: true });
  const put = (rel, text) => { const p = path.join(restoreDir, 'board', ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  const direct = ['chats/direct..ann.json', 'chats/direct..bo.json', 'chats/direct..cy.json'];
  for (const rel of direct) put(rel, '{}');
  put('messages.jsonl', '{}\n');   // a room's posts: kept in the restore folder, since no room list came back
  const got = restoreworld.finishBoard(restoreDir, dataDir, null);
  assert.equal(got.restored, direct.length, JSON.stringify(got));
  for (const rel of direct) assert.ok(fs.existsSync(path.join(dataDir, ...rel.split('/'))), `${rel} was not restored`);
  assert.equal(fs.existsSync(path.join(dataDir, 'messages.jsonl')), false);
  assert.match(got.because, /no list of rooms/);
});
