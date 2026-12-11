'use strict';

/**
 * #3568: pre-answer Antigravity's folder-trust question for an agent's folder.
 *
 * Measured 2026-09-25 on a build Mac (agy 1.2.11, signed in): on every NEW folder agy stops at
 * "Do you trust the contents of this project?", even with --dangerously-skip-permissions, and it
 * has no launch flag to skip it (gemini has --skip-trust, grok --trust). It records the answer per
 * exact folder in ~/.gemini/antigravity-cli/settings.json as `trustedWorkspaces` (the agy dir is
 * agyHome() below, which a sandbox moves: AGENT_WORKFORCE_AGY_HOME, then AGENT_WORKFORCE_HOME); a subfolder of a
 * trusted folder is still asked. Without this, every new Antigravity agent sits on that question.
 *
 * The supervisor runs this before each launch (bin/agent-supervisor.sh, antigravity arm).
 *
 * This writes into another program's settings, so it only ever ADDS the folder:
 *   - every other setting is kept as read (the file is re-written as 2-space JSON); a file it cannot
 *     read, or that is not a JSON object, is left alone (the prompt then shows, which is visible);
 *   - the file keeps its permissions, and a symlinked settings file is written through to its target;
 *   - several agents starting at once take turns on a lock file beside it, and each one re-reads the
 *     file after writing to check its folder is there;
 *   - a temporary file is removed if the write does not complete.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 30000;
const WRITE_TRIES = 3;
const { REFUSALS, REFUSED_MS } = require('./lockmkdir');

/* #4039: agy's storage dir, derived ONCE, here. AGENT_WORKFORCE_AGY_HOME verbatim, else under
   AGENT_WORKFORCE_HOME (the sandbox the sibling readers honour), else the real home. It lives in this
   light module (fs/os/path and engine/lockmkdir.js, which loads only fs) because the supervisor forks this file before every agy launch;
   engine/agysession.js imports it from here rather than the other way round, which would load
   status.js into that pre-launch step. */
/* agy's dir under a home root: the one place the relative path is spelled. */
function agyDirUnder(root) {
  return path.join(root, '.gemini', 'antigravity-cli');
}

function agyHome() {
  return process.env.AGENT_WORKFORCE_AGY_HOME || agyDirUnder(process.env.AGENT_WORKFORCE_HOME || os.homedir());
}

function settingsPath(home) {
  // An explicit `home` is a home root (its tests pass one); otherwise agy's own dir.
  return path.join(home ? agyDirUnder(home) : agyHome(), 'settings.json');
}

function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/* An exclusive-create lock beside the settings file, holding a token only its owner knows. A lock
   older than LOCK_STALE_MS belongs to a run that died, so it is taken over: the stale lock is
   renamed aside, and if what was renamed turns out to be a DIFFERENT lock (a fresh one another
   waiter took in between), it is put back with an exclusive link and the wait goes on. Release
   removes the lock only if it still holds this owner's token. Every path counts against the
   deadline, so an odd lock (a folder, a dangling link, a folder that cannot be written) ends the
   wait instead of spinning. Returns { release } or { because }.
   kosmos#9491: on Windows the create can be refused while the last holder's delete of the lock is still
   pending (the rule engine/lockmkdir.js keeps for lock folders). An unbroken run of those refusals is
   waited out up to REFUSED_MS, so a folder that really refuses is still answered, and soon.
   opts.platform is a test's seam. */
function lock(file, opts) {
  const platform = (opts && opts.platform) || process.platform;
  const lockFile = file + '.kosmos-lock';
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const readToken = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
  const deadline = Date.now() + LOCK_WAIT_MS;
  let refusedSince = null; // the first of an unbroken run of Windows refusals
  for (;;) {
    let created = false;
    try {
      const fd = fs.openSync(lockFile, 'wx');
      created = true;
      try { fs.writeSync(fd, token); } finally { fs.closeSync(fd); }
      return { release: () => { if (readToken(lockFile) === token) { try { fs.unlinkSync(lockFile); } catch { /* gone */ } } } };
    } catch (err) {
      if (!err || err.code !== 'EEXIST') {
        const now = Date.now();
        if (refusedSince === null) refusedSince = now;
        if (!created && platform === 'win32' && err && REFUSALS.has(err.code) && now <= deadline && now - refusedSince < REFUSED_MS) { sleepMs(25); continue; }
        return { because: `agy settings could not be locked (${err && err.code})` };
      }
      refusedSince = null;
    }
    let seen = null;
    try {
      const st = fs.lstatSync(lockFile);
      if (Date.now() - st.mtimeMs > LOCK_STALE_MS) seen = { token: readToken(lockFile), mtimeMs: st.mtimeMs };
    } catch { /* gone meanwhile: try again */ }
    if (seen) {
      const aside = `${lockFile}.stale-${token}`;
      let moved = false;
      try { fs.renameSync(lockFile, aside); moved = true; } catch { /* another waiter took it */ }
      if (moved) {
        let same = false;
        try { same = readToken(aside) === seen.token && fs.lstatSync(aside).mtimeMs === seen.mtimeMs; } catch { /* a folder: not ours to judge */ }
        if (same) { try { fs.rmSync(aside, { force: true, recursive: true }); } catch { /* best effort */ } }
        else {
          // Not the lock we judged stale: give it back (only if nobody has taken the path since).
          try { fs.linkSync(aside, lockFile); } catch { /* the path is taken again, or it is a folder */ }
          try { fs.rmSync(aside, { force: true, recursive: true }); } catch { /* best effort */ }
        }
      }
    }
    if (Date.now() > deadline) return { because: 'agy settings are locked by another start that did not finish' };
    sleepMs(25);
  }
}

/* Read the settings. { settings } on success (an absent file is an empty object), { because } when
   it must be left alone. */
function readSettings(file) {
  let settings = {};
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return { because: 'agy settings could not be read, so they were left alone' };
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return { because: 'agy settings are not an object, so they were left alone' };
  }
  if (settings.trustedWorkspaces !== undefined && !Array.isArray(settings.trustedWorkspaces)) {
    return { because: 'agy trustedWorkspaces is not a list, so it was left alone' };
  }
  return { settings };
}

/* Replace `target` with `body`, keeping its mode. #5434 slice 9: through securewrite, so the temp is
   flushed before the rename and the folder after it (POSIX only): a crash cannot leave agy's settings at
   full length but zero-filled (#5431). Kept: born at the mode, then set to it on the fd (best effort now;
   it was a chmod), an atomic rename only (`atomicOnly`), no temp left on failure. Gained: the temp is
   created `wx`, so a link planted at its name is refused, not written through. `ownTempsOnly`: this is
   the person's folder, so only this file's own dead temps are reaped (the one new delete path there, as
   in engine/trust.js saveConfig); old `.kosmos-<pid>-<time>` leftovers are not reaped. securewrite sits
   beside this file in the engine folder, where the supervisor runs it from (bin/agent-supervisor.sh). */
function writeKeepingMode(target, body) {
  let mode = 0o600;
  try { mode = fs.statSync(target).mode & 0o777; } catch { /* new file: owner only, like agy's own */ }
  require('./securewrite').writeSecret(target, body, mode, { atomicOnly: true, ownTempsOnly: true });
}

/* Run this in its own process only (the supervisor does: node agytrust.js <folder>). Waiting on the
   lock blocks for up to LOCK_WAIT_MS, which would freeze the board if it were called in-process. */
function trustAgyFolder(dir, opts) {
  const home = opts && opts.home;
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return { ok: false, because: 'not an absolute folder' };
  // agy records the folder it runs in, resolved (a /tmp folder is /private/tmp). A folder that does
  // not exist yet cannot be resolved, and recording it as given might never match, so refuse.
  let real;
  try { real = fs.realpathSync(dir); } catch { return { ok: false, because: 'the agent folder does not exist yet' }; }
  const file = settingsPath(home);
  // A symlinked settings file is written through to its target, so the link stays a link. A link
  // whose target is gone is left alone rather than replaced by a plain file.
  let target = file;
  let isLink = false;
  try { isLink = fs.lstatSync(file).isSymbolicLink(); } catch { /* absent */ }
  if (isLink) {
    try { target = fs.realpathSync(file); } catch { return { ok: false, because: 'agy settings are a link to a file that is gone, so they were left alone' }; }
  }
  // kosmos#10803 slice 2: a test board never writes this computer's own agy settings (engine/testboardhome.js).
  if (require('./testboardhome').reachesRealHome(target)) return { ok: false, because: require('./testboardhome').refusal('this computer\'s own agy settings') };
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const held = lock(target);
  if (!held.release) return { ok: false, because: held.because };
  try {
    for (let i = 0; i < WRITE_TRIES; i++) {
      const r = readSettings(target);
      if (!r.settings) return { ok: false, because: r.because };
      const list = r.settings.trustedWorkspaces || [];
      if (list.includes(real)) return { ok: true, changed: i > 0 };
      const next = Object.assign({}, r.settings, { trustedWorkspaces: list.concat([real]) });
      writeKeepingMode(target, JSON.stringify(next, null, 2) + '\n');
      // Re-read: another writer outside the lock (agy itself) may have replaced the file meanwhile.
      const check = readSettings(target);
      if (check.settings && (check.settings.trustedWorkspaces || []).includes(real)) return { ok: true, changed: true };
    }
    return { ok: false, because: 'agy settings kept changing underneath, so the folder could not be added' };
  } finally {
    held.release();
  }
}

module.exports = { trustAgyFolder, settingsPath, agyHome, _lock: lock }; // _lock: for its test only

// The supervisor calls this as a script: node agytrust.js <folder>. It always exits 0 (the launch
// goes ahead either way), and says on stderr why it could not add the folder, for the agent's log.
if (require.main === module) {
  try {
    const r = trustAgyFolder(process.argv[2]);
    if (!r.ok) process.stderr.write(`agytrust: ${r.because}; agy may ask to trust this folder\n`);
    /* #4417: stdout says `trusted` only when the folder is in agy's trusted list, so the supervisor does not report an
       agy idle while it waits on its "trust this folder?" prompt. writeSync: process.exit right after an async write to a
       pipe can lose it, and a lost word here fails closed with nothing in the log. */
    else require('node:fs').writeSync(1, 'trusted\n');
  } catch (err) {
    process.stderr.write(`agytrust: ${err && err.message}; agy may ask to trust this folder\n`);
  }
  process.exit(0);
}
