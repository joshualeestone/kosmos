'use strict';
/**
 * kosmos#8142: the `@` imports in an agent's instruction files that Claude Code leaves out when the agent runs on its own.
 *
 * 🛑 WHY THIS EXISTS. An agent's CLAUDE.md can pull in other files with `@path`. Claude Code loads an import that lands
 * outside the agent's folder only after the person allows it, and run headless (as every Windows agent is, and a Mac agent
 * after the person answered No) it asks nobody and leaves the file out without a word: nothing on stdout, stderr or the
 * stream. The agent runs without part of its brief and nobody knows. Kosmos never allows the import for the person
 * (#6063), so it cannot make it load; it can say so. This reads which imports are left out; status.js puts one line on
 * the card.
 *
 * MEASURED, Claude Code 2.1.333, `claude -p` with tools OFF (12-01, on the card), both on a real account and a throwaway
 * HOME:
 *   - loaded: CLAUDE.md, CLAUDE.local.md and .claude/CLAUDE.md in the folder, and an import inside the folder, including
 *     one made by an imported file
 *   - left out, silently: `@../x.md`, an outside import made BY an inside file, `@~/.claude/x.md`, an absolute path
 *     outside the folder, and an outside import made by CLAUDE.local.md
 * ⚠️ Tools on hides it: the agent reads the outside file itself and answers as if it had been loaded. Measure with
 * `--tools ""`.
 * ⚠️ The stream's system/init event does not list loaded instruction files, so the skip cannot be read from the stream.
 *
 * 🔑 THE GRAMMAR FOLLOWED is Claude Code's documented one, not a guess at its parser: an import is `@` at the start of a
 * line or after whitespace, then a path up to the next whitespace; a relative path is read from the folder of the file
 * that holds it; `~/` is the home folder; nothing inside a fenced code block or an inline code span is an import; imports
 * are followed at most five hops deep. Only a path that names an existing FILE is reported: `@all` or `@Splinter` in
 * ordinary prose names no file, and Claude Code loads nothing for it either, so there is nothing missing to report.
 *
 * Read only. Never writes, never follows a link out of the folder as if it were inside (real paths are compared).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** The instruction files Claude Code reads from an agent's own folder (measured: all three load). */
const ROOT_FILES = ['CLAUDE.md', 'CLAUDE.local.md', path.join('.claude', 'CLAUDE.md')];
/** Claude Code follows imports at most this many hops from a root file. */
const MAX_HOPS = 5;
/** A file larger than this is not read: an instruction file is a few kilobytes, and a card read must stay cheap. */
const MAX_BYTES = 512 * 1024;
/** At most this many left-out imports are reported; the card names the first and counts the rest. */
const MAX_REPORTED = 20;

/** The `@` import paths in one file's text, in order, skipping fenced code blocks and inline code spans. */
function importsIn(text) {
  const out = [];
  let fence = null;   // the fence that opened the current block: ``` or ~~~, at least three
  for (const raw of String(text).split(/\r?\n/)) {
    const f = raw.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && raw.trim() === f[1]) fence = null;
      continue;
    }
    if (f) { fence = f[1]; continue; }
    // Inline code spans: drop every run between matching backtick strings before looking for `@`.
    const line = raw.replace(/(`+)[\s\S]*?\1/g, ' ');
    const re = /(^|\s)@(\S+)/g;
    let m;
    while ((m = re.exec(line)) !== null) out.push(m[2]);
  }
  return out;
}

/** Where an import path points, read from the folder of the file that holds it; null when it is not a path. */
function resolveImport(spec, fromDir, home) {
  if (!spec) return null;
  if (spec === '~' || spec.startsWith('~/') || spec.startsWith('~\\')) return path.join(home, spec.slice(1));
  return path.isAbsolute(spec) ? path.normalize(spec) : path.resolve(fromDir, spec);
}

/** A path's real path, or null when there is no such file (a folder is not a file to import). */
function realFile(p) {
  try {
    const real = fs.realpathSync.native(p);
    return fs.statSync(real).isFile() ? real : null;
  } catch { return null; }
}

/** Whether `p` is `dir` or inside it. Both are real paths. Case-blind where the file system usually is (Mac, Windows). */
function inside(dir, p, platform) {
  const fold = platform === 'win32' || platform === 'darwin';
  const a = fold ? dir.toLowerCase() : dir;
  const b = fold ? p.toLowerCase() : p;
  const rel = path.relative(a, b);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function readSmall(file) {
  try {
    if (fs.statSync(file).size > MAX_BYTES) return null;
    return fs.readFileSync(file, 'utf8');
  } catch { return null; }
}

/**
 * The imports in an agent folder's instruction files that land outside the folder.
 *
 * @param {string} dir the agent's folder (absolute).
 * @param {{home?: string, platform?: string}} [opts] the home folder `~/` means, and the platform (tests).
 * @returns {{ok: true, outside: Array<{file: string, from: string, as: string}>, more: number, read: string[]} | {ok: false, because: string}}
 *   `file` is the left-out file's real path, `from` the instruction file (relative to the folder) that imports it, and `as`
 *   the import exactly as written. `more` counts left-out imports past MAX_REPORTED. `read` is every inside file reached.
 */
function outsideImports(dir, opts) {
  const o = opts || {};
  const home = o.home || os.homedir();
  const platform = o.platform || process.platform;
  if (!dir || !path.isAbsolute(String(dir))) return { ok: false, because: 'that is not an absolute folder path' };
  let root;
  try { root = fs.realpathSync.native(dir); } catch { return { ok: false, because: 'that folder is not there' }; }
  const outside = [];
  let more = 0;
  const seenOut = new Set();
  const visited = new Set();
  // Breadth first from the root files, so a file reached two ways is read at its shallowest depth.
  let level = [];
  for (const name of ROOT_FILES) {
    const real = realFile(path.join(root, name));
    if (real && inside(root, real, platform) && !visited.has(real)) { visited.add(real); level.push(real); }
  }
  for (let hop = 0; hop < MAX_HOPS && level.length; hop++) {
    const next = [];
    for (const file of level) {
      const text = readSmall(file);
      if (text == null) continue;
      for (const spec of importsIn(text)) {
        const target = resolveImport(spec, path.dirname(file), home);
        const real = target && realFile(target);
        if (!real) continue;   // names no file: prose, or a file that is gone; nothing loads either way
        if (inside(root, real, platform)) {
          if (!visited.has(real)) { visited.add(real); next.push(real); }
          continue;
        }
        if (seenOut.has(real)) continue;
        seenOut.add(real);
        if (outside.length >= MAX_REPORTED) { more++; continue; }
        outside.push({ file: real, from: path.relative(root, file).split(path.sep).join('/'), as: '@' + spec });
      }
    }
    level = next;
  }
  return { ok: true, outside, more, read: [...visited] };
}

/* A card is built every few seconds; the folder's instruction files are re-read only when one of them, or an inside file
   they import, changes. Keyed by folder; the stamp is every read file's path, size and mtime. */
const memo = new Map();
const MEMO_MAX = 500;

function stampOf(files) {
  const parts = [];
  for (const f of files) {
    try { const st = fs.statSync(f); parts.push(f + ':' + st.size + ':' + st.mtimeMs); } catch { parts.push(f + ':-'); }
  }
  return parts.join('|');
}

/** outsideImports, re-read only when an instruction file changed. Same answer, same arguments. */
function outsideImportsCached(dir, opts) {
  const key = String(dir) + '\0' + ((opts && opts.home) || '');
  const roots = ROOT_FILES.map((n) => path.join(String(dir), n));
  const hit = memo.get(key);
  if (hit && hit.stamp === stampOf(roots.concat(hit.read))) return hit.value;
  const value = outsideImports(dir, opts);
  // The inside files it followed are part of the stamp, so an edit to an imported file is seen too.
  const read = value.ok ? value.read : [];
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(key, { stamp: stampOf(roots.concat(read)), read, value });
  return value;
}

/**
 * The card's `importsLeftOut` for an agent's folder, or null. Claude Code leaves an outside import out when nobody can be
 * asked: a headless agent (every Windows agent) is never asked, so it is shown unless the account records a Yes; an agent
 * in a terminal (a Mac pane) asks there, so it is shown only once the person has said No.
 * ⚠️ That a recorded Yes makes a HEADLESS agent load the import is not measured. If it does not, drop the Yes arm.
 *
 * @param {string} dir the agent's folder.
 * @param {{headless: boolean, answer: boolean|null, home?: string, platform?: string}} o `answer` is the account's recorded
 *   answer for the folder (trust.importsAnswerOf): true Yes, false No, null none.
 * @returns {{files: Array<{as: string, from: string}>, more: number} | null}
 */
function leftOutField(dir, o) {
  const opts = o || {};
  if (opts.headless ? opts.answer === true : opts.answer !== false) return null;
  const found = outsideImportsCached(dir, { home: opts.home, platform: opts.platform });
  if (!found.ok || !found.outside.length) return null;
  return { files: found.outside.map((f) => ({ as: f.as.slice(1), from: f.from })), more: found.more };
}

module.exports = { outsideImports, outsideImportsCached, leftOutField, importsIn, ROOT_FILES, MAX_HOPS, MAX_REPORTED };
