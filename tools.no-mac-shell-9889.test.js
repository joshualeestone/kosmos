'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9889: a pull request whose every changed file is one tools/ci-no-mac-shell.sh names leaves out
 * `suite (shell macOS)`. This proves the decider says `skip` for exactly those files and nothing on every doubt, that
 * the matrix loses only that one job, that test.yml's scope step asks only on a pull request, from the base branch's
 * copy, with a kill switch, and that a push to main and the fallback literal keep the job.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { matrix } = require('./tools/ci-suite-matrix');
const { skipOnWin32 } = require('./test-support/skip-on-win32');

// The decider is a bash script that reads POSIX file modes and links out of git, and the scope step is bash that CI runs
// on ubuntu only. The matrix and the spelling tests below are plain node and run on Windows too.
const POSIX_GIT = skipOnWin32('it commits an executable bit and a link and reads their modes back from git (100755, 120000), which a Windows checkout does not record');
const POSIX_STEP = skipOnWin32('it runs a stub git by its shebang line from a POSIX PATH, as the ubuntu scope job would, which Windows cannot do');

const ROOT = __dirname;
const DECIDER = path.join(ROOT, 'tools', 'ci-no-mac-shell.sh');
const WF = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
const MAC_SHELL = { part: 'shell', shard: '1/1', platform: 'mac' };
// The word the LaunchAgents guard reserves, in two pieces: tools/test-launchagent-leak-guard-3011.sh counts every tracked
// file that spells it, and it runs only in the macOS shell job, the job this change can leave out.
const RESERVED = 'zz-live' + 'check';

// A real git repo with a base commit; change(fn) makes a branch from it, and decide() runs the decider on that head.
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomac-9889-'));
  const git = (...a) => {
    const r = cp.spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, a.join(' ') + ': ' + r.stderr);
    return r.stdout.trim();
  };
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  git('init', '-q', '-b', 'main');
  write('.claude/plans/a.md', 'plan\n'); write('release/whats-new-pool.json', '{}\n'); write('web/whats-new.json', '{}\n');
  write('tools/node-macos-only.txt', 'a.test.js\n'); write('tools/x.sh', 'echo x\n'); write('docs/d.md', 'd\n');
  git('add', '-A'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  let n = 0;
  const change = (fn) => {
    git('checkout', '-q', '-B', 'c' + (n += 1), base);
    fn({ write, git, dir });
    git('add', '-A'); git('commit', '-qm', 'change', '--allow-empty');
    return git('rev-parse', 'HEAD');
  };
  const decide = (head, baseRef = base) => {
    const r = cp.spawnSync('bash', [DECIDER, baseRef, head], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, 'the decider always exits 0: ' + r.stderr);
    return { out: r.stdout, why: r.stderr };
  };
  return { dir, base, git, write, change, decide };
}

test('the decider: skip for the files the macOS shell job was measured not to open, each alone and all together', { skip: POSIX_GIT }, () => {
  const R = repo();
  for (const f of ['.claude/plans/a.md', '.claude/plans/new-plan_2.pre-challenge.md', 'release/whats-new-pool.json', 'web/whats-new.json', 'tools/node-macos-only.txt',
    'server.js', 'a.test.js', 'server.thing-12.test.js', 'engine/b.test.js', 'web/app.js', 'web/css/deep/x.css', 'ios/Kosmos/A.swift', 'android/app/B.kt', 'docs/d.md', 'docs/browser-checks/c.js', 'test-support/t.js']) {
    const r = R.decide(R.change(({ write }) => write(f, 'changed\n')));
    assert.equal(r.out, 'skip\n', f + ': ' + r.why);
    assert.match(r.why, /every changed file is one the macOS shell job was measured not to open/);
  }
  const all = R.change(({ write }) => { for (const f of ['.claude/plans/b.md', 'release/whats-new-pool.json', 'web/whats-new.json', 'tools/node-macos-only.txt']) write(f, 'changed\n'); });
  assert.equal(R.decide(all).out, 'skip\n');
  // A named file deleted is still only a named file.
  assert.equal(R.decide(R.change(({ git }) => git('rm', '-q', '.claude/plans/a.md'))).out, 'skip\n');
  // The base moved on after the branch was cut: only the branch's own changes count (the merge base, not the base tip).
  const head = R.change(({ write }) => write('web/whats-new.json', '{"a":1}\n'));
  R.git('checkout', '-q', 'main'); R.write('tools/x.sh', 'echo moved\n'); R.git('add', '-A'); R.git('commit', '-qm', 'main moved');
  assert.equal(R.decide(head, 'main').out, 'skip\n', 'a change on the base since the branch was cut is not the pull request\'s');
});

test('the decider: nothing (the job runs) for any other file, any other mode, and every doubt', { skip: POSIX_GIT }, () => {
  const R = repo();
  const runs = (why, fn, re) => {
    const r = R.decide(R.change(fn));
    assert.equal(r.out, '', why + ' must print nothing: ' + r.out);
    assert.match(r.why, re, why);
  };
  // CONTROL: the same repo does say skip, so a nothing below is the rule and not a broken fixture.
  assert.equal(R.decide(R.change(({ write }) => write('web/whats-new.json', 'x\n'))).out, 'skip\n');
  runs('a shell file', ({ write }) => write('tools/x.sh', 'echo y\n'), /tools\/x\.sh is a shell file/);
  runs('a named file beside a shell file', ({ write }) => { write('web/whats-new.json', 'x\n'); write('tools/x.sh', 'echo y\n'); }, /tools\/x\.sh is a shell file/);
  // A shell file is never cleared, wherever it is: the job checks every one's syntax (one under android/ was opened).
  for (const f of ['web/x.sh', 'ios/build.sh', 'android/gradle.sh', 'docs/browser-checks/run.sh', 'test-support/s.sh', 'x.sh']) runs(f, ({ write }) => write(f, 'echo y\n'), /is a shell file/);
  // What the measurement saw opened, or did not clear: engine modules, tools, install, bin, the app's sources, root files.
  for (const f of ['engine/store.js', 'engine/new-module.js', 'engine/data.json', 'tools/x.js', 'tools/lib/y.bash', 'install/kosmos', 'bin/tool', 'native-app/main.swift', 'native-se/x.swift',
    '.githooks/pre-commit', 'package.json', 'cli.js', 'server2.js', 'README.md', 'newfolder/a.js', 'webx/a.js', 'assets/a.png', 'deploy/d.yml', 'a.test.mjs', 'x.test.js.bak']) {
    runs(f, ({ write }) => write(f, 'y\n'), /is not a file the macOS shell job was measured not to open/);
  }
  runs('a test file with a space in its name', ({ write }) => write('a b.test.js', 'y\n'), /is not a plain test file name|is not a file the macOS shell job was measured not to open/);
  runs('a test file in a folder under engine', ({ write }) => write('engine/sub/x.test.js', 'y\n'), /engine\/sub\/x\.test\.js is not a plain test file name/);
  runs('an engine test file with a space in its name', ({ write }) => write('engine/a b.test.js', 'y\n'), /is not a plain test file name/);
  // The reserved word, in one file of every cleared kind.
  for (const f of ['web/app.js', 'a.test.js', 'engine/b.test.js', 'server.js', 'ios/A.swift', 'android/B.kt', 'docs/d.md', 'test-support/t.js', 'tools/node-macos-only.txt', 'web/whats-new.json']) {
    runs(f + ' holding the reserved word', ({ write }) => write(f, '// ' + RESERVED + '\n'), new RegExp(f.replace(/[.\/]/g, '\\$&') + ' holds the word the LaunchAgents guard reserves'));
  }
  runs('another json beside the pool (named, not by extension)', ({ write }) => write('release/other.json', '{}\n'), /is not a file the macOS shell job was measured not to open/);
  runs('another list in tools (named, not by extension)', ({ write }) => write('tools/shell-macos-only.txt', 'x\n'), /is not a file the macOS shell job was measured not to open/);
  runs('a workflow file', ({ write }) => write('.github/workflows/test.yml', 'x\n'), /is not a file the macOS shell job was measured not to open/);
  runs('a plan in a subfolder', ({ write }) => write('.claude/plans/sub/a.md', 'x\n'), /is not a plain plan file/);
  runs('a plan folder file that is not markdown', ({ write }) => write('.claude/plans/notes.txt', 'x\n'), /is not a plain plan file/);
  runs('a plan with a space in its name', ({ write }) => write('.claude/plans/a b.md', 'x\n'), /is not a plain plan file/);
  runs('a named file made executable', ({ dir }) => fs.chmodSync(path.join(dir, 'web/whats-new.json'), 0o755), /web\/whats-new\.json is not a plain file on both sides \(mode 100644 to 100755\)/);
  runs('a named file replaced by a link', ({ dir }) => { fs.rmSync(path.join(dir, 'web/whats-new.json')); fs.symlinkSync('../tools/x.sh', path.join(dir, 'web/whats-new.json')); }, /is not a plain file on both sides \(mode 100644 to 120000\)/);
  runs('a rename out of the named set (both sides count)', ({ git }) => git('mv', 'web/whats-new.json', 'tools/other.json'), /tools\/other\.json is not a file the macOS shell job was measured/);
  runs('a rename into the named set', ({ git }) => git('mv', '-f', 'tools/x.sh', 'web/whats-new.json'), /tools\/x\.sh is a shell file/);
  runs('a data file holding the word the LaunchAgents guard reserves', ({ write }) => write('release/whats-new-pool.json', JSON.stringify({ t: RESERVED }) + '\n'), /holds the word the LaunchAgents guard reserves/);
  runs('nothing changed', () => {}, /changes nothing/);
  // The word in a plan is fine: the guard's own search leaves .claude/plans/ out.
  assert.equal(R.decide(R.change(({ write }) => write('.claude/plans/a.md', RESERVED + '\n'))).out, 'skip\n');
  // Arguments and revisions it cannot use.
  const head = R.change(({ write }) => write('web/whats-new.json', 'y\n'));
  for (const [args, re] of [[[], /no base ref or head sha/], [[R.base], /no base ref or head sha/], [[R.base, 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef'], /is not a commit in this clone/], [['origin/nope', head], /is not a commit in this clone/]]) {
    const r = cp.spawnSync('bash', [DECIDER, ...args], { cwd: R.dir, encoding: 'utf8' });
    assert.equal(r.status, 0); assert.equal(r.stdout, '', JSON.stringify(args)); assert.match(r.stderr, re);
  }
  // A search that cannot run (a blob that could not be fetched in CI's partial clone) is not a clean answer.
  const stub = fs.mkdtempSync(path.join(os.tmpdir(), 'nomac-9889-gitstub-'));
  const realGit = cp.spawnSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(path.join(stub, 'git'), `#!/bin/bash\n[ "$1" = grep ] && exit 128\nexec ${JSON.stringify(realGit)} "$@"\n`, { mode: 0o755 });
  const blind = cp.spawnSync('bash', [DECIDER, R.base, head], { cwd: R.dir, encoding: 'utf8', env: { ...process.env, PATH: stub + path.delimiter + process.env.PATH } });
  assert.equal(blind.status, 0); assert.equal(blind.stdout, ''); assert.match(blind.stderr, /could not search web\/whats-new\.json \(git grep exit 128\)/);
  // A file that was a link and becomes a plain file: the old side counts too.
  const linked = R.change(({ dir }) => { fs.rmSync(path.join(dir, 'web/whats-new.json')); fs.symlinkSync('../tools/x.sh', path.join(dir, 'web/whats-new.json')); });
  R.git('checkout', '-q', '-B', 'unlink', linked); fs.rmSync(path.join(R.dir, 'web/whats-new.json')); R.write('web/whats-new.json', '{}\n'); R.git('add', '-A'); R.git('commit', '-qm', 'plain again');
  const un = R.decide(R.git('rev-parse', 'HEAD'), linked);
  assert.equal(un.out, ''); assert.match(un.why, /mode 120000 to 100644/);
  // Two merge bases (a criss-cross).
  R.git('checkout', '-q', '-B', 'xa', R.base); R.write('web/whats-new.json', 'a\n'); R.git('add', '-A'); R.git('commit', '-qm', 'a');
  R.git('checkout', '-q', '-B', 'xb', R.base); R.write('.claude/plans/a.md', 'b\n'); R.git('add', '-A'); R.git('commit', '-qm', 'b');
  R.git('checkout', '-q', '-B', 'xm1', 'xa'); R.git('merge', '-q', '--no-ff', '-m', 'm1', 'xb');
  R.git('checkout', '-q', '-B', 'xm2', 'xb'); R.git('merge', '-q', '--no-ff', '-m', 'm2', 'xa');
  const criss = R.decide('xm1', 'xm2');
  assert.equal(criss.out, ''); assert.match(criss.why, /more than one merge base/);
  // The search is of the changed file alone: the word elsewhere in the tree (main has it in several files) is not the
  // pull request's, and must not keep the job for every pull request.
  R.git('checkout', '-q', 'main'); R.write('tools/holds-it.txt', RESERVED + '\n'); R.git('add', '-A'); R.git('commit', '-qm', 'the word, elsewhere');
  const elsewhere = R.git('rev-parse', 'HEAD');
  R.git('checkout', '-q', '-B', 'after-word', elsewhere); R.write('docs/d.md', 'changed\n'); R.git('add', '-A'); R.git('commit', '-qm', 'docs');
  assert.equal(R.decide(R.git('rev-parse', 'HEAD'), elsewhere).out, 'skip\n', 'the word in a file the pull request did not change');
  // The search is of the HEAD given, not of whatever is checked out: here the working tree holds the clean base while
  // the head under judgement holds the word.
  const dirty = R.change(({ write }) => write('docs/d.md', RESERVED + '\n'));
  R.git('checkout', '-q', R.base);
  const away = R.decide(dirty);
  assert.equal(away.out, ''); assert.match(away.why, /docs\/d\.md holds the word/);
  // Two histories with no common commit.
  R.git('checkout', '-q', '--orphan', 'lonely'); R.git('commit', '-qm', 'lonely', '--allow-empty');
  const lone = R.decide(R.git('rev-parse', 'HEAD'));
  assert.equal(lone.out, ''); assert.match(lone.why, /no merge base/);
  // Outside a git repo at all.
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'nomac-9889-norepo-'));
  const r = cp.spawnSync('bash', [DECIDER, 'main', 'HEAD'], { cwd: bare, encoding: 'utf8', env: { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: path.dirname(bare) } });
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
});

test('the matrix: skip removes the macOS shell job and nothing else, in both shapes', () => {
  for (const split of ['on', 'off']) {
    const full = matrix(split); const less = matrix(split, 'skip');
    assert.ok(full.some((x) => x.part === 'shell' && x.platform === 'mac'), 'CONTROL: the ' + split + ' shape has the job');
    assert.deepEqual(less, full.filter((x) => !(x.part === 'shell' && x.platform === 'mac')), split);
    assert.equal(less.length, full.length - 1);
    for (const other of [undefined, '', 'run', 'SKIP', 'skip ', 'yes', 'true']) assert.deepEqual(matrix(split, other), full, 'anything but exactly skip keeps the job (' + String(other) + ')');
  }
  const cli = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'ci-suite-matrix.js'), 'off', 'skip'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(cli.stdout), matrix('off', 'skip'));
  assert.equal(cli.stdout.trim().split('\n').length, 1, 'one line: it is written to GITHUB_OUTPUT as name=value');
});

test('test.yml: the scope step leaves the job out only for a pull request the base copy of the decider clears', { skip: POSIX_STEP }, () => {
  // The lines that decide and write the matrix, run for real. `git show` is a stub: it stands for the base branch's
  // copy of the decider, and records what it was asked for.
  const from = WF.indexOf('\n          split=off\n');
  const block = WF.slice(from, WF.indexOf('\n          esac\n', from) + 16).split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
  const decide = (env, { decider = 'echo skip', fake } = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomac-9889-step-'));
    const out = path.join(dir, 'out'); const bin = path.join(dir, 'bin'); const asked = path.join(dir, 'asked');
    fs.writeFileSync(out, ''); fs.writeFileSync(asked, ''); fs.mkdirSync(bin); fs.mkdirSync(path.join(dir, 'tools')); fs.mkdirSync(path.join(dir, 'tmp'));
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/bash\nprintf '%s\\n' "$*" >> ${JSON.stringify(asked)}\n[ "$1" = show ] || exit 3\n${decider === null ? 'exit 128' : `cat <<'D_END'\nprintf '%s\\n' "args: $*" >> ${JSON.stringify(asked)}\n${decider}\nD_END`}\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'tools', 'ci-suite-matrix.js'), fake === undefined ? fs.readFileSync(path.join(ROOT, 'tools', 'ci-suite-matrix.js'), 'utf8').replace("require('./node-shard')", `require(${JSON.stringify(path.join(ROOT, 'tools', 'node-shard'))})`) : fake);
    const r = cp.spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', block], { cwd: dir, encoding: 'utf8', env: { PATH: bin + path.delimiter + process.env.PATH, GITHUB_OUTPUT: out, RUNNER_TEMP: path.join(dir, 'tmp'), BASE_REF: 'main', HEAD_SHA: 'abc123', ...env } });
    assert.equal(r.status, 0, r.stderr);
    const written = fs.readFileSync(out, 'utf8'); const m = written.match(/^suite_matrix=(.*)\n$/);
    return { written, matrix: m ? JSON.parse(m[1]) : null, said: r.stdout, asked: fs.readFileSync(asked, 'utf8') };
  };
  const PR = { EVENT_NAME: 'pull_request' };
  const J = (rows) => `console.log(${JSON.stringify(JSON.stringify(rows))})`;
  // Cleared: the job is gone, in the split shape and in the full Mac shape.
  let r = decide({ ...PR, NODE_SPLIT: 'on' });
  assert.deepEqual(r.matrix, matrix('on', 'skip'));
  assert.match(r.said, /node split: on; macOS shell job: skip/);
  assert.match(r.asked, /^show origin\/main:tools\/ci-no-mac-shell\.sh\n/, 'the decider is the BASE branch\'s copy');
  assert.match(r.asked, /\nargs: origin\/main abc123\n/, 'it is given the base ref and the head sha');
  r = decide({ ...PR });
  assert.deepEqual(r.matrix, matrix('off', 'skip'));
  assert.ok(!r.matrix.some((x) => x.platform === 'mac'), 'no hosted Mac shell job');
  assert.equal(r.matrix.filter((x) => x.part === 'node').length, 3, 'the node jobs stay');
  // Not cleared: with the split the matrix keeps the job; without it nothing is written and the literal is used.
  for (const decider of ['true', 'echo no', 'echo skip; echo more', 'echo SKIP', 'exit 1', null]) {
    assert.deepEqual(decide({ ...PR, NODE_SPLIT: 'on' }, { decider }).matrix, matrix('on'), 'decider: ' + decider);
    assert.equal(decide({ ...PR }, { decider }).written, '', 'decider: ' + decider);
  }
  // Never on a push or any other event, and never with the kill switch off: the decider is not even read.
  // The switch fails safe: any value but `on` keeps the job, so a mistyped `OFF`, `false` or `0` in an incident still turns it off.
  for (const env of [{ EVENT_NAME: 'push' }, { EVENT_NAME: 'push', NODE_SPLIT: 'on' }, { EVENT_NAME: 'workflow_dispatch' }, { EVENT_NAME: 'push', NO_MAC_SHELL: 'on' }, { EVENT_NAME: 'workflow_dispatch', NO_MAC_SHELL: 'on' }, { EVENT_NAME: 'push', NO_MAC_SHELL: '' }, ...['off', 'OFF', 'Off', 'false', '0', ' on', 'no'].map((v) => ({ ...PR, NO_MAC_SHELL: v }))]) {
    const x = decide(env);
    assert.equal(x.written, '', JSON.stringify(env)); assert.equal(x.asked, '', JSON.stringify(env) + ' read the decider');
  }
  assert.deepEqual(decide({ ...PR, NODE_SPLIT: 'on', NO_MAC_SHELL: 'off' }).matrix, matrix('on'));
  // kosmos#9889: the two shell switches together. Cleared and the shell switch on: the one Linux shell job, no macOS one,
  // in either shape, and the shell switch is written too. Not cleared: the split keeps the macOS job beside the one Linux job.
  for (const split of ['on', 'off']) {
    const x = decide({ ...PR, NODE_SPLIT: split, SHELL_AT_ONCE: 'on' });
    const m = x.written.match(/^suite_matrix=(.*)$/m);
    assert.ok(m, split + ': ' + x.written);
    assert.deepEqual(JSON.parse(m[1]), matrix(split, 'skip', 'on'), split);
    assert.match(x.written, /^shell_at_once=on$/m);
    assert.match(x.said, /macOS shell job: skip; shell at once: on/);
  }
  const kept = decide({ ...PR, NODE_SPLIT: 'on', SHELL_AT_ONCE: 'on' }, { decider: 'true' }).written.match(/^suite_matrix=(.*)$/m);
  assert.deepEqual(JSON.parse(kept[1]), matrix('on', 'run', 'on'), 'not cleared: the macOS shell job stays beside the one Linux job');
  // A generator answering with the two Linux jobs when one was asked for (or the reverse) is not written.
  assert.ok(!/suite_matrix/.test(decide({ ...PR, SHELL_AT_ONCE: 'on' }, { fake: J(matrix('off', 'skip')) }).written), 'two Linux shell jobs when one was asked for');
  assert.ok(!/suite_matrix/.test(decide({ ...PR }, { fake: J(matrix('off', 'skip', 'on')) }).written), 'one Linux shell job when two were asked for');
  // CONTROL: the values that let the job be dropped: unset (the PR cases further up), empty, and exactly `on`.
  assert.deepEqual(decide({ ...PR, NO_MAC_SHELL: 'on' }).matrix, matrix('off', 'skip'), 'exactly `on` is the same as unset');
  assert.deepEqual(decide({ ...PR, NO_MAC_SHELL: '' }).matrix, matrix('off', 'skip'), 'an empty value is the same as unset');
  // A generator whose answer is not the shape asked for is not written: the job would be lost or kept by accident.
  for (const rows of [matrix('off'), matrix('on', 'skip'), matrix('off', 'skip').slice(1), matrix('off', 'skip').filter((x) => x.part !== 'shell'), [...matrix('off', 'skip'), MAC_SHELL, MAC_SHELL].slice(1), [...matrix('off', 'skip'), { part: 'x' }]]) {
    assert.equal(decide({ ...PR }, { fake: J(rows) }).written, '', JSON.stringify(rows));
  }
  // The macOS shell row swapped for a shell row of no known platform: every other count is right (seven rows, two
  // ubuntu shell jobs, the node rows), and it is still not the shape asked for.
  const swapped = (split) => matrix(split).map((x) => (x.part === 'shell' && x.platform === 'mac' ? { part: 'shell', shard: '1/1', platform: 'elsewhere' } : x));
  assert.equal(decide({ ...PR, NODE_SPLIT: 'on' }, { decider: 'true', fake: J(swapped('on')) }).written, '', 'the macOS shell row swapped away while the job is wanted');
  for (const rows of [matrix('on'), matrix('off', 'skip'), matrix('on', 'skip').slice(0, 5)]) {
    assert.equal(decide({ ...PR, NODE_SPLIT: 'on' }, { fake: J(rows) }).written, '', JSON.stringify(rows));
  }
  // The wiring around the step.
  assert.match(WF, /\n          NO_MAC_SHELL: \$\{\{ vars\.KOSMOS_CI_NO_MAC_SHELL \}\}\n/);
  assert.match(WF, /\n             git show "origin\/\$BASE_REF:tools\/ci-no-mac-shell\.sh" > "\$RUNNER_TEMP\/no-mac-shell\.sh" 2>\/dev\/null &&\n/);
  // kosmos#9889: two literals (the one-Linux-shell-job shape, then the full shape); NEITHER may leave the macOS shell job out.
  const lit = WF.match(/\n        include: \$\{\{ fromJSON\(needs\.scope\.outputs\.suite_matrix \|\| needs\.scope\.outputs\.shell_at_once == 'on' && '(\[[^']*\])' \|\| '(\[[^']*\])'\) \}\}\n/);
  assert.ok(lit, 'the include line with its two literals');
  for (const k of [1, 2]) assert.ok(JSON.parse(lit[k]).some((x) => x.part === 'shell' && x.platform === 'mac'), 'literal ' + k + ', used when scope gave no matrix, keeps the macOS shell job');
  // The required check: `test` passes on suite success, and an absent matrix job leaves suite a success.
  assert.match(WF, /\n          \[ "\$SUITE_RESULT" = success \]\n/);
});

test('neither this file nor the decider spells the reserved word (the LaunchAgents guard test would go red in the macOS shell job)', () => {
  for (const f of [DECIDER, __filename]) assert.ok(!fs.readFileSync(f, 'utf8').includes(RESERVED), path.basename(f) + ' spells it');
  // CONTROL: the guard's own library does spell it, so the search above can find it.
  assert.ok(fs.readFileSync(path.join(ROOT, 'tools', 'lib', 'launchagent-leak-guard.sh'), 'utf8').includes(RESERVED));
});

test('the named files are what the decider says; no macOS shell test names a data file; no syntax-checked file is cleared', { skip: POSIX_GIT }, () => {
  const src = fs.readFileSync(DECIDER, 'utf8');
  const named = src.match(/\n    (release\/[^)]+)\) ;;\n/);
  assert.ok(named, 'the named files are one case arm');
  assert.deepEqual(named[1].split('|').sort(), ['release/whats-new-pool.json', 'server.js', 'tools/node-macos-only.txt', 'web/whats-new.json']);
  // Every command of the macOS shell job that is a test file: none may name a named file, or the job would be
  // left out for a change it judges. tools/test-release-detached.sh writes a pool of its own in a temp tree.
  const sh = require('./tools/shell-shard');
  const cmds = sh.forPlatform(sh.commands(), 'mac');
  assert.ok(cmds.length > 30, 'CONTROL: the macOS shell job has commands');
  const tests = cmds.filter((c) => !sh.SYNTAX_ONLY.test(c)).map((c) => c.split(' ').pop());
  assert.ok(tests.length >= 30, 'CONTROL: and at least the 30 listed tests');
  // Read, and why each is safe: one writes a pool of its own; one names the plans folder only to leave it OUT of its search.
  // server.js is not in that search: many of these tests write a server.js of their own as a fixture. The measurement
  // (none opened the real one) is what clears it.
  // Every file the job syntax-checks must run the job. Those named *.sh do by the first arm; the rest (hooks, the
  // installer) are tried one by one, so a script without a .sh name under a cleared folder cannot be listed unnoticed.
  const targets = cmds.filter((c) => sh.SYNTAX_ONLY.test(c)).map((c) => c.split(' ').pop());
  assert.ok(targets.length > 100, 'CONTROL: the syntax checks are found');
  const odd = targets.filter((f) => !f.endsWith('.sh'));
  assert.ok(odd.length > 0, 'CONTROL: some syntax-checked files have no .sh name');
  const R = repo();
  for (const f of odd) assert.equal(R.decide(R.change(({ write }) => write(f, 'echo y\n'))).out, '', f + ' is syntax-checked by the macOS shell job, and a change to it was cleared');
  assert.equal(R.decide(R.change(({ write }) => write('ios/Scripts/build', 'echo y\n'))).out, 'skip\n', 'CONTROL: the same loop can read a cleared answer (an unlisted script with no .sh name)');
  // Every command of the job that is not a syntax check runs a script under tools/, which is never cleared.
  for (const f of tests) assert.match(f, /^tools\//, f + ': a macOS shell test outside tools/ would need its own look at the cleared list');
  const OWN_FIXTURE = { 'tools/test-release-detached.sh': /> "\$BUILD\/release\/whats-new-pool\.json"/, 'tools/test-launchagent-leak-guard-3011.sh': /':!\.claude\/plans\/'/ };
  for (const f of tests) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const n of ['whats-new-pool.json', 'whats-new.json', 'node-macos-only.txt', '.claude/plans']) {
      if (!text.includes(n)) continue;
      assert.ok(OWN_FIXTURE[f] && OWN_FIXTURE[f].test(text), f + ' names ' + n + ': read it, then either take the file out of tools/ci-no-mac-shell.sh or record here why it is safe');
    }
  }
});
