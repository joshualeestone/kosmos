'use strict';
/* kosmos#7508 slice 2: is the commit a code-fix task names still kept, and does a remote have it? Read when the Tasks
 * view is read, not once at close, because the loss this card is about can happen after the task closes, and a fix
 * pushed after its mark should stop saying it is only on this computer.
 *
 * The answer, for the commit's repository (its shared git directory, as `kosmos task built --commit` recorded it):
 *   { state: 'kept', onRemote }   the repository has the commit object: it was committed. onRemote says whether a
 *                                 remote-tracking ref contains it (null when the walk could not answer)
 *   { state: 'missing' }          the repository answers and has no such object (cat-file -e exits 1)
 *   { state: 'unknown' }          the repository is gone, or git could not answer (a timeout, a signal, any other exit):
 *                                 never shown as missing
 * Review 3: "no ref contains it" is NOT missing. This repo merges by rebase, so main carries another sha, and cleanup
 * then deletes the branch: a fix merged as it should be has its object and no ref. The object is what proves it was
 * committed, which is the failure the card is about. Git prunes unreachable objects after two weeks by default, so the
 * route checks only tasks closed in the last CHECK_WINDOW_MS (a later object loss is git's cleanup, not a lost fix).
 *
 * The repository is a path an agent's own mark recorded, and only a token-holding agent can set the field. These git
 * commands only read (rev-parse, cat-file, for-each-ref). Each runs with fsmonitor and the hooks path off, no optional
 * locks, no lazy fetch of a missing object (a partial clone would otherwise go to its remote) and every transport
 * refused, so the check never reaches the network.
 *
 * Bounded and never blocking: git runs asynchronously with a time limit per call (at most four calls per check),
 * answers are kept for TTL_MS, and a request starts at most `budget.left` new checks; past that a row gets no answer
 * (null), which the page reads as "not checked this time".
 */
const fs = require('node:fs');
const childProcess = require('node:child_process');

const TTL_MS = 5 * 60 * 1000;
/* review 2: an 'unknown' (often a slow history walk on a big repository) is tried again sooner. */
const UNKNOWN_TTL_MS = 30 * 1000;
/* Git's default gc.pruneExpire: past it an unreachable object may be cleaned away, so an older closed task is not checked. */
const CHECK_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const GIT_TIMEOUT_MS = 3000;
const cache = new Map();
/* Review 4: a check already running is shared, so two reads at once (a poll and a second tab) start it once. */
const pending = new Map();
/* Review 6: checks running at once on this board, whatever request started them; past it a row is not checked this read. */
const MAX_RUNNING = 8;
let running = 0;

/** git, resolving its standard output, or rejecting with the child's status, signal and code. */
function runGit(args) {
  return new Promise((resolve, reject) => {
    childProcess.execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), '-c', 'protocol.allow=never', '-c', 'core.alternateRefsCommand=', ...args],
      { encoding: 'utf8', timeout: GIT_TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_NOSYSTEM: '1' } }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
}
/* Only a plain exit status of 1 means "no such object"; a time limit, a signal or a spawn failure is no answer. */
const exitedOne = (err) => !!err && err.code === 1 && !err.signal && !err.killed;

async function answer({ repo, sha }, git, exists) {
  if (!exists(repo)) return { state: 'unknown' };
  try { await git(['--git-dir', repo, 'rev-parse', '--git-dir']); } catch { return { state: 'unknown' }; }
  try { await git(['--git-dir', repo, 'cat-file', '-e', sha]); } catch (err) { return { state: exitedOne(err) ? 'missing' : 'unknown' }; }
  let onRemote = null;
  try { onRemote = String(await git(['--git-dir', repo, 'for-each-ref', '--contains', sha, '--count=1', '--format=%(refname)', 'refs/remotes'])).trim() !== ''; } catch { onRemote = null; }
  return { state: 'kept', onRemote };
}

function prune(now) {
  for (const [k, v] of cache) if (now - v.at >= (v.result.state === 'unknown' ? UNKNOWN_TTL_MS : TTL_MS)) cache.delete(k);
}

/**
 * The check for one task that names a commit, or null when it names none or the request's budget is spent. `budget`
 * is { left: n }, shared by one request's rows; `git` (resolving stdout, rejecting as execFile does), `exists` and `now`
 * are test seams.
 */
async function checkTask(t, { budget = { left: 10 }, git = runGit, exists = fs.existsSync, now = Date.now } = {}) {
  if (!t || typeof t.landedCommit !== 'string' || typeof t.landedRepo !== 'string') return null;
  const key = t.landedRepo + '\u0000' + t.landedCommit;
  const hit = cache.get(key);
  if (hit && now() - hit.at < (hit.result.state === 'unknown' ? UNKNOWN_TTL_MS : TTL_MS)) return hit.result;
  if (pending.has(key)) return pending.get(key);
  if (!(budget.left > 0) || running >= MAX_RUNNING) return null;
  budget.left -= 1;
  running += 1;
  const run = (async () => {
    let result;
    try { result = await answer({ repo: t.landedRepo, sha: t.landedCommit }, git, exists); } catch { result = { state: 'unknown' }; }
    prune(now());
    cache.set(key, { result, at: now() });
    return result;
  })();
  pending.set(key, run);
  try { return await run; } finally { pending.delete(key); running -= 1; }
}

/**
 * kosmos#8555: the answer a check already has for this task's commit, or null. Never runs git and never starts a check,
 * so a synchronous reader (the task page's payload) can carry what the Tasks view last found without its cost.
 */
function cachedFor(t, { now = Date.now } = {}) {
  if (!t || typeof t.landedCommit !== 'string' || typeof t.landedRepo !== 'string') return null;
  const hit = cache.get(t.landedRepo + '\u0000' + t.landedCommit);
  if (!hit || now() - hit.at >= (hit.result.state === 'unknown' ? UNKNOWN_TTL_MS : TTL_MS)) return null;
  return hit.result;
}

/* kosmos#10975 (feedback #10942 item 1): is a built task's landed commit already on the main branch? Many such tasks
   still read "built, waiting", and a person reads that as not shipped. Kept apart from checkTask, whose answer other
   readers pin, with its own cache; the route asks only for a built, open task whose commit is kept.

   The answer: true (on main), false (not found there) or null (could not tell; never shown either way).
   - main is the remote's default branch: refs/remotes/origin/HEAD's target, else origin/main, else origin/master. A
     repository with none of them answers null.
   - (a) the commit is an ancestor of it: a merge-commit repository;
   - (b) else its patch-id equals the patch-id of a commit on main that it does not contain (`<sha>..<main>`, newest
     first, at most PATCH_SCAN): a rebase, or a squash of that one commit, carries another sha with the same change,
     and always lands after the fix's fork point. kosmos merges by rebase (see the header).
   Review 1: both sides are made by the same plumbing (`diff-tree -p`), with renames, external diff programs and
   textconv off and the prefixes fixed, so the repository's own diff settings can neither change an id on one side
   only nor run a program. Review 2: main's side goes PATCH_CHUNK commits at a time and stops at the first match, so a
   big main does not need one huge read; and it shares checkTask's MAX_RUNNING, holding at most IN_MAIN_SLOTS of it
   (review 3) so a long scan never crowds the cheaper check out.
   An ancestor that was already on main when the task was marked (a mark naming an old commit) reads true as well: the
   commit is in main, which is all the row says.
   false means not found within the scan, never "certainly not merged": a squash of several commits, a rebase that
   changed the fix's context lines, or a fix older than the newest PATCH_SCAN commits main has since its fork all read
   false. false is never shown (the rows keep their wait words), so the cost is a missing word, never a wrong one. Read-only git, as checkTask's, with the same switches; patch-id reads the patches on its standard input. */
const PATCH_SCAN = 1000;
const PATCH_CHUNK = 100;
const IN_MAIN_SLOTS = 3;
/* Review 4: one whole check stops by about this time: the clock is read before each chunk, and each chunk's two calls
   get only the time left (at least a second; review 5), so a slot is never held for minutes. */
const IN_MAIN_DEADLINE_MS = 60 * 1000;
let inMainRunning = 0;
const DIFF_ARGS = ['-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', '-c', 'diff.srcPrefix=a/', '-c', 'diff.dstPrefix=b/'];
const DIFF_TREE = ['diff-tree', '-p', '--no-color', '--no-renames', '--no-ext-diff', '--no-textconv', '--full-index'];
const PATCH_MAX_BUFFER = 64 * 1024 * 1024;
const PATCH_TIMEOUT_MS = 20000;
const inMainCache = new Map();
const inMainPending = new Map();

/** git with `input` on its standard input (patch-id), resolving stdout; the same switches and limits as runGit. */
function runGitInput(args, input, { maxBuffer = PATCH_MAX_BUFFER, timeout = PATCH_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = childProcess.execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), '-c', 'protocol.allow=never', '-c', 'core.alternateRefsCommand=', ...args],
      { encoding: 'utf8', timeout, windowsHide: true, maxBuffer, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_NOSYSTEM: '1' } }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
    child.stdin.on('error', () => {});   // a git that exits early closes its input; the callback reports why
    child.stdin.end(input);
  });
}
/* Big outputs (a log with its diffs) get a larger buffer and time limit than runGit's. */
function runGitBig(args) {
  return new Promise((resolve, reject) => {
    childProcess.execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), '-c', 'protocol.allow=never', '-c', 'core.alternateRefsCommand=', ...args],
      { encoding: 'utf8', timeout: PATCH_TIMEOUT_MS, windowsHide: true, maxBuffer: PATCH_MAX_BUFFER, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_NOSYSTEM: '1' } }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
}
/* The patch-ids `git patch-id --stable` prints for a patch stream, as a Set of ids (its lines are "<id> <commit>"). */
const patchIds = (out) => new Set(String(out).split('\n').map((l) => l.trim().split(/\s+/)[0]).filter((x) => /^[0-9a-f]{40,64}$/.test(x)));

async function mainRef(repo, git) {
  try {
    const head = String(await git(['--git-dir', repo, 'symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'])).trim();
    // Review 2: symbolic-ref prints a target that may no longer exist (a default branch renamed), so it must resolve.
    if (/^refs\/remotes\/origin\/[^\s]+$/.test(head)) { await git(['--git-dir', repo, 'rev-parse', '--verify', '--quiet', head + '^{commit}']); return head; }
  } catch { /* not set: try the usual names */ }
  for (const ref of ['refs/remotes/origin/main', 'refs/remotes/origin/master']) {
    try { await git(['--git-dir', repo, 'rev-parse', '--verify', '--quiet', ref + '^{commit}']); return ref; } catch { /* next */ }
  }
  return null;
}

async function inMainAnswer({ repo, sha }, { git, big, input, exists, now = Date.now }) {
  const until = now() + IN_MAIN_DEADLINE_MS;
  if (!exists(repo)) return null;
  const ref = await mainRef(repo, git);
  if (!ref) return null;
  try { await git(['--git-dir', repo, 'merge-base', '--is-ancestor', sha, ref]); return true; } catch (err) { if (!exitedOne(err)) return null; }
  let own;
  try { own = patchIds(await input(['--git-dir', repo, 'patch-id', '--stable'], await big([...DIFF_ARGS, '--git-dir', repo, ...DIFF_TREE, '--root', sha]))); } catch { return null; }
  if (own.size !== 1) return own.size === 0 ? false : null;   // an empty change has no patch-id: nothing on main can match it
  let list;
  try { list = String(await git(['--git-dir', repo, 'rev-list', '--no-merges', '--max-count=' + PATCH_SCAN, sha + '..' + ref])); } catch { return null; }
  if (!list.trim()) return false;   // main has nothing the fix lacks
  const id = [...own][0];
  const shas = list.split('\n').map((l) => l.trim()).filter((l) => /^[0-9a-f]{40,64}$/.test(l));
  for (let i = 0; i < shas.length; i += PATCH_CHUNK) {
    if (now() > until) return null;   // review 4: out of time is could-not-tell, never false
    const chunk = shas.slice(i, i + PATCH_CHUNK).join('\n') + '\n';
    try {
      const left = () => ({ timeout: Math.max(1000, Math.min(PATCH_TIMEOUT_MS, until - now())) });
      if (patchIds(await input(['--git-dir', repo, 'patch-id', '--stable'], await input([...DIFF_ARGS, '--git-dir', repo, ...DIFF_TREE, '--stdin'], chunk, left()), left())).has(id)) return true;
    } catch { return null; }
  }
  return false;
}

/**
 * kosmos#10975: true, false or null (above) for task `t`'s landed commit, or undefined when it names none or this read's
 * budget is spent. `budget` is { left: n }, shared with nothing else. Cached for TTL_MS, a could-not-tell too. `git`, `big`, `input`, `exists`
 * and `now` are test seams.
 */
async function inMainOf(t, { budget = { left: 5 }, git = runGit, big = runGitBig, input = runGitInput, exists = fs.existsSync, now = Date.now } = {}) {
  if (!t || typeof t.landedCommit !== 'string' || typeof t.landedRepo !== 'string') return undefined;
  const key = t.landedRepo + '\u0000' + t.landedCommit;
  const hit = inMainCache.get(key);
  if (hit && now() - hit.at < TTL_MS) return hit.result;   // review 2: a could-not-tell too, so a big main is not redone every 30 s
  if (inMainPending.has(key)) return inMainPending.get(key);
  if (!(budget.left > 0) || running >= MAX_RUNNING || inMainRunning >= IN_MAIN_SLOTS) return undefined;   // review 2: one cap with checkTask
  budget.left -= 1;
  running += 1;
  inMainRunning += 1;
  const run = (async () => {
    let result;
    try { result = await inMainAnswer({ repo: t.landedRepo, sha: t.landedCommit }, { git, big, input, exists, now }); } catch { result = null; }
    for (const [k, v] of inMainCache) if (now() - v.at >= TTL_MS) inMainCache.delete(k);
    inMainCache.set(key, { result, at: now() });
    return result;
  })();
  inMainPending.set(key, run);
  try { return await run; } finally { inMainPending.delete(key); running -= 1; inMainRunning -= 1; }
}

function resetForTests() { cache.clear(); pending.clear(); running = 0; inMainCache.clear(); inMainPending.clear(); inMainRunning = 0; }

module.exports = { checkTask, cachedFor, inMainOf, resetForTests, TTL_MS, UNKNOWN_TTL_MS, CHECK_WINDOW_MS, MAX_RUNNING, PATCH_SCAN, IN_MAIN_SLOTS, IN_MAIN_DEADLINE_MS };
