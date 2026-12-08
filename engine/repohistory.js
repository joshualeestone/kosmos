'use strict';
/**
 * kosmos#10157 item 2: which code checkouts in an export hold history that exists nowhere else.
 *
 * The export never carries a .git folder (backupscan denies it: its objects are compressed, so no credential scan can read
 * them, and its config is a common home for a token in a remote URL). A person moving off a cloud computer can still lose
 * work that way: a repository with no remote, or local branches with commits no remote has. This names them, so the
 * summary and LEFT-OUT.txt can say "push these first". The decision and what was rejected are on kosmos#10157.
 *
 * It asks git, read-only and offline: `remote`, `for-each-ref refs/heads`, and `rev-list --count`. No fetch, so "a remote
 * does not have" means as of that checkout's last fetch, and the words say so. Nothing here reads the index or the work
 * tree, and core.fsmonitor is turned off for every call, so a checkout's own config cannot start a program through it.
 *
 * The repositories are found in the export's own skipped list (each .git folder is listed there as "git internals"), so
 * nothing walks the folders a second time. That list is capped; when it was cut short (skippedExtra), the result says
 * it may be incomplete rather than claiming a full count.
 */
const path = require('path');
const { execFile } = require('child_process');

const MAX_REPOS = 100;
const MAX_BRANCHES = 200;
const GIT_WAIT_MS = 10 * 1000;
// The summary runs each time Settings > Advanced opens, so the whole check has a budget; past it the result says incomplete.
const BUDGET_MS = 20 * 1000;

/* The repositories behind the skipped list's .git folders: { stored: the checkout's path as the export names it, dir: its
   folder on disk }. roots: the export's roots ({ name, path }). A root's name can have several parts, so the longest
   name the stored path starts with is its root, as dataexport.collect does for files. */
function reposIn(skipped, roots) {
  const named = (roots || []).filter((r) => r && typeof r.name === 'string' && r.name && typeof r.path === 'string')
    .sort((a, b) => b.name.length - a.name.length);
  const out = [];
  const seen = new Set();
  for (const s of skipped || []) {
    if (!s || typeof s.path !== 'string' || typeof s.why !== 'string' || !/^git internals/.test(s.why)) continue;
    if (!/(^|\/)\.git$/i.test(s.path)) continue;   // the folder itself, not a file named inside one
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
    out.push({ stored, dir });
  }
  return out;
}

function defaultRun(dir, args) {
  return new Promise((resolve) => {
    // --git-dir names this checkout's own .git (a folder, or a linked worktree's gitdir file), so git never climbs to a
    // parent repository when this one is not a repository at all.
    execFile('git', ['-c', 'core.fsmonitor=false', `--git-dir=${path.join(dir, '.git')}`, ...args], {
      timeout: GIT_WAIT_MS, maxBuffer: 1024 * 1024, windowsHide: true,
      env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }),
    }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}

/* One checkout: { remote: true|false, branches: [{ name, commits }] } for branches with commits no remote has (all of
   them when there is no remote), or { error } when git could not answer. */
async function checkOne(dir, run) {
  const remotes = await run(dir, ['remote']);
  if (remotes === null) return { error: 'git could not read it' };
  const hasRemote = remotes.split('\n').some((l) => l.trim());
  const refs = await run(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']);
  if (refs === null) return { error: 'git could not read it' };
  const names = refs.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, MAX_BRANCHES);
  const branches = [];
  for (const name of names) {
    const args = hasRemote ? ['rev-list', '--count', `refs/heads/${name}`, '--not', '--remotes'] : ['rev-list', '--count', `refs/heads/${name}`];
    const got = await run(dir, args);
    const n = got === null ? NaN : Number(got.trim());
    if (!Number.isInteger(n)) return { error: 'git could not count its commits' };
    if (n > 0) branches.push({ name, commits: n });
  }
  return { remote: hasRemote, branches };
}

/* Every checkout in the skipped list that needs pushing, or that could not be checked. Resolves { repos, incomplete }:
   repos [{ stored, remote, branches }] or [{ stored, error }]; incomplete when the skipped list was cut short, there
   were more repositories than MAX_REPOS, or the time budget ran out before the last one. */
async function notOnARemote(skipped, skippedExtra, roots, deps = {}) {
  const run = deps.run || defaultRun;
  const now = deps.now || Date.now;
  const until = now() + (deps.budgetMs || BUDGET_MS);
  const found = reposIn(skipped, roots);
  const repos = [];
  let cut = false;
  for (const r of found.slice(0, MAX_REPOS)) {
    if (now() > until) { cut = true; break; }
    const got = await checkOne(r.dir, run);
    if (got.error) repos.push({ stored: r.stored, error: got.error });
    else if (!got.remote || got.branches.length) repos.push({ stored: r.stored, remote: got.remote, branches: got.branches });
  }
  return { repos, incomplete: cut || skippedExtra > 0 || found.length > MAX_REPOS };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* One plain sentence per repository, for LEFT-OUT.txt and the page. */
function sentence(r) {
  if (r.error) return `${r.stored}: could not be checked (${r.error}); push it to be sure`;
  const total = r.branches.reduce((n, b) => n + b.commits, 0);
  if (!r.remote) return `${r.stored}: has no remote, so its whole history (${plural(total, 'commit', 'commits')}) is only on this computer`;
  const which = r.branches.map((b) => `${b.name} (${plural(b.commits, 'commit', 'commits')})`).join(', ');
  return `${r.stored}: ${plural(r.branches.length, 'branch has', 'branches have')} commits its remote does not have, as of its last fetch: ${which}`;
}

function leftOutLines(result) {
  if (!result || (!result.repos.length && !result.incomplete)) return [];
  const lines = ['Code history (.git) is never in this download. These repositories have history that is only on this computer;',
    'push them to GitHub, or wherever they live, before this computer is turned off:'];
  for (const r of result.repos) lines.push(`  ${sentence(r)}`);
  if (!result.repos.length) lines.push('  none found');
  if (result.incomplete) lines.push('  (this list may be incomplete: there were more folders left out than this download names)');
  lines.push('');
  return lines;
}

module.exports = { reposIn, checkOne, notOnARemote, sentence, leftOutLines, MAX_REPOS };
