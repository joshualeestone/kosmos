'use strict';
/* kosmos#10826 item 1 (Splinter, 2026-12-11: options (b) and (c)): this computer's model identifier, such as
   "Mac16,11", for the company's console to show beside the computer's Kosmos+ address ("Mac mini, 2pk4fmrq"). The
   console turns the identifier into a name. Only the model: never ComputerName or the host name, which are often the
   person's own name (option (a), not taken), and never a serial or hardware id (engine/computerprint.js alone reads
   those, guarded by engine/computerprint-5532.test.js).

   macOS only. null off macOS, on any failure, or for anything not shaped like a model identifier. Read once per process
   (the model of a computer does not change while it runs). The rollup sends it only under accepted words that name
   "model of this computer" (engine/orgenroll.js NAMES_MODEL). */
const { execFileSync } = require('child_process');

// Letters, then major,minor: "Mac16,11", "Macmini9,1", "MacBookPro18,3", "iMac21,1".
const MODEL_SHAPE = /^[A-Za-z]{2,24}[0-9]{1,3},[0-9]{1,3}$/;
const SYSCTL = '/usr/sbin/sysctl';
const READ_MS = 2000;

let cached;   // undefined: not read yet in this process

function readOnce(run) {
  let out;
  try {
    out = run(SYSCTL, ['-n', 'hw.model'], { encoding: 'utf8', timeout: READ_MS, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
  const s = typeof out === 'string' ? out.trim() : '';
  return MODEL_SHAPE.test(s) ? s : null;
}

/* o.platform and o.run are for tests: a test passing o.run reads afresh and leaves the process's cached value alone. */
function macModel(o = {}) {
  if ((o.platform || process.platform) !== 'darwin') return null;
  if (typeof o.run === 'function') return readOnce(o.run);
  if (cached === undefined) cached = readOnce(execFileSync);
  return cached;
}

module.exports = { macModel, MODEL_SHAPE };
