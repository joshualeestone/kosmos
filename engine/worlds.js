'use strict';
/*
 * #1704: multiple Kosmos "worlds" on one install. A world is a self-contained
 * workspace with its own store data, projects, and workers. Today there is
 * exactly one, implicit, living at the legacy roots (store.dataRootFor,
 * projectsRoot, workersDir). This module adds a REGISTRY + create + switch-active,
 * and computes the per-world AGENT_WORKFORCE_* env overrides that the existing
 * per-call root functions already read -- so a world switch needs no edits to the
 * ~8 modules that resolve roots.
 *
 * 🛑 THE RELEASE GATE: an existing single-Kosmos install MUST survive untouched.
 * This is guaranteed structurally, not by care:
 *   - An install with NO worlds.json is the single DEFAULT world (readRegistry
 *     synthesizes it). Existing installs have no registry, so they are the default.
 *   - The default world sets NO env overrides (envOverridesFor returns {}), so
 *     every root resolves EXACTLY as today. No data is ever moved, renamed, or
 *     re-indexed -- the one dangerous operation is simply never performed.
 * A malformed or unreadable registry FAILS SAFE to the default world, so a broken
 * file can never lock an install out of its own data.
 *
 * SCOPE: the DATA layer -- the registry and the store/projects/workers roots -- AND
 * (#1704 / #2827) the way an AGENT process learns which world it belongs to. The
 * board applies its world's roots at boot. An agent gets the same world through
 * `KOSMOS_WORLD` (launchidentity.js) and applies its roots with
 * `applyAgentWorldEnv` before its first store-using require: on Windows the
 * anchored boot shim does it from field 7 of the task's argument line (#2845),
 * and on the Mac `agent-supervisor.sh` does it before its sender-token mint and
 * hands the pane the roots (#2874). Its hooks and `kosmos` command inherit them,
 * so its sender token, session records and board token are its own world's.
 * AGENT_WORKFORCE_LAUNCH is still NOT overridden: the
 * LaunchAgents folder and the task folder are per user, so a named world's agents
 * are told apart by their launch KEY (launchidentity.launchKey), not by a folder.
 */

const fs = require('fs');
const { envDelete, envSet, envCanon } = require('./win32env');   // #5386: env copies keep names as spelled; on Windows any spelling counts
const { mkdirPastPendingDelete } = require('./lockmkdir');
const path = require('path');
const os = require('os');
const store = require('./store'); // dataRootFor, safeKey
const launchidentity = require('./launchidentity'); // WORLD_ENV_VAR, currentWorldId

const DEFAULT_ID = 'default';
// #1704 item 14.2 (Josh, 2026-09-05): the first/default world is called "Kosmos 1"
// so a person understands it is the first one, sitting alongside "Add a new Kosmos".
// This is a display constant, not user data: the default world's id stays 'default'
// and its data still lives at the legacy roots (base:null), so the label change moves
// nothing and renames nothing. readRegistry re-applies it to a persisted default entry
// too, so every install shows it -- not only fresh ones (the DEFAULT_ID name-force in
// readRegistry, below).
const DEFAULT_NAME = 'Kosmos 1';
const REGISTRY_FILE = 'worlds.json';
const WORLDS_SUBDIR = 'worlds';
/* The character class store.safeKey produces. A world id must match this to be a
   safe path component; readRegistry enforces it on the READ path (see below). */
const CLEAN_ID = /^[a-z0-9_-]+$/;

/*
 * The base store root, resolved from the ORIGINAL env. The registry and every
 * named world hang off this, so it MUST be captured before applyActiveWorldEnv
 * sets any AGENT_WORKFORCE_DATA override (otherwise the base would move with the
 * active world). Callers at board startup capture it once, up front.
 */
function baseRoot(env, platform, home) {
  const e = env || process.env;
  return store.resolveDataRoot(   // #5418: a test process never gets the real root
    platform || process.platform,
    home || e.AGENT_WORKFORCE_HOME || os.homedir(),
    e
  );
}

function registryPath(base) { return path.join(base, REGISTRY_FILE); }
/* The registry's lock folder's name, beside the registry (withRegistryLock). */
function registryLockName() { return `.${REGISTRY_FILE}.lock`; }

/* The implicit default world -- what an install with no registry IS. `base:null`
   is the signal for "legacy roots, no override": the migration state where the
   default world reads the existing data in place and nothing moves. */
function defaultWorld() {
  return { id: DEFAULT_ID, name: DEFAULT_NAME, createdAt: null, base: null };
}

function synthDefaultRegistry() {
  return { version: 1, activeWorldId: DEFAULT_ID, worlds: [defaultWorld()] };
}

/*
 * Read the registry, or synthesize the single-default registry when absent or
 * unusable. Every failure path returns the default so an install is never locked
 * out of its data. Also self-heals two invariants a hand-edited or partial file
 * could violate: the default world must always be present (dropping it would
 * orphan the legacy data), and activeWorldId must name a world that exists.
 */
function readRegistry(base) {
  let raw;
  try { raw = fs.readFileSync(registryPath(base), 'utf8'); }
  catch { return synthDefaultRegistry(); }
  let obj;
  try { obj = JSON.parse(raw); } catch { return synthDefaultRegistry(); }
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.worlds) || obj.worlds.length === 0) {
    return synthDefaultRegistry();
  }
  // Keep only entries whose id is a clean safeKey id. This is a TRAVERSAL GUARD on
  // the READ path: safeKey runs on the WRITE path (createWorld), but a hand-edited
  // or corrupt worlds.json carrying an id like "../../evil" must not be trusted --
  // it would otherwise flow through worldBaseDir into path.join(base,'worlds',id)
  // and escape the store into AGENT_WORKFORCE_DATA/PROJECTS/WORKERS. Dropping a
  // malformed entry orphans its dir (files on disk, no data loss); honoring a
  // traversal is the worse failure. The default must still survive (re-added below).
  const worlds = obj.worlds.filter((w) => w && typeof w.id === 'string' && CLEAN_ID.test(w.id));
  if (!worlds.some((w) => w.id === DEFAULT_ID)) worlds.unshift(defaultWorld());
  // The default world's name is a display constant (DEFAULT_NAME), never user-editable
  // -- the id 'default' is reserved and there is no rename path for it. A registry
  // persisted before item 14.2 froze the old name into worlds.json (createWorld writes
  // the whole registry, default entry included), so force it here rather than leave two
  // installs disagreeing about what the same default world is called.
  for (const w of worlds) if (w.id === DEFAULT_ID) w.name = DEFAULT_NAME;
  let activeWorldId = typeof obj.activeWorldId === 'string' ? obj.activeWorldId : DEFAULT_ID;
  if (!worlds.some((w) => w.id === activeWorldId)) activeWorldId = DEFAULT_ID;
  // The schema is v1 today; a future v2 migration would branch on obj.version here.
  return { version: 1, activeWorldId, worlds };
}

/* Atomic publish: write to a temp in the same dir, FLUSH it, then rename over the target, so a concurrent reader sees
   the old file or the new one, never a partial, and a crash cannot leave it at full length but zero-filled (#5434
   slice 17, #5431). The temp keeps its DOT name `.worlds.json.<pid>.tmp` on purpose, not securewrite's: the guide's
   sandbox rules (setup-assistant `Read(base/.*.tmp)`, `Edit(base/.worlds.json.*)`, boardCredentialPaths) and Undo's
   protected paths (undo.js) recognise a registry temp only by that name (review 2). */
function writeRegistry(base, reg) {
  fs.mkdirSync(base, { recursive: true });
  const { flushOrThrow, syncDir } = require('./securewrite');
  const tmp = path.join(base, `.${REGISTRY_FILE}.${process.pid}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'w');
    let pending = null;
    try { fs.writeFileSync(fd, JSON.stringify(reg, null, 2) + '\n'); flushOrThrow(fd); } catch (e) { pending = e; throw e; }
    finally { try { fs.closeSync(fd); } catch (e) { if (!pending) throw e; } }
    fs.renameSync(tmp, registryPath(base));
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* not made */ } throw e; }
  syncDir(base);
}

/* #2935: the user-facing switcher list drops hidden worlds. `readRegistry` deliberately keeps them
   (internal callers -- worldBaseDir, the activeWorldId guard -- still need a hidden world's row so
   its store resolves and stays accessible). */
function listWorlds(base) { return readRegistry(base).worlds.filter((w) => !w.hiddenAt); }

function activeWorld(base) {
  const reg = readRegistry(base);
  return reg.worlds.find((w) => w.id === reg.activeWorldId) || defaultWorld();
}

/* The on-disk base of a world's subtrees. null (no override) for the default
   world -- its data lives at the legacy roots. Named worlds nest under
   <base>/worlds/<id>/. Resolution is BY ID, deliberately: a world's location is
   derived from its id, never read from the stored `base` field (which is
   informational only, see createWorld), so a hand-edited `base` cannot relocate a
   world. Path safety rests on the ID being a clean safeKey id -- guaranteed on the
   write path (createWorld) AND re-enforced on the read path (readRegistry's
   CLEAN_ID filter), so a traversing id from a hand-edited registry is dropped
   before it ever reaches this join. */
function worldBaseDir(base, world) {
  if (!world || world.id === DEFAULT_ID) return null;
  // The guard travels WITH the join (#1798: guard the result, not each caller).
  // readRegistry already drops non-clean ids, so this only fires if a caller hands
  // in a world from some other source (a request body, a cached pre-filter object);
  // it throws rather than joining an unsafe id into a path that escapes the store.
  if (!CLEAN_ID.test(world.id)) throw new Error(`unsafe world id ${JSON.stringify(world.id)}`);
  return path.join(base, WORLDS_SUBDIR, world.id);
}

/*
 * The AGENT_WORKFORCE_* env overrides for a world. EMPTY for the default world
 * (the migration guarantee -- legacy roots, untouched). For a named world, the
 * three data roots point under its base, matching each root function's own
 * semantics: AGENT_WORKFORCE_DATA has the store leaf (`store.APP`, `Kosmos`
 * since #2439) appended by dataRootFor, while AGENT_WORKFORCE_PROJECTS /
 * _WORKERS are used verbatim.
 * AGENT_WORKFORCE_LAUNCH is deliberately NOT overridden (see SCOPE above).
 */
function envOverridesFor(base, world) {
  const dir = worldBaseDir(base, world);
  if (!dir) return {};
  return {
    AGENT_WORKFORCE_DATA: dir, // dataRootFor appends store.APP -> <dir>/Kosmos (#2439)
    AGENT_WORKFORCE_PROJECTS: path.join(dir, 'projects'),
    AGENT_WORKFORCE_WORKERS: path.join(dir, 'workers'),
  };
}

/* The three root variables a world overrides. envOverridesFor sets exactly these
   (worlds.agentenv-1704.test.js pins the two equal). */
const WORLD_ROOT_ENV_VARS = Object.freeze(['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS']);

/* 🔑 WHICH WORLD THE ROOTS WERE MOVED FOR, AND WHAT THEY WERE BEFORE, recorded in
   the environment itself as JSON: `{world, roots}`, with `null` for a root that
   was unset. Two readers need it:
   - applyAgentWorldEnv: a marker for THIS world means "already applied", so a
     child that inherits an applied environment is left alone instead of being
     moved twice; a marker for ANOTHER world (an environment inherited across a
     switch) is re-applied from the recorded originals, never from the old
     world's roots (review round 1);
   - preWorldEnv: it is how a machine-level path (the Windows anchor, a board
     restart) tells a WORLD override apart from a test sandbox's own
     AGENT_WORKFORCE_DATA, which has no marker and must still be honoured. */
const PRE_WORLD_ROOTS_ENV_VAR = 'KOSMOS_PRE_WORLD_ROOTS';

/* The recorded {world, roots}, or null when there is none or it is unreadable. */
function readWorldMarker(env) {
  const raw = env && env[PRE_WORLD_ROOTS_ENV_VAR];
  if (raw === undefined) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && v.roots && typeof v.roots === 'object' ? v : null;
  } catch { return null; }
}

/* #5386: on a Windows COPY of the environment every spelling of a name is the same variable, so sets and deletes
   go through win32env. process.env itself is left to plain access: on Windows Node already matches its names in any
   case, and on a Mac a differently spelled name is a different variable this process must not lose. */
let caseFoldPlatform = null;   // test seam: null = process.platform
function setWorldCaseFoldPlatformForTests(p) { caseFoldPlatform = p || null; }
/* Two spellings are one variable only on Windows; on a Mac or Linux they are two, and a copy keeps both. */
const foldsCase = () => (caseFoldPlatform || process.platform) === 'win32';
const delVar = (env, k) => { if (env === process.env || !foldsCase()) delete env[k]; else envDelete(env, k); };
const setVar = (env, k, v) => { if (env === process.env || !foldsCase()) env[k] = v; else envSet(env, k, v); };
/* On a Windows copy, move every world name (the world, its marker, the three roots, and AGENT_WORKFORCE_HOME, which
   baseRoot reads) to its usual spelling, so the exact-spelling reads and writes after it see one key. A no-op on
   process.env, and on a Mac or Linux. */
function canonWorldNames(env) {
  if (!env || env === process.env) return env;
  /* Windows only: there two spellings ARE one variable. On a Mac or Linux a lowercase agent_workforce_home is a
     different variable that store and baseRoot ignore; promoting it would move the store (review 7). */
  if (!foldsCase()) return env;
  for (const k of [launchidentity.WORLD_ENV_VAR, PRE_WORLD_ROOTS_ENV_VAR, ...WORLD_ROOT_ENV_VARS, 'AGENT_WORKFORCE_HOME']) envCanon(env, k);
  return env;
}

/* Put the recorded original roots back in place and drop the world variables. */
function restorePreWorldRoots(env, marker) {
  for (const k of WORLD_ROOT_ENV_VARS) {
    const v = marker && Object.prototype.hasOwnProperty.call(marker.roots, k) ? marker.roots[k] : null;
    if (typeof v === 'string') setVar(env, k, v); else delVar(env, k);
  }
  delVar(env, PRE_WORLD_ROOTS_ENV_VAR);
  delVar(env, launchidentity.WORLD_ENV_VAR);
}

/* Apply one world's roots to `env` in place, recording the originals and the
   world id. The default world sets nothing and records nothing. */
function applyWorldEnv(env, base, world) {
  canonWorldNames(env);   // #5386: a copy passed straight here (applyActiveWorldEnv) gets the same one-key treatment
  const overrides = envOverridesFor(base, world);
  if (!Object.keys(overrides).length) return overrides;
  const recorded = readWorldMarker(env);
  let roots = recorded && recorded.roots;
  if (!roots) {
    roots = {};
    for (const k of WORLD_ROOT_ENV_VARS) roots[k] = env[k] === undefined ? null : env[k];
  }
  setVar(env, PRE_WORLD_ROOTS_ENV_VAR, JSON.stringify({ world: world.id, roots }));
  for (const k of Object.keys(overrides)) setVar(env, k, overrides[k]);
  setVar(env, launchidentity.WORLD_ENV_VAR, world.id);
  return overrides;
}

/*
 * The ONE agent-side bootstrap (#1704 / #2827). An agent process knows its world
 * only as `KOSMOS_WORLD`; this turns that into the world's roots, so every module
 * required AFTER it resolves that world's store. It must run before the first
 * store-using require, because ~26 modules freeze store.ROOT at require time
 * (worldenv.js lists them), which is why the Windows boot shim calls it before it
 * loads the supervisor (#2845), and the Mac's `agent-supervisor.sh` calls it (in
 * a child node) and exports the roots before its token mint requires
 * sendertoken.js (#2874). The agent's hooks and `kosmos` command inherit the
 * roots it applied rather than calling it.
 *
 * Reads NO registry, so an agent never contends for its lock: a world's location
 * is derived from its id alone (worldBaseDir), which also refuses an unsafe id by
 * throwing -- an agent that cannot enter its world must fail loudly rather than
 * run quietly against the default world's store.
 */
function applyAgentWorldEnv(env) {
  const e = env || process.env;
  canonWorldNames(e);   // #5386: on a copy, before currentWorldId and readWorldMarker read by the usual spelling
  const id = launchidentity.currentWorldId(e);
  const recorded = readWorldMarker(e);
  if (recorded && recorded.world === id) return {};   // inherited, already applied for this world
  /* A marker for another world, or a default-world process carrying one: go back
     to the recorded originals first, so the new roots are derived from the real
     base and never nested inside the old world's. */
  if (recorded) restorePreWorldRoots(e, recorded);
  if (id === DEFAULT_ID) return {};
  return applyWorldEnv(e, baseRoot(e), { id });
}

/*
 * A copy of `env` as it was before any world was applied: the recorded roots put
 * back (unset where they were unset) and the world variables removed. An
 * environment with no marker keeps its roots, because those were never a world's
 * (a sandbox, a developer's own AGENT_WORKFORCE_DATA). Used where a path must be
 * the SAME for every world: the Windows anchor, and a board restart that has to
 * re-derive its world from the registry.
 */
function preWorldEnv(env) {
  const out = Object.assign({}, env || {});
  canonWorldNames(out);   // #5386: the marker, world and roots in another spelling are still those names
  if (out[PRE_WORLD_ROOTS_ENV_VAR] !== undefined) {
    /* An unreadable marker restores nothing: all three roots go, which is the
       legacy-root answer, never another world's. */
    restorePreWorldRoots(out, readWorldMarker(out) || { roots: {} });
  }
  delVar(out, launchidentity.WORLD_ENV_VAR);
  return out;
}

/*
 * Create a new world. The name is sanitized into an id with store.safeKey (the
 * same untrusted-name posture the store and create.js use, so a name can never
 * traverse out of its base). Refuses a duplicate id (which also catches two names
 * that map to the same safeKey id, e.g. "Acme" and "acme"). Makes the world's
 * subtrees, appends to the registry, persists.
 * Does NOT switch to it -- switching is an explicit, separate act. Returns the
 * new world entry.
 */
/*
 * A fail-fast, cross-process lock around the registry read-modify-write (#1704
 * slice 2). createWorld/setActiveWorld each read the registry, modify it, and write
 * it back; two boards on one machine doing that at once would lost-update (both read
 * the same file, both rename, last writer wins, the other's entry silently dropped
 * with its dir orphaned). mkdir is atomic on POSIX, so it is the lock. It does not
 * wait for a live holder: the critical section is sub-millisecond, so on the
 * vanishingly rare live collision it throws a retryable "in progress" error. The one
 * wait is on Windows, where a lock's delete still pending parks the thread for up to
 * REGISTRY_LOCK_REFUSED_MS per mkdir (kosmos#9464). A stale lock (a crashed holder,
 * mtime older than 10s) is broken. A within-board race cannot happen:
 * createWorld/setActiveWorld are synchronous, so Node's single thread already
 * serializes them inside one process.
 */
const REGISTRY_LOCK_STALE_MS = 10000;
const REGISTRY_LOCK_REFUSED_MS = 250;   // kosmos#9464: Windows only, a delete of the lock still pending: the longest wait for one mkdir of it (a call makes at most two)
/* The retryable "someone else holds the registry lock" error. Typed with a code
   so a caller can classify it as a transient/retry condition WITHOUT matching the
   message text (which is a person-facing string free to change). */
function worldLockBusyError() {
  const err = new Error('another Kosmos operation is in progress, try again in a moment');
  err.code = 'EWORLDLOCK';
  return err;
}
function withRegistryLock(base, fn) {
  fs.mkdirSync(base, { recursive: true });
  const lockDir = path.join(base, registryLockName());
  let held = false;
  try {
    try {
      mkdirPastPendingDelete(lockDir, { waitMs: REGISTRY_LOCK_REFUSED_MS });
      held = true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let stale = false;
      let gone = false;
      try { stale = Date.now() - fs.statSync(lockDir).mtimeMs > REGISTRY_LOCK_STALE_MS; }
      catch (_e) { gone = true; } // the holder released it between EEXIST and stat (or, on Windows, is deleting it)
      if (!stale && !gone) throw worldLockBusyError();
      /* kosmos#9464: only a lock MEASURED stale is removed (as engine/filelock.js, #5997). One we could not stat is not
         ours to remove: by now the path can hold another board's fresh lock. The mkdir below settles it. */
      if (stale) { try { fs.rmdirSync(lockDir); } catch (_e) { /* someone else broke it first */ } }
      /* Break-and-acquire. If this mkdir throws EEXIST (another board re-took the
         broken lock first), the outer catch turns it into the retryable error.
         RESIDUAL WINDOW (accepted): if two boards BOTH judged the lock stale, one
         can rmdir the OTHER's freshly-acquired lock and both then run fn -> a
         lost-update. It needs a crashed prior holder AND a sub-millisecond
         two-board collision, so it is vanishingly rare at this single-board-per-
         install app's scale; a token-in-the-lock ("only break a lock whose token
         is unchanged, verify mine after acquiring") is the robust fix if
         multi-board contention ever becomes real. */
      mkdirPastPendingDelete(lockDir, { waitMs: REGISTRY_LOCK_REFUSED_MS });
      held = true;
    }
    return fn();
  } catch (e) {
    if (e && e.code === 'EEXIST') throw worldLockBusyError();
    throw e;
  } finally {
    if (held) { try { fs.rmdirSync(lockDir); } catch (_e) { /* best effort */ } }
  }
}

function createWorld(base, name) {
  const id = store.safeKey(name); // throws on an empty/invalid name
  if (id === DEFAULT_ID) throw new Error(`world id "${DEFAULT_ID}" is reserved`);
  return withRegistryLock(base, () => {
    const reg = readRegistry(base);
    const clash = reg.worlds.find((w) => w.id === id);
    if (clash) {
      // #2935: a hidden Kosmos keeps its registry row (its store must survive), so its id stays
      // taken even though it is off the list. Say that plainly rather than "a world X already
      // exists", which reads as an internal error about a Kosmos the person can no longer see.
      // There is no restore, so the resolution is a different name, not un-hiding the old one.
      if (clash.hiddenAt) throw new Error(`you hid a Kosmos named "${clash.name}", and its files are still on this computer, so pick a different name for the new one`);
      throw new Error(`a world "${id}" already exists`);
    }
    const dir = path.join(base, WORLDS_SUBDIR, id);
    // Make the world's subtrees up front so a switch never lands on a missing dir.
    // #2439: the store leaf MUST match what dataRootFor appends for this world
    // (envOverridesFor sets AGENT_WORKFORCE_DATA=dir -> dataRootFor -> <dir>/store.APP),
    // so derive it from store.APP rather than hardcoding, or create and read drift.
    fs.mkdirSync(path.join(dir, store.APP), { recursive: true });
    fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'workers'), { recursive: true });
    // `base` is INFORMATIONAL (what worldBaseDir derives from the id); it is never
    // read for resolution, so it cannot be a relocation or traversal seam.
    const world = { id, name: String(name), createdAt: new Date().toISOString(), base: path.join(WORLDS_SUBDIR, id) };
    reg.worlds.push(world);
    writeRegistry(base, reg);
    return world;
  });
}

/*
 * Set the active world. Validates the id names a real world (refusing an unknown
 * id rather than silently defaulting -- an unknown id here is a caller bug, not a
 * broken file). Persists the pointer. Does NOT itself re-resolve roots or move
 * processes: the caller (board) applies the new world's env and restarts, because
 * open state (conversations, watchers, agent processes) belongs to the old world.
 */
function setActiveWorld(base, id) {
  return withRegistryLock(base, () => {
    const reg = readRegistry(base);
    // #2935: readRegistry KEEPS hidden rows (so the store pointer survives), but a hidden
    // Kosmos is off the user's list and there is no restore, so it must not be switchable
    // either -- otherwise POST /api/worlds/active {hiddenId} would boot into an "active but
    // invisible" world. To every caller a hidden world is gone, so it is the SAME not-found
    // as a missing one (ENOWORLD -> the route's 404), which also matches the pause branch's
    // listWorlds `known` check. Guarded here, the one chokepoint, so the invariant holds for
    // every caller rather than each route re-deriving it (Repo Convention: one derivation).
    const world = reg.worlds.find((w) => w.id === id);
    if (!world || world.hiddenAt) {
      // Typed so a caller (e.g. the /api/worlds/active route) can classify this
      // as not-found WITHOUT matching on the message text -- the message is for a
      // person and is free to change; the code is the contract.
      const err = new Error(`no such world "${id}"`);
      err.code = 'ENOWORLD';
      throw err;
    }
    reg.activeWorldId = id;
    writeRegistry(base, reg);
    // #2528: a deliberate switch to a world gives it a FRESH set of boot attempts.
    // Clear any residual failed-boot count so a retry (after fixing what was wrong, or a
    // switch-back following an auto-fallback) is judged on new tries, never stale ones.
    // Inline require avoids any load-order coupling; worldbootguard pulls in fs/path at load, store and securewrite at save time.
    // #2528 fast-follow note: the abandon-on-first-failed-boot fast path keys on whether the
    // world has EVER served (the guard's `confirmed` marker, set by server.js onListening),
    // NOT on this switch -- so setActiveWorld deliberately does NO pending bookkeeping here.
    // That avoids the pointer-vs-booted divergence a switch-time marker would have (a no-op
    // or unmanaged-board switch-back must never re-arm the fast path on a healthy world).
    try { require('./worldbootguard').clear(base, id); } catch (_) { /* fail-open */ }
    return activeWorld(base);
  });
}

/*
 * #1704 item 14.1 (Josh, 2026-09-05): rename a Kosmos WITHOUT breaking its
 * file/folder/project/document structure. It changes ONLY the display `name`; the
 * world's id and base are immutable (a world resolves BY id, never by name -- see
 * worldBaseDir), so nothing on disk moves and every project/document keeps its home.
 * That is the whole reason the rename is safe and does not need the fallback Josh
 * offered ("you can't change the name once created").
 *
 * The DEFAULT world is refused: its display name is the fixed "Kosmos 1" constant
 * (item 14.2 / DEFAULT_NAME, re-applied by readRegistry), so a rename could not
 * persist anyway; refusing gives a clear reason instead of a silent no-op. Errors are
 * TYPED (like setActiveWorld) so the route classifies on the code, not the message.
 */
function renameWorld(base, id, newName) {
  if (id === DEFAULT_ID) {
    const err = new Error('the default world cannot be renamed');
    err.code = 'ERESERVED';
    throw err;
  }
  const name = String(newName == null ? '' : newName).trim();
  if (!name) {
    const err = new Error('a world needs a name');
    err.code = 'EBADNAME';
    throw err;
  }
  return withRegistryLock(base, () => {
    const reg = readRegistry(base);
    const world = reg.worlds.find((w) => w.id === id);
    if (!world) {
      const err = new Error(`no such world "${id}"`);
      err.code = 'ENOWORLD';
      throw err;
    }
    world.name = name;
    writeRegistry(base, reg);
    return world;
  });
}

/*
 * #2935 (Josh's soft-delete ruling, 2026-09-12): HIDE a world from the Kosmoses list. This is NOT
 * destructive -- the on-disk store (<base>/worlds/<id>/) stays in place and accessible; only the
 * registry ROW is flagged with `hiddenAt`, so the pointer to those files survives (dropping the row
 * would lose the pointer we promise the user their files still live behind). `listWorlds` filters
 * hidden rows out of the switcher, while `readRegistry` keeps them so `worldBaseDir` still resolves
 * a hidden world's store. The default world is never hideable; the active world must be switched
 * away from first (its conversations/watchers/agent processes belong to it). There is no unhide:
 * re-adding a world is the import path (#2892), not a restore feature (Josh: "no restore a kosmos").
 */
function hideWorld(base, id) {
  if (id === DEFAULT_ID) {
    const err = new Error('the default Kosmos cannot be hidden');
    err.code = 'ERESERVED';
    throw err;
  }
  return withRegistryLock(base, () => {
    const reg = readRegistry(base);
    const world = reg.worlds.find((w) => w.id === id);
    if (!world) {
      const err = new Error(`no such world "${id}"`);
      err.code = 'ENOWORLD';
      throw err;
    }
    if (reg.activeWorldId === id) {
      const err = new Error('switch to another Kosmos before hiding this one');
      err.code = 'EACTIVE';
      throw err;
    }
    // Already hidden: a second hide is a harmless no-op, not a re-stamp -- keep the original
    // hiddenAt and write nothing. Not reachable from the UI (a hidden world is off the switcher, so
    // its cog cannot be re-clicked), but stated so it is a deliberate no-op rather than implicit.
    if (world.hiddenAt) return world;
    world.hiddenAt = new Date().toISOString();
    writeRegistry(base, reg);
    return world;
  });
}

/*
 * At board startup: mutate `env` in place so the active world's roots resolve for
 * the rest of the process. A no-op for the default world (no overrides). Returns
 * the applied overrides (empty for default) so a caller can log what it did.
 * MUST be called before any module resolves a root (roots are per-call, #1443, so
 * "before the first read" is enough; the board calls this at the very top of
 * start()). `base` is the pre-override base the caller captured up front.
 */
function applyActiveWorldEnv(env, base) {
  const e = env || process.env;
  /* Through applyWorldEnv, so the board records KOSMOS_WORLD and the pre-world
     roots exactly as an agent does: one mechanism for both sides (#1704). */
  return applyWorldEnv(e, base, activeWorld(base));
}

/*
 * #2563 (add-agents-from-an-existing-Kosmos, engine slice). The STORE root of a
 * world -- where its profiles/avatars live. The DEFAULT world's store IS `base`
 * (the legacy roots, base:null); a NAMED world's store nests at
 * <worldBaseDir>/<store.APP>, matching exactly the leaf createWorld lays down
 * (`fs.mkdirSync(path.join(dir, store.APP))`) and what dataRootFor appends under
 * the world's AGENT_WORKFORCE_DATA override. Derived by id via worldBaseDir, so a
 * hand-passed id is CLEAN_ID-guarded before it reaches a path join.
 */
function worldStoreRoot(base, world) {
  const dir = worldBaseDir(base, world); // null for the default world; guarded for named
  return dir ? path.join(dir, store.APP) : base;
}

function worldProfilesDir(base, world) {
  return path.join(worldStoreRoot(base, world), store.PROFILES_DIRNAME);
}

function worldAvatarsDir(base, world) {
  return path.join(worldStoreRoot(base, world), store.AVATARS_DIRNAME);
}

/*
 * #1704 PR4: the folder a world's agents' working folders live under, by the ONE
 * formula (store.workersRootFor) the running process uses for its own world. The
 * environment is the one BEFORE any world was applied (preWorldEnv), with this
 * world's overrides laid over it -- exactly what a board booted into that world
 * would see -- so a named world lands under its base and the default world under
 * the person's own workers root, whichever world this process is serving.
 */
function worldWorkersDir(base, world, env) {
  const e = Object.assign(preWorldEnv(env || process.env), envOverridesFor(base, world));
  return store.workersRootFor(e, e.AGENT_WORKFORCE_HOME || os.homedir());
}

/* What counts as a profile file, named ONCE so agentCount (which reports the number)
   and engine/worldimport.js (which lists and copies them) can never disagree about it. A profile is
   `<safeKey(name)>.json`; the store writes a `<safeKey(name)>.json.kosmos-<pid>-t<tid>-...tmp` temp mid-write (#5434),
   which `.endsWith('.json')` correctly excludes (it ends with .tmp). */
function isProfileFile(f) { return f.endsWith('.json'); }

/*
 * The agent names a world holds: one per profile JSON under its store, sorted.
 * Read-only and total: a missing or unreadable profiles dir is no agents, never a
 * throw -- a world that has never held an agent has no profiles dir, and that is
 * none, not an error. A profile is `<safeKey(name)>.json`, so the name is the file
 * name less `.json`. (#1704 PR4: this replaced agentCount and the whole-world,
 * first-wins importAgents. engine/worldimport.js now lists and copies agents one at
 * a time from these names, so there is one import path, not two.)
 */
function worldProfileNames(base, world) {
  let entries;
  try { entries = fs.readdirSync(worldProfilesDir(base, world)); }
  catch { return []; }
  return entries.filter(isProfileFile).map((f) => f.slice(0, -'.json'.length)).sort();
}

module.exports = {
  DEFAULT_ID,
  WORLDS_SUBDIR,
  baseRoot,
  registryPath,
  registryLockName,
  defaultWorld,
  readRegistry,
  writeRegistry,
  listWorlds,
  activeWorld,
  worldBaseDir,
  envOverridesFor,
  WORLD_ROOT_ENV_VARS,
  PRE_WORLD_ROOTS_ENV_VAR,
  readWorldMarker,   // kosmos#9559: boardrestart reads a marker it cannot trust as a sandbox's, not a world's
  applyAgentWorldEnv,
  applyWorldEnv,
  preWorldEnv,
  createWorld,
  renameWorld,
  hideWorld,
  setActiveWorld,
  applyActiveWorldEnv,
  worldStoreRoot,
  setWorldCaseFoldPlatformForTests,
  worldProfilesDir,
  worldAvatarsDir,
  worldWorkersDir,
  worldProfileNames,
};
