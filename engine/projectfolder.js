'use strict';
/**
 * kosmos#9761: what an existing code folder already is, read from its files and nothing else.
 *
 *   detect(dir, { refuse }) -> { git: { remote, repo, notRead? } | null, packageManagers: [...], agentSetup: [...] }
 *
 * Read only. No `git` process runs and nothing is fetched: the remote is read from the folder's own `.git/config`, so a
 * folder on a slow volume or with a broken git install answers the same, and a find over many folders stays quick.
 * Never throws: a folder that cannot be read answers with nothing detected.
 *
 * A remote URL is shown to people and agents, so any credential in it (https://user:token@host/...) is removed first.
 */
const fs = require('node:fs');
const path = require('node:path');

/* Lockfiles and manifests, checked in this order. A lockfile names the tool exactly; a bare manifest is the fallback
   (package.json with no lockfile reads as npm). One folder can have several (a Rust backend beside a web app). */
const PACKAGE_FILES = Object.freeze([
  ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'], ['Cargo.toml', 'cargo'], ['uv.lock', 'uv'], ['poetry.lock', 'poetry'],
  ['Pipfile', 'pipenv'], ['requirements.txt', 'pip'], ['pyproject.toml', 'pip'], ['go.mod', 'go'],
  ['Gemfile', 'bundler'], ['Package.swift', 'swift'], ['build.gradle', 'gradle'], ['build.gradle.kts', 'gradle'],
  ['pom.xml', 'maven'], ['composer.json', 'composer'], ['mix.exs', 'mix'], ['deno.json', 'deno'],
]);
const JS_LOCKS = new Set(['pnpm', 'yarn', 'bun', 'npm']);

/* The files an agent tool reads from a folder it works in. Their presence means the folder already has its own way
   of working with agents, which Kosmos agents should follow, not replace. */
const AGENT_FILES = Object.freeze([
  ['CLAUDE.md', 'CLAUDE.md'], ['.claude', '.claude folder'], ['AGENTS.md', 'AGENTS.md'], ['GEMINI.md', 'GEMINI.md'],
]);

/* `refuse(path)` names places this must not open; every path is asked about before it is touched. */
/* A path a git file's CONTENTS name (a worktree's gitdir, its commondir) is never followed to another computer: a
   share (\\host\share, //host/share, \\?\UNC\...) or a namespace that cannot be placed. Following it would reach
   that host over SMB, the contact #7331 refuses before a project is made, here named by a file in the folder
   (kosmos#9761 review 9). Spelling only (engine/winpath.js classify), so the check itself touches nothing. */
const offMachine = (s) => { const k = require('./winpath').classify(String(s)).kind; return k === 'share' || k === 'unplaceable' || k === 'no-file-namespace'; };
/* A link whose target is spelled as another computer (a Windows file link to \\host\share\x, as a CLAUDE.md, a
   lockfile or the .git itself) is not followed either: stat would follow it there (kosmos#9761 review 10). Read by
   lstat and readlink, which touch only the link. */
function linkLeadsOffMachine(p) {
  try { return fs.lstatSync(p).isSymbolicLink() && offMachine(fs.readlinkSync(p)); } catch { return false; }
}
function exists(p) { if (linkLeadsOffMachine(p)) return false; try { fs.statSync(p); return true; } catch { return false; } }
const okTo = (refuse, p) => !refuse(p);

/* The folder's git directory: `.git` is a directory in a normal clone, and a file ("gitdir: <path>") in a worktree or
   a submodule. Null when the folder is not a git checkout. */
function gitDir(dir, refuse) {
  const dot = path.join(dir, '.git');
  if (!okTo(refuse, dot)) return { refused: true };
  let st;
  if (linkLeadsOffMachine(dot)) return { refused: true };
  try { st = fs.statSync(dot); } catch { return null; }
  if (st.isDirectory()) return dot;
  if (!st.isFile()) return null;
  let text;
  try { text = fs.readFileSync(dot, 'utf8').slice(0, 4096); } catch { return null; }
  const m = /^gitdir:\s*(.+?)\s*$/m.exec(text);
  if (m && offMachine(m[1])) return { refused: true };
  return m ? path.resolve(dir, m[1]) : null;
}

/* A worktree's own gitdir holds no config: `commondir` points at the main repository's, which does. Null when that is
   a place the caller may not open. */
function configFile(gd, refuse) {
  const own = path.join(gd, 'config');
  if (!okTo(refuse, own)) return null;
  if (exists(own)) return own;
  if (!okTo(refuse, path.join(gd, 'commondir'))) return null;
  try {
    const common = fs.readFileSync(path.join(gd, 'commondir'), 'utf8').trim();
    if (common && offMachine(common)) return null;
    if (common) {
      const at = path.resolve(gd, common);
      // The file opened is asked about too: the main repository's config can itself be a link into Documents.
      return refuse(at) || refuse(path.join(at, 'config')) ? null : path.join(at, 'config');
    }
  } catch { /* none */ }
  return own;
}

/* Remove a credential from a remote URL: https://user:secret@host/x -> https://host/x. An scp-style remote
   (git@host:owner/repo) names a login user, not a secret, and is kept as it is. */
function safeRemote(url) {
  /* A URL holds no whitespace (git writes a space as %20), so anything after the first is not the remote: a folder's
     own .git/config cannot put a sentence into what Kosmos prints. A scheme URL also loses its ?query and #fragment,
     where a token can sit (?access_token=...). Capped, for a config that holds a very long value. (review 8) */
  /* No control or invisible format character (zero-width, bidi, Unicode tag characters) survives: what is shown is
     read by agents too, and such characters can carry text a person never sees (review 10). */
  let s = String(url || '').replace(/\p{Cc}/gu, ' ').replace(/[\p{Cf}\p{Cs}]/gu, '').trim().slice(0, 300);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = s.split(/\s/)[0].replace(/[?#].*$/, '');
  else if (/^[^@/\s]+@[^:/\s]+:/.test(s)) s = s.split(/\s/)[0];   // user@host:path; a local path may hold a space
  // Greedy to the LAST @ before the first /, as git reads userinfo: a password with an @ in it is removed whole.
  return s.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, '$1');
}

/* owner/repo from a remote, for matching a name against it: https://github.com/a/b.git and git@github.com:a/b both
   give "a/b". Null for a remote with no such path (a bare local path). */
function repoOf(url) {
  const s = safeRemote(url).replace(/\.git\/?$/i, '').replace(/\/+$/, '');
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]+\/|[^@/\s]+@[^:/\s]+:)(.+)$/i.exec(s);
  if (!m) return null;
  const parts = m[1].split('/').filter(Boolean);
  return parts.length >= 2 ? parts.slice(-2).join('/') : (parts[0] || null);
}

/* A git config value as git reads it (kosmos#9761 review 5): git writes a value holding ; or # in double quotes, with \"
   and \\ escaped, and an unquoted ; or # starts a comment. Read raw, a quoted URL kept its credential (safeRemote's
   scheme anchor did not match the leading quote) and an unquoted one kept its comment. */
function configValue(raw) {
  let out = '', quoted = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) { const nx = raw[++i]; out += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx; continue; }
    if (ch === '"') { quoted = !quoted; continue; }
    if (!quoted && (ch === ';' || ch === '#')) break;
    out += ch;
  }
  return out.trim();
}

/* The URL of the remote named `origin`, else the first remote in the file. Read with a small parser of git's INI
   format: sections are [remote "name"], keys are `url = ...`. */
function remoteOf(gd, refuse) {
  const file = configFile(gd, refuse);
  if (file === null) return undefined;   // not read: see detect
  let text;
  try { text = fs.readFileSync(file, 'utf8').slice(0, 65536); } catch { return null; }
  let section = null, first = null, origin = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    // A header may carry a comment after it: [remote "origin"] ; mine
    const sec = /^\[\s*remote\s+"([^"]*)"\s*\]\s*(?:[;#].*)?$/i.exec(line);   // section names are case-insensitive in git
    if (sec) { section = sec[1]; continue; }
    if (/^\[/.test(line)) { section = null; continue; }
    if (section === null) continue;
    const kv = /^url\s*=\s*(.+)$/i.exec(line);
    if (!kv) continue;
    const val = configValue(kv[1]);
    if (section === 'origin' && origin === null) origin = val;
    if (first === null) first = val;
  }
  const url = origin !== null ? origin : first;
  return url === null ? null : safeRemote(url);
}

/* Only the git half of detect: what a name may be matched against before the folder is read any further. */
function gitOf(dir, opts) {
  const refuse = (opts && typeof opts.refuse === 'function') ? opts.refuse : () => false;
  if (typeof dir !== 'string' || !dir) return null;
  const gd = gitDir(dir, refuse);
  if (!gd) return null;
  if (gd.refused) return { remote: null, repo: null, notRead: true };
  const remote = refuse(gd) ? undefined : remoteOf(gd, refuse);
  return remote === undefined ? { remote: null, repo: null, notRead: true } : { remote, repo: remote ? repoOf(remote) : null };
}

/* `opts.refuse(path)`, when given, names places this must not open (macOS's privacy-prompted folders, #2125). It is
   asked about every path before it is touched: the .git, a gitdir or commondir it names, the config read, and each
   lockfile and agent file, any of which can be a link into one. A checkout whose git files are refused answers
   `git: { remote: null, repo: null, notRead: true }`. */
function detect(dir, opts) {
  const out = { git: null, packageManagers: [], agentSetup: [] };
  if (typeof dir !== 'string' || !dir) return out;
  out.git = gitOf(dir, opts);
  const refuse = (opts && typeof opts.refuse === 'function') ? opts.refuse : () => false;
  const has = (file) => { const at = path.join(dir, file); return okTo(refuse, at) && exists(at); };
  const seen = new Set();
  for (const [file, tool] of PACKAGE_FILES) {
    if (seen.has(tool) || !has(file)) continue;
    seen.add(tool);
  }
  // package.json with no JavaScript lockfile is npm's.
  if (![...seen].some((t) => JS_LOCKS.has(t)) && has('package.json')) seen.add('npm');
  out.packageManagers = [...seen];
  for (const [file, label] of AGENT_FILES) if (has(file)) out.agentSetup.push(label);
  return out;
}

/* One line for a person or an agent: "git (origin github.com/a/b), npm, has its own agent setup (CLAUDE.md)". */
function describe(d) {
  const parts = [];
  if (d && d.git) parts.push(d.git.remote ? `git, remote ${d.git.remote}` : d.git.notRead ? 'git, remote not read' : 'git, no remote');
  if (d && d.packageManagers && d.packageManagers.length) parts.push(d.packageManagers.join(', '));
  if (d && d.agentSetup && d.agentSetup.length) parts.push(`its own agent setup (${d.agentSetup.join(', ')})`);
  return parts.length ? parts.join('; ') : 'no git, package manager or agent setup found';
}

module.exports = { detect, gitOf, describe, repoOf, safeRemote, linkLeadsOffMachine, PACKAGE_FILES, AGENT_FILES };
