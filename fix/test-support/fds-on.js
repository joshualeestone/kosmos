'use strict';
/**
 * kosmos#9276: how many of this process's descriptors are open on `file`, on every host.
 *
 * The attachment tests check that the board closes a file it streams (a download, preview or ranged read that fails,
 * stalls or is abandoned must not leave it open; on Windows a held handle also stops the file being replaced). They
 * counted descriptors by listing /dev/fd, which Windows does not have, so there the counts were skipped.
 *
 * Node hands out small integer descriptors on Windows too (libuv maps each to a CRT descriptor), and fstatSync on one
 * reports the volume serial and the file index, as dev and ino. So where /dev/fd cannot be listed, the descriptor
 * numbers are probed instead: 0 up to PROBE_MAX, each fstat'ed, a closed one throwing and counting nothing. A file is
 * matched by device and inode (as bigints, so a large Windows file index is exact), so a rename cannot hide one.
 *
 * `{ probe: true }` takes the probe path on any host; this helper's own test uses it so the Windows method is
 * exercised on the Mac as well (test-support.fds-on-9276.test.js).
 */
const fs = require('node:fs');

const PROBE_MAX = 4096;   // far above what a test process holds; a higher descriptor would be missed (said in the test)

function fdNumbers(opts) {
  if (!(opts && opts.probe)) {
    try { return fs.readdirSync('/dev/fd').map(Number).filter((n) => Number.isInteger(n) && n >= 0); } catch { /* no /dev/fd: probe */ }
  }
  const out = [];
  for (let i = 0; i < PROBE_MAX; i += 1) out.push(i);
  return out;
}

function fdsOn(file, opts) {
  const st = fs.statSync(file, { bigint: true });
  let n = 0;
  for (const fd of fdNumbers(opts)) {
    let f;
    try { f = fs.fstatSync(fd, { bigint: true }); } catch { continue; }   // not open (or closed meanwhile)
    if (f.dev === st.dev && f.ino === st.ino) n += 1;
  }
  return n;
}

module.exports = { fdsOn, PROBE_MAX };
