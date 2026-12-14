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
 *   4. a folder something still runs from: Kosmos never kills a process to free one, it names the held file and waits;
 *   5. anything an update or rollback still needs. H9 runs inside the update and asks ownership before each removal. The
 *      start sweep refuses to START during one; once started (review 4) it is safe against one that begins later because
 *      (a) it reads the folder list ONCE, so nothing an update creates afterwards (previous-<from>, staged) is on it,
 *      (b) it may remove only builds strictly OLDER than the version installed when it started, never the rollback copy
 *      as it stood then, and (c) a rollback that claims one of those builds renames it, and one rename wins atomically
 *      (the loser gets ENOENT). A change that re-lists the folder mid-sweep or re-reads the installed version breaks this;
 *   6. a folder that fails the proof below.
 *
 * HOW A FOLDER IS PROVED AN OLD BUILD OF OURS (oldBuildOf, all of it):
 *   - a direct child of ROOT\.kosmos-update named exactly previous-<x.y.z>;
 *   - a real directory (lstat, and its real path is its path);
 *   - app\package.json names "agent-workforce" at that same x.y.z, strictly older than the build in ROOT; OR (a build an
 *     earlier update emptied part of, as found on a real machine 12-01) app\package.json is GONE (ENOENT) while app is
 *     still a real folder, and the name's x.y.z is strictly older than the build in ROOT;
 *   - nothing in it beyond the update's own entries (win32update.ENTRIES) and the node.exe safety copy (the TOP LEVEL is
 *     checked by name; what is inside those entries is not, for a whole build or a partly removed one).
 *
 * NEVER EMPTIED UNDER A RUNNING PROGRAM: before anything moves, every program image in the folder (.exe, .dll, .node) is
 * opened for writing (heldFile). Windows refuses that for an image a running process has mapped, WHATEVER PATH IT WAS
 * STARTED FROM and whoever runs it, so a build whose node.exe still runs is found even after an update moved its folder
 * into previous-* (review 2's BLOCKER: a process lookup by launch path cannot see that, since the path it was started
 * under is ROOT\runtime). Any refusal, or a file that cannot be told (read-only, unreadable), leaves the folder whole.
 * Only then is it renamed to removing-<name>-<ms> (a refused rename, an open handle, also leaves it whole) and the renamed
 * folder removed. A removing-* is held to the same probe, is never offered as a rollback (keptPreviousBuild reads
 * previous-* only), and the next sweep clears it. (The rename alone is NOT a check: on Windows it succeeds while a
 * program runs from inside, measured on a hosted runner; see removeOldBuild.)
 */
const fs = require('node:fs');
const path = require('node:path');
/* Nothing is required lazily: H9 runs this inside the update helper, where no require may run after H1 (win32apply). */

const PACKAGE_NAME = 'agent-workforce';
const NAME_RE = /^previous-(\d+\.\d+\.\d+)$/;
const REMOVING_PREFIX = 'removing-';
const REMOVING_RE = /^removing-previous-\d+\.\d+\.\d+-\d+$/;
const RESULT_PREFIX = 'old builds result: ';   // --sweep's last line (update.removeOldBuilds reads it)
/* The files whose image a running program maps (and so holds against writing on Windows). */
const IMAGE_RE = /\.(exe|dll|node)$/i;

function samePath(a, b) {
  const x = path.resolve(a);
  const y = path.resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}
function sameReal(a, b) { try { return samePath(fs.realpathSync.native(a), fs.realpathSync.native(b)); } catch { return false; } }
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
 * `o.sameVersion` (kosmos#11076) asks instead for a copy of exactly `installed`: the previous-<current> a first rollback
 * leaves behind (update, rollback, update), which a second rollback needs the name of. Every other proof is the same.
 */
function oldBuildOf(work, name, installed, allowedEntries, o = {}) {
  const m = NAME_RE.exec(String(name));
  if (!m) return { ok: false, because: 'its name is not previous-<version>' };
  const dir = path.join(work, name);
  if (!realDir(dir)) return { ok: false, because: 'it is not a plain folder (a link, or gone)' };
  const pkgFile = path.join(dir, 'app', 'package.json');
  /* PARTLY REMOVED (Homer's PC, 12-01: previous-0.8.33 with no app\package.json, 89 MB, two updates on): the old H9's
     rmSync emptied part of a build and stopped. Its package.json is GONE, not different: lstat says ENOENT. Everything
     else below is still asked. A package.json that is there and names anything else is refused, as before; one that
     cannot be read is refused too. keptPreviousBuild never offers such a folder (it reads that same file). */
  let partial = false;
  try { fs.lstatSync(pkgFile); } catch (e) { if (e && e.code === 'ENOENT') partial = true; else return { ok: false, because: 'its app could not be read' }; }
  /* Review: "partly removed" needs what Homer's folder had, an `app` that is a REAL FOLDER, with only its package.json
     gone. An empty previous-*, one with no app, or one whose app is a file (Windows answers ENOENT through a file, the
     Mac ENOTDIR) is not shown to be a build of ours, and is left. */
  if (partial) {
    let st = null;
    try { st = fs.lstatSync(path.join(dir, 'app')); } catch { st = null; }
    if (!st || !st.isDirectory() || st.isSymbolicLink()) return { ok: false, because: 'it has no app folder, so it cannot be told to be a build of Kosmos' };
  }
  if (!partial) {
    const pkg = readJson(pkgFile);
    if (!pkg || pkg.name !== PACKAGE_NAME || pkg.version !== m[1]) return { ok: false, because: 'its app does not say it is Kosmos ' + m[1] };
  }
  if (o.sameVersion) {
    if (typeof installed !== 'string' || m[1] !== installed) return { ok: false, because: 'it is not a copy of the build in use' };
  } else if (typeof installed !== 'string' || !newer(installed, m[1])) return { ok: false, because: 'it is not older than the build in use' };
  /* The update's own entries come from the caller (win32update.ENTRIES and the node.exe safety copy): no list, nothing is ours. */
  const inside = contentsRefusal(dir, allowedEntries);
  if (inside) return { ok: false, because: inside };
  /* A partly removed build's `app`, when it is still there, must be a plain folder too (contentsRefusal refuses a link). */
  return partial ? { ok: true, dir, version: m[1], partial: true } : { ok: true, dir, version: m[1] };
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

/* The first program image in `dir` (relative path) that a running program holds, or that cannot be told, or null when
   none is. Each .exe, .dll and .node under it is opened for writing and closed again (nothing is written): Windows
   refuses that for a mapped image, whatever path the process was started from. A read-only image is taken as held (its
   writing would be refused anyway, so it cannot be told apart). Links are never followed. Off Windows nothing maps a
   Windows build, and the probe answers null; the sweep runs there only in tests. */
function heldFile(dir, platform = process.platform) {
  if (platform !== 'win32') return null;
  const walk = (d, rel) => {
    let names;
    try { names = fs.readdirSync(d); } catch { return rel || '.'; }
    for (const n of names) {
      const full = path.join(d, n);
      const r = rel ? rel + '\\' + n : n;
      let st;
      try { st = fs.lstatSync(full); } catch (e) { if (e && e.code === 'ENOENT') continue; return r; }
      if (st.isSymbolicLink()) return r;   // never followed; the proof refuses links, so this is only belt and braces
      if (st.isDirectory()) { const h = walk(full, r); if (h) return h; continue; }
      if (!IMAGE_RE.test(n)) continue;
      let fd = null;
      try { fd = fs.openSync(full, 'r+'); } catch (e) { if (e && e.code === 'ENOENT') continue; return r; }
      finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* closed */ } } }
    }
    return null;
  };
  return walk(dir, '');
}

/**
 * Remove one proved old build: probe its program images, then rename it aside, then remove the renamed folder.
 * { removed: true }, or { removed: false, held: true, file, because } (left whole: `file` is held or cannot be told, or
 * the rename was refused), or { removed: false, gone: true } (another clean-up moved it), or
 * { removed: false, leftover: <renamed dir>, because } (renamed, then not wholly removed: the next sweep clears it).
 * o: { guard(path) -> path, held(dir), now(), rename, rm } (seams; guard defaults to identity, held to heldFile).
 *
 * MEASURED on a hosted Windows runner (run 46773920182): with a node.exe running from inside the folder, the folder's
 * RENAME SUCCEEDS on Windows and the removal then fails EPERM part way, emptying files out from under the running
 * program. So the rename is not the check: the images are probed FIRST. The rename still catches an open handle on a
 * file that is not an image.
 */
function removeOldBuild(dir, o = {}) {
  const guard = o.guard || ((p) => p);
  const aside = path.join(path.dirname(dir), REMOVING_PREFIX + path.basename(dir) + '-' + (o.now ? o.now() : Date.now()));
  /* The guard is asked first, outside the tries: a path the update does not own is a refusal that propagates (as in
     H9's other removals), never read as a folder in use. */
  const from = guard(dir); const to = guard(aside);
  const file = (o.held || heldFile)(dir);
  if (file) return { removed: false, held: true, file, because: 'in use' };
  try { (o.rename || fs.renameSync)(from, to); } catch (e) {
    /* Review 1: gone already (another sweep moved it: the helper's H9 and a board's start sweep can meet) is not "in use". */
    if (e && e.code === 'ENOENT') return { removed: false, gone: true, because: 'ENOENT' };
    return { removed: false, held: true, file: null, because: (e && e.code) || 'unknown' };
  }
  try { (o.rm || fs.rmSync)(to, { recursive: true, force: true }); } catch (e) {
    return { removed: false, leftover: aside, because: (e && e.code) || 'unknown' };
  }
  return { removed: true };
}

function describe(r) {
  if (r.held) {
    const what = r.file ? r.file + ' is in use, or Kosmos could not tell (a program from that build may still be running)'
      : 'a file in it is open (' + r.because + ')';
    return 'left whole: ' + what + '; tried again at the next start';
  }
  if (r.gone) return 'already gone (another clean-up took it)';
  if (r.leftover) return 'set aside but not wholly removed (' + r.because + '); the next start removes the rest';
  return 'removed';
}

/**
 * Sweep ROOT\.kosmos-update: every proved old build except `keep` is removed (rename first), and every removing-*
 * left by an earlier sweep is cleared. Returns { removed: [names], held: [{ name, file }], left: [{ name, because }] }.
 * o: { keep (a dir never touched), installed (ROOT's version), allowed (the entries a build holds), log(line), guard,
 *      before(name) (run before each removal; a throw stops the sweep), held, now, rename, rm,
 *      only (slice 2: an array of folder names; when given, every other folder is left without a word) }.
 */
function sweep(work, o = {}) {
  const log = typeof o.log === 'function' ? o.log : () => {};
  const out = { removed: [], held: [], left: [] };
  /* Review 1: the update's folder itself must be a plain folder (a junction there would aim every removal elsewhere). */
  if (!realDir(work)) { if (fs.existsSync(work)) log('old builds: left alone (the update folder is not a plain folder)'); return out; }
  let names = [];
  try { names = fs.readdirSync(work); } catch { return out; }
  const only = Array.isArray(o.only) ? new Set(o.only.map(String)) : null;
  for (const name of names) {
    if (only && !only.has(name)) continue;
    const dir = path.join(work, name);
    if (REMOVING_RE.test(name)) {
      /* Review 1: a set-aside folder is proved too: plain, and holding only a build's entries (it may be part-emptied). */
      const why = !realDir(dir) ? 'not a plain folder' : contentsRefusal(dir, o.allowed);
      if (why) { out.left.push({ name, because: why }); log(`old build ${name}: left (${why})`); continue; }
      /* Review 2: a set-aside folder is most often one whose removal failed because something still holds it: the same
         probe, before any more of it goes. */
      const inUse = (o.held || heldFile)(dir);
      if (inUse) { out.held.push({ name, file: inUse }); log(`old build ${name}: left whole: ${inUse} is in use, or Kosmos could not tell; tried again at the next start`); continue; }
      if (typeof o.before === 'function') o.before(name);   // review 1: the caller's check before each removal
      const target = (o.guard || ((p) => p))(dir);   // outside the try, as in removeOldBuild
      try { (o.rm || fs.rmSync)(target, { recursive: true, force: true }); out.removed.push(name); log(`old build ${name}: removed (left by an earlier sweep)`); }
      catch (e) { out.left.push({ name, because: (e && e.code) || 'unknown' }); log(`old build ${name}: still not removable (${(e && e.code) || 'unknown'})`); }
      continue;
    }
    if (!name.startsWith('previous-')) continue;
    // the rollback copy, by spelling and (review 3) by real path, so a short name or a \\?\ spelling of it is still it
    if (o.keep && (samePath(dir, o.keep) || sameReal(dir, o.keep))) continue;
    const proof = oldBuildOf(work, name, o.installed, o.allowed);
    if (!proof.ok) { out.left.push({ name, because: proof.because }); log(`old build ${name}: left (${proof.because})`); continue; }
    /* Review 1: the caller's check before each removal (H9: that this update still owns the install), as each removal had. */
    if (typeof o.before === 'function') o.before(name);
    const r = removeOldBuild(dir, o);
    log(`old build ${name}: ${describe(r)}`);
    if (r.removed || r.gone) { if (r.removed) out.removed.push(name); }
    else if (r.held) out.held.push({ name, file: r.file });
    else out.left.push(r.leftover ? { name, because: r.because, aside: true } : { name, because: r.because });   // slice 2: set aside, not wholly removed
  }
  return out;
}

/* The bytes under `dir`, by lstat: a link is counted as itself and never followed. Unreadable parts count as nothing. */
function sizeOf(dir) {
  let total = 0;
  const walk = (d) => {
    let names;
    try { names = fs.readdirSync(d); } catch { return; }
    for (const n of names) {
      const full = path.join(d, n);
      let st;
      try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isDirectory() && !st.isSymbolicLink()) walk(full);
      else total += st.size;
    }
  };
  walk(dir);
  return total;
}

/**
 * Slice 2 (Settings): what old builds use, read-only. { old: { count, bytes }, rollback: { name, version, bytes } | null }.
 * `old` counts exactly what sweep (with the same keep) would try: every proved old build but the rollback copy, and every
 * removing-* that passes sweep's checks for one. `rollback` is the kept copy, and only when IT passes the proof (after a
 * rollback the kept build can be newer than the one in use; it is then nothing a press may remove). Whether something
 * still runs from a build is not asked here (that walk is the press's): a held build is counted, and the press says so.
 * o: { keep, installed, allowed } as for sweep.
 */
function measure(work, o = {}) {
  const out = { old: { count: 0, bytes: 0, partial: 0 }, rollback: null };
  if (!realDir(work)) return out;
  let names = [];
  try { names = fs.readdirSync(work); } catch { return out; }
  for (const name of names) {
    const dir = path.join(work, name);
    if (REMOVING_RE.test(name)) {
      if (realDir(dir) && !contentsRefusal(dir, o.allowed)) { out.old.count += 1; out.old.bytes += sizeOf(dir); }
      continue;
    }
    if (!name.startsWith('previous-')) continue;
    const proof = oldBuildOf(work, name, o.installed, o.allowed);
    if (!proof.ok) continue;
    if (o.keep && (samePath(dir, o.keep) || sameReal(dir, o.keep))) { out.rollback = { name, version: proof.version, bytes: sizeOf(dir) }; continue; }
    out.old.count += 1; out.old.bytes += sizeOf(dir);
    if (proof.partial) out.old.partial += 1;   // Homer's previous-0.8.33: said apart in Settings
  }
  return out;
}

module.exports = { oldBuildOf, removeOldBuild, sweep, measure, sizeOf, heldFile, describe, PACKAGE_NAME, NAME_RE, REMOVING_RE, REMOVING_PREFIX, RESULT_PREFIX };

/* Review 3: the board's start sweep runs here, in a child node process (update.sweepOldBuilds starts it), so the walk and
   the removal never hold the board's own thread. Its parameters come on stdin as JSON; its lines go to stdout. */
if (require.main === module && (process.argv[2] === '--sweep' || process.argv[2] === '--measure')) {
  const mode = process.argv[2];
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { input += d; });
  process.stdin.on('end', () => {
    let p = null;
    try { p = JSON.parse(input); } catch { p = null; }
    if (!p || typeof p.work !== 'string' || typeof p.installed !== 'string' || !Array.isArray(p.allowed)
      || (p.only !== undefined && !Array.isArray(p.only))) {
      process.stdout.write(mode === '--measure' ? 'null\n' : 'old builds: not swept (the board sent nothing usable)\n');
      return;
    }
    /* Slice 2: the measure prints ONE line of JSON, nothing else, so the board can parse it whole. */
    if (mode === '--measure') {
      let m = null;
      try { m = measure(p.work, { keep: p.keep || null, installed: p.installed, allowed: p.allowed }); } catch { m = null; }
      process.stdout.write(JSON.stringify(m) + '\n');
      return;
    }
    try {
      const out = sweep(p.work, { keep: p.keep || null, installed: p.installed, allowed: p.allowed, only: p.only,
        log: (line) => process.stdout.write(line + '\n') });
      /* Slice 2: the last line is the result, for Settings' press (update.removeOldBuilds); names only, no paths. */
      process.stdout.write(RESULT_PREFIX + JSON.stringify(out) + '\n');
    } catch (e) { process.stdout.write('old builds: the sweep stopped (' + ((e && e.code) || 'unknown') + ')\n'); }
  });
}
