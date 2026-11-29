'use strict';

/**
 * ONE writer for a file that holds a secret, so the ORDER cannot be got wrong
 * at the next call site.
 * (#5434: it also writes a person's own config files, the provider settings and hook files, for its
 * flush-before-rename; those callers pass the file's existing mode, null for the umask default, or an
 * explicit mode for a file they create, as trust.js passes 0600.)
 *
 * 🛑 THE DEFECT THIS EXISTS TO MAKE UNREACHABLE, measured rather than assumed:
 *
 *     fresh create with mode 0600                  -> 600
 *     pre-existing 644, rewritten with mode 0600   -> 644   <- SILENTLY IGNORED
 *
 * `writeFileSync(..., { mode })` applies the mode ON CREATE ONLY. So the shape
 * `writeFileSync(FILE, secret, { mode: 0o600 })` followed by a chmod puts the
 * secret bytes on disk at the OLD permissions and only tightens them afterwards.
 * Three modules were doing exactly that with plaintext credentials (#1787), and
 * `sendertoken.js` was doing it with agent tokens (#1761).
 *
 * ⭐ AND NO END-STATE ASSERTION CAN CATCH IT, which is why it survived. Both
 * orders end at 0600. #1470 recorded the same thing on the Rust side: a fix that
 * chmodded the destination after every rename also ends correct and PASSES.
 * Catching it needs observation from INSIDE the write, and the fd is the first
 * argument to `fs.writeFileSync`, so a stub can read `fs.fstatSync(fd).mode` at
 * the instant the bytes land. That is what the
 * `tightens BEFORE the bytes land` arm in `engine/securewrite.test.js` does.
 *
 * 📌 THE ARMS FOR THIS MODULE LIVE IN `engine/securewrite.test.js`, DIRECTLY,
 * rather than only reaching it through a consumer. `engine/sendertoken.test.js`
 * also exercises it through `mint()`, and that is useful, but coverage attached to
 * one consumer disappears silently if that consumer stops calling this module,
 * taking the other three callers' guarantees with it.
 *
 * Extracted from `engine/sendertoken.js` after #1776, rather than copied, so
 * there is one implementation and not two to drift.
 *
 * 🛑 CALLERS MUST CATCH. `writeSecret` throws, and on the token-door routes a throw
 * is worse than useless: `server.js` wraps those handlers in `.catch(() => …)` with
 * NO error binding, so a write failure reaches the operator as
 * "we could not read that request" — an unreadable-paste error, on a credential the
 * service just verified. Report it as a refusal in the caller's own shape instead.
 * ⚠️ Pre-existing for ENOSPC and EACCES, WIDENED by this module: `refuseSymlinkTarget` raises ERR_KOSMOS_SYMLINK, a
 * throw source the old in-place writes did not have, and (kosmos#9268, #9285, #9307) any write whose three atomic
 * attempts all fail, at least one of them refused because its temp name was not the opened file or already held a file,
 * raises ERR_KOSMOS_TEMP_SWAPPED, atomicOnly or not, unless a flush error ends the attempts first (that error is raised
 * instead, and the file is left as it was either way); its `planted` is true when an attempt found a file already at
 * its temp name (kosmos#9307). An atomicOnly caller could already get this code (when its last attempt was refused; now
 * when any was), so the widening that matters is for the callers without atomicOnly. No caller names this code (grep).
 * backupstate.js reads every code for its retry rule, and this one is not a retry code, so such a save is not retry
 * (refuseFollowedLink's doc). Each caller without atomicOnly, read to the catch that answers (kosmos#9309, at the time
 * of writing: a caller added since is not covered), takes it as it takes ENOSPC and EACCES: outbox, messages (both
 * writes), sendertoken (through mint, retire and retireLauncher), webhooks (its routes answer 503 with the code, not
 * the message, for any error coded by the disk or this module: webhookTrouble in server.js), the account stores
 * (Claude, Gemini and Grok keys, Qwen, Anthropic-compatible: the server routes catch), cloudflare, githubdevice and
 * tokendoor. The three token-door call sites catch the throw themselves; `sendertoken.writeTokens` does NOT, and relies
 * on `mint`, `retire` and `retireLauncher` catching one level up, which is true at one remove and worth knowing before
 * you check the call site and find nothing. `create.js` carries an older variant of the same pattern and is the
 * precedent for it (`trust.js` did too, until #5434 slice 6 moved it onto this writer).
 */

const fs = require('node:fs');
const path = require('node:path');
/* `threadId` is 0 on the main thread and unique per thread within a process. It
   is part of the reaper's identity because `process.pid` ALONE is shared across
   worker_threads: two live threads share a pid but have their own module-level
   STARTED, so pid+STARTED cannot tell a dead prior run from a live sibling. The
   pair (pid, threadId) names exactly one live thread; see reapOrphanTemps. */
const { threadId: THREAD } = require('node:worker_threads');

/* ⚠️ A KNOWN RESIDUE, DOCUMENTED RATHER THAN SWEPT, because the sweep is worse.
   A process that dies between the `wx` create and the rename leaves
   `<FILE>.kosmos-<pid>-<started>-<seq>.tmp` behind, holding the secret.

   ⚠️ THE ARGUMENT IS LIFECYCLE, NOT DISCLOSURE, and the disclosure framing is the
   weak half: the temp is 0600, owner-only, exactly the protection the credential
   file sitting legitimately beside it has, so a permissions objection can be waved
   away and the reviewer would be right.
   (For a config-file caller, #5434 slice 3, the temp is created at the file's own mode, the
   umask default, or an explicit mode for a file the caller creates (trust.js, 0600) instead; its
   content is a person's settings, not a secret.)

   🛑 THE REAL PROBLEM IS THAT A SECRET OUTLIVES ITS OWN REVOCATION. `forget()`
   unlinks `FILE` and nothing else, so a stale temp holds the OLD token past a
   revoke, past a re-connect, and past an uninstall (`install.uninstall-litter-1547
   .test.js` preserves `secrets/` deliberately), and NO CODE PATH WILL EVER REMOVE
   IT. That is genuinely new for these three modules: the old write-in-place code
   made no second copy. `sendertoken` has carried the identical exposure since #1776.

   📌 Real, and NARROW: it needs death in the window between the `wx` create and
   `renameSync`. (It was WIDER than that for eight review iterations: a write that
   failed after the create left the temp behind with no death at all, because the
   create-and-write was one call and `created` flipped after it. Fixed at the
   create; the arm "a temp whose write fails part way is removed" holds it.) Carded against this module rather than ridden onto the card that
   introduced it, because folding a reaper in here would ship an unreviewed delete
   path alongside a security fix.

   🛑 NOT SWEPT IN `secureDir`, AND THE REASON IS STRONGER THAN "we cannot prove we
   created it". A glob sweep would RECREATE THE DEFECT THIS MODULE EXISTS TO PREVENT.
   `secureDir` acts on the DIRECTORY, and a glob throws away the one thing the temp
   name carries. Two concurrent writers into `secrets/` (the board and a CLI, or two
   provider connects) then race:

       A's secureDir unlinks B's in-flight temp, between B's `wx` create and B's rename
       -> B's renameSync fails ENOENT
       -> B burns all three attempts
       -> B lands in the DESTRUCTIVE in-place fallback

   ⇒ That trades INERT litter for a LIVE path into the exact write this card closed.
   It is also why the unlink below is guarded on `created`, a flag meaning "this call
   made this file" - precisely what a directory sweep can never establish.

   ✅ THE HAZARD IS THE GLOB, NOT THE IDEA. The temp name is self-identifying, so a
   reaper CAN be safe: match the anchored `<file>.kosmos-<pid>-<started>-<seq>.tmp`
   shape and delete only entries whose `pid` is not alive (`process.kill(pid, 0)`
   throwing ESRCH), or whose pid is ours but whose `started` is not this process's.
   That is a checkable predicate rather than a guess. It belongs HERE, once per
   process, best-effort and never fatal - not on every `secureDir` call.

   ✅ DONE, #1793: `reapOrphanTemps` below implements exactly that predicate and
   `writeSecret` calls it once per target directory per process. It NEVER unlinks a
   temp whose pid is a live foreign process, so it cannot take a concurrent writer's
   in-flight temp - the race the glob would have created.

   📌 The unique name makes a leftover inert meanwhile: nothing ever asks for that
   name again, so it is a disclosure question and never a correctness one.

   #5434 slice 2: `reapDeadTempsOf(file)` applies the same predicate to ONE file's temps on
   every call, for a caller deleting that file (the provider account stores' forgetKey), so
   there a dead writer's temp no longer outlives the forget. The "NO CODE PATH" above is
   history for those callers; a temp whose dead writer's pid is now reused is still left. */

/* 🔑 pid ALONE IS NOT ENOUGH AND THIS REPO HAS PAID FOR LEARNING IT TWICE.
   (`trust.js` learned it first, at a `tempPath` of its own that it dropped when it moved onto
   this writer in #5434 slice 6.) A process that dies between create and rename leaves the
   temp behind, and the next process to draw that pid hits `wx` -> EEXIST FOREVER. Measured on #1776: one planted stale temp
   sent every later write down the in-place fallback, permanently, with no
   signal. With the start time and a counter a leftover is inert, because
   nothing ever asks for that name again. */
const STARTED = Date.now();
let SEQ = 0;
/* The `t<threadId>` segment carries which thread wrote it (see the require above).
   `t` is a literal so the segment cannot be confused with the numeric pid/started/
   seq, which is what lets the reaper's regex accept both this form and the older
   `pid-started-seq` form a prior release wrote. */
const tempPath = (target) => `${target}.kosmos-${process.pid}-t${THREAD}-${STARTED}-${++SEQ}.tmp`;

/* Anchored to the WHOLE name a temp can carry. The `t<threadId>` group is OPTIONAL
   so a temp written by a prior release (`<file>.kosmos-<pid>-<started>-<seq>.tmp`,
   no `t` segment) still matches and is treated as thread 0 (a prior release could
   only have written from the main thread). That suffix is unique to this module, so
   a match is by construction one of our temps and never a credential file. */
const TEMP_RE = /\.kosmos-(\d+)-(?:t(\d+)-)?(\d+)-\d+\.tmp$/;

/**
 * kosmos#9268: did this open land somewhere other than the temp name? On Windows a create-exclusive open can FOLLOW a
 * link planted at the name: Node maps `'wx'` to CREATE_NEW, and CreateFile follows a reparse point, so a dangling
 * link is not an existing file to it and the open creates the link's TARGET (measured on GitHub's Windows runner,
 * engine/trust.test.js). A POSIX O_CREAT|O_EXCL refuses a link itself.
 *
 * It refuses only on POSITIVE evidence that the name is not the file the fd holds, never because something could not
 * be read, so a mount whose stat answers are unusual (a share, a FUSE file system) still writes as before:
 *   - the name is gone, or is a link, or is not a regular file (where identities read, the two rules below refuse a
 *     folder first, measured on the Mac and on Windows; this one is for a mount where they do not);
 *   - the name has more than one hard link (a second name for the file would keep the secret readable there);
 *   - both device and inode are readable and nonzero on both sides, and differ (a name swapped after the open).
 * Compared as bigints, so a large Windows file index is exact.
 *
 * It only decides, and never closes the fd: the caller closes it at one place, then removeMadeFile removes the file
 * this open made when the name is still a link to it (same device and inode, still empty): it holds nothing, and
 * leaving it would leave a file where somebody else chose. Returns null to go on, or the verdict to refuse with.
 *
 * What a refusal leaves (kosmos#9285): whatever was planted at the temp name (a link, a swapped-in file, a second hard
 * link, a folder) stays, because the name is never touched; a later process's reaper unlinks a planted file or link,
 * once this writer has ended, since it carries a temp name, but cannot remove a planted folder, which stays. After a
 * followed link (Windows), when the name is no longer a link to the made file (swapped, removed, or a second hard link
 * to it), the made file stays where the link pointed, empty, since nothing is ever written to it; that name is not a
 * temp name, so nothing reaps it. On POSIX the open refuses a link, so the made file is the temp name itself
 * (kosmos#9309): removed or replaced, it is left with no name and goes when the fd closes; renamed away, it keeps the
 * new name, empty, unless a symbolic link to it is then planted at the temp name, when it is unlinked as on Windows (a
 * hard link planted there instead leaves it with both names); with a
 * second hard link, it keeps both names, empty, the temp name until a later process's reaper unlinks it and the other
 * one, chosen by whoever made the link, for good.
 *
 * Not closed, and accepted:
 *   - the check runs once, right after the open, so a name swapped between it and the rename still goes over the
 *     config. That window is the rename's own (it takes a path) and was there before #9268 on every platform.
 *   - on Windows, somebody who can write in the config's folder can plant the link, let the open follow it, and move
 *     the made file back to the temp name before this check (Windows lets a file held open be renamed). The name is
 *     then the opened file and passes, and the saved config keeps the access list it was created with where the link
 *     pointed. Closing it needs the file's own access list set or checked at the open; that is not done here.
 *   - (kosmos#9285) when the three atomic attempts all fail and at least one was refused this way, the write throws
 *     ERR_KOSMOS_TEMP_SWAPPED and the file is left as it was, for every caller, atomicOnly or not: it never takes the
 *     in-place fallback (a flush error on a later attempt ends the attempts first and is thrown instead, with no
 *     fallback either). A refusal is positive evidence that somebody is planting in the folder (the temp names are
 *     guessable; a plain file planted at a name is the same evidence, and counts too since kosmos#9307, below), and on
 *     Windows that fallback has no O_NOFOLLOW (refuseSymlinkTarget checks the config, then opens it), so falling back
 *     would hand the same person a race at the config itself. On no measured mount does an ordinary save see a SWAP
 *     refusal (the Mac, GitHub's Windows runner, a Linux container); the plain-file case is not measured on a network
 *     mount (below). The cost is wider than three such refusals: ONE is enough when the other two attempts fail for
 *     any reason, so a sync client or antivirus that moved one fresh temp, with two renames failing EPERM (the usual
 *     reason Windows reaches the fallback), now fails that save rather than rewrite in place. And on a mount whose
 *     fstat and lstat answers disagree every time (another device or inode, or a link count above one), every attempt
 *     is refused, so every such save there fails, every time. kosmos#9308 measured ordinary saves on APFS, HFS+, FAT32,
 *     exFAT and an iCloud Drive folder (local APFS underneath): none refused. Not measured: SMB, NFS, AFP and WebDAV
 *     shares, FUSE, File Provider folders, Linux file systems and container or VM shares, WSL's drvfs, Windows shares;
 *     a save with a refused temp now leaves a board log line (logRefusals; at most one per file and outcome per 10
 *     minutes) so a refusal there is seen. Three
 *     failures with no such refusal fall back as before.
 *   - (kosmos#9307) anything already at a fresh temp name (a plain file, a directory, a dangling link on POSIX) counts
 *     as such a refusal too: the create fails EEXIST.
 *     The name carries this process's pid, thread, start time and a sequence number, so there are four
 *     honest routes: a crashed earlier process with the same pid, thread AND start millisecond (the reaper cannot remove its
 *     temp: it reads it as this process's own); a second copy of this module loaded in the same thread and millisecond
 *     (a cleared require cache restarts the sequence) finding a temp a failed unlink left; a network mount that
 *     resends an exclusive create after a lost reply and answers EEXIST for the file it just made; or two containers
 *     with their own pid namespaces sharing the folder, the same small pid on thread 0 started in the same millisecond.
 *     All four are near impossible, and each fails that save only when the other two attempts also fail, for any reason (one EEXIST and a clean next
 *     attempt still saves). So three plain files planted at the three names no longer reach the in-place fallback (or
 *     its Windows race at the config). The module's own tests reach the fallback with EPERM now. A caller then sees
 *     ERR_KOSMOS_TEMP_SWAPPED, not the other attempts' own errors (ENOSPC, EACCES): only the last attempt's error rides
 *     along, as `lastAttempt` (a plant itself when it came last), and earlier ones are not kept.
 *     At least one caller branches on them: engine/backupstate.js marks a failed state save `retry` on EPERM or EACCES, so a
 *     save refused this way is not retried at once (as for a swap since #9285). That is meant: somebody is planting,
 *     and a prompt retry would only draw three more guessable names. githubdevice.js shows the code to a person, and
 *     shows this one.
 *     NOT closed: plant shapes that fail the create with another code. On Windows a file held open and marked for
 *     deletion makes the create fail EPERM, not EEXIST, and EPERM is also the ordinary reason a Windows save reaches the
 *     fallback (antivirus, a sync client), so it cannot count as a plant; and on POSIX a temp unlinked between the
 *     create and the rename fails the rename ENOENT, a race in the rename window accepted above. Carded as kosmos#9325.
 * This closes the larger gap Windows added: the open following a planted link, with nobody racing it.
 */
function refuseFollowedLink(tmp, fd) {
  let made = null;
  let named = null;
  let gone = false;
  try { made = fs.fstatSync(fd, { bigint: true }); } catch { made = null; }
  // Only ENOENT says the name is gone; any other lstat error (EACCES, EPERM) is not evidence, so the write goes on.
  try { named = fs.lstatSync(tmp, { bigint: true }); } catch (err) { gone = !!(err && err.code === 'ENOENT'); }
  const known = (st) => st && st.dev !== 0n && st.ino !== 0n;
  const sameFile = (st) => known(made) && known(st) && st.dev === made.dev && st.ino === made.ino;
  let refuse = gone;
  let why = gone ? 'the temp name is gone' : '';   // kosmos#9308: which rule refused, for the board log line
  if (named) {
    if (named.isSymbolicLink()) { refuse = true; why = 'the temp name is a link'; }
    else if (!named.isFile()) { refuse = true; why = 'the temp name is not a regular file'; }
    else if (named.nlink > 1n) { refuse = true; why = 'the temp has more than one hard link'; }
    else if (known(made) && known(named) && !sameFile(named)) { refuse = true; why = 'the temp name is another file than the one opened'; }
  }
  if (!refuse) return null;
  /* The made file to remove, checked here while the fd still holds it open, so its inode cannot be freed and reused
     under the comparison. A junction or a folder link at the name is a link to lstat too, so it is refused above. */
  let target = null;
  if (named && named.isSymbolicLink()) {
    try {
      const at = fs.realpathSync(tmp);
      const there = fs.lstatSync(at, { bigint: true });
      if (there.isFile() && sameFile(there) && there.size === 0n) target = at;
    } catch { target = null; }
  }
  return { target, sameFile, why };
}

/* kosmos#9308: a save that had a temp refused leaves ONE board log line, so a refusal on a mount nobody measured (an
   SMB or NFS share, FUSE, a OneDrive-style folder) is seen rather than guessed: the file's base name only (a home path
   is not logged), each refused attempt's rule, and how the save ended; never the data. A mount that refuses every save
   would write that line on every save of a file the board saves often, so one file logs at most once per
   REFUSAL_LOG_EVERY_MS and the next line counts what was held back. Best effort: logging must not change the write. */
const REFUSAL_LOG_EVERY_MS = 10 * 60 * 1000;
const refusalLogged = new Map();   // full path + outcome -> { at, held }; the path is a key here only, never logged
function logRefusals(file, whys, ended, failed) {
  try {
    const base = path.basename(String(file));
    const now = Date.now();
    // review 2: keyed by the full path, so two config.json files in two folders do not share a slot, and by whether the
    // save failed, so a line about a save that went through cannot hide one about a save that failed.
    const key = String(file) + (failed ? '\0failed' : '\0saved');
    const seen = refusalLogged.get(key);
    if (seen && now >= seen.at && now - seen.at < REFUSAL_LOG_EVERY_MS) { seen.held += 1; return; }   // a clock stepped back: log
    const held = seen && seen.held ? `; ${seen.held} more such save${seen.held === 1 ? '' : 's'} of this file since the last line` : '';
    refusalLogged.set(key, { at: now, held: 0 });
    /* A long-running board: past 256 entries, drop those past their window that hold back nothing, and those holding a
       count that are three windows old (that file was not refused again, so its count would never be printed). The map
       then stays bounded by the files refused within about three windows. */
    if (refusalLogged.size > 256) {
      for (const [k, v] of refusalLogged) {
        const age = now - v.at;
        if (k !== key && (age < 0 || age >= (v.held ? 3 : 1) * REFUSAL_LOG_EVERY_MS)) refusalLogged.delete(k);
      }
    }
    console.error(`securewrite: ${whys.length} temp${whys.length === 1 ? '' : 's'} refused for ${base} (${whys.join('; ')}), and ${ended}${held} (kosmos#9308)`);
  } catch { /* best effort */ }
}

/* kosmos#9268: after the fd is closed, remove the file a refused open made, checked once more just before the unlink,
   because the unlink takes a path: a different file renamed onto it after refuseFollowedLink's check fails this one.
   A rename between this check and the unlink is not closed; only somebody who can already write where the link
   pointed could make it. The emptiness test is defence in depth: on every path here the made file has had nothing
   written to it. */
function removeMadeFile(verdict) {
  if (!verdict || !verdict.target) return;
  try {
    const still = fs.lstatSync(verdict.target, { bigint: true });
    if (still.isFile() && verdict.sameFile(still) && still.size === 0n) fs.unlinkSync(verdict.target);
  } catch { /* it stays; it holds nothing */ }
}

/* Directories already swept this process, so the reap runs once per directory per
   process rather than on every write. Cleared by nothing: a process lives once. */
const reapedDirs = new Set();

/**
 * 🛑 #1793: REMOVE ORPHAN TEMPS A DEATH IN THE CREATE->RENAME WINDOW LEFT BEHIND.
 *
 * A process that dies between `openSync(tmp,'wx')` and `renameSync(tmp,file)` leaves
 * a `<file>.kosmos-<pid>-<started>-<seq>.tmp` holding the secret, which `forget()`
 * never removes - so a stale token outlives its own revoke, re-connect and uninstall.
 * (The account stores' forgetKey now reaps them too, via reapDeadTempsOf, #5434.)
 *
 * ✅ SAFE BECAUSE IT DELETES ONLY A TEMP IT CAN PROVE IS DEAD, never one that might
 * still be renamed into place. A temp is reaped iff:
 *   - it is from OUR (pid, threadId) but a different `started` - the current
 *     (pid, threadId) thread is us with THIS STARTED, and (pid, threadId) names
 *     exactly one thread, so a different STARTED for it can only be a prior process
 *     that reused our pid; certainly dead, or
 *   - its pid is a FOREIGN process that is provably gone (`process.kill(pid,0)` throws
 *     ESRCH). EPERM means alive-but-not-ours, so we LEAVE it.
 * 🛑 THE threadId IS LOAD-BEARING, NOT DECORATION. process.pid is SHARED across
 * worker_threads, so without it a same-pid temp from a LIVE sibling thread (its own
 * STARTED) reads as "a prior run of us" and gets deleted mid-write - the exact
 * concurrent-writer race this reaper exists to avoid. With it, a same-pid temp whose
 * threadId is NOT ours is left, because it may be a live sibling. (No worker_threads
 * use exists in-tree today; this keeps the invariant true if one is ever added.)
 * Our own current temps ((pid, threadId) ours && started === STARTED) are skipped, a
 * foreign LIVE pid is skipped, and a reused-pid orphan (dead writer, its pid now a
 * live stranger) reads alive and is LEFT - all erring toward inert litter over a
 * wrong delete.
 *
 * ⚠️ BEST-EFFORT AND NEVER FATAL. A measurement/hardening pass must not break a write:
 * every fs call here is caught, and the caller runs whether or not this did anything.
 */
function reapOrphanTemps(dir) {
  if (reapedDirs.has(dir)) return;
  reapedDirs.add(dir);
  reapDeadTemps(dir, () => true);
}

/* #5434 slice 2: remove the dead temps of ONE file, every time it is called (not once per directory
   like the reap above), by the same proof of death. For a caller that is deleting `file` itself, such
   as an account's forgetKey: a temp a crash left between create and rename holds the same secret, and
   without this it outlived the forget until some later write into that folder. Best effort, never
   throws. */
function reapDeadTempsOf(file) {
  // Anchored at both ends to this file's own temp shape, so a sibling whose NAME starts like a temp
  // of this file (`<file>.kosmos-x`) is never a candidate.
  const own = new RegExp('^' + path.basename(file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.kosmos-\\d+-(?:t\\d+-)?\\d+-\\d+\\.tmp$');
  reapDeadTemps(path.dirname(file), (name) => own.test(name));
}

function reapDeadTemps(dir, wanted) {
  let entries;
  try { entries = fs.readdirSync(dir); } catch { return; /* dir gone / unreadable: nothing to reap */ }
  for (const name of entries) {
    if (!wanted(name)) continue;
    if (tempWriterGone(name) === true) { try { fs.unlinkSync(path.join(dir, name)); } catch { /* best-effort */ } }
  }
}

/* Whether the writer of the temp `name` is provably gone: true (gone, the temp is stale), false (alive, or not
   provable), null (not a temp of this writer's shape). The one rule, shared by reapDeadTemps and the #5418 tool. */
function tempWriterGone(name) {
  const m = TEMP_RE.exec(String(name));
  if (!m) return null;
  const pid = Number(m[1]);
  /* No `t` segment (a prior release's temp) means the main thread wrote it. */
  const tid = m[2] === undefined ? 0 : Number(m[2]);
  const started = Number(m[3]);
  let stale;
  if (pid === process.pid) {
    /* (pid, threadId) names one thread; ours has THIS STARTED. A temp claiming a
       DIFFERENT thread of our pid may be a live sibling worker, so we leave it.
       Only our own (pid, threadId) with a different STARTED is a certain prior run. */
    stale = tid === THREAD && started !== STARTED;
  } else {
    /* A foreign pid: stale only if provably dead. `kill(pid,0)` succeeds (alive) or
       throws EPERM (alive, foreign owner) or ESRCH (no such process). A reused pid
       reads alive and we leave its temp rather than risk a live writer's. */
    stale = false;
    try { process.kill(pid, 0); } catch (e) { stale = e && e.code === 'ESRCH'; }
  }
  return stale;
}

/**
 * Refuse to write through a symlink planted at `file`.
 *
 * 🛑 CALL THIS WITH `undefined` AND MEAN IT. Passing a real `O_NOFOLLOW` makes
 * this return immediately, because the kernel enforces the flag at open time
 * instead. That is fine on macOS and it is why deleting the CALL to this
 * function left #1776's suite fully green: on the platform we test, the call did
 * nothing, so no assertion about behaviour could see it. `O_NOFOLLOW` is
 * UNDEFINED on win32, where this hand check is the entire defence.
 *
 * ⚠️ IT HAD ZERO COVERAGE UNTIL IT WAS A FUNCTION, and that is the whole reason it
 * is one. `fs.constants.O_NOFOLLOW` is NON-CONFIGURABLE, so no test can delete it
 * from the environment: the suite stayed fully green with this entire branch
 * removed. A matrix row reading "with the constant forced undefined" describes a
 * MANUAL mutation, not something the suite performs, and crediting it was
 * overclaiming. Extracting it is what let an arm call it directly with `undefined`.
 *
 * 📌 TOCTOU IS ACCEPTED HERE, deliberately: this checks, then the caller opens. The
 * window is narrower than having no check at all, and on win32 creating a symlink
 * needs privilege. `O_NOFOLLOW` on the open is the atomic half where it exists;
 * this is the portable half where it does not.
 */
function refuseSymlinkTarget(file, nofollow) {
  if (nofollow !== undefined) return; // the kernel enforces it via O_NOFOLLOW
  let st = null;
  try { st = fs.lstatSync(file); } catch { return; } // absent: nothing to follow
  if (st.isSymbolicLink()) {
    const e = new Error(`refusing to write a secret through a symlink at ${file}`);
    /* 🛑 A DISTINCT CODE, NOT `ELOOP`, AND THE REASON IS A CONFLICT BETWEEN TWO
       REQUIREMENTS THAT ONLY SHOWED UP WHEN BOTH WERE SATISFIED.
       The operator-facing strings report `err.code` and NOT `err.message`, because
       the message carries the absolute path of the credential file. But on macOS the
       KERNEL also refuses a symlink, with `ELOOP` - so if ours were `ELOOP` too, the
       code could no longer tell our refusal from the kernel's, and that distinction
       is the entire guard for the win32 path where there IS no kernel refusal.
       ⇒ A distinct code satisfies both: it discriminates, and it leaks nothing. The
       MESSAGE keeps the path, because it goes to logs and to `cause`, not to a
       person. */
    e.code = 'ERR_KOSMOS_SYMLINK';
    throw e;
  }
}

/**
 * Create `dir` and make sure it is actually at `mode`, not merely asked to be.
 *
 * `mkdirSync`'s mode is create-only too, so a directory that already exists at
 * 0755 stays there. That is #1763, and it matters even when every file inside is
 * 0600: a loose directory discloses the FILENAMES.
 */
/* ⚠️ A SYMLINKED DIRECTORY IS NOT REFUSED HERE, AND THAT IS A DELIBERATE GAP.
   `mkdirSync(dir, { recursive: true })` is a no-op when `dir` is an existing symlink
   to a directory, and `chmodSync` follows it, so the secret is written inside an
   attacker-chosen directory. `writeSecret`'s `lstat` only inspects the FINAL path
   component, so it does not notice.
   ⇒ NOT refused, because a deliberately symlinked store is a plausible real
   deployment (an operator moving `~/Library/Application Support/...` to another
   volume), and refusing would break it with no way to opt back in. Refusing a
   symlinked FILE is safe because nothing legitimately does that; refusing a
   symlinked DIRECTORY is not the same call.
   📌 Pre-existing at all four call sites, and now concentrated in one place, which
   is the argument for fixing it here rather than four times. Carded. */
function secureDir(dir, mode) {
  fs.mkdirSync(dir, { recursive: true, mode });
  /* Best effort on purpose: a directory we cannot chmod is still better than
     refusing the write outright. (Not the same rationale as the chmod on the temp
     below, which is about a restrictive umask clearing the owner bits.) */
  try { fs.chmodSync(dir, mode); } catch { /* see above */ }
}

/* #5434: flush `fd` to disk. A file system that cannot flush at all is skipped, so the write still
   takes its usual path: EINVAL, ENOTSUP, EOPNOTSUPP, ENOSYS everywhere, and on Windows only EPERM
   and EISDIR (some Windows handles and volumes refuse the flush that way; libuv reports
   ERROR_INVALID_FUNCTION from FlushFileBuffers as EISDIR; those writes worked before #5434).
   Premise, not measured: that on these writable handles a Windows EPERM means "cannot flush"
   rather than a real refusal (antivirus, a sharing violation). If it is a refusal, skipping it
   leaves that write exactly as durable as before #5434, never less.
   Any other error, for example EIO, ENOSPC or EDQUOT (on a mount that reports a failed write
   late, this is where it shows), is thrown (marked `flushFailed`, for callers and tests); the atomic path below
   records it in its local `flushError` and stops at once, so the old file stays as it was: no
   retry (a space or quota error would only recur) and no in-place fallback (the one path that
   truncates the live file). This covers errors the FLUSH reports. The same errors reported by a
   write or a close keep main's behaviour (retries, then the fallback); that is a later slice of
   #5434, not this one. */
const FLUSH_UNSUPPORTED = new Set(['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS']);
function flushOrThrow(fd) {
  try { fs.fsyncSync(fd); } catch (e) {
    if (e && (FLUSH_UNSUPPORTED.has(e.code) || (process.platform === 'win32' && (e.code === 'EPERM' || e.code === 'EISDIR')))) return;
    if (e && typeof e === 'object') { try { e.flushFailed = true; } catch { /* frozen */ } }
    throw e;
  }
}

/* #5434: flush a directory so a rename into it survives a crash. Not on Windows, where Node
   cannot flush a directory (the file's own flush, FlushFileBuffers there, is the part #5431
   needs). Best effort everywhere: it never throws. */
function syncDir(dir) {
  if (process.platform === 'win32') return;
  let fd = null;
  try { fd = fs.openSync(dir, 'r'); fs.fsyncSync(fd); } catch { /* best effort */ }
  finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } } }
}

/**
 * Write `data` to `file` at `mode`, so that `file` is never briefly loose and
 * never partially written.
 *
 * Throws on failure. On the fallback path a failure leaves the previous contents
 * in place where it can, because the alternative is destroying what it failed to
 * replace. #5434: the new contents are flushed to disk before they replace the old.
 * On the atomic path, a refused flush (any error but "cannot flush", for example EIO,
 * ENOSPC or EDQUOT) throws at once and the
 * old file is left as it was (no retry, no fallback; securewrite.fsync-5434.test.js).
 * On the in-place fallback a refused flush comes after the truncate, so the old
 * contents survive only through that path's best-effort restore; with no old
 * contents to restore (no file, or one that could not be read) the new, unflushed
 * contents stay, as a failed write on that path always left them. Not unlinked: an
 * unreadable old file looks the same, and unlinking would delete it.
 *
 * `opts.atomicOnly` (#5434 slice 2): never take the in-place fallback; when all three atomic
 * attempts fail, throw the last attempt's error and leave the file as it was. For a file that
 * is not a secret and holds other content a failed write must never empty (an account's Claude
 * settings.json), where failing the save beats rewriting it in place.
 *
 * Without atomicOnly the fallback is skipped in one case too (kosmos#9285): when at least one of the
 * three failed attempts was refused because its temp name was not the opened file, or (kosmos#9307) already held a
 * file, the write throws ERR_KOSMOS_TEMP_SWAPPED and leaves the file as it was (refuseFollowedLink's doc says why),
 * unless a flush error on a later attempt ends the attempts first: that error is thrown instead, with no fallback
 * either way.
 *
 * `opts.ownTempsOnly` (#5434 slice 3): before writing, reap only this file's own dead temps rather
 * than sweeping the whole folder once per process. For a folder Kosmos does not own. Not cached: it
 * reads the folder on every save, which is fine at a once-per-birth or once-per-launch call rate (an unchanged file
 * returns before saving).
 *
 * `mode` null or undefined WITH `opts.umaskDefault` (#5434 slice 3): create at the process umask
 * default (0666 less the umask) and set no mode, exactly as a plain writeFileSync would. This is
 * for callers that write a person's own config file: they keep an existing file's mode by passing
 * it, and must not choose a mode for a new one. Without `opts.umaskDefault` a missing mode throws a
 * TypeError, so a secret caller cannot loosen a file by a slip; a new caller must pass a mode or
 * opt in (every caller in this tree does, checked when this was added).
 */
function writeSecret(file, data, mode, opts) {
  const exactMode = mode !== null && mode !== undefined;
  /* A missing mode is an error unless the caller chose the umask default (#5434 slice 3): a secret
     caller that drops its mode by mistake must fail, never land at 0644. */
  if (!exactMode && !(opts && opts.umaskDefault)) {
    throw new TypeError('writeSecret: no mode given (pass a mode, or opts.umaskDefault for a person\'s own config file)');
  }
  const createMode = exactMode ? mode : 0o666;
  if (opts && opts.ownTempsOnly) {
    // #5434 slice 3: a person's own config folder. Reap only THIS file's dead temps, every call,
    // never a folder-wide sweep of a folder Kosmos does not own.
    reapDeadTempsOf(file);
  } else {
    /* #1793: sweep this target's directory of orphan temps a prior death left behind,
       once per directory per process, before we add our own. Best-effort: it never
       throws, and it deletes only a temp it can prove is dead (see reapOrphanTemps),
       so it cannot take a concurrent writer's in-flight temp. */
    reapOrphanTemps(path.dirname(file));
  }
  /* Up to three attempts at the atomic path before abandoning it. `++SEQ` gives
     a fresh name each time, so the one realistic trigger after the unique-name
     fix, an EEXIST from a PLANTED file, cannot recur on the next name. This is
     what keeps the destructive fallback essentially unreachable rather than
     merely rare. Somebody planting at each guessable name can still refuse every
     one: with links (kosmos#9268) or plain files (kosmos#9307) that never falls back
     (#9285; refuseFollowedLink's doc). */
  let lastAtomicError = null;
  let swappedAttempts = 0;   // kosmos#9285: attempts refused because the temp name was not the opened file
  const refusalWhys = [];   // kosmos#9308: each refused attempt's rule, for the one log line (logRefusals)
  let firstSwap = null;      // the first of them, kept as the refusal's cause (the last error may be another kind)
  let plantedAttempts = 0;   // kosmos#9307: those of them that found a file already at the temp name
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const tmp = tempPath(file);
    let created = false;
    let flushError = null;   // #5434: set when the disk refused the flush (see flushOrThrow)
    try {
      /* `wx` refuses rather than reusing anything already at the temp path. On POSIX it also refuses a
         symlink planted there; on Windows it can follow one, which refuseFollowedLink catches (kosmos#9268). */
      /* 🛑 CREATE AND WRITE ARE TWO CALLS, ON PURPOSE. This was one
         `writeFileSync(tmp, data, { flag: 'wx', mode })` with `created = true`
         AFTER it, and that call both creates and writes: a write that fails after
         the create (ENOSPC mid-write, the realistic case) left `created` false, so
         the catch below never unlinked the temp. Measured on a scratch copy: three
         attempts, three 0600 temps each holding the first bytes of the NEW secret,
         then the fallback succeeded and the caller saw a clean write. The header's
         "needs death in the window" claim was false until this: no death needed.
         The flag flips the instant the open returns and the name is confirmed to be
         the opened file (kosmos#9268), which is when "we created it" is a fact rather
         than a proxy. */
      let tfd;
      try { tfd = fs.openSync(tmp, 'wx', createMode); }
      catch (e) {
        /* kosmos#9307: something is already at a FRESH temp name (pid, thread, start time and a sequence number). Short of
           four near-impossible routes (refuseFollowedLink's doc names them) it was planted, and three plants would reach
           the in-place fallback (on Windows, a race at the config itself). So it counts as a refusal, as a swapped name
           does. */
        if (e && e.code === 'EEXIST') {
          throw Object.assign(new Error('a file was already at a fresh temp name'), { code: 'ERR_KOSMOS_TEMP_SWAPPED', planted: true, why: 'a file was already at a fresh temp name', cause: e });
        }
        throw e;
      }
      // kosmos#9268: refused, the next attempt takes a fresh name
      let verdict;
      try { verdict = refuseFollowedLink(tmp, tfd); }
      catch (e) { try { fs.closeSync(tfd); } catch { /* the error stands */ } throw e; }   // it never closes, so this is the one close
      if (verdict) {
        try { fs.closeSync(tfd); } catch { /* the refusal stands */ }   // the one close on a refusal
        removeMadeFile(verdict);
        throw Object.assign(new Error('the temp name is not the file this write opened'), { code: 'ERR_KOSMOS_TEMP_SWAPPED', why: verdict.why });
      }
      created = true;
      try {
        /* 🛑 BEST EFFORT, AND IT MUST NOT BE FATAL. A chmod failure here (NFS
           foreign owner, some FUSE and SMB mounts) once discarded the atomic
           path for the in-place fallback and produced the exact defect this
           module exists to prevent, with `ok:true` and no signal. It also buys
           nothing: the temp was created `wx` at `mode`, so it is already at most
           `mode` and this only ever restores owner bits a restrictive umask
           cleared. Measured, four umasks with `flag:'wx', mode:0600`:
           0000 -> 600, 0022 -> 600, 0077 -> 600, and 0600 -> 0. The last case is
           the real job. On the fd now, so there is no path to swap under it.
           With no mode (umaskDefault, #5434) both this chmod and the fallback's are skipped: the temp
           is created at 0666 less the umask and stays there, like a plain writeFileSync. */
        if (exactMode) { try { fs.fchmodSync(tfd, mode); } catch { /* best effort, see above */ } }
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
        let off = 0;
        while (off < buf.length) {
          const n = fs.writeSync(tfd, buf, off, buf.length - off, off);
          if (!(n > 0)) throw Object.assign(new Error('short write on the temp'), { code: 'EIO' });
          off += n;
        }
        /* #5434: the bytes reach the disk BEFORE the rename makes them the file. Without this a
           crash can leave the renamed file at full length with zeroed contents (found on a
           Windows box after repeated crashes, #5431). See flushOrThrow for which errors count. */
        // Cost: a synchronous flush on the caller's thread, the board's event loop for most callers
        // (about 8 ms on this Mac's SSD, unmeasured on a slow disk; #5434's plan).
        try { flushOrThrow(tfd); } catch (e) { flushError = e; throw e; }
      } finally {
        /* With a flush error pending, a close that fails too (NFS often repeats the EIO there) must
           not replace it: `flushError` is what stops the loop below. */
        if (flushError) { try { fs.closeSync(tfd); } catch { /* the flush error stands */ } }
        else fs.closeSync(tfd);
      }
      /* rename is atomic, and it REPLACES a symlink at the target rather than
         following it. */
      fs.renameSync(tmp, file);
      syncDir(path.dirname(file));   // #5434: the rename itself, made durable where the platform allows
      if (refusalWhys.length) logRefusals(file, refusalWhys, 'a later attempt saved it', false);
      return;
    } catch (err) {
      /* Keep WHY the atomic path was abandoned, so it is not lost behind the
         fallback's own error when BOTH fail.
         ⚠️ SCOPED HONESTLY, because an earlier version of this comment claimed more
         than the code does: when the fallback SUCCEEDS this reason is still
         discarded, so a persistent EXDEV or EPERM remains invisible to the caller.
         Attaching it there would mean reporting an error on a successful write, which
         is worse. Surfacing it needs a channel this function does not have (a warning
         on the result, or a log line), and that is a caller-shaped change rather than
         a writer-shaped one. Not done here (kosmos#9308 logs a REFUSED temp only, not a fallback's reason). */
      const earlierAtomicError = lastAtomicError;   // #5434: an earlier attempt's, for the early exit below
      lastAtomicError = err;
      if (err && err.code === 'ERR_KOSMOS_TEMP_SWAPPED') { swappedAttempts += 1; firstSwap = firstSwap || err; if (err.planted) plantedAttempts += 1; refusalWhys.push(err.why || 'refused'); }
      /* ⚠️ ONLY REMOVE A TEMP WE CREATED. `wx` means a pre-existing file makes
         the write throw, and unlinking then would delete somebody else's file.
         `created` is the FACT, and it is set the instant the open returns and the
         name is confirmed to be the opened file (kosmos#9268: on Windows a refused
         name may be a planted link, never ours to unlink), so a
         failure in the write, the chmod or the rename all find it true; an
         `err.code !== 'EEXIST'` test is a PROXY for it and misses an EEXIST from
         the chmod or the rename. */
      if (created) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } }
      // #5434: the disk refused the flush; keep the old file (see flushOrThrow).
      if (flushError) {   // the same condition the close above used, so the two cannot disagree
        if (refusalWhys.length) logRefusals(file, refusalWhys, `the save failed on a flush error (${(flushError && flushError.code) || 'unknown'})`, true);
        if (earlierAtomicError && typeof flushError === 'object' && !flushError.cause) { try { flushError.cause = earlierAtomicError; } catch { /* frozen */ } }
        throw flushError;
      }
    }
  }

  // kosmos#9285: any attempt refused for a swapped temp name, or (kosmos#9307) one that found a file already at its
  // fresh name, means somebody is planting; never fall back then.
  if (swappedAttempts > 0) {   // one shape every time: the first swap as the cause, the last attempt's error beside it
    // review 2: when the LAST attempt failed for its own reason (ENOSPC, say), the line names it too
    const lastOwn = lastAtomicError && lastAtomicError.code !== 'ERR_KOSMOS_TEMP_SWAPPED' ? ` (the last attempt failed with ${lastAtomicError.code || 'an error'})` : '';
    logRefusals(file, refusalWhys, `the save was refused, the file left as it was${lastOwn}`, true);
    throw Object.assign(new Error('the temp names were refused: one was not the file this write opened, or already held a file'),
      { code: 'ERR_KOSMOS_TEMP_SWAPPED', cause: firstSwap, lastAttempt: lastAtomicError, planted: plantedAttempts > 0 });
  }
  if (opts && opts.atomicOnly) throw lastAtomicError;   // #5434: the caller asked for no in-place rewrite

  /* The in-place fallback. It exists so a write that cannot take the atomic path
     fails soft rather than outright, and every line of it is defensive. */
  const NOFOLLOW = fs.constants.O_NOFOLLOW;
  /* ⚠️ THIS THROWS, AND IT USED TO THROW FROM OUTSIDE THE try BELOW, so on the symlink
     branch `lastAtomicError` was silently dropped and the comment above claiming it is
     attached "when BOTH fail" was untrue of exactly that path. Attach it here. */
  try {
    refuseSymlinkTarget(file, undefined);
  } catch (err) {
    if (lastAtomicError && err && !err.cause) { try { err.cause = lastAtomicError; } catch { /* frozen */ } }
    throw err;
  }

  /* 🛑 CAPTURE WHAT WE ARE ABOUT TO TRUNCATE. `O_TRUNC` empties the file at
     OPEN, so a write that then fails leaves NOTHING. Measured on #1776 before
     this existed: three live tokens went to zero and a token minted seconds
     earlier stopped resolving. ENOSPC is both the realistic reason that write
     fails AND a realistic reason the atomic path failed, so they are correlated
     rather than independent. */
  let prior = null;
  try { prior = fs.readFileSync(file); } catch { /* absent: nothing to preserve */ }
  let fd = null;
  let wrote = false;
  try {
    fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT
      | fs.constants.O_TRUNC | (NOFOLLOW || 0), createMode);
    /* 🛑 TIGHTEN BEFORE THE BYTES LAND, NOT AFTER. This is the window the whole
       module exists for, and `fchmodSync` on the SAME fd has no TOCTOU, so there
       is no reason to do it second.
       ⚠️ BEST EFFORT, AND THE COST IS NAMED: if this chmod throws on a pre-existing
       LOOSE file (NFS foreign owner, some FUSE and SMB mounts), the secret lands at
       the loose mode with no signal to the caller. sendertoken.js measured exactly
       that before the extraction (`mint.ok=true, file stayed 0644, NO signal`), and
       this module inherits it rather than fixing it: refusing here would truncate
       the file first (O_TRUNC is already applied) and then leave the person unable
       to connect at all on such a mount, which is worse than loose-on-a-mount-they-
       chose. No arm pins it, deliberately: an arm that asserts a secret may land
       loose would read as a promise. Pre-existing on main, carried, not hidden. */
    if (exactMode) { try { fs.fchmodSync(fd, mode); } catch { /* best effort, cost named above */ } }
    fs.writeFileSync(fd, data);
    flushOrThrow(fd);   // #5434: a real flush error lands in the restore below, as a failed write does
    wrote = true;
  } catch (err) {
    /* The fallback failed too. Attach why the ATOMIC path was abandoned, so a
       persistent EXDEV or EPERM is not lost behind the fallback's own error. */
    if (lastAtomicError && err && !err.cause) { try { err.cause = lastAtomicError; } catch { /* frozen */ } }
    throw err;
  } finally {
    /* 🛑 GATE THE RESTORE ON `fd`, NOT ON `wrote`. If `openSync` threw, NOTHING was
       truncated and there is nothing to put back, but the old code restored anyway
       through a bare `writeFileSync(file, prior)` with no `O_NOFOLLOW` and no
       `refuseSymlinkTarget`. A symlink planted at `file` between the check above and
       the open, or present on win32 where `NOFOLLOW` is undefined and that check is
       the only defence, would then have made the RECOVERY write the previous secret
       through the link and chmod the victim to 0600.
       ⇒ That is the exact write this module refuses a few lines earlier, reached via
       error handling. `fd !== null` is the fact that the file was really opened and
       really truncated; `wrote` is not. */
    if (fd !== null) {
      /* Restore THROUGH the descriptor, before closing it. Where `O_NOFOLLOW`
         exists it proved this fd is not a symlink at open time, so the fd cannot be
         redirected. Where it does not (win32, `NOFOLLOW` undefined) the hand check
         above the open is the only defence, and a link swapped in AFTER that check
         is followed by the open itself: the restore through this fd then lands
         wherever the open landed, which is the disclosed gap of the hand check and
         not something the restore can repair. The descriptor still beats a path
         write there, because a path write could be redirected a SECOND time by a
         link swapped in after the close. Best effort by design: whatever brought us here may defeat the restore too,
         and the original error still propagates. */
      if (!wrote && prior !== null) {
        try {
          fs.ftruncateSync(fd, 0);
          /* 🛑 PASS THE POSITION EXPLICITLY, AND LOOP. Two separate traps, and the
             first one cost a real regression against `main`:

             1. `fs.writeSync(fd, buf, offset)` takes an offset INTO THE BUFFER. The
                file POSITION argument is the fifth, and omitting it means "current
                position". `ftruncateSync(fd, 0)` does NOT rewind the descriptor
                (POSIX), and `writeFileSync(fd, data)` above may have written some
                bytes before throwing, which ENOSPC mid-write does. Measured: an
                8-byte partial write, then truncate, then `writeSync(fd, prior, 0)`
                lands the secret after EIGHT NUL BYTES. For `sendertoken` that file
                is JSON, so it no longer parses and EVERY live token is lost, which
                is the exact outcome this restore exists to prevent. `main`'s
                path-addressed `writeFileSync(file, prior)` always started at 0.

             2. `writeSync` can SHORT-WRITE and does not retry; `writeFileSync` looped
                internally. On an already-degraded path a short write would silently
                truncate the restored secret, so loop on the return value. */
          let off = 0;
          while (off < prior.length) {
            const n = fs.writeSync(fd, prior, off, prior.length - off, off);
            if (!(n > 0)) break;
            off += n;
          }
          try { fs.fsyncSync(fd); } catch { /* #5434: best effort; this path is already failing */ }
        } catch { /* the restore failed too; the caller still gets the real error */ }
      }
      try { fs.closeSync(fd); } catch { /* already closed */ }
    }
  }
}

/* `tempPath` is deliberately NOT exported. It has no consumer outside this module,
   and it is why `engine/trust.js` dropped its own name generator and saves through this
   writer (#5434 slice 6): a name generator is an implementation detail of the writer, and exporting it invites a
   caller to build a temp path the writer will not clean up. */
// tempWriterGone is a predicate, not a name generator, so it cannot be used to make temps the writer will not clean
module.exports = { writeSecret, secureDir, refuseSymlinkTarget, reapDeadTempsOf, tempWriterGone, flushOrThrow, syncDir };
