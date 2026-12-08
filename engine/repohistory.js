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
 *     GIT_ALLOW_PROTOCOL=none (any git: no transport is allowed, and unlike protocol.allow=never, which a checkout's own
 *     protocol.<name>.allow overrides (review 2 reproduced it), the variable replaces every config rule).
 *   - core.fsmonitor: read only by commands that read the index, which none of these do; turned off anyway.
 *   - hooks: none of these commands runs one.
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
  return Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' });
}

/* The command line and environment every call uses, exported so a test can run the very same invocation. --git-dir names
   this checkout's own .git (a folder, or a linked worktree's gitdir file, under the name the lister saw), so git never
   climbs to a parent repository when this one is not a repository at all. */
function invocation(gitDir, args) {
  return { argv: ['-c', 'core.fsmonitor=false', '-c', 'protocol.allow=never', `--git-dir=${gitDir}`, ...args], env: gitEnv() };
}

/* Resolves { out } or { missing: true } (no git on this computer) or { failed: true }. */
function defaultRun(gitDir, args, waitMs) {
  return new Promise((resolve) => {
    const inv = invocation(gitDir, args);
    execFile('git', inv.argv, {
      timeout: Math.max(1, Math.min(GIT_WAIT_MS, waitMs)), maxBuffer: 1024 * 1024, windowsHide: true, env: inv.env,
    }, (err, stdout) => {
      if (err && err.code === 'ENOENT') resolve({ missing: true });
      else resolve(err ? { failed: true } : { out: String(stdout) });
    });
  });
}

const stopped = (r) => r.missing || r.outOfTime || r.aborted;

/* One checkout. Resolves { common, remote, total, branches: [{ name, commits }], cut } or { error } or { missing: true } or
   { outOfTime: true }. branches: those with commits no remote has (with no remote, every branch with a commit). total:
   with no remote, the commits on all branches together, each counted once. */
async function checkOne(dir, ask) {
  const common = await ask(['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (common.out === undefined) return stopped(common) ? common : { error: 'git could not read it' };
  const remotes = await ask(['remote']);
  if (remotes.out === undefined) return stopped(remotes) ? remotes : { error: 'git could not read it' };
  const hasRemote = remotes.out.split('\n').some((l) => l.trim());
  const refs = await ask(['for-each-ref', '--format=%(refname)', 'refs/heads/']);
  if (refs.out === undefined) return stopped(refs) ? refs : { error: 'git could not read it' };
  const all = refs.out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('refs/heads/'));
  const names = all.slice(0, MAX_BRANCHES);
  const count = async (args) => {
    const got = await ask(['rev-list', '--count', ...args]);
    if (got.out === undefined) return stopped(got) ? got : { error: 'git could not count its commits' };
    const n = Number(got.out.trim());
    return Number.isInteger(n) ? { n } : { error: 'git could not count its commits' };
  };
  const branches = [];
  for (const ref of names) {
    const c = await count(hasRemote ? [ref, '--not', '--remotes'] : [ref]);
    if (c.n === undefined) return c;
    if (c.n > 0) branches.push({ name: ref.slice('refs/heads/'.length), commits: c.n });
  }
  let total = 0;
  if (!hasRemote && branches.length) {
    const t = await count(['--branches']);
    if (t.n === undefined) return t;
    total = t.n;
  }
  return { common: common.out.trim(), remote: hasRemote, total, branches, cut: all.length > names.length };
}

/* Every checkout in the skipped list whose branches hold history no remote has, or that could not be checked. Resolves
   { repos, incomplete, why }: repos [{ stored, remote, total, branches }] or [{ stored, error }]; incomplete, with its
   reasons in why, when the skipped list was cut short, a bound was reached, or the time ran out. A linked worktree and
   its main checkout share one repository, so it is named once, under the first folder found. */
async function notOnARemote(skipped, skippedExtra, roots, deps = {}) {
  const run = deps.run || defaultRun;
  const now = deps.now || Date.now;
  const until = now() + (deps.budgetMs || BUDGET_MS);
  const found = reposIn(skipped, roots);
  const repos = [];
  const why = [];
  const commons = new Set();
  if (skippedExtra > 0) why.push('more folders were left out than this download names');
  if (found.length > MAX_REPOS) why.push(`only the first ${MAX_REPOS} repositories were checked`);
  for (const r of found.slice(0, MAX_REPOS)) {
    const ask = async (args) => {
      if (deps.aborted && deps.aborted()) return { aborted: true };
      const left = until - now();
      if (left <= 0) return { outOfTime: true };
      return run(r.gitDir, args, left);
    };
    const got = await checkOne(r.gitDir, ask);
    if (got.aborted) { why.push('the download stopped before the check finished'); break; }
    if (got.outOfTime) { why.push('the check ran out of time'); break; }
    if (got.missing) { why.push('git is not installed on this computer, so no repository could be checked'); break; }
    if (got.error) { repos.push({ stored: r.stored, error: got.error }); continue; }
    if (got.cut) why.push(`${r.stored} has more than ${MAX_BRANCHES} branches; only the first were checked`);
    let key = got.common;
    try { key = fs.realpathSync.native(got.common); } catch { /* as git said it */ }
    if (commons.has(key)) continue;
    commons.add(key);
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
  if (r.error) return `${r.stored}: could not be checked (${r.error}); push it to be sure`;
  if (!r.remote) return `${r.stored}: not copied anywhere else (it has no remote), so all of it (${plural(r.total, 'commit', 'commits')}) is only on this computer`;
  const which = r.branches.map((b) => `${maskName(b.name)} (${plural(b.commits, 'commit', 'commits')})`).join(', ');
  return `${r.stored}: work not yet sent to its remote (as far as this computer last heard from it), on ${which}`;
}

/* The section for LEFT-OUT.txt, ending with a blank line, or nothing when there is nothing to say. */
function leftOutLines(result) {
  if (!result || (!result.repos.length && !result.incomplete)) return [];
  const lines = ['The files of your code folders are in this download, but not their saved history (.git). Before this computer',
    'is turned off, send these to GitHub, or wherever they live (push them), or ask the agent that works in each one to:'];
  for (const r of result.repos) lines.push(`  ${sentence(r)}`);
  const noneChecked = result.why.some((w) => /^git is not installed|^the check itself failed/.test(w));
  if (!result.repos.length) lines.push(noneChecked ? '  none could be checked' : '  none found among those checked');
  if (result.incomplete) lines.push(`  This list may be incomplete: ${result.why.join('; ')}.`);
  lines.push('');
  return lines;
}

module.exports = { reposIn, checkOne, notOnARemote, sentence, leftOutLines, maskName, invocation, MAX_REPOS, MAX_BRANCHES };
