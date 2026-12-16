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

const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { envDelete } = require('./win32env');

const LOGOUT_MS = 20000;
const STATES = Object.freeze({ SIGNED_OUT: 'signed_out', STILL: 'still', UNKNOWN: 'unknown', REFUSED: 'refused' });

/** Tests only: a stand-in for `claude auth logout`, (env) => { err }. null restores the real one. */
let runner = null;
function setRunner(fn) { runner = typeof fn === 'function' ? fn : null; }

/**
 * Whether the real Claude's main folder may be another one than the account this board shows. AGENT_WORKFORCE_HOME and
 * AGENT_WORKFORCE_CLAUDE_CONFIG move what Kosmos reads and not what Claude uses, and a changed HOME may still reach the
 * real person's Keychain, so a board on a sandbox could sign out the real person. Under the test runner, or when the
 * real home cannot be read, the answer is always yes.
 */
function elsewhere() {
  if (process.env.NODE_TEST_CONTEXT) return true;
  if (process.env.AGENT_WORKFORCE_CLAUDE_CONFIG) return true;
  const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  try {
    const real = norm(os.userInfo().homedir);
    return norm(os.homedir()) !== real || norm(process.env.AGENT_WORKFORCE_HOME || os.homedir()) !== real;
  } catch { return true; }
}

function runLogout(env) {
  if (runner) return Promise.resolve(runner(env));
  return new Promise((resolve) => {
    const bin = require('./runners').resolveBin('claude').bin;
    execFile(bin, ['auth', 'logout'], { env, timeout: LOGOUT_MS }, (err) => resolve({ err: err || null }));
  });
}

async function once() {
  if (!runner && elsewhere()) {
    return { state: STATES.REFUSED, because: 'This Kosmos uses a test folder, so it does not sign the real Claude out.' };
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

module.exports = { signOutMain, setRunner, STATES, LOGOUT_MS };
