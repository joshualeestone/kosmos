'use strict';
/**
 * kosmos#8142: the `@` imports in an agent's instruction files that Claude Code leaves out when the agent runs on its own.
 *
 * An agent's CLAUDE.md can pull in other files with `@path`. Claude Code loads an import that lands outside the agent's
 * folder only after the person allows it, and when nobody can be asked (every Windows agent runs headless; a Mac agent
 * after the person answered No) it leaves the file out with nothing on stdout, stderr or the stream. Kosmos never allows
 * the import for the person (#6063); it says so on the card (engine/status.js importsLeftOutOf).
 *
 * Measured on the card (12-01, Claude Code 2.1.333, `claude -p`, tools off, a real account and a throwaway HOME): the
 * folder's CLAUDE.md, CLAUDE.local.md and .claude/CLAUDE.md load, and so do imports inside the folder; an import outside
 * it (relative, `~/`, absolute, or made by an inside file) is left out. A root file that is a link to a file elsewhere
 * loads, and its imports are read from the folder it really is in, so the same inside/outside rule applies to them.
 *
 * The grammar, the depth rule, the text-file filter and the size limit are engine/startimports.js's (#5774, read from
 * Claude Code's bundle and reviewed there). This file adds only which targets lie outside the folder, compared by real
 * path, and keeps only targets that exist as files (an import naming nothing loads nothing either way).
 *
 * Read only.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const si = require('./startimports');

/** The instruction files Claude Code reads from an agent's own folder (measured: all three load). */
const ROOT_FILES = ['CLAUDE.md', 'CLAUDE.local.md', path.join('.claude', 'CLAUDE.md')];
/** At most this many left-out imports are listed; the rest are counted in `more`. */
const MAX_REPORTED = 20;

const realOf = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

/** Whether a path.relative result climbs out (`..` or `../x`); a name such as `..data` does not. */
const climbs = (rel) => rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);

/** Whether `p` is `dir` or inside it. Both are real paths. Case-blind on Mac and Windows, whose disks usually are. */
function inside(dir, p, platform) {
  const fold = platform === 'win32' || platform === 'darwin';
  return !climbs(path.relative(fold ? dir.toLowerCase() : dir, fold ? p.toLowerCase() : p));
}

/** How a left-out file is named on the card: under the home folder as `~/...`, else its full path. */
function shownAs(real, home) {
  const rel = path.relative(realOf(home) || home, real);
  return rel && !climbs(rel) ? '~/' + rel.split(path.sep).join('/') : real;
}

/**
 * The imports in an agent folder's instruction files that land outside the folder.
 *
 * @param {string} dir the agent's folder (absolute).
 * @param {{home?: string, platform?: string, maxFiles?: number}} [opts] the home folder `~/` means, the platform (tests),
 *   and how many files to read at most (startimports.MAX_FILES; a scan cut short keeps what it found).
 * @returns {{ok: true, outside: Array<{file: string, as: string, from: string}>, more: number, watched: string[],
 *   cut: boolean} | {ok: false, because: string}} `file` is the left-out file's real path, `as` how the card names it,
 *   `from` the instruction file (relative to the folder) that imports it. `watched` is every path the answer depends on.
 *   `cut` is true when the scan stopped at the file cap.
 */
function outsideImports(dir, opts) {
  const o = opts || {};
  const home = o.home || os.homedir();
  const platform = o.platform || process.platform;
  if (!dir || !path.isAbsolute(String(dir))) return { ok: false, because: 'that is not an absolute folder path' };
  const root = realOf(dir);
  if (!root) return { ok: false, because: 'that folder is not there' };
  const outside = [];
  let more = 0;
  const watched = new Set();
  const reported = new Set();
  const seen = new Set();
  const maxFiles = o.maxFiles || si.MAX_FILES;
  let read = 0;
  let queue = ROOT_FILES.map((n) => [path.join(root, n), 0]);
  for (const [f] of queue) watched.add(f);
  while (queue.length) {
    const next = [];
    for (const [f, depth] of queue) {
      const real = realOf(f);
      // A root file loads wherever it really is (measured with a link); an imported file is queued only from inside.
      if (!real || seen.has(real)) continue;
      seen.add(real);
      const text = si.readText(f);
      if (text === null) continue;
      if (++read > maxFiles) return { ok: true, outside, more, watched: [...watched], cut: true };
      // Claude Code loads files at depths 0 to 4 and never follows an import made at depth 4 (startimports.importTargets).
      if (depth + 1 >= si.MAX_DEPTH) continue;
      // Named by the path the person sees in the folder (a linked root by its own name, not its target's).
      const from = path.relative(root, depth === 0 ? f : real).split(path.sep).join('/');
      // From the folder the file REALLY is in, as Claude Code resolves it; startimports also tries the folder as given,
      // which is right for its deny list and would report a false outside here.
      for (const t of si.importsIn(text, real, home)) {
        watched.add(t);
        if (!si.isText(t) || !isFile(t)) continue;   // a non-text file is skipped wherever it is; nothing names nothing
        const tr = realOf(t);
        if (!tr) continue;
        if (inside(root, tr, platform)) { next.push([t, depth + 1]); continue; }
        if (reported.has(tr)) continue;
        reported.add(tr);
        if (outside.length >= MAX_REPORTED) { more++; continue; }
        outside.push({ file: tr, as: shownAs(tr, home), from });
      }
    }
    queue = next;
  }
  return { ok: true, outside, more, watched: [...watched], cut: false };
}

/* A card is built every few seconds, so the scan is kept until any path it depended on changes: the root files, every
   import target it resolved (inside, outside or absent), by size, mtime and real path. Keyed by folder, home and
   platform. */
const memo = new Map();
const MEMO_MAX = 500;

/** The stamp of `paths`, and the newest mtime among them (to see a change made while a scan was reading). */
function stampOf(paths) {
  const parts = [];
  let newest = 0;
  for (const p of paths) {
    try {
      const st = fs.statSync(p);
      if (st.mtimeMs > newest) newest = st.mtimeMs;
      parts.push(p + ':' + st.size + ':' + st.mtimeMs + ':' + (realOf(p) || ''));
    } catch { parts.push(p + ':-'); }
  }
  return { stamp: parts.join('|'), newest };
}

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k of Object.keys(v)) deepFreeze(v[k]); }
  return v;
}

/** outsideImports, re-scanned only when a path it depended on changed. The answer is frozen. */
function outsideImportsCached(dir, opts) {
  const o = opts || {};
  const key = [String(dir), o.home || '', o.platform || ''].join('\0');
  const hit = memo.get(key);
  if (hit && hit.stamp === stampOf(hit.watched).stamp) return hit.value;
  const started = Date.now();
  const value = deepFreeze(outsideImports(dir, opts));   // shared by every caller, so nobody may change it
  const watchList = value.ok ? value.watched : ROOT_FILES.map((n) => path.join(String(dir), n));
  const now = stampOf(watchList);
  /* A file changed while the scan read it may have been read in either state, so that answer is not kept: the next
     card scans again. 2 s of slack covers file systems whose mtimes are coarse. */
  if (now.newest >= started - 2000) { memo.delete(key); return value; }
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(key, { stamp: now.stamp, watched: watchList, value });
  return value;
}

/**
 * The card's `importsLeftOut` for an agent's folder, or null. A headless agent (every Windows agent) is never asked,
 * so it is shown unless the account records a Yes; an agent in a terminal (a Mac pane) asks there, so it is shown only
 * once the person has said No (#8039 shows the question itself). The answer is read only when something is left out.
 * Measured on a Mac (12-01, 2.1.333, headless, tools off, a throwaway HOME): with a Yes recorded the import loads, with
 * a No it is left out. The Windows runtime is the same Claude Code; its own run is Homer's (on the card).
 * ⚠️ For a folder inside a git checkout the answer cannot be read (trust.importsAnswerOf answers null there, since
 * Claude Code keeps it under the checkout's root): a headless agent's card then shows the line even after a Yes, and a
 * terminal agent's never shows it, even after a No.
 *
 * @param {string} dir the agent's folder.
 * ⚠️ A scan stopped at the file cap (`cut`) reports what it found and says nothing of the rest: an accepted gap for a
 * folder whose instruction files import more than startimports.MAX_FILES files.
 * ⚠️ A watched file changed in the last 2 s is not cached, so an agent whose instructions import a file it keeps
 * writing is scanned again on each card build while it writes (bounded by MAX_FILES and MAX_BYTES).
 *
 * @param {{headless: boolean, answerOf: () => (boolean|null|undefined), home?: string, platform?: string}} o
 *   `answerOf` returns the account's recorded answer for the folder: true Yes, false No, null none; undefined when the
 *   card can make no claim (then nothing is shown).
 * @returns {{files: Array<{as: string, from: string}>, more: number} | null}
 */
function leftOutField(dir, o) {
  const opts = o || {};
  const found = outsideImportsCached(dir, { home: opts.home, platform: opts.platform });
  if (!found.ok || !found.outside.length) return null;
  let answer = null;
  try { answer = opts.answerOf ? opts.answerOf() : null; } catch { answer = null; }
  if (answer === undefined) return null;
  if (opts.headless ? answer === true : answer !== false) return null;
  return { files: found.outside.map((f) => ({ as: f.as, from: f.from })), more: found.more };
}

module.exports = { outsideImports, outsideImportsCached, leftOutField, ROOT_FILES, MAX_REPORTED };
