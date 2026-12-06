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
 *   - EVERY listed file is one the home instructions name with an `@` word (as written, or by its real path;
 *     whether the named file exists is not asked),
 *   - the agent's account folder is known, is a whole path, is not the home folder's own .claude, and its own
 *     CLAUDE.md is not the home one through a link (Claude Code then already has that file as the account's own
 *     instructions and does not ask because of it: measured 2026-12-06, so the question has another cause),
 *   - the agent's own folder, when the caller gives it, is really under the home folder (otherwise Claude Code never reads
 *     the home instructions as a parent folder's file, and the question has another cause).
 * Anything else is no, and the page keeps the plain sentence.
 *
 * What the `@` reading does and does not promise (review rounds 1 and 2). An import Claude Code reads and this does
 * not only makes the answer no. The other way is not a guarantee: this reads some `@` words Claude Code may not
 * (prose such as "@-addresses"), which adds paths to the set. Skipped: fenced code (also inside a quote), indented
 * code (four spaces or a tab), a code span on one row between single backticks, and an HTML comment (one that
 * never closes takes the rest of the file). NOT skipped (review round 3): a code span between double backticks or
 * over two rows, a <pre> block, a comment closed any other way than "-->". A path in the set matters only if the
 * question itself lists it. The wrong yes that remains: the home instructions name a file in a place Claude Code
 * does not read as an import, and the agent's own instructions really import that same file.
 *
 * The list on screen is taken only when it is whole and is the live dialog's own, in the one shape Claude Code
 * 2.1.337 draws: the question row stands above its heading with no path between them; the list ends at a blank row
 * with at most MAX_LISTED rows; then the "Important:" paragraph, a blank row, the "No, disable external imports"
 * row and the "Yes, allow external imports" row straight after it, and no second Yes row anywhere below the
 * heading. Any other row in any of those places ("and 3 more", a path that is not absolute, other text), or a
 * heading scrolled out of the capture, is no. A later Claude Code that draws it differently gets the plain sentence.
 *
 * Every pass over a file's text is linear in its length (review rounds 2 and 3: three separate passes were not, and
 * each could hold the server for seconds on one large file; this runs on a page read that repeats). So is the pass
 * over a screen row, and a row longer than any real one is not read at all (review round 4: a long run of spaces
 * inside one row cost seconds). The files read in one walk are capped together at about a megabyte (round 4 again:
 * 64 files of 256 KB each was 16 MB, more than a second, every ten seconds).
 *
 * Only files whose REAL path is under the home folder are opened: the home file's imports, and the account's own
 * CLAUDE.md (the home file itself is opened wherever its own link leads). No path longer than 256 characters is
 * resolved through links at all (review round 5). That keeps a link to another
 * disk from being followed. It does not make a hang impossible: resolving a path that crosses a dead mount under
 * the home folder can itself wait, and nothing here can bound that.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_BYTES = 256 * 1024; // one instructions file; a larger one is not read
const MAX_FILES = 64;         // files followed in all
const MAX_TOTAL = 1024 * 1024; // characters read in one walk; once passed, no further file is opened
const MAX_ROW = 4096;         // a screen row longer than this is not a row of the dialog
const MAX_DEPTH = 5;          // Claude Code follows imports of imports this deep
const MAX_TARGETS = 256;      // `@` words taken in all, found or not: each costs two failed reads when it names no file
const MAX_LISTED = 64;        // rows of the question's list
const KEEP_MS = 10 * 1000;    // the home reading is kept this long: the agent page asks on every poll

/* The home folder, through the seam the rest of the engine uses (create.js homeDir), so a test or a throwaway board
   that points Kosmos at its own home reads that one. */
const homeDir = () => process.env.AGENT_WORKFORCE_HOME || os.homedir();

const HEADING = /^External imports:$/;
/* A row without its colour codes, its frame bars and the space around it. The ends are cut by position: a pattern
   anchored at the end is tried from every place in a long run of spaces (review round 4). A row too long to be one
   comes back as text no rule here accepts, never as a blank row (a blank row ends the list). */
const EDGE = (ch) => ch === '│' || /\s/.test(ch);
const strip = (line) => {
  const raw = String(line);
  if (raw.length > MAX_ROW) return '(a row too long to read)';
  const s = raw.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  let a = 0;
  let b = s.length;
  while (a < b && EDGE(s[a])) a += 1;
  while (b > a && EDGE(s[b - 1])) b -= 1;
  return s.slice(a, b);
};

const YES_ROW = /(^|[\s>❯›])Yes, allow external imports$/;
const QUESTION_ROW = /Allow external CLAUDE\.md file imports\?/;
const NO_ROW = /(^|[\s>❯›])No, disable external imports$/;
const isAbs = (row) => path.posix.isAbsolute(row) || path.win32.isAbsolute(row);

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
  // Review round 2: the heading is this dialog's own only when its question row stands above it with no path
  // between them (an older copy's list would be one).
  let q = -1;
  for (let i = at - 1; i >= 0; i -= 1) { if (QUESTION_ROW.test(rows[i])) { q = i; break; } }
  if (q === -1 || rows.slice(q + 1, at).some(isAbs)) return [];
  const out = [];
  let i = at + 1;
  for (; i < rows.length; i += 1) {
    const row = rows[i];
    if (row === '') { if (out.length) break; continue; }
    if (!isAbs(row)) return [];   // a row this does not model
    if (out.length >= MAX_LISTED) return [];
    out.push(row);
  }
  // After the list (review round 3: stopping the check at the blank row let "and 3 more" through one row lower):
  // blank rows, the "Important:" paragraph, blank rows, then the No row and the Yes row straight after it. Any
  // other row means the list was cut, or the answer rows belong to another dialog.
  const skipBlank = () => { while (i < rows.length && rows[i] === '') i += 1; };
  skipBlank();
  if (i >= rows.length || !/^Important:/.test(rows[i])) return [];
  while (i < rows.length && rows[i] !== '') {
    if (isAbs(rows[i]) || QUESTION_ROW.test(rows[i]) || NO_ROW.test(rows[i]) || YES_ROW.test(rows[i])) return [];
    i += 1;
  }
  skipBlank();
  if (i + 1 >= rows.length || !NO_ROW.test(rows[i]) || !YES_ROW.test(rows[i + 1])) return [];
  return out;
}

/** The text with HTML comments, fenced code blocks, indented code and one-line code spans removed: an `@name` there
 *  is not an import. A fence closes only on the same mark at least as long as the one that opened it. A row that
 *  starts with four spaces or a tab is dropped whole, which also drops a deeply indented list row: reading less only
 *  makes the answer no. */
/* HTML comments out, by position and never by a pattern that searches again from each opener (review round 3: that
   was quadratic on a file of openers with no closer). A comment that never closes takes the rest of the text. */
function withoutComments(text) {
  let out = '';
  let at = 0;
  for (;;) {
    const open = text.indexOf('<!--', at);
    if (open === -1) return out + text.slice(at);
    out += text.slice(at, open) + ' ';
    const close = text.indexOf('-->', open + 4);
    if (close === -1) return out;
    at = close + 3;
  }
}
function withoutCode(text) {
  const kept = [];
  let fence = null;
  for (const raw of withoutComments(String(text)).split('\n')) {
    const line = raw.replace(/^(?: {0,3}> ?)+/, '');   // a quote's marks, so a fence inside a quote is a fence
    const m = /^ {0,3}(```+|~~~+)/.exec(line);
    if (m) {
      if (fence === null) { fence = m[1]; continue; }
      if (m[1][0] === fence[0] && m[1].length >= fence.length && /^\s*$/.test(line.slice(m[0].length))) { fence = null; continue; }
    }
    if (fence !== null) continue;
    if (/^( {4}|\t)/.test(line)) continue;
    kept.push(line.indexOf('`') === -1 ? line : line.replace(/`[^`\n]*`/g, ' '));
  }
  return kept.join('\n');
}

/** The `@` targets one instructions text names, as written, at most `max` of them. `@` must start a word, and the
 *  target must look like a path. The code is taken out ONCE (review round 2: doing it per match cost 18 seconds on
 *  one large file). */
function importTokens(text, max) {
  const cap = max === undefined ? MAX_TARGETS : (Number.isInteger(max) && max > 0 ? max : 0);
  const out = [];
  const plain = withoutCode(text);
  const re = /(^|[\s(])@((?:~\/|\.{1,2}\/|\/|[A-Za-z0-9_.-])[^\s`'"<>()]*)/g;
  let m;
  while (out.length < cap && (m = re.exec(plain)) !== null) {
    // Trailing punctuation off, from the end (review round 3: a pattern for it was quadratic on one long word).
    let end = m[2].length;
    while (end > 0 && '.,;:!?'.includes(m[2][end - 1])) end -= 1;
    const token = m[2].slice(0, end);
    if (token && /[A-Za-z0-9]/.test(token)) out.push(token);
  }
  return out;
}

function resolveToken(token, fromDir, home) {
  if (token === '~' || token.startsWith('~/')) return path.join(home, token.slice(1));
  if (path.isAbsolute(token)) return path.normalize(token);
  return path.resolve(fromDir, token);
}

/* The one place a path is resolved through links. A path longer than any ordinary one is not resolved: the lookup
   costs by the number of folders in it, and the caps here allow hundreds of lookups in one call (review round 5:
   paths 460 folders deep made one call 1.8 seconds). Such a path simply has no real path here, which is a no. */
const MAX_PATH = 256;
const real = (p) => { if (typeof p !== 'string' || p.length > MAX_PATH) return null; try { return fs.realpathSync.native(p); } catch { return null; } };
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
const MAX_KEPT = 8;        // home folders kept at once; production has one
const kept = new Map();   // home -> { key, at, out }
let clock = () => Date.now();
const counts = { walks: 0, reads: 0 };   // for the tests: how often the home files were really read
/* The size and time of every file the last reading opened, and of the home file itself when it was not there. A
   change to any of them is seen at once (review round 2: an imported file that dropped an import was believed for
   ten more seconds). */
const stamp = (files) => files.map((f) => { try { const st = fs.statSync(f); return `${st.size}:${st.mtimeMs}`; } catch { return 'absent'; } }).join('|');
function keptTargets(base) {
  const top = path.join(base, '.claude', 'CLAUDE.md');
  const had = kept.get(base);
  if (had && Math.abs(clock() - had.at) < KEEP_MS && stamp(had.files) === had.key) return had.out;   // abs: a clock set back must not keep it for ever
  const { out, files } = walkHome(base);
  if (!files.includes(top)) files.unshift(top);
  kept.delete(base);
  kept.set(base, { key: stamp(files), at: clock(), out, files });
  while (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
  return out;
}
/** A copy: the kept reading is never handed out. */
function homeImportTargets(home) { return new Set(keptTargets(home || homeDir())); }
function walkHome(base) {
  counts.walks += 1;
  const out = new Set();
  const seen = new Set();
  const files = [];
  let taken = 0;
  let chars = 0;
  const top = path.join(base, '.claude', 'CLAUDE.md');
  const realBase = real(base) || path.resolve(base);
  const walk = (file, depth) => {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES || taken >= MAX_TARGETS || chars >= MAX_TOTAL || seen.has(file)) return;
    seen.add(file);
    // Only the home file itself, and files spelled AND really under the home folder, are opened (review round 3:
    // by spelling alone, a link under the home folder to another disk was followed).
    if (file !== top) {
      if (!under(file, base)) return;
      const r = real(file);
      if (r === null || !under(r, realBase)) return;
    }
    const text = readCapped(file);
    if (text === null) return;
    counts.reads += 1;
    chars += text.length;
    files.push(file);
    // The cap is on `@` words in ALL files (review round 3: it was per file, and a spent budget turned back into
    // a full one).
    for (const token of importTokens(text, MAX_TARGETS - taken)) {
      if (taken >= MAX_TARGETS) return;
      taken += 1;
      const target = resolveToken(token, path.dirname(file), base);
      out.add(target);
      if (under(target, base)) { const r = real(target); if (r) out.add(r); }
      walk(target, depth + 1);
    }
  };
  walk(top, 1);
  return { out, files };
}

/**
 * Whether the files this screen's question lists are the home instructions' imports, asked for an agent on another
 * account. See the rule at the top. Never throws.
 * @param {string} screenText the captured screen.
 * @param {{home?: string, configDir?: string|null, agentDir?: string}} opts the agent's account folder (null or
 *   absent: the default account, for which the answer is always no), the agent's own folder (when given it must be
 *   under the home folder), and the home folder for tests.
 */
/* Whether the account's own CLAUDE.md (by its real path) has any `@` import, or cannot be told. One stat on a call
   that finds the file unchanged. */
const keptAccounts = new Map();   // real path of an account's CLAUDE.md -> { key, has }
function accountImports(file, realHome) {
  if (!under(file, realHome)) return true;   // elsewhere: not opened, and not vouched for
  let key;
  try { const st = fs.statSync(file); key = `${st.size}:${st.mtimeMs}`; } catch { return true; }
  const had = keptAccounts.get(file);
  if (had && had.key === key) return had.has;
  const text = readCapped(file);
  const has = text === null ? true : importTokens(text, 1).length > 0;
  keptAccounts.delete(file);
  keptAccounts.set(file, { key, has });
  while (keptAccounts.size > MAX_KEPT) keptAccounts.delete(keptAccounts.keys().next().value);
  return has;
}
function fromHomeInstructions(screenText, opts) {
  try {
    const home = (opts && opts.home) || homeDir();
    const configDir = opts && opts.configDir;
    // A folder that is not a whole path ("~/.claude" unexpanded, a relative one) cannot be told from the home one.
    if (!configDir || typeof configDir !== 'string' || !path.isAbsolute(configDir)) return false;
    if (sameFolder(configDir, path.join(home, '.claude'))) return false;
    // Review round 3: an account whose own CLAUDE.md IS the home one (a link). Claude Code does not ask because of
    // the home file there, so a question on that account comes from somewhere else.
    const mine = real(path.join(configDir, 'CLAUDE.md'));
    const homeFile = path.join(home, '.claude', 'CLAUDE.md');
    if (mine !== null && mine === real(homeFile)) return false;
    // Review rounds 4 and 5: an account whose own CLAUDE.md imports ANYTHING. It may bring the home file in, directly
    // or through another file, and what Claude Code asks then was never measured, so it gets the plain sentence. The
    // file is read only when it is really under the home folder, and that reading is kept until the file changes.
    if (mine !== null && accountImports(mine, real(home) || path.resolve(home))) return false;
    // Round 5: an account folder INSIDE the home .claude was never measured either.
    const homeClaude = real(path.join(home, '.claude')) || path.resolve(home, '.claude');
    if (under(real(configDir) || path.resolve(configDir), homeClaude)) return false;
    if (opts && opts.agentDir !== undefined) {
      const dir = opts.agentDir;
      if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
      // By real path when there is one: Claude Code walks up from where the folder really is, so a link under the
      // home folder to a folder elsewhere is elsewhere.
      const realDir = real(dir) || path.resolve(dir);
      if (!under(realDir, real(home) || path.resolve(home))) return false;
      // Round 5: an agent folder inside the home .claude has the home file as its own project file. Not measured.
      if (realDir === homeClaude || under(realDir, homeClaude)) return false;
    }
    const listed = listedImports(screenText);
    if (!listed.length) return false;
    const targets = keptTargets(home);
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

module.exports = {
  listedImports, importTokens, homeImportTargets, fromHomeInstructions,
  /* For this module's own tests only: the read counters, and the clock the kept reading ages by. */
  _test: { counts, setClock: (fn) => { clock = typeof fn === 'function' ? fn : () => Date.now(); } },
};
