'use strict';
require('../test-support/tmpscope');   // this file's temp dirs are removed when it exits (#9104)

/**
 * kosmos#11106: a launch that hands off to the installed copy runs ensureAnchored again with the same engine. The
 * anchor's small files (engine-path, the boot shim, the sandbox roots file) are then left as they are: same bytes and
 * their old times. A run that does change one (an app that moved) still writes it (the control).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const anchor = require('./win32anchor');
const swap = require('./win32swap');

/* As engine/win32anchor.test.js does (#2603): ensureAnchored with platform win32 makes a backslash path, which on a
   Mac is one folder name relative to the cwd. Run from a temp cwd so it never lands in the worktree. */
const ORIG_CWD = process.cwd();
const LEAK_CWD = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-win32-cwd-11106-'));
process.chdir(LEAK_CWD);
test.after(() => {
  try { process.chdir(ORIG_CWD); } catch { /* the process is ending anyway */ }
  try { fs.rmSync(LEAK_CWD, { recursive: true, force: true }); } catch { /* best effort */ }
});

const HOME = 'C:\\Users\\jo';
const OLD = new Date('2020-01-02T03:04:05Z');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-anchor-11106-'));
  const src = path.join(dir, 'src-node.exe');
  fs.writeFileSync(src, 'stand-in', 'utf8');
  const env = { AGENT_WORKFORCE_DATA: dir };
  const runtime = anchor.anchorDir('win32', HOME, env);
  const files = [anchor.POINTER_NAME, anchor.BOOT_NAME, anchor.ROOTS_NAME].map((n) => path.join(runtime, n));
  const opts = (engineDir) => ({ platform: 'win32', home: HOME, env, node: src, engineDir });
  return { files, opts };
}

/* Bytes and modification time of each file, after every one was set back to an old time. */
function ageAndRead(files) {
  for (const f of files) fs.utimesSync(f, OLD, OLD);
  return files.map((f) => ({ f: path.basename(f), bytes: fs.readFileSync(f, 'utf8'), mtime: fs.statSync(f).mtimeMs }));
}

/* ensureAnchored, counting the atomic writes it makes and naming each. */
function anchoredCounting(o) {
  const real = swap.writeFileAtomic;
  const wrote = [];
  swap.writeFileAtomic = (at, body) => { wrote.push(path.basename(at)); return real(at, body); };
  try {
    const r = anchor.ensureAnchored(o);
    assert.equal(r.ok, true, r.because || '');
  } finally { swap.writeFileAtomic = real; }
  return wrote;
}

test('#11106: a second ensureAnchored with the same engine writes none of the anchor\'s small files, and keeps their times', () => {
  const { files, opts } = setup();
  const first = anchoredCounting(opts('C:\\K\\engine'));
  // Sanity, so the second run's empty list is about the skip and not about a path that never writes.
  for (const n of [anchor.POINTER_NAME, anchor.BOOT_NAME, anchor.ROOTS_NAME]) assert.ok(first.includes(n), `the first run did not write ${n}: ${first.join(',')}`);
  const before = ageAndRead(files);
  const second = anchoredCounting(opts('C:\\K\\engine'));
  assert.deepEqual(second.filter((n) => [anchor.POINTER_NAME, anchor.BOOT_NAME, anchor.ROOTS_NAME].includes(n)), [], 'rewrote unchanged files: ' + second.join(','));
  assert.deepEqual(files.map((f) => ({ f: path.basename(f), bytes: fs.readFileSync(f, 'utf8'), mtime: fs.statSync(f).mtimeMs })), before);
});

test('#11106 control: an engine that moved rewrites the pointer, and only the pointer', () => {
  const { files, opts } = setup();
  anchoredCounting(opts('C:\\K\\engine'));
  const before = ageAndRead(files);
  const wrote = anchoredCounting(opts('C:\\Kosmos2\\engine'));
  assert.deepEqual(wrote.filter((n) => [anchor.POINTER_NAME, anchor.BOOT_NAME, anchor.ROOTS_NAME].includes(n)), [anchor.POINTER_NAME]);
  assert.equal(fs.readFileSync(files[0], 'utf8'), 'C:\\Kosmos2\\engine');
  assert.notEqual(fs.statSync(files[0]).mtimeMs, before[0].mtime, 'the moved pointer kept its old time');
  assert.equal(fs.statSync(files[1]).mtimeMs, before[1].mtime, 'the unchanged shim was rewritten');
  assert.equal(fs.statSync(files[2]).mtimeMs, before[2].mtime, 'the unchanged roots file was rewritten');
});

test('#11106: a pointer whose bytes differ only by a trailing newline is rewritten (any difference is written)', () => {
  const { files, opts } = setup();
  anchoredCounting(opts('C:\\K\\engine'));
  fs.writeFileSync(files[0], 'C:\\K\\engine\n', 'utf8');
  const wrote = anchoredCounting(opts('C:\\K\\engine'));
  assert.ok(wrote.includes(anchor.POINTER_NAME), wrote.join(','));
  assert.equal(fs.readFileSync(files[0], 'utf8'), 'C:\\K\\engine');
});
