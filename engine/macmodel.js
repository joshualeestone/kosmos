'use strict';
/* kosmos#10826 item 1 (Splinter, 2026-12-11: options (b) and (c)): this computer's model identifier, such as
   "Mac16,11", for the company's console to show beside the computer's Kosmos+ address ("Mac mini, 2pk4fmrq"). The
   console turns the identifier into a name. Only the model: never ComputerName or the host name, which are often the
   person's own name (option (a), not taken), and never a serial or hardware id (engine/computerprint.js alone reads
   those, guarded by engine/computerprint-5532.test.js).

   macOS only. null off macOS, on any failure, or for anything not shaped like a model identifier. A good read is kept
   for the life of the process (a tick run in a child process reads again); after a failed one, a call within RETRY_MS (10 minutes) answers null without reading again.
   The read runs asynchronously, so the board's server is never blocked on it. The rollup sends it only under accepted
   words that name "the model of this computer" (engine/orgenroll.js NAMES_MODEL). */
const { execFile } = require('child_process');

// One of Apple's model prefixes, then major,minor: "Mac16,11", "Macmini9,1", "MacBookPro18,3", "iMac21,1", and
// "VirtualMac2,1" in a virtual machine. Nothing else passes, so no other string can leave the computer as the model.
const MODEL_SHAPE = /^(?:Mac|Macmini|MacBook|MacBookAir|MacBookPro|MacPro|iMac|iMacPro|VirtualMac)[0-9]{1,3},[0-9]{1,3}$/;
const SYSCTL = '/usr/sbin/sysctl';
const READ_MS = 2000;
const RETRY_MS = 10 * 60 * 1000;

let good = null;        // the identifier, once read
let failedAt = null;    // when the last read failed (Date.now()), or null
let inFlight = null;    // the read under way, so overlapping calls share it

/* run(file, args, opts) answers the output (or a promise of it), or throws / rejects. */
async function readOnce(run) {
  let out;
  try {
    out = await run(SYSCTL, ['-n', 'hw.model'], { encoding: 'utf8', timeout: READ_MS });
  } catch {
    return null;
  }
  const s = typeof out === 'string' ? out.trim() : '';
  return MODEL_SHAPE.test(s) ? s : null;
}

function execFileText(file, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: opts.encoding, timeout: opts.timeout }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

/* o.platform, o.run, o.exec and o.now are for tests. o.run reads afresh and leaves the kept state alone; o.exec stands
   in for sysctl while keeping it, so the retry rule can be tested (resetModelForTests clears it). */
async function macModel(o = {}) {
  if ((o.platform || process.platform) !== 'darwin') return null;
  if (typeof o.run === 'function') return readOnce(o.run);
  if (good) return good;
  const now = typeof o.now === 'number' ? o.now : Date.now();
  // A clock that went back since the failure (now < failedAt) reads again rather than waiting for it to catch up.
  if (failedAt !== null && now >= failedAt && now - failedAt < RETRY_MS) return null;
  if (!inFlight) {
    inFlight = readOnce(typeof o.exec === 'function' ? o.exec : execFileText).then((v) => {
      if (v) { good = v; failedAt = null; } else failedAt = now;
      inFlight = null;
      return v;
    });
  }
  return inFlight;
}

function resetModelForTests() { good = null; failedAt = null; inFlight = null; }

module.exports = { macModel, MODEL_SHAPE, RETRY_MS, resetModelForTests };
