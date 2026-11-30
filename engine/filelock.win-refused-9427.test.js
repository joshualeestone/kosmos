'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9427: on Windows the lock's mkdir can be refused (EPERM, EACCES, EBUSY) while the previous holder's delete of
 * the same path is pending. It was answered "cannot access" at once, so a launch lost its token mint under contention.
 * Those refusals are waited out on win32, for a bounded unbroken run; every other error and platform answers at once.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-filelock-9427-'));
test.after(() => { require('../test-support/remove-tree').removeTree(SANDBOX); });
const { withFileLock, WIN_REFUSED_MS } = require('./filelock');

/* `plan(n)` names the error code of the nth mkdir of the lock (1-based), or null to let the real mkdir run. */
let seq = 0;
function locked(plan, opts) {
  const file = path.join(SANDBOX, `f${seq += 1}.json`);
  const real = fs.mkdirSync;
  let n = 0; let ran = 0;
  fs.mkdirSync = (p, ...rest) => {
    if (p !== file + '.lock') return real(p, ...rest);
    n += 1;
    const code = plan(n);
    if (!code) return real(p, ...rest);
    const e = new Error(`${code}: stubbed`); e.code = code; throw e;
  };
  const t0 = Date.now();
  try {
    const r = withFileLock(file, () => { ran += 1; return 'in'; }, Object.assign({ busy: 'BUSY', cannotAccess: 'NOACCESS', waitMs: 5000 }, opts));
    return { r, n, ran, ms: Date.now() - t0 };
  } finally { fs.mkdirSync = real; }
}

for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
  test(`win32: ${code} from the lock's mkdir is waited out, and the section runs once`, () => {
    const { r, n, ran } = locked((i) => (i <= 3 ? code : null), { platform: 'win32' });
    assert.deepEqual(r, { ok: true, value: 'in' });
    assert.equal(n, 4);
    assert.equal(ran, 1);
  });
}

test('CONTROL: off Windows the same refusal answers at once, with its code, and the section never runs', () => {
  for (const platform of ['darwin', 'linux']) {
    const { r, n, ran } = locked(() => 'EPERM', { platform });
    assert.deepEqual(r, { ok: false, because: 'NOACCESS', code: 'EPERM' });
    assert.equal(n, 1); assert.equal(ran, 0);
  }
});

test('win32: an error that is not one of the three answers at once', () => {
  const { r, n } = locked(() => 'ENOENT', { platform: 'win32' });
  assert.deepEqual(r, { ok: false, because: 'NOACCESS', code: 'ENOENT' });
  assert.equal(n, 1);
});

test('win32: a folder that always refuses is answered cannot-access after the bound, well before a long wait', () => {
  const { r, ran, ms } = locked(() => 'EPERM', { platform: 'win32', waitMs: 30000 });
  assert.deepEqual(r, { ok: false, because: 'NOACCESS', code: 'EPERM' });
  assert.equal(ran, 0);
  assert.ok(ms >= WIN_REFUSED_MS - 50, `answered after ${ms} ms, before the bound`);
  assert.ok(ms < 15000, `answered after ${ms} ms: the bound did not hold`);
});

test('win32: the caller\'s own wait still ends it, and waitMs 0 never retries', () => {
  assert.equal(locked(() => 'EPERM', { platform: 'win32', waitMs: 0 }).n, 1);
  // Counted in tries, not time: 100 ms of 20 ms pauses is about 6, the whole bound about 50, and a loaded machine only
  // makes it fewer.
  const { r, n } = locked(() => 'EPERM', { platform: 'win32', waitMs: 100 });
  assert.equal(r.code, 'EPERM');
  assert.ok(n >= 2 && n < 15, `a 100 ms wait made ${n} tries`);
});

test('win32: a lock held in between restarts the bound, and running out of time after one is busy, not cannot-access', () => {
  const { r } = locked((i) => (i === 1 ? 'EEXIST' : 'EPERM'), { platform: 'win32', waitMs: 300 });
  assert.deepEqual(r, { ok: false, because: 'BUSY' });
  // Refusals longer than the bound in total, never unbroken for it: still waited out.
  const stop = Date.now() + WIN_REFUSED_MS + 400;
  const long = locked((i) => (Date.now() > stop ? null : (i % 5 ? 'EPERM' : 'EEXIST')), { platform: 'win32', waitMs: 20000 });
  assert.deepEqual(long.r, { ok: true, value: 'in' });
});
