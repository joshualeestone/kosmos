'use strict';
/**
 * kosmos#10157 item 2: which code checkouts in an export hold history that exists nowhere else.
 *
 * The export never carries a .git folder (backupscan denies it: its objects are compressed, so no credential scan can read
 * them, and its config is a common home for a token in a remote URL). A person moving off a cloud computer can still lose
 * work that way: a repository with no remote, or branches with commits no remote has. This names them, so the summary,
 * the page and LEFT-OUT.txt can say "push these first". The decision and what was rejected are on kosmos#10157.
 *
 * It asks git, read-only and offline: `rev-parse --git-common-dir`, `remote`, `for-each-ref refs/heads`, `rev-list
 * --count`. No fetch, so "a remote does not have" means as of that checkout's last fetch, and the words say so.
 *
 * What a checkout's own config could make git run, and what stops it (review 1 reproduced the first):
 *   - a lazy fetch: a partial clone (extensions.partialClone) with an object missing makes rev-list fetch it through the
 *     remote's uploadpack or core.sshCommand. Stopped twice: GIT_NO_LAZY_FETCH=1 (git 2.44 and later) and
 *     GIT_ALLOW_PROTOCOL set to a name no transport has (any git: no transport is allowed, and unlike
 *     protocol.allow=never, which a checkout's own protocol.<name>.allow overrides (review 2 reproduced it), the
 *     variable replaces every config rule).
 *   - core.fsmonitor: read only by commands that read the index, which none of these do; turned off anyway.
 *   - hooks: none of these commands runs one.
 *   - a path to another computer (reviews 3 to 5): a Windows \\host\share or a macOS /net/<host> path opens a network
 *     connection (on Windows one that can send the person's login hash). unsafeToOpen() refuses any checkout that names
 *     another place at all, without parsing git's syntax, said as could not be checked.
 *   The files git reads as a path for these four commands, as known (checked against git 2.53), and what each gets:
 *     .git as a file (gitdir:) and commondir: resolved like git, must stay inside the export; objects/info/alternates:
 *     refused; config include/includeIf, core.worktree: refused or must be plain; reftable/tables.list (cl-14:
 *     reproduced, its lines may climb out of .git): a reftable repository is refused; a link anywhere in .git: refused.
 *     packed-refs, shallow and info/grafts name commits, not paths. A file a later git adds is a gap until listed here.
 * Residual, stated: the check and git's own reads are separate steps, so an agent writing in a checkout at that very
 * moment could change what git opens after the check; git is handed the real path the check judged, which narrows it.
 * The board's own GIT_* variables are not passed on (they could point git at other objects or config).
 *
 * The repositories are found in the export's own skipped list (each .git is listed there as "git internals"), so nothing
 * walks the folders a second time. Bounded: MAX_REPOS repositories, MAX_BRANCHES branches each, and one time budget across
 * every git call. Any bound reached, or a skipped list that was cut short, makes the result say it may be incomplete, and
 * why. Commits on no branch (a detached HEAD, a stash) are not counted, and the words say "branches" so they claim no more.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const WALK_FLOOR_MS = 500;
const MAX_REPOS = 100;
const MAX_BRANCHES = 200;
const GIT_WAIT_MS = 3 * 1000;
// The summary runs each time Settings > Advanced opens, and the size line waits for it (review 2), so the whole check has
// one short budget, checked before every git call. Past it the list says incomplete, and the zip's own check has its own.
const BUDGET_MS = 4 * 1000;

/* The repositories behind the skipped list's .git entries: { stored: the checkout's path as the export names it, dir: its
   folder on disk, gitDir: its .git as the lister saw it }. roots: the export's roots ({ name, path }). A root's name can have several parts, so the longest
   name the stored path starts with is its root, as dataexport.collect does for files. Stored paths come from the skipped
   list, whose names were already masked by the lister. */
function reposIn(skipped, roots) {
  const named = (roots || []).filter((r) => r && typeof r.name === 'string' && r.name && typeof r.path === 'string')
    .sort((a, b) => b.name.length - a.name.length);
  const out = [];
  const seen = new Set();
  for (const s of skipped || []) {
    if (!s || typeof s.path !== 'string' || typeof s.why !== 'string' || !/^git internals/.test(s.why)) continue;
    const g = /(^|\/)(\.git)$/i.exec(s.path);   // the .git itself, any case as backupscan denies it, not a file inside one
    if (!g) continue;
    const root = named.find((r) => s.path.startsWith(r.name + '/'));
    if (!root) continue;
    const rel = s.path.slice(root.name.length + 1);
    const repoRel = path.posix.dirname(rel);
    const parts = repoRel === '.' ? [] : repoRel.split('/');
    if (parts.some((p) => p === '..' || p === '')) continue;
    const dir = path.join(root.path, ...parts);
    const stored = repoRel === '.' ? root.name : `${root.name}/${repoRel}`;
    if (seen.has(stored)) continue;
    seen.add(stored);
    out.push({ stored, dir, gitDir: path.join(dir, g[2]) });
  }
  return out;
}

function gitEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k)) env[k] = v;
  // Review 9: the person's own and the system's git settings live outside the exported folders (and agents can write
  // ~/.gitconfig), so none is read: GIT_CONFIG_NOSYSTEM, and GIT_CONFIG_GLOBAL (git 2.32 and later) as an empty file;
  // HOME and XDG_CONFIG_HOME too, for an older git (not on Windows, where git finds its home differently; unmeasured
  // there, stated).
  const away = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  // A FILE stands in for the home folder, so no .gitconfig can be under it: /dev/null, or on Windows node.exe itself
  // (review 11: a folder in %TEMP% could be made by an agent and hold one). Unmeasured on Windows, stated.
  const nowhere = process.platform === 'win32' ? process.execPath : '/dev/null';
  Object.assign(away, { HOME: nowhere, XDG_CONFIG_HOME: nowhere });
  if (process.platform === 'win32') Object.assign(away, { USERPROFILE: nowhere, HOMEDRIVE: '', HOMEPATH: nowhere });
  return Object.assign(env, away, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'kosmos-no-transport' });
}

/* The command line and environment every call uses, exported so a test can run the very same invocation. --git-dir names
   this checkout's own .git (a folder, or a linked worktree's gitdir file, under the name the lister saw), so git never
   climbs to a parent repository when this one is not a repository at all. */
function invocation(gitDir, args) {
  return { argv: ['-c', 'core.fsmonitor=false', '-c', 'protocol.allow=never', `--git-dir=${gitDir}`, ...args], env: gitEnv() };
}

/* Resolves { out } or { missing: true } (no git on this computer) or { failed: true }, with slow: true when git was
   stopped at its time limit. */
function defaultRun(gitDir, args, waitMs, bin = 'git') {
  return new Promise((resolve) => {
    const inv = invocation(gitDir, args);
    // A fixed working folder (review 11: on Windows the current folder is searched for git first): Node's own.
    execFile(bin, inv.argv, { cwd: path.dirname(process.execPath),
      timeout: Math.max(1, Math.min(GIT_WAIT_MS, waitMs)), maxBuffer: 1024 * 1024, windowsHide: true, env: inv.env,
    }, (err, stdout) => {
      // EINVAL: a Windows git.cmd shim Node will not start (review 10); for this check that is no usable git.
      if (err && (err.code === 'ENOENT' || err.code === 'EINVAL')) resolve({ missing: true });
      // Stopped at its time limit (cl-12): said as no time, not as unreadable.
      else resolve(err ? (err.killed || err.signal ? { failed: true, slow: true } : { failed: true }) : { out: String(stdout) });
    });
  });
}

const halted = (r) => r.missing || r.outOfTime || r.aborted;

const OUT_OF_TIME = Symbol('out of time');
const REFTABLE = 'it keeps its branches in a reftable, whose list can name files elsewhere';
const PARTIAL = 'it is a partial clone (part of its history is fetched when needed)';
const SAID_ALREADY = Symbol('already said for its main checkout (refused or out of time)');
const ODD_PATH = /\\|^\/\/|^\/net\/|^\/Network\/|^[a-z][a-z0-9+.-]+:\/\//i;
const MAX_GIT_ENTRIES = 200000;
/* Why this checkout's .git is not opened, or null. Review 5 found seven ways around reading git's own syntax for paths
   to other computers (a key beside its section header, a continued value, quoted octal escapes, a two-hop link, a link
   deeper in .git, a mixed separator, a relative path into /net), so nothing here parses a path that git would follow:
   a checkout that names ANY other place is refused, said as could not be checked.
   - the .git, or the folder a .git file or commondir names, must be a real folder (never a link), named by a plain
     local path (no backslash, no //, /net/, /Network/ or scheme://);
   - its config, and a linked worktree's config.worktree, must not mention worktree, include or includeIf at all;
   - objects/info/alternates must be empty;
   - no link anywhere inside the .git folders, found without following any (MAX_GIT_ENTRIES at most, or refused).
   Only files inside the checkout's own .git are read, so nothing outside it is opened (no privacy prompt, no download
   of a cloud file). */
// With or without a slash after it: the folder /net itself is the mount point (review 8's test touched it).
const FAR_RESOLVED = /^\/\/|^\/net(\/|$)|^\/Network(\/|$)/i;
/* A plain local path: no backslash, //, /net/, /Network/ or scheme:// as written, nor once resolved (with Windows'
   backslashes read as slashes, so a resolved C:\x passes and a resolved \\host does not; review 6). */
function plainPath(from, v, pathImpl = path) {
  if (!v || ODD_PATH.test(v)) return null;
  const p = pathImpl.resolve(from, v);
  return FAR_RESOLVED.test(p.replace(/\\/g, '/')) ? null : p;
}
// A worktree key with a plain value on its own line is a submodule's (git writes one in every submodule's config,
// review 6); anything else naming a worktree, and every include or includeIf, refuses the checkout. Matching keys and
// section headers only, so a branch called worktree-fix is not a worktree (review 6).
// The m flag is load-bearing: git takes a bare \r as a line end, and m makes ^ match after one, so "[core]\rworktree"
// is caught (review 14 measured git honouring it). PLAIN_WORKTREE_LINE has no m, so such a line is always refused.
const WORKTREE_KEY = /(^|\])[ \t]*worktree[ \t]*(=|$)/im;
// The value as git writes a submodule's (unquoted, spaces and any letters inside it allowed, review 9); a quote, an
// escape, a comment mark or a control character refuses.
const PLAIN_WORKTREE_LINE = /^[ \t]*worktree[ \t]*=[ \t]*([^"\\;#\x00-\x1f]*[^"\\;#\x00-\x1f \t])[ \t]*$/i;
// Any [include or [includeIf header anywhere in the text: git also reads one after another header on the same line, and
// after a byte-order mark (review 7 reproduced both).
const INCLUDE_SECTION = /\[[ \t]*include/i;

/* The real path of rel (absolute, or relative to the real folder base), found one part at a time as the file system
   finds it, never touching a path to another computer: each link is read as text and refused if it names one before
   anything follows it (review 7). A ".." after a link in the same text is refused: git on a Mac goes up from where the
   link really leads, git for Windows from the text, so the two open different folders and only one could be checked
   (review 8, and review cl-20 for the Windows side). A ".." before any link goes up from the text. With within (the real
   export roots), a part that is neither inside one of them nor on the way down to one is refused before it is touched
   (review 8: a hung mount outside them would stall the board). null when refused, after 40 links, or when a part does
   not exist. */
function safeReal(rel, fsImpl = fs, pathImpl = path, base = null, within = null, why = {}) {
  const far = (x) => FAR_RESOLVED.test(String(x).replace(/\\/g, '/'));
  const onTheWay = (p) => !within || within.some((r) => p === r || p.startsWith(r.endsWith(pathImpl.sep) ? r : r + pathImpl.sep)
    || r.startsWith(p.endsWith(pathImpl.sep) ? p : p + pathImpl.sep));
  let hops = 0;
  const walk = (from, text) => {
    if (far(text)) return null;
    const abs = pathImpl.isAbsolute(text);
    const root = abs ? pathImpl.parse(text).root : null;
    if (!abs && from === null) return walk(null, pathImpl.resolve(text));
    let cur = root || from;
    let linked = false;
    for (const seg of (root ? text.slice(root.length) : text).split(/[\\/]+/).filter(Boolean)) {
      if (seg === '.') continue;
      if (seg === '..') { if (linked) return null; cur = pathImpl.dirname(cur); continue; }
      const next = pathImpl.join(cur, seg);
      if (far(next)) return null;
      // Stopped at the edge of the export, never touched: said apart from another computer (review 12's words).
      if (!onTheWay(next)) { why.outside = true; return null; }
      let st;
      try { st = fsImpl.lstatSync(next); } catch { return null; }
      if (st.isSymbolicLink()) {
        if (++hops > 40) return null;
        let link;
        try { link = fsImpl.readlinkSync(next); } catch { return null; }
        cur = walk(cur, link);
        if (cur === null) return null;
        linked = true;
        continue;
      }
      cur = next;
    }
    return cur;
  };
  return walk(base, rel);
}
const inside = (p, roots, pathImpl = path) => !roots || roots.some((r) => p === r || p.startsWith(r.endsWith(pathImpl.sep) ? r : r + pathImpl.sep));

async function unsafeToOpen(gitDir, fsImpl = fs, timeLeft = () => 1, within = null, walked = null, stopped = () => false) {
  const lstat = (p) => { try { return fsImpl.lstatSync(p); } catch { return null; } };
  const read = (p, max = 1024 * 1024) => {
    const st = lstat(p);
    if (!st) return '';
    if (!st.isFile()) return null;
    if (st.size > max) return null;
    // As bytes, and only if they read back unchanged: git uses the raw bytes, so a file whose text decodes to something
    // else (an invalid byte read as a stand-in character, review 11 on Linux) names a place the check never judged.
    let buf;
    try { buf = fsImpl.readFileSync(p); } catch { return null; }
    const text = buf.toString('utf8');
    return Buffer.from(text, 'utf8').equals(buf) ? text : null;
  };
  const realFolder = (p) => { const st = lstat(p); return !!st && st.isDirectory() && !st.isSymbolicLink(); };
  // A named place is taken only as a plain local path whose real path, found without following any link blindly, is
  // inside the folders being exported (so nothing outside them is touched: no privacy prompt, no cloud download).
  let outside = false;   // set when a named place is a plain local folder, only not inside the export (review 12's words)
  const plain = (from, v) => {
    if (/^\s|\s$|[\x00-\x1f]/.test(v) || !plainPath(from, v)) return null;
    const why = {};
    const real = safeReal(v, fsImpl, path, from, within, why);
    if (real && inside(real, within)) return real;
    if (why.outside) outside = true;
    return null;
  };
  // Resolved safely before anything else touches it: a plain lstat would follow a link in the folders above (review 11).
  if (safeReal(path.dirname(gitDir), fsImpl, path, null, within) === null) return 'its folder could not be found, or is reached through a link to another place (its name may have been masked in this list)';
  const real = safeReal(gitDir, fsImpl, path, null, within);
  if (!real || !inside(real, within)) return 'its .git could not be found, or is reached through a link to another place';
  gitDir = real;
  const top = lstat(gitDir);
  if (!top || top.isSymbolicLink()) return 'its .git is a link';
  // git skips its own ownership check (safe.directory) for a .git it is named with --git-dir (review cl-2, measured),
  // so it is done here, on POSIX. Residual, stated: on Windows there is no uid and nothing replaces git's check.
  const foreign = (st) => typeof process.getuid === 'function' && !!st && st.uid !== process.getuid();
  if (foreign(top)) return 'it belongs to another account on this computer';
  let dir = gitDir;
  if (top.isFile()) {
    const text = read(gitDir, 4096);
    // Exactly as git reads it (review 9): "gitdir: " byte for byte, then the value up to trailing line ends only. A value
    // that starts or ends with a space is refused (git would open the folder with the space, not the one judged).
    const m = text && /^gitdir: ([^\r\n]+)[\r\n]*$/.exec(text);
    dir = m && plain(path.dirname(gitDir), m[1]);
    if (!dir) return outside ? 'its history is kept outside the folders in this download' : 'its .git file names an unusual place';
  }
  if (!realFolder(dir)) return 'its .git is not a plain folder';
  // The folders git reads settings and objects from too, not only the .git entry (cl-4).
  if (foreign(lstat(dir))) return 'it belongs to another account on this computer';
  let common = dir;
  const commondir = read(path.join(dir, 'commondir'), 4096);
  if (commondir === null) return 'its commondir file is unusual';
  const cd = commondir.replace(/[\r\n]+$/, '');   // as git reads it: trailing line ends only (review 9)
  if (cd) {
    common = plain(dir, cd);
    if (!common || !realFolder(common)) return outside ? 'its history is kept outside the folders in this download' : 'its commondir names an unusual place';
    if (foreign(lstat(common))) return 'it belongs to another account on this computer';
  }
  // Read only after the walk has found no link anywhere in the .git (review 13: objects/info/alternates was read
  // through a linked objects folder before the walk ran).
  const contents = () => {
    for (const f of [path.join(common, 'config'), path.join(dir, 'config.worktree')]) {
      const raw = read(f);
      if (raw === null) return 'its git settings file is unusual';
      const text = raw.replace(/^\uFEFF/, '');
      if (INCLUDE_SECTION.test(text)) return 'its git settings point at other folders';
      // A partial clone fetches what it lacks from its remote, and a git before 2.44 touches a local-path remote's URL
      // before the protocol block refuses it (review 13): refused outright.
      // The key names only (remote.<name>.promisor, extensions.partialClone), on a line of their own or after a header,
      // as WORKTREE_KEY reads keys, so a branch or remote named with the word is not refused (cl-5).
      if (/(^|\])[ \t]*(promisor|partialclone|partialclonefilter)[ \t]*(=|$)/im.test(text)) return PARTIAL;
      // extensions.refStorage (reftable): its tables.list names files git opens, and a line may climb out of .git (cl-14).
      if (/(^|\])[ \t]*refstorage[ \t]*(=|$)/im.test(text)) return REFTABLE;
      for (const line of text.split('\n')) {
        if (!WORKTREE_KEY.test(line)) continue;
        const m = PLAIN_WORKTREE_LINE.exec(line.replace(/\r$/, ''));
        if (!m || !plain(path.dirname(f), m[1])) return 'its git settings point at other folders';
      }
    }
    const alt = read(path.join(common, 'objects', 'info', 'alternates'));
    if (alt === null || alt.trim()) return 'it borrows objects from another folder';
    return null;
  };
  // Not on the board's event loop (review 6): one folder read at a time, the time budget asked before each.
  let seen = 0;
  // Every folder walked is on the checkout's own drive (review 13: a volume mounted inside .git looks like a folder; the
  // export's lister does not cross volumes either).
  const home = lstat(path.dirname(gitDir));
  const walk = async (d, isTop = false) => {
    if (timeLeft() <= 0 || stopped()) return OUT_OF_TIME;
    const here = lstat(d);
    if (!here || !home || here.dev !== home.dev) return 'its .git reaches onto another drive';
    let list;
    // A folder that cannot be listed is not judged safe (cl-6): git still opens a file in it by name, and follows a
    // link there. Only a folder that is not there at all is passed over.
    try { list = await fsImpl.promises.readdir(d, { withFileTypes: true }); }
    catch (e) { return e && e.code === 'ENOENT' ? null : 'its .git holds a folder that could not be read'; }
    for (const e of list) {
      if (isTop && e.name === 'hooks') continue;   // none of these commands runs a hook, and a linked hook is ordinary (review 9)
      if (++seen > MAX_GIT_ENTRIES) return 'its .git holds too many files to check safely';
      if (e.isSymbolicLink()) return 'its .git holds a link';
      if (isTop && e.name === 'reftable') return REFTABLE;   // a reftable store, whatever the settings say (cl-14)
      // A promisor pack marks a partial clone even when no setting says so (cl-11).
      if (/\.promisor$/i.test(e.name)) return PARTIAL;
      if (e.isDirectory()) { const w = await walk(path.join(d, e.name)); if (w) return w; }
      // A pipe or a device would hold git until its timeout; a socket (git's own file watcher keeps one) is never read.
      else if (!e.isFile() && !e.isSocket()) return 'its .git holds something that is not a file';
    }
    return null;
  };
  // A shared .git (the main checkout of many linked worktrees) is walked once per check (review 11: 167 worktrees of one
  // repository walked it 167 times and spent the budget).
  let shared;
  if (walked && walked.has(common)) {
    shared = walked.get(common);
    // Its main checkout was already said, refused or out of time; its other worktrees add nothing (cl-6, cl-12).
    if (shared) return SAID_ALREADY;
  } else {
    shared = await walk(common, true);
    if (walked && !(shared === OUT_OF_TIME && stopped())) walked.set(common, shared);
  }
  if (shared) return shared;
  if (common !== dir) { const own = await walk(dir, true); if (own) return own; }
  return contents();
}

/* Is there a git here that runs without asking? On a Mac without the command line developer tools, /usr/bin/git is a
   placeholder that raises an install dialog on every call (review 3), so it counts as missing; xcode-select -p says
   whether the tools are there without raising anything. Answers the git to run (cl-6: the one judged, not a second
   PATH search), or null. */
async function gitHere(deps = {}) {
  const platform = deps.platform || process.platform;
  const which = (deps.whichGit || defaultWhichGit)();
  // Every platform runs the path found here, not a second PATH search (cl-13); only the Mac has the placeholder.
  if (platform !== 'darwin') return which || null;
  // A git elsewhere that is only a link to the placeholder is the placeholder (review 13).
  let real = which;
  try { real = which && fs.realpathSync(which); } catch { /* as found */ }
  if (which && which !== '/usr/bin/git' && real !== '/usr/bin/git') return which;
  if (!which) return null;
  return (await (deps.devToolsThere || defaultDevTools)()) ? which : null;
}
function defaultWhichGit() {
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    // A relative entry would be judged against the board's folder and run from another (cl-9): passed over.
    if (!d || !path.isAbsolute(d)) continue;
    const p = path.join(d, 'git');
    // The fleet's one definition of runnable (a file, never a folder; on Windows git.exe by PATHEXT).
    const found = require('./runners').runnableCandidate(p);
    if (found) return found;
  }
  return null;
}
// Never blocks the board (review 5), and a yes is remembered: tools once there stay there for this board's life. A no is
// asked again, so installing the tools is seen without a restart.
let DEV_TOOLS_THERE = false;
function defaultDevTools() {
  if (DEV_TOOLS_THERE) return Promise.resolve(true);
  return new Promise((resolve) => {
    execFile('/usr/bin/xcode-select', ['-p'], { encoding: 'utf8', timeout: 2000 }, (err, out) => {
      // A half-removed install still answers with a folder (review 4); the tools are there only if its git is.
      const at = err ? '' : String(out).trim();
      DEV_TOOLS_THERE = !!at && fs.existsSync(path.join(at, 'usr', 'bin', 'git'));
      resolve(DEV_TOOLS_THERE);
    });
  });
}

/* One checkout. Resolves { common, remote, total, branches: [{ name, commits }], cut } or { error } or { missing: true } or
   { outOfTime: true }. branches: those with commits no remote has (with no remote, every branch with a commit). total:
   with no remote, the commits on all branches together, each counted once. */
const NO_TIME = 'there was not time to check it';
const unread = (x) => (x && x.slow ? NO_TIME : 'git could not read it');
async function checkOne(dir, ask, seen) {
  const common = await ask(['rev-parse', '--git-common-dir']);
  if (common.out === undefined) return halted(common) ? common : { error: unread(common) };
  // The last line, so nothing an older git prints before it is taken for the path.
  const lines = common.out.split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean);
  let key = path.resolve(dir, lines.length ? lines[lines.length - 1] : '.');
  try { key = fs.realpathSync.native(key); } catch { /* as resolved */ }
  // A linked worktree shares every branch with its main checkout: checked once, before anything is counted (review 3).
  if (seen && seen.has(key)) return { same: true };
  if (seen) seen.add(key);
  const remotes = await ask(['remote']);
  if (remotes.out === undefined) return halted(remotes) ? remotes : { error: unread(remotes) };
  const hasRemote = remotes.out.split('\n').some((l) => l.trim());
  const refs = await ask(['for-each-ref', '--format=%(refname)', 'refs/heads/']);
  if (refs.out === undefined) return halted(refs) ? refs : { error: unread(refs) };
  const all = refs.out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('refs/heads/'));
  const names = all.slice(0, MAX_BRANCHES);
  const count = async (args) => {
    const got = await ask(['rev-list', '--count', ...args]);
    if (got.out === undefined) return halted(got) ? got : { error: got.slow ? NO_TIME : 'git could not count its commits' };
    const n = Number(got.out.trim());
    return Number.isInteger(n) ? { n } : { error: 'git could not count its commits' };
  };
  const branches = [];
  // With no remote only the total is said, so the branches are not counted one by one (review 5: 200 calls each).
  for (const ref of hasRemote ? names : []) {
    const c = await count([ref, '--not', '--remotes', '--']);
    if (c.n === undefined) return c;
    if (c.n > 0) branches.push({ name: ref.slice('refs/heads/'.length), commits: c.n });
  }
  let total = 0;
  if (!hasRemote && all.length) {
    const t = await count(['--branches', '--']);
    if (t.n === undefined) return t;
    total = t.n;
    if (total > 0) branches.push(...names.map((ref) => ({ name: ref.slice('refs/heads/'.length) })));
  }
  // Only the per-branch counts are capped; with no remote the total covers every branch (cl-4).
  return { remote: hasRemote, total, branches, cut: hasRemote && all.length > names.length };
}

/* Every checkout in the skipped list whose branches hold history no remote has, or that could not be checked. Resolves
   { repos, incomplete, why }: repos [{ stored, remote, total, branches }] or [{ stored, error }]; incomplete, with its
   reasons in why, when the skipped list was cut short, a bound was reached, or the time ran out. A linked worktree and
   its main checkout share one repository, so it is named once, under the first folder found. */
async function notOnARemote(skipped, skippedExtra, roots, deps = {}) {
  let run = deps.run;
  const now = deps.now || Date.now;
  const until = now() + (deps.budgetMs || BUDGET_MS);
  const found = reposIn(skipped, roots);
  const repos = [];
  const why = [];
  const commons = new Set();
  const walked = new Map();
  const rootPairs = (roots || []).map((x) => [path.resolve(x.path), safeReal(path.resolve(x.path))]).filter((p) => p[1]);
  const realRoots = rootPairs.map((p) => p[1]);
  // A root reached through a link (backupsnapshot follows it) is judged from its real path, or every checkout in it
  // would read as outside (review 9).
  const onRealRoot = (g) => {
    for (const [as, real] of rootPairs) if (g === as || g.startsWith(as + path.sep)) return real + g.slice(as.length);
    return g;
  };
  const bin = found.length ? await gitHere(deps) : null;
  if (!run) run = (g, a, w) => defaultRun(g, a, w, bin || 'git');
  if (found.length && !bin) return { repos, incomplete: true, why: ['git is not installed on this computer, so no repository could be checked'] };
  if (skippedExtra > 0) why.push('more folders were left out than this download names');
  // A .git the export left out for another reason (a link, a file with more than one name) is never checked: said, so
  // the list is not read as complete (review 13).
  const unchecked = (skipped || []).filter((x) => x && typeof x.path === 'string' && /(^|\/)\.git$/i.test(x.path)
    && !(typeof x.why === 'string' && /^git internals/.test(x.why))).length;
  if (unchecked) why.push(`${unchecked === 1 ? 'a .git was' : unchecked + ' .git folders were'} left out for another reason (such as being a link) and not checked`);
  if (found.length > MAX_REPOS) why.push(`only the first ${MAX_REPOS} repositories were checked`);
  const list = found.slice(0, MAX_REPOS);
  for (let i = 0; i < list.length; i++) {
    const r0 = list[i];
    const r = Object.assign({}, r0, { gitDir: onRealRoot(r0.gitDir) });
    // Each .git walk gets a fair share of the time left (cl-5): one very large .git is said as not checked, and the
    // repositories after it are still checked, instead of it spending the whole budget.
    // At least WALK_FLOOR_MS, so an ordinary large .git is not cut off by a long list (cl-6: 40 ms each for 100).
    const walkEnd = Math.min(until, now() + Math.max(WALK_FLOOR_MS, Math.max(0, until - now()) / (list.length - i)));
    const ask = async (args) => {
      if (deps.aborted && deps.aborted()) return { aborted: true };
      const left = until - now();
      if (left <= 0) return { outOfTime: true };
      return run(r.gitDir, args, left);
    };
    const odd = await (deps.unsafeToOpen || unsafeToOpen)(r.gitDir, fs, () => walkEnd - now(), realRoots, walked, () => !!(deps.aborted && deps.aborted()));
    if (odd === OUT_OF_TIME && deps.aborted && deps.aborted()) { why.push('the download stopped before the check finished'); break; }
    if (odd === OUT_OF_TIME && until - now() <= 0) { why.push('the check ran out of time'); break; }
    if (odd === SAID_ALREADY) continue;
    if (odd === OUT_OF_TIME) { repos.push({ stored: r.stored, error: `${NO_TIME}, so it was not opened` }); continue; }
    if (odd) { repos.push({ stored: r.stored, error: `${odd}, so it was not opened` }); continue; }
    // git is handed the .git at its real path (review 10); for a .git file, git reads that file again and resolves its
    // gitdir the same way the check did (relative to the file, through the real folders), so both reach one place.
    if (!deps.unsafeToOpen) r.gitDir = safeReal(r.gitDir, fs, path, null, realRoots) || r.gitDir;
    const got = await checkOne(r.gitDir, ask, commons);
    if (got.same) continue;
    if (got.aborted) { why.push('the download stopped before the check finished'); break; }
    if (got.outOfTime) { why.push('the check ran out of time'); break; }
    if (got.missing) { why.push('git is not installed on this computer, so no repository could be checked'); break; }
    if (got.error) { repos.push({ stored: r.stored, error: got.error }); continue; }
    if (got.cut) why.push(`${r.stored} has more than ${MAX_BRANCHES} branches; only the first were checked`);
    if (got.branches.length) repos.push({ stored: r.stored, remote: got.remote, total: got.total, branches: got.branches });
  }
  return { repos, incomplete: why.length > 0, why };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* Branch names are a person's own words and leave the computer in the zip, so a name holding something shaped like a
   credential is masked, as the lister masks file names (backupsnapshot nameMasked: specific kinds, not long_token). */
function maskName(name) {
  try {
    const m = require('./secretmask').mask(name);
    return m.fired.some((f) => f.kind !== 'long_token') ? m.text : name;
  } catch { return '••••'; }
}

/* One plain sentence per repository, for LEFT-OUT.txt. */
function sentence(r) {
  if (r.error) return `${r.stored}: could not be checked (${r.error}); ask its agent to send its history to GitHub to be sure`;
  if (!r.remote) return `${r.stored}: it is not linked to GitHub or anywhere else, so all of its history (${plural(r.total, 'change', 'changes')}) is only on this computer`;
  const which = r.branches.map((b) => `${maskName(b.name)} (${plural(b.commits, 'change', 'changes')})`).join(', ');
  return `${r.stored}: these branches may have changes not sent yet: ${which}. A branch GitHub already took in as one combined change shows here too; if so, it is safe`;
}

/* Whether no checkout could be checked at all (git missing, or the check failed), as against some checked and some not:
   the page and LEFT-OUT.txt say these differently (cl-18). */
function noneChecked(result) {
  return !!(result && Array.isArray(result.why) && result.why.some((w) => /^git is not installed|^the check itself failed/.test(w)));
}

/* The section for LEFT-OUT.txt, ending with a blank line, or nothing when there is nothing to say. */
function leftOutLines(result) {
  if (!result || (!result.repos.length && !result.incomplete)) return [];
  const lines = ['This download has your code folders\' files, but not their history of changes (the .git folder). If you are',
    'moving off this computer, ask the agent in each folder below to send its history to GitHub first:'];
  for (const r of result.repos) lines.push(`  ${sentence(r)}`);
  if (!result.repos.length) lines.push(noneChecked(result) ? '  none could be checked' : '  none found among those checked');
  if (result.incomplete) lines.push(`  This list may be incomplete: ${result.why.join('; ')}.`);
  lines.push('');
  return lines;
}

module.exports = { OUT_OF_TIME, defaultRun, defaultWhichGit, reposIn, checkOne, notOnARemote, sentence, leftOutLines, noneChecked, maskName, invocation, unsafeToOpen, plainPath, safeReal, gitHere, MAX_REPOS, MAX_BRANCHES, BUDGET_MS };
