'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits

/* kosmos#1050: tools/gap-alarm.js, the scheduled read-only check that tells the release owner when
 * main has run too far past staging, or staging past prod. The verdict and the post rule are pure;
 * the end-to-end cases run the real script against a throwaway git repo with dated commits, pointers
 * served from a local HTTP server, and stub commands in place of claude-msg and gh.
 *
 *   node --test tools.gap-alarm.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFileSync, spawnSync, spawn } = require('node:child_process');
const alarm = require('./tools/gap-alarm');

// kosmos#8378: the tests below that need something Windows does not have skip there, each saying what.
const { skipOnWin32 } = require('./test-support/skip-on-win32');
const SKIP_SHEBANG_POSTS = skipOnWin32('it posts through #!/bin/sh stub commands run by their shebang line, and points claude-msg at the tmux socket folder under process.getuid(), neither of which Windows has; gap-alarm is a Mac fleet tool run by launchd');
const SKIP_SHEBANG_GIT = skipOnWin32('it puts a #!/bin/sh git on a colon-separated PATH, which Windows can neither run by its shebang line nor read; gap-alarm is a Mac fleet tool run by launchd');
const SKIP_LAUNCHD_PLIST = skipOnWin32('it builds and installs a launchd LaunchAgent (a Mac file) from POSIX paths; gap-alarm is a Mac fleet tool run by launchd');

const SCRIPT = path.join(__dirname, 'tools', 'gap-alarm.js');
const H = 3600;
const NOW = 1_800_000_000;
const REAL_GIT = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();

test('verdict: each limit on its own side, at the limit is not past it, and nothing waiting is never an alarm', () => {
  const v = (main, staging) => alarm.verdict({ main, staging, now: NOW });
  assert.deepEqual(v({ ahead: 50, oldestAt: NOW - 24 * H }, { ahead: 3, builtAt: NOW - 48 * H }).reasons, [], 'exactly at the limits is not past them');
  assert.deepEqual(v({ ahead: 51, oldestAt: NOW - H }, { ahead: 0, builtAt: null }).reasons, ['main-commits']);
  assert.deepEqual(v({ ahead: 2, oldestAt: NOW - 24 * H - 1 }, { ahead: 0, builtAt: null }).reasons, ['main-hours']);
  assert.deepEqual(v({ ahead: 0, oldestAt: null }, { ahead: 1, builtAt: NOW - 48 * H - 1 }).reasons, ['staging-hours']);
  assert.deepEqual(v({ ahead: 0, oldestAt: NOW - 999 * H }, { ahead: 0, builtAt: NOW - 999 * H }).reasons, [], 'an old stamp with nothing waiting is not a gap');
  const all = v({ ahead: 60, oldestAt: NOW - 30 * H }, { ahead: 9, builtAt: NOW - 50 * H });
  assert.deepEqual(all.reasons, ['main-commits', 'main-hours', 'staging-hours']);
  assert.equal(all.alarm, true);
  assert.deepEqual(all.main, { ahead: 60, hours: 30 });
  assert.deepEqual(all.staging, { ahead: 9, hours: 50 });
});

test('decidePost: an alarm posts once, again when its reasons change or a day passes, and once more when it clears', () => {
  const a = { alarm: true, reasons: ['main-hours'] };
  const b = { alarm: true, reasons: ['main-hours', 'staging-hours'] };
  const clear = { alarm: false, reasons: [] };
  const unknown = { unknown: true, alarm: false, reasons: [] };
  assert.equal(alarm.decidePost(a, null, NOW).post, 'alarm', 'a first alarm is not posted');
  const last = { key: 'alarm:main-hours', at: NOW };
  assert.equal(alarm.decidePost(a, last, NOW + H).post, null, 'the same alarm was re-posted inside a day');
  assert.equal(alarm.decidePost(b, last, NOW + H).post, 'alarm', 'a change of reasons was not posted');
  assert.equal(alarm.decidePost(a, last, NOW + 24 * H).post, 'alarm', 'a standing alarm was not re-posted after a day');
  assert.equal(alarm.decidePost(clear, last, NOW + H).post, 'cleared', 'the all-clear after an alarm was not posted');
  assert.equal(alarm.decidePost(clear, { key: 'clear', at: NOW }, NOW + 99 * H).post, null, 'a quiet gap posted');
  assert.equal(alarm.decidePost(clear, null, NOW).post, null, 'a first run with no gap posted');
  assert.equal(alarm.decidePost(unknown, null, NOW).post, 'unknown', 'could-not-tell was silent');
  assert.equal(alarm.decidePost(unknown, { key: 'unknown', at: NOW }, NOW + H).post, null, 'could-not-tell repeated inside a day');
  assert.equal(alarm.decidePost(unknown, { key: 'unknown', at: NOW }, NOW + 24 * H).post, 'unknown', 'a standing could-not-tell was not repeated after a day');
});

test('the all-clear says "measurable again" after a could-not-tell spell, not "back under"', () => {
  const v = { alarm: false, reasons: [], main: { ahead: 1, hours: 1 }, staging: { ahead: 0, hours: 0 }, stagingVersion: 'b', prodVersion: 'a' };
  assert.match(alarm.message('cleared', Object.assign({ after: 'unknown' }, v)), /measurable again, and under the limits/);
  assert.match(alarm.message('cleared', Object.assign({ after: 'alarm:main-hours' }, v)), /back under the limits/);
});

/* A throwaway repo: commits at chosen committer times, with origin/main at the last one. */
function repoWith(commits) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-'));
  const g = (args, extra = {}) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: Object.assign({}, process.env, extra) }).trim();
  g(['init', '-q', '-b', 'main']);
  g(['config', 'user.email', 't@example.com']); g(['config', 'user.name', 't']); g(['config', 'commit.gpgsign', 'false']);
  const shas = {};
  for (const [name, at] of commits) {
    fs.writeFileSync(path.join(dir, 'f'), name);
    g(['add', 'f']);
    const date = '@' + at + ' +0000';
    g(['commit', '-q', '-m', name], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
    shas[name] = g(['rev-parse', 'HEAD']);
  }
  g(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  return { dir, shas, g };
}

function run(args, extra) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8', timeout: 60000,
    env: Object.assign({}, process.env, { GAP_ALARM_NO_FETCH: '1', GAP_ALARM_NOW: String(NOW) }, extra),
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/* Stubs that log their arguments, $TMUX and stdin; `fail` makes one exit 3 with a message. */
function stubs() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-stub-'));
  const mk = (name, fail) => {
    const log = path.join(dir, name + '.log');
    const bin = path.join(dir, name);
    fs.writeFileSync(bin, '#!/bin/sh\n{ printf "%s\\n" "$*"; printf "TMUX=%s\\n" "$TMUX"; cat 2>/dev/null; printf "\\n--\\n"; } >> "' + log + '"\n'
      + (fail === 8 ? 'exit 8\n' : fail === 7 ? 'exit 7\n' : fail ? 'echo "claude-msg: no tmux here" >&2\nexit 3\n' : ''), { mode: 0o755 });
    return { bin, read: () => { try { return fs.readFileSync(log, 'utf8'); } catch { return ''; } } };
  };
  return { msg: mk('msg'), failMsg: mk('failmsg', true), busyMsg: mk('busymsg', 8), unpaintedMsg: mk('unpaintedmsg', 7), gh: mk('gh'), failGh: mk('failgh', true), state: path.join(dir, 'state.json') };
}

const ptrs = (prodSha, stagingSha, builtAt, pv = '0.6.99', sv = '0.7.05') => JSON.stringify({
  prod: { version: pv, sha: prodSha, builtAt: NOW - 200 * H }, staging: { version: sv, sha: stagingSha, builtAt },
});

test('end to end: an alarm reaches both channels once, repeats after a day, and clears once', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 60 * H], ['m1', NOW - 30 * H], ['m2', NOW - H]]);
  const s = stubs();
  const base = {
    KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin, GAP_ALARM_TO: 'test-pane:0.0',
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 50 * H), TMUX: '',
  };
  const check = run(['--check'], base);
  assert.equal(check.code, 1, check.err);
  const v = JSON.parse(check.out);
  assert.deepEqual(v.reasons, ['main-hours', 'staging-hours']);
  assert.deepEqual(v.main, { ahead: 2, hours: 30 }, 'the oldest commit waiting for a cut sets main\'s hours');
  assert.deepEqual(v.staging, { ahead: 1, hours: 50 }, 'the staging build\'s cut time sets staging\'s hours, not its oldest commit');
  assert.equal(s.msg.read(), '', '--check posted');

  assert.equal(run([], base).code, 1);
  assert.match(s.msg.read(), /^test-pane:0\.0 -/m, 'the release owner pane was not the target');
  assert.match(s.msg.read(), /^TMUX=\/.+\/tmux-\d+\/default,0,0$/m, 'claude-msg was given no $TMUX, which it refuses without (launchd has none)');
  assert.match(s.msg.read(), /main is 2 commits past staging 0\.7\.05 \(oldest waiting 30 h\); staging 0\.7\.05 is 1 commits past prod 0\.6\.99 \(cut 50 h ago\)/);
  assert.match(s.gh.read(), /issue comment 1050 --repo joshualeestone\/kosmos --body gap alarm \(kosmos#1050\): main-hours, staging-hours/);

  const once = s.msg.read();
  run([], Object.assign({}, base, { GAP_ALARM_NOW: String(NOW + H) }));
  assert.equal(s.msg.read(), once, 'the same alarm was posted again inside a day');
  run([], Object.assign({}, base, { GAP_ALARM_NOW: String(NOW + 25 * H) }));
  assert.ok(s.msg.read().length > once.length, 'a standing alarm was not repeated after a day');

  // Staging catches up with main and prod with staging: the all-clear, once.
  const caught = Object.assign({}, base, { GAP_ALARM_NOW: String(NOW + 26 * H), GAP_ALARM_POINTERS: ptrs(shas.m2, shas.m2, NOW, '0.7.07', '0.7.07') });
  const before = s.gh.read();
  assert.equal(run([], caught).code, 0);
  assert.match(s.gh.read().slice(before.length), /back under the limits/);
  const after = s.gh.read();
  run([], Object.assign({}, caught, { GAP_ALARM_NOW: String(NOW + 50 * H) }));
  assert.equal(s.gh.read(), after, 'the all-clear was repeated');
});

test('a pane message that does not go is said on the card; a post that goes nowhere does not count as told', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  const s = stubs();
  const base = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 90 * H), GAP_ALARM_TO: 'test-pane:0.0' };
  // The pane fails, the card does not: the card says the pane did not get it.
  assert.equal(run([], Object.assign({}, base, { GAP_ALARM_MSG_CMD: s.failMsg.bin, GAP_ALARM_GH_CMD: s.gh.bin })).code, 1);
  assert.match(s.gh.read(), /\(The pane message to test-pane:0\.0 did not go: claude-msg: no tmux here\)/, 'a failed pane message was not said on the card');
  // Both fail: nothing went, so no channel's clock advances (the failure is recorded for the backoff).
  const s2 = stubs();
  const base2 = Object.assign({}, base, { GAP_ALARM_STATE: s2.state });
  assert.equal(run([], Object.assign({}, base2, { GAP_ALARM_MSG_CMD: '/nonexistent/claude-msg', GAP_ALARM_GH_CMD: '/nonexistent/gh' })).code, 1);
  const failed = JSON.parse(fs.readFileSync(s2.state, 'utf8'));
  for (const ch of ['pane', 'card']) {
    assert.equal(failed[ch].key, undefined, 'a failed post advanced the ' + ch + ' clock');
    assert.equal(failed[ch].failedKey, 'alarm:staging-hours');
  }
  // An hour later the same message is NOT retried (a failure can have landed; review 5)...
  run([], Object.assign({}, base2, { GAP_ALARM_MSG_CMD: s2.msg.bin, GAP_ALARM_GH_CMD: '/nonexistent/gh', GAP_ALARM_NOW: String(NOW + H) }));
  assert.equal(s2.msg.read(), '', 'a failed post was retried within the backoff');
  // ...and three hours later it is.
  run([], Object.assign({}, base2, { GAP_ALARM_MSG_CMD: s2.msg.bin, GAP_ALARM_GH_CMD: '/nonexistent/gh', GAP_ALARM_NOW: String(NOW + 3 * H) }));
  assert.match(s2.msg.read(), /staging-hours/, 'the retry after a failed post did not go');
});

test('could not tell: a build not in the checkout exits 2 and says so, and is not a pass', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir } = repoWith([['a', NOW - H]]);
  const s = stubs();
  const r = run([], {
    KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs('deadbeefdeadbeef', 'deadbeefdeadbeef', NOW),
  });
  assert.equal(r.code, 2);
  // Said only once it has lasted 3 h (review 9): the first hour is silent...
  assert.equal(s.msg.read() + s.gh.read(), '', 'a first could-not-tell hour posted');
  // ...and three hours on it is said, and is not a pass.
  const r3 = run([], {
    KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs('deadbeefdeadbeef', 'deadbeefdeadbeef', NOW), GAP_ALARM_NOW: String(NOW + 3 * H),
  });
  assert.equal(r3.code, 2);
  assert.match(s.msg.read(), /could not tell \(the prod build deadbeef is not in .*\)\. This is not a pass/);
});

test('review 13: a cut straight to prod (staging behind prod) measures main against prod, and says so', () => {
  const { dir, shas } = repoWith([['staging', NOW - 100 * H], ['a', NOW - 90 * H], ['prod', NOW - 80 * H], ['b', NOW - 2 * H]]);
  const r = run(['--check'], { KOSMOS_REPO_DIR: dir, GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 100 * H, '0.7.06', '0.7.05') });
  const v = JSON.parse(r.out);
  assert.equal(v.prodAhead, true);
  assert.equal(v.main.ahead, 1, 'shipped work counted as waiting: main measured against the older staging build');
  assert.equal(v.staging.ahead, 0);
  assert.match(alarm.message('watching', v), /main is 1 commits past prod 0\.7\.06 .*staging 0\.7\.05 is behind prod/);
  // CONTROL: staging at or ahead of prod still measures against staging.
  const c = JSON.parse(run(['--check'], { KOSMOS_REPO_DIR: dir, GAP_ALARM_POINTERS: ptrs(shas.staging, shas.prod, NOW - 80 * H) }).out);
  assert.equal(c.prodAhead, false);
  assert.equal(c.main.ahead, 1);
  assert.equal(c.staging.ahead, 2);
});

test('review 11: a post time stamped in the future (a fast clock) does not silence a standing alarm', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  const s = stubs();
  const future = NOW + 30 * 24 * H;
  fs.writeFileSync(s.state, JSON.stringify({ pane: { key: 'alarm:staging-hours', at: future }, card: { key: 'alarm:staging-hours', at: future, failedKey: 'x', failedAt: future } }) + '\n');
  run([], { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 90 * H) });
  assert.match(s.msg.read(), /staging-hours/, 'a future post stamp silenced the standing alarm on the pane');
  assert.match(s.gh.read(), /staging-hours/, 'a future post stamp silenced the standing alarm on the card');
});

test('review 11: a state that cannot be kept posts at most once a day, and still says a lasting could-not-tell', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  const s = stubs();
  const blocker = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-nostate-'));
  fs.writeFileSync(path.join(blocker, 'f'), 'a file where the state directory should be');
  const env = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: path.join(blocker, 'f', 'state.json'), GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin };
  // 24 hourly runs of a standing alarm: one post, naming the problem. The runs are NOT on the hour
  // (a LaunchAgent runs every 3600 s from when it loaded): offset 23 min 7 s (review 12).
  const OFF = 23 * 60 + 7;
  for (let i = 0; i < 24; i++) run([], Object.assign({}, env, { GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 90 * H), GAP_ALARM_NOW: String(NOW + OFF + i * H) }));
  assert.equal((s.gh.read().match(/staging-hours/g) || []).length, 1, 'an unkeepable state did not post exactly once a day');
  assert.match(s.gh.read(), /cannot keep its state/);
  // 24 hourly runs of could-not-tell: said once (not restarted forever).
  const s2 = stubs();
  for (let i = 0; i < 24; i++) run([], Object.assign({}, env, { GAP_ALARM_MSG_CMD: s2.msg.bin, GAP_ALARM_GH_CMD: s2.gh.bin, GAP_ALARM_POINTERS: ptrs('deadbeefdeadbeef', 'deadbeefdeadbeef', NOW), GAP_ALARM_NOW: String(NOW + i * H) }));
  assert.equal((s2.gh.read().match(/could not tell/g) || []).length, 1, 'with no state, a lasting could-not-tell was not said exactly once');
});

test('review 10: a could-not-tell spell stamped in the future (a clock jump) is treated as starting now, so it is still said', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir } = repoWith([['a', NOW - H]]);
  const s = stubs();
  fs.writeFileSync(s.state, JSON.stringify({ pane: null, card: null, lastRunAt: NOW - H, unknownSince: NOW + 30 * 24 * H }) + '\n');
  const env = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs('deadbeefdeadbeef', 'deadbeefdeadbeef', NOW) };
  run([], env);
  assert.equal(JSON.parse(fs.readFileSync(s.state, 'utf8')).unknownSince, NOW, 'a future stamp was kept');
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + 3 * H) }));
  assert.match(s.msg.read(), /could not tell/, 'a future-stamped spell was never said');
});

test('review 9: a could-not-tell that comes and goes posts nothing; one that lasts is said once', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H]]);
  const s = stubs();
  const base = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin };
  const clear = ptrs(shas.prod, shas.prod, NOW - 100 * H);
  const unknown = ptrs('deadbeefdeadbeef', 'deadbeefdeadbeef', NOW);
  // Six hours alternating clear and could-not-tell: nothing to say.
  for (let i = 0; i < 6; i++) run([], Object.assign({}, base, { GAP_ALARM_POINTERS: i % 2 ? unknown : clear, GAP_ALARM_NOW: String(NOW + i * H) }));
  assert.equal(s.msg.read() + s.gh.read(), '', 'an intermittent could-not-tell posted');
  // Now it lasts: said once after 3 h, not again within the day.
  for (let i = 6; i <= 12; i++) run([], Object.assign({}, base, { GAP_ALARM_POINTERS: unknown, GAP_ALARM_NOW: String(NOW + i * H) }));
  assert.equal((s.msg.read().match(/could not tell/g) || []).length, 1, 'a lasting could-not-tell was not said exactly once');
  // Measurable again: the all-clear says so.
  run([], Object.assign({}, base, { GAP_ALARM_POINTERS: clear, GAP_ALARM_NOW: String(NOW + 13 * H) }));
  assert.match(s.msg.read(), /measurable again, and under the limits/);
});

test('main\'s hours run from when work LANDED on main: a merge commit\'s older side-branch commits do not alarm', () => {
  const { dir, shas, g } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 50 * H]]);
  // A side branch with commits 40 h old, merged into main an hour ago with a merge commit.
  g(['checkout', '-q', '-b', 'side']);
  for (const [name, at] of [['s1', NOW - 40 * H], ['s2', NOW - 39 * H]]) {
    fs.writeFileSync(path.join(dir, name), name); g(['add', name]);
    g(['commit', '-q', '-m', name], { GIT_AUTHOR_DATE: '@' + at + ' +0000', GIT_COMMITTER_DATE: '@' + at + ' +0000' });
  }
  g(['checkout', '-q', 'main']);
  g(['merge', '-q', '--no-ff', '-m', 'Merge side', 'side'], { GIT_AUTHOR_DATE: '@' + (NOW - H) + ' +0000', GIT_COMMITTER_DATE: '@' + (NOW - H) + ' +0000' });
  g(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  const v = JSON.parse(run(['--check'], { KOSMOS_REPO_DIR: dir, GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - H) }).out);
  assert.equal(v.main.ahead, 3, 'fixture: the count is every commit, as shipped-gap.sh counts');
  assert.equal(v.main.hours, 1, 'main\'s waiting time must run from the merge landing, not a side-branch commit');
  assert.ok(!v.reasons.includes('main-hours'), 'a merge that landed an hour ago alarmed on its side branch\'s age: ' + JSON.stringify(v));
});

test('claude-msg exit 7 is told-but-uncertain: it counts as posted and the card says "may not have gone", never "did not go"', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  const s = stubs();
  const env = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.unpaintedMsg.bin, GAP_ALARM_GH_CMD: s.failGh.bin,
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 60 * H) };
  const r = run([], env);
  assert.match(r.err, /may not have gone: claude-msg exit 7: the message is in the pane's composer/);
  assert.doesNotMatch(r.err, /pane message .* did not go/);
  assert.match(r.err, /the #1050 comment did not go: claude-msg: no tmux here/, 'gh\'s own stderr line is what the log says');
  // Counted as told FOR THE PANE: the next hour does not message the pane again (it would paste the message twice)...
  const before = s.unpaintedMsg.read();
  const ghBefore = s.failGh.read();
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + H) }));
  assert.equal(s.unpaintedMsg.read(), before, 'an exit-7 post was treated as not told and repeated an hour later');
  // ...but the card keeps its own clock: its failed comment is retried once its backoff has passed
  // (review 4, per-channel clocks; review 5, the 3 h backoff).
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + 3 * H) }));
  assert.equal(s.unpaintedMsg.read(), before, 'the told pane was messaged again');
  assert.ok(s.failGh.read().length > ghBefore.length, 'the pane\'s exit 7 suppressed the retry of a card comment that really failed');
  // With a working gh, the card carries the uncertainty.
  const s2 = stubs();
  run([], Object.assign({}, env, { GAP_ALARM_STATE: s2.state, GAP_ALARM_GH_CMD: s2.gh.bin }));
  assert.match(s2.gh.read(), /may not have gone: claude-msg exit 7/);
  assert.equal(JSON.parse(fs.readFileSync(s2.state, 'utf8')).pane.key, 'alarm:staging-hours', 'exit 7 did not count as told for the pane');
});

test('claude-msg exit 8 (a possible loss, #4898) is a failure: the card says "did not go" and the pane is tried again after the backoff', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  const s = stubs();
  const env = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.busyMsg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 60 * H) };
  const r = run([], env);
  assert.match(r.err, /the pane message to .* did not go/);
  assert.match(s.gh.read(), /did not go: claude-msg exit 8, it may not have landed/);
  const tries = () => (s.busyMsg.read().match(/\n--\n/g) || []).length;
  assert.equal(tries(), 1);
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + H) }));
  assert.equal(tries(), 1, 'CONTROL: not retried inside the backoff');
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + 3 * H) }));
  assert.equal(tries(), 2, 'an exit-8 pane was counted as told and never tried again');
});

test('a state file from before per-channel clocks is read as both channels: no repost on the first run after an upgrade', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  const s = stubs();
  fs.writeFileSync(s.state, JSON.stringify({ key: 'alarm:staging-hours', at: NOW - H }) + '\n');
  const env = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 60 * H) };
  assert.equal(run([], env).code, 1, 'fixture: the alarm is standing');
  assert.equal(s.msg.read() + s.gh.read(), '', 'an old-format state was not honoured and the standing alarm reposted');
  // A day later both channels repost, and the file is now per channel.
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + 24 * H) }));
  assert.match(s.msg.read(), /staging-hours/); assert.match(s.gh.read(), /staging-hours/);
  const st = JSON.parse(fs.readFileSync(s.state, 'utf8'));
  assert.deepEqual(Object.keys(st).sort(), ['card', 'lastRunAt', 'pane', 'unknownSince', 'winBehind', 'winUnknownSince']);
  assert.equal(st.unknownSince, null, 'a measured run left a could-not-tell spell open');
});

test('a state that cannot be recorded is said, is not fatal, and leaves no temp file behind', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  const s = stubs();
  // The state path is an existing non-empty directory, so the rename onto it fails.
  const holder = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-norecord-'));
  const statePathDir = path.join(holder, 'state.json');
  fs.mkdirSync(statePathDir); fs.writeFileSync(path.join(statePathDir, 'x'), 'x');
  // Review 11: a state it cannot keep posts only in the first hour of the UTC day, so run in that hour.
  const DAY0 = NOW - (NOW % 86400) + 60;
  // An exit-7 pane (told but unconfirmed, #4898), so the log line's "(unconfirmed)" is still checked.
  const r = run([], { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: statePathDir, GAP_ALARM_MSG_CMD: s.unpaintedMsg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, DAY0 - 60 * H), GAP_ALARM_NOW: String(DAY0) });
  assert.equal(r.code, 1, 'an unrecordable state crashed the run: ' + r.err);
  assert.match(r.err, /posted, but could not record it/);
  assert.match(s.gh.read(), /cannot keep its state at .*state\.json: .*is not a file/, 'the post did not name the state problem');
  assert.match(s.gh.read(), /staging-hours/, 'fixture: the card post went');
  assert.deepEqual(fs.readdirSync(holder).filter((f) => f.endsWith('.tmp')), [], 'a failed rename left its temp file behind');
  assert.match(r.out, /posted to pane \(unconfirmed\) and card: /, 'the log line hides that the pane post is unconfirmed');
});

test('review 7: a clear gap proves life on the card once a week (never the pane); a run records lastRunAt; no cut time is claimed with nothing in staging', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H]]);
  const s = stubs();
  // staging == prod, nothing waiting on main: clear.
  const env = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin,
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.prod, NOW - 100 * H) };
  assert.equal(run([], env).code, 0);
  assert.equal(s.msg.read() + s.gh.read(), '', 'a first clear run posted');
  assert.equal(JSON.parse(fs.readFileSync(s.state, 'utf8')).lastRunAt, NOW);
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + 6 * 24 * H) }));
  assert.equal(s.gh.read(), '', 'proof of life came before a week');
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + 7 * 24 * H) }));
  assert.match(s.gh.read(), /still watching, and under the limits\. main is 0 commits past staging 0\.7\.05 \(oldest waiting 0 h\); staging 0\.7\.05 is 0 commits past prod 0\.6\.99\.\n/,
    'no weekly proof of life on the card, or it claimed a cut time with nothing in staging');
  assert.equal(s.msg.read(), '', 'proof of life went to the pane');
  const after = s.gh.read();
  run([], Object.assign({}, env, { GAP_ALARM_NOW: String(NOW + 7 * 24 * H + H) }));
  assert.equal(s.gh.read(), after, 'proof of life repeated within the week');
});

test('review 7: an all-clear never follows an alarm this channel failed to announce', () => {
  assert.deepEqual(alarm.decidePost({ alarm: false, reasons: [] }, { failedKey: 'alarm:main-hours', failedAt: NOW - H }, NOW), { post: null, key: 'clear' });
  assert.deepEqual(alarm.decidePost({ alarm: false, reasons: [] }, { key: 'alarm:main-hours', at: NOW - H }, NOW), { post: 'cleared', key: 'clear' }, 'CONTROL');
});

test('a git failure is could-not-tell with GIT\'s own first stderr line, not the command line', { skip: SKIP_SHEBANG_GIT }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 50 * H]]);
  // A git on PATH whose fetch fails with multi-line stderr, and is the real git otherwise.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-gitfail-'));
  fs.writeFileSync(path.join(bin, 'git'), '#!/bin/sh\n[ "$5" = fetch ] && { printf "fatal: could not read Username for https://github.com: terminal prompts disabled\\nsecond line\\n" >&2; exit 128; }\nexec "' + REAL_GIT + '" "$@"\n', { mode: 0o755 });
  const r = run(['--check'], { KOSMOS_REPO_DIR: dir, GAP_ALARM_NO_FETCH: '', PATH: bin + ':' + process.env.PATH,
    GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - H) });
  assert.equal(r.code, 2, r.out + r.err);
  assert.equal(JSON.parse(r.out).why, 'git fetch: fatal: could not read Username for https://github.com: terminal prompts disabled');
});

test('a fetch that hangs is could-not-tell with the reason, not a run that never ends', { skip: SKIP_SHEBANG_GIT }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 50 * H]]);
  // A git on PATH that hangs on fetch and is the real git for everything else.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-hang-'));
  fs.writeFileSync(path.join(bin, 'git'), '#!/bin/sh\n# git -c gc.auto=0 -C <repo> fetch ...: the subcommand is the 5th argument\n[ "$5" = fetch ] && exec sleep 30\nexec "' + REAL_GIT + '" "$@"\n', { mode: 0o755 });
  const started = Date.now();
  const r = run(['--check'], {
    KOSMOS_REPO_DIR: dir, GAP_ALARM_NO_FETCH: '', GAP_ALARM_GIT_TIMEOUT_MS: '1500',
    PATH: bin + ':' + process.env.PATH, GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - H),
  });
  assert.ok(Date.now() - started < 20000, 'the run waited out the hung fetch instead of bounding it');
  assert.equal(r.code, 2, 'a hung fetch must exit 2 (could not tell): ' + r.out + r.err);
  assert.match(JSON.parse(r.out).why, /git fetch did not finish in \d+s/);
});

test('each run fetches origin main, so a moved origin is counted, not a stale local ref', () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 50 * H]]);
  // A bare "origin" that has one more commit on main than the checkout has seen.
  const origin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-origin-')), 'o.git');
  execFileSync('git', ['clone', '-q', '--bare', dir, origin]);
  const other = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-other-')), 'c');
  execFileSync('git', ['clone', '-q', origin, other]);
  fs.writeFileSync(path.join(other, 'g'), 'new');
  execFileSync('git', ['-C', other, 'add', 'g']);
  execFileSync('git', ['-C', other, '-c', 'user.email=t@e', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'moved']);
  execFileSync('git', ['-C', other, 'push', '-q', 'origin', 'HEAD:main']);
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', origin]);
  const env = { KOSMOS_REPO_DIR: dir, GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - H) };
  const stale = JSON.parse(run(['--check'], env).out);
  assert.equal(stale.main.ahead, 0, 'fixture: without a fetch the checkout sees nothing past staging');
  const fresh = JSON.parse(run(['--check'], Object.assign({}, env, { GAP_ALARM_NO_FETCH: '' })).out);
  assert.equal(fresh.main.ahead, 1, 'the run did not fetch: the moved origin was not counted');
});

test('the pointers are read from the served files: app.commit and built.at, and a missing field is could-not-tell for that reason', async () => {
  const { dir, shas } = repoWith([['prod', NOW - 10 * H], ['staging', NOW - 5 * H]]);
  const built = (at) => ({ at: new Date(at * 1000).toISOString() });
  const files = {
    '/latest.json': { version: '0.6.99', manifest: 'kosmos-0.6.99-arm64.manifest.json' },
    '/latest-staging.json': { version: '0.7.05', manifest: 'kosmos-0.7.05-arm64.manifest.json' },
    '/kosmos-0.6.99-arm64.manifest.json': { app: { commit: shas.prod }, built: built(NOW - 10 * H) },
    '/kosmos-0.7.05-arm64.manifest.json': { app: { commit: shas.staging }, built: built(NOW - 3 * H) },
  };
  const server = http.createServer((req, res) => {
    const body = files[req.url];
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
    res.end(body ? JSON.stringify(body) : '{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // Asynchronously: this process serves the files, so a spawnSync would block the server and the
  // child would time out, which reads as could-not-tell for the wrong reason.
  const check = () => new Promise((resolve) => {
    const c = spawn(process.execPath, [SCRIPT, '--check'], { env: Object.assign({}, process.env, {
      GAP_ALARM_NO_FETCH: '1', GAP_ALARM_NOW: String(NOW), KOSMOS_REPO_DIR: dir,
      KOSMOS_DIST_BASE: 'http://127.0.0.1:' + server.address().port,
    }) });
    let out = ''; c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => resolve(JSON.parse(out)));
  });
  try {
    const v = await check();
    assert.equal(v.unknown, undefined, 'the served pointers could not be read: ' + JSON.stringify(v));
    assert.equal(v.prodVersion, '0.6.99');
    assert.equal(v.stagingVersion, '0.7.05');
    assert.deepEqual(v.staging, { ahead: 1, hours: 3 }, 'staging\'s hours are not from its manifest\'s built.at');
    files['/kosmos-0.7.05-arm64.manifest.json'] = { app: {}, built: built(NOW) };
    const noCommit = await check();
    assert.equal(noCommit.unknown, true);
    assert.match(noCommit.why, /the 0\.7\.05 manifest has no app\.commit/, 'could-not-tell for another reason than the missing commit');
    files['/kosmos-0.7.05-arm64.manifest.json'] = { app: { commit: shas.staging } };
    const noBuilt = await check();
    assert.match(noBuilt.why, /the 0\.7\.05 manifest has no built\.at/);
  } finally { server.close(); }
});

test('under the test runner with no seams, the real claude-msg and gh are never called', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWith([['prod', NOW - 100 * H], ['staging', NOW - 90 * H]]);
  // Stubs where the DEFAULTS resolve (HOME/.claude/scripts/claude-msg, and gh on PATH), and a PATH
  // with no real gh on it at all, so not even the control can reach the real card. So a guard
  // that let the defaults through would be seen calling them, not merely failing.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-home-'));
  const called = path.join(home, 'called.log');
  const stub = '#!/bin/sh\necho "$0 $*" >> "' + called + '"\n';
  fs.mkdirSync(path.join(home, '.claude', 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'scripts', 'claude-msg'), stub, { mode: 0o755 });
  fs.mkdirSync(path.join(home, 'bin'));
  fs.writeFileSync(path.join(home, 'bin', 'gh'), stub, { mode: 0o755 });
  // Only the real git joins it: the macOS /usr/bin/git shim is ~30 s with a fresh HOME, and adding
  // git's own directory to PATH would put the real gh (Homebrew keeps both) in reach.
  fs.symlinkSync(REAL_GIT, path.join(home, 'bin', 'git'));
  const state = path.join(home, 'state.json');
  const envFor = (extra) => Object.assign({ HOME: home, PATH: path.join(home, 'bin') + ':/usr/bin:/bin', KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: state,
    GAP_ALARM_MSG_CMD: '', GAP_ALARM_GH_CMD: '', GAP_ALARM_POINTERS: ptrs(shas.prod, shas.staging, NOW - 90 * H) }, extra);
  const r = run([], envFor({ NODE_TEST_CONTEXT: 'child-v8' }));
  assert.equal(r.code, 1);
  assert.equal(fs.existsSync(called), false, 'the real channels were called under the test runner: ' + (fs.existsSync(called) ? fs.readFileSync(called, 'utf8') : ''));
  // Every run records lastRunAt (review 7), but with nothing posted no channel has a clock.
  const st = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.equal(st.pane, null, 'the pane clock advanced with nothing posted');
  assert.equal(st.card, null, 'the card clock advanced with nothing posted');
  assert.equal(st.lastRunAt, NOW);
  // Control: the same run OUTSIDE the test runner does reach the default channels.
  const outside = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'NODE_TEST_CONTEXT'));
  const r2 = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: Object.assign(outside, { GAP_ALARM_NO_FETCH: '1', GAP_ALARM_NOW: String(NOW) }, envFor({})) });
  assert.equal(r2.status, 1, r2.stderr);
  assert.match(fs.readFileSync(called, 'utf8'), /claude-msg/, 'control: the default pane channel was not reached outside the test runner');
});

/* A copy of the script in a throwaway repo, as a main checkout and as a linked worktree of it. */
function installCopies() {
  const { dir, g } = repoWith([['a', NOW]]);
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.copyFileSync(SCRIPT, path.join(dir, 'tools', 'gap-alarm.js'));
  const wt = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-wt-')), 'wt');
  g(['add', 'tools']); g(['commit', '-q', '-m', 'tools']);
  g(['worktree', 'add', '-q', wt]);
  return { main: path.join(dir, 'tools', 'gap-alarm.js'), worktree: path.join(wt, 'tools', 'gap-alarm.js') };
}

test('the LaunchAgent: hourly, a stable node path, escaped; installs from the main checkout into a sandbox, and refuses a linked worktree', { skip: SKIP_LAUNCHD_PLIST }, () => {
  const p = alarm.plist({ node: '/opt/node & co/bin/node', script: '/x/tools/gap-alarm.js', home: '/Users/somebody' });
  assert.match(p, /<key>Label<\/key><string>com\.kosmos\.gap-alarm<\/string>/);
  assert.match(p, /<string>\/opt\/node &amp; co\/bin\/node<\/string><string>\/x\/tools\/gap-alarm\.js<\/string>/, 'the node path was not escaped');
  assert.match(p, /<key>StartInterval<\/key><integer>3600<\/integer>/);
  assert.match(p, /\/Users\/somebody\/Library\/Logs\/kosmos\/gap-alarm\.log/);
  assert.doesNotMatch(alarm.plist(), /\/Cellar\//, 'the default node path is a Cellar path, which an upgrade deletes');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-plist-'));
  if (process.platform === 'darwin') {
    fs.writeFileSync(path.join(tmp, 'p.plist'), p);
    execFileSync('plutil', ['-lint', path.join(tmp, 'p.plist')], { stdio: 'ignore' });   // throws if not a valid plist
  }
  const copies = installCopies();
  const launch = path.join(tmp, 'LaunchAgents');
  const ok = spawnSync(process.execPath, [copies.main, '--install'], { encoding: 'utf8', env: Object.assign({}, process.env, { AGENT_WORKFORCE_LAUNCH: launch }) });
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(fs.existsSync(path.join(launch, 'com.kosmos.gap-alarm.plist')), 'the sandbox install wrote nothing');
  const launch2 = path.join(tmp, 'LaunchAgents2');
  const refused = spawnSync(process.execPath, [copies.worktree, '--install'], { encoding: 'utf8', env: Object.assign({}, process.env, { AGENT_WORKFORCE_LAUNCH: launch2 }) });
  assert.notEqual(refused.status, 0, 'an install from a linked worktree was not refused');
  assert.match(refused.stderr, /refusing to install from a linked worktree/);
  assert.equal(fs.existsSync(launch2), false, 'the refused install wrote a plist');
});

test('kosmos#10779: each run asks whether the watch for new Claude Code screens lives, only where that job is installed', { skip: SKIP_SHEBANG_POSTS }, () => {
  const s = stubs();
  const dir = path.dirname(s.state);
  const asked = path.join(dir, 'asked');
  const watch = path.join(dir, 'watch.js');
  fs.writeFileSync(watch, `require('fs').appendFileSync(${JSON.stringify(asked)}, process.argv.slice(2).join(' ') + ';'); console.log('the watch stopped'); process.exitCode = 1;`);
  const { dir: repo, shas } = repoWith([['a', NOW - 2 * H]]);
  const go = (args) => run(args, { KOSMOS_REPO_DIR: repo, GAP_ALARM_POINTERS: ptrs(shas.a, shas.a, NOW - H), GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin, GAP_ALARM_REDRAW: watch, AGENT_WORKFORCE_LAUNCH: dir });
  const none = go([]);
  assert.equal(fs.existsSync(asked), false, 'asked about a job nobody installed');
  fs.writeFileSync(path.join(dir, 'com.kosmos.claude-redraw.plist'), '');
  const r = go([]);
  assert.equal(fs.readFileSync(asked, 'utf8'), '--check-alive;');
  assert.match(r.err, /screen watch: the watch stopped/);
  assert.equal(r.code, none.code, 'its answer changed the gap alarm');
  go(['--check']);
  assert.equal(fs.readFileSync(asked, 'utf8'), '--check-alive;', '--check only prints');
});

/* Task 8 of Kosmos Self Improving: Windows trailing the Mac prod build. */

test('windows: one version behind inside a day is not an alarm; two versions is, and so is one past 24 h', () => {
  const v = (windows) => alarm.verdict({ main: { ahead: 0, oldestAt: null }, staging: { ahead: 0, builtAt: null }, windows, now: NOW });
  assert.deepEqual(v({ version: 'a', behind: 1, since: NOW - 24 * H, first: 'b' }).reasons, [], 'one version at exactly a day is not past the limit');
  assert.deepEqual(v({ version: 'a', behind: 1, since: NOW - 24 * H - 1, first: 'b' }).reasons, ['windows-behind']);
  assert.deepEqual(v({ version: 'a', behind: 2, since: NOW - H, first: 'b' }).reasons, ['windows-behind'], 'two versions behind did not alarm');
  assert.deepEqual(v({ version: 'a', behind: 1, since: null, first: null }).reasons, [], 'no cut time known is not hours behind');
  assert.deepEqual(v({ version: 'a', behind: 0, since: null, first: null }).reasons, []);
  const unknown = v({ unknown: true, why: 'x' });
  assert.deepEqual(unknown.reasons, [], 'a Windows could-not-tell became a reason');
  assert.equal(unknown.unknown, undefined, 'a Windows could-not-tell made the whole verdict could-not-tell');
  assert.deepEqual(v({ version: 'a', behind: 3, since: NOW - 41 * H, first: 'b' }).windows, { version: 'a', behind: 3, hours: 41, first: 'b', noManifest: 0, unread: 0 });
  assert.equal(v(null).windows, null, 'unmeasured Windows reported something');
});

test('windows: every message carries the Windows line, and the alarm names the Windows limits', () => {
  const base = { main: { ahead: 1, hours: 1 }, staging: { ahead: 0, hours: 0 }, stagingVersion: '0.8.82', prodVersion: '0.8.82' };
  const at = (windows, reasons = []) => Object.assign({}, base, { windows, reasons, alarm: reasons.length > 0 });
  const behind = at({ version: '0.8.79', behind: 3, hours: 41, first: '0.8.80' }, ['windows-behind']);
  const a = alarm.message('alarm', behind);
  assert.match(a, /^gap alarm \(kosmos#1050\): windows-behind\. /);
  assert.match(a, /Windows 0\.8\.79 is 3 versions behind prod 0\.8\.82 \(seen behind for 41 h, first lacking 0\.8\.80\)\./);
  assert.match(a, /Windows more than 1 version, or any for 24 h, behind prod, or unreadable for 24 h\./);
  assert.match(alarm.message('watching', at({ version: '0.8.82', behind: 0, hours: 0, first: null })), /Windows 0\.8\.82 is not behind prod\./);
  assert.match(alarm.message('alarm', at({ version: '0.8.80', behind: 2, hours: 0, first: null }, ['windows-behind'])), /2 versions behind prod 0\.8\.82 \(seen behind for 0 h\)\./, 'a line with no first-lacking version named one');
  assert.match(alarm.message('alarm', at({ version: '0.8.79', behind: 3, hours: 5, first: '0.8.81' }, ['windows-behind'])), /3 versions behind prod 0\.8\.82 \(seen behind for 5 h, first lacking 0\.8\.81\)\./);
  assert.match(alarm.message('alarm', at({ version: '0.8.79', behind: 1, hours: 30, first: '0.8.82', noManifest: 2 }, ['windows-behind'])), /1 version behind prod 0\.8\.82 \(seen behind for 30 h, first lacking 0\.8\.82\); 2 more versions on main between them have no Mac manifest \(never cut, or pruned\)\./, 'versions with no Mac manifest were not said');
  assert.match(alarm.message('alarm', at({ version: '0.8.79', behind: 3, hours: 5, first: '0.8.82', unread: 2 }, ['windows-behind'])), /\(seen behind for 5 h, first lacking 0\.8\.82\); 2 of the 3 could not be read and are counted as published\./, 'a count inflated by failed reads was not said');
  assert.doesNotMatch(alarm.message('alarm', at(null, ['main-hours'])), /Windows/, 'the limits named Windows when Windows was not measured');
  assert.equal(alarm.verdict({ main: { ahead: 0, oldestAt: null }, staging: { ahead: 0, builtAt: null }, windows: { version: 'a', behind: 2, since: NOW + 2 * H, first: 'b' }, now: NOW }).windows.hours, 0, 'a cut time ahead of now (clock skew) gave negative hours');
  assert.match(alarm.message('cleared', at({ version: '0.8.81', behind: 1, hours: 2, first: '0.8.82' })), /Windows 0\.8\.81 is 1 version behind prod 0\.8\.82 \(seen behind for 2 h, first lacking 0\.8\.82\)\./);
  assert.match(alarm.message('alarm', at({ unknown: true, why: 'latest-win.json answered 503' }, ['main-hours'])), /Windows: could not tell \(latest-win\.json answered 503\)\./);
  assert.doesNotMatch(alarm.message('watching', at(null)), /Windows \d|Windows:/, 'an unmeasured Windows printed a line');
});

/* A throwaway repo whose commits set package.json's version (null: change another line only). */
function repoWithVersions(steps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-ver-'));
  const g = (args, extra = {}) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: Object.assign({}, process.env, extra) }).trim();
  g(['init', '-q', '-b', 'main']);
  g(['config', 'user.email', 't@example.com']); g(['config', 'user.name', 't']); g(['config', 'commit.gpgsign', 'false']);
  let version = '0.0.0';
  let n = 0;
  const shas = {};
  for (const [name, v, at] of steps) {
    if (v) version = v;
    n += 1;
    fs.writeFileSync(path.join(dir, 'package.json'), '{\n  "name": "t",\n  "version": "' + version + '",\n  "description": "' + n + '",\n  "dependencies": {\n    "x": {\n      "version": "9.9.' + n + '"\n    }\n  }\n}\n');
    g(['add', 'package.json']);
    const date = '@' + at + ' +0000';
    g(['commit', '-q', '-m', name], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
    shas[name] = g(['rev-parse', 'HEAD']);
  }
  g(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  return { dir, shas };
}

test('windows: the version list is main\'s first-parent package.json history, each version once, nested versions ignored', async () => {
  const { dir } = repoWithVersions([['c1', '0.1.0', NOW - 9 * H], ['c2', null, NOW - 8 * H], ['c3', '0.1.1', NOW - 7 * H], ['c4', null, NOW - 6 * H], ['c5', '0.1.2', NOW - 5 * H], ['c6', '0.1.3', NOW - 4 * H]]);
  assert.deepEqual(alarm.versionList(dir), ['0.1.0', '0.1.1', '0.1.2', '0.1.3']);
  const built = { '0.1.1': null, '0.1.2': NOW - 5 * H };
  const lag = (w, p) => alarm.windowsLag({ repo: dir, winVersion: w, prodVersion: p, macBuilt: async (v) => built[v] ?? null });
  assert.deepEqual(await lag('0.1.0', '0.1.3'), { version: '0.1.0', behind: 2, first: '0.1.2', noManifest: 1, unread: 0 }, 'a version never published on the Mac was counted, or not skipped for the next cut time');
  assert.deepEqual(await lag('0.1.2', '0.1.3'), { version: '0.1.2', behind: 1, first: '0.1.3', noManifest: 0, unread: 0 }, 'prod was not counted');
  assert.deepEqual(await lag('0.1.3', '0.1.3'), { version: '0.1.3', behind: 0, first: null });
  assert.deepEqual(await lag('0.1.3', '0.1.2'), { version: '0.1.3', behind: 0, first: null }, 'Windows ahead of prod is not behind');
  const missing = await lag('0.0.9', '0.1.3');
  assert.equal(missing.unknown, true);
  assert.match(missing.why, /Windows 0\.0\.9 is not in main's version history/);
  const broken = await alarm.windowsLag({ repo: dir, winVersion: '0.1.0', prodVersion: '0.1.3', macBuilt: async (v) => { if (v === '0.1.2') throw new Error('manifest answered 500'); return built[v] ?? null; } });
  assert.deepEqual(broken, { version: '0.1.0', behind: 2, first: '0.1.2', noManifest: 1, unread: 1 }, 'a failed manifest read was not counted as published, or silenced the Windows reading');
  const reads = [];
  const many = repoWithVersions(Array.from({ length: 15 }, (_, i) => ['v' + i, '0.2.' + i, NOW - (20 - i) * H]));
  const capped = await alarm.windowsLag({ repo: many.dir, winVersion: '0.2.0', prodVersion: '0.2.14', macBuilt: async (v) => { reads.push(v); return null; } });
  assert.equal(reads.length, 10, 'more than 10 Mac manifests were read in one run');
  assert.equal(capped.noManifest, 10, 'the versions read as never cut were not counted for the message');
  assert.equal(capped.unread, 3, 'the versions past the read cap were not counted as unread');
  assert.equal(capped.behind, 3 + 1, 'the 3 versions past the read cap were not counted as published (plus prod)');
});

test('windows: through the pointers seam, a lagging Windows alarms, and no win key leaves Windows unmeasured', () => {
  const { dir, shas } = repoWithVersions([['prod0', '0.1.0', NOW - 90 * H], ['prod1', '0.1.1', NOW - 50 * H], ['prod', '0.1.2', NOW - 40 * H]]);
  const p = { prod: { version: '0.1.2', sha: shas.prod, builtAt: NOW - 40 * H }, staging: { version: '0.1.2', sha: shas.prod, builtAt: NOW - 40 * H } };
  // Seen behind 50 h ago (the clock itself is tested below).
  const state = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-st-')), 'state.json');
  fs.writeFileSync(state, JSON.stringify({ winBehind: { version: '0.1.0', at: NOW - 50 * H } }));
  const check = (extra) => JSON.parse(run(['--check'], { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: state, GAP_ALARM_POINTERS: JSON.stringify(Object.assign({}, p, extra)) }).out);
  const lag = check({ win: { version: '0.1.0' }, macBuilt: { '0.1.1': NOW - 50 * H } });
  assert.deepEqual(lag.reasons, ['windows-behind']);
  assert.deepEqual(lag.windows, { version: '0.1.0', behind: 2, hours: 50, first: '0.1.1', noManifest: 0, unread: 0 });
  assert.equal(check({}).windows, null, 'Windows was measured with no win key in the seam');
});

test('windows: read from the served latest-win.json and the Mac manifest; a Windows 404 leaves the Mac verdict standing', async () => {
  const { dir, shas } = repoWithVersions([['prod', '0.1.0', NOW - 90 * H], ['m1', '0.1.1', NOW - 50 * H], ['staging', '0.1.2', NOW - 5 * H]]);
  const built = (at) => ({ at: new Date(at * 1000).toISOString() });
  const files = {
    '/latest.json': { version: '0.1.2', manifest: 'kosmos-0.1.2-arm64.manifest.json' },
    '/latest-staging.json': { version: '0.1.2', manifest: 'kosmos-0.1.2-arm64.manifest.json' },
    '/kosmos-0.1.2-arm64.manifest.json': { app: { commit: shas.staging }, built: built(NOW - 5 * H) },
    '/kosmos-0.1.1-arm64.manifest.json': { app: { commit: shas.m1 }, built: built(NOW - 30 * H) },
    '/latest-win.json': { version: '0.1.0', artifact: 'kosmos-win-x64.zip' },
  };
  const seenState = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-st-')), 'state.json');
  fs.writeFileSync(seenState, JSON.stringify({ winBehind: { version: '0.1.0', at: NOW - 30 * H } }));
  const server = http.createServer((req, res) => {
    const body = files[req.url];
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
    res.end(body ? JSON.stringify(body) : '{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // Asynchronously, as the served-pointers test above: a spawnSync would block this server.
  const check = () => new Promise((resolve) => {
    const c = spawn(process.execPath, [SCRIPT, '--check'], { env: Object.assign({}, process.env, {
      GAP_ALARM_NO_FETCH: '1', GAP_ALARM_NOW: String(NOW), KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: seenState,
      KOSMOS_DIST_BASE: 'http://127.0.0.1:' + server.address().port,
    }) });
    let out = ''; c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => resolve(JSON.parse(out)));
  });
  try {
    const v = await check();
    assert.equal(v.unknown, undefined, 'the served pointers could not be read: ' + JSON.stringify(v));
    assert.deepEqual(v.windows, { version: '0.1.0', behind: 2, hours: 30, first: '0.1.1', noManifest: 0, unread: 0 }, 'Windows was not measured from the served files');
    assert.deepEqual(v.reasons, ['windows-behind']);
    delete files['/kosmos-0.1.1-arm64.manifest.json'];
    assert.deepEqual((await check()).windows, { version: '0.1.0', behind: 1, hours: 30, first: '0.1.2', noManifest: 1, unread: 0 }, 'a version never published on the Mac was counted as one behind');
    files['/kosmos-0.1.1-arm64.manifest.json'] = { app: { commit: shas.m1 } };
    assert.deepEqual((await check()).windows, { version: '0.1.0', behind: 2, hours: 30, first: '0.1.1', noManifest: 0, unread: 1 }, 'a Mac manifest with no built.at was read as never published');
    delete files['/latest-win.json'];
    const gone = await check();
    assert.equal(gone.unknown, undefined, 'a Windows 404 made the whole run could-not-tell');
    assert.deepEqual(gone.reasons, [], 'a Windows 404 became a reason');
    assert.deepEqual(gone.windows, { unknown: true, why: 'latest-win.json answered 404' });
  } finally { server.close(); }
});

test('windows: a Windows read that keeps failing becomes windows-unknown after a day, posts, and clears when it reads again', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWithVersions([['prod', '0.1.0', NOW - 90 * H]]);
  const s = stubs();
  const p = (win) => JSON.stringify({ prod: { version: '0.1.0', sha: shas.prod, builtAt: NOW - 90 * H }, staging: { version: '0.1.0', sha: shas.prod, builtAt: NOW - 90 * H }, win });
  const base = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin, GAP_ALARM_TO: 'test-pane:0.0', TMUX: '' };
  const at = (t, win) => run([], Object.assign({}, base, { GAP_ALARM_NOW: String(t), GAP_ALARM_POINTERS: p(win) }));
  const first = at(NOW, { why: 'latest-win.json answered 404' });
  assert.equal(first.code, 0, 'a Windows read failing for an hour was an alarm: ' + first.out + first.err);
  assert.equal(s.gh.read(), '', 'a Windows read failing for an hour posted');
  assert.equal(JSON.parse(fs.readFileSync(s.state, 'utf8')).winUnknownSince, NOW, 'when the Windows read began to fail was not kept');
  assert.equal(at(NOW + 24 * H, { why: 'latest-win.json answered 404' }).code, 0, 'exactly a day of failed Windows reads was past the limit');
  const late = at(NOW + 24 * H + 1, { why: 'latest-win.json answered 404' });
  assert.equal(late.code, 1, 'a Windows read failing for over a day did not alarm');
  assert.match(s.gh.read(), /windows-unknown\. .*Windows: could not tell \(latest-win\.json answered 404\)\./, 'the card did not say the Windows read has failed');
  assert.match(s.msg.read(), /windows-unknown/, 'the pane was not told');
  const back = at(NOW + 25 * H, { version: '0.1.0' });
  assert.equal(back.code, 0);
  assert.match(s.gh.read(), /back under the limits\. .*Windows 0\.1\.0 is not behind prod\./, 'the clear after windows-unknown was not posted');
  assert.equal(JSON.parse(fs.readFileSync(s.state, 'utf8')).winUnknownSince, null, 'a Windows read that worked did not reset the failure clock');
});

test('windows (post-cap NIT): a state file that can be read but not saved keeps a lag already on record, and the post says only new lags lose their clock', { skip: SKIP_SHEBANG_POSTS || (process.getuid && process.getuid() === 0) }, () => {
  const { dir, shas } = repoWithVersions([['old', '0.1.0', NOW - 90 * H], ['prod', '0.1.1', NOW - 60 * H]]);
  const s = stubs();
  const ro = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-ro-'));
  const state = path.join(ro, 'state.json');
  fs.writeFileSync(state, JSON.stringify({ winBehind: { version: '0.1.0', at: NOW - 48 * H } }));
  fs.chmodSync(ro, 0o555);
  try {
    const p = JSON.stringify({ prod: { version: '0.1.1', sha: shas.prod, builtAt: NOW - 60 * H }, staging: { version: '0.1.1', sha: shas.prod, builtAt: NOW - 60 * H }, win: { version: '0.1.0' } });
    // In the first hour of the UTC day, when a no-state run may post.
    const day = NOW - (NOW % 86400) + 86400 + 600;
    const r = run([], { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin, GAP_ALARM_TO: 'test-pane:0.0', TMUX: '', GAP_ALARM_NOW: String(day), GAP_ALARM_POINTERS: p });
    assert.equal(r.code, 1, 'a one-version lag on record for over a day did not alarm with an unsavable state: ' + r.out + r.err);
    const post = s.gh.read();
    assert.match(post, /windows-behind/, 'the lag on record lost its clock');
    assert.match(post, /cannot keep its state/, 'the post did not name the state problem');
    assert.match(post, /a Windows lag not already on record alarms only when more than 1 version behind/, 'the note still claims every lag loses its clock');
    assert.equal(JSON.parse(fs.readFileSync(state, 'utf8')).winBehind.at, NOW - 48 * H, 'the read-only state file changed');
  } finally { fs.chmodSync(ro, 0o755); }
});

test('windows (review 7): hours wait for when the alarm first saw Windows behind, so a build that soaked in staging does not alarm on promote', { skip: SKIP_SHEBANG_POSTS }, () => {
  const { dir, shas } = repoWithVersions([['old', '0.1.0', NOW - 90 * H], ['prod', '0.1.1', NOW - 30 * H]]);
  const s = stubs();
  // 0.1.1 was cut 30 h ago, soaked in staging, and has just reached prod; Windows is still on 0.1.0.
  const p = JSON.stringify({ prod: { version: '0.1.1', sha: shas.prod, builtAt: NOW - 30 * H }, staging: { version: '0.1.1', sha: shas.prod, builtAt: NOW - 30 * H }, win: { version: '0.1.0' } });
  const base = { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: s.state, GAP_ALARM_MSG_CMD: s.msg.bin, GAP_ALARM_GH_CMD: s.gh.bin, GAP_ALARM_TO: 'test-pane:0.0', TMUX: '', GAP_ALARM_POINTERS: p };
  const at = (t) => run([], Object.assign({}, base, { GAP_ALARM_NOW: String(t) }));
  const first = at(NOW);
  assert.equal(first.code, 0, 'one version behind, first seen now, alarmed on the staging cut time: ' + first.out);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.state, 'utf8')).winBehind, { version: '0.1.0', at: NOW }, 'when Windows was first seen behind was not kept');
  const check = JSON.parse(run(['--check'], Object.assign({}, base, { GAP_ALARM_NOW: String(NOW + 10 * H) })).out);
  assert.equal(check.windows.hours, 10, 'the hours did not run from when Windows was first seen behind');
  assert.equal(at(NOW + 24 * H).code, 0, 'exactly a day since first seen was past the limit');
  assert.equal(at(NOW + 24 * H + 1).code, 1, 'a day past first seen did not alarm');
  assert.match(s.gh.read(), /windows-behind\. .*Windows 0\.1\.0 is 1 version behind prod 0\.1\.1 \(seen behind for 24 h, first lacking 0\.1\.1\)\./);
});

test('windows (review 8): a Windows build that moves forward while still behind keeps the clock; catching up restarts it', () => {
  const { dir, shas } = repoWithVersions([['a', '0.1.0', NOW - 90 * H], ['b', '0.1.1', NOW - 80 * H], ['prod', '0.1.2', NOW - 70 * H]]);
  const state = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gapalarm-st-')), 'state.json');
  fs.writeFileSync(state, JSON.stringify({ winBehind: { version: '0.1.0', at: NOW - 30 * H } }));
  // The build Windows now lacks (0.1.2) was cut 5 h ago, after Windows was first seen behind 30 h ago.
  const p = (w) => JSON.stringify({ prod: { version: '0.1.2', sha: shas.prod, builtAt: NOW - 5 * H }, staging: { version: '0.1.2', sha: shas.prod, builtAt: NOW - 5 * H }, win: { version: w }, macBuilt: { '0.1.1': NOW - 10 * H } });
  const check = (w) => JSON.parse(run(['--check'], { KOSMOS_REPO_DIR: dir, GAP_ALARM_STATE: state, GAP_ALARM_POINTERS: p(w) }).out);
  const moved = check('0.1.1');
  assert.equal(moved.windows.hours, 30, 'Windows moving forward while still behind restarted the clock');
  assert.deepEqual(moved.reasons, ['windows-behind'], 'a one-version lag that ratcheted for 30 h did not alarm');
  assert.equal(check('0.1.2').winBehind, null, 'Windows level with prod kept a behind clock');
});
