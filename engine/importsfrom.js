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
 * CLAUDE.md (the home file itself is opened wherever its own link leads).
 *
 * WHAT BOUNDS THE DISK WORK (review round 6; rounds 2 to 5 each capped one more input and each left another). One
 * call has a time budget. Every disk operation here (resolving a path through links, a stat, a read) first checks
 * it, and once it is spent the answer is no, and stays no for that agent for ten seconds without touching the disk
 * again. A cap on a path's length cannot do this: a short path can lead through a long chain of links. So a call
 * costs at most the budget plus ONE operation. That one operation is not bounded: a path that crosses a dead mount
 * can wait as long as the system lets it, here as anywhere else in the server that opens a file. "Could not be
 * resolved in time" and "too long to ask" are both a no, never "there is no such link".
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

/* The time budget of one call, and the answer "no" thrown from wherever it runs out (see the top of the file). */
let budgetMs = 150;
let deadline = Infinity;
class No extends Error {}
const tick = () => { if (Date.now() > deadline) throw new No('out of time'); };
/* A path resolved through links, or null when there is nothing there. A path too long to be a real one is a NO for
   the whole call, not a null (review round 6: read as "no such link", it switched four refusals off). */
const MAX_PATH = 1024;
const real = (p) => {
  if (typeof p !== 'string') return null;
  if (p.length > MAX_PATH) throw new No('too long');
  tick();
  // Only "there is nothing at that path" is a null. Any other failure (a real path too long to return, no
  // permission, a loop of links) leaves the question open, and an open question is a no (review round 7: the file
  // behind such a path still opened and read, so "no real path" switched refusals off).
  try { return fs.realpathSync.native(p); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return null;
    throw new No('cannot be resolved');
  }
};
/* Mac and Windows disks usually ignore letter case, and a real path keeps the case it was asked in on some of them. */
const sameFolder = (a, b) => {
  const fold = (p) => (process.platform === 'darwin' || process.platform === 'win32' ? p.toLowerCase() : p);
  const ra = real(a); const rb = real(b);
  return fold(path.resolve(a)) === fold(path.resolve(b)) || (ra !== null && rb !== null && fold(ra) === fold(rb));
};
const under = (p, dir) => { const rel = path.relative(dir, p); return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel); };

function readCapped(file) {
  tick();
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    if (Date.now() > deadline) return null;   // the read is a second disk operation (the caller's next one throws)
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
const stamp = (files) => files.map((f) => { tick(); try { const st = fs.statSync(f); return `${st.size}:${st.mtimeMs}:${st.ctimeMs}`; } catch { return 'absent'; } }).join('|');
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
function homeImportTargets(home) { try { return new Set(keptTargets(home || homeDir())); } catch { return new Set(); } }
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
  tick();
  // The file's own number and its change time too: a file swapped for another of the same size and date is seen.
  try { const st = fs.statSync(file); key = `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`; } catch { return true; }
  const had = keptAccounts.get(file);
  if (had && had.key === key) return had.has;
  const text = readCapped(file);
  // Any `@` that starts a word, code or not (review round 8: an import on an indented list row was dropped as code,
  // and here reading LESS is what makes the answer yes).
  const has = text === null ? true : /(^|\s)@\S/.test(text);
  keptAccounts.delete(file);
  keptAccounts.set(file, { key, has });
  while (keptAccounts.size > MAX_KEPT) keptAccounts.delete(keptAccounts.keys().next().value);
  return has;
}
/* Answers held for ten seconds with no disk work: a NO for an agent whose call ran out of time (whatever is on its
   screen), and the answer of any call that finished but was slow, for that agent and that list (review round 7: a
   call just under the budget paid again on every poll). An ordinary call takes a millisecond or two and is never
   held, so a change on disk is still seen at once there. */
const MAX_HELD = 512;      // far more agents than one computer runs; round 7: at 8, nine stuck agents evicted one another
const SLOW_MS = 30;
const held = new Map();   // key -> { at, answer }
const heldAnswer = (key) => { const h = held.get(key); return h && Math.abs(Date.now() - h.at) < KEEP_MS ? h : null; };
const hold = (key, answer) => {
  held.delete(key);
  held.set(key, { at: Date.now(), answer });
  while (held.size > MAX_HELD) held.delete(held.keys().next().value);
};
function fromHomeInstructions(screenText, opts) {
  let who = null;
  try {
    const home = (opts && opts.home) || homeDir();
    const configDir = opts && opts.configDir;
    // A folder that is not a whole path ("~/.claude" unexpanded, a relative one) cannot be told from the home one.
    if (!configDir || typeof configDir !== 'string' || !path.isAbsolute(configDir)) return false;
    // The screen first: it costs no disk, and most calls end here (review round 6).
    const listed = listedImports(screenText);
    if (!listed.length) return false;
    // On a Mac or Linux a row is a path only when it starts at the root ("\\foo" is a Windows spelling).
    if (process.platform !== 'win32' && !listed.every((p) => p.startsWith('/'))) return false;
    who = [home, configDir, (opts && opts.agentDir) || ''].join('\0');
    if (heldAnswer(who)) return false;
    // A walk of the home files that was refused is the same fact for every agent of that home (review round 8:
    // twenty agents each paid the budget again).
    const homeKey = '\0\0\0' + home;
    if (heldAnswer(homeKey)) return false;
    const slowKey = who + '\0\0' + listed.join('\0');
    const was = slowKey.length <= 8192 ? heldAnswer(slowKey) : null;
    if (was) return was.answer;
    const began = Date.now();
    deadline = began + budgetMs;
    const answer = (() => {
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
    let targets;
    try { targets = keptTargets(home); } catch (e) { if (e instanceof No) hold(homeKey, false); throw e; }
    // A listed path is resolved through links only when it is under the home folder: these rows come off the
    // agent's screen, and a path on a slow or dead disk would hold the server.
    return listed.every((p) => {
      if (targets.has(path.normalize(p))) return true;
      if (!under(path.resolve(p), home)) return false;
      const r = real(p);
      return r !== null && targets.has(r);
    });
    })();
    if (Date.now() - began >= SLOW_MS && slowKey.length <= 8192) hold(slowKey, answer);
    return answer;
  } catch (e) {
    // Out of time, or a path that cannot be asked about: no, and no more disk work for this agent for ten seconds.
    if (e instanceof No && who !== null) hold(who, false);
    return false;
  } finally { deadline = Infinity; }
}

module.exports = {
  listedImports, importTokens, fromHomeInstructions,
  /* For this module's own tests only: the read counters, the clock the kept reading ages by, and the set of
     files the home instructions import (the page asks only fromHomeInstructions). Named so engine.reachable's
     excuse is for this one seam (kosmos#10240). */
  importsFromForTests: {
    counts,
    homeImportTargets,
    setClock: (fn) => { clock = typeof fn === 'function' ? fn : () => Date.now(); },
    /* The time budget of one call, and forgetting who was refused, so a test can make a call run out on purpose. */
    setBudget: (ms, keepHeld) => { budgetMs = typeof ms === 'number' ? ms : 150; if (!keepHeld) held.clear(); },
  },
};
