'use strict';

/**
 * kosmos#11291: sign Claude itself out of the main Claude folder, and say so only once it is seen.
 *
 * Removing the main account in Kosmos clears the account's details and keeps Claude's saved sign-in on purpose (#2684).
 * This is the separate act a person can choose: Claude's own `auth logout`, then Claude's own `auth status`, which reads the
 * saved sign-in itself (measured with a file sign-in on 2.1.349: details without a sign-in answer "not signed in", a
 * sign-in without details answers "signed in").
 *
 * signOutMain() -> { state, because }, never throws:
 *   'signed_out'  Claude answered that it is not signed in, after the logout or already before it (`already: true`)
 *   'still'       Claude still answers that it is signed in
 *   'unknown'     the logout was run, and Claude could not be asked afterwards
 *   'refused'     nothing was run
 *
 * It signs out every agent on the main folder and the person's own terminal, so a caller must have the person's yes.
 */

const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { envDelete } = require('./win32env');

const LOGOUT_MS = 20000;
const STATES = Object.freeze({ SIGNED_OUT: 'signed_out', STILL: 'still', UNKNOWN: 'unknown', REFUSED: 'refused' });

/** Tests only: a stand-in for `claude auth logout`, (env) => { err }. null restores the real one. */
let runner = null;
function setRunner(fn) { runner = typeof fn === 'function' ? fn : null; }

/**
 * Whether this process may run the real logout: only a board started for real (live execution, off until server.js's own
 * start turns it on), that is not a dry run, not under the test runner, has no data folder of its own (a test board,
 * engine/testboardhome.js), and uses this account's real home. Claude reads its own folders whatever Kosmos's settings
 * say, so any other board would sign out the real person. Anything that cannot be read answers no.
 */
function mayRunForReal() {
  try {
    if (process.env.NODE_TEST_CONTEXT || process.env.AGENT_WORKFORCE_DRY_RUN || process.env.AGENT_WORKFORCE_CLAUDE_CONFIG) return false;
    if (!require('./live-execution').liveExecutionAllowed() || require('./testboardhome').isTestBoard()) return false;
    const real = (p) => { const r = fs.realpathSync.native(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
    const own = real(os.userInfo().homedir);
    return real(os.homedir()) === own && real(process.env.AGENT_WORKFORCE_HOME || os.homedir()) === own;
  } catch { return false; }
}

function runLogout(env) {
  if (runner) return Promise.resolve(runner(env));
  return new Promise((resolve) => {
    const bin = require('./runners').resolveBin('claude').bin;
    execFile(bin, ['auth', 'logout'], { env, timeout: LOGOUT_MS }, (err) => resolve({ err: err || null }));
  });
}

async function once() {
  if (!runner && !mayRunForReal()) {
    return { state: STATES.REFUSED, because: 'This Kosmos could not tell that it uses this computer\u2019s own Claude, so it did not sign it out.' };
  }
  const sub = require('./subscription');
  const before = await sub.checkLive();
  if (before.state === sub.STATE.NONE) return { state: STATES.SIGNED_OUT, already: true, because: 'Claude was already signed out on this computer.' };
  // The main folder, never one this process was started with: the same rule as subscription.checkLive with no folder.
  const env = { ...process.env };
  envDelete(env, 'CLAUDE_CONFIG_DIR');
  let ran;
  try { ran = await runLogout(env); } catch (e) { ran = { err: e }; }
  if (ran && ran.err && ran.err.code === 'ENOENT') {
    return { state: STATES.REFUSED, because: 'We could not find Claude Code on this computer, so nothing was signed out.' };
  }
  // Node names a program it could not start with a letter code (EACCES, EINVAL); one that ran has a number, or none.
  if (ran && ran.err && /^E[A-Z]+$/.test(String(ran.err.code))) {
    return { state: STATES.REFUSED, because: 'We could not start Claude Code on this computer, so nothing was signed out.' };
  }
  sub.resetCache();   // what was read before the logout is no longer the answer
  const after = await sub.checkLive();
  if (after.state === sub.STATE.NONE) return { state: STATES.SIGNED_OUT, already: false, because: 'Claude is signed out on this computer.' };
  if (after.state === sub.STATE.CONNECTED) return { state: STATES.STILL, because: 'Claude is still signed in on this computer.' };
  return { state: STATES.UNKNOWN, because: 'We asked Claude to sign out and could not check whether it did.' };
}

/* One at a time: a second press waits for the first one's answer and does not run a second logout. */
let running = null;
function signOutMain() {
  if (!running) running = once().finally(() => { running = null; });
  return running;
}

module.exports = { signOutMain, setRunner, mayRunForReal, STATES, LOGOUT_MS };
