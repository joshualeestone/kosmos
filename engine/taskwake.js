'use strict';
/**
 * kosmos#8669: a task can wake its holder when something happens, instead of on a reminder timer.
 *
 * Why: a task like "re-check after the next refresh" depends on an event (a pull request merges, a branch gets a new
 * commit, a file changes). Before this nothing told the agent when the event happened; it waited for a nudge or for the
 * idle reminder, which fires on a timer and knows nothing about the event.
 *
 * One condition per task, stored on the task as `wake` (tasks.setWake):
 *   { kind: 'pr',     repo: 'owner/name', number: 123 }               the pull request is merged (or closed unmerged)
 *   { kind: 'branch', repo: 'owner/name', branch: 'main', from: sha } the branch's head is no longer `from`
 *   { kind: 'file',   path: '/abs/path', from: 'sha256:...', size, mtimeMs }  the file's fingerprint is no longer `from`
 *   { kind: 'at',     at: ms }                                          the time has come
 * plus setAt (ISO), setBy (an agent's session name) or byPerson (true).
 *
 * Two halves, kept apart so a board restart loses neither:
 *  - checkTick() looks (each wake no more often than CHECK_EVERY_MS) and stores what it found on the task (`wakeMet`: when and in
 *    words). A pull request or branch is read from GitHub through the gh tool the GitHub connection uses; a file is
 *    read from this computer; a time needs nothing.
 *  - sweep() tells ONE holder of an open part, once, the way a due repeating task is told (repeatdue.js): a settled
 *    holder that is idle, or blocked by its own report with its screen at the prompt (tellableCard), one line per
 *    agent per minute, inside Agent Communication's limit. The task then stores `wakeToldAt`, and it never wakes again
 *    unless a wake is set again.
 *
 * A busy holder is never typed into: it is told when it is next at its prompt, as a due repeat is told when idle.
 * kosmos#11562: a hold does not keep a met wake back (a hold stops Kosmos handing work out, not the holder learning what
 * it asked to learn); the line says whose hold it is and what the holder can do about it.
 * Not here (slice 1): more than one condition per task, and the Kosmos-held GitHub token road (githubdevice.js): only the
 * gh road is read.
 */
const taskrepeat = require('./taskrepeat');

const KINDS = ['pr', 'branch', 'file', 'at'];
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/* The board ticks every TICK_MS; one task's condition is looked at no more often than CHECK_EVERY_MS. */
const TICK_MS = 30 * 1000;
const CHECK_EVERY_MS = 25 * 1000;
/* Wakes one tick may look at on GitHub, across the board, oldest-checked first: one read each, two for a branch that
   has gone (its repository is asked too). With more watched pull requests and branches than this, each is looked at
   less often, rather than spending the person's GitHub allowance. */
const NET_PER_TICK = 10;
/* Files one tick may fingerprint, the rest waiting for the next tick: the hash runs on the board's thread. */
const HASH_PER_TICK = 4;
const NET_AT_ONCE = 4;
/* A file bigger than this is never fingerprinted: its size or modified time changing is the change. The hash runs on the
   board's thread, so the cap is small. */
const FILE_HASH_MAX = 8 * 1024 * 1024;
const AT_MAX_MS = 366 * DAY_MS;
const GH_TIMEOUT_MS = 10 * 1000;
const MAX_TRIES = 3;
const SETTLED_MS = 50 * 1000;
const SEEN_GAP_MS = 90 * 1000;

/* The board's memory of the last look at each wake (checkTick's `state`) and of each watched file's size and time
   (`seen`): one per board process, so the rows every route builds can say why a wake could not be checked. */
const BOARD_STATE = new Map();
const BOARD_SEEN = new Map();

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;   // SHA-1 or SHA-256 object ids
const PRINT_RE = /^(?:sha256|pdf-normalized):[0-9a-f]{64}$/;
const NO_GH = 'Kosmos watches a pull request or a branch through the GitHub tool (gh), and it is not on this computer. Install it (Connections, GitHub has the link), press Connect there to sign it in, then set the wake again. Connecting without installing anything does not reach gh, so it does not count here';
const NO_GH_NOW = 'the GitHub tool (gh) is not on this computer, and Kosmos watches pull requests and branches through it. Install it (Connections, GitHub has the link) and press Connect there';
const GH_SIGNED_OUT = 'the GitHub tool (gh) on this computer is not signed in, and Kosmos watches pull requests and branches through it. Sign it in with Connect under Connections, GitHub (or gh auth login)';
/** The one sentence for every file the board will not watch, so a refusal never says whether some path exists. */
const CANNOT_WATCH = 'Kosmos can watch an ordinary file in your home folder, outside hidden folders and Library; it cannot watch that one';

function plain(s, max) { return require('./agentnudge').plainWords(s, max); }

function repoProblem(repo) {
  if (typeof repo !== 'string') return 'say the repository as owner/name, for example octo/hello';
  const parts = repo.split('/');
  if (parts.length !== 2 || !OWNER_RE.test(parts[0]) || !NAME_RE.test(parts[1]) || parts[1] === '.' || parts[1] === '..') {
    return 'say the repository as owner/name, for example octo/hello';
  }
  return null;
}
/* git's own rules for a branch name, the ones that matter for a name sent to GitHub's API as part of a path. */
function branchProblem(b) {
  const bad = 'that is not a branch name GitHub would have';
  if (typeof b !== 'string' || b.length < 1 || b.length > 200) return bad;
  if (!/^[A-Za-z0-9._/-]+$/.test(b)) return bad;
  if (b.startsWith('-') || b.startsWith('/') || b.endsWith('/') || b.endsWith('.') || b.endsWith('.lock')) return bad;
  if (b.includes('..') || b.includes('//') || b.split('/').some((s) => s.startsWith('.'))) return bad;
  return null;
}

/** A pull request as a person writes it: owner/name#123, or its github.com address. { repo, number } or a sentence. */
function parsePr(s) {
  const v = typeof s === 'string' ? s.trim() : '';
  let m = v.match(/^([^/#\s]+\/[^/#\s]+)#(\d{1,9})$/);
  if (!m) m = v.match(/^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d{1,9})(?:\/(?:files|commits|checks))?\/?(?:[#?].*)?$/);
  if (!m) return { problem: 'say the pull request as owner/name#123, or paste its github.com address' };
  const problem = repoProblem(m[1]);
  if (problem) return { problem };
  const number = Number(m[2]);
  if (!Number.isInteger(number) || number < 1) return { problem: 'a pull request number is 1 or more' };
  return { repo: m[1], number };
}
/** A branch as owner/name:branch. { repo, branch } or a sentence. */
function parseBranch(s) {
  const v = typeof s === 'string' ? s.trim() : '';
  const i = v.indexOf(':');
  if (i < 1) return { problem: 'say the branch as owner/name:branch, for example octo/hello:main' };
  const repo = v.slice(0, i);
  const branch = v.slice(i + 1);
  const problem = repoProblem(repo) || branchProblem(branch);
  return problem ? { problem } : { repo, branch };
}
/**
 * A time as a person writes it, in this computer's local time: 30m, 2h, 1d (from now), HH:MM (the next one), or
 * YYYY-MM-DD HH:MM. { at: ms } or a sentence. Must be in the future and within a year.
 */
function parseAt(s, now = Date.now()) {
  const v = typeof s === 'string' ? s.trim() : '';
  let at = NaN;
  let m = v.match(/^(\d{1,6})(m|h|d)$/);
  if (m) at = now + Number(m[1]) * (m[2] === 'm' ? MINUTE_MS : m[2] === 'h' ? HOUR_MS : DAY_MS);
  if (!m && (m = v.match(/^([01]\d|2[0-3]):([0-5]\d)$/))) {
    const d = new Date(now);
    d.setHours(Number(m[1]), Number(m[2]), 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    at = d.getTime();
  }
  if (!m && (m = v.match(/^(\d{4})-(\d{2})-(\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/))) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
    // A date that does not exist (Feb 30) rolls over in Date; refuse it rather than wake on another day.
    if (d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])) at = d.getTime();
    else return { problem: 'there is no such date' };
  }
  if (!m) return { problem: 'say the time as 30m, 2h or 1d from now, as HH:MM, or as YYYY-MM-DD HH:MM' };
  if (!(at > now)) return { problem: 'that time has already passed' };
  if (at - now > AT_MAX_MS) return { problem: 'a wake can be set at most a year ahead' };
  return { at };
}

/* The file's name only: a task's words reach the page and other computers, a path on this one does not (#8585). */
function baseName(p) { const s = String(p || ''); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i >= 0 ? s.slice(i + 1) : s; }

/** What the task waits for, in words, from a stored wake: "PR #123 in octo/hello to merge". '' for none. */
function describe(w, now = Date.now()) {
  if (!w || typeof w !== 'object') return '';
  if (w.kind === 'pr') return 'PR #' + w.number + ' in ' + w.repo + ' to merge or close';
  if (w.kind === 'branch') return 'a new commit on ' + w.branch + ' in ' + w.repo;
  if (w.kind === 'file') return plain(typeof w.name === 'string' && w.name ? w.name : baseName(w.path), 120) + (w.from === 'missing' ? ' to be made' : ' to change');   // #9659
  if (w.kind === 'at') return taskrepeat.whenWords(w.at, now);
  return '';
}
/* "waits for PR #123 ... to merge" / "waits until today at 9am". */
function waitWords(w, now = Date.now()) {
  const d = describe(w, now);
  if (!d) return '';
  return (w.kind === 'at' ? 'waits until ' : 'waits for ') + d;
}

/**
 * The stored wake's own check, whole, as tasks.setWake receives it (after prepare): a sentence for what is wrong, or
 * null. The store never holds a shape the checker cannot read.
 */
function wakeProblem(w) {
  if (!w || typeof w !== 'object' || Array.isArray(w)) return 'a wake has to say what to wait for';
  if (!KINDS.includes(w.kind)) return 'a task can wake on a pull request, a branch, a file or a time';
  if (w.kind === 'pr') return repoProblem(w.repo) || (Number.isInteger(w.number) && w.number >= 1 ? null : 'a pull request number is 1 or more');
  if (w.kind === 'branch') return repoProblem(w.repo) || branchProblem(w.branch) || (typeof w.from === 'string' && SHA_RE.test(w.from) ? null : 'the branch\'s commit could not be read');
  if (w.kind === 'file') {
    if (typeof w.path !== 'string' || !(w.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(w.path)) || w.path.length > 1024 || /[\u0000-\u001f\u007f]/.test(w.path)) return 'say the file as its full path';
    if (typeof w.from !== 'string' || !(PRINT_RE.test(w.from) || /^stat:\d+:\d+(?:\.\d+)?$/.test(w.from) || w.from === 'missing')) return 'the file could not be fingerprinted';   // 'missing': not made yet (#9659)
    return null;
  }
  return Number.isFinite(w.at) ? null : 'say when to wake';
}

/* ---- reading GitHub and the disk ---- */

/** gh's answer, as a promise of { code, out }. `run(args, done)` is devicedoor.runBounded's shape, bound to gh. */
function ghAsk(run, args) {
  return new Promise((resolve) => {
    try { run(args, (code, out) => resolve({ code, out: String(out || '') })); } catch { resolve({ code: -1, out: '' }); }
  });
}
/* runBounded answers stdout then stderr in one string, so any notice gh prints after its answer follows it. */
function firstLine(out) { return String(out || '').split('\n')[0].trim(); }
function ghFailure(r, what) {
  if (/HTTP 404|Not Found/i.test(r.out)) return { gone: true, problem: 'GitHub has no ' + what + ' that this computer\'s GitHub sign-in can see' };
  if (/HTTP 401|auth login|not logged|authentication/i.test(r.out)) return { problem: GH_SIGNED_OUT };
  return { problem: 'GitHub could not be reached just now' };
}
async function readPr(run, repo, number) {
  const r = await ghAsk(run, ['api', 'repos/' + repo + '/pulls/' + number, '--jq', '[.state, (.merged|tostring)] | @tsv']);
  if (r.code !== 0) return ghFailure(r, 'pull request #' + number + ' in ' + repo);
  const [state, merged] = firstLine(r.out).split('\t');
  if (merged === 'true') return { state: 'merged' };
  if (state === 'closed') return { state: 'closed' };
  if (state === 'open') return { state: 'open' };
  return { problem: 'GitHub answered in a way Kosmos could not read' };
}
async function readBranch(run, repo, branch) {
  // The branches route names one branch exactly (git/ref answers a list for a name that only prefixes others).
  const r = await ghAsk(run, ['api', 'repos/' + repo + '/branches/' + branch, '--jq', '.commit.sha']);
  if (r.code !== 0) {
    const f = ghFailure(r, 'branch ' + branch + ' in ' + repo);
    if (!f.gone) return f;
    /* GitHub also answers 404 for a repository this sign-in can no longer see, so the branch counts as gone only when
       the repository itself still answers. */
    const repoSeen = await ghAsk(run, ['api', 'repos/' + repo, '--jq', '.full_name']);
    return repoSeen.code === 0 ? f : { problem: 'GitHub does not show ' + repo + ' to this computer\'s GitHub sign-in just now' };
  }
  const sha = firstLine(r.out);
  return SHA_RE.test(sha) ? { sha } : { problem: 'GitHub answered in a way Kosmos could not read' };
}
/* A file's fingerprint, or its size and time when it is too big to hash here. { print, size, mtimeMs } or { missing }
   or { problem }. `fs` and `fileprint` are injected so tests stand on a temp folder. */
function readFile(p, deps = {}) {
  const fs = deps.fs || require('node:fs');
  const fileprint = deps.fileprint || require('./fileprint');
  let st;
  try { st = fs.statSync(p); } catch (e) {
    if (e && e.code === 'ENOENT') return { missing: true };
    return e && (e.code === 'EPERM' || e.code === 'EACCES') ? { denied: true, problem: 'the file cannot be read' } : { problem: 'the file cannot be read' };
  }
  if (!st.isFile()) return { problem: 'that is not a file' };
  if (st.size > FILE_HASH_MAX) return { print: 'stat:' + st.size + ':' + st.mtimeMs, size: st.size, mtimeMs: st.mtimeMs };
  const print = fileprint.plain(p);
  if (!PRINT_RE.test(print)) return { problem: 'the file cannot be read' };
  return { print, size: st.size, mtimeMs: st.mtimeMs };
}

/* Where `p` really is (links followed), when the board may watch it: inside the home folder, in no folder whose name
   starts with a dot, and not under ~/Library. Answers { real }, or { denied: true } when this Mac refused the board the
   read (a privacy-protected folder), or {} for every other no. The caller reads the path this returns, so a link swapped
   after the check cannot point the read elsewhere. The real path comes from realpathSync.native, which gives each
   folder's own spelling: macOS folders ignore case, so ~/library must be read as ~/Library. `deps.home` and `deps.fs`
   are test seams. */
function fileAllowed(p, deps = {}) {
  const fs = deps.fs || require('node:fs');
  const nodePath = require('node:path');
  const resolve = (x) => (fs.realpathSync ? (fs.realpathSync.native || fs.realpathSync)(x) : x);
  let home;
  let real;
  try { home = resolve(deps.home || require('node:os').homedir()); } catch { return {}; }
  try { real = resolve(p); } catch (e) { return e && (e.code === 'EPERM' || e.code === 'EACCES') ? { denied: true } : {}; }
  const rel = nodePath.relative(home, real);
  if (!rel || rel.startsWith('..') || nodePath.isAbsolute(rel)) return {};
  const parts = rel.split(nodePath.sep);
  if (parts[0].toLowerCase() === 'library') return {};
  return parts.some((x) => x.startsWith('.')) ? {} : { real };
}

/* kosmos#9659: a file that does not exist YET. Nothing at all is at `p` (not even a dangling link), so its real path
   cannot be read; the nearest folder up the path that does exist is judged instead, by the same rules on ITS real path,
   and the missing names after it may not start with a dot (nor be Library right under the home folder). Answers
   { waiting: true } when the file's own folder exists and is allowed (the file can be made there), { noFolder: name }
   when a folder on the way is missing but the nearest existing one is allowed (named, so the person can make it), or {}
   for every other no (the same one sentence: it never says what exists in a place the board may not look). Judged again
   when the file appears (probe), so a link made there later is refused then. */
function waitingFor(p, deps = {}) {
  const fs = deps.fs || require('node:fs');
  const nodePath = require('node:path');
  // Review 3: never through a `..` (prepare has already replaced each one by a real parent).
  if (p.split(nodePath.sep === '\\' ? /[\\/]+/ : /\/+/).includes('..')) return {};
  /* Review 7: the path AS WRITTEN may not pass through a dot folder or Library under home either, so a link kept in a
     hidden folder (pointing somewhere allowed) cannot be told apart from a missing one. */
  {
    const homes = [deps.home || require('node:os').homedir()];
    try { homes.push((fs.realpathSync.native || fs.realpathSync)(homes[0])); } catch { /* the typed one */ }
    for (const h of homes) {
      const rel = nodePath.relative(h, p);
      if (!rel || rel.startsWith('..') || nodePath.isAbsolute(rel)) continue;
      const bits = rel.split(nodePath.sep);
      if (bits[0].toLowerCase() === 'library' || bits.some((x) => x.startsWith('.'))) return {};
    }
  }
  // Something at the path already (a link, even one to nothing): not a file waiting to be made; deliberately the one refusal.
  try { fs.lstatSync(p); return {}; } catch (e) { if (!e || e.code !== 'ENOENT') return {}; }
  const missing = [nodePath.basename(p)];
  let dir = nodePath.dirname(p);
  for (let i = 0; i < 64; i += 1) {
    let st = null;
    try { st = fs.statSync(dir); } catch (e) {
      if (!e || e.code !== 'ENOENT') return {};
      // Review 1: something IS there (a link to nothing): it is not a missing folder, and what it points at is not said.
      try { fs.lstatSync(dir); return {}; } catch { /* truly missing: go up */ }
    }
    if (st) {
      if (!st.isDirectory()) return {};
      const resolve = (x) => (fs.realpathSync ? (fs.realpathSync.native || fs.realpathSync)(x) : x);
      let home;
      let real;
      try { home = resolve(deps.home || require('node:os').homedir()); real = resolve(dir); } catch { return {}; }
      // The home folder itself may hold the file; any other folder is judged as a watched path would be.
      const where = real === home ? { real } : fileAllowed(dir, deps);
      if (!where.real) return {};
      if (missing.some((x) => !x || x.startsWith('.'))) return {};
      // Review 3: on Windows a short 8.3 name (SSH~1) can stand for a hidden folder; a missing one is not said either way.
      if (process.platform === 'win32' && missing.some((x) => /~\d/.test(x))) return {};
      if (where.real === home && missing[0].toLowerCase() === 'library') return {};
      return missing.length === 1 ? { waiting: true } : { noFolder: missing[0] };
    }
    const up = nodePath.dirname(dir);
    if (up === dir) return {};
    missing.unshift(nodePath.basename(dir));
    dir = up;
  }
  return {};
}

/**
 * The wake to store, from what the caller asked for: `ask` is { pr } | { branch } | { file } | { at } (the words a
 * person writes). Reads GitHub or the disk once, so the stored wake starts from what is true now. Resolves to
 * { wake } or { problem } (a sentence for the person), never rejects. `deps`: { gh (run, or null when gh is not
 * there), now, fs, fileprint }.
 */
async function prepare(ask, deps = {}) {
  const now = Number.isFinite(deps.now) ? deps.now : Date.now();
  const keys = ['pr', 'branch', 'file', 'at'].filter((k) => ask && ask[k] !== undefined);
  if (keys.length !== 1) return { problem: 'say one thing to wake on: --pr, --branch, --file or --at' };
  const k = keys[0];
  try {
    if (k === 'pr') {
      const t = parsePr(ask.pr);
      if (t.problem) return { problem: t.problem };
      if (!deps.gh) return { problem: NO_GH };
      const r = await readPr(deps.gh, t.repo, t.number);
      if (r.problem) return { problem: r.problem };
      if (r.state === 'merged') return { problem: 'that pull request is already merged' };
      if (r.state === 'closed') return { problem: 'that pull request is already closed' };
      return { wake: { kind: 'pr', repo: t.repo, number: t.number } };
    }
    if (k === 'branch') {
      const t = parseBranch(ask.branch);
      if (t.problem) return { problem: t.problem };
      if (!deps.gh) return { problem: NO_GH };
      const r = await readBranch(deps.gh, t.repo, t.branch);
      if (r.problem) return { problem: r.problem };
      return { wake: { kind: 'branch', repo: t.repo, branch: t.branch, from: r.sha } };
    }
    if (k === 'file') {
      /* kosmos#9659 reviews 1 to 3: a full path for THIS computer (a drive letter only on Windows), with its `.` parts,
         repeated separators and a trailing separator taken out by TEXT (they never change which file is meant, so the
         Mac CLI's `$PWD/./notes.md` works). A `..` is NOT tidied: after a link it means the link's real parent (review 3:
         `cd` into a link, then `../notes.md`), so it is left for the real path to decide, as on main; but (review 4) when
         the folder before a `..` is missing or not one the board may watch (judged by its real path, review 5), the one
         refusal is given, so no `..` can say whether such a folder exists, for a file made or not; otherwise
         `<folder>/..` is replaced by that folder's real parent (review 6). On a Mac only `/` separates (a backslash is part of a name).
         Two leading separators (a network share) are refused before any read. Stored wakes keep #8669's shape rule. */
      const P = require('node:path');
      const raw = typeof ask.file === 'string' ? ask.file : '';
      if (raw && /[\u0000-\u001f\u007f]/.test(raw)) { const bad = wakeProblem({ kind: 'file', path: raw, from: 'stat:0:0' }); if (bad) return { problem: bad }; }
      if (raw && (!P.isAbsolute(raw) || /^[\\/]{2}/.test(raw))) return { problem: 'say the file as its full path' };
      const SEP = P.sep === '\\' ? /[\\/]+/ : /\/+/;
      const tidy = (x) => {
        const root = P.parse(x).root;
        const parts = x.slice(root.length).split(SEP).filter((y) => y && y !== '.');
        return root + parts.join(P.sep);
      };
      let p = raw ? tidy(raw) : '';
      /* Review 5: each `..` is judged by the REAL path of what comes before it, not its text (a different letter case for
         home, a link from outside into home, or a link into Library all slipped past a text check): that folder must
         exist and be the home folder or pass fileAllowed. Missing, forbidden, a link to nothing or a refused read: all
         the one refusal, so a `..` cannot say whether a hidden folder or one under Library exists. */
      /* Review 6: once the folder before a `..` is known to exist and to be allowed, `<folder>/..` is that folder's REAL
         parent; the path is rebuilt from it, so what follows (a file made or not) sees no `..` and reveals nothing the
         check above has not already answered. `cd sub; ../todo.md` for a file not made yet then works, and a link's `..`
         is its real parent's, as on main. The rebuilt path is the one stored. */
      if (p.length > 1024) return { problem: 'say the file as its full path' };
      if (p) {
        const fsx = deps.fs || require('node:fs');
        const resolve = (x) => (fsx.realpathSync ? (fsx.realpathSync.native || fsx.realpathSync)(x) : x);
        let homeReal = null;
        try { homeReal = resolve(deps.home || require('node:os').homedir()); } catch { /* no home: nothing passes */ }
        for (let guard = 0; guard < 256; guard += 1) {
          const root = P.parse(p).root;
          const parts = p.slice(root.length).split(SEP);
          const i = parts.indexOf('..');
          if (i < 0) break;
          const before = root + parts.slice(0, i).join(P.sep);
          let real;
          try { real = resolve(before); if (!fsx.statSync(real).isDirectory()) return { problem: CANNOT_WATCH }; } catch { return { problem: CANNOT_WATCH }; }
          // Review 7: the real path in hand is judged (no second read of `before`), and must be a folder.
          if (real !== homeReal && !fileAllowed(real, deps).real) return { problem: CANNOT_WATCH };
          p = P.join(P.dirname(real), ...parts.slice(i + 1));
        }
        if (p.split(SEP).includes('..')) return { problem: CANNOT_WATCH };
      }
      const shape = wakeProblem({ kind: 'file', path: p, from: 'stat:0:0' });
      if (shape) return { problem: shape };
      /* The board reads the file, so it watches only files it should: an ordinary file in the person's home folder,
         outside hidden folders and Library. Every other answer is the same sentence, so a refusal does not say whether
         some other path exists. */
      const cannot = { problem: CANNOT_WATCH };
      const where = fileAllowed(p, deps);
      if (where.denied) return { problem: 'this Mac has not let Kosmos read that file: allow it under System Settings, Privacy & Security, Files and Folders, then set the wake again' };
      if (!where.real) {
        /* kosmos#9659: a file not made yet, in a folder the board may watch: the wake waits for it to be made. */
        const later = waitingFor(p, deps);
        if (later.waiting) return { wake: { kind: 'file', path: p, name: baseName(p).slice(0, 255), from: 'missing' } };
        if (later.noFolder) return { problem: 'there is no folder named ' + plain(later.noFolder, 120) + ' there yet: make it, then set the wake again' };
        return cannot;
      }
      const r = readFile(where.real, deps);
      if (r.denied) return { problem: 'this Mac has not let Kosmos read that file: allow it under System Settings, Privacy & Security, Files and Folders, then set the wake again' };
      if (r.missing || r.problem) return cannot;
      return { wake: { kind: 'file', path: p, name: baseName(p).slice(0, 255), from: r.print, size: r.size, mtimeMs: r.mtimeMs } };
    }
    const t = parseAt(ask.at, now);
    if (t.problem) return { problem: t.problem };
    return { wake: { kind: 'at', at: t.at } };
  } catch {
    return { problem: 'Kosmos could not set that wake' };
  }
}

/**
 * Has `w` happened? Resolves to { met: true, words } | { met: false } | { met: false, problem }; never rejects.
 * `seen` (a Map, per board) remembers a file's size and time from its last fingerprint, so an unchanged file is not
 * read again every minute.
 */
async function probe(w, deps = {}, key = '', seen = new Map()) {
  const now = Number.isFinite(deps.now) ? deps.now : Date.now();
  try {
    if (w.kind === 'at') return now >= w.at ? { met: true, words: 'the time came' } : { met: false };
    if (w.kind === 'pr') {
      if (!deps.gh) return { met: false, problem: NO_GH_NOW };
      const r = await readPr(deps.gh, w.repo, w.number);
      if (r.problem) return { met: false, problem: r.problem };
      if (r.state === 'merged') return { met: true, words: 'it was merged' };
      if (r.state === 'closed') return { met: true, words: 'it was closed without being merged' };
      return { met: false };
    }
    if (w.kind === 'branch') {
      if (!deps.gh) return { met: false, problem: NO_GH_NOW };
      const r = await readBranch(deps.gh, w.repo, w.branch);
      if (r.gone) return { met: true, words: 'the branch is no longer on GitHub' };
      if (r.problem) return { met: false, problem: r.problem };
      return r.sha !== w.from ? { met: true, words: 'it has a new commit (' + r.sha.slice(0, 10) + ')' } : { met: false };
    }
    if (w.kind === 'file') {
      const fs = deps.fs || require('node:fs');
      /* A missing file is taken as removed only on a second look in a row: a drive unplugged or a folder renamed for a
         moment must not spend the wake. Any look that finds the file again forgets the first miss. */
      const removed = () => {
        if (seen.get(key + '#missing') === true) return { met: true, words: 'it was removed' };
        seen.set(key + '#missing', true);
        return { met: false, problem: 'the file is not there just now' };
      };
      /* kosmos#9659: a file not made yet. Nothing there: still waiting (never "removed"). Something there: judged now by
         its real path, as any watched file is, so a link made there into a hidden folder or Library is refused. */
      if (w.from === 'missing') {
        const cannotNow = { met: false, problem: 'Kosmos cannot watch that file' };
        /* Review 1: nothing there is still waiting only while the path still qualifies (its folder not swapped for a link
           into a forbidden place); otherwise the same words as a forbidden file found there, so the answer does not say
           whether anything exists behind that link. */
        try { fs.lstatSync(w.path); } catch (e) {
          // Review 3: a refused read here answers as any other no, so a link swapped onto an unreadable place says nothing.
          if (!e || e.code !== 'ENOENT') return cannotNow;
          const still = waitingFor(w.path, deps);
          if (still.waiting) return { met: false };
          // Review 2: its folder is gone, in a place the board may look (nothing to hide): still waiting, said plainly.
          return still.noFolder ? { met: false, problem: 'the folder is not there just now' } : cannotNow;
        }
        const made = fileAllowed(w.path, deps);
        if (made.denied) return { met: false, problem: 'this Mac has not let Kosmos read that file' };
        if (!made.real) return cannotNow;
        let st;
        // Review 2: lstat, not stat: a real path never ends in a link, so a link swapped in after the check is "not a file".
        try { st = fs.lstatSync(made.real); } catch { return { met: false, problem: 'the file cannot be read' }; }
        return st.isFile() ? { met: true, words: 'it was made' } : { met: false, problem: 'that is not a file' };
      }
      // The path is checked again on every look: a link set up after the wake must not point the board elsewhere.
      const where = fileAllowed(w.path, deps);
      if (where.denied) return { met: false, problem: 'this Mac has not let Kosmos read that file' };
      const real = where.real;
      if (!real) {
        let gone = false;
        try { fs.lstatSync(w.path); } catch (e) { gone = !!(e && e.code === 'ENOENT'); }
        return gone ? removed() : { met: false, problem: 'Kosmos cannot watch that file any more' };
      }
      let st;
      try { st = fs.statSync(real); } catch (e) {
        if (e && e.code === 'ENOENT') return removed();
        return { met: false, problem: 'the file cannot be read' };
      }
      seen.delete(key + '#missing');   // there again
      const last = seen.get(key) || { size: w.size, mtimeMs: w.mtimeMs };
      if (st.size === last.size && st.mtimeMs === last.mtimeMs) return { met: false };
      // Out of this tick's fingerprints: not looked at now, and nothing remembered, so the next tick looks again.
      if (deps.hashes && deps.hashes.left <= 0) return { met: false, later: true };
      if (deps.hashes) deps.hashes.left -= 1;
      const r = readFile(real, deps);
      if (r.missing) return removed();
      if (r.denied) return { met: false, problem: 'this Mac has not let Kosmos read that file' };
      if (r.problem) return { met: false, problem: r.problem };
      if (r.print === w.from) { seen.set(key, { size: r.size, mtimeMs: r.mtimeMs }); return { met: false }; }   // touched, not changed
      return { met: true, words: 'it changed' };
    }
  } catch { /* below */ }
  return { met: false, problem: 'Kosmos could not check it' };
}

function liveTask(p, t, tasks, P) {
  return p && p.archived !== true && !P.isPaused(p) && t && !tasks.progressOf(t).closed;
}

/**
 * The tasks whose wake is still to be looked at: open, in a live project, set, not yet met. Pure.
 * Each is { projectId, n, setAt, wake }.
 */
function pending(projects) {
  const tasks = require('./tasks');
  const P = require('./projects');
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    for (const t of Array.isArray(p && p.tasks) ? p.tasks : []) {
      if (!t || !t.wake || t.wakeMet || !liveTask(p, t, tasks, P)) continue;
      if (wakeProblem(t.wake)) continue;
      out.push({ projectId: p.id, n: t.number, setAt: t.wake.setAt || '', wake: t.wake });
    }
  }
  return out;
}

/**
 * One look. `o`: { projects, now, gh (run or null), fs, fileprint, every (ms between looks at one task; CHECK_EVERY_MS
 * unless a test speeds the tick), state (Map: key -> { at, problem }, per board),
 * seen (Map, per board), save(projectId, n, setAt, { at, words }) }. Resolves to the list of what it did; never rejects.
 * GitHub reads are capped at NET_PER_TICK a tick, the longest-unchecked first.
 */
async function checkTick(o) {
  const out = [];
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const state = o.state instanceof Map ? o.state : BOARD_STATE;
    const seen = o.seen instanceof Map ? o.seen : BOARD_SEEN;
    const items = pending(o.projects);
    const live = new Set(items.map((x) => x.projectId + '#' + x.n + '@' + x.setAt));
    for (const k of [...state.keys()]) if (!live.has(k)) state.delete(k);
    for (const k of [...seen.keys()]) if (!live.has(k.replace(/#missing$/, ''))) seen.delete(k);
    const every = Number.isFinite(o.every) && o.every > 0 ? o.every : CHECK_EVERY_MS;   // a test's faster tick
    const due = items.filter((x) => { const s = state.get(x.projectId + '#' + x.n + '@' + x.setAt); return !s || now - s.at >= every; });
    const net = due.filter((x) => x.wake.kind === 'pr' || x.wake.kind === 'branch')
      .sort((a, b) => ((state.get(a.projectId + '#' + a.n + '@' + a.setAt) || { at: 0 }).at) - ((state.get(b.projectId + '#' + b.n + '@' + b.setAt) || { at: 0 }).at))
      .slice(0, NET_PER_TICK);
    const local = due.filter((x) => x.wake.kind === 'at' || x.wake.kind === 'file');
    const hashes = { left: Number.isInteger(o.hashPerTick) ? o.hashPerTick : HASH_PER_TICK };
    const look = async (x) => {
      const key = x.projectId + '#' + x.n + '@' + x.setAt;
      const r = await probe(x.wake, { gh: o.gh || null, now, fs: o.fs, fileprint: o.fileprint, home: o.home, hashes }, key, seen);
      if (r.later) { out.push({ ...x, act: 'later' }); return; }
      state.set(key, { at: now, problem: r.problem || null });
      if (r.met) {
        let saved = false;
        try { saved = o.save(x.projectId, x.n, x.setAt, { at: new Date(now).toISOString(), words: r.words }) === true; } catch { saved = false; }
        out.push({ ...x, act: 'met', words: r.words, saved });
      } else out.push({ ...x, act: r.problem ? 'unknown' : 'waiting', problem: r.problem || null });
    };
    for (const x of local) await look(x);
    // GitHub reads NET_AT_ONCE at a time, so one slow gh does not hold the rest for its whole time limit.
    for (let i = 0; i < net.length; i += NET_AT_ONCE) await Promise.all(net.slice(i, i + NET_AT_ONCE).map(look));
  } catch { /* best effort */ }
  return out;
}

/** The last check's problem for a task, from the board's memory (`state` of checkTick), or null. */
function problemFor(projectId, t, state = BOARD_STATE) {
  if (!(state instanceof Map) || !t || !t.wake) return null;
  const s = state.get(projectId + '#' + t.number + '@' + (t.wake.setAt || ''));
  return s && s.problem ? s.problem : null;
}

/**
 * The fields a screen and the CLIs show for a task's wake, one derivation for every route (like taskrepeat.fieldsOf):
 * wakeWords ("waits for PR #123 in octo/hello to merge"), and once it happened wakeMetWords ("PR #123 in octo/hello: it
 * was merged") with wakeMetAt and wakeToldAt. {} for a task with none.
 */
function fieldsOf(t, now = Date.now(), problem = null) {
  // Not wakeProblem: a row with this computer's paths left out (#8585) has a file wake with no path, and still says it.
  if (!t || !t.wake || typeof t.wake !== 'object' || !KINDS.includes(t.wake.kind) || !describe(t.wake, now)) return {};
  const out = {};
  if (t.wakeMet && typeof t.wakeMet === 'object') {
    const w = t.wake;
    const subject = w.kind === 'branch' ? w.branch + ' in ' + w.repo : w.kind === 'pr' ? 'PR #' + w.number + ' in ' + w.repo
      : plain(typeof w.name === 'string' && w.name ? w.name : baseName(w.path), 120);
    out.wakeMetWords = (t.wake.kind === 'at' ? 'the wake time came' : subject + ': ' + plain(t.wakeMet.words, 120));
    out.wakeMetAt = t.wakeMet.at || null;
    out.wakeToldAt = t.wakeToldAt || null;
    if (t.wakeTold && typeof t.wakeTold === 'object') { out.wakeToldWho = t.wakeTold.who || null; out.wakeReached = t.wakeTold.reached === true; }
  } else {
    out.wakeWords = waitWords(t.wake, now);
    if (problem) out.wakeProblem = plain(problem, 200);
  }
  // Nobody to tell: no open part has a holder and no agent set it (owed() tells the agent that set it).
  if (!out.wakeToldAt && !t.wake.setBy && !require('./tasks').partsOf(t).some((x) => x && x.who && !x.closedAt)) out.wakeNobody = true;
  return out;
}

/* ---- telling the holder ---- */

/** The tasks whose wake happened and whose holder is still to be told. Pure. */
function owed(projects) {
  const tasks = require('./tasks');
  const P = require('./projects');
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    for (const t of Array.isArray(p && p.tasks) ? p.tasks : []) {
      /* kosmos#11562: a wake is the agent asking to be told, so no hold keeps it back. As duepasttell: a hold stops Kosmos
         handing work out, not its holder learning a fact about it; the line says which hold it is. */
      if (!t || !t.wake || !t.wakeMet || t.wakeToldAt || !liveTask(p, t, tasks, P)) continue;
      if (wakeProblem(t.wake)) continue;
      let everyHolder = [...new Set(tasks.partsOf(t).filter((x) => x && x.who && !x.closedAt).map((x) => x.who))]
        .filter((who) => !P.isSwarmOff(p, who));
      // A task nobody holds wakes the agent that set the wake, which is the one waiting for the event.
      if (!everyHolder.length && t.wake.setBy && !P.isSwarmOff(p, t.wake.setBy)) everyHolder = [t.wake.setBy];
      if (!everyHolder.length) continue;
      // The agent that set the wake is asked first: it is the one waiting for the event.
      const holders = t.wake.setBy && everyHolder.includes(t.wake.setBy) ? [t.wake.setBy, ...everyHolder.filter((h) => h !== t.wake.setBy)] : everyHolder;
      const item = {
        projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, sentence: t.sentence || '',
        setAt: t.wake.setAt || '', wake: t.wake, met: t.wakeMet, holders, members: Array.isArray(p.agents) ? p.agents.slice() : [],
        ...(tasks.isOnHold(t) ? { held: true, forPerson: t.onHoldForPerson === true, byPerson: t.onHoldByPerson === true } : {}),
      };
      // kosmos#11569: tellText reads the task's built mark for the holder told. Not enumerable, so sweep's results,
      // which spread the item, do not carry the whole task record.
      Object.defineProperty(item, 'task', { value: t, enumerable: false });
      out.push(item);
    }
  }
  return out;
}

/* kosmos#11569: what the task's built mark means for the holder told, so a holder does not open the task to find out.
   A colleague's or an unnamed mark in the idle nudge's own words (agentnudge.markFacts and markedLine, one source for
   both lines); the holder's own mark, or one that covers everyone, says so. Nothing for a task with no mark or a
   repeating task (its line is about the run). */
function markWords(item, who, id, now) {
  try { return markWordsOf(item, who, id, now); } catch { return ''; }   // a bad stored record drops this sentence, never the reminder
}
function markWordsOf(item, who, id, now) {
  const t = item.task;
  if (!t || typeof t.builtAt !== 'string' || !t.builtAt || t.repeat || typeof who !== 'string' || !who) return '';
  const tasks = require('./tasks');
  const nudge = require('./agentnudge');
  const ms = Date.parse(t.builtAt);
  const when = Number.isFinite(ms) ? ' (' + require('./taskrepeat').whenWords(ms, now) + ')' : '';
  /* A mark can stand with done-when checks not reported met (built with a note of what is left), so then the line
     says so rather than that the work is done. */
  const open = nudge.openChecksOf(t, tasks).length;
  const about = open > 0 ? '. ' + (open === 1 ? 'One of its done-when checks is' : open + ' of its done-when checks are') + ' not yet reported met.'
    : ', so this is about why the wake was set, not about doing the work again.';
  if (t.builtFreesAll === true) return ' It is already marked built' + when + ', and that mark covers everyone on it' + about;
  if (tasks.builtFor(t, who)) return ' You marked it built' + when + about;
  const parts = tasks.progressOf(t).parts;
  const mine = parts.find((y) => y && y.who === who && !y.closedAt);
  if (!mine) {
    /* No open part of its own (the agent that set the wake, told when nobody holds a part): a colleague's mark covers it
       (tasks.builtForReader), so say who marked it. An unnamed mark says nothing. */
    const names = (Array.isArray(t.builtWho) ? t.builtWho : []).map((x) => nudge.plainWords(x, 80)).filter(Boolean);
    return names.length ? ' It is already marked built by ' + nudge.plainWords(names.join(', '), 160) + when + about : '';
  }
  return nudge.markedLine(nudge.markFacts(t, mine, parts, now, tasks), id === '<project-id>' ? '' : id, item.n, { forWake: true });
}

function tellText(item, holderCard = null, who = holderCard && holderCard.sessionName, now = Date.now()) {
  const id = /^[A-Za-z0-9._-]{1,80}$/.test(item.projectId) && /[^.]/.test(item.projectId) ? item.projectId : '<project-id>';
  const what = item.wake.kind === 'at' ? 'was set to wake you ' + plain(describe(item.wake, now), 120) : 'was waiting for ' + plain(describe(item.wake), 200);
  return 'Kosmos: your task #' + item.n + ' in ' + plain(item.project, 80) + ', "' + plain(item.sentence, 160) + '", ' + what
    + (item.wake.kind === 'at' ? ', and that time has come.' : ', and ' + plain(item.met && item.met.words, 120) + '.')
    + markWords(item, who, id, now)
    + (!item.held ? ' Pick it up now.'
      : item.byPerson ? ' Your person put the task on hold: ask them whether this changes that.'
      : ' The task is still on hold' + (item.forPerson ? ', waiting on your person' : '') + ': check whether this changes that; kosmos task unhold ' + id + ' ' + item.n + ' takes it off.')
    + ' Kosmos tells you this once; to wait for something else, set a new wake with kosmos task wake ' + id + ' ' + item.n + '.'
    // A blocked report stands through the agent's next turns (automatic reports do not replace it), so say how to end it.
    // Only the agent's own report reaches here blocked (tellableCard): widen that and this sentence must be re-read.
    + (holderCard && holderCard.state === 'blocked' ? ' Your card still says you are blocked; if this was what you were waiting for, run kosmos report clear.' : '');
}

/* Store that the holder was told (or could not be), and record it in the task's history. Only for the wake it was
   about: a wake set again since is left alone. */
function markTold(item, who, outcome, now = Date.now()) {
  const projects = require('./projects');
  const taskchat = require('./taskchat');
  const NONE = Symbol('no write');
  try {
    projects.mutate(item.projectId, (p) => {
      const x = (p.tasks || []).find((t) => t && t.number === item.n);
      if (!x || !x.wake || (x.wake.setAt || '') !== item.setAt || x.wakeToldAt) throw NONE;   // nothing to write back
      return { ...p, tasks: p.tasks.map((t) => (t === x ? { ...x, wakeToldAt: new Date(now).toISOString(), wakeTold: { who, reached: outcome === 'reached' } } : t)) };
    });
  } catch (err) {
    if (err === NONE) return;
    throw err;
  }
  taskchat.record(item.projectId, item.n, { kind: 'wake-told', told: who, reached: outcome === 'reached' });
}

/**
 * kosmos#8669 follow-up: a holder the tell may type into. An idle card (the Assigner's test), or a card blocked by the
 * agent's own report whose screen is at its prompt (status.reconcileReport's blockedAtPrompt): an agent usually sets a
 * wake exactly when it reports being blocked on the thing it waits for, and before this that report held the tell for
 * as long as it stood (measured on a real board: woken at the merge, never told). A remembered screen waits for a
 * fresh look, as the idle test does; needs_you and the hook's automatic blocked reports stay held.
 */
function tellableCard(c) {
  if (require('./agentnudge').nudgeableCard(c)) return true;
  return Boolean(c && c.sessionName && c.isNamedOurs === true && c.state === 'blocked'
    && 'blockedAtPrompt' in c && c.blockedAtPrompt === true   // `in` first: a strict test card throws on a missing field
    && !require('./status').stateIsRemembered(c) && !(c.swarm && c.swarm.active === false));
}

/**
 * One telling pass, repeatdue.sweep's delivery loop gate for gate (copied, as repeatdue copies missedtell's, because
 * each loop's tuning belongs to its own case), except its first gate: [tellableCard], not the idle test alone.
 * `o`: { projects, roster, now, allowed, limit, sent, book, idleSeen, idleSince, deliver, DELIVERY, log, mark, items,
 * recentTyped }. Never throws.
 */
function sweep(o) {
  const results = [];
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const mark = typeof o.mark === 'function' ? o.mark : markTold;
    const book = o.book instanceof Map ? o.book : new Map();
    const sent = Array.isArray(o.sent) ? o.sent : [];
    while (sent.length && now - sent[0] >= HOUR_MS) sent.shift();
    const cap = o.limit && o.limit.on === true && Number.isInteger(o.limit.perHour) ? o.limit.perHour : Infinity;
    const cards = new Map((Array.isArray(o.roster) ? o.roster : []).filter((a) => a && a.sessionName).map((a) => [a.sessionName, a]));
    const seen = o.idleSeen instanceof Map ? o.idleSeen : new Map();
    for (const [sn, c] of cards) {
      if (!tellableCard(c)) { seen.delete(sn); continue; }
      const e = seen.get(sn);
      seen.set(sn, e && now - e.at <= SEEN_GAP_MS ? { since: e.since, at: now } : { since: now, at: now });
    }
    const items = Array.isArray(o.items) ? o.items : owed(o.projects);
    const live = new Set(items.map((x) => x.projectId + '#' + x.n + '@' + x.setAt));
    for (const k of [...book.keys()]) if (!live.has(k)) book.delete(k);
    const typedTo = new Set();
    const recent = o.recentTyped instanceof Map ? o.recentTyped : new Map();
    const say = (r) => { if (typeof o.log === 'function') { try { o.log(r); } catch { /* never breaks a pass */ } } };
    for (const item of items) {
      try {
        const key = item.projectId + '#' + item.n + '@' + item.setAt;
        if (book.get(key) === 'told') { results.push({ ...item, act: 'held', because: 'already told; its mark could not be saved' }); continue; }
        const onProject = item.holders.filter((h) => item.members.includes(h));
        // Not spent: a holder put back on the project is still told.
        if (!onProject.length) { results.push({ ...item, act: 'held', because: 'no holder is on the project' }); continue; }
        if (o.allowed !== true) { results.push({ ...item, act: 'held', because: 'Kosmos does not type into agents yet' }); continue; }
        let picked = null;
        let because = 'no holder is running';
        for (const h of onProject) {
          const card = cards.get(h);
          if (!card) continue;
          if (!tellableCard(card)) { because = 'the holder is not idle, or cannot be typed into'; continue; }
          if (typedTo.has(h) || now - (Number(recent.get(h)) || -Infinity) < MINUTE_MS) { because = 'one line to an agent per minute'; continue; }
          let since = null;
          if (typeof o.idleSince === 'function') { try { since = o.idleSince(h); } catch { since = null; } }
          if (!Number.isFinite(since)) { const idle = seen.get(h); since = idle ? idle.since : null; }
          if (!Number.isFinite(since) || now - since < SETTLED_MS) {
            because = card.state === 'blocked' ? 'the holder has only just come to its prompt' : 'the holder has only just gone idle';
            continue;
          }
          picked = h; break;
        }
        if (!picked) { results.push({ ...item, act: 'held', because }); continue; }
        if (sent.length >= cap) { results.push({ ...item, act: 'held', because: 'Agent Communication\'s limit of ' + cap + ' an hour is reached' }); continue; }
        typedTo.add(picked);
        recent.set(picked, now);
        seen.delete(picked);
        let state = null;
        let wait = false;
        try { const r = o.deliver(picked, tellText(item, cards.get(picked), picked, now), o.roster); state = r && r.state; wait = Boolean(r && (r.held === true || r.busy === true)); }
        catch { state = (o.DELIVERY && o.DELIVERY.UNCONFIRMED) || 'unconfirmed'; }
        if (wait) { results.push({ ...item, act: 'held', because: 'the holder cannot take a line just now', delivery: state }); continue; }
        const D = o.DELIVERY || {};
        const reached = (D.PLACED != null && state === D.PLACED) || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
        const tries = (Number(book.get(key)) || 0) + 1;
        if (reached) { sent.push(now); book.set(key, 'told'); mark(item, picked, 'reached', now); }
        else if (tries >= MAX_TRIES) { book.set(key, 'told'); mark(item, picked, 'not reached', now); }
        else book.set(key, tries);
        results.push({ ...item, act: 'tell', to: picked, reached, delivery: state, tries });
        say({ holder: picked, task: item.n, project: item.projectId, reached, delivery: state, tries });
      } catch (err) {
        results.push({ ...item, act: 'error', because: String((err && err.message) || err) });
      }
    }
  } catch { /* never throws: a pass is best-effort */ }
  return { results };
}

module.exports = {
  KINDS, TICK_MS, CHECK_EVERY_MS, NET_PER_TICK, HASH_PER_TICK, FILE_HASH_MAX, GH_TIMEOUT_MS, MAX_TRIES,
  parsePr, parseBranch, parseAt, repoProblem, branchProblem, wakeProblem, describe, waitWords,
  prepare, probe, pending, checkTick, problemFor, fieldsOf, owed, tellText, markTold, tellableCard, sweep,
};
