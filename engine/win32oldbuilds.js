'use strict';
/**
 * kosmos#5960: old Windows builds pile up, and the previous one could never be removed ("Permission denied" at every
 * update). An update keeps the build it replaced as ROOT\.kosmos-update\previous-<from> (the rollback copy) and H9
 * (win32apply.finishUpdated) removed every older previous-* with one rmSync. While a program still runs from inside one
 * (a process started under that build that has not restarted), that rmSync fails EPERM, may first empty part of the
 * folder, and is never tried again.
 *
 * WHAT THIS MAY NEVER DELETE (each is an arm in engine/win32oldbuilds-5960.test.js):
 *   1. anything outside ROOT\.kosmos-update (H9 also passes every path through the update's writeGuard);
 *   2. anything reached through a link: a junction or symlink is neither followed nor removed;
 *   3. the rollback copy (`keep`: the build keptPreviousBuild offers, or H9's previous-<from>);
 *   4. a folder something still runs from: Kosmos never kills a process to free one, it names the holder and waits;
 *   5. anything while an update is unfinished (the caller's check: H9 runs inside the update, the start sweep refuses);
 *   6. a folder that fails the proof below.
 *
 * HOW A FOLDER IS PROVED AN OLD BUILD OF OURS (oldBuildOf, all of it):
 *   - a direct child of ROOT\.kosmos-update named exactly previous-<x.y.z>;
 *   - a real directory (lstat, and its real path is its path);
 *   - app\package.json names "agent-workforce" at that same x.y.z, strictly older than the build in ROOT;
 *   - nothing in it beyond the update's own entries (win32update.ENTRIES) and the node.exe safety copy.
 *
 * NEVER EMPTIED UNDER A RUNNING PROGRAM: what runs from a proved folder is asked first (holdersOf), and it is left whole
 * when anything does or that cannot be told. Only then is it renamed to removing-<name>-<ms> (a refused rename, an open
 * handle, also leaves it whole) and the renamed folder removed. A removing-* left behind is never offered as a rollback
 * (keptPreviousBuild reads previous-* only), and the next sweep clears it. (The rename alone is NOT a check: on Windows it
 * succeeds while a program runs from inside, measured; see removeOldBuild.)
 */
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
/* Nothing is required lazily: H9 runs this inside the update helper, where no require may run after H1 (win32apply). */

const PACKAGE_NAME = 'agent-workforce';
const NAME_RE = /^previous-(\d+\.\d+\.\d+)$/;
const REMOVING_PREFIX = 'removing-';
const REMOVING_RE = /^removing-previous-\d+\.\d+\.\d+-\d+$/;
const HOLDERS_TIMEOUT_MS = 10000;

function samePath(a, b) {
  const x = path.resolve(a);
  const y = path.resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
/* a.b.c strictly newer than x.y.z. */
function newer(a, b) {
  const p = String(a).split('.').map(Number); const q = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if (p[i] !== q[i]) return p[i] > q[i]; }
  return false;
}
/* A real directory, never a link: lstat says directory, and its real path is its PARENT's real path plus its own name
   (the folder itself is not a link or junction; a parent that is one, like /var on a Mac or an 8.3 name on Windows, is
   not this folder's business). */
function realDir(dir) {
  let st;
  try { st = fs.lstatSync(dir); } catch { return false; }
  if (!st.isDirectory() || st.isSymbolicLink()) return false;
  try { return samePath(fs.realpathSync.native(dir), path.join(fs.realpathSync.native(path.dirname(dir)), path.basename(dir))); } catch { return false; }
}

/**
 * Whether `name` in `work` is an old build of ours: { ok: true, dir, version } or { ok: false, because }. Read-only.
 * `installed` is the version in ROOT\app (a folder not strictly older is never ours to remove).
 */
function oldBuildOf(work, name, installed, allowedEntries) {
  const m = NAME_RE.exec(String(name));
  if (!m) return { ok: false, because: 'its name is not previous-<version>' };
  const dir = path.join(work, name);
  if (!realDir(dir)) return { ok: false, because: 'it is not a plain folder (a link, or gone)' };
  const pkg = readJson(path.join(dir, 'app', 'package.json'));
  if (!pkg || pkg.name !== PACKAGE_NAME || pkg.version !== m[1]) return { ok: false, because: 'its app does not say it is Kosmos ' + m[1] };
  if (typeof installed !== 'string' || !newer(installed, m[1])) return { ok: false, because: 'it is not older than the build in use' };
  /* The update's own entries come from the caller (win32update.ENTRIES and the node.exe safety copy): no list, nothing is ours. */
  const inside = contentsRefusal(dir, allowedEntries);
  if (inside) return { ok: false, because: inside };
  return { ok: true, dir, version: m[1] };
}

/* Why the top level of `dir` is not a build's, or null: anything but the update's own entries, or any entry that is a
   link or junction (review 1: a junction for runtime or app inside a proved folder must not be followed). */
function contentsRefusal(dir, allowedEntries) {
  if (!Array.isArray(allowedEntries) || !allowedEntries.length) return 'Kosmos was not told which entries a build holds';
  const allowed = new Set(allowedEntries.map((e) => String(e).toLowerCase()));
  let names;
  try { names = fs.readdirSync(dir); } catch { return 'it could not be read'; }
  if (names.some((n) => !allowed.has(n.toLowerCase()))) return 'it holds something an update never puts there';
  for (const n of names) {
    let st;
    try { st = fs.lstatSync(path.join(dir, n)); } catch { return 'it could not be read'; }
    if (st.isSymbolicLink()) return 'it holds a link';
  }
  return null;
}

/* What runs from inside `dir`: [{ name, pid }] (never a command line: it can carry a token), or null when the lookup
   could not run. One bounded PowerShell CIM query on Windows; elsewhere nothing runs a Windows build ([]), and the
   sweep never runs there outside a test. */
function holdersOf(dir) {
  if (process.platform !== 'win32') return [];
  const lit = String(dir).replace(/'/g, "''");
  const script = "$d = '" + lit + "\\'; Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { \"$($_.ProcessId) $($_.Name)\" }";
  try {
    const out = childProcess.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: HOLDERS_TIMEOUT_MS, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return String(out).split(/\r?\n/).map((l) => /^(\d+) (.+)$/.exec(l.trim())).filter(Boolean).map((x) => ({ pid: Number(x[1]), name: x[2] }));
  } catch { return null; }
}

/**
 * Remove one proved old build: ask what runs from it, then rename it aside, then remove the renamed folder.
 * { removed: true }, or { removed: false, held: true, holders, because } (left whole: a program runs from it, Kosmos
 * could not see whether one does, or the rename was refused), or { removed: false, gone: true } (another clean-up moved
 * it), or { removed: false, leftover: <renamed dir>, because } (renamed, then not wholly removed: the next sweep clears it).
 * o: { guard(path) -> path, holders(dir), now(), rename, rm } (seams; guard defaults to identity).
 *
 * MEASURED on a hosted Windows runner (run 46773920182): with a node.exe running from inside the folder, the folder's
 * RENAME SUCCEEDS on Windows and the removal then fails EPERM part way, emptying files out from under the running
 * program. So the rename is not the check: what runs from the folder is asked FIRST, and the folder is left whole when
 * anything does, or when that cannot be told. The rename still catches what the lookup cannot see (an open handle).
 */
function removeOldBuild(dir, o = {}) {
  const guard = o.guard || ((p) => p);
  const aside = path.join(path.dirname(dir), REMOVING_PREFIX + path.basename(dir) + '-' + (o.now ? o.now() : Date.now()));
  /* The guard is asked first, outside the tries: a path the update does not own is a refusal that propagates (as in
     H9's other removals), never read as a folder in use. */
  const from = guard(dir); const to = guard(aside);
  const running = (o.holders || holdersOf)(dir);
  if (running === null) return { removed: false, held: true, holders: null, because: 'could not check' };
  if (running.length) return { removed: false, held: true, holders: running, because: 'running' };
  try { (o.rename || fs.renameSync)(from, to); } catch (e) {
    /* Review 1: gone already (another sweep moved it: the helper's H9 and a board's start sweep can meet) is not "in use". */
    if (e && e.code === 'ENOENT') return { removed: false, gone: true, because: 'ENOENT' };
    return { removed: false, held: true, holders: [], because: (e && e.code) || 'unknown' };
  }
  try { (o.rm || fs.rmSync)(to, { recursive: true, force: true }); } catch (e) {
    return { removed: false, leftover: aside, because: (e && e.code) || 'unknown' };
  }
  return { removed: true };
}

function describe(r) {
  if (r.held) {
    const who = Array.isArray(r.holders) && r.holders.length ? 'still in use by ' + r.holders.map((h) => h.name + ' (pid ' + h.pid + ')').join(', ')
      : r.holders === null ? 'because Kosmos could not check what runs from it' : 'in use by something that is not a running program (an open file)';
    return 'left whole, ' + who + ' (' + r.because + '); tried again at the next start';
  }
  if (r.gone) return 'already gone (another clean-up took it)';
  if (r.leftover) return 'set aside but not wholly removed (' + r.because + '); the next start removes the rest';
  return 'removed';
}

/**
 * Sweep ROOT\.kosmos-update: every proved old build except `keep` is removed (rename first), and every removing-*
 * left by an earlier sweep is cleared. Returns { removed: [names], held: [{ name, holders }], left: [{ name, because }] }.
 * o: { keep (a dir never touched), installed (ROOT's version), allowed (the entries a build holds), log(line), guard,
 *      before(name) (run before each removal; a throw stops the sweep), holders, now, rename, rm }.
 */
function sweep(work, o = {}) {
  const log = typeof o.log === 'function' ? o.log : () => {};
  const out = { removed: [], held: [], left: [] };
  /* Review 1: the update's folder itself must be a plain folder (a junction there would aim every removal elsewhere). */
  if (!realDir(work)) { if (fs.existsSync(work)) log('old builds: left alone (the update folder is not a plain folder)'); return out; }
  let names = [];
  try { names = fs.readdirSync(work); } catch { return out; }
  for (const name of names) {
    const dir = path.join(work, name);
    if (REMOVING_RE.test(name)) {
      /* Review 1: a set-aside folder is proved too: plain, and holding only a build's entries (it may be part-emptied). */
      const why = !realDir(dir) ? 'not a plain folder' : contentsRefusal(dir, o.allowed);
      if (why) { out.left.push({ name, because: why }); log(`old build ${name}: left (${why})`); continue; }
      if (typeof o.before === 'function') o.before(name);   // review 1: the caller's check before each removal
      const target = (o.guard || ((p) => p))(dir);   // outside the try, as in removeOldBuild
      try { (o.rm || fs.rmSync)(target, { recursive: true, force: true }); out.removed.push(name); log(`old build ${name}: removed (left by an earlier sweep)`); }
      catch (e) { out.left.push({ name, because: (e && e.code) || 'unknown' }); log(`old build ${name}: still not removable (${(e && e.code) || 'unknown'})`); }
      continue;
    }
    if (!name.startsWith('previous-')) continue;
    if (o.keep && samePath(dir, o.keep)) continue;   // the rollback copy
    const proof = oldBuildOf(work, name, o.installed, o.allowed);
    if (!proof.ok) { out.left.push({ name, because: proof.because }); log(`old build ${name}: left (${proof.because})`); continue; }
    /* Review 1: the caller's check before each removal (H9: that this update still owns the install), as each removal had. */
    if (typeof o.before === 'function') o.before(name);
    const r = removeOldBuild(dir, o);
    log(`old build ${name}: ${describe(r)}`);
    if (r.removed || r.gone) { if (r.removed) out.removed.push(name); }
    else if (r.held) out.held.push({ name, holders: r.holders });
    else out.left.push({ name, because: r.because });
  }
  return out;
}

module.exports = { oldBuildOf, removeOldBuild, sweep, holdersOf, describe, PACKAGE_NAME, NAME_RE, REMOVING_RE, REMOVING_PREFIX };
