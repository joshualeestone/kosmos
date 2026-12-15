'use strict';
/**
 * A durable home for the two things a Scheduled Task must still find next year.
 *
 * 🛑 THE DEFECT THIS EXISTS FOR. A Scheduled Task is DURABLE. The Windows bundle
 * is a PORTABLE ZIP the person extracts wherever they like, into a versioned
 * folder (`kosmos-0.6.24-win-x64`). Both halves of the task's command line
 * resolve under that extract root:
 *
 *     <extract-root>/runtime/node.exe      process.execPath
 *     <extract-root>/app/engine/           __dirname
 *
 * So an update -- extract the new zip, delete the old folder -- leaves every
 * registered task pointing at paths that no longer exist, and the entire fleet
 * silently fails to come back at the next logon. Nothing reports this: the task
 * is still registered, still enabled, and simply never starts anything.
 *
 * ⚠️ PINNING NODE ALONE FIXES NOTHING, which is the trap worth naming because
 * node is the half people think of. The supervisor script lives under the same
 * root and dies with it. Both have to leave the extract tree, or neither does.
 *
 * 🔑 THIS IS THE MAC'S OWN PATTERN, not a Windows invention. `install/setup.sh`
 * copies `bin app runtime` out of the bundle into a durable KOSMOS_HOME, and
 * kosmos#1139 taught `bin/agent-supervisor.sh` where the engine lives through an
 * `engine-path` POINTER FILE rather than a derived path. Windows has no installer
 * doing the first half, so this module does both halves at once:
 *
 *     <LOCALAPPDATA>/AgentWorkforce/runtime/
 *         node.exe            a copy, so the task's interpreter is durable
 *         engine-path         a pointer to the CURRENT app engine directory
 *         supervisor-boot.js  a durable shim: read the pointer, run the supervisor
 *         node.exe.staged-* / node.exe.retired-*
 *                             transient, only while a new Node version replaces
 *                             a running one (see win32swap.js replaceInterpreter)
 *
 * 🔑 ONE POINTER FILE, EVERY TASK, and that is the property that makes this scale.
 * The pointer is shared, so refreshing it ONCE moves every registered agent onto
 * the new app -- rather than re-registering N tasks per update, which is N chances
 * to half-succeed and leave a split fleet.
 *
 * ⚠️ LOCAL APPDATA, NOT ROAMING -- a deliberate split from `store.js`, which roams
 * on purpose so a person's config follows them to another machine on a domain.
 * `node.exe` is 92 MB and machine-specific (it is an x64 binary; a roaming profile
 * can land on a different architecture). Roaming it would be a real harm to a
 * domain user for no benefit. Config roams; the runtime does not.
 *
 * 📌 THE STALENESS WINDOW, stated rather than hidden. The pointer is refreshed
 * when a job is installed. If the app moves and no agent is created afterwards,
 * the pointer names a directory that is gone until the next install. Refreshing
 * at server start on win32 closes this; it is the next follow-up, not this slice.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const store = require('./store');
const worlds = require('./worlds');
const launchidentity = require('./launchidentity');
/* The rename-swap primitives live in ONE place, shared with the Windows updater,
   so the two cannot drift apart. The side-file infixes and the sweep margin are
   re-exported below, so this module's surface is unchanged. */
const win32swap = require('./win32swap');
const { STAGED_INFIX, RETIRED_INFIX, RETIRED_SWEEP_MIN_AGE_MS } = win32swap;

/**
 * 🛑 ONE SOURCE FOR THE APP DIRECTORY NAME, NEVER A SECOND COPY -- the lesson
 * `supportdir-win32-2039` paid for. create.js once carried its own copy of the
 * data-root formula and it drifted into a literal Mac path on NTFS; the fix there
 * was explicitly "delegate, do not add a branch to the copy", because fixing the
 * instance leaves the class open.
 *
 * ⚠️ AND THE CLASS BIT THIS FILE ALREADY. #2439 renamed the store directory
 * `AgentWorkforce` -> `Kosmos` (with a migration) while this branch was in
 * flight. A hardcoded constant here would have survived the merge silently and
 * left the anchor as the ONE tree still under the old name -- pointing every
 * registered Scheduled Task at a directory nothing else maintains.
 *
 * 📌 The fallback covers only the window before this branch merges #2439: this
 * branch's `store.js` predates the rename and does not export `APP` yet. It is
 * deliberately the OLD name, so behaviour on this base is unchanged, and it
 * becomes dead the moment main is merged.
 */
const APP = store.APP || 'AgentWorkforce';

/* The three files, named once so the writer and the shim cannot disagree about a
   spelling. `supervisor-boot.js` is the only one whose CONTENT we own. */
const NODE_NAME = 'node.exe';
const POINTER_NAME = 'engine-path';
const BOOT_NAME = 'supervisor-boot.js';
/* kosmos#9764: beside the shim, an anchor made for a board with its own data folder (AGENT_WORKFORCE_DATA from
   before any world: a sandbox, or a person's chosen folder) names that board's folders (ROOTS_KEYS, as JSON), so
   every task that runs this shim reaches them, a line from before argument eight included. The product's anchor
   has none. */
const ROOTS_NAME = 'sandbox-roots.json';
/* The roots a sandbox moves (engine/sandbox.js) that an agent's own processes read, and the home many of them derive
   from (accounts, known secrets, the default workers root; review 4). AGENT_WORKFORCE_LAUNCH is the board's alone
   (where it registers tasks), so it is not carried. */
const ROOTS_KEYS = Object.freeze(['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_HOME']);
/* kosmos#10803 review 2: the marker a shim carries when it reads field 9 (the port). win32job asks for it before it puts
   a port on a line, so a renamed variable inside the shim cannot make every sandbox agent look "too old". */
const BOOT_READS_PORT = 'kosmos-boot-reads-port-field-9';
/* kosmos#9764: a Windows full path that names its drive (`C:\x`, `C:/x`) or a share (`\\srv\s`). A bare `\data`
   would resolve against whatever drive the task starts on. ONE pattern, emitted into BOOT_JS and used by
   win32job.lineDataRoot, so the board and the shim cannot disagree and a Mac can test the Windows arm. */
const WIN_FULL_PATH = /^([A-Za-z]:[\\/]|\\\\[^\\])/;
/* The Windows updater's two records (engine/win32apply.js), kept beside the pointer they
   change. Here, with the other anchor names, so the updater that writes them and the board's
   logon shim that reads the journal (win32board.BOOT_JS) spell them one way. */
const UPDATE_JOURNAL_NAME = 'update-journal.json';
/* #4382: a version a computer that connects elsewhere rolled back from, so its next automatic look does not
   install it again (engine/win32connectupdate.js). Any finished forward update lets it go (win32apply). */
const UPDATE_HELD_NAME = 'update-held.json';
const UPDATE_STATUS_NAME = 'update-status.json';
/* The updater's working folder inside the Kosmos folder (engine/win32update.js WORK), named here so
   the updater and the two places that must never treat a build inside it as the install
   (win32board.bundleRoot, ensureAnchored below) spell it one way. */
const UPDATE_WORK_DIRNAME = '.kosmos-update';

/**
 * Is this bundle root inside the updater's working folder (`<ROOT>\.kosmos-update\previous-<from>`,
 * or `staged`)? A board started from there (the logon shim's fallback while a rollback is stuck) is a
 * build the updater is holding, never the install: re-registering the logon task or pointing
 * `engine-path` at it would move the whole fleet into WORK, where the next rollback or cleanup moves
 * or deletes it. `p` is the path module for the platform asked about.
 */
function bundleIsInUpdateWork(root, p) {
  const paths = p || path;
  /* The real spelling first: an 8.3 short name (`KOSMOS~1\PREVIO~1.60`) or a junction hides the
     folder's name, and realpathSync.native expands both (plain realpathSync keeps the short form,
     measured). A path that does not exist on this host falls back to its spelling. */
  let full;
  try { full = fs.realpathSync.native(String(root)); } catch { full = paths.resolve(String(root)); }
  return paths.basename(paths.dirname(full)).toLowerCase() === UPDATE_WORK_DIRNAME;
}

/**
 * Where the anchor lives.
 *
 * ⚠️ THE OVERRIDE ORDER MIRRORS `store.dataRootFor` DELIBERATELY, so a sandboxed
 * test isolates this the same way it isolates the store and nobody has to learn a
 * second convention: an explicit data root wins, then the ambient LOCALAPPDATA,
 * then the documented derivation from home. The joiner is chosen for the platform
 * ASKED ABOUT (store.js's #1510 lesson) so a Mac can assert the win32 answer --
 * which matters here more than usual, because the fleet's Macs are where this
 * branch would otherwise go unexercised.
 */
function anchorDir(platform, home, env) {
  /* 🛑 #1704: ONE ANCHOR FOR EVERY WORLD. A board serving a named Kosmos has that
     world's AGENT_WORKFORCE_DATA in its environment, and honouring it here would
     put a second 92 MB interpreter and a second engine pointer under the world,
     which the next update would not refresh. preWorldEnv takes a WORLD override
     back out (it carries the marker) and leaves a sandbox's own root alone (it
     does not), so tests still isolate this exactly as before. */
  const e = worlds.preWorldEnv(env || {});
  const p = platform === 'win32' ? path.win32 : path.posix;
  let base;
  if (platform !== 'win32') {
    // #5418: off Windows the anchor sits inside the data root, so it takes the data root's rule (a test
    // process never gets the real one). The same formula as the branches below for these platforms.
    base = store.resolveDataRoot(platform, home, e);
  } else if (e.AGENT_WORKFORCE_DATA) {
    base = p.join(e.AGENT_WORKFORCE_DATA, APP);
  } else {
    base = e.AGENT_WORKFORCE_HOME
      ? p.join(home, 'AppData', 'Local', APP)
      : p.join(e.LOCALAPPDATA || p.join(home, 'AppData', 'Local'), APP);
  }
  const dir = p.join(base, 'runtime');
  /* store.js's #1820 guard, for store.js's reason: a relative answer resolves
     against the process cwd, so the task would be registered pointing at a
     different directory per invocation. Refuse loudly, do not absolutize. */
  if (!p.isAbsolute(dir)) {
    throw new Error(`win32anchor: refusing a non-absolute anchor ${JSON.stringify(dir)} for platform ${platform}`);
  }
  return dir;
}

/**
 * The durable shim the task actually runs.
 *
 * 🔑 IT RESOLVES THE ENGINE AT RUN TIME, NEVER AT REGISTER TIME. That indirection
 * is the entire point: the task command is fixed forever, and the pointer beside
 * this file decides which app it runs. Held as a string constant rather than
 * copied from a source file because it must not acquire a dependency -- anything
 * it required would have to be anchored too, and the anchor would grow into a
 * second copy of the engine.
 *
 * ⚠️ IT EXITS NON-ZERO WITH A SENTENCE when the pointer is stale. A shim that
 * exited 0 on a missing engine would look to Task Scheduler like an agent that
 * ran and finished, which is the one reading that hides a dead fleet.
 */
const BOOT_JS = [
  "'use strict';",
  '/* Written by engine/win32anchor.js. Do not edit: it is rewritten on every job',
  '   install. It reads the pointer beside it and runs THAT engine\'s supervisor,',
  '   so an app that moved does not strand a registered task. */',
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  'const pointer = path.join(__dirname, ' + JSON.stringify(POINTER_NAME) + ');',
  "let engine = '';",
  "try { engine = String(fs.readFileSync(pointer, 'utf8')).trim(); } catch {}",
  'if (!engine) {',
  "  process.stderr.write('kosmos: no engine pointer beside ' + __dirname + '\\n');",
  '  process.exit(3);',
  '}',
  "const entry = path.join(engine, 'win32supervisor.js');",
  'if (!fs.existsSync(entry)) {',
  "  process.stderr.write('kosmos: the app this agent was registered against is gone (' + entry + ')\\n');",
  '  process.exit(3);',
  '}',
  '/* #1704: the agent\'s Kosmos rides on the task line (win32argv, field 7). Its',
  '   roots must be in the environment BEFORE the supervisor loads anything that',
  '   freezes the store root, or it would read the default world\'s store. A',
  '   default-world task on an engine too old to know about worlds is left alone;',
  '   a NAMED-world one refuses, because that engine would run it silently in the',
  '   default world. (Field 7 is checked by hand only for that case: without',
  '   win32argv.js there is no parser to ask.) */',
  'const args = process.argv.slice(2);',
  '/* kosmos#9764: a sandboxed board\'s data root rides as field 8, because a task',
  '   carries no environment and the supervisor would otherwise freeze the REAL',
  '   store root. Set before anything loads, and before a world (whose roots are',
  '   under it). Absent on a real install\'s line. */',
  '/* A full path only; on Windows also one that names its drive (or a share), since',
  '   a bare \\data would resolve against whatever drive the task starts on. */',
  "const full = (v) => typeof v === 'string' && path.isAbsolute(v) && (process.platform !== 'win32' || " + WIN_FULL_PATH.toString() + ".test(v));",
  "const stop = (why) => { process.stderr.write('kosmos: ' + why + '\\n'); process.exit(3); };",
  "let roots = null, hasRoots = false;   // no file beside this shim: the product's anchor",
  "try { const raw = fs.readFileSync(path.join(__dirname, " + JSON.stringify(ROOTS_NAME) + "), 'utf8'); hasRoots = true; roots = JSON.parse(raw); }",
  "catch (e) { if (hasRoots || !(e && e.code === 'ENOENT')) stop('this agent belongs to a Kosmos with its own folders, and their names beside ' + __dirname + ' could not be read'); }",
  "if (hasRoots && (!roots || typeof roots !== 'object' || Array.isArray(roots))) stop('the folder names beside ' + __dirname + ' are not readable');",
  "for (const k of " + JSON.stringify(ROOTS_KEYS) + ") {",
  "  const v = roots ? roots[k] : undefined;",
  "  if (v === undefined) continue;",
  "  if (!full(v)) stop('this agent\\'s ' + k + ' is not a full path (' + v + ')');",
  "  process.env[k] = v;",
  '}',
  "const onLine = typeof args[7] === 'string' && args[7] !== '' && args[7] !== '-' ? args[7] : '';",
  "if (onLine) {",
  "  if (!full(onLine)) stop('this agent\\'s data folder is not a full path (' + onLine + ')');",
  "  process.env.AGENT_WORKFORCE_DATA = onLine;",
  '}',
  '/* kosmos#10803: a sandboxed board on its own port names that port as field 9, for the same reason as field 8: a task',
  '   carries no environment, and the agent\'s hooks would otherwise report to the board on the default port, which',
  '   refuses them. Absent on every other line. */',
  '// ' + BOOT_READS_PORT,
  "const portOnLine = typeof args[8] === 'string' && args[8] !== '' && args[8] !== '-' ? args[8] : '';",
  "if (portOnLine) {",
  "  if (!/^[0-9]{1,5}$/.test(portOnLine) || Number(portOnLine) < 1 || Number(portOnLine) > 65535) stop('this agent\\'s board port is not a port (' + portOnLine + ')');",
  "  process.env.KOSMOS_PORT = portOnLine;",
  '}',
  "const argvAt = path.join(engine, 'win32argv.js');",
  "const worldsAt = path.join(engine, 'worlds.js');",
  "const namedWorld = typeof args[6] === 'string' && args[6] !== '' && args[6] !== '-';",
  'if (namedWorld && !(fs.existsSync(argvAt) && fs.existsSync(worldsAt))) {',
  "  process.stderr.write('kosmos: this agent belongs to Kosmos ' + JSON.stringify(args[6]) + ', and the app it points at is too old to run it there (' + engine + ')\\n');",
  '  process.exit(3);',
  '}',
  'if (namedWorld) {',
  '  const world = require(argvAt).specFromArgv(args).world;',
  '  process.env[' + JSON.stringify(launchidentity.WORLD_ENV_VAR) + '] = world;',
  '  try { require(worldsAt).applyAgentWorldEnv(process.env); }',
  "  catch (e) { process.stderr.write('kosmos: this agent could not enter its Kosmos ' + JSON.stringify(world) + ' (' + ((e && e.message) || e) + ')\\n'); process.exit(3); }",
  '}',
  'require(entry).main(args);',
  '',
].join('\n');

const DEFAULT_BOARD_PORT = 16180;
/**
 * kosmos#10803: the port a board serves when it is not the default one, as a string of digits, else ''. Read exactly as
 * server.js reads it (`Number(process.env.PORT || 16180)`), so a PORT the server accepts (`+8080`, `1e4`) is the port
 * named here too. Absent means the default, as for the Mac's plist (#577). PORT=0 (a port the system picks) is not
 * known here, so it names none; win32job refuses such a sandbox's agents rather than start them half-connected.
 */
function ownBoardPort(env) {
  const n = Number((env && env.PORT) || DEFAULT_BOARD_PORT);
  return Number.isInteger(n) && n >= 1 && n <= 65535 && n !== DEFAULT_BOARD_PORT ? String(n) : '';
}

/**
 * kosmos#11106: write a small anchor file only when its bytes would change. A launch that hands off to the installed
 * copy runs ensureAnchored again with the same engine, and rewriting the same bytes still gave the file a new time,
 * so "did anything change?" could not be read off the files, and each rewrite was one more write a crash could tear.
 * The read is the whole file (these are a path, a small JSON and the shim). Anything unreadable, or any difference
 * at all, is written as before. True when it wrote.
 */
function writeAtomicIfChanged(at, body) {
  let current = null;
  try { current = fs.readFileSync(at); } catch { current = null; }
  if (current && current.equals(Buffer.from(String(body), 'utf8'))) return false;
  win32swap.writeFileAtomic(at, body);
  return true;
}

/**
 * kosmos#9764: name an anchor's folders beside its shim (ROOTS_NAME) when the board has its own data folder (a sandbox,
 * or a person's chosen AGENT_WORKFORCE_DATA), and take a stale file away when it has not, so an anchor without one
 * never sends an agent to another folder. Throws when a
 * sandbox's file cannot be written. On the product's path a failed removal is only a failure when the file is still
 * there afterwards (review 6: a shim reading it at logon must not fail a real install's create).
 */
function writeRootsAt(dir, env) {
  const pre = worlds.preWorldEnv(env || {});
  const rootsAt = path.join(dir, ROOTS_NAME);
  if (pre.AGENT_WORKFORCE_DATA) {
    const own = {};
    for (const k of ROOTS_KEYS) if (typeof pre[k] === 'string' && pre[k]) own[k] = pre[k];
    writeAtomicIfChanged(rootsAt, JSON.stringify(own));   // kosmos#11106
    return;
  }
  try { fs.rmSync(rootsAt, { force: true, recursive: true }); }   // review 1: a folder of that name too
  catch (e) { if (fs.existsSync(rootsAt)) throw e; }
}

/**
 * kosmos#9764: a board keeps its OWN anchor's roots file right at start, so tasks registered before the file existed
 * (no argument eight) reach the right folders at their next logon without waiting for a create.
 * - A board with its own data folder (a sandbox, or a person's chosen folder) writes the file beside a shim that is
 *   already there, and replaces that shim when it predates the file (review 7: an old shim never reads it). A shim
 *   that already knows the file is left alone, so an older build never rewrites a newer build's shim.
 * - A board without one removes a file left beside its shim (review 7: a person who stopped setting the folder).
 * Nothing is done for an anchor with no shim. Never throws: { done: 'wrote'|'removed'|'nothing' } or { done: 'failed', because }.
 * ('wrote' since kosmos#11106 also covers a roots file that was already current and so was left as it is. The
 * shim replacement below is still written every time it runs: it runs only for a shim that predates the file, which
 * differs.)
 */
function refreshSandboxRoots(opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const platform = o.platform || process.platform;
  try {
    const dir = anchorDir(platform, o.home || os.homedir(), env);
    const bootAt = path.join(dir, BOOT_NAME);
    let shim;
    try { shim = String(fs.readFileSync(bootAt, 'utf8')); } catch (e) {
      if (e && e.code === 'ENOENT') return { done: 'nothing' };
      throw e;
    }
    const pre = worlds.preWorldEnv(env);
    if (!pre.AGENT_WORKFORCE_DATA) {
      /* Review 8: a HOME-only sandbox gets the person's own anchor (anchorDir builds it from the account's home), and
         such a board writes nothing there (win32board.anchorWriteRefusal); removing a person's file from it would send
         their agents back to the default store. */
      if (pre.AGENT_WORKFORCE_HOME) return { done: 'nothing' };
      if (!fs.existsSync(path.join(dir, ROOTS_NAME))) return { done: 'nothing' };
      writeRootsAt(dir, env);
      return { done: 'removed' };
    }
    writeRootsAt(dir, env);
    /* Review 8: the shim is replaced under ensureAnchored's own rules: never from the updater's folder, and never over
       an anchor whose pointer already names a newer build (#3016). */
    const engine = o.engineDir || __dirname;
    let pointed = null;
    try { pointed = String(fs.readFileSync(path.join(dir, POINTER_NAME), 'utf8')).trim() || null; } catch { pointed = null; }
    if (!shim.includes(ROOTS_NAME) && !bundleIsInUpdateWork(path.resolve(String(engine), '..', '..')) && !wouldDowngradePointer(pointed, engine)) {
      win32swap.writeFileAtomic(bootAt, BOOT_JS);
    }
    return { done: 'wrote' };
  } catch (e) {
    return { done: 'failed', because: (e && e.message) || String(e) };
  }
}

/**
 * The anchor's rule for "would copying `srcNode` over `nodeAt` change the interpreter": the sizes
 * differ, or either file cannot be read. Size alone, for the reason ensureAnchored gives (a
 * released node.exe changes size between versions, and hashing 92 MB on every agent create is not
 * worth it). engine/win32update.js's runtimeChanged starts from this same rule and adds a sha-256
 * only for the equal-size case, so the two can disagree only in the direction of the updater
 * swapping in an interpreter the anchor would have kept.
 */
function interpreterSizeDiffers(srcNode, nodeAt) {
  try { return fs.statSync(nodeAt).size !== fs.statSync(srcNode).size; } catch { return true; }
}

/**
 * The bundle VERSION an engine directory belongs to, or null when it cannot be
 * read. Reuses win32handoff.buildIdentity -- the ONE derivation of "which build a
 * bundle is", already the basis of the #570 hand-off's comparison -- and keeps
 * only the version half (buildIdentity appends `+<sha>` when a manifest is present;
 * ordering is by version, shas are unordered). buildIdentity takes the APP dir, and
 * an engine dir is `<root>/app/engine`, so its parent is that app dir.
 *
 * Required lazily: this is reached only on a win32 re-anchor, and win32handoff
 * requires win32board only inside its own functions, so there is no load cycle.
 */
function bundleVersionForEngineDir(engineDir) {
  if (!engineDir) return null;
  let identity = null;
  try { identity = require('./win32handoff').buildIdentity(path.join(engineDir, '..')); } catch { identity = null; }
  return identity ? String(identity).split('+')[0] : null;
}

/**
 * 🛑 #3016: WOULD REPOINTING THE FLEET TO `launchedEngineDir` BE A DOWNGRADE? The
 * `engine-path` pointer is the ONE indirection every Scheduled Task reads at logon
 * and every agent supervisor reads at start, so rewriting it to an OLDER engine
 * silently downgrades the whole running fleet. That is exactly what double-clicking
 * an old, unpacked `Kosmos.exe` does: its boot runs
 * `win32board.ensureInstalled -> install -> ensureAnchored`, which lands here.
 * Josh's rule (windows-updater-decisions #6): "Never downgrade. Opening an older
 * `Kosmos.exe` must not take over the fleet. Hand off to, or update to, the newest
 * copy instead." The caller turns a `true` here into a no-op that keeps the newer
 * anchor and hands the person to it (win32board.install, win32handoff).
 *
 * 🔑 ONE COMPARISON, REUSED: ordering is `update.newer` (real numeric x.y.z; an
 * unknown version on either side is never newer), not a string compare. Required
 * lazily -- update.js requires none of the win32* modules, so there is no cycle,
 * and the cost lands only on a win32 re-anchor.
 *
 * ⚠️ SAME VERSION IS NOT A DOWNGRADE, and neither is the same install repairing
 * itself. Two Windows zips cut from main between version bumps share a version but
 * differ by sha, and git shas are unordered, so only a STRICTLY older version is
 * refused -- a same-version reinstall/repair and a first install (no current
 * pointer) both proceed. An unreadable version fails OPEN to today's behaviour,
 * matching newer()'s unknown => false.
 */
function wouldDowngradePointer(currentEngineDir, launchedEngineDir) {
  if (!currentEngineDir) return false;
  const same = path.resolve(currentEngineDir).toLowerCase() === path.resolve(String(launchedEngineDir || '')).toLowerCase();
  if (same) return false;
  let newerFn = null;
  try { newerFn = require('./update').newer; } catch { newerFn = null; }
  if (typeof newerFn !== 'function') return false;
  return newerFn(bundleVersionForEngineDir(currentEngineDir), bundleVersionForEngineDir(launchedEngineDir));
}

/**
 * Put the anchor in place, and answer with the paths a task should be built from.
 *
 * Returns { ok, node, boot, dir, pointer } or { ok:false, because } -- never
 * throws, so a caller can refuse a job with a sentence instead of unwinding.
 *
 * 🛑 #3016: when the pointer already names a NEWER build, this repoints NOTHING --
 * not the pointer, not node.exe, not the shims -- and returns `{ ok:true,
 * downgrade:true, keptEngine }`. Those shims on disk were written by the newer
 * build; the older build's constants must not clobber them. The paths returned are
 * still the anchor's real ones, so a caller that only needs `dir`/`node`/`boot`
 * keeps working, while the fleet stays on the newer engine.
 */
function ensureAnchored(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const home = o.home || os.homedir();
  const env = o.env || process.env;
  const srcNode = o.node || process.execPath;
  const engineDir = o.engineDir || __dirname;
  /* The clock side files are stamped and aged by. `o.now` is injectable so a
     test can age them without sleeping: it sets where the clock starts, and it
     still advances in real time from there. */
  const startedAt = Date.now();
  const clock = () => (typeof o.now === 'number' ? o.now : startedAt) + (Date.now() - startedAt);

  let dir;
  try {
    dir = anchorDir(platform, home, env);
  } catch (e) {
    return { ok: false, because: 'we could not work out where to keep the startup files (' + (e && e.message) + ')' };
  }

  const nodeAt = path.join(dir, NODE_NAME);
  const pointerAt = path.join(dir, POINTER_NAME);
  const bootAt = path.join(dir, BOOT_NAME);

  /* 🛑 NEVER ANCHOR THE FLEET INTO THE UPDATER'S FOLDER (bundleIsInUpdateWork). A board or agent
     install running from `.kosmos-update\previous-<from>` leaves the interpreter, the pointer and the
     shim exactly as they are: the task it registers still runs the anchored node and shim, and the
     pointer stays where the update's recovery put it. */
  if (bundleIsInUpdateWork(path.resolve(String(engineDir), '..', '..'))) {
    /* Left untouched only while the pointer still names an app a registered task can start. */
    let current = '';
    try { current = String(fs.readFileSync(pointerAt, 'utf8')).trim(); } catch { current = ''; }
    if (!current || !fs.existsSync(path.join(current, '..', 'server.js'))) {
      return { ok: false, because: `this app runs from inside the updater's folder (${engineDir}), and the engine pointer names no app (${current || 'none'}), so a job registered now could not start. Try again once Kosmos has put its update back` };
    }
    return { ok: true, node: nodeAt, boot: bootAt, dir, pointer: pointerAt,
      untouched: `this app runs from inside the updater's folder (${engineDir}), so the startup files were left as they are` };
  }

  /* 🛑 #3016: refuse an OLDER build re-pointing the fleet. Read the pointer that is
     already there and, if it names a strictly-newer engine, repoint NOTHING -- no
     pointer write, no node copy, no shim rewrite -- so a double-clicked older
     Kosmos.exe cannot silently downgrade the running fleet. See
     wouldDowngradePointer; the caller hands the person to the newer copy instead. */
  let currentPointerEngine = null;
  try { currentPointerEngine = String(fs.readFileSync(pointerAt, 'utf8')).trim() || null; } catch { currentPointerEngine = null; }
  if (wouldDowngradePointer(currentPointerEngine, engineDir)) {
    return { ok: true, downgrade: true, keptEngine: currentPointerEngine, node: nodeAt, boot: bootAt, dir, pointer: pointerAt };
  }

  try {
    fs.mkdirSync(dir, { recursive: true });

    /* 🔑 COPY ONLY WHEN IT WOULD DIFFER. This runs on every job install and the
       file is 92 MB; re-copying each time would make creating an agent feel
       broken. Size is the cheap discriminator and it is sufficient here: the
       source is a released node.exe, so a version change moves the size. An equal
       size over a corrupt copy is a case this does not detect, and the remedy is
       deleting the anchored node.exe once the fleet is stopped (Windows refuses
       while it runs) -- noted rather than defended against by hashing 92 MB on
       every create.

       ⚠️ AND NEVER WHEN THE SOURCE IS ALREADY THE ANCHOR. A supervisor started by
       the task runs the anchored node, so `process.execPath` IS `nodeAt` --
       copying a file onto itself truncates it, which would destroy the fleet's
       interpreter from inside the process running on it. Compared
       case-insensitively because Windows paths are. */
    if (path.resolve(srcNode).toLowerCase() !== path.resolve(nodeAt).toLowerCase()) {
      if (interpreterSizeDiffers(srcNode, nodeAt)) win32swap.replaceInterpreter(srcNode, nodeAt, clock);
    }
    win32swap.retireLeftoverInterpreters(nodeAt, clock);

    /* The pointer and the shim are small and are rewritten whenever they would differ: this is how an app that
       moved takes effect, and it is the cheap half. kosmos#11106: when they would not differ (a hand-off to the
       installed copy, or a second create), they are left as they are, with their old times.
       🛑 THE POINTER IS REPLACED ATOMICALLY. Every boot shim reads it at logon,
       and a plain write truncates it first: a crash in between left it empty,
       and the board and every agent then exited 3 at the next logon. A reader
       now sees the old engine or the new one, complete. */
    /* kosmos#9764: BEFORE the shim (review 5): a new shim that ran in between with no file would take the anchor for
       the product's. */
    writeRootsAt(dir, env);
    writeAtomicIfChanged(pointerAt, String(engineDir));
    /* The shim too: every agent's task runs it at logon, and a torn one is a
       syntax error there, which stops every agent exactly as a torn pointer does. */
    writeAtomicIfChanged(bootAt, BOOT_JS);
  } catch (e) {
    return { ok: false, because: 'we could not set up the files an agent needs to start at login (' + (e && e.message) + ')' };
  }

  return { ok: true, node: nodeAt, boot: bootAt, dir, pointer: pointerAt };
}

/** Where the anchor thinks the engine is, or null. Read for diagnosis. */
function readPointer(platform, home, env) {
  try {
    const at = path.join(anchorDir(platform, home, env), POINTER_NAME);
    const v = String(fs.readFileSync(at, 'utf8')).trim();
    return v || null;
  } catch { return null; }
}

module.exports = {
  APP, NODE_NAME, POINTER_NAME, BOOT_NAME, ROOTS_NAME, ROOTS_KEYS, WIN_FULL_PATH, refreshSandboxRoots /* kosmos#9764 */, ownBoardPort, BOOT_READS_PORT /* kosmos#10803 */, BOOT_JS, STAGED_INFIX, RETIRED_INFIX,
  RETIRED_SWEEP_MIN_AGE_MS, UPDATE_JOURNAL_NAME, UPDATE_HELD_NAME, UPDATE_STATUS_NAME, UPDATE_WORK_DIRNAME, bundleIsInUpdateWork,
  anchorDir, ensureAnchored, readPointer, interpreterSizeDiffers,
};
