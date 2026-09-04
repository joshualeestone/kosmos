'use strict';
/**
 * verify-session-after-bootstrap (#2099): the bounded poll that answers "did a
 * live session actually come up after we bootstrapped the job?" -- the check
 * both create and restart lack today.
 *
 *   node --test engine/session-liveness.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifySessionAfterBootstrap, DEFAULT_TIMEOUT_MS } = require('./session-liveness');

test('appears immediately: a probe that is already true returns appeared with no wait', () => {
  const t0 = Date.now();
  const r = verifySessionAfterBootstrap({ session: 'alpha', probe: () => true, timeoutMs: 5000, pauseMs: 100 });
  assert.deepEqual(r, { appeared: true });
  // It must not have waited out the window -- an already-live session returns at once.
  assert.ok(Date.now() - t0 < 1000, 'a live session should return promptly, not after the timeout');
});

test('never appears: a probe that stays false returns appeared:false with an honest reason after the window', () => {
  const r = verifySessionAfterBootstrap({ session: 'beta', probe: () => false, timeoutMs: 60, pauseMs: 10 });
  assert.equal(r.appeared, false);
  assert.match(r.because, /did not come up/);
  assert.match(r.because, /watch the board/);
  // The session name rides the message.
  assert.match(r.because, /its window/);
});

test('timeoutMs:0 probes exactly once and does not hang (the test-harness setting)', () => {
  let calls = 0;
  const r = verifySessionAfterBootstrap({ session: 'gamma', probe: () => { calls += 1; return false; }, timeoutMs: 0 });
  assert.equal(r.appeared, false);
  assert.equal(calls, 1, 'timeoutMs:0 is a single immediate probe, no pause loop');
});

test('appears on a LATER poll: false then true resolves to appeared', () => {
  let n = 0;
  const r = verifySessionAfterBootstrap({ session: 'delta', probe: () => (++n >= 3), timeoutMs: 5000, pauseMs: 5 });
  assert.deepEqual(r, { appeared: true });
  assert.ok(n >= 3, 'it kept polling until the probe turned true');
});

test('a throwing probe counts as not-live and never escapes (the never-throws contract)', () => {
  const r = verifySessionAfterBootstrap({ session: 'epsilon', probe: () => { throw new Error('tmux blew up'); }, timeoutMs: 40, pauseMs: 10 });
  assert.equal(r.appeared, false);
  assert.match(r.because, /did not come up/);
});

test('a missing/invalid probe does not throw; it reports not-appeared', () => {
  const r = verifySessionAfterBootstrap({ session: 'zeta', timeoutMs: 0 });
  assert.equal(r.appeared, false);
});

test('no session name still yields a sensible generic message', () => {
  const r = verifySessionAfterBootstrap({ probe: () => false, timeoutMs: 0 });
  assert.equal(r.appeared, false);
  assert.match(r.because, /a live session did not come up/);
});

test('DEFAULT_TIMEOUT_MS is generous (a healthy agent must land inside it)', () => {
  // A guard on the constant so a future edit that makes it tiny -- which would
  // read a slow-but-healthy agent as failed -- is caught. The exact value is
  // tunable; that it is not accidentally sub-second is the invariant.
  assert.ok(DEFAULT_TIMEOUT_MS >= 5000, 'the default window must cover a real supervisor+boot');
});
