'use strict';
/**
 * "After we bootstrapped the job, did a live session actually come up?" (#2099)
 *
 * 🔑 WHY THIS EXISTS. `launchctl bootstrap` succeeding means launchd ACCEPTED the
 * job, not that the agent is running. The session, the process and the claim all
 * happen INSIDE the job, after bootstrap returns. So both the create flow and
 * the restart flow "bootstrap and hope": create.js reported all its steps green
 * on a job that never produced a session (#2099 -- a codex runner that never
 * came up), and remove.js's restart reports RESTARTED on bootstrap alone. This
 * is the one shared check both need: poll for the session to actually appear,
 * within a bounded time, and answer honestly if it does not.
 *
 * 🛑 WHY THE CALLER SUPPLIES THE PROBE, and this module bakes in no runner. The
 * create and remove modules each own their OWN injectable tmux runner seam
 * (create.setRunner / remove.setRunner). If this module ran tmux itself it would
 * be a third seam the tests would have to intercept separately. Instead the
 * caller passes a `probe` closure over its own `run()` + tmux bin, so a test that
 * already stubs the caller's runner needs no new interception. This module owns
 * only the BOUNDED WAIT LOOP; the caller owns HOW to ask tmux.
 *
 * ⚠️ WHY A GENEROUS TIMEOUT, AND WHY THE FAILURE IS NON-FATAL FOR THE CALLER.
 * `has-session` right after `bootstrap` is a RACE: RunAtLoad starts the
 * supervisor, which then creates the tmux session -- a healthy agent takes a few
 * seconds to appear. So the window must be generous enough that a healthy runner
 * always lands inside it. A too-short window produces a FALSE "did not appear" on
 * a slow-but-healthy agent; that is why the callers treat `appeared:false` as an
 * honest "could not confirm it yet" (a soft message, watch the board), NEVER as
 * a reason to tear a possibly-healthy agent back down. `appeared:true` returns
 * the instant the session shows, so a healthy agent pays only its real startup
 * time; only a genuinely-dead one waits out the full window.
 */

/* A bounded pause without a busy-loop where SharedArrayBuffer exists, and a
 * bounded busy-loop where it does not (some sandboxes disable it). Mirrors
 * engine/filelock.js's pauseMs -- deliberately a plain wait, never a subprocess
 * (the send path learned that lesson once, chat.js). */
const PARK = new Int32Array(new SharedArrayBuffer(4));
function pauseMs(ms) {
  if (!(ms > 0)) return;
  try { Atomics.wait(PARK, 0, 0, ms); }
  catch { const end = Date.now() + ms; while (Date.now() < end) { /* no SharedArrayBuffer: bounded spin */ } }
}

/* The failure-case ceiling: how long we wait for a session that never appears
   before we stop believing it will. A HEALTHY agent returns as soon as its
   session shows (usually well under this), so this bound is paid only by a job
   that did not come up. Generous on purpose (a slow supervisor/boot must land
   inside it, or a healthy agent reads as failed). Tunable, and per-runner
   calibration -- codex may differ from claude -- is a follow-up once a codex
   agent can actually be created (#2099-half-2, needs Josh's machine). */
const DEFAULT_TIMEOUT_MS = 10 * 1000;
const DEFAULT_PAUSE_MS = 250;

/**
 * Poll `probe` until it reports the session is live or the window elapses.
 *
 * @param {object}   opts
 * @param {string}   opts.session    the session name, for the honest message
 * @param {function} opts.probe      () => boolean -- true when the session is live.
 *                                   Called at least once immediately, then after
 *                                   each pause. Throwing counts as not-live.
 * @param {number}   [opts.timeoutMs] override the wait (tests pass a tiny value)
 * @param {number}   [opts.pauseMs]   override the between-probe pause
 * @returns {{appeared:true}|{appeared:false, because:string}}
 *
 * ⚠️ NEVER THROWS. Both callers are on a path that must report its own outcome,
 * not crash on a liveness probe -- a probe that throws is treated as not-live.
 */
function verifySessionAfterBootstrap(opts) {
  const o = opts || {};
  const session = typeof o.session === 'string' ? o.session : '';
  const probe = typeof o.probe === 'function' ? o.probe : () => false;
  const timeoutMs = Number.isFinite(o.timeoutMs) && o.timeoutMs >= 0 ? o.timeoutMs : DEFAULT_TIMEOUT_MS;
  const pMs = Number.isFinite(o.pauseMs) && o.pauseMs >= 0 ? o.pauseMs : DEFAULT_PAUSE_MS;
  const until = Date.now() + timeoutMs;
  for (;;) {
    let live = false;
    try { live = probe() === true; } catch { live = false; }
    if (live) return { appeared: true };
    const remaining = until - Date.now();
    if (remaining <= 0) {
      const secs = Math.max(1, Math.round(timeoutMs / 1000));
      return {
        appeared: false,
        // No leading subject: the caller prefixes its own ("X is set up, but ...").
        because: `${session ? 'its window' : 'a live session'} did not come up within ${secs}s, `
          + 'so it is either still starting or did not come up; watch the board',
      };
    }
    pauseMs(Math.min(pMs, remaining));
  }
}

module.exports = { verifySessionAfterBootstrap, DEFAULT_TIMEOUT_MS, DEFAULT_PAUSE_MS };
