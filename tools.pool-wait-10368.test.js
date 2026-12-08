'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10368: a whole suite does not hold the Mac while the merge pool has heads waiting. tools/lib/pool-wait.sh
 * reads the pool's marker (<marker dir>/merge-pool-waiting: epoch, pid, heads waiting) and refuses; run-tests.sh
 * asks it at the suite's start and again right after it takes its turn. Each refusal case has its control: the same
 * marker with only the deciding detail changed reads as no pool. The pid is the bash that reads it ($$, alive) or a
 * child that has already exited (dead), so no process outside this test is involved.
 *
 *   node --test tools.pool-wait-10368.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('./test-support/skip-on-win32');

// kosmos#9689: a release cut (tools/release.sh, which signs and notarizes) runs only on a Mac. The ancestor arm
// finds one with `ps -o command=` / `ps -o ppid=`, which Git Bash's ps does not take; the KOSMOS_RELEASE_CUT_PID arm
// also needs `kill -0` and `ps` on a pid node reports, which is a Windows pid there (read from pool-wait.sh, not
// measured on Windows).
const CUT_IS_MAC_ONLY = 'a release cut runs only on a Mac, and these arms find it with ps -o command=/ppid= (and kill -0 on a pid node reports), which Git Bash does not answer the same way (kosmos#9689)';

const LIB = path.join(__dirname, 'tools', 'lib', 'pool-wait.sh');
const CUT = path.join(__dirname, 'tools', 'lib', 'cut-guard.sh');
const RUNNER = path.join(__dirname, 'tools', 'run-tests.sh');

// One bash: writes the marker (epoch offset in seconds, "self" or "dead" for the pid, the count), sources the lib,
// and runs the refusal. Prints "rc=<n>" last; the refusal's words are on stderr.
function ask({ age = 0, pid = 'self', count = '3', marker = true, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-'));
  const script = [
    'set -u',
    `. ${JSON.stringify(LIB)}`,
    'kosmos_holds_machine_claim() { return 1; }',
    pid === 'dead' ? '( exit 0 ) & P=$!; wait "$P"' : pid === 'zero' ? 'P=0' : 'P=$$',
    marker ? `printf '%s\\n%s\\n%s\\n' "$(( $(date +%s) - ${Number(age)} ))" "$P" ${JSON.stringify(count)} > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"` : ':',
    'kosmos_refuse_whole_suite_if_pool_waiting "at its start"; echo "rc=$?"',
  ].join('\n');
  const r = spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: { ...process.env, KOSMOS_RUN_MARKER_DIR: dir, KOSMOS_POOL_WAIT_WALK_STOP: String(process.pid), KOSMOS_RELEASE_CUT_PID: '', KOSMOS_FULL_SUITE_DESPITE_POOL: '', KOSMOS_POOL_WAIT_FRESH_S: '', ...env },
  });
  const rc = (/rc=(\d+)\s*$/.exec(r.stdout) || [])[1];
  return { rc, err: r.stderr };
}

test('kosmos#10368: a live pool with heads waiting refuses the whole suite, and names the pool and what to run instead', () => {
  const r = ask();
  assert.equal(r.rc, '1', 'a live pool with 3 heads waiting did not refuse: ' + r.err);
  assert.match(r.err, /refusing the whole suite at its start: the merge pool has 3 head\(s\) waiting/);
  assert.match(r.err, /yarn test:pre-pr/);
  assert.match(r.err, /KOSMOS_FULL_SUITE_DESPITE_POOL=1/);
});

test('kosmos#10368 CONTROLS: no marker, a dead pid, an old write, a count of 0 or junk each read as no pool', () => {
  assert.equal(ask({ marker: false }).rc, '0', 'no marker refused');
  assert.equal(ask({ pid: 'dead' }).rc, '0', 'a dead pool pid refused');
  assert.equal(ask({ pid: 'zero' }).rc, '0', 'a pid of 0 (kill -0 0 always succeeds) refused');
  assert.equal(ask({ age: 301 }).rc, '0', 'a write 301 s old refused (the default freshness is 300 s)');
  assert.equal(ask({ age: 290 }).rc, '1', 'CONTROL: a write 290 s old is fresh and refuses');
  assert.equal(ask({ age: -3600 }).rc, '0', 'a write stamped an hour in the future refused');
  assert.equal(ask({ age: -30 }).rc, '1', 'CONTROL: a write 30 s ahead (within the clock allowance) refuses');
  assert.equal(ask({ count: '0' }).rc, '0', 'a pool with 0 heads waiting refused');
  assert.equal(ask({ count: 'many' }).rc, '0', 'a junk count refused');
  assert.equal(ask({ count: '99999999999999999999' }).rc, '0', 'a count too long for bash arithmetic refused');
  assert.equal(ask({ age: 60, env: { KOSMOS_POOL_WAIT_FRESH_S: '30' } }).rc, '0', 'KOSMOS_POOL_WAIT_FRESH_S=30 did not shorten the freshness');
});

// The real claim functions (cut-guard.sh) in a marker dir of this test's own: a claim taken with <label>, then the
// refusal asked under a live pool marker. Prints "rc=<n>" last.
function askHolding(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-'));
  const script = [
    `. ${JSON.stringify(CUT)}`,
    `. ${JSON.stringify(LIB)}`,
    label === null ? ':' : `KOSMOS_CLAIM_LABEL=${JSON.stringify(label)} kosmos_claim_machine 5`,
    `printf '%s\\n%s\\n3\\n' "$(date +%s)" "$$" > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"`,
    'kosmos_refuse_whole_suite_if_pool_waiting x; echo "rc=$?"',
  ].join('\n');
  const r = spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: { ...process.env, KOSMOS_RUN_MARKER_DIR: dir, KOSMOS_POOL_WAIT_WALK_STOP: String(process.pid), KOSMOS_RELEASE_CUT_PID: '', KOSMOS_FULL_SUITE_DESPITE_POOL: '', KOSMOS_MACHINE_CLAIM_COOKIE: '' },
  });
  return { rc: (/rc=(\d+)\s*$/.exec(r.stdout) || [])[1], err: r.stderr };
}

test('kosmos#10368: KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs anyway and says so', () => {
  const o = ask({ env: { KOSMOS_FULL_SUITE_DESPITE_POOL: '1' } });
  assert.equal(o.rc, '0', 'the override still refused');
  assert.match(o.err, /KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs the whole suite anyway/);
});

test('kosmos#10368: a release cut holding the claim is not refused; an ordinary queued turn holding one is', () => {
  assert.equal(askHolding('release 0.9.99').rc, '0', 'a release cut holding the machine claim was refused');
  assert.equal(askHolding('release (not a cut) queued one-off').rc, '1', 'the pre-#4911 queued-turn label was exempted as a cut');
  const q = askHolding('queued run (not a cut): yarn test');
  assert.equal(q.rc, '1', 'a queued-heavy turn holding the claim was let through: ' + q.err);
  assert.equal(askHolding(null).rc, '1', 'CONTROL: with no claim at all the live pool refuses');
});

// kosmos_pool_wait_applies with the fixture check stubbed to "not a test", so only the arguments decide.
function applies(only, part, cls, repo, argv0, env = {}) {
  const script = `. ${JSON.stringify(LIB)}; _kosmos_pid_is_test_fixture() { return 1; }; kosmos_pool_wait_applies "$@"; echo "rc=$?"`;
  const r = spawnSync('bash', ['-c', script, 'x', only, part, cls, repo, argv0, '1'],
    { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', ...env } });
  return (/rc=(\d+)\s*$/.exec(r.stdout) || [])[1];
}

test('kosmos#10368: which runs are asked: whole suites, not --only, a CI part, a test-started run or the genuine canary', () => {
  // A POSIX absolute path: only its leading / is read, and a C:\\ path on Windows would never match it.
  const runner = '/x/tools/run-tests.sh';
  assert.equal(applies('0', 'all', 'heavy', __dirname, runner), '0', 'a whole heavy suite was exempted');
  assert.equal(applies('1', 'all', 'heavy', __dirname, runner), '1', 'an --only run was asked');
  assert.equal(applies('0', 'node', 'heavy', __dirname, runner), '1', 'a CI part was asked');
  assert.equal(applies('0', 'all', 'heavy', __dirname, runner, { GITHUB_ACTIONS: 'true' }), '1', 'a CI job was asked');
  // The canary is exempt only by absolute path on a commit on origin/main. A relative start is not the canary.
  assert.equal(applies('0', 'all', 'canary', __dirname, 'tools/run-tests.sh'), '0', 'a run started by a relative path and named canary was exempted (it must be asked)');
  // A throwaway repo pins both canary arms: HEAD on its origin/main is exempt, one commit past it is asked.
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-git-'));
  const git = (...a) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
  for (const step of [['init', '-q'], ['-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'a'], ['update-ref', 'refs/remotes/origin/main', 'HEAD']]) {
    const g = git(...step);
    assert.equal(g.status, 0, 'fixture: git ' + step.join(' ') + ' failed: ' + g.stderr);
  }
  assert.equal(applies('0', 'all', 'canary', repo, runner), '1', 'the genuine canary (absolute path, HEAD on origin/main) was asked');
  assert.equal(git('-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'b').status, 0, 'fixture: second commit failed');
  assert.equal(applies('0', 'all', 'canary', repo, runner), '0', 'a canary-named run on a commit past origin/main was exempted');
  // A test-started run: the fixture check says so.
  const script = `. ${JSON.stringify(LIB)}; _kosmos_pid_is_test_fixture() { return 0; }; kosmos_pool_wait_applies 0 all heavy / /x 1; echo "rc=$?"`;
  assert.match(spawnSync('bash', ['-c', script], { encoding: 'utf8' }).stdout, /rc=1\s*$/, 'a run a test started was asked');
});

test('kosmos#10368: run-tests.sh asks at its start and again after either wait, before any test runs', () => {
  const src = fs.readFileSync(RUNNER, 'utf8');
  assert.match(src, /\. "\$REPO\/tools\/lib\/pool-wait\.sh" 2>\/dev\/null \|\| true/, 'run-tests.sh does not source the lib (fail-open)');
  assert.match(src, /kosmos_pool_wait_applies "\$KOSMOS_ONLY" "\$KOSMOS_TEST_PART" "\$KOSMOS_QUEUE_CLASS" "\$REPO" "\$0" "\$\$"/,
    'run-tests.sh does not decide with kosmos_pool_wait_applies');
  assert.match(src, /_rt_refuse_if_pool_waiting "at its start" \|\| exit 2/, 'no check at the start');
  // The override is this run's, unset before the tests start and after both post-wait checks have read it.
  const unsetAt = src.indexOf('unset KOSMOS_FULL_SUITE_DESPITE_POOL');
  assert.ok(unsetAt > src.lastIndexOf('_rt_refuse_if_pool_waiting "as it took its turn"'), 'the override is unset before a check that reads it');
  const ctl = 'unset ${KOSMOS_WAIT_CONTROL_VARS:-}\n';   // where run-tests.sh drops this run's other wait controls
  assert.equal(unsetAt, src.indexOf(ctl) + ctl.length, 'the override is not unset beside the other wait controls');
  for (const wait of ['kosmos_wait_until_clear "this test run" --suite-queue _rt_box_clear || exit 1',
    'kosmos_wait_until_clear "this test run" _rt_box_clear || exit 1']) {
    const at = src.indexOf(wait);
    assert.ok(at > 0, 'wait line not found: ' + wait);
    // The check is the next statement after the wait (a one-line comment may sit between them).
    const after = src.slice(at + wait.length).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    assert.match(after[0] || '', /^_rt_refuse_if_pool_waiting "as it took its turn" \|\| exit 2/, 'no check right after: ' + wait);
  }
});

// run-tests.sh's #10368 block, run as its own text (extracted, so nothing can start a real suite), as
// tools/test-light-side-4911.sh does for the side-turn block: the real lib is sourced from $REPO.
function runBlock(env, marker) {
  const src = fs.readFileSync(RUNNER, 'utf8');
  const a = src.indexOf('# kosmos#10368: a whole suite on this Mac');
  const endLine = '_rt_refuse_if_pool_waiting "at its start" || exit 2';
  const b = src.indexOf(endLine, a);
  assert.ok(a > 0 && b > a, 'could not find run-tests.sh\'s #10368 block (did its first line change?)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-'));
  const block = path.join(dir, 'block.sh');
  fs.writeFileSync(block, src.slice(a, b + endLine.length) + '\n');
  const script = (marker ? `printf '%s\\n%s\\n4\\n' "$(date +%s)" "$$" > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"; ` : '')
    + `. ${JSON.stringify(block)}; echo BLOCK-PASSED`;
  const r = spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: { ...process.env, REPO: __dirname, KOSMOS_ONLY: '0', KOSMOS_TEST_PART: 'all', KOSMOS_QUEUE_CLASS: 'heavy',
      KOSMOS_RUN_MARKER_DIR: dir, KOSMOS_POOL_WAIT_WALK_STOP: String(process.pid), KOSMOS_RELEASE_CUT_PID: '', KOSMOS_FULL_SUITE_DESPITE_POOL: '', KOSMOS_MACHINE_CLAIM_COOKIE: '',
      GITHUB_ACTIONS: '', ...env },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('kosmos#10368: run-tests.sh\'s own block exits 2 under a live pool, and passes without one or for --only', () => {
  const live = runBlock({}, true);
  assert.equal(live.code, 2, 'the block did not exit 2 under a live pool: ' + live.out);
  assert.match(live.out, /refusing the whole suite at its start: the merge pool has 4 head\(s\) waiting/);
  assert.doesNotMatch(live.out, /BLOCK-PASSED/);
  const none = runBlock({}, false);
  assert.equal(none.code, 0, 'CONTROL: with no marker the block refused: ' + none.out);
  assert.match(none.out, /BLOCK-PASSED/);
  const only = runBlock({ KOSMOS_ONLY: '1' }, true);
  assert.equal(only.code, 0, 'an --only run was refused: ' + only.out);
  assert.match(only.out, /BLOCK-PASSED/);
});

test('kosmos#10368: a suite under tools/release.sh is a cut even with no claim on disk; under another script it is asked', { skip: skipOnWin32(CUT_IS_MAC_ONLY) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-cut-'));
  fs.mkdirSync(path.join(dir, 'tools'));
  const body = `. ${JSON.stringify(LIB)}
printf '%s\\n%s\\n3\\n' "$(date +%s)" "$$" > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"
bash -c '. "$1"; kosmos_refuse_whole_suite_if_pool_waiting x; echo "rc=$?"' _ ${JSON.stringify(LIB)}
`;
  const run = (name, pre = [], post = []) => {
    const script = path.join(dir, 'tools', name);
    fs.writeFileSync(script, body);
    const r = spawnSync('bash', [...pre, script, ...post], { encoding: 'utf8', env: { ...process.env, KOSMOS_RUN_MARKER_DIR: dir,
      KOSMOS_FULL_SUITE_DESPITE_POOL: '', KOSMOS_MACHINE_CLAIM_COOKIE: '', KOSMOS_POOL_WAIT_WALK_STOP: String(process.pid), KOSMOS_RELEASE_CUT_PID: '' } });
    return { rc: (/rc=(\d+)\s*$/.exec(r.stdout) || [])[1], err: r.stderr };
  };
  const cut = run('release.sh');
  assert.equal(cut.rc, '0', 'a suite started under tools/release.sh was refused: ' + cut.err);
  const other = run('other.sh');
  assert.equal(other.rc, '1', 'CONTROL: under tools/other.sh the live pool did not refuse: ' + other.err);
  const opt = run('release.sh', ['-e']);
  assert.equal(opt.rc, '0', 'bash -e tools/release.sh was not read as a cut: ' + opt.err);
  const named = run('other.sh', [], ['tools/release.sh', '/x/tools/release.sh']);
  assert.equal(named.rc, '1', 'a command that only NAMES tools/release.sh as an argument was read as a cut: ' + named.err);
});

test('kosmos#10368: a run started by a live release.sh (KOSMOS_RELEASE_CUT_PID) is a cut, under any command line', { skip: skipOnWin32(CUT_IS_MAC_ONLY) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-'));
  fs.mkdirSync(path.join(dir, 'tools'));
  const rel = path.join(dir, 'tools', 'release.sh');
  fs.writeFileSync(rel, 'sleep 30\n');
  // Its own process group, so the finally below ends the stand-in's sleep with it.
  const cutProc = spawn('bash', [rel], { stdio: 'ignore', detached: true });
  try {
    const script = `. ${JSON.stringify(LIB)}; printf '%s\\n%s\\n3\\n' "$(date +%s)" "$$" > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"
kosmos_refuse_whole_suite_if_pool_waiting x; echo "rc=$?"`;
    const go = (cut) => spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, KOSMOS_RUN_MARKER_DIR: dir,
      KOSMOS_FULL_SUITE_DESPITE_POOL: '', KOSMOS_MACHINE_CLAIM_COOKIE: '', KOSMOS_POOL_WAIT_WALK_STOP: String(process.pid), KOSMOS_RELEASE_CUT_PID: cut } });
    const rc = (r) => (/rc=(\d+)\s*$/.exec(r.stdout) || [])[1];
    assert.equal(rc(go(String(cutProc.pid))), '0', 'a live release.sh pid in the environment was refused');
    assert.equal(rc(go(String(process.pid))), '1', 'CONTROL: a live pid that is not release.sh (recycled, or a child that outlived its cut) was read as a cut');
    const dead = spawnSync('bash', ['-c', 'echo $$'], { encoding: 'utf8' }).stdout.trim();
    assert.equal(rc(go(dead)), '1', 'CONTROL: a dead cut pid was read as a cut');
    assert.equal(rc(go('')), '1', 'CONTROL: no cut pid and no cut ancestor was read as a cut');
    assert.equal(rc(go('0')), '1', 'CONTROL: pid 0 (kill -0 0 succeeds) was read as a cut');
  } finally {
    try { process.kill(-cutProc.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
});

test('kosmos#10368: a cut pid counts for a release.sh started from inside tools/; the fallback walk stays strict', () => {
  const run = (line, mode) => spawnSync('bash', ['-c', `. ${JSON.stringify(LIB)}; _kosmos_pool_wait_is_release_cmd "$1" ${mode}; echo "rc=$?"`, 'x', line],
    { encoding: 'utf8', env: { ...process.env, KOSMOS_RELEASE_CUT_PID: '' } }).stdout.trim();
  for (const line of ['bash release.sh 0.8.52', '/bin/bash ./release.sh 0.8.52', 'bash -e /x/tools/release.sh']) {
    assert.equal(run(line, 'any-folder'), 'rc=0', `${line}: a pid release.sh exported was not read as a cut`);
  }
  assert.equal(run('bash release.sh 0.8.52', ''), 'rc=1', 'CONTROL: the ancestor walk read a bare release.sh, which any repo may have, as a Kosmos cut');
  assert.equal(run('vim release.sh', 'any-folder'), 'rc=1', 'CONTROL: an editor on release.sh was read as a cut');
});

test('kosmos#10368: tools/release.sh exports KOSMOS_RELEASE_CUT_PID before the step-3 suite, under a name the suite keeps', () => {
  const src = fs.readFileSync(path.join(__dirname, 'tools', 'release.sh'), 'utf8');
  const m = /^export KOSMOS_RELEASE_CUT_PID=\$\$$/m.exec(src);
  const exportAt = m ? m.index : -1;
  const suiteAt = src.indexOf('yarn test >"$_suite_log"');
  assert.notEqual(exportAt, -1, 'no top-level `export KOSMOS_RELEASE_CUT_PID=$$` in release.sh: its suite would be refused while the pool waits');
  assert.notEqual(suiteAt, -1, 'the step-3 suite line no longer matches, so this ordering check stopped measuring anything');
  assert.ok(exportAt < suiteAt, 'the export sits after the step-3 suite, which then never sees it');
  // cut_suite_env strips every KOSMOS_CUT_* name from the suite's environment; this name must not be one of them.
  // cut_suite_env (env -u) and cut_suite_unset (unset) each carry their own copy of the pattern; check both.
  const strips = [...src.matchAll(/case "\$v" in (\S+)\) (?:strip\+=|unset )/g)].map((x) => x[1]);
  assert.equal(strips.length, 2, `expected the two cut_suite strip loops, found ${strips.length}, so this check stopped measuring them`);
  for (const pat of strips) {
    const glob = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
    assert.ok(!glob.test('KOSMOS_RELEASE_CUT_PID'), `a cut_suite loop strips ${pat}, which now removes KOSMOS_RELEASE_CUT_PID from the suite`);
    assert.ok(glob.test('KOSMOS_CUT_HOME'), `CONTROL: the strip pattern ${pat} read from release.sh does not match a KOSMOS_CUT_ name`);
  }
});

test('kosmos#10368: a release cut is read from how its command line runs the script', () => {
  const lines = {
    'bash tools/release.sh 0.8.52': 0,
    '/bin/bash -e /Users/x/work/kosmos/tools/release.sh 0.8.52': 0,
    'bash -o pipefail tools/release.sh 0.8.52': 0,
    'bash -eo pipefail /x/tools/release.sh 0.8.52': 0,
    'bash --rcfile /tmp/rc tools/release.sh': 0,
    '/bin/bash /Users/x/My Repo/tools/release.sh 0.8.52': 0,
    '/Users/x/My Repo/tools/release.sh 0.8.52': 0,
    './tools/release.sh': 0,
    'bash ../kosmos/tools/release.sh 0.8.52': 0,
    'caffeinate -i bash tools/release.sh 0.8.52': 0,
    'caffeinate -u bash -o pipefail tools/release.sh 0.8.52': 0,
    'caffeinate -t 3600 /bin/bash tools/release.sh 0.8.52': 0,
    '/usr/bin/time -l bash tools/release.sh 0.8.52': 0,
    'nice -n 5 /bin/bash -e tools/release.sh': 0,
    'env KOSMOS_CUT_CHANNEL=staging bash tools/release.sh': 0,
    'taskpolicy -c utility /bin/bash tools/release.sh': 0,
    'caffeinate -i bash tools/other.sh tools/release.sh': 1,
    'nice -n 5 vim tools/release.sh': 1,
    // CONTROLS: these only NAME the script, or run nothing.
    'bash -c echo /x/tools/release.sh': 1,
    'claude -p run /x/tools/release.sh for me': 1,
    'bash tools/other.sh tools/release.sh': 1,
    '/nonexistent/editor /x/tools/release.sh': 1,
    'bash /nonexistent/a.sh /x/tools/release.sh': 1,
    'bash -o pipefail': 1,
    '': 1,
    'bash': 1,
  };
  for (const [line, want] of Object.entries(lines)) {
    const r = spawnSync('bash', ['-uc', '. "$1"; _kosmos_pool_wait_is_release_cmd "$2"; echo "rc=$?"', '_', LIB, line], { encoding: 'utf8' });
    assert.equal((/rc=(\d+)\s*$/.exec(r.stdout) || [])[1], String(want), JSON.stringify(line) + ': ' + r.stderr);
  }
});

test('kosmos#10368: the override is said once per run, not at both checks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poolwait-'));
  const script = `. ${JSON.stringify(LIB)}; printf '%s\\n%s\\n3\\n' "$(date +%s)" "$$" > "$KOSMOS_RUN_MARKER_DIR/merge-pool-waiting"
kosmos_refuse_whole_suite_if_pool_waiting a; kosmos_refuse_whole_suite_if_pool_waiting b; echo "rc=$?"`;
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, KOSMOS_RUN_MARKER_DIR: dir,
    KOSMOS_FULL_SUITE_DESPITE_POOL: '1', KOSMOS_MACHINE_CLAIM_COOKIE: '', KOSMOS_POOL_WAIT_WALK_STOP: String(process.pid), KOSMOS_RELEASE_CUT_PID: '' } });
  assert.match(r.stdout, /rc=0\s*$/, 'the override refused');
  assert.equal((r.stderr.match(/runs the whole suite anyway/g) || []).length, 1, 'the override line was not said exactly once: ' + r.stderr);
});
