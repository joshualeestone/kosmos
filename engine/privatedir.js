'use strict';
/*
 * A folder of ours under the temp directory (or anywhere shared), safe to keep state in.
 *
 * ownedDir(dir) makes `dir` (owner only, 0700) if it is not there, then uses it only when it is a real folder (never a
 * link), owned by this user. A folder of ours that an earlier version made with looser permissions is tightened to 0700
 * and checked again. Anything else (a link, a file, another user's folder, or one that will not tighten) is refused:
 * ownedDir answers null and the caller does without it. It never removes, replaces or repairs what it refuses.
 *
 * On Windows the temp directory is the user's own and the owner and mode bits mean nothing, so a real folder is enough.
 * bin/agy-report-bridge.js keeps its own copy of this check (it runs without the engine); engine/privatedir.test.js
 * holds the two to the same answers.
 */
const fs = require('node:fs');

function ownedDir(dir) {
  if (typeof dir !== 'string' || !dir) return null;
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch (e) { if (!e || e.code !== 'EEXIST') return null; }
  let st;
  try { st = fs.lstatSync(dir); } catch { return null; }
  if (st.isSymbolicLink() || !st.isDirectory()) return null;
  if (process.platform === 'win32') return dir;
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return null;
  if ((st.mode & 0o777) !== 0o700) {
    try { fs.chmodSync(dir, 0o700); st = fs.lstatSync(dir); } catch { return null; }
    if (st.isSymbolicLink() || !st.isDirectory() || (st.mode & 0o777) !== 0o700) return null;
  }
  return dir;
}

module.exports = { ownedDir };
