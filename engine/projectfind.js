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
 * A name matches a candidate when, with case and everything but letters and digits (in any script) ignored, it equals (or, for names of three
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

/* The walk is synchronous; every TURN_EVERY folders the board gets a turn, as engine/find.js does, so one search never
   holds every other request for its whole length. */
const TURN_EVERY = 40;
const turn = () => new Promise((r) => setImmediate(r));

/* Letters and digits in any script, so a name in Cyrillic or Japanese matches too; everything else is ignored. */
function norm(s) { return String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); }

/* 2 = exact, 1 = contains (three characters or more), 0 = no match. */
function score(query, value) {
  const q = norm(query), v = norm(value);
  if (!q || !v) return 0;
  if (q === v) return 2;
  return q.length >= 3 && v.includes(q) ? 1 : 0;
}

/* The macOS places whose contents raise a privacy prompt when read (#2125): Desktop, Documents and Downloads; the
   whole of ~/Library, which holds iCloud Drive (Mobile Documents, CloudStorage) and other apps' data; and /Volumes,
   where other drives are. Compared case-insensitively, since the default Mac volume is. Off a Mac nothing is protected
   this way. */
function protectedDirs(home, platform) {
  if (platform !== 'darwin') return [];
  // The same places through the data volume (/System/Volumes/Data/Users/...), which reaches them by real folders, not
  // links, so following links never brings a path there round to the home spelling (kosmos#9761 review 7).
  // path.posix: this list exists only for a Mac, so it is a Mac path on any host (a Windows test host joined it with \).
  return ['Desktop', 'Documents', 'Downloads', 'Library'].map((n) => path.posix.join(home, n).toLowerCase() + '/')
    .flatMap((h) => [h, '/system/volumes/data' + h])
    .concat(['/volumes/']);
}
function isProtected(dir, prot) {
  const d = String(dir).toLowerCase().replace(/\/+$/, '') + '/';
  return prot.some((p) => d.startsWith(p));
}
const NOT_LOOKED_IN = ['Desktop', 'Documents', 'Downloads'];
/* Windows's own per-user data: thousands of folders an app made, never a project, which would use up the walk before it
   reached the clone folders (kosmos#9761 review 5). discover.js's skip list is the Mac's. */
const WIN_SKIP = new Set(['appdata']);

/* Whether a path of any kind (a file, a folder, a gitdir named in a .git file) leads into a protected place, worked
   out as placeOf does: one component at a time, from each link's own text, comparing before touching. A missing
   component leads nowhere (false). */
/* A path's root and the components below it (kosmos#9761 review 7). Split from the root, not on the separator: on
   Windows, C:\Users\a split on \ keeps "C:" as a component, and joining it to the root C:\ gave C:\C:, which lstat
   never finds, so every folder read as missing and find offered only Kosmos projects. A UNC share's root
   (\\host\share\) is one root the same way. `pm` is the path module, so a test can give path.win32. */
function rootAndParts(p, pm = path) {
  const full = pm.resolve(p);
  const root = pm.parse(full).root;
  return { root, parts: pm.relative(root, full).split(pm.sep).filter(Boolean) };
}
function leadsProtected(p, prot) {
  if (!prot.length) return false;
  let { root: done, parts } = rootAndParts(p);
  let hops = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const next = path.join(done, parts[i]);
    if (isProtected(next, prot)) return true;
    let st;
    try { st = fs.lstatSync(next); } catch { return false; }
    if (st.isSymbolicLink()) {
      if (++hops > 40) return true;   // a loop of links: do not chase it, and do not open it
      let to;
      try { to = path.resolve(done, fs.readlinkSync(next)); } catch { return false; }
      ({ root: done, parts } = rootAndParts(path.join(to, ...parts.slice(i + 1))));
      i = -1;
      continue;
    }
    done = next;
  }
  return false;
}

/* Where a path really leads, worked out one component at a time from each link's own text, so a link anywhere in it
   (`~/work -> ~/Documents/work`, or the folder itself) is seen BEFORE anything under a protected place is touched:
   a protected component is never lstat'ed, only compared. Returns { protected: true } when it leads into one,
   { real } (the resolved path) when it is a folder, and null when it is missing, not a folder or unreadable. */
function placeOf(dir, prot) {
  /* Never another computer (kosmos#9761 review 12): a history cwd or a walk root spelled as a share or a network
     automount, or reached through a link to one, is not touched, since reading it contacts that host (#7331). */
  if (projectfolder.offMachine(dir)) return null;
  // Nothing is protected off a Mac: where it leads is its real path, and no component needs comparing first.
  if (!prot.length) {
    if (projectfolder.leadsOffMachine(dir)) return null;
    try { const real = fs.realpathSync(dir); return fs.statSync(real).isDirectory() ? { protected: false, real } : null; } catch { return null; }
  }
  let { root: done, parts } = rootAndParts(dir);
  let hops = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const next = path.join(done, parts[i]);
    if (isProtected(next, prot)) return { protected: true };
    if (projectfolder.offMachine(next)) return null;
    let st;
    try { st = fs.lstatSync(next); } catch { return null; }
    if (st.isSymbolicLink()) {
      if (++hops > 40) return null;
      let to;
      let raw;
      try { raw = fs.readlinkSync(next); } catch { return null; }
      if (projectfolder.offMachine(raw)) return null;
      to = path.resolve(done, raw);
      ({ root: done, parts } = rootAndParts(path.join(to, ...parts.slice(i + 1))));
      i = -1;
      continue;
    }
    done = next;
  }
  if (isProtected(done, prot)) return { protected: true };
  try { return fs.statSync(done).isDirectory() ? { protected: false, real: done } : null; } catch { return null; }
}

/* The `cwd` of the newest transcript in each of Claude's per-folder records. The folder NAME is not the path (dashes
   and slashes both become dashes, see discover.js), so the transcript's own line is read, from its first 64 KB.
   Accounts can share one projects folder through a link (as discover.js says), so each is read once, by its real
   path. The board gets a turn every TURN_EVERY folders, and the read stops at `deadline` (it shares the walk's). */
async function historyDirs(configRoots, deadline, bounded, prot) {
  const out = new Set();
  const seenRoots = new Set();
  let n = 0;
  for (const root of configRoots) {
    /* Another computer first (kosmos#9771 review 1): the Mac privacy check walks a link's target with lstat, which on a
       mounted /net would already reach the other host. */
    if (projectfolder.leadsOffMachine(path.join(root, 'projects'))) continue;   // a config root linked to another computer
    if (leadsProtected(path.join(root, 'projects'), prot)) continue;   // nor one linked into iCloud Drive
    let real;
    try { real = fs.realpathSync(path.join(root, 'projects')); } catch { continue; }
    if (seenRoots.has(real)) continue;
    seenRoots.add(real);
    let names;
    try { names = fs.readdirSync(real); } catch { continue; }
    for (const name of names) {
      if (++n % TURN_EVERY === 0) await turn();
      if (Date.now() > deadline) { bounded.time = true; return [...out]; }
      const dir = path.join(real, name);
      if (projectfolder.leadsOffMachine(dir)) continue;   // nor a per-folder link to another computer (#9771)
      if (leadsProtected(dir, prot)) continue;   // Claude writes real folders here; a link into Documents is not opened
      let newest = null, at = -1;
      let files;
      try { files = fs.readdirSync(dir); } catch { continue; }
      for (const f of files) {
        if (!f.endsWith('.jsonl')) continue;
        if (++n % (TURN_EVERY * 10) === 0) {
          await turn();
          if (Date.now() > deadline) { bounded.time = true; return [...out]; }
        }
        // lstat: a transcript that is a link (into Documents, say) is not followed.
        let st; try { st = fs.lstatSync(path.join(dir, f)); } catch { continue; }
        if (!st.isFile()) continue;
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
      // Only an absolute path names a folder; a relative one would be read against the board's own folder (review 12).
      try { const v = JSON.parse('"' + m[1] + '"'); if (typeof v === 'string' && path.isAbsolute(v)) out.add(v); } catch { /* not a string */ }
    }
  }
  return [...out];
}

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
    const place = placeOf(dir, prot);
    /* One entry per folder by where it really leads (kosmos#9761 review 3): ~/work/x reached through a link and the real path a
       Kosmos project stores are one folder, not a project and a "make it a project" line. */
    const k = key(place && place.real ? place.real : dir);
    /* The folder's own name or the project's name counts most; a repository name alone (a worktree or a backup copy
       of the same repository is named otherwise) one less. The name and the git remote are scored first, so a folder
       that cannot match never has its lockfiles and agent files read (kosmos#9761 review 2: a full read of every walked
       folder spent the deadline on non-matches). */
    const own = Math.max(score(name, path.basename(dir)), extra && extra.name ? score(name, extra.name) : 0);
    /* Every path detect touches is checked first, by where it leads: a .git, CLAUDE.md or lockfile inside the folder
       can itself be a link into Documents or iCloud Drive (kosmos#9761 review 3), and so can a gitdir or commondir it names. */
    const refuse = (p2) => leadsProtected(p2, prot);
    let notOpened = !!(place && place.protected);
    let git = null;
    if (place && !notOpened) git = projectfolder.gitOf(dir, { refuse });
    const repo = git && git.repo ? git.repo.split('/').pop() : null;
    const s = Math.max(own === 2 ? 3 : own, repo ? score(name, repo) : 0);
    if (s === 0) return;
    const had = byDir.get(k);
    if (had) {
      if (!had.why.includes(why)) had.why.push(why);
      had.match = Math.max(had.match, s);
      if (extra && !had.kosmosProject) had.kosmosProject = extra;
      return;
    }
    let detected = null, missing = false, offMachine = false;
    if (!place) {
      if (!extra) return;   // a missing folder is worth saying only for a Kosmos project, whose name the person knows
      // placeOf refuses another computer without touching it, so that is said as such, not as gone (review 13).
      if (projectfolder.offMachine(dir) || projectfolder.leadsOffMachine(dir)) offMachine = true;
      else missing = true;
    }
    /* The full read (lockfiles, agent files) waits until the candidates are ranked and capped (kosmos#9771): a short
       name can match hundreds of folders, and reading every one spent the deadline on folders nobody is shown. The
       ranking needs only the remote, which gitOf above already read. */
    byDir.set(k, { dir, why: [why], match: s, detected, notOpened, missing, offMachine, kosmosProject: extra || null,
      git, readLater: !!place && !notOpened, refuse });
  }

  // 1. Kosmos projects.
  lookedIn.push('Kosmos projects');
  for (const p of (o.projects || [])) {
    if (p && typeof p.folder === 'string') consider(p.folder, 'a Kosmos project', { id: p.id, name: p.name });
  }
  // 2. Folders Claude has worked in (not offered to a caller that may not read Claude's records: `noHistory`).
  if (!o.noHistory) {
    lookedIn.push('folders Claude has worked in');
    let n = 0;
    for (const d of await historyDirs(o.configRoots || [], deadline, bounded, prot)) {
      consider(d, 'Claude has worked here');
      if (++n % TURN_EVERY === 0) await turn();
    }
  }
  // 3. A bounded walk.
  /* A root that is a link into a protected place, or under one, is dropped: discover.js follows a linked curated root
     once, for the external-drive case, and this must not (kosmos#9761 review 2). */
  const roots = (o.roots || []).filter((r) => { if (!r || !r.dir) return false; const pl = placeOf(r.dir, prot); return !!(pl && pl.real); });
  /* A long list of every walked folder says less than its summary. */
  const underHome = roots.filter((r) => r.dir.toLowerCase().startsWith(home.toLowerCase() + path.sep));
  if (underHome.length > 3) lookedIn.push(`${underHome.length} folders in ${home} (except system and build folders), up to ${Math.max(...underHome.map((r) => (Number.isFinite(r.maxDepth) ? r.maxDepth : 5)))} deep`);
  else for (const r of underHome) lookedIn.push(r.dir);
  for (const r of roots) if (!underHome.includes(r)) lookedIn.push(r.dir);
  const stack = roots.map((r) => ({ dir: r.dir, depth: 0, max: Number.isFinite(r.maxDepth) ? r.maxDepth : 5 })).reverse();
  const seen = new Set();
  while (stack.length) {
    if (bounded.visited >= maxDirs) { bounded.dirs = true; break; }
    if (Date.now() > deadline) { bounded.time = true; break; }
    const { dir, depth, max } = stack.pop();
    // bigint, as discover.js's walk does: an NTFS file id is 64 bits, and as a Number two folders can share one.
    let st; try { st = fs.statSync(dir, { bigint: true }); } catch { continue; }
    const id = st.dev.toString() + ':' + st.ino.toString();
    if (seen.has(id)) continue;
    seen.add(id);
    bounded.visited += 1;
    if (bounded.visited % TURN_EVERY === 0) await turn();
    /* A root is a candidate too (kosmos#9761 review 5): every top-level home folder is its own root, so a repository
       cloned straight into the home folder (~/moonbeam) is one, and it was never offered. */
    consider(dir, 'found on this computer');
    // A git checkout is a project: its insides are not separate projects. lstat, so a linked .git is not followed.
    if ((() => { try { fs.lstatSync(path.join(dir, '.git')); return true; } catch { return false; } })()) continue;
    if (depth >= max) continue;
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (let i = ents.length - 1; i >= 0; i -= 1) {
      const e = ents[i];
      if (!e.isDirectory() || e.name.startsWith('.') || isScanSkip(e.name) || (platform === 'win32' && WIN_SKIP.has(e.name.toLowerCase()))) continue;   // never follows a symlink
      const child = path.join(dir, e.name);
      if (isProtected(child, prot)) continue;
      stack.push({ dir: child, depth: depth + 1, max });
    }
  }

  /* Best first: how well the name matched, then a folder Kosmos or Claude already knows, then one with a git remote,
     then the shorter path (a copy nested inside a tool's work folder is rarely the one a person means). */
  const known = (c) => (c.kosmosProject ? 2 : 0) + (c.why.includes('Claude has worked here') ? 1 : 0);
  const remote = (c) => (c.git && c.git.remote ? 1 : 0);
  const all = [...byDir.values()].sort((a, b) => (b.match - a.match) || (known(b) - known(a))
    || (remote(b) - remote(a)) || (a.dir.length - b.dir.length) || a.dir.localeCompare(b.dir));
  const cap = o.maxCandidates || LIMITS.MAX_CANDIDATES;
  if (all.length > cap) bounded.count = true;
  /* Off a Mac nothing asks, but the walk still skips the folders discover skips (Desktop, Documents, Downloads), so
     they are named as not looked in rather than left silent (review 13). */
  const notLooked = prot.length ? NOT_LOOKED_IN.map((n) => path.join(home, n)).concat(['iCloud Drive', 'other drives'])
    : NOT_LOOKED_IN.filter((n) => isScanSkip(n)).map((n) => path.join(home, n));
  const picked = all.slice(0, cap).map((c) => {
    const { git, readLater, refuse, ...out } = c;
    if (readLater) out.detected = projectfolder.detect(c.dir, { refuse });
    return out;
  });
  return { candidates: picked, lookedIn, notLookedIn: notLooked, notLookedWhy: prot.length ? 'mac' : 'skipped', bounded, narrow: o.narrow === true };
}

/* The real sources, for the route: the store's projects, Claude's config roots and the discovery roots. The sandbox
   refusal discover.scan applies holds here too: a fixture with an inconsistent sandbox walks nothing of the real home. */
async function findOnThisComputer(name, extra) {
  const status = require('./status');
  const discover = require('./discover');
  let projects = extra && Array.isArray(extra.projects) ? extra.projects : null;
  if (!projects) { try { projects = require('./projects').readAll(); } catch { projects = []; } }
  let configRoots = [];
  try { configRoots = status.configRoots(); } catch { configRoots = []; }
  let roots = [];
  const env = process.env.AGENT_WORKFORCE_SCAN_ROOTS;
  if (env) roots = env.split(path.delimiter).filter(Boolean).map((dir) => ({ dir, maxDepth: 5 }));
  else if (!status.sandboxIsInconsistent()) {
    roots = discover.defaultScanRoots().filter((r) => r.maxDepth > 0);
    // Visual Studio's default clone folder on Windows, first, so the walk's limits never cut it off.
    if (process.platform === 'win32') roots.unshift({ dir: path.join(os.homedir(), 'source', 'repos'), maxDepth: 3 });
    // GitHub Desktop's default clone folder on Windows, inside the Documents the walk skips (review 13).
    if (process.platform === 'win32') roots.unshift({ dir: path.join(os.homedir(), 'Documents', 'GitHub'), maxDepth: 2 });
  }
  return find(name, { configRoots, roots, ...(extra || {}), projects });
}

/* What `kosmos project find` prints, on Mac and Windows alike (both ask for ?as=text), so the two never drift. */
/* A Mac or Linux shell needs ", \\, $ and ` escaped inside double quotes. On Windows a path cannot hold a " and a
   backslash is its separator, so it is quoted as it is; but PowerShell expands $ and reads ` as an escape inside
   double quotes, and both are legal in a folder name, so such a path is single-quoted, with ' doubled, which
   PowerShell reads literally (kosmos#9761 review 8). */
/* On Windows an agent may run the line in PowerShell or in Git Bash (Claude Code's shell there), and PowerShell also
   ends a quoted string at a curly quote (U+2018 to U+201E), so a folder name could close the quote and run what follows
   (kosmos#9771 review 1). Single quotes are literal in both shells; a name holding any quote character, $ or a
   backtick has no spelling both read alike, so it gets null and no ready line. */
const WIN_UNSAFE = /['"$`\u2018-\u201e]/;
function quoteArg(s, platform) {
  const t = String(s);
  if (platform === 'win32') return WIN_UNSAFE.test(t) ? null : "'" + t + "'";
  return '"' + t.replace(/(["\\$`])/g, '\\$1') + '"';
}
/* Paths and names come from disk (a folder's name, a transcript's cwd) and are printed in Kosmos's voice, so a control,
   format or surrogate character (a newline, an escape, a bidi override) is shown as '?' and can never start a line of
   its own (kosmos#9761 review 12). A path that held one is not offered as a command to run. */
const ODD = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
const shown = (s) => String(s).replace(ODD, '?');
const isOdd = (s) => /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(String(s));
function textOf(rawName, r, opts) {
  const platform = (opts && opts.platform) || process.platform;
  const name = shown(rawName);
  const lines = [];
  const c = (r && r.candidates) || [];
  if (!c.length) lines.push(`No folder that could be "${name}" was found.`);
  else lines.push(`Folders that could be "${name}", best match first:`);
  c.forEach((x, i) => {
    lines.push(`  ${i + 1}. ${shown(x.dir)}`);
    if (x.missing) lines.push('     its folder is not on this computer any more.');
    else if (x.offMachine) lines.push('     its folder is on another computer, so it was not read.');
    else if (x.notOpened) lines.push('     not looked inside: macOS asks the person before anything opens this folder.');
    else if (x.detected && x.detected.git && x.detected.git.notRead && x.detected.git.offMachine) lines.push('     its git repository is on another computer, so its remote was not read.');
    else if (x.detected && x.detected.git && x.detected.git.notRead) lines.push('     its git repository is in a folder macOS asks about, so its remote was not read.');
    else lines.push('     ' + projectfolder.describe(x.detected));
    lines.push('     why: ' + shown(x.why.join('; ')));
    if (x.detected && x.detected.agentSetup.length) {
      lines.push('     it has its own agent setup: work with it, do not replace it.');
    }
    if (x.kosmosProject) lines.push(`     already a Kosmos project: kosmos project show ${x.kosmosProject.id}`);
    // A folder macOS asks about is the person's to make a project: an agent running the line would raise the prompt.
    else if (x.notOpened) lines.push('     to make it a project: ask the person first, since macOS will ask them before Kosmos can use it.');
    else if (isOdd(x.dir)) lines.push('     to make it a project: its path holds characters that cannot be shown, so ask the person to confirm it first.');
    else {
      // A name starting with '-' would be read as an option (kosmos#9771); the project's name is free, so drop them.
      const nm = (platform === 'win32' ? path.win32 : path.posix).basename(x.dir).replace(/^-+/, '') || 'project';
      const qn = quoteArg(nm, platform), qd = quoteArg(x.dir, platform);
      if (qn === null || qd === null) lines.push('     to make it a project: kosmos project create with its name and this path, quoted for your shell (it holds a quote, $ or `).');
      else lines.push(`     to make it a project: kosmos project create ${qn} ${qd}`);
    }
  });
  lines.push('Looked in: ' + shown(((r && r.lookedIn) || []).join(', ')) + '.');
  if (r && r.narrow) lines.push('An agent known only by its own token is shown only the Kosmos projects it is on. Ask the person for the folder\'s path, or run this where the board\'s own token is set up.');
  if (r && r.notLookedIn && r.notLookedIn.length) {
    const why = r.notLookedWhy === 'skipped' ? 'Kosmos does not search them' : 'macOS asks the person first';
    lines.push('Not looked in: ' + shown(r.notLookedIn.join(', ')) + ' (' + why + '). If the folder is there, ask the person for its path.');
  }
  const b = (r && r.bounded) || {};
  if (b.dirs || b.time) lines.push('The search stopped early (it looks at ' + LIMITS.MAX_DIRS + ' folders or ' + (LIMITS.MAX_MS / 1000) + ' s at most), so a folder may have been missed.');
  if (b.count) lines.push('More folders matched than are shown: try a fuller name.');
  return lines.join('\n') + '\n';
}

/* kosmos#9761 piece 6: what a folder just made a project already is, for the create answer. Never throws.
   The macOS rule (#2125), as it applies once the project exists. Making it has already used the folder (resolved,
   BRIEF.md written), and macOS grants Desktop, Documents and Downloads as whole folders: so a project inside one of
   them is read, since that grant is already given (piece 6 review 3: skipping it withheld the lines, and the note that
   said it did not look was false). ~/Library and other drives are granted per app and per volume, so a project there
   is not read, and the note says so (review 4). A link from the folder into any OTHER protected place is never
   followed. */
const WHOLE_GRANT = /\/(desktop|documents|downloads)\/$/;
function detectForCreate(dir, opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const home = o.home || os.homedir();
  try {
    if (typeof dir !== 'string' || !dir) return { detected: null };
    const own = [path.resolve(dir)];
    // Another computer first (CI Windows run 47125807527): realpath on a share or a network automount contacts that
    // host (#7331), so the spelling and every link on the way are asked before anything is resolved.
    if (projectfolder.leadsOffMachine(own[0])) return { detected: { git: null, packageManagers: [], agentSetup: [], offMachine: true } };
    try { own.push(fs.realpathSync(dir)); } catch { /* the spelled path is enough to place it */ }
    const all = protectedDirs(home, platform);
    const inside = all.filter((pr) => own.some((d) => (d.toLowerCase().replace(/\/+$/, '') + '/').startsWith(pr)));
    if (inside.some((pr) => !WHOLE_GRANT.test(pr))) return { detected: null, notRead: true };
    const prot = all.filter((pr) => !inside.includes(pr));
    // Read it by its real path (review 5): a spelled path through links can pass another protected place on the way
    // to the one it is in, and would then be refused as a whole, reading a folder with no .git as "remote not read".
    return { detected: projectfolder.detect(own[own.length - 1], { refuse: (p) => leadsProtected(p, prot) }) };
  } catch { return { detected: null }; }
}

/* The lines the create answer shows, written once for both CLIs. Display only, and carried in one JSON string the
   Mac CLI reads with sed, so it holds no double quote or backslash (a remote URL with one shows it as '), and its
   lines are joined by \n. Empty when there is nothing to say (a new, empty folder). */
function createNote(r) {
  const lines = [];
  const d = r && r.detected;
  if (d && d.offMachine) lines.push('Kosmos did not read what this folder holds: it is on another computer.');
  else if (r && r.notRead) lines.push('Kosmos did not read what this folder holds: it is under ~/Library or on another drive, where macOS asks for each app. Agents working there still can.');
  else if (d && (d.git || (d.packageManagers && d.packageManagers.length) || (d.agentSetup && d.agentSetup.length))) {
    if (d.git || (d.packageManagers && d.packageManagers.length)) lines.push('Found in this folder: ' + projectfolder.describe({ ...d, agentSetup: [] }) + '.');
    if (d.agentSetup && d.agentSetup.length) {
      lines.push(`This folder has its own agent setup (${d.agentSetup.join(', ')}). Agents here should work with that setup, not replace it.`);
    }
  }
  // Control and invisible format characters (C0, DEL, C1, zero-width, bidi, Unicode tags) become spaces: a remote
  // from the folder's own .git/config must not add a line, an escape, or text a person cannot see (review 4).
  return lines.map((l) => l.replace(/["\\]/g, "'").replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, ' ')).join('\n');
}

module.exports = { find, findOnThisComputer, textOf, norm, score, LIMITS, rootAndParts, protectedDirs, isProtected, leadsProtected, placeOf, detectForCreate, createNote };
