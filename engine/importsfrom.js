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
 * Anything else is no, and the page keeps the plain sentence. So a parser that reads the `@` lines differently from
 * Claude Code fails toward saying less. A wrong yes needs every listed file to be in the set by accident.
 *
 * Not modelled, stated: an `@` line Claude Code would read and this does not (inside HTML, after unusual
 * punctuation) only makes the answer no. A list of twelve or more files pushes the heading out of the captured
 * screen (status.js importsDialogIn), and then nothing is listed: no.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_BYTES = 256 * 1024; // one instructions file; a larger one is not read
const MAX_FILES = 64;         // files followed in all
const MAX_DEPTH = 5;          // Claude Code follows imports of imports this deep

/* The home folder, through the seam the rest of the engine uses (create.js homeDir), so a test or a throwaway board
   that points Kosmos at its own home reads that one. */
const homeDir = () => process.env.AGENT_WORKFORCE_HOME || os.homedir();

const HEADING = /^External imports:$/;
const strip = (line) => String(line).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').trim().replace(/^[\s│]+/, '').replace(/[\s│]+$/, '');

/** The absolute paths under the dialog's "External imports:" row, in order. An empty list when the row is not there. */
function listedImports(screenText) {
  const rows = String(screenText == null ? '' : screenText).split('\n').map(strip);
  let at = -1;
  rows.forEach((row, i) => { if (HEADING.test(row)) at = i; }); // the LAST one: an answered copy above is not the live dialog
  if (at === -1) return [];
  const out = [];
  for (let i = at + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (row === '') { if (out.length) break; continue; }
    if (!(path.posix.isAbsolute(row) || path.win32.isAbsolute(row))) break;
    out.push(row);
  }
  return out;
}

/** The text with fenced code blocks and code spans removed: an `@name` inside code is not an import. */
function withoutCode(text) {
  const kept = [];
  let fence = null;
  for (const line of String(text).split('\n')) {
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

const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };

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
function homeImportTargets(home) {
  const base = home || homeDir();
  const out = new Set();
  const seen = new Set();
  let followed = 0;
  const walk = (file, depth) => {
    if (depth > MAX_DEPTH || followed >= MAX_FILES || seen.has(file)) return;
    seen.add(file);
    const text = readCapped(file);
    if (text === null) return;
    followed += 1;
    for (const token of importTokens(text)) {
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
    const own = path.join(home, '.claude');
    if (path.resolve(configDir) === path.resolve(own) || (real(configDir) && real(configDir) === real(own))) return false;
    const listed = listedImports(screenText);
    if (!listed.length) return false;
    const targets = homeImportTargets(home);
    if (!targets.size) return false;
    return listed.every((p) => targets.has(path.normalize(p)) || (real(p) !== null && targets.has(real(p))));
  } catch { return false; }
}

module.exports = { listedImports, importTokens, homeImportTargets, fromHomeInstructions };
