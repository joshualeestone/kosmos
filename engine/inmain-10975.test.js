'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10975 (feedback #10942 item 1): landedcheck.inMainOf against real repositories made here. A fix merged by a
   merge commit (ancestor), or rebased onto main (another sha, the same patch-id), is on main; a fix not merged is not; a
   squash of several commits matches none of them and stays not (never guessed); a repository with no remote main, or one
   that is gone, cannot tell (null). Answers are cached and each read starts at most its budget. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');
const landedcheck = require('./landedcheck');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-inmain-')));
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
test.beforeEach(() => landedcheck.resetForTests());

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
/* A clone of a bare "origin" with main at a base commit, and a fix branch of `n` commits off it. */
function setup(name, n = 1) {
  const bare = path.join(SANDBOX, name + '-origin.git');
  const dir = path.join(SANDBOX, name);
  git(SANDBOX, 'init', '-q', '--bare', bare);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'base\n');
  fs.writeFileSync(path.join(dir, 'other.txt'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'checkout', '-q', '-b', 'fix');
  const shas = [];
  for (let i = 1; i <= n; i += 1) {
    fs.appendFileSync(path.join(dir, 'a.txt'), 'fix line ' + i + '\n');
    git(dir, 'commit', '-q', '-am', 'fix part ' + i);
    shas.push(git(dir, 'rev-parse', 'HEAD'));
  }
  git(dir, 'checkout', '-q', 'main');
  /* main moves on in another file first, so a rebase gives the fix a new sha. */
  fs.writeFileSync(path.join(dir, 'other.txt'), 'two\n');
  git(dir, 'commit', '-q', '-am', 'someone else');
  git(dir, 'push', '-q', 'origin', 'main');
  return { dir, shas, repo: git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir') };
}
const task = (r, sha) => ({ landedCommit: sha, landedRepo: r.repo, landedAt: new Date().toISOString() });
const pushMain = (r) => { git(r.dir, 'push', '-q', 'origin', 'main'); git(r.dir, 'fetch', '-q', 'origin'); };

test('#10975 not merged is not on main; merged by a merge commit is (ancestor)', async () => {
  const r = setup('merge');
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), false, 'CONTROL: an unmerged fix');
  git(r.dir, 'merge', '-q', '--no-ff', '-m', 'merge fix', 'fix');
  pushMain(r);
  landedcheck.resetForTests();
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), true);
});

test('#10975 rebased onto main (another sha, the same change) is on main, by patch-id', async () => {
  const r = setup('rebase');
  git(r.dir, 'checkout', '-q', 'fix');
  git(r.dir, 'rebase', '-q', 'main');
  const rebased = git(r.dir, 'rev-parse', 'HEAD');
  assert.notEqual(rebased, r.shas[0], 'FIXTURE: the rebase gave the fix a new sha');
  git(r.dir, 'checkout', '-q', 'main');
  git(r.dir, 'merge', '-q', '--ff-only', 'fix');
  git(r.dir, 'branch', '-q', '-D', 'fix');
  pushMain(r);
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), true, 'a rebased fix still read as not on main');
});

test('#10975 review 1: a rebased fix that renames a file is on main, whatever the repository\'s diff settings', async () => {
  const r = setup('rename');
  git(r.dir, 'config', 'diff.noprefix', 'true');   // would change a porcelain diff on one side only
  git(r.dir, 'config', 'diff.renames', 'copies');
  git(r.dir, 'checkout', '-q', '-b', 'mv', 'main~1');
  git(r.dir, 'mv', 'a.txt', 'b.txt');
  fs.appendFileSync(path.join(r.dir, 'b.txt'), 'and an edit\n');
  git(r.dir, 'commit', '-q', '-am', 'rename and edit');
  const fix = git(r.dir, 'rev-parse', 'HEAD');
  git(r.dir, 'checkout', '-q', 'main');
  assert.equal(await landedcheck.inMainOf(task(r, fix)), false, 'CONTROL: not merged yet');
  git(r.dir, 'cherry-pick', fix);
  assert.notEqual(git(r.dir, 'rev-parse', 'HEAD'), fix, 'FIXTURE: another sha on main');
  /* More commits after it, so it is not the newest one main has. */
  for (let i = 0; i < 3; i += 1) { fs.writeFileSync(path.join(r.dir, 'later' + i + '.txt'), i + '\n'); git(r.dir, 'add', '.'); git(r.dir, 'commit', '-q', '-m', 'later ' + i); }
  pushMain(r);
  landedcheck.resetForTests();
  assert.equal(await landedcheck.inMainOf(task(r, fix)), true, 'a rebased rename read as not on main');
});

test('#10975 review 2: an origin/HEAD naming a branch that is gone falls back to origin/main', async () => {
  const r = setup('stalehead');
  git(r.dir, 'merge', '-q', '--no-ff', '-m', 'merge fix', 'fix');
  pushMain(r);
  git(r.dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/master');   // renamed away: no such ref
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), true, 'a stale origin/HEAD made it unanswerable');
  git(r.dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  landedcheck.resetForTests();
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), true, 'CONTROL: a live origin/HEAD');
});

test('#10975 review 2: a rebased fix more than one scan chunk below main\'s tip is still found', async () => {
  const r = setup('deep');
  git(r.dir, 'cherry-pick', r.shas[0]);
  for (let i = 0; i < 130; i += 1) git(r.dir, 'commit', '-q', '--allow-empty', '-m', 'later ' + i);   // empty: no patch-id, yet listed
  for (let i = 0; i < 5; i += 1) { fs.writeFileSync(path.join(r.dir, 'n' + i + '.txt'), i + '\n'); git(r.dir, 'add', '.'); git(r.dir, 'commit', '-q', '-m', 'file ' + i); }
  pushMain(r);
  assert.ok(Number(git(r.dir, 'rev-list', '--count', r.shas[0] + '..origin/main')) > 100, 'FIXTURE: more than one chunk');
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), true);
});

test('#10975 review 4: a scan past its deadline is could-not-tell, never false', async () => {
  const r = setup('deadline');
  git(r.dir, 'cherry-pick', r.shas[0]);
  for (let i = 0; i < 120; i += 1) git(r.dir, 'commit', '-q', '--allow-empty', '-m', 'later ' + i);
  pushMain(r);
  let clock = 0;
  const now = () => clock;
  const slow = (args) => { clock += landedcheck.IN_MAIN_DEADLINE_MS / 2; return new Promise((res, rej) => require('node:child_process').execFile('git', args, { encoding: 'utf8' }, (e, o) => (e ? rej(e) : res(o)))); };
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0]), { git: slow, now }), null, 'a scan out of time read as an answer');
  landedcheck.resetForTests();
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), true, 'CONTROL: with time, it is found');
});

test('#10975 a squash of several commits matches none of them, so each stays not on main', async () => {
  const r = setup('squash', 2);
  git(r.dir, 'merge', '-q', '--squash', 'fix');
  git(r.dir, 'commit', '-q', '-m', 'squashed fix');
  pushMain(r);
  for (const sha of r.shas) assert.equal(await landedcheck.inMainOf(task(r, sha)), false);
});

test('#10975 no remote main, or a repository that is gone, cannot tell; nothing to check gives undefined', async () => {
  const r = setup('noremote');
  git(r.dir, 'remote', 'remove', 'origin');
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0])), null);
  assert.equal(await landedcheck.inMainOf({ landedCommit: r.shas[0], landedRepo: path.join(SANDBOX, 'gone.git') }), null);
  assert.equal(await landedcheck.inMainOf({}), undefined);
});

test('#10975 review 3: in-main checks hold at most IN_MAIN_SLOTS of the shared cap and give their slot back, even on failure', async () => {
  const gates = [];
  const hold = () => new Promise((resolve, reject) => gates.push({ resolve, reject }));
  const t = (i) => ({ landedCommit: String(i).repeat(40), landedRepo: SANDBOX });
  const opts = { git: hold, exists: () => true, budget: { left: 50 } };
  /* Each failed call can lead to a fallback call on a new gate, so keep failing them until the checks have settled. */
  const boom = () => Object.assign(new Error('boom'), { code: 2 });
  const drain = async (ps) => {
    let done = false;
    Promise.allSettled(ps).then(() => { done = true; });
    for (let i = 0; i < 400 && !done; i += 1) { while (gates.length) gates.shift().reject(boom()); await new Promise((r) => setTimeout(r, 5)); }
    assert.ok(done, 'the checks never settled');
  };
  const mains = [];
  for (let i = 0; i < landedcheck.IN_MAIN_SLOTS; i += 1) mains.push(landedcheck.inMainOf(t(i + 1), opts));
  const soon = (pr) => Promise.race([pr, new Promise((r) => setTimeout(() => r('still waiting'), 50))]);
  const over = landedcheck.inMainOf(t(9), opts);
  assert.equal(await soon(over), undefined, 'an in-main check past its slots started');
  const free = landedcheck.MAX_RUNNING - landedcheck.IN_MAIN_SLOTS;
  const kept = [];
  for (let i = 0; i < free; i += 1) kept.push(landedcheck.checkTask({ landedCommit: 'b'.repeat(39) + i, landedRepo: SANDBOX }, { git: hold, exists: () => true, budget: { left: 50 } }));
  const extra = landedcheck.checkTask({ landedCommit: 'c'.repeat(40), landedRepo: SANDBOX }, { git: hold, exists: () => true, budget: { left: 50 } });
  assert.equal(await soon(extra), null, 'the shared cap did not count the in-main checks');
  await drain([...mains, ...kept, over, extra]);
  assert.deepEqual(await Promise.all(mains), Array(landedcheck.IN_MAIN_SLOTS).fill(null), 'a failed git did not read as could-not-tell');
  const again = landedcheck.inMainOf(t(8), opts);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(gates.length > 0, 'the slots were not given back: a new in-main check did not start');
  await drain([again]);
  assert.equal(await again, null);
});

test('#10975 answers are cached, and a read starts at most its budget of new checks', async () => {
  const r = setup('budget', 2);
  let calls = 0;
  const counting = (args) => { calls += 1; return new Promise((res, rej) => require('node:child_process').execFile('git', args, { encoding: 'utf8' }, (e, o) => (e ? rej(e) : res(o)))); };
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0]), { git: counting }), false);
  const after = calls;
  assert.ok(after > 0, 'CONTROL: the check ran git');
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[0]), { git: counting }), false);
  assert.equal(calls, after, 'a cached answer ran git again');
  assert.equal(await landedcheck.inMainOf(task(r, r.shas[1]), { budget: { left: 0 } }), undefined, 'a spent budget started a check');
});
