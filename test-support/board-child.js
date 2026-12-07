'use strict';
/**
 * Stopping a board a test spawned, and knowing it has stopped (#3607).
 *
 * Tests that spawn `server.js` delete their sandbox right after. If the test
 * only SENDS the kill and moves on, the board can still be writing boot-time
 * state into that sandbox, and under a loaded machine `fs.rmSync` meets a
 * directory that refilled underneath it: ENOTEMPTY. So a test awaits
 * `stopBoard` before it deletes anything, and asserts the `dead` it returns.
 *
 * Covered by test-support.board-child.test.js.
 */

/* A board honours SIGTERM in well under a second; five is generous headroom on
   a loaded machine before escalating to SIGKILL. */
const GRACE_MS = 5000;
/* Past GRACE_MS plus the time a SIGKILLed process takes to be reaped. Exists at
   all because tools/run-tests.sh runs node --test with no per-test timeout, so a
   child that never reports back would otherwise hang the whole suite. */
const GIVE_UP_MS = 10000;
/* How long a boot test waits for the "Kosmos on http" banner. A healthy board prints it in about a second.
   kosmos#10365: on hosted Windows runners a board start now and then took past 8 s (two pull requests on 12-07, while
   twelve others and main took 1 s), and the test went red on a slow machine. So Windows waits 30 s: long enough for a
   slow runner, still short enough that a board which never starts fails within the minute. */
const BANNER_TIMEOUT_MS = process.platform === 'win32' ? 30000 : 8000;

/**
 * Stop the child (`signal`, SIGTERM by default), SIGKILL it after `graceMs`,
 * and resolve once it has exited. Waits on 'exit' rather than 'close': a
 * grandchild that inherited the stdio pipes can hold 'close' open long after
 * the board itself is gone. Resolves `dead` (from the child's own exit or
 * signal code) rather than rejecting, and logs if it had to give up.
 */
function stopBoard(child, { signal = 'SIGTERM', graceMs = GRACE_MS, giveUpMs = GIVE_UP_MS } = {}) {
  const isDead = () => child.exitCode !== null || child.signalCode !== null;
  if (isDead()) return Promise.resolve(true);
  /* 'exit' only. A failed signal emits 'error' while the board still runs, and
     that must not end the wait or skip the SIGKILL. */
  const exited = new Promise((r) => { child.once('exit', () => r('exit')); });
  child.on('error', () => { /* a failed signal; the escalation and give-up still apply */ });
  try { child.kill(signal); } catch { /* already gone */ }
  const hard = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already gone */ } }, graceMs);
  let giveUp;
  const gaveUp = new Promise((r) => { giveUp = setTimeout(() => r('gave-up'), giveUpMs); });
  return Promise.race([exited, gaveUp]).then((how) => {
    clearTimeout(hard);
    clearTimeout(giveUp);
    if (how === 'gave-up') console.error(`stopBoard: pid ${child.pid} did not report an exit within ${giveUpMs}ms`);
    return isDead();
  });
}

/**
 * Collect a spawned board's output until it prints its banner (then wait
 * `settleMs` more), exits, or `timeoutMs` passes, then stop it with
 * `stopBoard`. Resolves `{ out, err, dead, ended, waitedMs, timeoutMs, code, signal }`
 * (kosmos#10365): `ended` is how the wait ended, 'banner', 'exit' (the board ended
 * first, even if something it started still held its output open) or 'timeout';
 * `code` and `signal` are the board's own exit, read before it is stopped, so a
 * board the wait timed out on reads null for both. See `whyNoBanner`.
 */
function runUntilBanner(child, { settleMs = 0, timeoutMs = BANNER_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let stopping = false;
    let settling = false;
    const t0 = Date.now();
    const done = (ended) => {
      if (stopping) return;
      stopping = true;
      clearTimeout(timer);
      const waitedMs = Date.now() - t0;
      const code = child.exitCode;
      const signal = child.signalCode;
      stopBoard(child).then((dead) => resolve({ out, err, dead, ended, waitedMs, timeoutMs, code, signal }));
    };
    child.stdout.on('data', (b) => {
      out += b;
      if (!settling && /Kosmos on http/.test(out)) { settling = true; setTimeout(() => done('banner'), settleMs); }
    });
    child.stderr.on('data', (b) => { err += b; });
    /* 'close', not 'exit', here: a board that dies before its banner has output
       that explains why, and 'close' is the event after it is all read. */
    child.once('close', () => done(settling ? 'banner' : 'exit'));
    /* A board that ended while something it started still holds its output open never sends 'close': that is an
       exit, not a slow start, so the timer checks the board's own exit before calling it a timeout. */
    const timer = setTimeout(() => done(settling ? 'banner' : (child.exitCode !== null || child.signalCode !== null) ? 'exit' : 'timeout'), timeoutMs);
  });
}

/**
 * kosmos#10365: the message for a boot test whose board printed no banner, from a `runUntilBanner` result: whether it
 * timed out (and after how long) or exited first (and with what code), then the board's own stderr and stdout tails.
 * Use it as the assertion's message: `assert.match(r.out, /Kosmos on http/, whyNoBanner(r, 'the board must start'))`.
 */
function whyNoBanner(r, what) {
  const how = r.ended === 'timeout' ? `no start line after ${r.waitedMs} ms (the limit, ${r.timeoutMs} ms)`
    : r.ended === 'exit' ? `the board exited before its start line (${r.signal ? 'signal ' + r.signal : 'code ' + r.code}) after ${r.waitedMs} ms`
      : `ended: ${r.ended}`;
  const tail = (s) => String(s || '').trim().slice(-600) || '(nothing)';
  return `${what ? what + ': ' : ''}${how}; stderr: ${tail(r.err)}; stdout: ${tail(r.out)}`;
}

module.exports = { stopBoard, runUntilBanner, whyNoBanner, GRACE_MS, GIVE_UP_MS, BANNER_TIMEOUT_MS };
