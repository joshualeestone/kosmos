'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #4588: the resume sweep is WIRED, not only written. engine/agyquota-4588.test.js drives the sweep itself; this
   pins that server.js builds its tick with the live-execution gate, the board's roster and chat.deliver, and runs
   it on a timer, so deleting the wiring reds a test instead of shipping a sweep nothing calls. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');

test('#4588: server.js builds the agy quota resume tick and runs it on its own timer', () => {
  // The timer's own binding (#4588 PR B added an earlier require of the same module in givePart).
  const at = src.indexOf("const agyQuota = require('./engine/agyquota')");
  assert.ok(at > 0, 'server.js binds agyQuota to engine/agyquota');
  // #5154 slice B widened this: the makeTick call legitimately grew (a `log` callback that now also routes the
  // give-up to the board, plus `bound`/`cleared` wiring), pushing the setInterval/unref lines past the old
  // 1500-char window. 2600 comfortably spans the current block (setInterval ~+1944, unref ~+2227) while still
  // pinning that the timer binding sits right by the makeTick, not elsewhere in the file.
  // kosmos#9486: the timer now awaits the shared reading before each tick, and says why; 3400 spans it.
  const block = src.slice(at, at + 3400);
  assert.match(block, /agyQuota\.makeTick\(\{/);
  assert.match(block, /allowed: \(\) => liveExecution\.liveExecutionAllowed\(\)/);
  assert.match(block, /roster: \(\) => agyQuotaRoster,/);   // #7693: decides from the shared reading; kosmos#9486: awaited before each tick
  assert.match(block, /agyQuotaRoster = await sweepRosterWait\(\); agyQuotaTick\(\);/);
  assert.match(block, /chat\.deliver\(session, text, safeRoster\(\), undefined, undefined\)/);   // #7693: sends with a fresh one
  // Anchored at the start of a line to the real assignment: a mention (a comment, `null && setInterval(...)`) is not a timer.
  assert.match(block, /^\s*const agyQuotaSweep = setInterval\(async \(\) => \{ if \(!agyQuota\.resumeEnabled\(.*?, process\.env\)\) return; try \{ agyQuotaRoster = await sweepRosterWait\(\); agyQuotaTick\(\);/m);
  assert.match(block, /agyQuotaSweep\.unref\(\)/);
});
