'use strict';

/**
 * Answer Claude Code's trust-this-folder question for a workspace Kosmos
 * itself just made.
 *
 * ⚠️ THE PROBLEM IS NOT THE PROMPT, IT IS WHAT THE PROMPT COSTS US. Every new
 * agent stopped on it before its person had touched anything, so the card said
 * `Needs you` at birth. If EVERY new agent needs you, the badge stops
 * separating an agent that genuinely needs an answer from one that was merely
 * born, and that is the same failure as a success message that says everyone
 * received it: a true signal made useless by firing when nothing is wrong.
 * (Splinter's framing, #164.)
 *
 * 🔑 AND THE FOLDER IS OURS. Kosmos creates `~/work/workers/<name>`, writes the
 * agent's instructions into it, and then asks the person to vouch for it. There
 * is nothing for them to review that we did not put there a second earlier.
 *
 * ⚠️ THIS IS ANOTHER TOOL'S CONFIG FILE, so every rule below is about touching
 * as little of it as possible. The write itself is not a guess: Claude Code
 * prints this remedy in its own words when it refuses an untrusted workspace —
 *
 *     this workspace has not been trusted. Run Claude Code interactively here
 *     once and accept the trust dialog, or set
 *     projects[<path>].hasTrustDialogAccepted: true in <config>
 *
 * — so the key, the location and the value are the ones the tool documents,
 * verified in the shipped 2.1.238 binary rather than remembered. It is still
 * treated as fragile: nothing here throws, and every refusal leaves the file
 * exactly as it was, which returns the person to today's behaviour.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// #3088: the config/settings/record writers below are read-modify-write + atomic
// rename. The rename never half-writes, but two processes writing the SAME file can
// still LOST-UPDATE (one's read predates the other's rename). Acceptable at CREATE
// (agents are added one at a time), but #2808 class-1 (a) now re-applies trustFolder +
// preacceptBypass on EVERY relaunch, so a launchd restart storm writes the same
// ~/.claude.json / settings.json concurrently. The public wrappers below serialize
// each writer with the fleet's mkdir-atomic file lock, keyed per TARGET FILE.
const { withFileLock } = require('./filelock');
const securewrite = require('./securewrite');

/* 🛑 A FUNCTION, NOT A CONST (#1432). Frozen at require time this read past
   the sandbox seam: a caller setting `AGENT_WORKFORCE_HOME` AFTER requiring
   this module operated on the operator's real machine while believing it was
   sandboxed. Measured elsewhere in this class: `accounts.list()` returned four
   of the operator's real accounts against an empty fixture (#1419). */
function homeDir() { return os.homedir(); }

/**
 * The ON-DISK canonical spelling of a path -- the exact case (and unicode
 * normalization) the filesystem stores. This is what the RUNNER looks up: both
 * Claude Code (via process.cwd() = getcwd()) and codex (via
 * std::fs::canonicalize) resolve their working directory to the on-disk spelling
 * before matching the trust key.
 *
 * 🛑 fs.realpathSync (the JS variant) IS NOT THIS, and #2129's first fix wrongly
 * assumed it was. Measured on macOS: `fs.realpathSync('~/work/x')` on a disk
 * holding '~/Work/x' returns the INPUT case '~/work/x'. `fs.realpathSync.native`
 * -- the OS realpath(3) -- returns '~/Work/x'. That is the SAME OS call the runner
 * uses (getcwd / std::fs::canonicalize), so keying on it matches the runner's
 * lookup BY CONSTRUCTION, in one syscall, folding case AND unicode exactly as the
 * filesystem does (a hand-rolled JS toLowerCase/normalize only approximates it).
 * Verified: realpathSync.native(lowercase) === process.cwd()-after-chdir. The repo
 * already proved this property in `projects.js` resolveReal (measured 2026-08-13).
 * So an agent launched in the lowercase spelling (workersDir hardcodes 'work')
 * looks up the capital one; a plain-realpath key missed it and the runner's
 * trust menu fired on a fresh macOS user (Josh's 0.6.42 re-test, both runners).
 * Falls back to path.resolve on an absent path so callers never throw.
 */
function canonicalOnDisk(p) {
  try { return fs.realpathSync.native(p); }
  catch { return path.resolve(String(p)); }
}

/**
 * ⚠️ The SAME override `subscription.js` uses, deliberately — both read the one
 * file, and a test that pointed only one of them at a fixture would read the
 * operator's real account through the other.
 */
/**
 * 🛑 #1629: WHICH CONFIG CLAUDE CODE ACTUALLY READS, WHICH IS NOT ALWAYS OURS.
 * Claude Code reads trust from `$CLAUDE_CONFIG_DIR/.claude.json` when that
 * variable is set, and from `~/.claude.json` when it is not. This resolved only
 * the second, so on an agent pointed at another account Kosmos wrote the trust
 * flag into a file the agent does not read, while the agent read a file where it
 * was never written.
 *
 * Measured on this machine, one folder, three configs, with a control:
 *     ~/.claude.json                    hasTrustDialogAccepted TRUE   (55 projects)
 *     ~/.claude-account-b/.claude.json  FALSE                         (17 projects)
 *     ~/.claude-account-c/.claude.json  FALSE                         (13 projects)
 * ⇒ Trust is recorded PER CONFIG DIR, so a flip re-arms every trust decision the
 * agent had already made, and the prompt it lands on has `No, exit` preselected.
 *
 * ⚠️ `dir` IS THE ACCOUNT'S DIRECTORY, NOT OUR OWN ENVIRONMENT. A caller writing
 * trust for an agent it is about to point somewhere passes that destination; the
 * env var below is only the fallback for "the config THIS process would read".
 * Conflating the two would write an agent's trust into the server's own account.
 */
const CONFIG = (dir) => {
  if (dir) return path.join(String(dir), '.claude.json');
  if (process.env.AGENT_WORKFORCE_CLAUDE_CONFIG) return process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  /* Honoured because Claude Code honours it: a Kosmos running under its own
     CLAUDE_CONFIG_DIR must not write into the default account's file. */
  if (process.env.CLAUDE_CONFIG_DIR) return path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json');
  return path.join(homeDir(), '.claude.json');
};

// 🛑 #2129 (the wedge on UPDATE, not just fresh install). A DEFAULT-account agent
// launches with NO CLAUDE_CONFIG_DIR in its plist, so Claude Code reads
// ~/.claude.json. But the Kosmos board inherits the app's launch environment,
// which on a used machine can carry CLAUDE_CONFIG_DIR -- and CONFIG(null) HONOURS
// it (the branch right above). So the default-account trust write landed in the
// ENGINE's account config while the agent read ~/.claude.json: trust written,
// agent still stops on the prompt. That is why the fresh Mac Mini (clean env)
// worked and an updated used machine did not -- a clean-env-vs-used-env split,
// not a file-absent-vs-present one. The write for an agent that will run on the
// DEFAULT account must therefore target what a no-CLAUDE_CONFIG_DIR agent reads,
// IGNORING the engine's own CLAUDE_CONFIG_DIR. AGENT_WORKFORCE_CLAUDE_CONFIG stays
// honoured so a test/sandbox redirects both the write and the simulated read.
const defaultAgentConfig = () =>
  process.env.AGENT_WORKFORCE_CLAUDE_CONFIG
  || path.join(process.env.AGENT_WORKFORCE_HOME || homeDir(), '.claude.json');

const KEY = 'hasTrustDialogAccepted';

/**
 * kosmos#4260: the spelling Claude Code ITSELF reads for `dir`, when it is not the native key (#2281), else null.
 *
 * MEASURED on the Windows box (2026-11-09, Claude Code 2.1.316, an isolated config whose only trust entry was the
 * folder's long native spelling): started in a JUNCTION to that folder -> no dialog (it resolves links); started in
 * the folder's 8.3 SHORT spelling (`TRUST-~1`) -> THE TRUST DIALOG, "No, exit" preselected (it keeps the name as
 * given); started in a lowercased spelling -> no dialog (case is not the problem); and an entry written under the
 * SHORT spelling was read for the short start. Node's JS `fs.realpathSync` behaves exactly that way (it resolves
 * links and keeps each name as given), so its spelling is the one Claude Code reads.
 *
 * It is a SECOND key, never a replacement for the native one: the native key still covers a start in the long
 * spelling (and case, which the JS realpath would keep). It is returned whenever the two differ by more than letter
 * case, which is any spelling the native realpath rewrites and Claude Code does not: an 8.3 name (measured), a `subst`
 * drive (measured 11-09: with only the native C:/ key a start on the subst letter showed the dialog, with the
 * letter's own key it did not), and by the same rule a mapped network drive (not measured: no mapped drive here).
 * Windows only: elsewhere none of these exist and the native key is the read one.
 */
/* Two config paths that name one file: case-blind on Windows, where the file system is. */
function sameFile(a, b) {
  const ra = path.resolve(String(a));
  const rb = path.resolve(String(b));
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}
/* (`dir` is a plain drive or UNC path, as every caller hands over; a `\\?\`-prefixed one is out of scope and would
   simply get a second key Claude Code never reads, never a wrong one it does.) */
function runnerSpelling(dir, nativeKey) {
  if (process.platform !== 'win32') return null;
  let js;
  try { js = fs.realpathSync(dir); }
  catch { return null; }
  js = js.split(path.sep).join('/');
  return js.toLowerCase() === nativeKey.toLowerCase() ? null : js;
}

/* #3383 launch side. Claude Code's own FIRST-RUN onboarding (the v2.1.278 "choose the
   text style" theme picker, and any onboarding step behind it) is lifted by this TOP-LEVEL
   key in the account's .claude.json -- the SAME file trustFolder writes, a DIFFERENT file
   than BYPASS_KEY's settings.json. Measured on this box (same claude v2.1.278 Josh runs): a
   fresh CLAUDE_CONFIG_DIR launched interactively parks on the theme picker; seeding
   hasCompletedOnboarding:true makes it vanish (it jumps straight to the trust prompt, which
   trustFolder already pre-accepts). It is the third first-run gate a CLEAN install meets,
   after trust and bypass -- fleet dirs never see it because they are already onboarded, the
   identical reason the bypass prompt only bites a fresh install. Kosmos never seeded it
   (git log -S is empty), so this is a MISSING pre-accept, not a regression. */
const ONBOARDING_KEY = 'hasCompletedOnboarding';

/* #1919 launch side. The Bypass-Permissions consent is lifted by this TOP-LEVEL key in
   settings.json (measured: every fleet config dir carries it, which is why fleet agents
   never meet the prompt and a fresh product install does). settings.json is a DIFFERENT
   file than CONFIG's .claude.json, at a DIFFERENT path -- `<config-dir>/settings.json`,
   where the config dir is the account's own dir, else $CLAUDE_CONFIG_DIR, else ~/.claude.
   NOT `~/.claude.json`. Writing the key to the wrong file is a SILENT no-op, the exact
   failure trustFolder's comments warn about, so the resolution is spelled out here rather
   than reused from CONFIG (which resolves .claude.json and would put it in the wrong place). */
const BYPASS_KEY = 'skipDangerousModePermissionPrompt';
/* #5039 (Josh 2026-10-02 11:14): when Opus 5.5's safeguards flag a message, Claude Code stops on a modal asking to
   switch to Opus 4.8, and an agent nobody is watching sits there unread. This key is what Claude Code writes when the
   person picks "Switch automatically", so an agent Kosmos runs keeps working on 4.8 instead of waiting. Written in the
   same settings.json as BYPASS_KEY, only when absent: an explicit value (false) is the person's choice and is kept. */
const SWITCH_KEY = 'switchModelsOnFlag';
const SETTINGS = (dir) => {
  if (dir) return path.join(String(dir), 'settings.json');
  if (process.env.CLAUDE_CONFIG_DIR) return path.join(process.env.CLAUDE_CONFIG_DIR, 'settings.json');
  return path.join(homeDir(), '.claude', 'settings.json');
};

// #2129: the Bypass-Permissions consent write (#1919) has the SAME default-account
// divergence as CONFIG -- SETTINGS(null) honours the engine's CLAUDE_CONFIG_DIR,
// but a default-account agent reads ~/.claude/settings.json. So a default-account
// bypass write must target that, skipping the engine's CLAUDE_CONFIG_DIR, or the
// agent clears the trust prompt and then stops on the bypass prompt instead (the
// same wedge, one prompt over). AGENT_WORKFORCE_CLAUDE_SETTINGS is the test seam
// (parallel to AGENT_WORKFORCE_CLAUDE_CONFIG) so a sandbox never touches the real file.
const defaultAgentSettings = () =>
  process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS
  || path.join(process.env.AGENT_WORKFORCE_HOME || homeDir(), '.claude', 'settings.json');

/* #3088: the ONE derivation of which file each writer targets, so the #3088 lock
   wrappers below lock the SAME file their inner writer writes (a second derivation
   would be the two-derivations defect - and a lock on the wrong file serialises
   nothing). trustFolder / folderTrusted key off configTarget(opts); preacceptBypass
   off settingsTarget(...). The #2129 default-account rule lives here now, once. */
const configTarget = (opts) =>
  (opts && opts.agentDefaultAccount && !opts.configDir) ? defaultAgentConfig() : CONFIG(opts && opts.configDir);
const settingsTarget = (configDir, agentDefaultAccount) =>
  (agentDefaultAccount && !configDir) ? defaultAgentSettings() : SETTINGS(configDir || null);

// #3088: run a config/settings writer under the fleet file lock, but take the lock
// only when the target's PARENT dir exists. The lock (<target>.lock) is itself a
// mkdir in that parent, and its whole job is to serialise a read-modify-write on an
// EXISTING file. When the parent is absent there is no file to lost-update, the lock's
// mkdir would fail with ENOENT, and every inner path that reaches here in that state
// REFUSES without writing: trustFolder / forgetFolder with no createIfAbsent (the
// "Claude Code has not run..." / "we could not read..." refusals), and preacceptBypass
// on a parent that could not be created (its "we could not write to their settings
// file" refusal). A create-capable caller mkdirs the parent BEFORE calling this, so its
// write path always locks; the unlocked path is reached only when that mkdir itself
// failed. So run the inner directly when the parent is absent, returning the same
// {ok:true,value} envelope withFileLock would, rather than let the lock's own ENOENT mask
// the inner's honest, specific refusal as the generic 'we could not get exclusive access'
// -- the regression the #2129 default-refuse test caught. This is why the message-bearing
// writers (trustFolder, forgetFolder, preacceptBypass) use withWriteLock; the record
// writers, which return a bare boolean / void and carry no specific message to mask, keep
// raw withFileLock (see their comments). Callers unwrap `value` as on a real lock success.
function withWriteLock(target, inner) {
  let parentExists = false;
  try { parentExists = fs.statSync(path.dirname(target)).isDirectory(); } catch { parentExists = false; }
  return parentExists ? withFileLock(target, inner) : { ok: true, value: inner() };
}

/**
 * Save a Claude Code config or settings file this module rewrote (#5434 slice 6).
 *
 * Through securewrite.writeSecret, which carries every guard the old inline writers had:
 * - a temp name that is OURS (pid, thread, start time, sequence), created `wx`, so a symlink
 *   planted at it is refused rather than followed, and a file planted at the name an attempt creates is
 *   never unlinked (the unlink is gated on that attempt having created it);
 * - born at the preserved mode and then set to it on the fd, for umask exactness. That set is best effort
 *   now (the old chmod's failure refused the save); a temp it misses is still never looser than the
 *   preserved mode, because it was created at that mode less the umask;
 * - an atomic rename, never an in-place rewrite (`atomicOnly`), so a failed save leaves the old file.
 * and adds what they lacked: the temp is flushed before the rename and the folder after it, so a
 * crash cannot leave the file at full length but zero-filled (#5431). `ownTempsOnly`: this is the
 * person's own folder, so only THIS file's dead temps are reaped, never a folder-wide sweep.
 * ⚠️ THAT REAP IS THE ONE NEW DELETE PATH in the person's folder (their home folder, for the default
 * account): a file beside the target whose name has securewrite's exact temp shape for THIS file and
 * whose writer's pid is dead is unlinked, a planted one included (a link is unlinked, never followed).
 * The old writers deleted nothing they had not created. It narrows, not retires, "a crash can leave a
 * stray file": old-named `.new` temps are never reaped, nor is a temp whose dead writer's pid was reused.
 * The mode stays the callers' `st.mode & 0o7777` on every platform, as the old writers carried it; on
 * Windows that is only the read-only bit, so a read-only file is refused as before (now after three
 * attempts). store.js passes no mode there; aligning the two is left for its own change.
 * Returns false on any failure; the callers turn that into their own refusal.
 */
function saveConfig(target, data, prevMode, forgetting) {
  /* kosmos#10803 slice 2: the backstop for every write this module makes (folder trust, bypass, onboarding, imports):
     a test board never writes this computer's own Claude config (engine/testboardhome.js). Create refuses such an agent
     first, with the sentence; this keeps any other path (an account move, a launch) from writing it either. */
  if (!forgetting) { try { if (require('./testboardhome').reachesRealHome(target)) return false; } catch { return false; } }
  try {
    securewrite.writeSecret(target, JSON.stringify(data, null, 2) + '\n', prevMode, { atomicOnly: true, ownTempsOnly: true });
    return true;
  } catch { return false; }
}

/**
 * @param {string} dir absolute path of a folder KOSMOS CREATED. The caller
 *   proves that; this function does not guess it, because the two cases are
 *   not distinguishable from the folder afterwards and only one of them is
 *   ours to answer for. A folder the person chose themselves is a case where
 *   the prompt is doing its job.
 * @returns {{ok: true, already: boolean, key: string} | {ok: false, because: string}}
 *   `key` is the resolved path that was written. The rollback gates on it, so
 *   it is part of the contract rather than a convenience.
 */
/**
 * `opts.configDir` (#1629): the ACCOUNT whose config should carry the trust, for
 * a caller that is pointing an agent somewhere. Absent means "the config this
 * process would read", which is what every pre-#1629 caller meant.
 */
// #3088: public entry point - serialise the read-modify-write below against any
// other writer of the SAME config file (a concurrent trustFolder or forgetFolder),
// so a restart-storm cannot lost-update the trust key. The lock is keyed on the
// exact target the inner writes (configTarget), best-effort per filelock's contract.
function trustFolder(dir, opts) {
  const target = configTarget(opts);
  // #3088: under createIfAbsent the inner CREATES the config file (and, on a fresh
  // macOS user, its parent dir), so make the parent HERE first -- withWriteLock takes
  // the lock only when the target's parent already exists, and the write path must be
  // locked. This never creates the config FILE itself, so the refuse-on-absent
  // contract is unchanged; it is a no-op when the parent already exists (the
  // default-account parent, ~, always does). When the caller did NOT opt into creation
  // and the parent is absent, withWriteLock runs the inner unlocked, so its honest
  // "Claude Code has not run on this computer yet" refusal is preserved rather than
  // masked by the lock's ENOENT.
  if (opts && opts.createIfAbsent) { try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch { /* the inner reports a real write failure */ } }
  const r = withWriteLock(target, () => trustFolderInner(dir, opts));
  return r.ok ? r.value : { ok: false, because: r.because };
}

/**
 * kosmos#4260: the second key of a trustFolder answer (or of a record) as one an undo or a record may hold, or null.
 * ONE rule for every path that records or takes back a second key (recordWriteInner, forgetFolderInner, and through
 * them create.js and remove.js), so they cannot disagree: it must be shaped like one (an object with an absolute string
 * key), and not marked `forgettable: false` (written into another account's config, not CONFIG(), the file every undo
 * edits; an undo there could reach a same-spelled key that is the person's own). A record's copy carries no flag: it
 * was only ever stored when this rule said yes.
 */
function ownedAlso(also) {
  if (!also || typeof also !== 'object' || typeof also.key !== 'string' || !path.isAbsolute(also.key)) return null;
  if (also.forgettable === false) return null;
  const out = { key: also.key, madeEntry: also.madeEntry === true };
  if (also.displaced !== undefined) out.displaced = also.displaced;
  return out;
}

function trustFolderInner(dir, opts) {
  // #2129: for an agent that will run on the DEFAULT account (no configDir, so it
  // launches with no CLAUDE_CONFIG_DIR and reads ~/.claude.json), target that file
  // rather than CONFIG(null), which would follow the ENGINE's own CLAUDE_CONFIG_DIR.
  const target = configTarget(opts);

  if (!dir || !path.isAbsolute(dir)) {
    return { ok: false, because: 'that is not an absolute folder path' };
  }

  // The key is the path the RUNNER will look up: the ON-DISK canonical spelling
  // (case + unicode as the filesystem stores it), which fs.realpathSync.native
  // -- the OS realpath(3) -- returns exactly, being the same call the runner uses
  // (process.cwd() / std::fs::canonicalize). See canonicalOnDisk. #2129/#5: the
  // plain fs.realpathSync did NOT case-fold, so a lowercase-launch key missed the
  // runner's capital lookup and the trust menu fired on a fresh macOS user. One
  // call does both the existence check (it throws on an absent/unreachable dir)
  // and the key, closing the check-then-resolve TOCTOU.
  let key;
  /* ⚠️ realpathSync.native DIRECTLY, not through canonicalOnDisk: that helper
     SWALLOWS a missing folder and falls back to path.resolve, and THIS call
     site's refusal ("that folder is not there") depends on the throw. Routing it
     through the helper while fixing the separator bug below would have quietly
     accepted a folder that is not on disk -- a regression introduced by a
     cleanup, which is the shape this file has already been bitten by. */
  try { key = fs.realpathSync.native(dir); }
  catch { return { ok: false, because: 'that folder is not there' }; }
  /* 🛑 AND THE SEPARATORS ARE CLAUDE CODE'S, NOT THIS HOST'S. Everything above
     reasons about the exact SPELLING of this key -- symlinks, then case-folding
     via realpathSync.native -- because a key Claude Code does not read is a
     trusted entry that does nothing and reports success. This is the third axis
     of the same concern, and the only one that is invisible on macOS: on Windows
     `realpathSync.native` returns `C:\Users\...`, and Claude Code spells its own
     project keys with FORWARD SLASHES.

     MEASURED ON THE WINDOWS BOX 2026-09-07, both arms, same config, same Claude
     version (2.1.263), one variable:
       key "C:/Users/<user>/trust-test-fwd"  -> no dialog, straight to the prompt
       key "C:\Users\<user>\trust-test-back" -> THE TRUST DIALOG, "No, exit" preselected
     The control is what makes it decisive: pre-accepting trust works, and only
     the backslashed spelling fails to be read.

     ⚠️ SO THIS FUNCTION SILENTLY DID NOTHING ON WINDOWS, in the worst way
     available: it wrote, returned ok, and left every Kosmos-created agent facing
     the prompt with `No, exit` preselected -- which is the agent dying at birth,
     the exact catastrophic first-run failure the #2129 comment below describes,
     reached by an axis nobody had checked.

     📌 Inert on POSIX, where `path.sep` is already '/' and this is the identity —
     which is also why no test on this fleet could ever have caught it. */
  key = key.split(path.sep).join('/');
  // kosmos#4260: and, for a folder handed over in 8.3 spelling on Windows, the spelling Claude Code reads (above).
  const also = runnerSpelling(dir, key);

  // ⚠️ A SYMLINKED CONFIG IS SOMEBODY'S ARRANGEMENT. Renaming over it replaces
  // the link with a file — the same severing the installer refuses for
  // settings.json, for the same reason.
  try { if (fs.lstatSync(target).isSymbolicLink()) return { ok: false, because: 'their config file is a symlink' }; }
  catch { /* absent is handled below, on its own terms */ }

  // 🛑 #2129: CREATE the config when absent, but ONLY when the caller opts in.
  // The default is still refuse (every existing caller and test relies on it).
  // A fresh macOS user has no ~/.claude.json, so an agent Kosmos just made would
  // hit Claude Code's trust prompt in a non-interactive TUI it cannot answer
  // (default = "No, exit" = the agent dies), the catastrophic first-run failure
  // #2129 is about, on the DEFAULT provider. The create-time caller (which made
  // the folder moments ago) passes createIfAbsent, exactly as preacceptBypass
  // already CREATES settings.json on a fresh install (#1919). The file we write
  // holds ONLY projects[key].hasTrustDialogAccepted (no session fields), so it
  // is a trust PREFERENCE, not a fabricated session history, which is the
  // distinction the refuse-on-absent default was protecting.
  const createIfAbsent = !!(opts && opts.createIfAbsent);
  let data;
  // prevMode is non-null at the write on every path that reaches it: statSync
  // sets it from the existing file, and the create paths below set it to 0o600
  // (a config holding account/session details is born private) before falling
  // through. An earlier comment reasoned "every path out returns"; the
  // createIfAbsent paths do NOT return, but they set prevMode explicitly, so the
  // invariant the write depends on still holds.
  let prevMode = null;
  let madeFile = false;
  try {
    const st = fs.statSync(target);
    prevMode = st.mode & 0o7777;
    // ⚠️ ABSENT AND EMPTY REFUSE BY DEFAULT, and that direction is chosen rather
    // than fallen into. No file means Claude Code has never run on this Mac, so
    // there is no shape here to merge into and we would be CREATING another
    // tool's config from nothing. Under createIfAbsent, an empty file is filled
    // (a projects-only entry is a preference, not a fabricated history). Its
    // existing mode is KEPT (prevMode from statSync above), not tightened to
    // 0o600, matching preacceptBypass's empty-file path: the file was already on
    // disk at a mode the person chose, so only a file we CREATE from absent
    // (below) is born private. `madeFile` is NOT set here -- the file (and its
    // parent dir) already exist, so no mkdir is needed; madeFile means strictly
    // "we created the file from ENOENT".
    if (st.size === 0) {
      if (!createIfAbsent) return { ok: false, because: 'their config file is empty' };
      data = {};
    } else {
      data = JSON.parse(fs.readFileSync(target, 'utf8'));
    }
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      if (!createIfAbsent) return { ok: false, because: 'Claude Code has not run on this computer yet' };
      data = {}; madeFile = true; prevMode = 0o600;
    } else if (err instanceof SyntaxError) {
      return { ok: false, because: 'we could not read their config file' };
    } else {
      return { ok: false, because: 'we could not read their config file' };
    }
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, because: 'their config file is not shaped the way we expect' };
  }

  const projects = data.projects;
  if (projects !== undefined
      && (projects === null || typeof projects !== 'object' || Array.isArray(projects))) {
    return { ok: false, because: 'their config file is not shaped the way we expect' };
  }

  const existing = (projects && projects[key]);
  if (existing !== undefined
      && (existing === null || typeof existing !== 'object' || Array.isArray(existing))) {
    return { ok: false, because: 'their config file is not shaped the way we expect' };
  }

  /* kosmos#4260: the second key's entry. One we would not understand is left alone (that key is not written), never a
     refusal: the main key is what this function promised before, and a launch that worked must not start failing over
     an extra line. */
  const alsoExisting = also ? (projects && projects[also]) : undefined;
  const alsoUnreadable = alsoExisting !== undefined
    && (alsoExisting === null || typeof alsoExisting !== 'object' || Array.isArray(alsoExisting));
  const keyDone = Boolean(existing && existing[KEY] === true);
  const alsoDone = !also || alsoUnreadable || Boolean(alsoExisting && alsoExisting[KEY] === true);

  // Already true is a SUCCESS, not a no-op we hide: the folder is trusted,
  // which is the whole outcome this function exists for. Saying so lets the
  // caller distinguish "we did it" from "it was already done" without either
  // one reading as a failure.
  if (keyDone && alsoDone) return { ok: true, already: true, key };

  // ⚠️ WHAT WE ARE ABOUT TO DISPLACE, carried out so the undo can put it back.
  // "Delete the key afterwards" is only a restore when the key was ABSENT
  // before — and it almost never is: 19 of the 22 entries on this machine, and
  // fifteen of fifteen worker folders, hold `false`. Deleting it there leaves a
  // state that was never true, and where the entry held nothing else it deletes
  // an entry we did not create, which is the one thing the undo exists not to do.
  const displaced = existing && (KEY in existing) ? existing[KEY] : undefined;
  const madeEntry = existing === undefined;

  // 🛑 A RECORDED `false` IS NOT A REFUSAL, AND AN EARLIER VERSION OF THIS FILE
  // REFUSED ON ONE BECAUSE I ASSUMED IT WAS. The premise was that Claude Code
  // writes `false` when somebody chooses "No, exit". Measured rather than
  // assumed: 19 of the 22 entries on this machine are `false`, and SIXTEEN of
  // those also carry completed-session metrics (`lastSessionId`, `lastCost`,
  // `lastDuration`). A session that was declined never runs long enough to write
  // those. `false` is what Claude Code records for a folder it has opened and
  // not been told to trust — a default, not an answer.
  //
  // ⚠️ AND THE GUARD WOULD HAVE REFUSED FOR THIS FEATURE'S OWN POPULATION. All
  // fifteen worker folders on this machine are `false` with a recorded session.
  // Remove an agent and make it again — which create.js's own refusal calls the
  // thing people almost always want — and every one of them would have hit
  // "they have already answered no for that folder": a sentence false about the
  // person, while the feature silently did nothing.
  //
  // 🔑 THE ARGUMENT FOR WRITING ANYWAY IS NOT THAT THE VALUE IS MEANINGLESS, IT
  // IS WHOSE FOLDER THIS IS. The caller reaches here only for a folder KOSMOS
  // CREATED, moments ago. Whatever an older entry at that path recorded, it was
  // about a folder that no longer exists; this one holds what we put in it.

  if (!data.projects) data.projects = {};
  // ⚠️ MERGE INTO the entry rather than replace it. An entry can carry a
  // person's allowedTools and their MCP servers; a fresh object with one key
  // would delete those and look like Claude Code lost them.
  if (!keyDone) data.projects[key] = Object.assign({}, existing || {}, { [KEY]: true });
  /* kosmos#4260: the second key, merged the same way, with what IT displaced, so an undo puts back exactly what was
     there. Reported apart from the main key's fields (`also`), and only when written: callers record and roll back
     the main key on `already: false`, and a main key the person had trusted themselves must never be recorded as ours.
     So when ONLY this key was new (the main one already true: the person trusted it, or an agent made before this
     change is relaunching), the answer stays `already: true`, the main record is not written, and kosmos#8322's
     also-record (recordAlsoWrite, below) holds the line instead, under the agent's name, for its removal to take back
     with forgetAlso. */
  let alsoWrote = null;
  if (also && !alsoDone) {
    /* `forgettable`: whether this key went into CONFIG(), the file forgetFolder (every undo: a failed start's, a
       removal's) edits. When it did not (an agent on another account), an undo would reach a SAME-SPELLED key in the
       default config, which could be the person's own, so every undo and record path skips a key marked false. */
    alsoWrote = { key: also, madeEntry: alsoExisting === undefined, forgettable: sameFile(target, CONFIG()) };
    if (alsoExisting && (KEY in alsoExisting)) alsoWrote.displaced = alsoExisting[KEY];
    data.projects[also] = Object.assign({}, alsoExisting || {}, { [KEY]: true });
  }

  // ⚠️ THE ONE HAZARD WE CANNOT DESIGN AWAY, stated rather than buried: this is
  // read-modify-write on a file a running Claude Code also writes. A session
  // that saves between our read and our rename loses that save. The window is
  // milliseconds and the rename is atomic, so the file is never half-written —
  // but "never corrupt" is not "never lost", and the honest version of this
  // comment says which one we bought.
  //
  // ⚠️ AND IT RUNS THE OTHER WAY TOO, which is the likelier direction and the
  // one that silently kills the feature: a Claude Code session already holding
  // its own in-memory copy will, on ITS next whole-file save, drop the entry we
  // just added. Nothing errors. The write succeeded, the agent asks the prompt
  // anyway, and the only symptom is the thing this change exists to remove.
  // Nothing here detects that; it is written down rather than guessed at later.
  //
  // #2129: when we created the config (madeFile), its directory may not exist on
  // a fresh macOS user, so the wx write below would fail with ENOENT. Make the
  // parent first, the same call preacceptBypass makes before its own create. A
  // no-op when the dir already exists.
  if (madeFile) { try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch { /* exists, or the write reports it */ } }
  // #5434 slice 6: through securewrite, which keeps every guard this writer had (a unique temp
  // name created `wx`, so a symlink planted at it is refused, never followed; born at the preserved
  // mode, then the mode set on the fd for umask exactness; a file planted at an attempt's own temp name
  // is never unlinked; see saveConfig for the one reap it adds) and adds
  // the flush before the rename and the folder flush after it, so a crash cannot leave this file at
  // full length but zero-filled (#5431). MODE IS STILL THE ONLY THING CARRIED OVER: the rename
  // replaces the inode, so ACLs, extended attributes, chflags and hard links do not survive.
  if (!saveConfig(target, data, prevMode)) {
    return { ok: false, because: 'we could not write to their config file' };
  }

  // ⚠️ `madeFile` is deliberately NOT in the return. The caller consumes only
  // key/displaced/madeEntry (recordWrite + forgetFolder rollback), and adding a
  // field would break every deep-equal on this contract. On a failed-create
  // rollback, forgetFolder removes the trust KEY, leaving at most a minimal
  // `{projects:{}}` shell for a config we created, the same shape preacceptBypass
  // leaves for its created settings.json (#1919), which it deliberately never
  // undoes. Fully removing a created file on rollback (safe here, since the key is
  // per-folder and the file is untouched until first launch) is a possible
  // follow-up, out of scope for the #2129 catastrophic fix.
  // kosmos#4260: `also` only when a second key was written, so every answer without one keeps its exact old shape.
  const extra = alsoWrote ? { also: alsoWrote } : {};
  if (keyDone) return Object.assign({ ok: true, already: true, key }, extra);
  return Object.assign({ ok: true, already: false, key, displaced, madeEntry }, extra);
}

/**
 * Take back the trust we wrote, for a folder that is being rolled back.
 *
 * ⚠️ IT EXISTS BECAUSE OF A SENTENCE. When `bootstrap` fails, creation tells
 * the person "we have taken it back off your computer rather than leave
 * something half installed" — and without this, a `projects[…]` entry for a
 * folder that no longer exists stays in another tool's config forever, which
 * makes that sentence false in exactly the case that produces it.
 *
 * 🛑 IT REMOVES THE KEY, NOT THE ENTRY, and the difference is somebody's data.
 * `trustFolder` reports `already: false` when it SET THE KEY — which is not the
 * same as having created the entry. A person can have a `projects[…]` entry for
 * that exact path carrying their allowedTools, their MCP servers and their
 * history, with no trust key in it. A version of this that deleted the entry
 * took all of that with it, on a path whose whole job is putting things back.
 *
 * ⚠️ THAT SHAPE IS DEFENSIVE, NOT OBSERVED, and an earlier version of this
 * comment cited "93 dead entries measured on this machine" as evidence for it.
 * Those 93 were THIS BRANCH'S OWN DAMAGE — an unsandboxed suite writing temp
 * directories into the real config — so a bug of mine was being quoted back as
 * independent measurement. Measured properly: 0 of 22 entries lack the key. The
 * merge is still right, because the cost of being wrong about it is somebody's
 * settings. The number is what did not measure what it claimed.
 *
 * ⚠️ So: delete the key, and drop the entry only if nothing else is left in it.
 * That restores the exact state from before `trustFolder` ran, in both cases,
 * without needing to be told which case it was.
 *
 * ⚠️ AND IT IS NOT CALLED ON AN ORDINARY REMOVAL, deliberately. Removing an
 * agent deletes its folder, which leaves an entry for a path that is gone — the
 * same litter this exists to avoid. But at that moment we cannot tell an entry
 * we wrote from one the person made themselves, and deleting their decision is
 * the harm every guard in this file is pointed at. The rollback below is
 * different only because we wrote that key seconds earlier and know it.
 * Recorded as a card rather than guessed at here.
 *
 * Same shape, same refusals, same fail-soft contract as `trustFolder`.
 */
// #3088: lock CONFIG() - the file forgetFolderInner itself writes - so the rollback's
// read-modify-write serialises against any other writer of that SAME file. (The pairing
// with trustFolder, and a pre-existing default-account divergence where trustFolder can
// target a different file, is in the plan; do not restate it here as a guarantee.)
function forgetFolder(dir, displaced, madeEntry, also) {
  // #3088: withWriteLock, not withFileLock, so an absent config parent (the config we
  // wrote was deleted before rollback) yields forgetFolderInner's honest "we could not
  // read their config file" rather than the lock's 'we could not get exclusive access'.
  // In the normal case CONFIG()'s parent (~) exists, so the real lock is taken rather
  // than the unlocked fallback.
  const r = withWriteLock(CONFIG(), () => forgetFolderInner(dir, displaced, madeEntry, also));
  return r.ok ? r.value : { ok: false, because: r.because };
}

/* kosmos#8322: take back ONLY a second key (an 8.3 or subst spelling) that trustFolder wrote while the main key was
   already true, from the also-record or a failed start's answer. The main key is never touched: it was the person's,
   or an earlier write this caller did not make. Same lock, file, guards and answer shape as forgetFolder; anything
   ownedAlso refuses (another account's config, a malformed entry) is "nothing of ours", ok and already.
   `config`: the file the record was made against (CONFIG() in the process that launched, which on Windows is the
   agent's own task, not the board, and the two can differ: a board that inherited CLAUDE_CONFIG_DIR). The take-back
   edits THAT file, under its own lock: the record proves Kosmos wrote this key there, and the still-says-yes and
   displaced guards cover a value changed since. Editing this process's CONFIG() instead would either miss the line
   (and a removal would drop the record over a line still there) or reach a same-spelled key that is someone else's.
   Absent (a failed start's own answer, same process), it is CONFIG(); anything else not an absolute path is left. */
function forgetAlso(also, config) {
  const owned = ownedAlso(also);
  if (!owned) return { ok: true, already: true };
  if (config !== undefined && (typeof config !== 'string' || !path.isAbsolute(config))) return { ok: true, already: true };
  const file = config === undefined ? CONFIG() : config;
  const r = withWriteLock(file, () => forgetFolderInner(owned.key, undefined, false, owned, true, file));
  return r.ok ? r.value : { ok: false, because: r.because };
}

/* kosmos#4260: `also` is trustFolder's (or the record's) `{ key, displaced?, madeEntry }` for the second key it wrote,
   taken back in the same save and under the same guards. Anything not shaped like one is ignored, so a record from
   before this change (none) or a damaged one undoes the main key exactly as before. */
function forgetFolderInner(dir, displaced, madeEntry, also, alsoOnly, file) {
  const target = file || CONFIG();   // kosmos#8322: forgetAlso hands over the file its record names
  if (!dir || !path.isAbsolute(dir)) return { ok: false, because: 'that is not an absolute folder path' };

  // ⚠️ NOT realpath, because THE CALLER HANDS BACK THE KEY `trustFolder`
  // RETURNED — already resolved, and resolved at the moment the folder was
  // certainly there. Resolving again here would be a second derivation of one
  // fact, and it would be the derivation that runs while a rollback is deleting
  // the folder under it.
  const key = dir;

  try { if (fs.lstatSync(target).isSymbolicLink()) return { ok: false, because: 'their config file is a symlink' }; }
  catch { /* handled below */ }

  let data;
  let prevMode = null;
  try {
    const st = fs.statSync(target);
    prevMode = st.mode & 0o7777;
    /* kosmos#8322: for a second key alone, a config that is gone or empty holds no line of ours, so there is nothing
       to take back: ok, so a removal drops its record rather than keep a red step forever. The main key's undo keeps
       its refusal, as before. */
    if (st.size === 0) return alsoOnly ? { ok: true, already: true } : { ok: false, because: 'their config file is empty' };
    data = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (err) {
    if (alsoOnly && err && err.code === 'ENOENT') return { ok: true, already: true };
    return { ok: false, because: 'we could not read their config file' };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, because: 'their config file is not shaped the way we expect' };
  // ⚠️ A SHAPE WE WOULD REFUSE TO WRITE IS REFUSED HERE TOO. An earlier version
  // answered `ok: true` for a malformed `projects`, reporting success about a
  // file it had not really read — on the one path whose entire job is being
  // honest about what was taken back.
  if (data.projects !== undefined
      && (data.projects === null || typeof data.projects !== 'object' || Array.isArray(data.projects))) {
    return { ok: false, because: 'their config file is not shaped the way we expect' };
  }
  /* kosmos#8322: `alsoOnly` (forgetAlso) takes back the second key and NEVER the main one, which was the person's own
     or an earlier write this caller did not make. A malformed second-key entry is left alone here too (not ours to
     read): refusing would keep the record and turn every later removal's step red over a line nobody can fix. */
  const undo = alsoOnly ? [] : [[key, displaced, madeEntry]];
  const owned = ownedAlso(also);   // kosmos#4260: the one rule (above trustFolderInner)
  if (owned && (alsoOnly || owned.key !== key)) undo.push([owned.key, owned.displaced, owned.madeEntry]);
  if (alsoOnly && !undo.length) return { ok: true, already: true };
  let changed = false;
  for (const [i, [k, disp, made]] of undo.entries()) {
    const entry = data.projects && data.projects[k];
    if (entry === undefined) continue;
    // ⚠️ A malformed ENTRY is refused for the same reason a malformed `projects`
    // is, above: answering "taken back" about a shape we did not
    // understand is reporting success for a file we did not really read.
    // kosmos#4260: for the MAIN key, as before. A malformed second-key entry is left alone (not ours to read), so it
    // cannot block taking back the main key, which is what this undo promised before the second key existed.
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      if (i > 0 || alsoOnly) continue;
      return { ok: false, because: 'their config file is not shaped the way we expect' };
    }
    if (!(KEY in entry)) continue;

    // ⚠️ AND ONLY IF IT STILL SAYS YES. The caller's gate is a claim about a
    // moment that has passed: between our rename and the bootstrap failing, a
    // live Claude Code session can write its own value for this path — including
    // the `false` this file argues elsewhere is AN ANSWER, NOT AN ABSENCE.
    // Deleting that would be the undo destroying a decision, on the one path
    // whose whole job is putting things back.
    if (entry[KEY] !== true) continue;

    // ⚠️ PUT BACK WHAT WAS THERE, which is not always "nothing". `disp` is
    // the value the key held before we wrote, or `undefined` if it had none.
    if (disp === undefined) delete entry[KEY];
    else entry[KEY] = disp;

    // ⚠️ AND THE ENTRY GOES ONLY IF WE MADE IT. An entry that is empty afterwards
    // is not proof we created it: an entry holding only `{hasTrustDialogAccepted:
    // false}` is empty once the key is removed, and deleting it would be the undo
    // destroying a record it found. The caller knows which it was.
    if (made === true && Object.keys(entry).length === 0) delete data.projects[k];
    changed = true;
  }
  if (!changed) return { ok: true, already: true };

  if (!saveConfig(target, data, prevMode, true)) {   // #5434 slice 6; kosmos#10803: taking back our own line is allowed from a test board
    return { ok: false, because: 'we could not write to their config file' };
  }
  return { ok: true, already: false };
}

/**
 * The side record of trust lines KOSMOS wrote (#169): which folder key a
 * creation trusted, what it displaced, and whether it made the entry.
 *
 * This exists because an ordinary removal cannot otherwise tell our line
 * from one the person wrote by answering the prompt themselves, and the
 * two failure directions are not equal: a stale line is inert, deleting a
 * person's own answer reaches into another tool's config and destroys a
 * decision. With the record, removal restores exactly what the failed-
 * start rollback already restores, using the same forgetFolder guards
 * (including only-if-it-still-says-yes, so a value the person changed in
 * the gap is left alone). Same shape as the birth record (#157): what we
 * DID, kept beside the artifact that goes missing.
 *
 * Failure directions, stated: an unreadable record answers null, and the
 * caller then leaves the line, the inert direction. Recording best-effort
 * never fails a creation; a creation whose record write failed simply
 * leaves a line removal will not touch, which is yesterday's behavior.
 */
/* store.ROOT, lazily (no cycle: store never requires trust), so the record
   lives beside profiles and the birth record under the ONE data root and a
   sandboxed suite cannot split the two derivations. */
const RECORD = () => path.join(require('./store').ROOT, 'trust-writes.json');
function readRecord() {
  try {
    const data = JSON.parse(fs.readFileSync(RECORD(), 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch (err) {
    return err && err.code === 'ENOENT' ? {} : null;
  }
}
/* #5434 slice 6: the record goes through securewrite too, the same way store.js saves Kosmos's own
   files: a unique temp created `wx` (two racing processes never share one), flushed before the rename
   and the folder after it, a failed save leaving the old record. Kosmos owns this folder, so it is not
   `ownTempsOnly`. A new record takes the umask default, as before. An existing record now keeps its
   mode (not on Windows), the store.js rule; the old unmoded temp reset it to the umask default on
   every save. Throws on failure, as before: the callers catch it. The bytes are unchanged (no
   trailing newline). */
function writeRecordFile(data) {
  fs.mkdirSync(path.dirname(RECORD()), { recursive: true });
  let mode = null;
  if (process.platform !== 'win32') { try { mode = fs.statSync(RECORD()).mode & 0o777; } catch { mode = null; } }
  securewrite.writeSecret(RECORD(), JSON.stringify(data, null, 2), mode, { atomicOnly: true, umaskDefault: true });
}
// #3088: serialise the record's read-modify-write on RECORD() (its own file, so a
// separate lock from the config's). Lower-frequency than trustFolder (create/rollback,
// not relaunch), but the same lost-update mechanism, so it takes the same lock.
function recordWrite(name, wrote) {
  // #3088: the lock is RECORD()+'.lock', and writeRecordFile mkdirs RECORD()'s parent
  // (the store root) at write time - which the lock now precedes, so create it here too.
  // Raw withFileLock, NOT withWriteLock: recordWrite returns a bare boolean with no
  // specific message to mask, so there is no honest refusal to preserve; and on a
  // parent-absent (mkdir-failed) tree, withWriteLock's unlocked-inner path would let
  // recordWriteInner -> writeRecordFile throw on the same absent parent, turning the soft
  // `false` this contract promises into an exception. A generic lock failure => false is
  // the right degrade here.
  try { fs.mkdirSync(path.dirname(RECORD()), { recursive: true }); } catch { /* the inner reports a real write failure */ }
  const r = withFileLock(RECORD(), () => recordWriteInner(name, wrote));
  return r.ok ? r.value : false;   // lock failure == write failure (recordWrite returns a boolean)
}
function recordWriteInner(name, wrote) {
  let data = readRecord();
  if (data === null) {
    /* A corrupt record must not disable recording forever and silently:
       set the bytes aside (evidence for a repair, never destroyed) and
       start fresh. Reads of a corrupt file still answer null, the
       leave-the-line direction; only a WRITE heals, because a write is
       the moment there is something true to put in its place. */
    try { fs.renameSync(RECORD(), RECORD() + '.corrupt-' + Date.now()); } catch { return false; }
    data = {};
  }
  /* displaced is stored only when it existed: JSON has no undefined, and
     forgetFolder reads its absence as "we made the key". */
  const entry = { key: wrote.key, madeEntry: wrote.madeEntry === true, at: new Date().toISOString() };
  if (wrote.displaced !== undefined) entry.displaced = wrote.displaced;
  // kosmos#4260: the second key trustFolder wrote (an 8.3-spelled folder on Windows), kept in the same shape, under
  // the one rule (ownedAlso) every undo of it also applies.
  const owned = ownedAlso(wrote.also);
  if (owned) entry.also = owned;
  data[String(name)] = entry;
  try { writeRecordFile(data); return true; } catch { return false; }
}
function recordedWrite(name) {
  const data = readRecord();
  if (data === null) return null;
  const e = data[String(name)];
  /* Absoluteness too: a malformed key is one forgetFolder would refuse
     forever, so answering null (leave the line) instead of handing it over
     spares every future removal a permanently red step. */
  return e && typeof e === 'object' && typeof e.key === 'string' && path.isAbsolute(e.key) ? e : null;
}
function dropRecord(name) {
  // Void: dropRecord swallows failure ("the record stays; a later removal retries"),
  // so a lock failure is the same do-nothing outcome. The envelope is discarded.
  // Parent-mkdir before the lock, as recordWrite (a dropRecord on an absent store root
  // has nothing to drop, but the lock mkdir would otherwise fail rather than no-op).
  // Raw withFileLock, NOT withWriteLock: like recordWrite this carries no specific
  // message (void return, all failures swallowed), so there is nothing to unmask - a
  // lock failure and a no-op are the same outcome here.
  try { fs.mkdirSync(path.dirname(RECORD()), { recursive: true }); } catch { /* nothing to drop */ }
  withFileLock(RECORD(), () => dropRecordInner(name));
}
function dropRecordInner(name) {
  const data = readRecord();
  if (data === null || !(String(name) in data)) return;
  delete data[String(name)];
  try { writeRecordFile(data); } catch { /* the record stays; a later removal retries */ }
}

/**
 * kosmos#8322: the record of a SECOND key (an 8.3 or subst spelling of the folder) Kosmos wrote while the MAIN key was
 * already true: the person had trusted the folder, or an agent made before #4260 relaunched. trustFolder answers
 * `already: true` then, so the main record (above) is rightly never written, and before this nothing recorded the
 * line, so no removal took it back.
 *
 * 🔑 ITS OWN FILE, NOT A FIELD ON THE MAIN RECORD. An entry here names no main key to take back, and an engine from
 * before this change reads trust-writes.json entries as "the main key is ours": a rollback to such a build followed
 * by a removal would then delete the person's own main line. A separate file is one an older engine never opens.
 *
 * 🔑 KEYED BY THE AGENT'S NAME, written only by a caller that knows it (creation, the Windows launch and resume),
 * never found by searching records for a key. The earlier attempts (#4260 review) that matched by key grew records
 * owning another agent's line. Same failure directions as the main record: best-effort, unreadable answers null and
 * the line stays (the inert direction), and only a removal whose take-back succeeded drops the entry.
 */
const ALSO_RECORD = () => path.join(require('./store').ROOT, 'trust-also-writes.json');
function readAlsoRecord() {
  try {
    const data = JSON.parse(fs.readFileSync(ALSO_RECORD(), 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch (err) {
    return err && err.code === 'ENOENT' ? {} : null;
  }
}
function writeAlsoRecordFile(data) {
  fs.mkdirSync(path.dirname(ALSO_RECORD()), { recursive: true });
  let mode = null;
  if (process.platform !== 'win32') { try { mode = fs.statSync(ALSO_RECORD()).mode & 0o777; } catch { mode = null; } }
  securewrite.writeSecret(ALSO_RECORD(), JSON.stringify(data, null, 2), mode, { atomicOnly: true, umaskDefault: true });
}
/* Records `trusted.also` for `name` only when trustFolder's answer says the main key was already true and a second
   key was written into CONFIG() (ownedAlso). An answer with `already: false` carries the second key on the main record
   instead (create.js), so it is never recorded twice. Returns true when an entry was written or one for that key was
   already there. */
function recordAlsoWrite(name, trusted) {
  if (!name || !trusted || trusted.ok !== true || trusted.already !== true) return false;
  const owned = ownedAlso(trusted.also);
  if (!owned) return false;
  try { fs.mkdirSync(path.dirname(ALSO_RECORD()), { recursive: true }); } catch { /* the inner reports a real write failure */ }
  const r = withFileLock(ALSO_RECORD(), () => recordAlsoWriteInner(String(name), owned));
  return r.ok ? r.value : false;
}
function recordAlsoWriteInner(name, owned) {
  let data = readAlsoRecord();
  if (data === null) {
    try { fs.renameSync(ALSO_RECORD(), ALSO_RECORD() + '.corrupt-' + Date.now()); } catch { return false; }
    data = {};
  }
  /* The FIRST write for a key is kept: it holds what was there before Kosmos ever wrote that line. A later launch
     writes the key again only after something took it away, and its "displaced" is then that something's value, not
     the person's original one. A different key (the parent's spelling changed: a new subst letter) replaces it. */
  const prev = data[name];
  if (prev && typeof prev === 'object' && prev.also && prev.also.key === owned.key) return true;
  data[name] = { also: owned, config: CONFIG(), at: new Date().toISOString() };
  try { writeAlsoRecordFile(data); return true; } catch { return false; }
}
function recordedAlsoWrite(name) {
  const data = readAlsoRecord();
  if (data === null) return null;
  const e = data[String(name)];
  /* A record names the file it was made against; one that does not (damaged, hand-edited) answers null, the line
     stays: an undo of an unknown file never falls back to whatever this process's CONFIG() is. */
  return e && typeof e === 'object' && ownedAlso(e.also) && typeof e.config === 'string' && path.isAbsolute(e.config) ? e : null;
}
function dropAlsoRecord(name) {
  try { fs.mkdirSync(path.dirname(ALSO_RECORD()), { recursive: true }); } catch { /* nothing to drop */ }
  withFileLock(ALSO_RECORD(), () => {
    const data = readAlsoRecord();
    if (data === null || !(String(name) in data)) return;
    delete data[String(name)];
    try { writeAlsoRecordFile(data); } catch { /* the record stays; a later removal retries */ }
  });
}

/**
 * Pre-accept Claude Code's Bypass-Permissions consent for an agent KOSMOS created (#1919).
 *
 * The supervisor launches the agent with `--dangerously-skip-permissions`, a decision the
 * operator made by creating the agent in bypass mode. The FIRST time that flag runs in a
 * config dir, Claude Code shows a one-time consent dialog (default `No, exit`), and the
 * supervisor runs non-interactively into tmux, so a fresh agent parks on it and never
 * starts. Setting BYPASS_KEY true in the account's settings.json ahead of time skips that
 * redundant gate. It GRANTS NOTHING NEW -- the flag already set what the agent may do; this
 * only removes the interactive prompt for a decision already made -- and it is scoped to the
 * account's config dir (for a default-account agent, the operator's own ~/.claude/settings.json).
 *
 * #5039 (Josh 2026-10-02): it also sets SWITCH_KEY when absent. Unlike the bypass key, that IS a new
 * decision made for the person: when Opus 5.5's safeguards flag a message, the agent continues on Opus
 * 4.8 instead of stopping on a modal nobody is watching. For a default-account agent the file is the
 * operator's own ~/.claude/settings.json, so their own Claude Code sessions switch too. An explicit
 * false is never overwritten, and while Kosmos is installed it is the only opt-out that lasts: a
 * deleted key is written again at the next Mac launch. (Windows' relaunch does not call this yet;
 * see kosmos#5039.)
 *
 * Unlike trustFolder (which refuses to CREATE .claude.json, because that file holds session
 * state and creating it would fabricate a history), this CREATES settings.json if absent: a
 * settings file holding only these preferences is a valid minimal PREFERENCE, not a
 * fabricated history, and creating it is what makes this work on a fresh product install --
 * the case #1919 was filed from. Same SAFETY otherwise: refuse a symlinked target, refuse a
 * non-object shape, merge (never replace) so other settings survive, preserve mode, atomic
 * `wx` write, and return the prior value for an undo.
 *
 * @param {string|null} configDir the ACCOUNT's config dir (null = this process's own).
 * @returns {{ok:true, already:boolean, target:string, displaced:*, madeFile:boolean}
 *          | {ok:false, because:string}}
 *          (already: bypass true and the switch key present, any value; nothing written. displaced: the prior BYPASS_KEY value)
 */
// #3088: serialise the settings read-modify-write on the SETTINGS file (a separate
// lock from the config's). preacceptBypass runs on every relaunch alongside
// trustFolder (#2808 class-1 a), so it has the same restart-storm exposure.
function preacceptBypass(configDir, agentDefaultAccount) {
  const target = settingsTarget(configDir, agentDefaultAccount);
  // #3088: preacceptBypass create-if-absent's settings.json (and ~/.claude on a fresh
  // user), and the lock <target>.lock precedes the inner, so ensure the parent exists
  // before locking (idempotent with the inner's own mkdir). withWriteLock, not raw
  // withFileLock: if the parent mkdir above FAILS (a locked-down home dir), the parent is
  // absent when withWriteLock checks, so it runs the inner unlocked and surfaces
  // preacceptBypassInner's specific "we could not write to their settings file" refusal,
  // rather than the lock's generic "we could not get exclusive access" masking it - the
  // same non-masked-refusal contract trustFolder/forgetFolder already hold.
  try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch { /* the inner reports a real write failure */ }
  const r = withWriteLock(target, () => preacceptBypassInner(configDir, agentDefaultAccount));
  return r.ok ? r.value : { ok: false, because: r.because };
}

function preacceptBypassInner(configDir, agentDefaultAccount) {
  // #2129: same default-account rule as trustFolder -- a default-account agent
  // (no configDir) reads ~/.claude/settings.json, not the engine's CLAUDE_CONFIG_DIR one.
  const target = settingsTarget(configDir, agentDefaultAccount);

  // A symlinked target is somebody's arrangement; renaming over it severs the link. Refuse,
  // as trustFolder does. (Absent is the create case, handled below.)
  try { if (fs.lstatSync(target).isSymbolicLink()) return { ok: false, because: 'their settings file is a symlink' }; }
  catch { /* absent handled below */ }

  let data;
  let prevMode = 0o600;   // a created settings file is born private; an existing one keeps its mode
  let madeFile = false;
  try {
    const st = fs.statSync(target);
    prevMode = st.mode & 0o7777;
    if (st.size === 0) data = {};   // an empty settings file is safe to fill (preferences, no history)
    else data = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (err) {
    if (err && err.code === 'ENOENT') { data = {}; madeFile = true; }   // CREATE-if-absent (see docblock)
    else if (err instanceof SyntaxError) return { ok: false, because: 'we could not read their settings file' };
    else return { ok: false, because: 'we could not read their settings file' };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, because: 'their settings file is not shaped the way we expect' };
  }

  const had = (BYPASS_KEY in data);
  const needBypass = !(had && data[BYPASS_KEY] === true);
  const needSwitch = !(SWITCH_KEY in data);   // #5039: absent only; a person's explicit value stays
  if (!needBypass && !needSwitch) return { ok: true, already: true, target };
  const displaced = had && needBypass ? data[BYPASS_KEY] : undefined;

  // Merge into the object rather than replace it: settings.json carries the person's other
  // preferences (defaultMode, hooks, ...); a fresh one-key object would delete them.
  if (needBypass) data[BYPASS_KEY] = true;
  if (needSwitch) data[SWITCH_KEY] = true;

  // Read-modify-write on a file Claude Code also writes: the same milliseconds-wide race
  // trustFolder documents (a concurrent whole-file save can drop this). The rename is atomic,
  // so the file is never half-written; "never corrupt" is not "never lost".
  try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch { /* exists, or the write reports it */ }
  if (!saveConfig(target, data, prevMode)) {   // #5434 slice 6: flushed; see saveConfig
    return { ok: false, because: 'we could not write to their settings file' };
  }

  return { ok: true, already: false, target, displaced, madeFile };
}

/**
 * Pre-accept Claude Code's own FIRST-RUN onboarding for an agent KOSMOS created (#3383).
 *
 * A fresh agent launches interactively into tmux and, on a config dir that has never run
 * Claude Code, parks on the v2.1.278 "choose the text style" theme picker (and any onboarding
 * step behind it). The supervisor runs non-interactively, so nothing answers that picker and
 * the agent never reaches a ready state -- indistinguishable from an ignored prompt, the same
 * wedge trust and bypass have, one gate earlier. This is why a clean-setup Anthropic agent
 * hangs while OpenAI (codex, no first-run gate) connects. Setting ONBOARDING_KEY true in the
 * account's .claude.json ahead of time marks first-run done, so the picker never shows.
 *
 * It writes ONE agent-neutral boolean, exactly as its siblings do -- trustFolder writes the
 * trust consent, preacceptBypass the bypass consent, this the first-run-done marker. It seeds
 * NO cosmetic preference: measured on this box, ONBOARDING_KEY:true alone suppresses the picker
 * (the seeded agent jumps straight to the trust prompt), so we do NOT write a theme. That
 * matters because for a DEFAULT-account agent the target is the operator's own ~/.claude.json,
 * and writing a theme there would silently change a UI choice they never made. Suppressing the
 * onboarding gate on that shared config is the same scope trustFolder/preacceptBypass already
 * take (they suppress the operator's trust/bypass prompts there too); writing a theme would not
 * be, so it is left out.
 *
 * Like preacceptBypass (and unlike trustFolder, which refuses to CREATE .claude.json because
 * that file can hold session history), this CREATES .claude.json if absent: a config holding
 * only { hasCompletedOnboarding:true } is a valid minimal first-run PREFERENCE, not a
 * fabricated session history (no lastSessionId / lastCost), which is what makes it work on a
 * clean product install -- the case #3383 was filed from. In the real create/move flow
 * trustFolder runs FIRST and has already created the file, so this usually MERGES. It writes
 * the SAME .claude.json trustFolder writes, so it locks on the same target (configTarget) --
 * the two serialise cleanly rather than lost-updating each other. Same safety otherwise:
 * refuse a symlink, refuse a non-object shape, merge (never replace) so trustFolder's projects
 * and the person's other config survive, preserve mode, saved through saveConfig (#5434 slice 6).
 *
 * @param {string|null} configDir the ACCOUNT's config dir (null = this process's own).
 * @param {boolean} agentDefaultAccount the agent runs on the DEFAULT account (reads ~/.claude.json).
 * @returns {{ok:true, already:boolean, target:string, displaced:*, madeFile:boolean}
 *          | {ok:false, because:string}}
 */
function preacceptOnboarding(configDir, agentDefaultAccount) {
  const target = configTarget({ configDir, agentDefaultAccount });
  // Same parent-first-then-lock discipline as preacceptBypass: mkdir the parent (idempotent
  // with the inner's own mkdir) so withWriteLock takes the lock; if that mkdir fails the
  // parent is absent and withWriteLock runs the inner unlocked, surfacing its specific refusal
  // rather than the lock's generic one.
  try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch { /* the inner reports a real write failure */ }
  const r = withWriteLock(target, () => preacceptOnboardingInner(configDir, agentDefaultAccount));
  return r.ok ? r.value : { ok: false, because: r.because };
}

function preacceptOnboardingInner(configDir, agentDefaultAccount) {
  const target = configTarget({ configDir, agentDefaultAccount });

  // A symlinked target is somebody's arrangement; renaming over it severs the link. Refuse,
  // as trustFolder / preacceptBypass do. (Absent is the create case, handled below.)
  try { if (fs.lstatSync(target).isSymbolicLink()) return { ok: false, because: 'their config file is a symlink' }; }
  catch { /* absent handled below */ }

  let data;
  let prevMode = 0o600;   // a created config is born private; an existing one keeps its mode
  let madeFile = false;
  try {
    const st = fs.statSync(target);
    prevMode = st.mode & 0o7777;
    if (st.size === 0) data = {};   // an empty config is safe to fill (a first-run preference, no history)
    else data = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (err) {
    if (err && err.code === 'ENOENT') { data = {}; madeFile = true; }   // CREATE-if-absent (see docblock)
    else if (err instanceof SyntaxError) return { ok: false, because: 'we could not read their config file' };
    else return { ok: false, because: 'we could not read their config file' };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, because: 'their config file is not shaped the way we expect' };
  }

  // Already onboarded is a SUCCESS: the picker is already suppressed, which is the whole
  // outcome. Return without touching the file, so an already-onboarded account keeps
  // everything (its theme and all else) exactly as it was.
  if (data[ONBOARDING_KEY] === true) return { ok: true, already: true, target };
  const displaced = (ONBOARDING_KEY in data) ? data[ONBOARDING_KEY] : undefined;

  // Merge into the object rather than replace it: .claude.json carries trustFolder's projects
  // map and the person's other config; a fresh one-key object would delete them. We write ONLY
  // this one boolean -- no theme or any other cosmetic key (see docblock): the target can be the
  // operator's own ~/.claude.json, and this must not change a preference they never set.
  data[ONBOARDING_KEY] = true;

  // Read-modify-write on a file Claude Code also writes: the same milliseconds-wide race
  // trustFolder / preacceptBypass document (a concurrent whole-file save can drop this). The
  // rename is atomic, so the file is never half-written; "never corrupt" is not "never lost".
  try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch { /* exists, or the write reports it */ }
  if (!saveConfig(target, data, prevMode)) {   // #5434 slice 6: flushed; see saveConfig
    return { ok: false, because: 'we could not write to their config file' };
  }

  return { ok: true, already: false, target, displaced, madeFile };
}

/* No forgetOnboarding, for the same reason there is no forgetBypass: ONBOARDING_KEY is a
   per-ACCOUNT first-run marker, not a per-folder key, and undoing it on one agent's failed
   creation could re-expose the picker for a concurrent or existing agent on the account.
   Leaving an inert first-run-done marker set is the safe direction. */

/* No forgetBypass: the bypass pre-accept is deliberately NOT undone. Unlike trustFolder's
   per-FOLDER key, BYPASS_KEY is per-ACCOUNT (settings.json) and shared by every agent on the
   account, so undoing it on one agent's failed creation could remove a key a concurrent or
   existing agent still relies on. Leaving an inert account preference set is the safe
   direction (see the rollback comment in create.js). An undo would need forgetFolder's
   "only if it still says what we wrote" window guard AND could still delete a shared key. */

/**
 * Read-only: is `dir` recorded as TRUSTED in the config the agent reads? The
 * positive signal #2281's diagnostic needs -- a started-but-unregistered agent is
 * only "waiting at a trust prompt" if its folder is genuinely NOT trusted; a
 * trusted folder that has not registered yet is a slow start, not a dialog.
 *
 * 🔑 IT ASKS THE EXACT QUESTION THE RUNNER ANSWERS, by reusing trustFolder's own
 * key derivation (realpathSync.native, then the forward-slash normalisation that
 * makes the key the spelling Claude Code reads on Windows) and its config
 * resolution (`configDir` -> that account's .claude.json; a default-account agent
 * -> defaultAgentConfig, the ~/.claude.json a no-CLAUDE_CONFIG_DIR agent reads).
 * A second, hand-rolled reader would be the two-derivations defect this file is
 * built to avoid -- so the caller passes the SAME opts it passed to trustFolder.
 *
 * @param {string} dir the agent's working directory.
 * @param {{configDir?: string|null, agentDefaultAccount?: boolean}} [opts] the
 *   same shape trustFolder was called with, so the file read here is the file the
 *   write went to.
 * @returns {true|false|null} true = recorded trusted; false = the config is
 *   readable and the folder is NOT recorded trusted; null = we could not tell
 *   (config absent/unreadable/misshapen, or the folder is not on disk to resolve
 *   a key for). ⚠️ The strong "its folder is untrusted" claim is well-founded
 *   ONLY on an explicit `false`; `null` must fall back to the hedged wording.
 */
function folderTrusted(dir, opts) {
  const target = configTarget(opts);  // #3088: the one derivation, shared with trustFolder
  if (!dir || !path.isAbsolute(dir)) return null;
  let key;
  try { key = fs.realpathSync.native(dir); }
  catch { return null; }   // the folder is not there -- we cannot derive the runner's key
  key = key.split(path.sep).join('/');
  // kosmos#4260: for an 8.3-spelled folder on Windows the runner reads ITS spelling, so that is the entry that decides.
  // (If that entry is one trustFolder could not read and left alone, this answers false while a launch answers ok:
  // deliberate, since the entry the runner reads is not a trusted one; the card then says so rather than guessing.)
  key = runnerSpelling(dir, key) || key;
  let data;
  try { data = JSON.parse(fs.readFileSync(target, 'utf8')); }
  catch { return null; }   // config absent or unreadable -- we cannot tell, so do not claim untrusted
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const projects = data.projects;
  // Readable config with no (or a malformed) projects map is a definite "not
  // recorded trusted" -- Claude Code has run here but this folder is not vouched for.
  if (!projects || typeof projects !== 'object' || Array.isArray(projects)) return false;
  if (!Object.prototype.hasOwnProperty.call(projects, key)) return false;
  const entry = projects[key];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  return entry[KEY] === true;
}

/* #6063. Claude Code asks "allow external imports?" once per folder PER ACCOUNT, when the agent's CLAUDE.md (or a
   file it imports) pulls in files outside the folder. Read in the shipped 2.1.296 binary, not remembered: it asks
   only when BOTH keys below are falsy in projects[<folder>] and such imports exist, and its answer writes exactly
   these two (approved = the answer, shown = true). Only that one version was read. */
const IMPORTS_KEY = 'hasClaudeMdExternalIncludesApproved';
const IMPORTS_SHOWN_KEY = 'hasClaudeMdExternalIncludesWarningShown';

/** The entry for `key` in an account's config, read without writing: an object, or null when there is none to read. */
function readProjectEntry(target, key) {
  let data;
  try { data = JSON.parse(fs.readFileSync(target, 'utf8')); }
  catch { return null; }
  const projects = data && typeof data === 'object' && !Array.isArray(data) ? data.projects : null;
  if (!projects || typeof projects !== 'object' || Array.isArray(projects)) return null;
  if (!Object.prototype.hasOwnProperty.call(projects, key)) return null;
  const entry = projects[key];
  return entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : null;
}

/** Whether an entry records an answer to the external imports question (either answer; `shown` alone is a No). */
const importsAnswered = (entry) => !!entry && (entry[IMPORTS_KEY] === true || entry[IMPORTS_SHOWN_KEY] === true);

/**
 * #6063: carry the person's own answer to "allow external imports?" for one folder from the account an agent is
 * leaving to the account it is moving to, so the agent does not come up waiting on a question nobody is watching.
 *
 * 🛑 IT NEVER ANSWERS FOR THE PERSON. It copies an answer only when the old account holds one, and copies it as it
 * was: a No stays a No (the question stays answered and the imports stay off, as they were). No answer on the old
 * account writes nothing, and the question is then asked on the new account, which is right. Only a real true or
 * false is copied; any other value in the old entry is left behind.
 * ⚠️ IT LOOKS UNDER THE FOLDER'S OWN PATH ONLY. For a folder inside a git repository Claude Code 2.1.296 keeps this
 * answer under the repository's root, so for such a folder this finds nothing, carries nothing, and the agent is
 * asked again. The folders Kosmos makes are not inside one. Read in the binary, not run.
 * ⚠️ THE ANSWER IS KEYED BY PATH, so it is the answer for whatever folder held that path when it was given. Claude
 * Code honours it the same way on the old account; a move extends it to one more account of the same person.
 * ⚠️ An answer already on the new account wins and is left alone: it is that account's own answer.
 *
 * It never creates the new account's config file: `trustFolder` runs first on a move and does that. It reads the old
 * account's file and never writes it. Same read-modify-write hazard as `trustFolder` (a running Claude Code on the
 * new account can drop the write on its next save); nothing here detects it.
 *
 * @param {string} dir the agent's working directory.
 * @param {{fromConfigDir?: string|null, configDir?: string|null}} opts the account being left and the one moved to;
 *   null or absent means the default account, read where a default-account agent reads it (defaultAgentConfig).
 * @returns {{ok: true, carried: boolean, because?: string, approved?: boolean} | {ok: false, because: string}}
 */
function carryExternalImports(dir, opts) {
  const from = configTarget({ configDir: (opts && opts.fromConfigDir) || null, agentDefaultAccount: !(opts && opts.fromConfigDir) });
  const target = configTarget({ configDir: (opts && opts.configDir) || null, agentDefaultAccount: !(opts && opts.configDir) });
  if (!dir || !path.isAbsolute(dir)) return { ok: false, because: 'that is not an absolute folder path' };
  let key;
  try { key = fs.realpathSync.native(dir); }
  catch { return { ok: false, because: 'that folder is not there' }; }
  key = key.split(path.sep).join('/');   // Claude Code's spelling on Windows, as in trustFolder
  if (path.resolve(from) === path.resolve(target)) return { ok: true, carried: false, because: 'the account did not change' };
  const old = readProjectEntry(from, key);
  if (!importsAnswered(old)) return { ok: true, carried: false, because: 'there was no answer under this folder on the account it left' };
  const answer = {};
  if (typeof old[IMPORTS_KEY] === 'boolean') answer[IMPORTS_KEY] = old[IMPORTS_KEY];
  if (typeof old[IMPORTS_SHOWN_KEY] === 'boolean') answer[IMPORTS_SHOWN_KEY] = old[IMPORTS_SHOWN_KEY];
  const r = withWriteLock(target, () => {
    try { if (fs.lstatSync(target).isSymbolicLink()) return { ok: false, because: 'their config file is a symlink' }; }
    catch { return { ok: false, because: 'that account has no config file yet' }; }
    let data;
    let prevMode;
    try {
      prevMode = fs.statSync(target).mode & 0o7777;
      data = JSON.parse(fs.readFileSync(target, 'utf8'));
    } catch { return { ok: false, because: 'we could not read their config file' }; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, because: 'their config file is not shaped the way we expect' };
    }
    const projects = data.projects;
    if (projects !== undefined && (projects === null || typeof projects !== 'object' || Array.isArray(projects))) {
      return { ok: false, because: 'their config file is not shaped the way we expect' };
    }
    const existing = projects && Object.prototype.hasOwnProperty.call(projects, key) ? projects[key] : undefined;
    if (existing !== undefined && (existing === null || typeof existing !== 'object' || Array.isArray(existing))) {
      return { ok: false, because: 'their config file is not shaped the way we expect' };
    }
    if (importsAnswered(existing)) return { ok: true, carried: false, because: 'the account it moved to already has an answer' };
    if (!data.projects) data.projects = {};
    data.projects[key] = Object.assign({}, existing || {}, answer);   // merge: the entry can hold their tools and servers
    if (!saveConfig(target, data, prevMode)) return { ok: false, because: 'we could not write to their config file' };
    return { ok: true, carried: true, approved: data.projects[key][IMPORTS_KEY] === true };
  });
  return r.ok ? r.value : { ok: false, because: r.because };
}

const IN_ITS_TERMINAL = 'Answer it in its terminal on the computer it runs on';   // a whole sentence: it follows a full stop
/* kosmos#8039: the key the board's No would be written under for this folder, or why the board cannot give it. Read-only,
   so the thread route can ask before it offers the button (review 8). */
function importsAnswerKey(dir) {
  if (!dir || !path.isAbsolute(dir)) return { ok: false, because: 'that is not an absolute folder path' };
  let real;
  try { real = fs.realpathSync.native(dir); }
  catch { return { ok: false, because: 'that folder is not there' }; }
  let root = real;
  /* Inside a git repository Claude Code reads this answer under the repository's root. Measured on 2.1.318 in a subfolder
     of a repo: written under the subfolder the dialog came back; under the root it did not. */
  for (let up = real; ;) {
    const dotGit = path.join(up, '.git');
    let st = null;
    try { st = fs.lstatSync(dotGit); } catch { st = null; }
    if (st && !st.isDirectory()) {
      /* A .git that is not a folder (a linked worktree's or a submodule's file, or a link): where Claude Code keeps the
         answer then is not measured (review 2, W2). */
      return { ok: false, because: `its folder is in a git checkout whose .git is not a folder (a linked worktree, a submodule or a link), where we do not know which folder Claude Code reads this answer under. ${IN_ITS_TERMINAL}` };
    }
    if (st) { root = up; break; }
    const parent = path.dirname(up);
    if (parent === up) break;
    up = parent;
  }
  /* An answer under a repository root above the agent's folder would hold for every folder in that repository on this
     account, and a person pressing on the board cannot see that scope first, so the board does not give it (review 6). */
  if (root !== real) {
    return { ok: false, because: `its folder is inside a git repository at ${root}, and an answer there would hold for every folder under it. ${IN_ITS_TERMINAL}` };
  }
  return { ok: true, key: real.split(path.sep).join('/') };   // Claude Code's spelling on Windows, as in trustFolder
}

/**
 * kosmos#8039: write what Claude Code's own "No, disable external imports" writes for one folder on one account (measured
 * on 2.1.318: approved false, shown true), so the agent starts without those files at its next launch. The person's
 * press on the board is the answer (#6063). It never writes a Yes: that is the answer the dialog warns about, and it
 * stays in the agent's Terminal. An answer already there is left alone. Same read-modify-write hazard as `trustFolder`
 * (a running Claude Code on that account can drop the write on its next save); nothing here detects it, and the route's
 * already-answered 409 is what a press then meets.
 */
function declineExternalImports(dir, opts) {
  const target = configTarget(opts);
  const where = importsAnswerKey(dir);
  if (!where.ok) return { ok: false, because: where.because };
  const key = where.key;
  const r = withWriteLock(target, () => {
    try { if (fs.lstatSync(target).isSymbolicLink()) return { ok: false, because: 'the account settings file is a symlink' }; }
    catch { return { ok: false, because: 'that account has no settings file yet' }; }
    let data;
    let prevMode;
    try {
      prevMode = fs.statSync(target).mode & 0o7777;
      data = JSON.parse(fs.readFileSync(target, 'utf8'));
    } catch { return { ok: false, because: 'we could not read the account settings file' }; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, because: 'the account settings file is not shaped the way we expect' };
    const projects = data.projects;
    if (projects !== undefined && (projects === null || typeof projects !== 'object' || Array.isArray(projects))) {
      return { ok: false, because: 'the account settings file is not shaped the way we expect' };
    }
    const existing = projects && Object.prototype.hasOwnProperty.call(projects, key) ? projects[key] : undefined;
    if (existing !== undefined && (existing === null || typeof existing !== 'object' || Array.isArray(existing))) {
      return { ok: false, because: 'the account settings file is not shaped the way we expect' };
    }
    if (importsAnswered(existing)) return { ok: true, wrote: false, key, because: 'this folder already has an answer' };
    if (!data.projects) data.projects = {};
    data.projects[key] = Object.assign({}, existing || {}, { [IMPORTS_KEY]: false, [IMPORTS_SHOWN_KEY]: true });   // merge: the entry can hold their tools and servers
    if (!saveConfig(target, data, prevMode)) return { ok: false, because: 'we could not write to the account settings file' };
    return { ok: true, wrote: true, key };
  });
  return r.ok ? r.value : { ok: false, because: r.because };
}

const importsAnswerMemo = new Map();
/**
 * kosmos#8142: the account's recorded answer to "allow external imports?" for an agent's folder, read only. true for
 * Yes, false for No (an entry that records the question as shown without a Yes is a No, as importsAnswered reads it),
 * null when there is no answer or it cannot be read (the folder is gone, a git checkout keeps the answer elsewhere, the
 * config is unreadable). The same account file as declineExternalImports, under the key Claude Code reads: on Windows
 * its own spelling when that differs from ours (runnerSpelling), exactly as folderTrusted reads it, since that is the
 * entry that decides. The parsed answer is kept until the
 * account file's size or mtime changes, since a card asks every few seconds and the file can be megabytes.
 *
 * @param {string} dir the agent's folder.
 * @param {{configDir?: string|null, agentDefaultAccount?: boolean}} opts the account, as for declineExternalImports.
 * @returns {boolean|null}
 */
function importsAnswerOf(dir, opts) {
  const where = importsAnswerKey(dir);
  if (!where.ok) return null;
  const target = configTarget(opts || {});
  let stamp;
  try { const st = fs.statSync(target); stamp = st.size + ':' + st.mtimeMs; } catch { return null; }
  const key = runnerSpelling(dir, where.key) || where.key;
  const memoKey = target + '\0' + key;
  const hit = importsAnswerMemo.get(memoKey);
  if (hit && hit.stamp === stamp) return hit.answer;
  let entry = null;
  try { entry = readProjectEntry(target, key); } catch { entry = null; }
  const answer = importsAnswered(entry) ? entry[IMPORTS_KEY] === true : null;
  if (importsAnswerMemo.size >= 500) importsAnswerMemo.delete(importsAnswerMemo.keys().next().value);
  importsAnswerMemo.set(memoKey, { stamp, answer });
  return answer;
}

/* kosmos#10803 slice 2: the two files a Claude agent's create writes for this account (folder trust, bypass), by the
   same derivation the writers use, so create's test-board refusal asks about exactly the files they would write. */
/* kosmos#10803 slice 2: would a removal's forgetFolder (which edits CONFIG()) edit the same file a write for this
   account went to? A record is only worth keeping for a line removal can reach. */
function forgetReaches(configDir) {
  const wrote = configTarget({ configDir: configDir || null, agentDefaultAccount: !configDir });
  return path.resolve(wrote).toLowerCase() === path.resolve(CONFIG()).toLowerCase();
}

/* kosmos#10803 slice 2: on Windows the MAIN folder-trust line is written at launch, not by create, so nothing recorded
   it and removing the agent left it in ~/.claude.json for good (4 such lines on the Windows PC, 12-11). A line a launch
   newly wrote is recorded under the agent's name, the record remove.js reads to take it back. Newly written means it
   was absent a moment ago, so an earlier record of the SAME line describes one that is gone (an older incarnation's,
   kept by a removal that failed) and is replaced (review 2). A record of another key may name a line still there, so
   it is kept (review 3). Recorded only when removal would edit the file this launch wrote (review 3). */
function recordLaunchWrite(name, trusted, configDir) {
  if (!name || !trusted || trusted.ok !== true || trusted.already !== false || !trusted.key) return false;
  const had = recordedWrite(name);
  if (had && had.key !== trusted.key) return false;
  if (!forgetReaches(configDir || null)) return false;
  return recordWrite(name, { key: trusted.key, displaced: trusted.displaced, madeEntry: trusted.madeEntry, also: trusted.also });
}

function claudeTargets(configDir) {
  return [configTarget({ configDir: configDir || null, agentDefaultAccount: !configDir }), settingsTarget(configDir || null, !configDir)];
}

module.exports = { recordLaunchWrite, forgetReaches, claudeTargets, trustFolder, forgetFolder, folderTrusted, preacceptBypass, preacceptOnboarding, carryExternalImports, declineExternalImports, importsAnswerOf, importsAnswerKey, IMPORTS_KEY, IMPORTS_SHOWN_KEY, KEY, BYPASS_KEY, SWITCH_KEY, ONBOARDING_KEY, recordWrite, recordedWrite, dropRecord, forgetAlso, recordAlsoWrite, recordedAlsoWrite, dropAlsoRecord, defaultAgentConfig, defaultAgentSettings, canonicalOnDisk };
