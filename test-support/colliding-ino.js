'use strict';
/* kosmos#7229: on Windows an NTFS file id is 64-bit and a number stat keeps 53 bits, so two different files can share a
   st.ino. collidingFiles(where) MAKES such a pair: { pair: [a, b] } with two different files whose number ids (and
   volume) are equal, or { pair: null, gaveUp } saying what the search spent. Windows only in practice: elsewhere ids
   fit a number and the search runs to its bound. Moved here from engine/bigint-ino.win32-7229.test.js for kosmos#9397's
   usage-cursor arm; since kosmos#9753 that arm and undo's #9435 arm inject their collision, so bigint-ino.win32-7229 is
   the one caller, the proof that NTFS really makes such pairs. */
const fs = require('node:fs');
const path = require('node:path');

function collidingFiles(where) {
  /* An NTFS id is (sequence << 48) | record, and a record's sequence rises each time it is reused, so ids pass 2^53 once
     a record has been reused 32 times; from there a number keeps only even values, and two neighbouring records at the
     same sequence round alike. A pool of files is made and deleted until their records are past that, then compared
     (review 6: a fresh disk needs about 32 rounds; up to 4096 now, within 45 s; keyed on the UNSIGNED id, as the number
     stat reads it). */
  const pool = path.join(where, 'pool');
  fs.mkdirSync(pool, { recursive: true });
  /* kosmos#8368: 45 s, under the 60 s per-test timeout tools/windows-tests.js gives every test, so a search that
     gives up still reaches its own failure message (rounds, time, which bound) instead of being cancelled first. */
  const until = Date.now() + 45000;
  const t0 = Date.now();
  let rounds = 0;
  /* kosmos#8368: the time is the bound, not the round count. On the Windows box, while other test files ran in parallel,
     all 128 rounds finished in 2.8 s with no pair (the windows-tests run of 11-11), so the cap ran out long before
     the time did. Inferred, not measured: other writers on the disk take the freed records, so this pool's records are
     reused less often. Alone, a pair is found well inside 128 rounds (6 runs here, and 4 at once). */
  for (let round = 0; round < 4096 && Date.now() < until; round++) {
    rounds = round + 1;
    const made = [];
    for (let i = 0; i < 64; i++) { const file = path.join(pool, 'r' + round + '-' + i + '.txt'); fs.writeFileSync(file, 'same size\n'); made.push(file); }
    const byNumber = new Map();
    for (const m of made) {
      const big = fs.statSync(m, { bigint: true });
      const id = BigInt.asUintN(64, big.ino);
      const key = Number(big.dev) + ':' + Number(id);
      const prior = byNumber.get(key);
      if (prior && prior.id !== id) return { pair: [prior.file, m], gaveUp: '' };
      byNumber.set(key, { file: m, id });
    }
    for (const m of made) fs.unlinkSync(m);
  }
  return { pair: null, gaveUp: `${rounds} rounds of 64 files in ${Date.now() - t0} ms, ended by ${rounds >= 4096 ? 'the round cap' : 'the 45 s bound'}` };
}

module.exports = { collidingFiles };
