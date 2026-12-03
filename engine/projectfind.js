'use strict';
/**
 * kosmos#9761: find a person's existing project folder by the name they call it, so an agent never searches the disk
 * by hand. From an outside install's feedback (12-02): a person named a project by a nickname, with a GitHub repo and
 * a folder somewhere, and the agent had no way to find it.
 *
 *   find(name, opts) -> { candidates: [{ dir, why: [...], match, detected, kosmosProject, notOpened }], lookedIn, bounded }
 *
 * Where it looks, in this order, and nowhere else:
 *   1. Kosmos's own projects (name and folder).
 *   2. The folders Claude has worked in, from the `cwd` its transcripts record under `<config root>/projects`.
 *   3. A bounded walk of the same roots the agent discovery scan uses (engine/discover.js `defaultScanRoots`), which
 *      skips the same names and every dot folder, and stops descending at a git checkout.
 *
 * 🛑 #2125 HOLDS: on a Mac, Desktop, Documents and Downloads are never opened by this. Opening anything inside them
 * raises a macOS privacy prompt. A folder there that Claude's history names is returned with `notOpened: true` and no
 * detection, so the agent can still offer it, and the screen or CLI says why it was not looked inside.
 *
 * A name matches a candidate when, with case and every non-letter-or-digit ignored, it equals (or, for names of three
 * characters or more, is contained in) the folder's name, the repository name in its git remote, or the Kosmos project's
 * name. `match` is 3 for an exact folder or project name, 2 for an exact repository name only, 1 for a partial match.
 *
 * Read only; never throws for a folder it cannot read.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const projectfolder = require('./projectfolder');

const LIMITS = Object.freeze({ MAX_DIRS: 6000, MAX_MS: 4000, MAX_CANDIDATES: 20, HISTORY_READ: 65536 });

function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }

/* 2 = exact, 1 = contains (three characters or more), 0 = no match. */
function score(query, value) {
  const q = norm(query), v = norm(value);
  if (!q || !v) return 0;
  if (q === v) return 2;
  return q.length >= 3 && v.includes(q) ? 1 : 0;
}

/* The macOS folders whose contents raise a privacy prompt when read (#2125). Compared case-insensitively, since the
   default Mac volume is. Off a Mac nothing is protected this way. */
function protectedDirs(home, platform) {
  if (platform !== 'darwin') return [];
  return ['Desktop', 'Documents', 'Downloads'].map((n) => path.join(home, n).toLowerCase() + path.sep);
}
function isProtected(dir, prot) {
  const d = String(dir).toLowerCase() + path.sep;
  return prot.some((p) => d.startsWith(p));
}

/* The `cwd` of the newest transcript in each of Claude's per-folder records. The folder NAME is not the path (dashes
   and slashes both become dashes, see discover.js), so the transcript's own line is read, from its first 64 KB. */
function historyDirs(configRoots) {
  const out = new Set();
  for (const root of configRoots) {
    let names;
    try { names = fs.readdirSync(path.join(root, 'projects')); } catch { continue; }
    for (const name of names) {
      const dir = path.join(root, 'projects', name);
      let newest = null, at = -1;
      let files;
      try { files = fs.readdirSync(dir); } catch { continue; }
      for (const f of files) {
        if (!f.endsWith('.jsonl')) continue;
        let st; try { st = fs.statSync(path.join(dir, f)); } catch { continue; }
        if (st.mtimeMs > at) { at = st.mtimeMs; newest = path.join(dir, f); }
      }
      if (!newest) continue;
      let text = '';
      try {
        const fd = fs.openSync(newest, 'r');
        try { const buf = Buffer.alloc(LIMITS.HISTORY_READ); const n = fs.readSync(fd, buf, 0, buf.length, 0); text = buf.subarray(0, n).toString('utf8'); }
        finally { fs.closeSync(fd); }
      } catch { continue; }
      const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(text);
      if (!m) continue;
      try { out.add(JSON.parse('"' + m[1] + '"')); } catch { /* not a string */ }
    }
  }
  return [...out];
}

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

/* The walk is synchronous; every TURN_EVERY folders the board gets a turn, as engine/find.js does, so one search never
   holds every other request for its whole length. */
const TURN_EVERY = 40;
const turn = () => new Promise((r) => setImmediate(r));

async function find(name, opts) {
  const o = opts || {};
  const home = o.home || os.homedir();
  const platform = o.platform || process.platform;
  const prot = protectedDirs(home, platform);
  const deadline = Date.now() + (o.maxMs || LIMITS.MAX_MS);
  const maxDirs = o.maxDirs || LIMITS.MAX_DIRS;
  const isScanSkip = o.isScanSkip || require('./discover').isScanSkip;
  const byDir = new Map();
  const lookedIn = [];
  const bounded = { dirs: false, time: false, count: false, visited: 0 };
  const caseFold = platform === 'darwin' || platform === 'win32';
  const key = (d) => (caseFold ? path.resolve(d).toLowerCase() : path.resolve(d));

  /* Record a candidate if it matches. `extra` names a Kosmos project that already uses the folder. */
  function consider(dir, why, extra) {
    if (!dir || typeof dir !== 'string') return;
    const k = key(dir);
    const notOpened = isProtected(dir, prot);
    let detected = null, repo = null;
    if (!notOpened) {
      if (!isDir(dir)) return;
      detected = projectfolder.detect(dir);
      repo = detected.git && detected.git.repo ? detected.git.repo.split('/').pop() : null;
    }
    /* The folder's own name or the project's name counts most; a repository name alone (a worktree or a backup copy
       of the same repository is named otherwise) one less. */
    const own = Math.max(score(name, path.basename(dir)), extra && extra.name ? score(name, extra.name) : 0);
    const viaRepo = repo ? score(name, repo) : 0;
    const s = Math.max(own === 2 ? 3 : own, viaRepo);
    if (s === 0) return;
    const had = byDir.get(k);
    if (had) {
      if (!had.why.includes(why)) had.why.push(why);
      had.match = Math.max(had.match, s);
      if (extra && !had.kosmosProject) had.kosmosProject = extra;
      return;
    }
    byDir.set(k, { dir, why: [why], match: s, detected, notOpened, kosmosProject: extra || null });
  }

  // 1. Kosmos projects.
  lookedIn.push('Kosmos projects');
  for (const p of (o.projects || [])) {
    if (p && typeof p.folder === 'string') consider(p.folder, 'a Kosmos project', { id: p.id, name: p.name });
  }
  // 2. Folders Claude has worked in.
  lookedIn.push("folders Claude has worked in");
  let n = 0;
  for (const d of historyDirs(o.configRoots || [])) {
    consider(d, 'Claude has worked here');
    if (++n % TURN_EVERY === 0) await turn();
  }
  // 3. A bounded walk.
  const roots = (o.roots || []).filter((r) => r && r.dir && !isProtected(r.dir, prot));
  /* A long list of every walked folder says less than its summary. */
  const underHome = roots.filter((r) => r.dir.toLowerCase().startsWith(home.toLowerCase() + path.sep));
  if (underHome.length > 3) lookedIn.push(`${underHome.length} folders in ${home} (except Library and other system folders), up to ${Math.max(...underHome.map((r) => (Number.isFinite(r.maxDepth) ? r.maxDepth : 5)))} deep`);
  else for (const r of underHome) lookedIn.push(r.dir);
  for (const r of roots) if (!underHome.includes(r)) lookedIn.push(r.dir);
  const stack = roots.map((r) => ({ dir: r.dir, depth: 0, max: Number.isFinite(r.maxDepth) ? r.maxDepth : 5 })).reverse();
  const seen = new Set();
  while (stack.length) {
    if (bounded.visited >= maxDirs) { bounded.dirs = true; break; }
    if (Date.now() > deadline) { bounded.time = true; break; }
    const { dir, depth, max } = stack.pop();
    let st; try { st = fs.statSync(dir); } catch { continue; }
    const id = st.dev + ':' + st.ino;
    if (seen.has(id)) continue;
    seen.add(id);
    bounded.visited += 1;
    if (bounded.visited % TURN_EVERY === 0) await turn();
    if (depth > 0) consider(dir, 'found on this computer');
    // A git checkout is a project: its insides are not separate projects.
    if (depth > 0 && fs.existsSync(path.join(dir, '.git'))) continue;
    if (depth >= max) continue;
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (let i = ents.length - 1; i >= 0; i -= 1) {
      const e = ents[i];
      if (!e.isDirectory() || e.name.startsWith('.') || isScanSkip(e.name)) continue;   // never follows a symlink
      const child = path.join(dir, e.name);
      if (isProtected(child, prot)) continue;
      stack.push({ dir: child, depth: depth + 1, max });
    }
  }

  /* Best first: how well the name matched, then a folder Kosmos or Claude already knows, then one with a git remote,
     then the shorter path (a copy nested inside a tool's work folder is rarely the one a person means). */
  const known = (c) => (c.kosmosProject ? 2 : 0) + (c.why.includes('Claude has worked here') ? 1 : 0);
  const remote = (c) => (c.detected && c.detected.git && c.detected.git.remote ? 1 : 0);
  const all = [...byDir.values()].sort((a, b) => (b.match - a.match) || (known(b) - known(a))
    || (remote(b) - remote(a)) || (a.dir.length - b.dir.length) || a.dir.localeCompare(b.dir));
  const cap = o.maxCandidates || LIMITS.MAX_CANDIDATES;
  if (all.length > cap) bounded.count = true;
  const notLooked = prot.length ? ['Desktop', 'Documents', 'Downloads'].map((n) => path.join(home, n)) : [];
  return { candidates: all.slice(0, cap), lookedIn, notLookedIn: notLooked, bounded };
}

/* The real sources, for the route: the store's projects, Claude's config roots and the discovery roots. The sandbox
   refusal discover.scan applies holds here too: a fixture with an inconsistent sandbox walks nothing of the real home. */
async function findOnThisComputer(name, extra) {
  const status = require('./status');
  const discover = require('./discover');
  let projects = [];
  try { projects = require('./projects').readAll(); } catch { projects = []; }
  let configRoots = [];
  try { configRoots = status.configRoots(); } catch { configRoots = []; }
  let roots = [];
  const env = process.env.AGENT_WORKFORCE_SCAN_ROOTS;
  if (env) roots = env.split(path.delimiter).filter(Boolean).map((dir) => ({ dir, maxDepth: 5 }));
  else if (!status.sandboxIsInconsistent()) {
    roots = discover.defaultScanRoots().filter((r) => r.maxDepth > 0);
    // Visual Studio's default clone folder on Windows.
    if (process.platform === 'win32') roots.push({ dir: path.join(os.homedir(), 'source', 'repos'), maxDepth: 3 });
  }
  return find(name, { projects, configRoots, roots, ...(extra || {}) });
}

/* What `kosmos project find` prints, on Mac and Windows alike (both ask for ?as=text), so the two never drift. */
function quoteArg(s) { return '"' + String(s).replace(/(["\\$`])/g, '\\$1') + '"'; }
function textOf(name, r) {
  const lines = [];
  const c = (r && r.candidates) || [];
  if (!c.length) lines.push(`No folder that could be "${name}" was found.`);
  else lines.push(`Folders that could be "${name}", best match first:`);
  c.forEach((x, i) => {
    lines.push(`  ${i + 1}. ${x.dir}`);
    if (x.notOpened) lines.push('     not looked inside: macOS asks the person before anything opens this folder.');
    else lines.push('     ' + projectfolder.describe(x.detected));
    lines.push('     why: ' + x.why.join('; '));
    if (x.detected && x.detected.agentSetup.length) {
      lines.push('     it has its own agent setup: work with it, do not replace it.');
    }
    if (x.kosmosProject) lines.push(`     already a Kosmos project: kosmos project show ${x.kosmosProject.id}`);
    else lines.push(`     to make it a project: kosmos project create ${quoteArg(path.basename(x.dir))} ${quoteArg(x.dir)}`);
  });
  lines.push('Looked in: ' + ((r && r.lookedIn) || []).join(', ') + '.');
  if (r && r.notLookedIn && r.notLookedIn.length) {
    lines.push('Not looked in: ' + r.notLookedIn.join(', ') + ' (macOS asks the person first). If the folder is there, ask the person for its path.');
  }
  const b = (r && r.bounded) || {};
  if (b.dirs || b.time) lines.push('The search stopped early (it looks at ' + LIMITS.MAX_DIRS + ' folders or ' + (LIMITS.MAX_MS / 1000) + ' s at most), so a folder may have been missed.');
  if (b.count) lines.push('More folders matched than are shown: try a fuller name.');
  return lines.join('\n') + '\n';
}

module.exports = { find, findOnThisComputer, textOf, norm, score, LIMITS };
