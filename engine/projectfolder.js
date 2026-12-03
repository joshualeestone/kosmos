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
/* No path a folder's files lead to is followed to another computer (kosmos#9761 reviews 9, 10, 11): a share
   (\\host\share, //host/share, \\?\UNC\...), a namespace that cannot be placed, or a network automount on a Mac or
   Linux (/net/<host>, /Network/Servers/<host>, as engine/fileprint.js reads them). Following one reaches that host
   (over SMB, an NTLM handshake on Windows), the contact #7331 refuses before a project is made; here it would be
   named by a file in the folder, a gitdir or commondir it writes, or a link, or a chain of links. The spelling is
   classified, and the path walked one component at a time with each link's own text checked BEFORE it is followed
   (lstat and readlink only), so the check itself never leaves this computer. */
const NET_MOUNT = /^\/(?:net|network\/servers)(?:\/|$)/i;
const offMachine = (s) => {
  const t = String(s);
  if (NET_MOUNT.test(t.replace(/\\/g, '/'))) return true;
  const k = require('./winpath').classify(t).kind;
  return k === 'share' || k === 'unplaceable' || k === 'no-file-namespace';
};
/* ONE walk for both questions (kosmos#9771 review 5): is this on another computer, and is it a place the caller must
   not open (`stopAt`, a check on a path's spelling that touches nothing, such as macOS's privacy-prompted folders).
   Both are asked of every component, and of every link's own text, BEFORE that component is lstat'ed, so neither
   check can touch what the other protects. Two separate walks could not be ordered safely: each lstats what only the
   other knows to refuse. Returns 'off', 'stop' (a refused place, or a loop of links) or false. */
function walkLink(p, stopAt) {
  const k = resolveWalk(p, stopAt).kind;
  return k === 'off' ? 'off' : k ? 'stop' : false;
}
/* A path's components as written, NOT normalized: path.resolve folds `sub/..` away as text without asking whether `sub`
   is a link, and the OS then follows `sub` (kosmos#9771 review 6). Backslash separates only on Windows. */
function rawParts(s, pm = path) {
  const t = String(s);
  const abs = pm.isAbsolute(t);
  const root = abs ? pm.parse(t).root : null;
  return { root, parts: (abs ? t.slice(root.length) : t).split(pm.sep === '\\' ? /[\\/]+/ : /\/+/).filter(Boolean) };
}
/* macOS reaches any folder through /.nofollow/<path>, /.resolve/<path> or /.vol/<dev>/<inode>, spellings no protected
   prefix matches (kosmos#9771 review 7); no project is ever spelled that way, so they are refused at the root. */
const ALIAS_ROOTS = new Set(['.nofollow', '.resolve', '.vol']);
const WIN = path.sep === '\\';
/* The walk itself: { kind: 'off' | 'stop' | 'loop' | null, real }. `real` is where the path leads (every component
   checked, none a link), or null when a component is missing. A `..` steps back from that checked part only. */
function resolveWalk(p, stopAt) {
  const stop = typeof stopAt === 'function' ? stopAt : () => false;
  if (offMachine(p)) return { kind: 'off', real: null };
  let { root, parts } = rawParts(p);
  let done = root === null ? process.cwd() : root;
  let hops = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const c = parts[i];
    if (c === '.') continue;
    if (c === '..') { done = path.dirname(done); continue; }
    if (done === path.parse(done).root && ALIAS_ROOTS.has(c.toLowerCase())) return { kind: 'stop', real: null };
    const next = path.join(done, c);
    if (offMachine(next)) return { kind: 'off', real: null };
    if (stop(next)) return { kind: 'stop', real: null };
    let st;
    try { st = fs.lstatSync(next); } catch { return { kind: null, real: null }; }   // a missing component leads nowhere
    if (st.isSymbolicLink()) {
      if (++hops > 40) return { kind: 'loop', real: null };   // a loop of links: do not chase it, and do not open it
      let to;
      // A link that cannot be read is not followed by anyone here: refused, not cleared (review 7).
      try { to = fs.readlinkSync(next); } catch { return { kind: 'stop', real: null }; }
      if (offMachine(to)) return { kind: 'off', real: null };
      // On Windows a drive-relative text (C:foo) depends on that drive's current folder, which this cannot know.
      if (WIN && /^[A-Za-z]:(?![\\/])/.test(to)) return { kind: 'stop', real: null };
      const r = rawParts(to);
      // A relative text is read from the folder the link is in; a root-relative one (\foo) from that folder's drive.
      if (r.root !== null) done = (WIN && /^[\\/]$/.test(r.root)) ? path.parse(done).root : r.root;
      parts = r.parts.concat(parts.slice(i + 1));
      i = -1;
      continue;
    }
    done = next;
  }
  if (offMachine(done)) return { kind: 'off', real: null };
  if (stop(done)) return { kind: 'stop', real: null };
  return { kind: null, real: done };
}
const leadsOffMachine = (p) => walkLink(p, null) === 'off';
/* Callers have already walked the path (refusal), so this only asks whether it is there. */
function exists(p) { try { fs.statSync(p); return true; } catch { return false; } }
/* Why a path may not be opened: 'off', 'stop' or false. A refuse that carries its spelling check as `stopAt` gets the
   one walk; a plain function is asked after the off-machine walk (it can only add refusals). */
function refusal(refuse, p) {
  if (refuse && typeof refuse.stopAt === 'function') return walkLink(p, refuse.stopAt);
  const w = walkLink(p, null);
  if (w) return w;
  return refuse(p) ? 'stop' : false;
}
const okTo = (refuse, p) => !refusal(refuse, p);
const refusedAs = (k) => (k === 'off' ? { refused: true, offMachine: true } : { refused: true });

/* The folder's git directory: `.git` is a directory in a normal clone, and a file ("gitdir: <path>") in a worktree or
   a submodule. Null when the folder is not a git checkout. */
function gitDir(dir, refuse) {
  const dot = path.join(dir, '.git');
  const r = refusal(refuse, dot);
  if (r) return refusedAs(r);
  let st;
  try { st = fs.statSync(dot); } catch { return null; }
  if (st.isDirectory()) return dot;
  if (!st.isFile()) return null;
  let text;
  try { text = fs.readFileSync(dot, 'utf8').slice(0, 4096); } catch { return null; }
  const m = /^gitdir:\s*(.+?)\s*$/m.exec(text);
  if (!m) return null;
  const gd = path.resolve(dir, m[1]);
  if (offMachine(m[1])) return refusedAs('off');
  const r2 = refusal(refuse, gd);
  return r2 ? refusedAs(r2) : gd;
}

/* A worktree's own gitdir holds no config: `commondir` points at the main repository's, which does. Null when that is
   a place the caller may not open. */
function configFile(gd, refuse) {
  const own = path.join(gd, 'config');
  const r = refusal(refuse, own);
  if (r) return refusedAs(r);
  if (exists(own)) return own;
  const cd = path.join(gd, 'commondir');
  const r2 = refusal(refuse, cd);
  if (r2) return refusedAs(r2);
  try {
    const common = fs.readFileSync(cd, 'utf8').trim();
    if (common && offMachine(common)) return refusedAs('off');
    if (common) {
      const at = path.resolve(gd, common);
      // The file opened is asked about too: the main repository's config can itself be a link into Documents.
      const r3 = refusal(refuse, at) || refusal(refuse, path.join(at, 'config'));
      return r3 ? refusedAs(r3) : path.join(at, 'config');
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
  else if (/^[^@/\s]+@[^:/\s]+:/.test(s)) s = s.split(/\s/)[0];   // user@host:path
  // Anything else (a local path, ext::, plain words) is shown only when it holds no space: a path with one is said
  // to be a path, never printed, so a folder's own config cannot put a sentence in Kosmos's voice (review 11).
  else if (/\s/.test(s)) s = 'a folder on this computer';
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
  if (file && file.refused) return file;   // not read, and why: see gitOf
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
  const notRead = (x) => (x.offMachine ? { remote: null, repo: null, notRead: true, offMachine: true } : { remote: null, repo: null, notRead: true });
  if (gd.refused) return notRead(gd);
  const remote = remoteOf(gd, refuse);
  if (remote && remote.refused) return notRead(remote);
  return { remote, repo: remote ? repoOf(remote) : null };
}

/* `opts.refuse(path)`, when given, names places this must not open (macOS's privacy-prompted folders, #2125). It is
   asked about every path before it is touched: the .git, a gitdir or commondir it names, the config read, and each
   lockfile and agent file, any of which can be a link into one. A checkout whose git files are refused answers
   `git: { remote: null, repo: null, notRead: true }`. */
function detect(dir, opts) {
  const out = { git: null, packageManagers: [], agentSetup: [] };
  if (typeof dir !== 'string' || !dir) return out;
  // A folder on another computer is not read at all, and says so: reading it contacts that host (#7331), and its .git
  // would otherwise read as a git checkout whose remote was refused (kosmos#9761 review 13).
  if (walkLink(dir, opts && opts.refuse && opts.refuse.stopAt) === 'off') return { ...out, offMachine: true };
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
  if (d && d.git) parts.push(d.git.remote ? `git, remote ${d.git.remote}` : d.git.offMachine ? 'git, on another computer' : d.git.notRead ? 'git, remote not read' : 'git, no remote');
  if (d && d.packageManagers && d.packageManagers.length) parts.push(d.packageManagers.join(', '));
  if (d && d.agentSetup && d.agentSetup.length) parts.push(`its own agent setup (${d.agentSetup.join(', ')})`);
  return parts.length ? parts.join('; ') : 'no git, package manager or agent setup found';
}

module.exports = { detect, gitOf, describe, repoOf, safeRemote, offMachine, leadsOffMachine, walkLink, resolveWalk, rawParts, PACKAGE_FILES, AGENT_FILES };
