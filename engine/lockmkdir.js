'use strict';

/* kosmos#9464: make a lock's folder, waiting out Windows' pending delete.
 *
 * On Windows a mkdir of a path whose previous delete has not finished yet answers EPERM, not EEXIST. A lock kept as a
 * folder meets it under contention: every release deletes the very path the next writer makes. Measured on the hosted
 * Windows runner (kosmos#9427): 117 times in 48000 sections by 12 processes, the longest unbroken run 31 ms.
 *
 * This is for the locks that keep their own rules (engine/feedback.js, engine/worlds.js); the shared lock,
 * engine/filelock.js, is kosmos#9427's. EEXIST, and every error off Windows, is thrown at once, as fs.mkdirSync does.
 * engine/agytrust.js keeps a lock FILE and takes only the two constants (kosmos#9491).
 *   opts.waitMs    how long an unbroken run of refusals is waited out before the refusal is thrown
 *   opts.platform  process.platform (a test's seam)
 */

const fs = require('node:fs');

const REFUSED_MS = 500;
const SPIN_MS = 10;
// Only EPERM was seen; EACCES and EBUSY are the other ways Windows names a sharing or access refusal.
const REFUSALS = new Set(['EPERM', 'EACCES', 'EBUSY']);
const PARK = new Int32Array(new SharedArrayBuffer(4));

function mkdirPastPendingDelete(dir, { waitMs = REFUSED_MS, platform = process.platform } = {}) {
  const until = Date.now() + waitMs;
  for (;;) {
    try { fs.mkdirSync(dir); return; }
    catch (err) {
      if (platform !== 'win32' || !err || !REFUSALS.has(err.code) || Date.now() >= until) throw err;
    }
    Atomics.wait(PARK, 0, 0, SPIN_MS);
  }
}

module.exports = { mkdirPastPendingDelete, REFUSALS, REFUSED_MS };
