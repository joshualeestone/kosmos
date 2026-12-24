'use strict';
/**
 * kosmos#11590: wait for the board a check has just started, by asking it, not by sleeping.
 *
 * `await boardUp(srv, PORT)` asks http://127.0.0.1:PORT/api/status until it answers 200, then returns. A check that
 * slept a fixed 1200 ms went red on a slow machine with no fault in the page: its first request was refused.
 *
 * kosmos#11815: a port picked free can be taken by another process before the board binds it, and a stranger that
 * answers 200 while the board is still starting is taken for the board. `isMine(body)` (optional) is asked of each 200's
 * body only, and must answer at once (synchronously); a body it does not recognise (or that makes it throw) is not the
 * board's, and boardUp keeps asking. With no `isMine`, any 200 counts.
 *
 * It fails, and stops the board first so nothing is left running, when:
 *   - the board's process ends before it answers (its port was taken, or it crashed): said at once, with how it ended;
 *   - the deadline passes (60 s): said with what the last ask got.
 */
const SLOWEST_MS = 60000;
const ASK_MS = 10000;   // one ask: long enough for a slow board's status, short enough that a stalled one is asked again

async function boardUp(srv, port, { withinMs = SLOWEST_MS, askMs = ASK_MS, everyMs = 100, isMine = null } = {}) {
  const url = `http://127.0.0.1:${port}/api/status`;
  const until = Date.now() + withinMs;
  let failed = null;
  let last = 'it was never asked';
  const onError = (e) => { failed = e; };
  srv.once('error', onError);
  const ended = new AbortController();   // an ask still waiting when the board ends is dropped then
  const onExit = () => ended.abort();
  srv.once('exit', onExit);
  const gone = () => failed || srv.exitCode !== null || srv.signalCode !== null;
  try {
    while (Date.now() < until && !gone()) {
      const cut = until - Date.now() < askMs;   // this ask's timeout is the deadline's, not askMs
      try {
        const res = await fetch(url, { signal: AbortSignal.any([ended.signal, AbortSignal.timeout(Math.max(1, Math.min(askMs, until - Date.now())))]) });
        const body = await res.text();   // read, so the connection is not left open
        /* Looked at again after the answer: another process can hold the port this board failed to take. That is seen
           once the board has ended; while it is still starting, only `isMine` can tell a stranger from it. */
        let mine = true;
        if (res.ok && isMine) { try { mine = !!isMine(body); } catch { mine = false; } }
        if (res.ok && mine && !gone()) return;
        last = res.ok && !mine ? 'something else answered 200 on its port' : `it answered ${res.status}`;
      } catch (e) {
        // A timeout on an ask the deadline cut short says nothing new; what the earlier asks found is kept.
        if (!(cut && e.name === 'TimeoutError' && last !== 'it was never asked')) last = String((e.cause && e.cause.code) || e.name || e);
      }
      await new Promise((r) => setTimeout(r, everyMs));
    }
    const how = failed ? `could not be started: ${failed.message}`
      : gone() ? `stopped before it answered (exit ${srv.exitCode}, signal ${srv.signalCode})`
        : `did not answer within ${withinMs} ms (${last})`;
    throw new Error(`the board on port ${port} ${how}`);
  } catch (e) {
    srv.kill();
    throw e;
  } finally { srv.removeListener('error', onError); srv.removeListener('exit', onExit); }
}

module.exports = { boardUp };
