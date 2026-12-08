'use strict';
/* kosmos#10157 item 2: "Download my Kosmos" never carries .git, so it names the checkouts whose history is only on this
   computer (no remote, or branches with commits no remote has). Real git repositories in a temp folder; each named case has
   a control beside it that must NOT be named (a fully pushed checkout), so a test that passed because everything is named
   would fail. */
require('../test-support/tmpscope');   // #9104: before anything that is not a Node builtin
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const rh = require('./repohistory');

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10157repo-'));
test.after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'pipe'],
  env: Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' }) }).toString();
function repo(rel, commits = 1) {
  const dir = path.join(BASE, 'root', rel);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  for (let i = 0; i < commits; i++) { fs.writeFileSync(path.join(dir, `f${i}.txt`), String(i)); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', `c${i}`); }
  return dir;
}
function pushedTo(dir, name) {
  const bare = path.join(BASE, 'remotes', name + '.git');
  fs.mkdirSync(path.dirname(bare), { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', bare]);
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', 'main');
  return bare;
}
const ROOTS = [{ name: 'work', path: path.join(BASE, 'root') }];
const skippedFor = (...rels) => rels.map((r) => ({ path: `work/${r}/.git`, why: 'git internals' }));

test('a checkout with no remote is named with its whole history; a fully pushed one beside it is not (CONTROL)', async () => {
  repo('alone', 3);
  const pushed = repo('pushed', 2);
  pushedTo(pushed, 'pushed');
  const got = await rh.notOnARemote(skippedFor('alone', 'pushed'), 0, ROOTS);
  assert.deepEqual(got.repos.map((r) => r.stored), ['work/alone'], 'the pushed checkout was named, or the lone one was not');
  assert.equal(got.incomplete, false);
  assert.equal(rh.sentence(got.repos[0]), 'work/alone: has no remote, so its whole history (3 commits) is only on this computer');
});

test('an unpushed commit, and a branch the remote never had, are named with their counts', async () => {
  const dir = repo('ahead', 1);
  pushedTo(dir, 'ahead');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'x'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'local');
  git(dir, 'checkout', '-q', '-b', 'side'); fs.writeFileSync(path.join(dir, 'side.txt'), 'y'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 's');
  const got = await rh.notOnARemote(skippedFor('ahead'), 0, ROOTS);
  assert.equal(got.repos.length, 1);
  assert.deepEqual(got.repos[0].branches, [{ name: 'main', commits: 1 }, { name: 'side', commits: 2 }]);
  assert.match(rh.sentence(got.repos[0]), /^work\/ahead: 2 branches have commits its remote does not have, as of its last fetch: main \(1 commit\), side \(2 commits\)$/);
  // CONTROL: pushed, it is no longer named.
  git(dir, 'push', '-q', 'origin', 'main', 'side');
  assert.deepEqual((await rh.notOnARemote(skippedFor('ahead'), 0, ROOTS)).repos, []);
});

test("a checkout's own core.fsmonitor never runs: the check turns it off on every call", async () => {
  const dir = repo('monitor', 1);
  const mark = path.join(BASE, 'fsmonitor-ran');
  const script = path.join(BASE, 'fsmonitor.sh');
  fs.writeFileSync(script, `#!/bin/sh\ntouch '${mark}'\n`, { mode: 0o755 });
  git(dir, 'config', 'core.fsmonitor', script);
  // CONTROL: the planted monitor does run for a command that reads the index, so its absence below means something.
  if (process.platform !== 'win32') {
    try { git(dir, 'status', '--porcelain'); } catch { /* git may complain about the monitor's reply; the mark is what counts */ }
    assert.equal(fs.existsSync(mark), true, 'CONTROL: the planted fsmonitor did not run for git status, so this test proves nothing');
    fs.rmSync(mark);
  }
  await rh.notOnARemote(skippedFor('monitor'), 0, ROOTS);
  assert.equal(fs.existsSync(mark), false, 'the checkout\'s fsmonitor program ran during the check');
});

test('what the skipped list names: only .git folders called git internals, inside a root; a cut list says incomplete', async () => {
  const found = rh.reposIn([
    { path: 'work/a/.git', why: 'git internals' },
    { path: 'work/a/.git/config', why: 'git internals (objects and packs carry every committed secret; config carries remote tokens)' },
    { path: 'work/b/.git', why: 'a link (links are not followed)' },
    { path: 'elsewhere/c/.git', why: 'git internals' },
    { path: 'work/.git', why: 'git internals' },
  ], ROOTS);
  assert.deepEqual(found.map((r) => [r.stored, r.dir]), [['work/a', path.join(BASE, 'root', 'a')], ['work', path.join(BASE, 'root')]]);
  const cut = await rh.notOnARemote([], 3, ROOTS);
  assert.equal(cut.incomplete, true);
  assert.match(rh.leftOutLines(cut).join('\n'), /none found\n {2}\(this list may be incomplete/);
  assert.deepEqual(rh.leftOutLines({ repos: [], incomplete: false }), [], 'nothing to say still wrote a section');
});

test('a .git that is not a repository, inside one that is, is never answered for by the parent', async () => {
  const parent = repo('outer', 4);   // no remote: if the check climbed here it would report 4 commits
  fs.mkdirSync(path.join(parent, 'inner', '.git'), { recursive: true });
  const got = await rh.notOnARemote(skippedFor('outer/inner'), 0, ROOTS);
  assert.deepEqual(got.repos, [{ stored: 'work/outer/inner', error: 'git could not read it' }]);
});

test("a linked worktree (its .git is a file) is checked as its repository", async () => {
  const main = repo('wtmain', 1);
  pushedTo(main, 'wtmain');
  const wt = path.join(BASE, 'root', 'wtlinked');
  git(main, 'worktree', 'add', '-q', '-b', 'feature', wt);
  fs.writeFileSync(path.join(wt, 'w.txt'), 'w'); git(wt, 'add', '.'); git(wt, 'commit', '-q', '-m', 'w');
  assert.equal(fs.statSync(path.join(wt, '.git')).isFile(), true, 'CONTROL: the linked worktree\'s .git is a file');
  const got = await rh.notOnARemote(skippedFor('wtlinked'), 0, ROOTS);
  assert.deepEqual(got.repos.map((r) => [r.stored, r.remote, r.branches]), [['work/wtlinked', true, [{ name: 'feature', commits: 1 }]]]);
});

test('a folder git cannot read is said as could not be checked, never dropped', async () => {
  fs.mkdirSync(path.join(BASE, 'root', 'broken', '.git'), { recursive: true });   // not a repository
  const got = await rh.notOnARemote(skippedFor('broken'), 0, ROOTS);
  assert.deepEqual(got.repos, [{ stored: 'work/broken', error: 'git could not read it' }]);
  assert.equal(rh.sentence(got.repos[0]), 'work/broken: could not be checked (git could not read it); push it to be sure');
});

test('through the export: the summary and LEFT-OUT.txt name the lone checkout, not the pushed one, and no .git goes in', async () => {
  const dataexport = require('./dataexport');
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10157exp-')));
  try {
    const workers = path.join(top, 'workers');
    const agent = path.join(workers, 'ada');
    fs.mkdirSync(path.join(agent, 'Files'), { recursive: true });
    fs.writeFileSync(path.join(agent, 'CLAUDE.md'), '# Ada\n');
    const mk = (rel) => {
      const dir = path.join(agent, rel); fs.mkdirSync(dir, { recursive: true });
      git(dir, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(dir, 'a.txt'), 'a'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'a');
      return dir;
    };
    mk('lonecode');
    pushedTo(mk('pushedcode'), 'exp-pushed');
    const input = { workersDir: workers, projectsDir: path.join(top, 'projects'), agents: [{ id: 'ada', dir: agent }], projects: [], sessions: () => [], protect: [] };
    fs.mkdirSync(input.projectsDir);
    const s = await dataexport.summary(input);
    assert.equal(s.ok, true, s.because);
    assert.deepEqual(s.repos.repos.map((r) => r.stored), ['workers/ada/lonecode'], 'CONTROL arm: the pushed checkout must not be named');
    const parts = [];
    await dataexport.writeExport(input, async (b) => { parts.push(Buffer.from(b)); });
    const zip = Buffer.concat(parts).toString('latin1');   // entries are stored, not compressed, so the text is readable
    assert.match(zip, /workers\/ada\/lonecode: has no remote, so its whole history \(1 commit\) is only on this computer/);
    assert.doesNotMatch(zip, /workers\/ada\/pushedcode: has/);
    assert.match(zip, /Kosmos\/workers\/ada\/lonecode\/a\.txt/, 'CONTROL: the checkout\'s own files are in the zip');
    assert.doesNotMatch(zip, /Kosmos\/workers\/ada\/lonecode\/\.git\//, 'a .git file went into the zip');
  } finally { fs.rmSync(top, { recursive: true, force: true }); }
});

test('past its time budget the check stops and says incomplete; within it, the same list is complete (CONTROL)', async () => {
  const run = async (dir, args) => (args[0] === 'remote' ? '' : args[0] === 'for-each-ref' ? 'main\n' : '1\n');
  const skipped = [{ path: 'work/x1/.git', why: 'git internals' }, { path: 'work/x2/.git', why: 'git internals' }];
  let t = 0;
  const slow = await rh.notOnARemote(skipped, 0, ROOTS, { run, now: () => (t += 15000), budgetMs: 20000 });
  assert.equal(slow.incomplete, true);
  assert.deepEqual(slow.repos.map((r) => r.stored), ['work/x1']);
  const fast = await rh.notOnARemote(skipped, 0, ROOTS, { run, now: () => 0, budgetMs: 20000 });
  assert.equal(fast.incomplete, false);
  assert.deepEqual(fast.repos.map((r) => r.stored), ['work/x1', 'work/x2']);
});
