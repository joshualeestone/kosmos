'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#9276: the descriptor counter the attachment tests use, on both of its paths, on every host.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fdsOn, PROBE_MAX } = require('./test-support/fds-on');

for (const [label, opts] of [['the host path (/dev/fd where it exists)', undefined], ['the probe path (what Windows uses)', { probe: true }]]) {
  test(`kosmos#9276: ${label} counts each descriptor open on a file, and none once they close`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fds-on-9276-'));
    const file = path.join(dir, 'held.bin');
    const other = path.join(dir, 'other.bin');
    fs.writeFileSync(file, 'x');
    fs.writeFileSync(other, 'y');
    assert.equal(fdsOn(file, opts), 0, 'CONTROL: nothing holds the file yet');
    const a = fs.openSync(file, 'r');
    const b = fs.openSync(file, 'r');
    const c = fs.openSync(other, 'r');
    try {
      assert.ok(a < PROBE_MAX && b < PROBE_MAX, 'the descriptors are inside the probed range, so a 0 below is a real 0');
      assert.equal(fdsOn(file, opts), 2, 'two descriptors on the file are seen');
      assert.equal(fdsOn(other, opts), 1, 'a descriptor on another file is not counted for this one');
      fs.closeSync(a);
      assert.equal(fdsOn(file, opts), 1, 'a closed descriptor stops counting');
    } finally {
      for (const fd of [b, c]) { try { fs.closeSync(fd); } catch { /* closed */ } }
    }
    assert.equal(fdsOn(file, opts), 0, 'none once every descriptor is closed');
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

test('kosmos#9276: a renamed file is still matched by device and inode, so a rename cannot hide a held descriptor', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fds-on-9276-'));
  const file = path.join(dir, 'a.bin');
  fs.writeFileSync(file, 'x');
  const fd = fs.openSync(file, 'r');
  const moved = path.join(dir, 'b.bin');
  try {
    let renamed = true;
    try { fs.renameSync(file, moved); } catch { renamed = false; }   // Windows may refuse a rename of a file held open
    const now = renamed ? moved : file;
    assert.equal(fdsOn(now, { probe: true }), 1);
    assert.equal(fdsOn(now), 1);
  } finally { fs.closeSync(fd); }
  fs.rmSync(dir, { recursive: true, force: true });
});
