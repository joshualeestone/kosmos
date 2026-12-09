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

// POSIX: many cases make links, which Windows allows only in developer mode; the Windows paths are unit-tested.
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10157repo-')));
test.after(() => fs.rmSync(BASE, { recursive: true, force: true }));
// Test repositories are built without this computer's own git settings or GIT_* variables (cl-2: a signing or
// template setting would change them), as the product runs git.
const ENV = Object.assign(Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k))), { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' });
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
  execFileSync('git', ['init', '-q', '--bare', bare], { env: ENV });
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', ...(branches.length ? branches : ['main']));
  return bare;
}
const ROOTS = [{ name: 'work', path: path.join(BASE, 'root') }];
// Real git under a busy suite: a generous budget unless a test sets its own (review 13: the default can run out).
const check = (s, extra, roots, deps = {}) => rh.notOnARemote(s, extra, roots, Object.assign({ budgetMs: 60000 }, deps));
const skippedFor = (...rels) => rels.map((r) => ({ path: `work/${r}/.git`, why: 'git internals' }));
// A path under /net names another computer on a Mac (the automounter). On Windows the same path is a folder on this
// computer's own drive, outside the folders being exported, so it is refused by that rule instead (still refused).
// Measured in Windows CI run 48208383194 for the gitdir. The commondir goes through the same link resolution, so it is
// expected to match, but that half is reasoned, not yet measured on Windows (review 23).
const WIN = process.platform === 'win32';
const OUTSIDE = 'its history is kept outside the folders in this download';
const NET_GITDIR = WIN ? OUTSIDE : 'its .git file names an unusual place';
const NET_COMMONDIR = WIN ? OUTSIDE : 'its commondir names an unusual place';

test('a checkout with no remote is named with its whole history, each commit once; a pushed one beside it is not (CONTROL)', async () => {
  const alone = repo('alone', 3);
  git(alone, 'checkout', '-q', '-b', 'side'); commit(alone, 's.txt'); git(alone, 'checkout', '-q', 'main');
  const pushed = repo('pushed', 2);
  pushedTo(pushed, 'pushed');
  const got = await check(skippedFor('alone', 'pushed'), 0, ROOTS);
  assert.deepEqual(got.repos.map((r) => r.stored), ['work/alone'], 'the pushed checkout was named, or the lone one was not');
  assert.equal(got.incomplete, false);
  // 3 on main and 1 more on side: 4 commits, not the 7 that adding up the branches gives (review 1).
  assert.equal(rh.sentence(got.repos[0]), 'work/alone: it is not linked to GitHub or anywhere else, so all of its history (4 changes) is only on this computer');
});

test('an empty repository (no commits) has nothing to lose and is not named', async () => {
  repo('empty', 0);
  assert.deepEqual((await check(skippedFor('empty'), 0, ROOTS)).repos, []);
});

test('an unpushed commit, and a branch the remote never had, are named with their counts; once pushed, not (CONTROL)', async () => {
  const dir = repo('ahead', 1);
  pushedTo(dir, 'ahead');
  commit(dir, 'new.txt');
  git(dir, 'checkout', '-q', '-b', 'side'); commit(dir, 'side.txt');
  const got = await check(skippedFor('ahead'), 0, ROOTS);
  assert.equal(got.repos.length, 1);
  assert.deepEqual(got.repos[0].branches, [{ name: 'main', commits: 1 }, { name: 'side', commits: 2 }]);
  assert.equal(rh.sentence(got.repos[0]), 'work/ahead: these branches may have changes not sent yet: main (1 change), side (2 changes). A branch GitHub already took in as one combined change shows here too; if so, it is safe');
  git(dir, 'push', '-q', 'origin', 'main', 'side');
  assert.deepEqual((await check(skippedFor('ahead'), 0, ROOTS)).repos, []);
});

test('a branch that shares its name with a tag is checked, not reported as unreadable (review 1)', async () => {
  const dir = repo('tagged', 2);
  git(dir, 'tag', 'main');
  assert.equal(git(dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/').trim(), 'heads/main', 'CONTROL: the short name is ambiguous here');
  const got = await check(skippedFor('tagged'), 0, ROOTS);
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
  const got = await check(skippedFor('lazy'), 0, ROOTS);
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
  // Review 13: a partial clone is refused before git opens it at all; the invocation's own guards are proven below.
  assert.deepEqual(got.repos.map((r) => [r.stored, r.error]), [['work/lazy', 'it is a partial clone (part of its history is fetched when needed), so it was not opened']], 'said as could not be checked');
});

test('a .git that is not a repository, inside one that is, is never answered for by the parent', async () => {
  const parent = repo('outer', 4);   // no remote: if the check climbed here it would report 4 commits
  fs.mkdirSync(path.join(parent, 'inner', '.git'), { recursive: true });
  const got = await check(skippedFor('outer/inner'), 0, ROOTS);
  assert.deepEqual(got.repos, [{ stored: 'work/outer/inner', error: 'git could not read it' }]);
});

test('a linked worktree (its .git is a file) is checked as its repository, and is named once with its main checkout', async () => {
  const main = repo('wtmain', 1);
  pushedTo(main, 'wtmain');
  const wt = path.join(BASE, 'root', 'wtlinked');
  git(main, 'worktree', 'add', '-q', '-b', 'feature', wt);
  commit(wt, 'w.txt');
  assert.equal(fs.statSync(path.join(wt, '.git')).isFile(), true, "CONTROL: the linked worktree's .git is a file");
  const one = await check(skippedFor('wtlinked'), 0, ROOTS);
  assert.deepEqual(one.repos.map((r) => [r.stored, r.remote, r.branches]), [['work/wtlinked', true, [{ name: 'feature', commits: 1 }]]]);
  const both = await check(skippedFor('wtmain', 'wtlinked'), 0, ROOTS);
  assert.deepEqual(both.repos.map((r) => r.stored), ['work/wtmain'], 'one repository named twice, under its two folders');
});

test('a branch name shaped like a credential is masked in the sentence; an ordinary one is kept (CONTROL)', () => {
  const key = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
  const s = rh.sentence({ stored: 'work/x', remote: true, total: 0, branches: [{ name: key, commits: 1 }, { name: 'feature/login', commits: 2 }] });
  assert.ok(!s.includes(key), 'the key went into LEFT-OUT.txt');
  assert.match(s, /feature\/login \(2 changes\)\. A branch GitHub already took in/);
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
  const cut = await check([], 3, ROOTS, { unsafeToOpen: () => null, run: fake });
  assert.deepEqual([cut.incomplete, cut.why], [true, ['more folders were left out than this download names']]);
  assert.match(rh.leftOutLines(cut).join('\n'), /none found among those checked\n {2}This list may be incomplete: more folders were left out than this download names\.\n$/);
  let t = 0; let calls = 0;
  const counted = async (dir, args, wait) => { calls++; return fake(dir, args, wait); };
  const slow = await check(skipped, 0, ROOTS, { unsafeToOpen: () => null, run: counted, now: () => (t += 1000), budgetMs: 4500 });
  assert.deepEqual([slow.incomplete, slow.why], [true, ['the check ran out of time']]);
  assert.ok(calls < 5, `the budget was not checked before each git call (${calls} calls)`);
  const none = await check(skipped, 0, ROOTS, { unsafeToOpen: () => null, run: async () => ({ missing: true }) });
  assert.deepEqual(none.why, ['git is not installed on this computer, so no repository could be checked']);
  assert.match(rh.leftOutLines(none).join('\n'), /\n {2}none could be checked\n/, 'nothing checked read as an all-clear');
  let stop = false; let after = 0;
  const stopping = await check(skipped, 0, ROOTS, { unsafeToOpen: () => null, run: async (d, a, w) => { after++; stop = true; return fake(d, a, w); }, aborted: () => stop });
  assert.deepEqual([stopping.why, after], [['the download stopped before the check finished'], 1], 'a stopped download kept asking git');
  const fast = await check(skipped, 0, ROOTS, { unsafeToOpen: () => null, run: fake, now: () => 0 });
  assert.equal(fast.incomplete, false);
  assert.deepEqual(fast.repos.map((r) => r.stored), ['work/x1', 'work/x2']);
  assert.deepEqual(rh.leftOutLines({ repos: [], incomplete: false, why: [] }), [], 'nothing to say still wrote a section');
});

test('a folder git cannot read is said as could not be checked, never dropped', async () => {
  fs.mkdirSync(path.join(BASE, 'root', 'broken', '.git'), { recursive: true });   // not a repository
  const got = await check(skippedFor('broken'), 0, ROOTS);
  assert.deepEqual(got.repos, [{ stored: 'work/broken', error: 'git could not read it' }]);
  assert.equal(rh.sentence(got.repos[0]), 'work/broken: could not be checked (git could not read it); ask its agent to send its history to GitHub to be sure');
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
    const at = zip.indexOf('This download has your code folders\' files, but not their history of changes (the .git folder).');
    const files = zip.indexOf('Files left out:');
    assert.ok(at > 0, 'no push-first section in LEFT-OUT.txt');
    assert.ok(files > at, 'the push-first section is not above the files left out (CONTROL: that list exists, with the .git entries)');
    assert.match(zip, /workers\/ada\/lonecode: it is not linked to GitHub or anywhere else, so all of its history \(1 change\) is only on this computer/);
    assert.doesNotMatch(zip, /workers\/ada\/pushedcode: /);
    assert.match(zip, /Kosmos\/workers\/ada\/lonecode\/a\.txt/, "CONTROL: the checkout's own files are in the zip");
    assert.doesNotMatch(zip, /Kosmos\/workers\/ada\/lonecode\/\.git\//, 'a .git file went into the zip');
  } finally { fs.rmSync(top, { recursive: true, force: true }); }
});

test('review 5: a checkout naming any other place is refused before git opens it, however it is spelled; plain ones are not (CONTROL)', async () => {
  const cases = [];
  const plant = (name, how) => { const dir = repo(name, 1); how(dir, path.join(dir, '.git')); cases.push(name); return dir; };
  const add = (g, text) => fs.appendFileSync(path.join(g, 'config'), text);
  plant('o-continued', (d, g) => add(g, '[core]\n\tworktree = \\\n//fileserver/share\n'));
  plant('o-sameline', (d, g) => add(g, '[core] worktree = //fileserver/share\n'));
  plant('o-include', (d, g) => add(g, '[include] path = //fileserver/share/x\n'));
  plant('o-localinclude', (d, g) => add(g, '[include]\n\tpath = ' + path.join(BASE, 'harmless.gitconfig') + '\n'));
  plant('o-includeif', (d, g) => add(g, '[includeIf "gitdir:/x/"]\n\tpath = y\n'));
  plant('o-octal', (d, g) => fs.writeFileSync(path.join(g, 'objects', 'info', 'alternates'), '"\\057\\057fileserver/share/objects"\n'));
  plant('o-localalt', (d, g) => fs.writeFileSync(path.join(g, 'objects', 'info', 'alternates'), path.join(BASE, 'objs') + '\n'));
  plant('o-twohop', (d, g) => { fs.symlinkSync('/net/fileserver/refs', path.join(BASE, 'hop')); fs.renameSync(path.join(g, 'refs'), path.join(g, 'r0')); fs.symlinkSync(path.join(BASE, 'hop'), path.join(g, 'refs')); });
  plant('o-deeplink', (d, g) => fs.symlinkSync(path.join(BASE, 'anywhere'), path.join(g, 'objects', 'pack', 'x')));
  const mixed = path.join(BASE, 'root', 'o-mixed'); fs.mkdirSync(mixed, { recursive: true });
  fs.writeFileSync(path.join(mixed, '.git'), 'gitdir: \\/fileserver/share/repo.git\n'); cases.push('o-mixed');
  const rel = path.join(BASE, 'root', 'o-relnet'); fs.mkdirSync(rel, { recursive: true });
  fs.writeFileSync(path.join(rel, '.git'), 'gitdir: ' + '../'.repeat(20) + 'net/fileserver/repo.git\n'); cases.push('o-relnet');
  let ran = 0;
  const run = async () => { ran++; return { out: '' }; };
  const got = await check(skippedFor(...cases), 0, ROOTS, { run });
  assert.deepEqual(got.repos.map((r) => r.stored), cases.map((c) => 'work/' + c), 'a checkout naming another place was opened');
  // Each refused for its own rule (review 12: a suffix alone would pass a case refused for an unrelated reason).
  const S = 'its git settings point at other folders', A = 'it borrows objects from another folder', L = 'its .git holds a link', U = 'its .git file names an unusual place';
  const want = { 'o-continued': S, 'o-sameline': S, 'o-include': S, 'o-localinclude': S, 'o-includeif': S, 'o-octal': A, 'o-localalt': A, 'o-twohop': L, 'o-deeplink': L, 'o-mixed': U, 'o-relnet': WIN ? OUTSIDE : U };
  assert.deepEqual(Object.fromEntries(got.repos.map((r) => [r.stored.slice(5), r.error])), Object.fromEntries(Object.entries(want).map(([k, v]) => [k, v + ', so it was not opened'])));
  assert.equal(ran, 0, 'git was run on one of them');
  // CONTROLS: a plain checkout, one with worktreeConfig on (the word is part of a longer key), and a linked worktree.
  const plainRepo = repo('o-plain', 1);
  assert.equal(await rh.unsafeToOpen(path.join(plainRepo, '.git')), null);
  git(plainRepo, 'config', 'extensions.worktreeConfig', 'true');
  assert.equal(await rh.unsafeToOpen(path.join(plainRepo, '.git')), null, 'worktreeConfig was read as a worktree');
  const wt = path.join(BASE, 'root', 'o-linked');
  git(plainRepo, 'worktree', 'add', '-q', '-b', 'olinked', wt);
  assert.equal(await rh.unsafeToOpen(path.join(wt, '.git')), null, 'a linked worktree was refused');
});

test("a Mac with only the developer-tools placeholder git counts as no git, and git is never run (it would raise a dialog)", async () => {
  let ran = 0;
  const run = async () => { ran++; return { out: '' }; };
  const stub = await check([{ path: 'work/x/.git', why: 'git internals' }], 0, ROOTS, { run, platform: 'darwin', whichGit: () => '/usr/bin/git', devToolsThere: async () => false });
  assert.deepEqual([stub.why, ran], [['git is not installed on this computer, so no repository could be checked'], 0]);
  // CONTROL: the same placeholder with the tools installed, and a git elsewhere, both run it.
  assert.equal(await rh.gitHere({ platform: 'darwin', whichGit: () => '/usr/bin/git', devToolsThere: async () => true }), '/usr/bin/git');
  assert.equal(await rh.gitHere({ platform: 'darwin', whichGit: () => '/opt/homebrew/bin/git', devToolsThere: async () => false }), '/opt/homebrew/bin/git');
  assert.equal(await rh.gitHere({ platform: 'linux', whichGit: () => '/stand-in/git' }), '/stand-in/git');
  assert.equal(await rh.gitHere({ platform: 'linux', whichGit: () => null }), null, 'no git on PATH is no git');
});

test('linked worktrees are merged before any commit is counted (review 3: 20 worktrees of one repository cost 20 counts)', async () => {
  const main = repo('manywt', 1);
  for (let i = 0; i < 3; i++) git(main, 'worktree', 'add', '-q', '-b', 'w' + i, path.join(BASE, 'root', 'manywt-' + i));
  const calls = [];
  const real = async (gitDir, args) => { calls.push(args[0]); const inv = rh.invocation(gitDir, args); const r = spawnSync('git', inv.argv, { env: inv.env, encoding: 'utf8' }); return r.status === 0 ? { out: r.stdout } : { failed: true }; };
  const got = await check(skippedFor('manywt', 'manywt-0', 'manywt-1', 'manywt-2'), 0, ROOTS, { run: real });
  assert.deepEqual(got.repos.map((r) => r.stored), ['work/manywt']);
  assert.equal(calls.filter((c) => c === 'rev-list').length, 1, 'the other worktrees were counted too (with no remote, one total for the repository)');
  assert.equal(calls.filter((c) => c === 'rev-parse').length, 4, 'CONTROL: each worktree was looked at once');
});

test('review 6: a branch named worktree-fix, a submodule and a Windows path are not refused; a same-line worktree and a pipe are (CONTROL)', async () => {
  const br = repo('o6-branch', 1);
  git(br, 'branch', 'worktree-fix');
  git(br, 'config', 'branch.worktree-fix.merge', 'refs/heads/worktree-fix');
  assert.equal(await rh.unsafeToOpen(path.join(br, '.git')), null, 'a branch named worktree-fix refused the checkout');
  const sub = repo('o6-subsrc', 1);
  const sup = repo('o6-super', 1);
  execFileSync('git', ['-C', sup, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'mod'], { env: ENV, stdio: 'ignore' });
  const modGit = path.join(sup, 'mod', '.git');
  assert.equal(fs.statSync(modGit).isFile(), true, "CONTROL: the submodule's .git is a file");
  assert.match(fs.readFileSync(path.join(sup, '.git', 'modules', 'mod', 'config'), 'utf8'), /worktree = /, 'CONTROL: git wrote a worktree key');
  assert.equal(await rh.unsafeToOpen(modGit), null, 'a submodule was refused');
  const same = repo('o6-sameline', 1);
  fs.appendFileSync(path.join(same, '.git', 'config'), '[core] worktree = ../x\n');
  assert.equal(await rh.unsafeToOpen(path.join(same, '.git')), 'its git settings point at other folders');
  const quoted = repo('o6-quoted', 1);
  fs.appendFileSync(path.join(quoted, '.git', 'config'), '[core]\n\tworktree = "//fileserver/share"\n');
  assert.equal(await rh.unsafeToOpen(path.join(quoted, '.git')), 'its git settings point at other folders');
  assert.equal(rh.plainPath('C:\\work', 'C:/Users/a/repo/.git', path.win32), 'C:\\Users\\a\\repo\\.git', 'a Windows drive path was refused');
  assert.equal(rh.plainPath('C:\\work', '../x', path.win32), 'C:\\x');
  assert.equal(rh.plainPath('C:\\work', '//host/share', path.win32), null);
  assert.equal(rh.plainPath('\\\\host\\share', 'x', path.win32), null, 'a relative path under a UNC folder passed');
  if (process.platform !== 'win32') {
    const fifo = repo('o6-fifo', 1);
    execFileSync('mkfifo', [path.join(fifo, '.git', 'refs', 'heads', 'p')]);
    assert.equal(await rh.unsafeToOpen(path.join(fifo, '.git')), 'its .git holds something that is not a file');
  }
});

test('review 7: an include after a byte-order mark or after another header, and a link on the way to a .git file or commondir, are refused; a socket is not (CONTROL)', async () => {
  const bom = repo('o7-bom', 1);
  fs.writeFileSync(path.join(bom, '.git', 'config'), '﻿[include]\n\tpath = //fileserver/share/x\n' + fs.readFileSync(path.join(bom, '.git', 'config'), 'utf8'));
  assert.equal(await rh.unsafeToOpen(path.join(bom, '.git')), 'its git settings point at other folders');
  const two = repo('o7-twoheaders', 1);
  fs.appendFileSync(path.join(two, '.git', 'config'), '[core][include]\n\tpath = //fileserver/share/x\n');
  assert.equal(await rh.unsafeToOpen(path.join(two, '.git')), 'its git settings point at other folders');
  // A .git file whose gitdir goes through a link in the working files: refused when the link names another computer,
  // and when it leads outside the folders being exported; a link that stays inside them is followed (CONTROL).
  const target = repo('o7-real', 1);
  const via = path.join(BASE, 'root', 'o7-via'); fs.mkdirSync(via, { recursive: true });
  fs.symlinkSync('/net/fileserver', path.join(via, 'lnk'));
  fs.writeFileSync(path.join(via, '.git'), 'gitdir: lnk/repo/.git\n');
  const touched = [];
  const spy = Object.assign({}, fs, { lstatSync: (p, ...a) => { touched.push(String(p)); return fs.lstatSync(p, ...a); } });
  const sawLink = () => touched.some((p) => p.endsWith(path.join('o7-via', 'lnk')));   // the spied walk reached the link
  assert.equal(await rh.unsafeToOpen(path.join(via, '.git'), spy, () => 1, [path.join(BASE, 'root')]), NET_GITDIR);
  assert.ok(sawLink(), 'CONTROL: the spy never saw the link, so the /net check below proves nothing');
  assert.ok(!touched.some((p) => p.startsWith('/net/')), 'a path to another computer was touched: ' + touched.filter((p) => p.startsWith('/net/')).join(' '));
  fs.unlinkSync(path.join(via, 'lnk'));
  fs.symlinkSync(target, path.join(via, 'lnk'));
  fs.writeFileSync(path.join(via, '.git'), 'gitdir: lnk/.git\n');
  assert.equal(await rh.unsafeToOpen(path.join(via, '.git'), fs, () => 1, [path.join(BASE, 'root')]), null, 'CONTROL: a link that stays inside was refused');
  const outside = repo('o7-outsidesrc', 1);
  const away = path.join(BASE, 'away'); fs.renameSync(outside, away);
  fs.unlinkSync(path.join(via, 'lnk'));
  fs.symlinkSync(away, path.join(via, 'lnk'));
  assert.equal(await rh.unsafeToOpen(path.join(via, '.git'), fs, () => 1, [path.join(BASE, 'root')]), 'its history is kept outside the folders in this download', 'a .git outside the exported folders was opened');
  // A commondir is read from the .git folder, so it climbs two levels to reach o7-via (review 22: one level named a
  // folder that does not exist, and the case was refused without ever reaching the link).
  const cd = repo('o7-commondir', 1);
  fs.writeFileSync(path.join(cd, '.git', 'commondir'), '../../o7-via/lnk/.git\n');
  fs.unlinkSync(path.join(via, 'lnk'));
  fs.symlinkSync(target, path.join(via, 'lnk'));
  assert.equal(await rh.unsafeToOpen(path.join(cd, '.git'), fs, () => 1, [path.join(BASE, 'root')]), null, 'CONTROL: a commondir through a link that stays inside was refused, so the path never reached the link');
  fs.unlinkSync(path.join(via, 'lnk'));
  fs.symlinkSync('/net/fileserver', path.join(via, 'lnk'));
  touched.length = 0;
  assert.equal(await rh.unsafeToOpen(path.join(cd, '.git'), spy, () => 1, [path.join(BASE, 'root')]), NET_COMMONDIR);
  assert.ok(sawLink(), 'CONTROL: the spy never saw the link, so the /net check below proves nothing');
  assert.ok(!touched.some((p) => p.startsWith('/net/')), 'a path to another computer was touched: ' + touched.filter((p) => p.startsWith('/net/')).join(' '));
  // git's own file watcher keeps a socket in .git: an ordinary checkout, not refused.
  if (process.platform !== 'win32') {
    const sock = repo('o7-sock', 1);
    // A socket's path must be short (about 104 bytes on macOS): made in a short folder, then moved into .git.
    const short = fs.mkdtempSync('/tmp/k7-');
    const server = require('net').createServer();
    await new Promise((r) => server.listen(path.join(short, 's'), r));
    try {
      fs.renameSync(path.join(short, 's'), path.join(sock, '.git', 'fsmonitor--daemon.ipc'));
      assert.equal(fs.lstatSync(path.join(sock, '.git', 'fsmonitor--daemon.ipc')).isSocket(), true, 'CONTROL: it is a socket');
      assert.equal(await rh.unsafeToOpen(path.join(sock, '.git')), null, 'a socket in .git refused the checkout');
    } finally { await new Promise((r) => server.close(() => r())); fs.rmSync(short, { recursive: true, force: true }); }
  }
});

test('safeReal never touches a path to another computer, through any number of links; a local chain resolves (CONTROL)', () => {
  const a = path.join(BASE, 'sr-a'); const b = path.join(BASE, 'sr-b');
  fs.mkdirSync(path.join(BASE, 'sr-real'), { recursive: true });
  fs.symlinkSync(b, a); fs.symlinkSync(path.join(BASE, 'sr-real'), b);
  fs.mkdirSync(path.join(BASE, 'sr-real', 'x'));
  assert.equal(rh.safeReal(path.join(a, 'x')), path.join(BASE, 'sr-real', 'x'));
  assert.equal(rh.safeReal(path.join(a, 'nothere')), null, 'a part that does not exist resolved');
  fs.unlinkSync(b); fs.symlinkSync('../../../../../../../../net/host', b);
  const touched = [];
  const spy = Object.assign({}, fs, { lstatSync: (p, ...o) => { touched.push(String(p)); return fs.lstatSync(p, ...o); } });
  assert.equal(rh.safeReal(path.join(a, 'x'), spy), null);
  assert.ok(!touched.some((p) => p.startsWith('/net')), 'touched ' + touched.join(' '));
  fs.unlinkSync(b); fs.symlinkSync(a, b);
  assert.equal(rh.safeReal(path.join(a, 'x')), null, 'a loop of links did not end');
});

test('review 8 and cl-20: a ".." after a link is refused on every platform (git on a Mac and git for Windows open different folders for it); the place it names is never touched; a ".." before any link is followed (CONTROL)', async () => {
  const roots = [path.join(BASE, 'root')];
  const U = 'its .git file names an unusual place';
  // The outside case: lnk leads outside the export, and git on a Mac opens lnk's real parent's gitX.
  const outside = path.join(BASE, 'r8-outside', 'a');
  fs.mkdirSync(outside, { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', path.join(BASE, 'r8-outside', 'gitX')]);
  const co = path.join(BASE, 'root', 'r8-co'); fs.mkdirSync(co, { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', path.join(co, 'gitX')]);   // the place a textual resolve would judge
  fs.symlinkSync(outside, path.join(co, 'lnk'));
  fs.writeFileSync(path.join(co, '.git'), 'gitdir: lnk/../gitX\n');
  // CONTROL, Mac and Linux only: git itself opens the OUTSIDE one there (git for Windows opens the text one instead).
  if (!WIN) assert.equal(git(co, '--git-dir=' + path.join(co, '.git'), 'rev-parse', '--git-dir').trim(), path.join(BASE, 'r8-outside', 'gitX'), 'CONTROL: git did not follow the link before ".."');
  const touched = [];
  const spy = Object.assign({}, fs, { lstatSync: (q, ...o) => { touched.push(String(q)); return fs.lstatSync(q, ...o); } });
  // Refused at the link itself, which leads outside the export, before the ".." is reached.
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), spy, () => 1, roots), OUTSIDE);
  assert.ok(!touched.some((q) => q.startsWith(path.join(BASE, 'r8-outside', 'gitX'))), 'the outside place was touched');
  // cl-20, the case that was looser on Windows: lnk stays inside the export, and the folder the text names (the one
  // git for Windows opens) holds an include of another computer's file. Refused, never judged as lnk's parent's.
  const inner = path.join(BASE, 'root', 'r8-in', 'deep'); fs.mkdirSync(inner, { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', path.join(BASE, 'root', 'r8-in', 'gitY')]);
  execFileSync('git', ['init', '-q', '--bare', path.join(co, 'gitY')]);
  fs.appendFileSync(path.join(co, 'gitY', 'config'), '[include]\n\tpath = //fileserver/share/x\n');
  fs.unlinkSync(path.join(co, 'lnk')); fs.symlinkSync(inner, path.join(co, 'lnk'));
  fs.writeFileSync(path.join(co, '.git'), 'gitdir: lnk/../gitY\n');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), U, 'a ".." after a link that stays inside was followed');
  // CONTROL: the same ".." with no link before it goes up from the text, and a plain checkout there is opened.
  fs.mkdirSync(path.join(co, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(co, '.git'), 'gitdir: sub/../gitX\n');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), null, 'CONTROL: a ".." with no link before it was refused');
});

test('review 9: a gitdir or commondir with a space at its edge is refused (git opens the folder WITH the space); ordinary ones are not (CONTROL)', { skip: WIN && 'Windows cannot make a folder whose name ends in a space' }, async () => {
  const roots = [path.join(BASE, 'root')];
  // The reviewer's case 2: a .git file "gitdir: g " and a real folder "g " holding an include.
  const co = path.join(BASE, 'root', 'r9-space'); fs.mkdirSync(co, { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', path.join(co, 'g ')]);
  execFileSync('git', ['init', '-q', '--bare', path.join(co, 'g')]);
  fs.writeFileSync(path.join(co, '.git'), 'gitdir: g \n');
  // CONTROL: git opens the folder with the space.
  assert.equal(git(co, '--git-dir=' + path.join(co, '.git'), 'rev-parse', '--git-dir').replace(/\n$/, ''), path.join(co, 'g '), 'CONTROL: git trimmed the space');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), 'its .git file names an unusual place');
  fs.writeFileSync(path.join(co, '.git'), 'gitdir:  g\n');   // two spaces: git reads " g"
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), 'its .git file names an unusual place');
  fs.writeFileSync(path.join(co, '.git'), 'gitdir: g\n');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), null, 'CONTROL: a plain gitdir was refused');
  // The reviewer's case 3: a linked worktree whose commondir is "../.. ".
  const main = repo('r9-main', 1);
  const wt = path.join(BASE, 'root', 'r9-wt');
  git(main, 'worktree', 'add', '-q', '-b', 'r9', wt);
  const admin = fs.readFileSync(path.join(wt, '.git'), 'utf8').replace(/^gitdir: /, '').replace(/\n$/, '');
  assert.equal(await rh.unsafeToOpen(path.join(wt, '.git'), fs, () => 1, roots), null, 'CONTROL: an ordinary linked worktree was refused');
  fs.writeFileSync(path.join(admin, 'commondir'), '../.. \n');
  assert.equal(await rh.unsafeToOpen(path.join(wt, '.git'), fs, () => 1, roots), 'its commondir names an unusual place');
});

test('review 9: a root reached through a link, a linked hook, and a submodule with a space are ordinary; the person\'s own git settings are not read', async () => {
  const real = path.join(BASE, 'r9-realroot'); fs.mkdirSync(real, { recursive: true });
  const via = path.join(BASE, 'r9-linkroot'); fs.symlinkSync(real, via);
  const dir = path.join(real, 'code'); fs.mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main'); commit(dir, 'a.txt');
  const got = await check([{ path: 'lr/code/.git', why: 'git internals' }], 0, [{ name: 'lr', path: via }]);
  assert.deepEqual(got.repos.map((r) => [r.stored, r.total, r.error]), [['lr/code', 1, undefined]], 'a root through a link refused its checkout');
  const hooked = repo('r9-hook', 1);
  fs.writeFileSync(path.join(hooked, 'pre-commit'), '#!/bin/sh\n');
  fs.symlinkSync('../../pre-commit', path.join(hooked, '.git', 'hooks', 'pre-commit'));
  assert.equal(await rh.unsafeToOpen(path.join(hooked, '.git')), null, 'a linked hook refused the checkout');
  fs.symlinkSync('/net/x', path.join(hooked, '.git', 'refs', 'heads', 'l'));
  assert.equal(await rh.unsafeToOpen(path.join(hooked, '.git')), 'its .git holds a link', 'CONTROL: a link outside hooks/ is still refused');
  const sub = repo('r9-subsrc', 1);
  const sup = repo('r9-super', 1);
  execFileSync('git', ['-C', sup, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'my sub'], { env: ENV, stdio: 'ignore' });
  assert.equal(await rh.unsafeToOpen(path.join(sup, 'my sub', '.git'), fs, () => 1, [path.join(BASE, 'root')]), null, 'a submodule with a space was refused');
  // The person's own settings: an include there is never read by the check's git calls.
  const fakeHome = path.join(BASE, 'r9-home'); fs.mkdirSync(fakeHome);
  const extra = path.join(BASE, 'r9-extra.gitconfig');
  fs.writeFileSync(extra, '[kosmosprobe]\n\tread = yes\n');
  fs.writeFileSync(path.join(fakeHome, '.gitconfig'), '[include]\n\tpath = ' + extra + '\n');
  // The board's own environment pointed at that home, as it would be for a person whose ~/.gitconfig has the include.
  const was = process.env.HOME; const wasXdg = process.env.XDG_CONFIG_HOME;
  process.env.HOME = fakeHome; delete process.env.XDG_CONFIG_HOME;
  let inv;
  try { inv = rh.invocation(path.join(hooked, '.git'), ['config', 'kosmosprobe.read']); }
  finally { process.env.HOME = was; if (wasXdg === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = wasXdg; }
  const withHome = (env) => spawnSync('git', inv.argv, { env, encoding: 'utf8' }).stdout.trim();
  if (process.platform !== 'win32') assert.equal(withHome(Object.assign({}, process.env, { HOME: fakeHome })), 'yes', "CONTROL: git reads the person's include when not stopped");
  assert.equal(withHome(inv.env), '', "the person's own git settings were read");
});

test('review 11: a .git file with a byte that does not read back unchanged is refused; a valid accented name is not (CONTROL)', async () => {
  const roots = [path.join(BASE, 'root')];
  const co = path.join(BASE, 'root', 'r11-bytes'); fs.mkdirSync(co, { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', path.join(co, 'xé')]);
  // The reviewer's layout: a real repository at the name a text read makes of the bad byte (U+FFFD), so the check would
  // approve it if it judged the text.
  execFileSync('git', ['init', '-q', '--bare', path.join(co, 'x�')]);
  fs.writeFileSync(path.join(co, '.git'), Buffer.concat([Buffer.from('gitdir: x'), Buffer.from([0xff]), Buffer.from('\n')]));
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), 'its .git file names an unusual place', 'an invalid byte was read as some other name');
  fs.writeFileSync(path.join(co, '.git'), 'gitdir: xé\n');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), null, 'CONTROL: a valid accented name was refused');
});

test('review 11: the shared .git of many linked worktrees is walked once per check', async () => {
  const main = repo('r11-many', 1);
  pushedTo(main, 'r11-many');
  const names = ['r11-many'];
  for (let i = 0; i < 4; i++) { git(main, 'worktree', 'add', '-q', '-b', 'm' + i, path.join(BASE, 'root', 'r11-many-' + i)); names.push('r11-many-' + i); }
  const common = path.join(main, '.git');
  let commonReads = 0;
  const realReaddir = fs.promises.readdir;
  fs.promises.readdir = async (d, ...o) => { if (String(d) === common) commonReads++; return realReaddir.call(fs.promises, d, ...o); };
  try {
    const got = await check(skippedFor(...names), 0, ROOTS);
    assert.deepEqual(got.repos, [], 'CONTROL: the pushed repository and its clean worktrees are not named');
    assert.equal(got.incomplete, false, 'CONTROL: the check finished');
    assert.equal(commonReads, 1, `the shared .git was walked ${commonReads} times`);
  } finally { fs.promises.readdir = realReaddir; }
});

test('review 13: a linked objects folder is refused before anything is read through it; a promisor line and a .git left out for another reason are said', async () => {
  const roots = [path.join(BASE, 'root')];
  const co = repo('r13-objlink', 1);
  const away = path.join(BASE, 'r13-away'); fs.mkdirSync(path.join(away, 'info'), { recursive: true });
  fs.writeFileSync(path.join(away, 'info', 'alternates'), '/net/fileserver/objects\n');
  fs.renameSync(path.join(co, '.git', 'objects'), path.join(co, '.git', 'objects-real'));
  fs.symlinkSync(away, path.join(co, '.git', 'objects'));
  const read = [];
  const spy = Object.assign({}, fs, { readFileSync: (q, ...o) => { read.push(String(q)); return fs.readFileSync(q, ...o); } });
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), spy, () => 1, roots), 'its .git holds a link');
  assert.ok(!read.some((q) => q.includes('alternates')), 'alternates was read through the link: ' + read.join(' '));
  const pc = repo('r13-promisor', 1);
  git(pc, 'config', 'remote.origin.promisor', 'true');
  assert.equal(await rh.unsafeToOpen(path.join(pc, '.git'), fs, () => 1, roots), 'it is a partial clone (part of its history is fetched when needed)');
  const got = await check([{ path: 'work/somewhere/.git', why: 'a link (links are not followed)' }], 0, ROOTS);
  assert.deepEqual([got.repos, got.incomplete, got.why], [[], true, ['a .git was left out for another reason (such as being a link) and not checked']]);
  const fine = await check([], 0, ROOTS);
  assert.equal(fine.incomplete, false, 'CONTROL: nothing left out reads complete');
});

test('pre-pr: a folder named git on PATH is not taken for git; a real git after it is (CONTROL)', { skip: process.platform === 'win32' }, async () => {
  const d1 = path.join(BASE, 'pathdir1'); fs.mkdirSync(path.join(d1, 'git'), { recursive: true });
  const d2 = path.join(BASE, 'pathdir2'); fs.mkdirSync(d2, { recursive: true });
  const real = path.join(d2, 'git'); fs.writeFileSync(real, '#!/bin/sh\n'); fs.chmodSync(real, 0o755);
  const saved = process.env.PATH;
  process.env.PATH = d1 + path.delimiter + d2;
  try { assert.equal(rh.defaultWhichGit(), real); } finally { process.env.PATH = saved; }
});

test('cl-2: a checkout another account owns is refused before git opens it (git skips its own check for --git-dir); this account\'s is not (CONTROL)', { skip: typeof process.getuid !== 'function' }, async () => {
  const roots = [path.join(BASE, 'root')];
  const co = repo('cl2-owner', 1);
  const spy = Object.assign({}, fs, { lstatSync: (q, ...o) => { const st = fs.lstatSync(q, ...o); if (String(q) === path.join(co, '.git')) return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { uid: st.uid + 1 }); return st; } });
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), spy, () => 1, roots), 'it belongs to another account on this computer');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), null, 'CONTROL: this account\'s own checkout was refused');
});

test('cl-4: a linked worktree whose .git file is ours but whose git folder another account owns is refused; ours is not (CONTROL)', { skip: typeof process.getuid !== 'function' }, async () => {
  const roots = [path.join(BASE, 'root')];
  const main = repo('cl4-main', 1);
  const wt = path.join(BASE, 'root', 'cl4-wt');
  git(main, 'worktree', 'add', '-q', '-b', 'cl4', wt);
  const gd = path.join(main, '.git', 'worktrees', 'cl4-wt');
  assert.ok(fs.statSync(gd).isDirectory(), 'CONTROL: the worktree\'s git folder is where git put it');
  const other = (q, st) => Object.assign(Object.create(Object.getPrototypeOf(st)), st, { uid: st.uid + 1 });
  const spy = Object.assign({}, fs, { lstatSync: (q, ...o) => { const st = fs.lstatSync(q, ...o); return String(q) === gd ? other(q, st) : st; } });
  assert.equal(await rh.unsafeToOpen(path.join(wt, '.git'), spy, () => 1, roots), 'it belongs to another account on this computer');
  assert.equal(await rh.unsafeToOpen(path.join(wt, '.git'), fs, () => 1, roots), null, 'CONTROL: our own worktree was refused');
});

test('cl-4: a repository with no remote and more than 200 branches is counted whole, not said as cut; with a remote it is (CONTROL)', async () => {
  const refs = Array.from({ length: 201 }, (_, i) => 'refs/heads/b' + i).join('\n');
  const ask = (remote) => async (args) => {
    if (args[0] === 'rev-parse') return { out: '/x/.git\n' };
    if (args[0] === 'remote') return { out: remote ? 'origin\n' : '' };
    if (args[0] === 'for-each-ref') return { out: refs };
    return { out: '3\n' };
  };
  const none = await rh.checkOne('/x/.git', ask(false), new Set());
  assert.equal(none.cut, false, 'a no-remote repository was said as cut, though its total covers every branch');
  const some = await rh.checkOne('/x/.git', ask(true), new Set());
  assert.equal(some.cut, true, 'CONTROL: with a remote, the per-branch counts are cut at 200');
});

test('cl-5: a .git too large for its share of the time is said as not checked, and the repositories after it are still checked', async () => {
  const names = ['cl5-big', 'cl5-b', 'cl5-c'];
  for (const n of names) repo(n, 1);
  let clock = 0;
  const seen = [];
  const deps = {
    budgetMs: 3000, now: () => clock, platform: 'linux', whichGit: () => '/stand-in/git',
    unsafeToOpen: async (gitDir, fsImpl, timeLeft) => {
      const name = path.basename(path.dirname(gitDir));
      seen.push(name);
      if (name === 'cl5-big') { while (timeLeft() > 0) clock += 100; return rh.OUT_OF_TIME; }
      return 'refused for the test';
    },
  };
  const got = await check(skippedFor(...names), 0, ROOTS, deps);
  assert.deepEqual(seen, names, 'a repository after the large one was never checked');
  assert.match(got.repos[0].error, /there was not time to check it/);
  assert.ok(clock < 3000, `the large .git spent ${clock} of 3000 ms`);
});

test('cl-5: the partial-clone refusal reads the key names only; a branch named with the word is not refused (CONTROL: the keys are)', async () => {
  const roots = [path.join(BASE, 'root')];
  const co = repo('cl5-word', 1);
  git(co, 'config', 'branch.promisor-fix.merge', 'refs/heads/promisor-fix');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), null, 'a branch named promisor-fix was refused');
  git(co, 'config', 'extensions.partialClone', 'origin');
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), 'it is a partial clone (part of its history is fetched when needed)');
});

test('cl-6: a folder in .git that cannot be listed is refused (git still opens a file in it by name); the same folder readable is not (CONTROL)', { skip: typeof process.getuid !== 'function' || process.getuid() === 0 }, async () => {
  const roots = [path.join(BASE, 'root')];
  const co = repo('cl6-noread', 1);
  const d = path.join(co, '.git', 'objects', 'zz');
  fs.mkdirSync(d);
  fs.chmodSync(d, 0o111);
  try {
    assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), 'its .git holds a folder that could not be read');
  } finally { fs.chmodSync(d, 0o755); }
  assert.equal(await rh.unsafeToOpen(path.join(co, '.git'), fs, () => 1, roots), null, 'CONTROL: a readable folder was refused');
});

test('cl-6: a repository whose walk ran out of time is said once, not once more for each of its worktrees', async () => {
  const main = repo('cl6-slow', 1);
  const names = ['cl6-slow'];
  for (let i = 0; i < 3; i++) { git(main, 'worktree', 'add', '-q', '-b', 's' + i, path.join(BASE, 'root', 'cl6-slow-' + i)); names.push('cl6-slow-' + i); }
  let clock = 0;
  const realReaddir = fs.promises.readdir;
  fs.promises.readdir = async (d, ...o) => { clock += 1000; return realReaddir.call(fs.promises, d, ...o); };   // every folder read is slow
  try {
    const got = await check(skippedFor(...names), 0, ROOTS, { now: () => clock, budgetMs: 8000 });
    const lines = got.repos.filter((r) => /there was not time/.test(r.error || ''));
    assert.equal(lines.length, 1, `said ${lines.length} times: ${JSON.stringify(got)}`);
  } finally { fs.promises.readdir = realReaddir; }
});

test('cl-6: git is run from the very path that was judged, not found again on PATH', { skip: process.platform === 'win32' }, async () => {
  repo('cl6-bin', 1);
  const d = path.join(BASE, 'cl6-bin-tool'); fs.mkdirSync(d, { recursive: true });
  const mark = path.join(d, 'ran');
  const bin = path.join(d, 'judged-git');
  fs.writeFileSync(bin, `#!/bin/sh\necho x > '${mark}'\nexit 1\n`); fs.chmodSync(bin, 0o755);
  await check(skippedFor('cl6-bin'), 0, ROOTS, { platform: 'darwin', whichGit: () => bin });
  assert.ok(fs.existsSync(mark), 'the judged git never ran');
});

test('cl-9: a relative PATH entry is passed over when finding git (CONTROL: the same folder given absolutely is found)', { skip: process.platform === 'win32' }, () => {
  const d = path.join(BASE, 'cl9-bin'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'git'), '#!/bin/sh\n'); fs.chmodSync(path.join(d, 'git'), 0o755);
  const was = process.env.PATH;
  try {
    process.env.PATH = path.relative(process.cwd(), d);
    assert.equal(rh.defaultWhichGit(), null, 'a relative PATH entry was used');
    process.env.PATH = d;
    assert.equal(rh.defaultWhichGit(), path.join(d, 'git'), 'CONTROL: the absolute entry was not found');
  } finally { process.env.PATH = was; }
});

test('cl-11: a partial clone is refused by its filter setting or a promisor pack, not only by the promisor key (CONTROL: a plain repo is not)', async () => {
  const roots = [path.join(BASE, 'root')];
  const a = repo('cl11-filter', 1);
  assert.equal(await rh.unsafeToOpen(path.join(a, '.git'), fs, () => 1, roots), null, 'CONTROL: a plain repo was refused');
  git(a, 'config', 'remote.origin.partialclonefilter', 'blob:none');
  assert.match(String(await rh.unsafeToOpen(path.join(a, '.git'), fs, () => 1, roots)), /partial clone/);
  const b = repo('cl11-pack', 1);
  fs.mkdirSync(path.join(b, '.git', 'objects', 'pack'), { recursive: true });
  fs.writeFileSync(path.join(b, '.git', 'objects', 'pack', 'pack-0.promisor'), '');
  assert.match(String(await rh.unsafeToOpen(path.join(b, '.git'), fs, () => 1, roots)), /partial clone/);
});

test('cl-11: git is only ever asked the four read-only commands (rev-parse, remote, for-each-ref, rev-list)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'repohistory.js'), 'utf8');
  const asked = [...src.matchAll(/\bask\(\[\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(asked.length >= 4, `CONTROL: found only ${asked.length} git calls`);
  assert.deepEqual([...new Set(asked)].sort(), ['for-each-ref', 'remote', 'rev-list', 'rev-parse']);
});

test('cl-12: a refused shared .git is said once, not once more for each of its worktrees (CONTROL: the main checkout is said)', async () => {
  const main = repo('cl12-link', 1);
  const names = ['cl12-link'];
  for (let i = 0; i < 3; i++) { git(main, 'worktree', 'add', '-q', '-b', 'l' + i, path.join(BASE, 'root', 'cl12-link-' + i)); names.push('cl12-link-' + i); }
  fs.symlinkSync('/nonexistent-target', path.join(main, '.git', 'planted-link'));
  const got = await check(skippedFor(...names), 0, ROOTS);
  const lines = got.repos.filter((r) => /holds a link/.test(r.error || ''));
  assert.equal(lines.length, 1, `said ${lines.length} times`);
  assert.equal(lines[0].stored, 'work/cl12-link', 'CONTROL: the main checkout carries the line');
});

test('cl-12: git stopped at its time limit is said as no time, not as unreadable (CONTROL: a plain failure still reads as unreadable)', async () => {
  repo('cl12-slow', 1);
  const slow = await check(skippedFor('cl12-slow'), 0, ROOTS, { run: async () => ({ failed: true, slow: true }) });
  assert.equal(slow.repos[0].error, 'there was not time to check it');
  const bad = await check(skippedFor('cl12-slow'), 0, ROOTS, { run: async () => ({ failed: true }) });
  assert.equal(bad.repos[0].error, 'git could not read it');
});

test('cl-12: defaultRun marks a git stopped at its time limit as slow', { skip: process.platform === 'win32' }, async () => {
  const d = path.join(BASE, 'cl12-bin'); fs.mkdirSync(d, { recursive: true });
  const bin = path.join(d, 'sleepy-git'); fs.writeFileSync(bin, '#!/bin/sh\nsleep 5\n'); fs.chmodSync(bin, 0o755);
  assert.deepEqual(await rh.defaultRun(path.join(BASE, 'x'), ['remote'], 200, bin), { failed: true, slow: true });
});

test('cl-14: a reftable repository is refused, so a tables.list line that climbs out of .git is never opened (CONTROL: the plain repo beside it is not)', async () => {
  const roots = [path.join(BASE, 'root')];
  const plainRepo = repo('cl14-plain', 1);
  assert.equal(await rh.unsafeToOpen(path.join(plainRepo, '.git'), fs, () => 1, roots), null, 'CONTROL: a plain repo was refused');
  const d = path.join(BASE, 'root', 'cl14-reftable');
  fs.mkdirSync(d, { recursive: true });
  let made = true;
  try { execFileSync('git', ['init', '-q', '--ref-format=reftable', d], { env: ENV, stdio: 'ignore' }); } catch { made = false; }
  if (made) {
    assert.match(String(await rh.unsafeToOpen(path.join(d, '.git'), fs, () => 1, roots)), /reftable/, 'a real reftable repo was let through');
  }
  // Without git's help: the folder alone, and the setting alone, are each refused.
  const f = repo('cl14-folder', 1);
  fs.mkdirSync(path.join(f, '.git', 'reftable'));
  fs.writeFileSync(path.join(f, '.git', 'reftable', 'tables.list'), '../../../elsewhere/x.ref\n');
  assert.match(String(await rh.unsafeToOpen(path.join(f, '.git'), fs, () => 1, roots)), /reftable/);
  const c = repo('cl14-config', 1);
  fs.appendFileSync(path.join(c, '.git', 'config'), '[extensions]\n\trefStorage = reftable\n');
  assert.match(String(await rh.unsafeToOpen(path.join(c, '.git'), fs, () => 1, roots)), /reftable/);
});
