'use strict';
/**
 * kosmos#11590: wait for the board a check has just started, by asking it, not by sleeping.
 *
 * `await boardUp(srv, PORT)` asks http://127.0.0.1:PORT/api/status until it answers 200, then returns. A check that
 * slept a fixed 1200 ms went red on a slow machine with no fault in the page: its first request was refused.
 *
 * It fails, and stops the board first so nothing is left running, when:
 *   - the board's process ends before it answers (its port was taken, or it crashed): said at once, with how it ended;
 *   - the deadline passes (60 s): said with what the last ask got.
 */
const SLOWEST_MS = 60000;

async function boardUp(srv, port, { withinMs = SLOWEST_MS, everyMs = 100 } = {}) {
  const url = `http://127.0.0.1:${port}/api/status`;
  const until = Date.now() + withinMs;
  let failed = null;
  let last = 'it was never asked';
  const onError = (e) => { failed = e; };
  srv.once('error', onError);
  const gone = () => failed || srv.exitCode !== null || srv.signalCode !== null;
  try {
    while (Date.now() < until && !gone()) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, until - Date.now())) });
        await res.arrayBuffer();   // read, so the connection is not left open
        /* Looked at again after the answer: another process can hold the port this board failed to take. That is seen
           only once the board has ended; a stranger that answers while it is still starting is taken for it. */
        if (res.ok && !gone()) return;
        last = `it answered ${res.status}`;
      } catch (e) { last = String((e.cause && e.cause.code) || e.name || e); }
      await new Promise((r) => setTimeout(r, everyMs));
    }
    const how = failed ? `could not be started: ${failed.message}`
      : gone() ? `stopped before it answered (exit ${srv.exitCode}, signal ${srv.signalCode})`
        : `did not answer within ${withinMs} ms (${last})`;
    throw new Error(`the board on port ${port} ${how}`);
  } catch (e) {
    srv.kill();
    throw e;
  } finally { srv.removeListener('error', onError); }
}

module.exports = { boardUp };
