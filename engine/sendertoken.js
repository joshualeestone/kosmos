'use strict';

/**
 * A sender that has no pane, and WHICH RUN of it is speaking (#570).
 *
 * `/api/report` used to learn who is reporting by handing `from_pane` to tmux.
 * A Windows agent has no pane, and neither does an SDK runner that was never in
 * a terminal, so #1000 added this: Kosmos mints a token, hands it to the agent
 * the way it already hands `KOSMOS_PORT`, and the route maps token to agent
 * through a table we own.
 *
 * 🔑 THE PROPERTY, STATED HONESTLY, unchanged from #1000. The pane arm's real
 * guarantee is that AN AGENT CANNOT NAME ITSELF: there is no `from` field, the
 * name is derived, and the roster tie (`isNamedOurs`) decides. This keeps that
 * by the same means, an opaque handle plus a map we own. It is NOT a defence
 * against a process that can read another agent's environment, and the
 * `/api/report` comment says so beside the pane arm.
 *
 * ⭐ WHAT THIS FILE ADDS OVER #1000: ONE TOKEN PER LAUNCH, NOT PER AGENT.
 *
 * #1000 minted one token per agent, so two processes holding it were ONE agent
 * to the record: their reports interleaved into a single timeline with nothing
 * marking two actors, and two of them disagreeing would read as one agent
 * changing its mind. That is not hypothetical. On 2026-08-26 two live
 * `claudebot` sessions ran against one Discord credential for ten hours, and
 * the symptom was a third agent quoting messages the first had never sent. The
 * mechanism built to replace pane-scraping had the same blind spot as the
 * thing it replaced.
 *
 * So a token now carries an INSTANCE: which run of this agent is holding it.
 * Same agent resolution, same tie, same failure shape. What changes is that a
 * second live run becomes VISIBLE (`live()`) instead of silent.
 *
 * ⚠️ AND WHAT IT DOES NOT CATCH, so this is not read as more than it is. It
 * makes duplicate LAUNCHES visible, because Kosmos mints per launch. A process
 * that COPIES another's token still resolves as that instance, and nothing here
 * can tell them apart. The 08-26 incident was two sessions sharing one config
 * dir, which is the copy case, not the launch case. This would have caught it
 * only if both had been started by Kosmos.
 *
 * 🛑 SEMANTIC CHANGE FROM #1000, CALLED OUT BECAUSE IT MOVES A GUARANTEE.
 * `mint` no longer rotates. In #1000, minting again invalidated the previous
 * token, and that was what stopped a recreated agent inheriting the old one's
 * voice. Tokens now COEXIST by design, so that guarantee has moved to
 * `revoke()`, which drops every token for an agent. **A caller that recreates
 * or deletes an agent MUST call `revoke()`**; minting for it is no longer
 * enough. Nothing in the tree mints yet, so this breaks no live caller, but it
 * is a requirement on the creation path when it lands.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const securewrite = require('./securewrite');
const { withFileLock } = require('./filelock');

const DIR = path.join(store.ROOT, 'sendertokens');

/* 🛑 ONE SENTENCE, FOUR CALLERS, AND IT IS A SECURITY PROPERTY RATHER THAN TIDINESS.
   A refusal must not disclose whether a token was ever real: never issued, issued then
   revoked, issued but the roster row is gone, and no such token here all have to read
   IDENTICALLY to whoever is asking. That held until now because four separate string
   literals happened to match.
   ⚠️ Nothing kept them in sync and nothing would have failed if they drifted. Editing
   any one of them to be more helpful is exactly the disclosure this prevents, and the
   suite would have stayed green while the property quietly died.
   Found reviewing #1112 section A, 2026-08-27: the claim was recorded as resting on
   "a returned string I control", singular. It was four. */
const NO_MATCH = 'we could not match that to one of your agents';

/* 🛑 THE SECOND HALF OF #1170, MISSED BY ITS OWN AUTHOR, ONE LINE FROM THE FIX.
   `resolve` and `resolveName` are two paths to one question, and the comment above
   `resolveName` says callers "work on this path exactly as they do on `resolve`".
   That promise was kept by TWO string literals that happened to match, which is the
   same defect #1170 removed from the refusal sentence four lines up.
   ⚠️ Lower stakes than NO_MATCH: this one discloses nothing a caller does not already
   know, since they are the one who sent nothing. It is the DRIFT that matters, not
   the disclosure. Two paths promising identical behaviour, with nothing enforcing it.
   Found 2026-08-27 by sweeping for the class after fixing one instance of it. */
const NO_TOKEN = 'we cannot tell which agent is sending this (no sender token was presented)';

/* 32 bytes of CSPRNG. The point of a token over a pane id is that it cannot be
   guessed or enumerated, so the entropy is the feature. */
const TOKEN_BYTES = 32;

/* The instance is a label, not a secret: it names a run in a record a person
   reads. Short enough to sit in a log line, wide enough not to collide. */
const INSTANCE_BYTES = 6;

/* Owner-only. A token is an agent's ability to speak as itself. */
const FILE_MODE = 0o600;

/* A backstop, not a policy. Every launch appends, and an agent restarted in a
   loop would otherwise grow this file without limit. The OLDEST are dropped,
   because the newest run is the one still speaking. */
const MAX_LIVE = 32;

function fileFor(sessionName) {
  return path.join(DIR, store.safeKey(sessionName) + '.json');
}
/* #4475: does any token stand for this name's key right now? Only a file that is plainly not there reads as no; one
   that cannot be checked (a folder that cannot be read, a bad name) reads as yes. */
function holdsTokens(sessionName) {
  try { fs.statSync(fileFor(sessionName)); return true; } catch (e) { return !(e && e.code === 'ENOENT'); }
}
/* #4475: does this name's key hold a token that is not named exactly `sessionName`? revoke takes the whole key, so
   removing `sessionName` would end that one too. Answers 'other' (a named token of another spelling with the same key,
   "Dr.Kip" beside "drkip"), 'unknown' (a token with no name, as before #4792, or a file there that cannot be read: it
   cannot be told whose it is), or false (no file, an empty list, or only tokens named exactly sessionName). */
function keyHoldsOthers(sessionName) {
  if (!holdsTokens(sessionName)) return false;
  let held;
  try { held = readTokens(sessionName); } catch { return 'unknown'; }
  // #5333: a stopped agent's file is an empty list (retire keeps it), which holds nobody else's sign-in; any other
  // file with no token readable in it cannot be told whose it is.
  if (held.length === 0) return heldEmptyList(sessionName) ? false : 'unknown';
  if (held.some((t) => typeof t.name === 'string' && t.name && t.name !== String(sessionName))) return 'other';
  if (held.some((t) => typeof t.name !== 'string' || !t.name)) return 'unknown';
  return false;
}

/**
 * Read the stored tokens, tolerating #1000's single-token shape.
 *
 * ⚠️ MIGRATION, DELIBERATELY SILENT AND ONE-WAY. A `{ token, mintedAt }` file
 * is read as one instance-less entry rather than discarded, so an agent holding
 * a #1000 token keeps working. It is given the instance `legacy` so a reader
 * can see what it is instead of guessing at a null.
 */
function readTokens(sessionName) {
  let raw;
  try { raw = fs.readFileSync(fileFor(sessionName), 'utf8'); } catch { return []; }
  let kept;
  try { kept = JSON.parse(raw); } catch { return []; }
  if (!kept || typeof kept !== 'object') return [];
  if (Array.isArray(kept.tokens)) return kept.tokens.filter((t) => t && typeof t.token === 'string');
  if (typeof kept.token === 'string') return [{ token: kept.token, instance: 'legacy', mintedAt: kept.mintedAt || null }];
  return [];
}
/* kosmos#10422 slice 2: { token, instance } of the newest token this agent holds (its current run's: one is minted per
   run), or null. An older one can outlive a run that ended without retiring it, so only the newest is the current run.
   The file is keyed by safeKey, which folds case, so tokens recorded under this exact name come first; unnamed (older)
   ones count only when none is. Read only; never throws. The caller hashes the token and never shows it. */
function newestTokenOf(sessionName) {
  let held;
  try { held = readTokens(sessionName).filter((t) => typeof t.token === 'string' && t.token); } catch { return null; }
  const named = held.filter((t) => t.name === String(sessionName));
  const pool = named.length ? named : held.filter((t) => typeof t.name !== 'string');
  let best = null;
  for (const t of pool) {
    const ms = typeof t.mintedAt === 'string' ? Date.parse(t.mintedAt) : NaN;
    const at = Number.isFinite(ms) ? ms : -Infinity;
    if (!best || !(at < best.at)) best = { token: t.token, instance: typeof t.instance === 'string' ? t.instance : '', at };
  }
  return best ? { token: best.token, instance: best.instance } : null;
}

/* #1787: the temp-then-rename writer, the symlink refusal and the directory
   tightening now live in `engine/securewrite.js`, extracted from THIS file after
   #1776 so that three more call sites could use one implementation rather than a
   fourth copy. `refuseSymlinkTarget` is NOT re-exported
   here: this module no longer calls it, and re-exporting a function it does not use
   would imply an ownership it does not have. Its arms call the owning module. */
function writeTokens(sessionName, tokens) {
  const file = fileFor(sessionName);
  /* The directory is tightened BEFORE anything is written, not after: chmodding
     afterwards leaves the fresh secret sitting in a world-readable directory for
     the duration of the write. */
  securewrite.secureDir(DIR, 0o700);
  securewrite.writeSecret(file, JSON.stringify({ tokens }), FILE_MODE);
}

/* 🛑 #1782: mint AND retire are READ-MODIFY-WRITE on one session file, and
   `writeSecret` makes each WRITE atomic but NOT the read-and-write. Two
   PROCESSES that interleave between the read and the write lose a token: the
   second write is built from a list that predates the first, so a live agent's
   token vanishes from the file while that agent is still using it. This module
   exists to make duplicate launches visible, so a silently-lost token is exactly
   the case it must not produce. Same-process callers cannot hit it (`writeSecret`
   is synchronous), but two processes are a real launch pattern.
   ✅ A per-session lock serializes the whole critical section across processes. */
/* The per-session lock now lives in engine/filelock.js (kosmos#1823). chat.js's
   withThreadLock (round 19) and this module's withSessionLock (#1782, transcribed
   from it after a blind pass caught three recovery-path bugs the first hand-rolled
   version had) were two copies of one primitive; #1823 extracted it to a shared
   leaf module both delegate to. filelock.js couldn't be chat.js or this module --
   chat.js is required fleet-wide via status.js, which requires this module, so a
   lock in either would be circular; a leaf breaks the cycle. */

const LOCK_BUSY = 'the sender-token store is busy (ELOCKBUSY)';

/* Hold an exclusive per-session lock while running `fn`; returns `{ ok:true, value }`
   or `{ ok:false, because }`. See engine/filelock.js for the lock mechanics
   (rename-steal, age-staleness, owner-token release, umask chmod). */
function withSessionLock(sessionName, fn) {
  securewrite.secureDir(DIR, 0o700);          // the lock lives inside the 0700 store dir
  // Delegates to the shared primitive (kosmos#1823). `fileFor` gives the store
  // path; withFileLock appends `.lock`. The AGENT_WORKFORCE_LOCK_MS override and
  // all the recovery logic now live in engine/filelock.js.
  return withFileLock(fileFor(sessionName), fn, {
    busy: LOCK_BUSY,
    cannotAccess: 'we could not get exclusive access to that agent\'s tokens',
  });
}

/**
 * A token for ONE launch of this agent. Returns `{ ok, token, instance }`.
 * Appends: previously minted tokens keep working, which is the point.
 *
 * #4530: `opts.launcher` names WHAT launched this run (the Mac supervisor passes
 * `supervisor:<tmux session>`), recorded on the token so `retireLauncher` can later
 * drop that launcher's earlier runs. Minting never drops anything itself: a launch
 * that mints and then loses the race for its session must not have cut off the run
 * that won it (review of #4530, W2).
 */
function mint(sessionName, opts = {}) {
  try { fileFor(sessionName); } catch {
    return { ok: false, because: 'that is not a name we can key a token on' };
  }
  const token = crypto.randomBytes(TOKEN_BYTES).toString('hex');
  const instance = crypto.randomBytes(INSTANCE_BYTES).toString('hex');
  const launcher = (opts && typeof opts.launcher === 'string' && opts.launcher) ? opts.launcher : null;
  let held;
  try {
    /* #1782: read and write under the lock, so a concurrent launch cannot build
       its write from a list that predates ours and drop this token. */
    held = withSessionLock(sessionName, () => {
      const tokens = readTokens(sessionName);
      /* #4792: the agent's own name, exactly as given. The file is keyed by safeKey, which is lossy ("Mara" and
         "mara" share one file), so without this a token could only say which KEY it was for. */
      tokens.push({ token, instance, name: String(sessionName), mintedAt: new Date().toISOString(), ...(launcher ? { launcher } : {}) });
      writeTokens(sessionName, tokens.slice(-MAX_LIVE));
    });
  } catch (e) {
    /* The CODE, not the message. The extracted writer's refusals read "refusing to
       write a secret through a symlink at <absolute path>", and this string is shown
       to the operator. The three token-door sites already report the code for exactly
       this reason; this was the fourth and it was inverted. */
    return { ok: false, because: 'we could not keep the token for that agent' + ((e && e.code) ? ' (' + e.code + ')' : '') };
  }
  // The store was busy, or the lock could not be attempted (then its error code is said); we did not write.
  if (!held.ok) return { ok: false, because: held.because + (held.code ? ' (' + held.code + ')' : '') };
  return { ok: true, token, instance };
}

/* The whole-file unlink, WITHOUT the lock. `retire` calls this while it already
   holds the lock; `revoke` (public) takes the lock around it. */
/* #5333 round 8: true only for a token file that reads as exactly an empty list (what retire leaves). */
function heldEmptyList(sessionName) {
  try { const kept = JSON.parse(fs.readFileSync(fileFor(sessionName), 'utf8')); return !!kept && Array.isArray(kept.tokens) && kept.tokens.length === 0; }
  catch { return false; }
}

function revokeUnlocked(sessionName) {
  try { fs.unlinkSync(fileFor(sessionName)); return { ok: true }; } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true };
    return { ok: false, because: 'we could not remove that agent\'s tokens' };
  }
}

/* #4844: whose tokens may one name's untagged SWEEP take, when the file is shared? Returns a predicate for the
   tokens that are NOT this agent's (kept), or null for "take them all", today's rule. Only narrows when the file holds
   named tokens for more than one name AND one of those names is exactly `sessionName`. Tokens with no name (minted
   before #4792, unattributable) are taken as before.
   🛑 FOR THE SWEEP ONLY, NEVER FOR revoke. The sweep's name comes from the supervisor's token_roster_name, the same
   function that names its mint, so the spelling always matches. revoke's callers do not have that: a paneless
   (Windows or remote) agent is removed and created under its KEY spelling (status.js lists it by key) while its
   tokens carry the typed name, so a narrowed revoke kept the removed agent's own tokens and revoked a bystander's
   (review 1, measured). revoke stays whole-key: its cross-name cost is an over-revoke the other agent recovers from by
   relaunching or being re-issued, never a removed agent that can still speak. */
function othersTokens(held, sessionName) {
  let key;
  try { key = store.safeKey(sessionName); } catch { return null; }
  const names = new Set();
  for (const t of held) { const n = tokenName(t, key); if (n) names.add(n); }
  /* `names.size < 2` is only a short-cut (with one name, the predicate below keeps nothing anyway). The second arm
     (this name absent) is defensive: the kept run always carries this name today. Both are tested. */
  if (names.size < 2 || !names.has(String(sessionName))) return null;
  return (t) => { const n = tokenName(t, key); return n !== null && n !== String(sessionName); };
}

/* #4475: the history of names whose tokens were revoked, appended and never rewritten: the name and when. That is
   every name whose agent was removed or had what was left of it deleted, and every name create got past its name
   checks for (create revokes there, so a create refused by a later check writes a line too: any create attempt
   that far, by anyone, ends ownership of that name, which only ever refuses more). A
   restart retires one run and does not come here. The removal route reads it so an agent's ownership of an agent it
   created ends at the first line for either name after it was made. NOT covered, because these mint without
   revoking: a name freed by deleting an agent's files by hand, outside Kosmos, and then adopted; and a remote token
   the person issues again under a name (POST /api/agent-token), which carries that name's identity on, so a remote
   creator re-issued its name keeps what it made. The births it is compared with record the board name each create
   acted on (`slug`), so a name here and a birth there are the same spelling. */
function endedLogFile() { return path.join(store.ROOT, 'ended-agents.jsonl'); }
/* kosmos#5208: the live file above is the history every build reads (a build from before this change reads only it). It
   is bounded by compactEnded, which replaces it whole with the newest line per name. Each file it replaces stays, as a
   hard link under ENDED_DIRNAME (`sealed.*.jsonl`) until at least an hour after its last write, and this build reads those too, so an append that
   lands in a file replaced after being linked is not lost (the slept-compaction residual below replaces one unlinked). setup-assistant.js denies token-only agents writes to that folder. */
const ENDED_DIRNAME = 'ended-agents.d';
function endedDir() { return path.join(store.ROOT, ENDED_DIRNAME); }
const SEALED_RE = /^sealed\.[0-9]+\.[0-9]+\.[0-9a-f]+\.jsonl$/;
function appendEnded(sessionName) {
  fs.mkdirSync(path.dirname(endedLogFile()), { recursive: true });
  // A leading newline too, so a line torn by an earlier failed write ends there and does not swallow this one.
  fs.appendFileSync(endedLogFile(), '\n' + JSON.stringify({ name: String(sessionName), at: new Date().toISOString() }) + '\n', 'utf8');
}
/* The append runs under a lock on the live file, and so does compactEnded. If the lock cannot be had, the line is
   appended anyway, unlocked, and nothing is compacted: losing an end is the dangerous direction (the removal check would
   then allow); an uncompacted history is not. While a compaction holds the lock this can wait up to LOCK_WAIT_MS, on
   every revoke and create. */
function noteEnded(sessionName, opts = {}) {
  try {
    const held = withFileLock(endedLogFile(), () => {
      const lockedAt = Date.now();
      appendEnded(sessionName);
      if (opts.compact !== false) compactEnded({ lockedAt });
    }, {
      busy: 'the history of ended agents is busy', cannotAccess: 'we could not lock the history of ended agents',
      // A caller holding another lock (revokeIfUnchanged, under the session lock) waits only briefly, then appends unlocked.
      ...(opts.compact === false ? { waitMs: 200 } : {}),
    });
    if (!held.ok) appendEnded(sessionName);
    return true;
  } catch (e) {
    console.error('#4475: could not add ' + sessionName + ' to the history of ended agents (' + ((e && e.message) || 'threw') + ')');
    return false;
  }
}

/* kosmos#5208: bound the history. endedSince(names, since) answers true when ANY line for those names is after `since`
   (or at it), so for each name only its NEWEST line can decide an answer, for every `since`, strict or inclusive.
   Keeping the newest line per exact name (by the largest `at`) changes no answer under any slug rule, since one exact
   name always has one slug. The history then grows with distinct names (not capped), not with events.
   HOW (compactEnded), so that no end is lost to this build, and none to an older one that reads only the live file,
   except the residuals the plan names: a line that reaches a replaced file after its put-back read, or that is torn
   when read, is in a sealed file only until the next compaction folds it (older builds miss it meanwhile); and a
   compaction that slept between its last checks and its rename can replace a newer live file unlinked, losing that
   file's later ends for BOTH builds (see step 3):
   1. the sealed files and the live file are read and folded; anything it cannot read whole stops it here;
   2. the fold is written to a temp file in ENDED_DIRNAME and FLUSHED to disk;
   3. if the live file is still the file that was read (device, inode and birth time), it is hard-linked to a new sealed name (so the file about to be
      replaced, and anything appended to it even later, stays readable), and the temp file is RENAMED over it, and the
      folder flushed: the live path always holds either the whole old history or the whole fold;
   4. any whole line appended between the read and the rename (by an unlocked append, or a compaction that stole the
      lock) is appended back and flushed;
   5. only then is a sealed file deleted, once read in this run and unchanged for SEALED_KEEP_MS.
   endedSince reads the live file, the sealed files, the live file again, then any new sealed file (see there). */
const ENDED_COMPACT_AT_BYTES = 64 * 1024;
const SEALED_KEEP_MS = 60 * 60 * 1000;
const COMPACT_READ_BUDGET_MS = 3000;
const COMPACT_TOTAL_BUDGET_MS = 6000;   // well inside filelock's 10 s LOCK_STALE_MS
/* Cost, stated: a compaction runs synchronously inside revoke (create and remove reach it), so on a slow or scanned
   disk it can hold the board's event loop for up to this budget, on the rare end that triggers one; typically
   milliseconds. It deletes only files it made itself (sealed links and temps under ENDED_DIRNAME), so it needs no
   liveExecutionAllowed gate: a test process already runs on a throwaway data root. */
let compactStuckSaid = false;
let compactReplaceSaid = false;
let compactLinkSaid = false;
let compactFlushSaid = false;
let compactSlowSaid = false;
/* Tests only: the once-per-process notes start unsaid again. */
function resetCompactNotesForTests() { compactStuckSaid = false; compactReplaceSaid = false; compactLinkSaid = false; compactFlushSaid = false; compactSlowSaid = false; }
/* The newest line per exact name across `texts`, as the text of a history file, or null when any line cannot be read
   whole (endedSince refuses on such a line; dropping it would turn that refusal into an answer). */
function newestPerName(texts) {
  const newest = new Map();
  for (const raw of texts) {
    for (const line of String(raw).split('\n')) {
      if (!line) continue;
      let r; try { r = JSON.parse(line); } catch { return null; }
      if (!r || typeof r.name !== 'string' || typeof r.at !== 'string' || !ISO_MS.test(r.at)) return null;
      const had = newest.get(r.name);
      if (!had || r.at > had.at) newest.set(r.name, { name: r.name, at: r.at });
    }
  }
  const lines = [...newest.values()].map((r) => JSON.stringify(r));
  return lines.length ? '\n' + lines.join('\n') + '\n' : '';
}
function sealedFiles() {
  let names;
  try { names = fs.readdirSync(endedDir()); } catch (e) { if (e && e.code === 'ENOENT') return []; throw e; }
  return names.filter((n) => SEALED_RE.test(n)).sort().map((n) => path.join(endedDir(), n));
}
/* (Windows: a sealed file deleted while another process holds it open, a scanner say, can stay listed in "delete
   pending" and then fail with EPERM, not ENOENT; endedSince then refuses for that moment, the safe direction.)
   A sealed file's text, read only if it is a regular file (lstat, so a link is not followed): anything else under that
   name (a pipe, a link to a device) could block or flood the reader, and is refused as unreadable instead. A file gone
   meanwhile throws ENOENT, as a read would. */
function readSealed(f) {
  const st = fs.lstatSync(f);
  if (!st.isFile()) throw Object.assign(new Error('not a regular file'), { code: 'ENOTREG' });
  return fs.readFileSync(f, 'utf8');
}
function compactedBytesFile() { return path.join(endedDir(), 'compacted-bytes'); }
function writeFlushed(file, text, mode) {
  const fd = fs.openSync(file, 'wx', mode);
  try {
    fs.writeFileSync(fd, text, 'utf8');   // loops on a short write (writeSync once would not)
    try { fs.fchmodSync(fd, mode); } catch { /* the umask may have narrowed it; best effort */ }
    securewrite.flushOrThrow(fd);
  } finally { fs.closeSync(fd); }
  /* This file replaces the security record, so it is read back and compared before anything trusts it: a disk that
     filled partway, or any short or wrong write, stops the compaction here with every file as it was. */
  if (fs.readFileSync(file, 'utf8') !== text) throw Object.assign(new Error('the written history does not read back the same'), { code: 'EWRITEBACK' });
}
/* Compact when the live file has grown `atBytes` past its size after the last compaction (or always, opts.force).
   Called under the live file's lock (noteEnded). Returns { compacted: true, removed } (removed: sealed files deleted),
   { compacted: false, stuck: true } when a line it cannot read whole stops it, or { compacted: false }. Never throws. */
function compactEnded(opts = {}) {
  let backOff = null;   // set once past the size check, so an unexpected throw backs off like every other stop
  try {
    const live = endedLogFile();
    const atBytes = Number.isFinite(opts.atBytes) ? opts.atBytes : ENDED_COMPACT_AT_BYTES;
    const now = Number.isFinite(opts.now) ? opts.now : Date.now();
    let st; try { st = fs.statSync(live); } catch { return { compacted: false }; }
    /* The file's identity, to tell "still the file that was read" (step 3). The inode alone is not enough everywhere
       (on Windows Node reports it as a Number that can lose precision, and some file systems report 0), so the device
       and birth time go with it. Best effort: NTFS can carry a name's old birth time over to a file renamed onto it.
       A false "same file" loses nothing, since step 4 then puts the whole replaced file back (it no longer starts with
       what was read). */
    const idOf = (x) => x.dev + ':' + x.ino + ':' + x.birthtimeMs;   // bigint stats: an NTFS file ID can exceed 2^53
    const statId = (f) => fs.statSync(f, { bigint: true });
    let stId; try { stId = idOf(statId(live)); } catch { return { compacted: false }; }
    let base = 0; try { base = Number(fs.readFileSync(compactedBytesFile(), 'utf8')) || 0; } catch { base = 0; }
    if (base > st.size) base = 0;   // the live file shrank outside this code (a hand cleanup): measure from nothing
    if (opts.force !== true && st.size <= atBytes + base) return { compacted: false };
    /* A try that stops after the size check records the size it saw (where it can write that), so the next try waits
       for another `atBytes` of growth instead of folding the whole history on every end (a torn line, an unreadable
       file, a flush or a rename that keeps failing, no hard links). */
    const gaveUp = backOff = (out) => { try { fs.mkdirSync(endedDir(), { recursive: true, mode: 0o700 }); fs.writeFileSync(compactedBytesFile(), String(st.size)); } catch { /* the trigger only */ } return out; };
    // 1. Read and fold. Any failure leaves every file as it was. Budgets count from when the lock was taken, if known.
    /* Other processes judge the lock stale by the lock folder's own mtime, which is set before this code runs, so the
       budgets count from the earlier of that and the time the lock was taken here. */
    let lockMtime = NaN; try { lockMtime = fs.statSync(live + '.lock').mtimeMs; } catch { lockMtime = NaN; }
    const startedAt = Math.min(Number.isFinite(opts.lockedAt) ? opts.lockedAt : Date.now(), Number.isFinite(lockMtime) ? lockMtime : Infinity);
    const read = [];
    let liveText;
    try {
      for (const f of sealedFiles()) {
        let fst; try { fst = fs.lstatSync(f); } catch (e) { if (e && e.code === 'ENOENT') continue; throw e; }
        read.push({ f, mtimeMs: fst.mtimeMs, size: fst.size, text: readSealed(f) });
      }
      liveText = fs.readFileSync(live, 'utf8');
    } catch { return gaveUp({ compacted: false }); }
    /* The lock this runs under is stolen after filelock's LOCK_STALE_MS (10 s). A read that alone took a good part of
       that (a slow disk, a scanner) stops here and backs off, rather than run the rest past the bound. */
    if (Date.now() - startedAt > COMPACT_READ_BUDGET_MS) {
      if (!compactSlowSaid) { compactSlowSaid = true; console.error('kosmos#5208: reading the history of ended agents took over ' + COMPACT_READ_BUDGET_MS + ' ms (counted from the lock folder\'s time, so a skewed clock on its file system also trips this), so it is not compacted this time (' + endedDir() + ')'); }
      return gaveUp({ compacted: false });
    }
    const next = newestPerName([...read.map((r) => r.text), liveText]);
    if (next === null) {
      /* A line it cannot read whole stops every compaction from now on, so the history grows again; say so once per
         process, naming the file that holds it, so it can be found and cleaned (Angel's review). Nothing was moved. */
      const bad = newestPerName([liveText]) === null ? live : ((read.find((r) => newestPerName([r.text]) === null) || {}).f || endedDir());
      /* Read the file again before saying it: an unlocked append caught mid-write reads as a torn tail for an instant,
         and saying "stuck" for that would spend the note a real torn line needs. */
      let still = true;
      try { still = newestPerName([fs.readFileSync(bad, 'utf8')]) === null; } catch { still = true; }
      if (!compactStuckSaid && still) {
        compactStuckSaid = true;
        console.error('kosmos#5208: the history of ended agents holds a line that cannot be read whole, so it is no longer compacted and will keep growing (' + bad + ')');
      }
      return gaveUp({ compacted: false, stuck: true });
    }
    // 2. The fold, flushed, in ended-agents.d: a token-only agent is denied that folder, so it can never hold the file
    //    that becomes the live one. (The hard link in step 3 already needs that folder on the live file's device.)
    fs.mkdirSync(endedDir(), { recursive: true, mode: 0o700 });
    const tmp = path.join(endedDir(), 'live.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');
    try { writeFlushed(tmp, next, (st.mode & 0o777) | 0o600); } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      if (!compactFlushSaid) { compactFlushSaid = true; console.error('kosmos#5208: the history of ended agents could not be written to disk (' + ((e && e.code) || 'failed') + '), so it is not compacted (' + endedDir() + ')'); }
      return gaveUp({ compacted: false });
    }
    // The write, flush and read-back too: past the total budget, stop before anything is linked or replaced.
    if (Date.now() - startedAt > COMPACT_TOTAL_BUDGET_MS) {
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      if (!compactSlowSaid) { compactSlowSaid = true; console.error('kosmos#5208: compacting the history of ended agents took over ' + COMPACT_TOTAL_BUDGET_MS + ' ms (counted from the lock folder\'s time, so a skewed clock on its file system also trips this), so it is not compacted this time (' + endedDir() + ')'); }
      return gaveUp({ compacted: false });
    }
    // 3. Only over the file that was read (a compaction that slept after its lock was stolen finds a newer one: stop).
    let cur; try { cur = idOf(statId(live)); } catch { cur = null; }
    if (!cur || cur !== stId) { try { fs.unlinkSync(tmp); } catch { /* none */ } return gaveUp({ compacted: false }); }
    const sealedPath = path.join(endedDir(), 'sealed.' + Date.now() + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.jsonl');
    try { fs.linkSync(live, sealedPath); } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      // A file system without hard links (or a linked folder on another device) can never compact: say so once.
      if (!compactLinkSaid) { compactLinkSaid = true; console.error('kosmos#5208: the history of ended agents cannot be compacted here (no hard link: ' + ((e && e.code) || 'failed') + '), so it will keep growing (' + endedDir() + ')'); }
      return gaveUp({ compacted: false });
    }
    /* Again after the link: a compaction that stole the lock may have renamed its file over the live path, and renaming
       over that would orphan whatever reached its file. Stop instead, and drop this run's link. Two cases: if the swap
       came before the link, the link names the other compaction's file (its data stays under the live name); if it came
       after, the link names the file this run read, and dropping that name is safe only because whatever replaced the
       live file was a compaction, which links the file it replaces under its own sealed name first. Any new way of
       replacing the live file must keep that true. What remains is the gap between this check and the rename, which
       only an atomic compare-and-rename could close; the plan names it. */
    securewrite.syncDir(endedDir());   // the link survives a crash before the rename (POSIX; on Windows syncDir is a no-op and NTFS's journal orders it)
    let after; try { after = idOf(statId(live)); } catch { after = null; }
    if (!after || after !== stId) {
      try { fs.unlinkSync(sealedPath); } catch { /* still read; harmless */ }
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      return gaveUp({ compacted: false });
    }
    /* And the clock, last thing before the rename: a machine that slept after the link may have let the lock go stale
       and another compaction run; renaming over its file would orphan what reached that file. */
    if (Date.now() - startedAt > COMPACT_TOTAL_BUDGET_MS) {
      try { fs.unlinkSync(sealedPath); } catch { /* still read; harmless */ }
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      if (!compactSlowSaid) { compactSlowSaid = true; console.error('kosmos#5208: compacting the history of ended agents took over ' + COMPACT_TOTAL_BUDGET_MS + ' ms (counted from the lock folder\'s time, so a skewed clock on its file system also trips this), so it is not compacted this time (' + endedDir() + ')'); }
      return gaveUp({ compacted: false });
    }
    try { fs.renameSync(tmp, live); } catch {
      // The live file is untouched; drop the extra name for it (the data stays under the live name) and the temp.
      try { fs.unlinkSync(sealedPath); } catch { /* still read; harmless */ }
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      if (!compactReplaceSaid) { compactReplaceSaid = true; console.error('kosmos#5208: the history of ended agents could not be replaced, so it is not compacted (' + live + ')'); }
      return gaveUp({ compacted: false });
    }
    securewrite.syncDir(path.dirname(live));
    securewrite.syncDir(endedDir());
    // 4. A line appended between the read and the rename (an unlocked append, or a compaction that stole the lock) is in
    //    the sealed file after what was read: put it back.
    let extra = '';
    try { const sealedText = fs.readFileSync(sealedPath, 'utf8'); extra = sealedText.startsWith(liveText) ? sealedText.slice(liveText.length) : sealedText; } catch { extra = ''; }
    /* Only whole lines: an unlocked append still being written reads as a torn tail, and a torn line put into the live
       file would make every removal refuse for good. Its rest lands in the sealed file, which is read, and the next
       compaction folds it once whole. */
    extra = extra.slice(0, extra.lastIndexOf('\n') + 1);
    // And only text that reads whole (a replaced file edited in place could hold a torn line mid-way): otherwise it stays
    // in the sealed file alone, which this build reads.
    if (extra && newestPerName([extra]) === null) extra = '';
    if (extra) {
      // The live file is already replaced. A failure here leaves the line in the sealed file, which this build reads; an
      // append cut short (a disk filling partway) can leave a torn line, which fails closed (removals refuse) until cleaned.
      try {
        fs.appendFileSync(live, '\n' + extra, 'utf8');
        const fd = fs.openSync(live, 'r+');
        try { securewrite.flushOrThrow(fd); } finally { fs.closeSync(fd); }
      } catch { /* see above */ }
    }
    try { fs.writeFileSync(compactedBytesFile(), String(fs.statSync(live).size)); } catch { /* the trigger only */ }
    // 5. Old sealed files, now folded into the flushed live file. Stray temps from a compaction that died, too.
    let removed = 0;
    for (const r of read) {
      let fst; try { fst = fs.lstatSync(r.f); } catch { continue; }
      // Changed since read (size too: a coarse or same-millisecond mtime can hide an append), or too new.
      if (fst.mtimeMs !== r.mtimeMs || fst.size !== r.size || now - fst.mtimeMs <= SEALED_KEEP_MS) continue;
      try { fs.unlinkSync(r.f); removed++; } catch { /* still read; tried again next time */ }
    }
    try {
      for (const n of fs.readdirSync(endedDir())) {
        if (!/^live\.[0-9]+\.[0-9a-f]+\.tmp$/.test(n)) continue;
        const f = path.join(endedDir(), n);
        try { if (now - fs.lstatSync(f).mtimeMs > SEALED_KEEP_MS) fs.unlinkSync(f); } catch { /* not ours to fail on */ }
      }
    } catch { /* tidying only */ }
    if (removed) securewrite.syncDir(endedDir());
    return { compacted: true, removed };
  } catch { return backOff ? backOff({ compacted: false }) : { compacted: false }; }
}
/* Did an agent whose name matches any of `names` (by slug, both sides) end AFTER `sinceIso` (or at it, when
   `inclusive`)? true, false, or null when the history cannot be read (a missing file is none; kosmos#5208: the history
   is the live file and the sealed files, all read). Loose on purpose: a
   caller uses true to REFUSE, so matching more names only refuses more. A line that does not parse, has no name, or
   has a time it cannot order may be an end that could not be written whole: the answer is then null (cannot tell),
   which the caller also refuses on, with its own words. Blank lines are skipped. */
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
function endedSince(names, sinceIso, opts = {}) {
  if (typeof sinceIso !== 'string' || !ISO_MS.test(sinceIso)) return null;   // a time we cannot order against refuses
  const create = require('./create');   // lazy: create.js requires this file
  const slug = (n) => { try { return create.slugFor(n); } catch { return null; } };
  const want = new Set((names || []).map(slug).filter(Boolean));
  if (want.size === 0) return null;   // no name to look for: refuse rather than answer "nothing ended"
  const since = String(sinceIso);
  /* kosmos#5208: the live file, the sealed files, the live file again, then any sealed file that appeared meanwhile. A
     compaction running meanwhile cannot slip a line past this: it links the file it replaces as a sealed file BEFORE
     the rename, so a file replaced after the first read is either listed in the first listing or, if the rename landed
     before the second live read, in the second; a line that reached the replaced file after the compaction read it
     is in that sealed file either way. A sealed file deleted before it is read was folded into the live file that
     replaced it before the deletion, which the second live read sees. A missing file is none. */
  const texts = [];
  const readOr = (f, read) => { try { texts.push(read(f)); return true; } catch (e) { return !!(e && e.code === 'ENOENT'); } };
  const readLive = (f) => fs.readFileSync(f, 'utf8');
  if (!readOr(endedLogFile(), readLive)) return null;
  let sealed; try { sealed = sealedFiles(); } catch { return null; }
  for (const f of sealed) if (!readOr(f, readSealed)) return null;
  if (!readOr(endedLogFile(), readLive)) return null;
  let sealedAfter; try { sealedAfter = sealedFiles(); } catch { return null; }
  const seen = new Set(sealed);
  for (const f of sealedAfter) if (!seen.has(f) && !readOr(f, readSealed)) return null;
  const raw = texts.join('\n');
  for (const line of raw.split('\n')) {
    if (!line) continue;
    let r; try { r = JSON.parse(line); } catch { return null; }
    if (!r || typeof r.name !== 'string') return null;
    if (!want.has(slug(r.name))) continue;
    // Times compare as strings only in toISOString's one fixed form; a line in any other form cannot be ordered.
    if (typeof r.at !== 'string' || !ISO_MS.test(r.at)) return null;
    if (r.at > since || (opts.inclusive === true && r.at === since)) return true;
  }
  return false;
}

/** Drop EVERY token for an agent. A deleted or recreated agent stops speaking.
 *  #1782: under the lock, so a straggler `mint` cannot land its write between the
 *  read and this unlink and resurrect a token the recreate meant to erase -
 *  `create.js` uses `revoke` as exactly that new-agent security gate.
 *  #4844: deliberately WHOLE-KEY, also taking another name's tokens under the same key; see othersTokens for why a
 *  narrowed revoke is unsafe. */
function revoke(sessionName) {
  noteEnded(sessionName);   // #4475: first, so a revoke that fails below still ends ownership (the refusing direction)
  try { require('./howhint').forget(sessionName, store.ROOT); } catch { /* kosmos#9015: a pointer, never the revoke */ }
  let held;
  try { held = withSessionLock(sessionName, () => revokeUnlocked(sessionName)); }
  catch { return { ok: false, because: 'we could not remove that agent\'s tokens' }; }
  if (!held.ok) return { ok: false, because: held.because };
  return held.value;
}

/* #5418 ask 2: drop an agent's token file ONLY if it is still the file a plan looked at (still a regular file, the
   same mtime, no newer mintedAt), checked UNDER the lock, so a mint landing between the plan and the removal is never taken. For the one-time cleanup tool
   (tools/cleanup-fixture-tokens-5418.js); every other caller wants revoke.
   TODO(#5418) RETIRE-5418: remove it with that tool once the fleet cleanup is done and the tool is retired, together with its
   test file, both of their lines in tools/windows-tests.js (ALSO and ALSO_ROOT), and the tool's line in CLAUDE.md
   convention 3. */
function revokeIfUnchanged(sessionName, mtimeMs, newestMintMs) {
  let held;
  try {
    held = withSessionLock(sessionName, () => {
      let st;
      try { st = fs.lstatSync(fileFor(sessionName)); } catch (e) {
        return (e && e.code === 'ENOENT') ? { ok: true, already: true } : { ok: false, because: 'we could not look at that agent\'s tokens' };
      }
      // the type first, before anything is read: a link or a FIFO swapped in is never followed or read under the lock
      if (!st.isFile()) return { ok: false, because: 'no longer a regular file: kept' };
      // Also the newest mintedAt, read under the lock: a mint that lands in the same mtime tick (a coarse-mtime
      // mount) still adds a newer token, and that keeps the file.
      const newest = readTokens(sessionName).reduce((m, t) => { const ms = Date.parse((t && t.mintedAt) || ''); return Number.isFinite(ms) && ms > m ? ms : m; }, -Infinity);
      const mintedSincePlanned = typeof newestMintMs === 'number' && newest > newestMintMs;
      // no mint was recorded at plan time: a mint at or after the planned mtime is newer than the plan (>= because a
      // coarse-mtime mount rounds the mtime down; erring here keeps the file)
      const mintedWhereNoneWasPlanned = typeof newestMintMs !== 'number' && newest > -Infinity && newest >= mtimeMs;
      if (mintedSincePlanned || mintedWhereNoneWasPlanned) {
        return { ok: false, because: 'a token was minted since the plan was made: kept' };
      }
      // A mint rewrites the file (temp then rename), so its mtime moves; the mintedAt check above covers a mount
      // whose mtime is too coarse to.
      if (st.mtimeMs !== mtimeMs) return { ok: false, because: 'written since the plan was made: kept' };
      // #4475: a whole-file revoke ends the identity, as revoke() records it. kosmos#5208: no compaction here, under the
      // session lock, so the lock is never held through one; the next end compacts.
      noteEnded(sessionName, { compact: false });
      return revokeUnlocked(sessionName);
    });
  } catch { return { ok: false, because: 'we could not remove that agent\'s tokens' }; }
  if (!held.ok) return { ok: false, because: held.because };
  return held.value;
}

/** Drop ONE run's token, leaving the agent's other live runs alone. */
function retire(sessionName, instance) {
  let held;
  try {
    /* #1782: retire is read-modify-write too - filtering one instance out of the
       list and rewriting it. Under the lock, so a concurrent mint/retire cannot
       lose an update the same way. Calls `revokeUnlocked` (not `revoke`) because
       it already holds the lock. */
    held = withSessionLock(sessionName, () => {
      const had = readTokens(sessionName);
      const left = had.filter((t) => t.instance !== instance);
      /* #5333: retiring the LAST token leaves an empty list, not no file. Refused exactly like no file (resolve finds no
         token in it), but the board can then tell "this store knew this agent and holds no token for its run" (a live
         session whose token was retired: lost) from "this store never knew it" (another board's store: unknown). Since
         #4530 each agent's file holds only its live run's token, so this is the usual case, not an edge. A file that
         held nothing is left as it was (a retire never creates one). revoke still removes the file: a deliberate cut-off. */
      if (left.length === 0) {
        /* round 8: a second retire of a run already retired must leave the empty list in place, or the agent reads
           unknown again. Only a file that IS an empty list: an unreadable or corrupt one still goes to revoke, whose
           failure is reported (win32launch #570). */
        if (had.length === 0) return heldEmptyList(sessionName) ? { ok: true } : revokeUnlocked(sessionName);
        writeTokens(sessionName, []);
        return { ok: true };
      }
      writeTokens(sessionName, left);
      return { ok: true };
    });
  } catch { return { ok: false, because: 'we could not retire that run' }; }
  if (!held.ok) return { ok: false, because: held.because };   // busy; carries ELOCKBUSY
  return held.value;
}

/**
 * #4530: drop every token ONE launcher minted for this agent except `keepInstance`.
 * The Mac supervisor calls it once its own run's session exists and is claimed: a
 * session of that name is unique, so every other run that launcher started there has
 * ended, and until now each stayed a valid credential (up to MAX_LIVE; Scorpion had 18).
 * Without `opts.untagged`, tokens with another launcher or none (a remote agent's, an adoption's,
 * anything minted before #4530) are untouched, so this is not the rotation #1000 had: runs from
 * different launchers still coexist and `live()` still shows them.
 *
 * `opts.untagged` (#4530, Scorpion with Kano): also drop tokens with NO launcher. Every Mac
 * run minted before #4530 is untagged (106 on one fleet Mac, 0 tagged), and without this
 * they stay valid until MAX_LIVE newer runs push them out. The supervisor asks for it only
 * on its LAUNCH path (no session of that name existed, so those runs have ended) and only
 * when the -discord twin, which shares this token file, has no session: never when adopting
 * a live run, whose own pre-#4530 token is untagged. Remote agents' tokens are tagged
 * `remote` from #4530 on, so this never reaches them.
 * #4844: with `untagged`, another name's NAMED tokens under the same key are kept (othersTokens); unnamed ones are not.
 */
function retireLauncher(sessionName, launcher, keepInstance, opts = {}) {
  if (typeof launcher !== 'string' || !launcher) return { ok: false, because: 'name the launcher whose runs to retire' };
  let held;
  try {
    held = withSessionLock(sessionName, () => {
      const all = readTokens(sessionName);
      const untagged = !!(opts && opts.untagged);
      /* #4844: the untagged sweep never takes another agent's NAMED tokens when that agent shares this key (on a Mac,
         adopt mints with no launcher). Narrowed only when the file names this agent among others (othersTokens);
         tokens with no name are swept as before. revoke deliberately does NOT narrow: see othersTokens. */
      const theirs = untagged ? othersTokens(all, sessionName) : null;
      const left = all.filter((t) => t.instance === keepInstance
        || (theirs !== null && theirs(t))
        || (t.launcher !== launcher && !(untagged && !t.launcher)));
      if (left.length === all.length) return { ok: true, retired: 0 };
      /* #5333 round 9: a sweep that leaves nothing writes the empty list, as retire does, so a live session whose own
         token was already gone reads as lost, not unknown. revoke stays the only path that removes the file. */
      if (left.length === 0) { writeTokens(sessionName, []); return { ok: true, retired: all.length }; }
      writeTokens(sessionName, left);
      return { ok: true, retired: all.length - left.length };
    });
  } catch { return { ok: false, because: 'we could not retire that launcher\'s runs' }; }
  if (!held.ok) return { ok: false, because: held.because };
  return held.value;
}

/**
 * Which runs of this agent currently hold a token.
 *
 * ⭐ THIS IS THE DETECTION. More than one means more than one live run, which
 * is the thing four external checks could not answer on 2026-08-26.
 */
function live(sessionName) {
  return readTokens(sessionName).map((t) => t.instance);
}

/**
 * #5333: is this run's token still on file? For the board to tell a person that a RUNNING agent has lost its link
 * (its session carries the run's instance, @kosmos_token_instance, and the token behind it is gone, so every verb the
 * agent runs is refused). Three answers, because "we could not read the store" must never read as "gone":
 *   'held'     the file holds a token with this instance
 *   'gone'     this agent's file is readable and does not hold the run's token (retired, even its last one, which
 *              leaves an empty list; or the run replaced)
 *   'unknown'  there is no file for this agent (another board's store, a revoke, a wiped store), the file cannot be
 *              read or parsed, is in the old single-token shape, or no instance was given
 * Instances are labels, not secrets (the supervisor stamps them on the session), so nothing here touches a token.
 */
function instanceState(sessionName, instance) {
  if (typeof instance !== 'string' || !/^[0-9a-f]+$/.test(instance)) return 'unknown';
  let raw;
  /* No file for this agent says only that THIS store never held (or no longer holds) a token for it: a second board on
     another data root, sharing the tmux server, has no file for the fleet's agents, and calling them all lost would
     offer a Restart that makes the next one. So a missing file (or store) is unknown; 'gone' needs this store's own file
     for the agent to be there without the run's token (a retire, or the run replaced). */
  try { raw = fs.readFileSync(fileFor(sessionName), 'utf8'); } catch { return 'unknown'; }
  let kept;
  try { kept = JSON.parse(raw); } catch { return 'unknown'; }
  if (!kept || typeof kept !== 'object' || !Array.isArray(kept.tokens)) return 'unknown';
  return kept.tokens.some((t) => t && typeof t.token === 'string' && t.instance === instance) ? 'held' : 'gone';
}

/**
 * Every agent this store currently holds a token for, by safeKey'd name.
 *
 * 🔑 WHY THE STORE AND NOT A NEW LIST. The token store is already a roster of
 * agents-by-credential, and unlike the pane roster it does not care how the
 * agent is run. `resolveName`'s comment says exactly this; that reading was
 * per-token, this one is the whole set. A second source of truth for "which
 * agents exist" is the thing this codebase has paid for twice.
 *
 * ⚠️ HELD TOKENS ONLY, so `retire` and `revoke` take an agent off this list
 * the moment they run. That is deliberate and it is what makes the credential
 * the off switch: a cut-off agent stops being listed here, so anything built
 * on this list loses it too rather than needing its own revocation check.
 *
 * ⚠️ RETURNS [] ON AN UNREADABLE STORE, and that is a claim this function is
 * NOT entitled to make. Callers that must tell "nobody" from "we could not
 * look" cannot use this; today's caller adds rows to a roster, so a failed
 * read costs it a row it never had rather than deleting one it did.
 */
function keys() {
  let names;
  try { names = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')); } catch { return []; }
  const out = [];
  for (const f of names) {
    const key = f.slice(0, -'.json'.length);
    let held;
    try { held = readTokens(key); } catch { continue; }
    if (held.length > 0) out.push(key);
  }
  return out;
}

/* #5959 slice 4: every LIVE token value on file, for the diagnostics redactor to mask by value (a bare hex token in a
   log line has no shape to find it by). Ended and retired tokens are not included (they are revoked). Values stay in
   this process; a file that cannot be read is skipped. */
function heldValues() {
  const out = [];
  for (const key of keys()) {
    let held = [];
    try { held = readTokens(key); } catch { held = []; }
    for (const t of held) if (t && typeof t.token === 'string' && t.token) out.push(t.token);
  }
  return out;
}

/* Constant-time compare, so a caller cannot learn a token a byte at a time.
   Length first: timingSafeEqual throws on a mismatch, and length is not the
   secret. */
function sameToken(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  if (x.length !== y.length || x.length === 0) return false;
  return crypto.timingSafeEqual(x, y);
}

/* #4792: the name a token was minted for, or null for a token minted before names were kept (or one whose name does
   not key to the file it sits in, which only a hand-edited store could hold: read as unnamed, never trusted). */
function tokenName(t, key) {
  if (!t || typeof t.name !== 'string' || !t.name) return null;
  try { return store.safeKey(t.name) === key ? t.name : null; } catch { return null; }
}

/* #4792: true when the file for this key holds named tokens for more than one name ("Mara" and "mara"). Then the
   KEY no longer says which agent, so nothing may be resolved by key alone (a paneless row, the paneless fallback). */
function namesClash(held, key) {
  const names = new Set();
  for (const t of held) { const n = tokenName(t, key); if (n) names.add(n); }
  return names.size > 1;
}

/* #4763: marks a refusal made because more than one of our running agents shares the token's key. */
const CLASH = Symbol('kosmos.sendertoken.clash');
const CLASH_LOGGED = new Set();
/* #4792: its own set, cleared by nothing: a key whose named tokens clash stays clashed until a token file changes,
   and one twin resolving must not re-arm the other's refusal into a log line per request (review 2). */
const NAMED_CLASH_LOGGED = new Set();

/**
 * Who is presenting this token, and which run of them. Returns
 * `{ ok, card, instance }` or `{ ok:false, because }`, the same contract
 * `messages.resolveSender` keeps.
 *
 * ⚠️ THE ROSTER TIE IS NOT OPTIONAL. A token whose agent is not a tied row
 * resolves to nothing: the token says WHICH row to look at, the roster decides
 * whether that row may speak.
 */
function resolve(token, roster) {
  const presented = String(token == null ? '' : token).trim();
  if (!presented) {
    return { ok: false, because: NO_TOKEN };
  }
  let names;
  try {
    names = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: false, because: NO_MATCH };
    return { ok: false, because: 'we could not read the sender tokens, so we could not tell who this is from' };
  }
  for (const f of names) {
    const key = f.slice(0, -'.json'.length);
    let held;
    try { held = readTokens(key); } catch { continue; }
    const hit = held.find((t) => sameToken(t.token, presented));
    if (!hit) continue;
    /* #4738: whose row it is FIRST, and a name that cannot be keyed (a stranger's tmux session named "!!") is simply
       not this agent. Keying every row before that check threw "invalid agent name" for the whole roster, so one such
       session sorted ahead of the agents broke every agent's token, with a message that blamed the agent. */
    const keyOf = (name) => { try { return store.safeKey(name); } catch { return null; } };
    /* #4792: a token that carries its agent's name answers for THAT agent only. A row with a tmux session must have
       exactly that name, so "Mara"'s token never resolves as pane agent "mara", running or stopped. A row with no
       session (status.js: a paneless or never-run agent, listed with the KEY as its sessionName) is matched by key,
       and only while no other name has tokens in this file: the board knows such an agent only by its key, so the
       card stays under the key (its messages are addressed and delivered by it). ⚠️ Residual: such a row cannot
       tell remote "Kip" from a stopped "kip" that holds no tokens; see the plan. `session` and not `paneless`:
       paneRoster() rows carry no `paneless` field, and both producers carry `session`. A token minted before names
       were kept has none and falls through below. */
    const named = tokenName(hit, key);
    if (named !== null) {
      const twins = namesClash(held, key);
      const rows = Array.isArray(roster)
        ? roster.filter((a) => a && a.isNamedOurs === true && a.sessionName && (a.session
          ? a.sessionName === named
          : !twins && keyOf(a.sessionName) === key))
        : [];
      if (rows.length !== 1) {
        /* #4792 review 2: a PANE row under this key with another name has shown it is not this token's agent (its
           own token would have matched it). Marked like a clash so the paneless fallback cannot admit this token
           by the key that row keeps alive. A legitimate agent loses nothing: its own row would have matched. */
        const paneTwin = Array.isArray(roster) && roster.some((a) => a && a.isNamedOurs === true && a.session
          && a.sessionName && a.sessionName !== named && keyOf(a.sessionName) === key);
        /* Two names under one key with no row of their own: both go mute, so log it once per key. */
        if (twins && !NAMED_CLASH_LOGGED.has(key)) {
          NAMED_CLASH_LOGGED.add(key);
          console.warn(`[sendertoken] #4792: tokens for more than one name are filed under the key "${key}"; each is refused unless its own pane row is running, until one is removed or renamed`);
        }
        return { ok: false, because: NO_MATCH, ...((twins || paneTwin) ? { [CLASH]: true } : {}) };
      }
      return { ok: true, card: rows[0], instance: hit.instance || null };
    }
    /* #4792: an older token in a file where two names now hold tokens: the key no longer says whose it is. Refused
       here as on the key-only paths (the paneless fallback, the token-only reads, the outbox), marked so the
       fallback does not re-admit it. */
    if (namesClash(held, key)) return { ok: false, because: NO_MATCH, [CLASH]: true };
    const cards = Array.isArray(roster)
      ? roster.filter((a) => a && a.isNamedOurs === true && a.sessionName && keyOf(a.sessionName) === key)
      : [];
    /* A token matching a file but no tied roster row is the revoked or stale
       case, and it must read the same as a token we never issued. Saying "that
       agent is gone" would confirm the token was once real.
       #4763: safeKey is lossy ("Mara" and "mara", "ma.ra" and "mara" share a key, and so one token file), so two
       running agents of ours can both match. Taking the first let one agent's token speak as the other. With
       more than one, NO agent is resolved: the answer is the same as a token we never issued, never a guess.
       Creating an agent and POST /api/agent-token refuse a key clash with a RUNNING pane agent (and, since #4845, the
       token route refuses any created agent's key at issuance); this covers a
       clash they cannot see (a session made outside Kosmos, or two made while one was stopped and now both
       running). It covers ONLY two ROWS: with one of them stopped, or with a remote twin whose paneless row
       dedupes against the pane row, there is one row and the other's token (same file, no owner field)
       resolves as it. #4792 closes that for tokens that carry their name (above); this is the path for older ones.
       The refusal carries CLASH (a Symbol: never serialized, so the words stay NO_MATCH) so the caller's
       paneless fallback, which resolves by key alone, does not re-admit the token as the key. */
    if (cards.length > 1) {
      /* Both agents go mute at once and the answer is NO_MATCH by design, so the operator's only trace is here.
         Once per clash: every request from either agent would otherwise log it; one clean resolve re-arms it. */
      if (!CLASH_LOGGED.has(key)) {
        CLASH_LOGGED.add(key);
        console.warn(`[sendertoken] #4763: ${cards.length} agents of ours are filed under the token key "${key}" (${cards.map((c) => c.sessionName).join(', ')}); their tokens are refused until one is renamed or stopped`);
      }
      return { ok: false, because: NO_MATCH, [CLASH]: true };
    }
    if (cards.length !== 1) return { ok: false, because: NO_MATCH };
    CLASH_LOGGED.delete(key);   // the clash (if there was one) is over, so a later one logs again
    const card = cards[0];
    return { ok: true, card, instance: hit.instance || null };
  }
  return { ok: false, because: NO_MATCH };
}

/**
 * Which agent does this token belong to, WITHOUT asking the roster?
 *
 * 🛑 WHY THIS EXISTS SEPARATELY FROM `resolve`. `resolve` ends by finding the
 * agent's CARD in the roster, and the roster is built from `tmux list-panes`.
 * That is correct for every caller that needs to know an agent is a live,
 * tied, listable member -- which is every caller today.
 *
 * ⚠️ IT IS EXACTLY WRONG FOR THE ONE CALLER THAT IS TRYING TO ESTABLISH THAT
 * AN AGENT EXISTS AT ALL. A machine with no tmux produces no panes, so no
 * cards, so a PERFECTLY VALID token resolves to nothing -- and the heartbeat
 * whose whole job is to say "I am here" cannot say it. Chicken and egg,
 * and this is the egg.
 *
 * 🔑 THE TOKEN STORE IS ALREADY A ROSTER OF AGENTS-BY-CREDENTIAL, and unlike
 * the pane roster it does not care how the agent is run. This exposes that
 * reading without inventing a second source of truth for it.
 *
 * ⚠️ THE DISCLOSURE PROPERTY OF `resolve` IS PRESERVED, DELIBERATELY. Its
 * comment says a known token with no card "must read the same as a token we
 * never issued", because a distinct message would confirm the token was once
 * real. Every refusal below is the SAME SENTENCE for the same reason: not
 * issued, retired, unreadable store -- one answer.
 *
 * 📌 A RETIRED TOKEN CANNOT PASS. `readTokens` returns only currently-held
 * tokens, so `retire`/`revoke` remain the way an agent is cut off, and they
 * work on this path exactly as they do on `resolve`.
 */
function resolveName(token) {
  const presented = String(token == null ? '' : token).trim();
  const no = { ok: false, because: NO_MATCH };
  if (!presented) {
    return { ok: false, because: NO_TOKEN };
  }
  let names;
  try { names = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')); } catch { return no; }
  for (const f of names) {
    const key = f.slice(0, -'.json'.length);
    let held;
    try { held = readTokens(key); } catch { continue; }
    const hit = held.find((t) => sameToken(t.token, presented));
    if (!hit) continue;
    /* The filename IS the safeKey'd session name. #4792: `name` is the agent's own name when the token carries it
       (null for an older token: the caller has only the key). `twins` says this file holds named tokens for more
       than one name, so the KEY alone does not say which agent: a caller that resolves by key must refuse. */
    // kosmos#8372: `launcher` too ('remote' for a token issued to another computer), so a caller can tell a run's token from it.
    return { ok: true, key, name: tokenName(hit, key), twins: namesClash(held, key), instance: hit.instance || null, launcher: hit.launcher || null };
  }
  return no;
}

/**
 * #4491: the agents that launch with KOSMOS_AGENT_TOKEN_ONLY=1, so their CLIs, report hook and bridges present
 * their own token alone and never read the board token. Read by the Mac supervisor's launch (bin/agent-supervisor.sh)
 * only: a Windows launch or an adopted agent does not read it yet. The pilot setting, one agent first: a file beside the
 * token store, `{ "agents": ["<roster name>", ...] }`, matched EXACTLY (not by safeKey, which two names can
 * share, #4792). Under the agent's OWN store root: a named-world agent reads its world's file, not the default's.
 * Anything else (no file, unreadable, a wrong shape) is false, today's behaviour: the switch only
 * ever narrows an agent, so failing toward off is failing toward what every agent does now.
 */
function tokenOnlyFile() { return path.join(store.ROOT, 'agent-token-only.json'); }
/* #4491: the token-only roster's reader for membership and the refresh, so membership-check (tokenOnlyFor) and the
   board-start refresh (setup-assistant.refreshTokenOnlyGuards) do not each re-derive the {agents:[...]}
   shape. Anything unreadable or wrong-shaped is an empty list -- the switch only ever narrows an agent,
   so failing toward an empty roster fails toward today's behaviour. One deliberate second reader:
   setup-assistant.boardCredentialPaths parses the file itself, because the undo copier must tell an ABSENT list (no
   token-only agents) from an UNREADABLE one (it cannot say what to protect), which an empty list here cannot. */
function tokenOnlyList() {
  let j;
  try { j = JSON.parse(fs.readFileSync(tokenOnlyFile(), 'utf8')); } catch { return []; }
  if (!j || !Array.isArray(j.agents)) return [];
  return j.agents.filter((a) => typeof a === 'string' && a);
}
function tokenOnlyFor(name) {
  if (typeof name !== 'string' || !name) return false;
  return tokenOnlyList().some((a) => a === name);
}

module.exports = {
  mint, newestTokenOf, revoke, revokeIfUnchanged, retire, endedSince, endedLogFile, endedDir, compactEnded, newestPerName, resetCompactNotesForTests,
  ENDED_DIRNAME, ENDED_COMPACT_AT_BYTES, SEALED_KEEP_MS, holdsTokens, heldValues, keyHoldsOthers, retireLauncher, live, instanceState, keys, resolve, resolveName, tokenOnlyFor, tokenOnlyList, tokenOnlyFile, CLASH, DIR, MAX_LIVE,
  NO_MATCH };   // #5333: exported so the CLIs' recovery hint is pinned to the one sentence (cli.token-refused-5333.test.js)
