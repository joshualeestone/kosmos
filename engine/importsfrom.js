'use strict';
/* kosmos#10240: where Claude Code's "Allow external CLAUDE.md file imports?" question comes from.
 *
 * A person with two Claude accounts: the first account's own instructions (the CLAUDE.md in the .claude folder of the
 * home folder) pull in other files with `@` lines. An agent on the SECOND account reads that file as a parent
 * folder's project file (Kosmos keeps agent folders under the home folder), and a project file that imports from
 * outside the working folder is what the question is for. Measured on kosmos#9079 (2026-12-06, Claude Code 2.1.337,
 * two arms). Every new agent on that account asks it, and nothing in the agent's own instructions explains why.
 *
 * This module only READS, and only decides whether Kosmos may say "these are the files your first account's
 * instructions point to". It answers nothing: the answer is the person's (trust.js, carryExternalImports).
 *
 * The rule is by content, not by guess. Yes only when:
 *   - the question's own list is on the screen and names at least one file,
 *   - EVERY listed file is one the home instructions import (as written, or by its real path),
 *   - the agent's account folder is known and is not the home folder's own .claude.
 * Anything else is no, and the page keeps the plain sentence.
 *
 * What the `@` reading does and does not promise (review round 1). An import Claude Code reads and this does not
 * only makes the answer no. The other way is not a guarantee: this reads some `@` words Claude Code may not (in an
 * indented code block, or prose such as "@-addresses"), which adds paths to the set. Such a path matters only if the
 * question itself lists it, so a wrong yes needs Claude Code to list a file this added by accident.
 *
 * The list on screen is taken only when it is whole: it ends at a blank row, has at most MAX_LISTED rows, and its
 * heading belongs to the live dialog (exactly one "Yes, allow external imports" row follows it). A row this does not
 * model ("and 3 more", a path that is not absolute), or a heading scrolled out of the capture, is no.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_BYTES = 256 * 1024; // one instructions file; a larger one is not read
const MAX_FILES = 64;         // files followed in all
const MAX_DEPTH = 5;          // Claude Code follows imports of imports this deep
const MAX_TARGETS = 256;      // `@` words taken in all, found or not: each costs two failed reads when it names no file
const MAX_LISTED = 64;        // rows of the question's list
const KEEP_MS = 10 * 1000;    // the home reading is kept this long: the agent page asks on every poll

/* The home folder, through the seam the rest of the engine uses (create.js homeDir), so a test or a throwaway board
   that points Kosmos at its own home reads that one. */
const homeDir = () => process.env.AGENT_WORKFORCE_HOME || os.homedir();

const HEADING = /^External imports:$/;
const strip = (line) => String(line).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').trim().replace(/^[\s│]+/, '').replace(/[\s│]+$/, '');

const YES_ROW = /(^|[\s>❯›])Yes, allow external imports$/;

/** The absolute paths under the live dialog's "External imports:" row, in order. An empty list unless the list is
 *  whole: see the top of the file. */
function listedImports(screenText) {
  const rows = String(screenText == null ? '' : screenText).split('\n').map(strip);
  let at = -1;
  rows.forEach((row, i) => { if (HEADING.test(row)) at = i; }); // the LAST one: an answered copy above is not the live dialog
  if (at === -1) return [];
  // The heading is the live dialog's own only when one set of answer rows follows it. Two means the live dialog
  // drew without its heading under an older, answered copy; none means the answers are not on the screen.
  if (rows.slice(at + 1).filter((row) => YES_ROW.test(row)).length !== 1) return [];
  const out = [];
  for (let i = at + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (row === '') { if (out.length) return out; continue; }
    if (!(path.posix.isAbsolute(row) || path.win32.isAbsolute(row))) return [];   // a row this does not model
    if (out.length >= MAX_LISTED) return [];
    out.push(row);
  }
  return [];   // the screen ended inside the list
}

/** The text with HTML comments, fenced code blocks and one-line code spans removed: an `@name` there is not an import. */
function withoutCode(text) {
  const kept = [];
  let fence = null;
  for (const line of String(text).replace(/<!--[\s\S]*?-->/g, ' ').split('\n')) {
    const m = /^\s*(```+|~~~+)/.exec(line);
    if (m) { if (fence === null) fence = m[1][0]; else if (m[1][0] === fence) fence = null; continue; }
    if (fence === null) kept.push(line.replace(/`[^`\n]*`/g, ' '));
  }
  return kept.join('\n');
}

/** The `@` targets one instructions text names, as written. `@` must start a word, and the target must look like a path. */
function importTokens(text) {
  const out = [];
  const re = /(^|[\s(])@((?:~\/|\.{1,2}\/|\/|[A-Za-z0-9_.-])[^\s`'"<>()]*)/g;
  let m;
  while ((m = re.exec(withoutCode(text))) !== null) {
    const token = m[2].replace(/[.,;:!?]+$/, '');
    if (token && /[A-Za-z0-9]/.test(token)) out.push(token);
  }
  return out;
}

function resolveToken(token, fromDir, home) {
  if (token === '~' || token.startsWith('~/')) return path.join(home, token.slice(1));
  if (path.isAbsolute(token)) return path.normalize(token);
  return path.resolve(fromDir, token);
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
/* Mac and Windows disks usually ignore letter case, and a real path keeps the case it was asked in on some of them. */
const sameFolder = (a, b) => {
  const fold = (p) => (process.platform === 'darwin' || process.platform === 'win32' ? p.toLowerCase() : p);
  const ra = real(a); const rb = real(b);
  return fold(path.resolve(a)) === fold(path.resolve(b)) || (ra !== null && rb !== null && fold(ra) === fold(rb));
};
const under = (p, dir) => { const rel = path.relative(dir, p); return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel); };

function readCapped(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    return fs.readFileSync(file, 'utf8');
  } catch { return null; }
}

/**
 * Every file the home folder's .claude/CLAUDE.md imports, following imports of imports. A Set of paths: each target
 * as resolved, and its real path when it has one. Empty when there is no such file or it imports nothing.
 * @param {string} [home] the home folder (the seam for tests); the account's own by default.
 */
const kept = new Map();   // home -> { key, at, out }
function homeImportTargets(home) {
  const base = home || homeDir();
  // Kept for a few seconds, and only while the home file's size and time are the same (review round 1: the page
  // asks on every poll, and a file full of `@` words that name nothing cost seconds per call).
  let key = 'absent';
  try { const st = fs.statSync(path.join(base, '.claude', 'CLAUDE.md')); key = `${st.size}:${st.mtimeMs}`; } catch { /* no file */ }
  const had = kept.get(base);
  if (had && had.key === key && Date.now() - had.at < KEEP_MS) return had.out;
  const out = walkHome(base);
  kept.set(base, { key, at: Date.now(), out });
  return out;
}
function walkHome(base) {
  const out = new Set();
  const seen = new Set();
  let followed = 0;
  let taken = 0;
  const walk = (file, depth) => {
    if (depth > MAX_DEPTH || followed >= MAX_FILES || seen.has(file)) return;
    seen.add(file);
    const text = readCapped(file);
    if (text === null) return;
    followed += 1;
    for (const token of importTokens(text)) {
      if (taken >= MAX_TARGETS) return;
      taken += 1;
      const target = resolveToken(token, path.dirname(file), base);
      out.add(target);
      const r = real(target);
      if (r) out.add(r);
      walk(target, depth + 1);
    }
  };
  walk(path.join(base, '.claude', 'CLAUDE.md'), 1);
  return out;
}

/**
 * Whether the files this screen's question lists are the home instructions' imports, asked for an agent on another
 * account. See the rule at the top. Never throws.
 * @param {string} screenText the captured screen.
 * @param {{home?: string, configDir?: string|null}} opts the agent's account folder (null or absent: the default
 *   account, for which the answer is always no), and the home folder for tests.
 */
function fromHomeInstructions(screenText, opts) {
  try {
    const home = (opts && opts.home) || homeDir();
    const configDir = opts && opts.configDir;
    if (!configDir || typeof configDir !== 'string') return false;
    if (sameFolder(configDir, path.join(home, '.claude'))) return false;
    const listed = listedImports(screenText);
    if (!listed.length) return false;
    const targets = homeImportTargets(home);
    if (!targets.size) return false;
    // A listed path is resolved through links only when it is under the home folder: these rows come off the
    // agent's screen, and a path on a slow or dead disk would hold the server.
    return listed.every((p) => {
      if (targets.has(path.normalize(p))) return true;
      if (!under(path.resolve(p), home)) return false;
      const r = real(p);
      return r !== null && targets.has(r);
    });
  } catch { return false; }
}

module.exports = { listedImports, importTokens, homeImportTargets, fromHomeInstructions };
