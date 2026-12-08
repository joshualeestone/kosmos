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
const { execFileSync, spawnSync } = require('child_process');
const rh = require('./repohistory');

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10157repo-')));
test.after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const ENV = Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' });
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'pipe'], env: ENV }).toString();
function commit(dir, name) { fs.writeFileSync(path.join(dir, name), name); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', name); }
function repo(rel, commits = 1) {
  const dir = path.join(BASE, 'root', rel);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  for (let i = 0; i < commits; i++) commit(dir, `f${i}.txt`);
  return dir;
}
function pushedTo(dir, name, ...branches) {
  const bare = path.join(BASE, 'remotes', name + '.git');
  fs.mkdirSync(path.dirname(bare), { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', bare]);
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', ...(branches.length ? branches : ['main']));
  return bare;
}
const ROOTS = [{ name: 'work', path: path.join(BASE, 'root') }];
const skippedFor = (...rels) => rels.map((r) => ({ path: `work/${r}/.git`, why: 'git internals' }));

test('a checkout with no remote is named with its whole history, each commit once; a pushed one beside it is not (CONTROL)', async () => {
  const alone = repo('alone', 3);
  git(alone, 'checkout', '-q', '-b', 'side'); commit(alone, 's.txt'); git(alone, 'checkout', '-q', 'main');
  const pushed = repo('pushed', 2);
  pushedTo(pushed, 'pushed');
  const got = await rh.notOnARemote(skippedFor('alone', 'pushed'), 0, ROOTS);
  assert.deepEqual(got.repos.map((r) => r.stored), ['work/alone'], 'the pushed checkout was named, or the lone one was not');
  assert.equal(got.incomplete, false);
  // 3 on main and 1 more on side: 4 commits, not the 7 that adding up the branches gives (review 1).
  assert.equal(rh.sentence(got.repos[0]), 'work/alone: it has no remote, so all of its history (4 commits) is only on this computer');
});

test('an empty repository (no commits) has nothing to lose and is not named', async () => {
  repo('empty', 0);
  assert.deepEqual((await rh.notOnARemote(skippedFor('empty'), 0, ROOTS)).repos, []);
});

test('an unpushed commit, and a branch the remote never had, are named with their counts; once pushed, not (CONTROL)', async () => {
  const dir = repo('ahead', 1);
  pushedTo(dir, 'ahead');
  commit(dir, 'new.txt');
  git(dir, 'checkout', '-q', '-b', 'side'); commit(dir, 'side.txt');
  const got = await rh.notOnARemote(skippedFor('ahead'), 0, ROOTS);
  assert.equal(got.repos.length, 1);
  assert.deepEqual(got.repos[0].branches, [{ name: 'main', commits: 1 }, { name: 'side', commits: 2 }]);
  assert.equal(rh.sentence(got.repos[0]), 'work/ahead: these branches have commits its remote may not have: main (1 commit), side (2 commits). A branch already merged on GitHub as one squashed commit shows here too; if so, it is safe');
  git(dir, 'push', '-q', 'origin', 'main', 'side');
  assert.deepEqual((await rh.notOnARemote(skippedFor('ahead'), 0, ROOTS)).repos, []);
});

test('a branch that shares its name with a tag is checked, not reported as unreadable (review 1)', async () => {
  const dir = repo('tagged', 2);
  git(dir, 'tag', 'main');
  assert.equal(git(dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/').trim(), 'heads/main', 'CONTROL: the short name is ambiguous here');
  const got = await rh.notOnARemote(skippedFor('tagged'), 0, ROOTS);
  assert.deepEqual(got.repos.map((r) => [r.stored, r.total, r.error]), [['work/tagged', 2, undefined]]);
});

test("a partial clone's missing object never makes git fetch it through the checkout's own program (review 1)", { skip: process.platform === 'win32' && 'a #!/bin/sh uploadpack' }, async () => {
  const src = repo('lazysrc', 2);
  const dir = path.join(BASE, 'root', 'lazy');
  execFileSync('git', ['clone', '-q', '--no-local', '--filter=blob:none', '--no-checkout', src, dir], { env: ENV });
  const mark = path.join(BASE, 'uploadpack-ran');
  const prog = path.join(BASE, 'up.sh');
  fs.writeFileSync(prog, `#!/bin/sh\ntouch '${mark}'\nexec git-upload-pack "$@"\n`, { mode: 0o755 });
  git(dir, 'config', 'remote.origin.uploadpack', prog);
  // A tip the clone does not have: a commit made in the source, named by a local branch, its objects never fetched.
  commit(src, 'later.txt');
  const tip = git(src, 'rev-parse', 'HEAD').trim();
  const gone = path.join(dir, '.git', 'refs', 'heads', 'gone');
  fs.writeFileSync(gone, tip + '\n');
  // CONTROL: without the guards git does start the checkout's program to fetch what is missing.
  const plain = Object.assign({}, ENV); delete plain.GIT_NO_LAZY_FETCH;
  spawnSync('git', ['--git-dir=' + path.join(dir, '.git'), 'rev-list', '--count', 'refs/heads/gone'], { env: plain, stdio: 'ignore' });
  assert.equal(fs.existsSync(mark), true, 'CONTROL: the planted uploadpack did not run for a plain rev-list, so this test proves nothing');
  fs.rmSync(mark);
  // The control's fetch may have brought the commit in; make the branch point at a fresh missing one.
  commit(src, 'later2.txt');
  fs.writeFileSync(gone, git(src, 'rev-parse', 'HEAD').trim() + '\n');
  const got = await rh.notOnARemote(skippedFor('lazy'), 0, ROOTS);
  assert.equal(fs.existsSync(mark), false, "the checkout's uploadpack program ran during the check");
  // Review 2: on a git before 2.44 GIT_NO_LAZY_FETCH means nothing, and protocol.allow=never on the command line is
  // overridden by the checkout's own protocol.file.allow. The very invocation the check uses, with lazy fetch let through
  // (as an old git would) and that override planted, still starts nothing: GIT_ALLOW_PROTOCOL=none replaces config.
  git(dir, 'config', 'protocol.file.allow', 'always');
  commit(src, 'later3.txt');
  fs.writeFileSync(gone, git(src, 'rev-parse', 'HEAD').trim() + '\n');
  const inv = rh.invocation(path.join(dir, '.git'), ['rev-list', '--count', 'refs/heads/gone']);
  spawnSync('git', inv.argv, { env: Object.assign({}, inv.env, { GIT_NO_LAZY_FETCH: '0' }), stdio: 'ignore' });
  assert.equal(fs.existsSync(mark), false, 'the program ran with lazy fetch allowed and protocol.file.allow planted');
  // CONTROL: the same without GIT_ALLOW_PROTOCOL does run it, so the arm above can fail.
  const noVar = Object.assign({}, inv.env, { GIT_NO_LAZY_FETCH: '0' }); delete noVar.GIT_ALLOW_PROTOCOL;
  spawnSync('git', inv.argv, { env: noVar, stdio: 'ignore' });
  assert.equal(fs.existsSync(mark), true, 'CONTROL: without GIT_ALLOW_PROTOCOL the planted override did not start the program');
  assert.deepEqual(got.repos.map((r) => [r.stored, r.error]), [['work/lazy', 'git could not count its commits']], 'said as could not be checked');
});

test('a .git that is not a repository, inside one that is, is never answered for by the parent', async () => {
  const parent = repo('outer', 4);   // no remote: if the check climbed here it would report 4 commits
  fs.mkdirSync(path.join(parent, 'inner', '.git'), { recursive: true });
  const got = await rh.notOnARemote(skippedFor('outer/inner'), 0, ROOTS);
  assert.deepEqual(got.repos, [{ stored: 'work/outer/inner', error: 'git could not read it' }]);
});

test('a linked worktree (its .git is a file) is checked as its repository, and is named once with its main checkout', async () => {
  const main = repo('wtmain', 1);
  pushedTo(main, 'wtmain');
  const wt = path.join(BASE, 'root', 'wtlinked');
  git(main, 'worktree', 'add', '-q', '-b', 'feature', wt);
  commit(wt, 'w.txt');
  assert.equal(fs.statSync(path.join(wt, '.git')).isFile(), true, "CONTROL: the linked worktree's .git is a file");
  const one = await rh.notOnARemote(skippedFor('wtlinked'), 0, ROOTS);
  assert.deepEqual(one.repos.map((r) => [r.stored, r.remote, r.branches]), [['work/wtlinked', true, [{ name: 'feature', commits: 1 }]]]);
  const both = await rh.notOnARemote(skippedFor('wtmain', 'wtlinked'), 0, ROOTS);
  assert.deepEqual(both.repos.map((r) => r.stored), ['work/wtmain'], 'one repository named twice, under its two folders');
});

test('a branch name shaped like a credential is masked in the sentence; an ordinary one is kept (CONTROL)', () => {
  const key = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
  const s = rh.sentence({ stored: 'work/x', remote: true, total: 0, branches: [{ name: key, commits: 1 }, { name: 'feature/login', commits: 2 }] });
  assert.ok(!s.includes(key), 'the key went into LEFT-OUT.txt');
  assert.match(s, /feature\/login \(2 commits\)\. A branch already merged/);
});

test('what the skipped list names: only .git entries called git internals, inside a root', () => {
  const found = rh.reposIn([
    { path: 'work/a/.git', why: 'git internals' },
    { path: 'work/a/.git/config', why: 'git internals (objects and packs carry every committed secret; config carries remote tokens)' },
    { path: 'work/b/.git', why: 'a link (links are not followed)' },
    { path: 'elsewhere/c/.git', why: 'git internals' },
    { path: 'work/.git', why: 'git internals' },
  ], ROOTS);
  assert.deepEqual(found.map((r) => [r.stored, r.dir]), [['work/a', path.join(BASE, 'root', 'a')], ['work', path.join(BASE, 'root')]]);
});

test('incomplete says why: a cut skipped list, the time running out (checked before every git call), no git at all; within the budget it is complete (CONTROL)', async () => {
  const fake = async (dir, args) => ({ out: args[0] === 'rev-parse' ? dir + '/.git\n' : args[0] === 'remote' ? '' : args[0] === 'for-each-ref' ? 'refs/heads/main\n' : '1\n' });
  const skipped = [{ path: 'work/x1/.git', why: 'git internals' }, { path: 'work/x2/.git', why: 'git internals' }];
  const cut = await rh.notOnARemote([], 3, ROOTS, { run: fake });
  assert.deepEqual([cut.incomplete, cut.why], [true, ['more folders were left out than this download names']]);
  assert.match(rh.leftOutLines(cut).join('\n'), /none found among those checked\n {2}This list may be incomplete: more folders were left out than this download names\.\n$/);
  let t = 0; let calls = 0;
  const counted = async (dir, args, wait) => { calls++; return fake(dir, args, wait); };
  const slow = await rh.notOnARemote(skipped, 0, ROOTS, { run: counted, now: () => (t += 1000), budgetMs: 4500 });
  assert.deepEqual([slow.incomplete, slow.why], [true, ['the check ran out of time']]);
  assert.ok(calls < 5, `the budget was not checked before each git call (${calls} calls)`);
  const none = await rh.notOnARemote(skipped, 0, ROOTS, { run: async () => ({ missing: true }) });
  assert.deepEqual(none.why, ['git is not installed on this computer, so no repository could be checked']);
  assert.match(rh.leftOutLines(none).join('\n'), /\n {2}none could be checked\n/, 'nothing checked read as an all-clear');
  let stop = false; let after = 0;
  const stopping = await rh.notOnARemote(skipped, 0, ROOTS, { run: async (d, a, w) => { after++; stop = true; return fake(d, a, w); }, aborted: () => stop });
  assert.deepEqual([stopping.why, after], [['the download stopped before the check finished'], 1], 'a stopped download kept asking git');
  const fast = await rh.notOnARemote(skipped, 0, ROOTS, { run: fake, now: () => 0 });
  assert.equal(fast.incomplete, false);
  assert.deepEqual(fast.repos.map((r) => r.stored), ['work/x1', 'work/x2']);
  assert.deepEqual(rh.leftOutLines({ repos: [], incomplete: false, why: [] }), [], 'nothing to say still wrote a section');
});

test('a folder git cannot read is said as could not be checked, never dropped', async () => {
  fs.mkdirSync(path.join(BASE, 'root', 'broken', '.git'), { recursive: true });   // not a repository
  const got = await rh.notOnARemote(skippedFor('broken'), 0, ROOTS);
  assert.deepEqual(got.repos, [{ stored: 'work/broken', error: 'git could not read it' }]);
  assert.equal(rh.sentence(got.repos[0]), 'work/broken: could not be checked (git could not read it); push it to be sure');
});

test('through the export: the summary and the top of LEFT-OUT.txt name the lone checkout, not the pushed one; no .git goes in', async () => {
  const dataexport = require('./dataexport');
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10157exp-')));
  try {
    const workers = path.join(top, 'workers');
    const agent = path.join(workers, 'ada');
    fs.mkdirSync(path.join(agent, 'Files'), { recursive: true });
    fs.writeFileSync(path.join(agent, 'CLAUDE.md'), '# Ada\n');
    const mk = (rel) => {
      const dir = path.join(agent, rel); fs.mkdirSync(dir, { recursive: true });
      git(dir, 'init', '-q', '-b', 'main'); commit(dir, 'a.txt');
      return dir;
    };
    mk('lonecode');
    pushedTo(mk('pushedcode'), 'exp-pushed');
    const input = { workersDir: workers, projectsDir: path.join(top, 'projects'), agents: [{ id: 'ada', dir: agent }], projects: [], sessions: () => [], protect: [] };
    fs.mkdirSync(input.projectsDir);
    const s = await dataexport.summary(input);
    assert.equal(s.ok, true, s.because);
    assert.deepEqual(s.repos.repos.map((r) => r.stored), ['workers/ada/lonecode'], 'CONTROL arm: the pushed checkout must not be named');
    assert.equal((await dataexport.summary(input, { repos: false })).repos, null, "the click's look asked git");
    // Review 2: a linked worktree's .git is a FILE; the real lister must list it too, or it is never checked.
    const wt = path.join(agent, 'linkedwt');
    git(path.join(agent, 'pushedcode'), 'worktree', 'add', '-q', '-b', 'wtwork', wt);
    commit(wt, 'w.txt');
    const s2 = await dataexport.summary(input);
    assert.deepEqual(s2.repos.repos.map((r) => r.stored).sort(), ['workers/ada/linkedwt', 'workers/ada/lonecode'], 'the linked worktree was not found through the export');
    const parts = [];
    await dataexport.writeExport(input, async (b) => { parts.push(Buffer.from(b)); });
    const zip = Buffer.concat(parts).toString('latin1');   // entries are stored, not compressed, so the text is readable
    const at = zip.indexOf('The files of your code folders are in this download, but not their saved history (.git).');
    const files = zip.indexOf('Files left out:');
    assert.ok(at > 0, 'no push-first section in LEFT-OUT.txt');
    assert.ok(files > at, 'the push-first section is not above the files left out (CONTROL: that list exists, with the .git entries)');
    assert.match(zip, /workers\/ada\/lonecode: it has no remote, so all of its history \(1 commit\) is only on this computer/);
    assert.doesNotMatch(zip, /workers\/ada\/pushedcode: /);
    assert.match(zip, /Kosmos\/workers\/ada\/lonecode\/a\.txt/, "CONTROL: the checkout's own files are in the zip");
    assert.doesNotMatch(zip, /Kosmos\/workers\/ada\/lonecode\/\.git\//, 'a .git file went into the zip');
  } finally { fs.rmSync(top, { recursive: true, force: true }); }
});

test('a checkout whose git files name another computer is refused before git opens it; a local one is not (CONTROL)', async () => {
  const dir = repo('farobj', 1);
  const marks = [];
  const run = async (gitDir, args) => { marks.push(gitDir); return { out: args[0] === 'rev-parse' ? '.\n' : args[0] === 'remote' ? '' : args[0] === 'for-each-ref' ? '' : '0\n' }; };
  fs.mkdirSync(path.join(dir, '.git', 'objects', 'info'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.git', 'objects', 'info', 'alternates'), '\\\\fileserver\\share\\objects\n');
  const far = await rh.notOnARemote(skippedFor('farobj'), 0, ROOTS, { run });
  assert.deepEqual(far.repos, [{ stored: 'work/farobj', error: 'its git settings (alternates) point at another computer, so it was not opened' }]);
  assert.deepEqual(marks, [], 'git was run on it anyway');
  fs.writeFileSync(path.join(dir, '.git', 'objects', 'info', 'alternates'), path.join(BASE, 'local-objects') + '\n');
  assert.equal(rh.networkPath(path.join(dir, '.git')), null, 'CONTROL: a local alternates path was refused');
  const inc = repo('farinc', 1);
  git(inc, 'config', 'include.path', '/net/fileserver/gitconfig');
  assert.equal(rh.networkPath(path.join(inc, '.git')), 'config');
  git(inc, 'config', 'include.path', path.join(BASE, 'local.gitconfig'));
  assert.equal(rh.networkPath(path.join(inc, '.git')), null, 'CONTROL: a local include was refused');
  git(inc, 'config', 'remote.origin.url', '//not-a-path-key/x');
  assert.equal(rh.networkPath(path.join(inc, '.git')), null, 'a remote URL (never used: no transport is allowed) was refused');
  const wtfile = path.join(BASE, 'root', 'fargit');
  fs.mkdirSync(wtfile, { recursive: true });
  fs.writeFileSync(path.join(wtfile, '.git'), 'gitdir: //fileserver/share/repo.git\n');
  assert.equal(rh.networkPath(path.join(wtfile, '.git')), '.git');
});

test("a Mac with only the developer-tools placeholder git counts as no git, and git is never run (it would raise a dialog)", async () => {
  let ran = 0;
  const run = async () => { ran++; return { out: '' }; };
  const stub = await rh.notOnARemote([{ path: 'work/x/.git', why: 'git internals' }], 0, ROOTS, { run, platform: 'darwin', whichGit: () => '/usr/bin/git', devToolsThere: () => false });
  assert.deepEqual([stub.why, ran], [['git is not installed on this computer, so no repository could be checked'], 0]);
  // CONTROL: the same placeholder with the tools installed, and a git elsewhere, both run it.
  assert.equal(rh.gitHere({ platform: 'darwin', whichGit: () => '/usr/bin/git', devToolsThere: () => true }), true);
  assert.equal(rh.gitHere({ platform: 'darwin', whichGit: () => '/opt/homebrew/bin/git', devToolsThere: () => false }), true);
  assert.equal(rh.gitHere({ platform: 'linux' }), true);
});

test('linked worktrees are merged before any commit is counted (review 3: 20 worktrees of one repository cost 20 counts)', async () => {
  const main = repo('manywt', 1);
  for (let i = 0; i < 3; i++) git(main, 'worktree', 'add', '-q', '-b', 'w' + i, path.join(BASE, 'root', 'manywt-' + i));
  const calls = [];
  const real = async (gitDir, args, wait) => { calls.push(args[0]); return require('child_process').execFileSync('git', ['--git-dir=' + gitDir, ...args], { encoding: 'utf8' }) !== null ? { out: require('child_process').execFileSync('git', ['--git-dir=' + gitDir, ...args], { encoding: 'utf8' }) } : { failed: true }; };
  const got = await rh.notOnARemote(skippedFor('manywt', 'manywt-0', 'manywt-1', 'manywt-2'), 0, ROOTS, { run: real });
  assert.deepEqual(got.repos.map((r) => r.stored), ['work/manywt']);
  assert.equal(calls.filter((c) => c === 'rev-list').length, 4 + 1, 'the other worktrees were counted too (4 branches and the total, once)');
});

test('review 4: an include inside an include, and a link in .git, naming another computer are refused; local ones are not (CONTROL)', () => {
  const dir = repo('farnest', 1);
  const outer = path.join(BASE, 'outer.gitconfig');
  fs.writeFileSync(outer, '[include]\n\tpath = //fileserver/share/x\n');
  git(dir, 'config', 'include.path', outer);
  assert.equal(rh.networkPath(path.join(dir, '.git')), 'config', 'a nested include to another computer passed');
  fs.writeFileSync(outer, '[include]\n\tpath = ' + path.join(BASE, 'local2.gitconfig') + '\n');
  assert.equal(rh.networkPath(path.join(dir, '.git')), null, 'CONTROL: a nested local include was refused');
  fs.writeFileSync(outer, '[include]\n\tpath = ' + outer + '\n');
  assert.equal(rh.networkPath(path.join(dir, '.git')), null, 'an include of itself did not end');
  const linked = repo('farlink', 1);
  fs.renameSync(path.join(linked, '.git', 'refs'), path.join(linked, '.git', 'refs-real'));
  fs.symlinkSync('/net/fileserver/refs', path.join(linked, '.git', 'refs'));
  assert.equal(rh.networkPath(path.join(linked, '.git')), 'refs', 'a link in .git to /net/ passed');
  fs.unlinkSync(path.join(linked, '.git', 'refs'));
  fs.symlinkSync(path.join(linked, '.git', 'refs-real'), path.join(linked, '.git', 'refs'));
  assert.equal(rh.networkPath(path.join(linked, '.git')), null, 'CONTROL: a local link was refused');
});
