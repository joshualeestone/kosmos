'use strict';

/**
 * After 0.2.99 comes 0.3.0, and the release script refuses anything else.
 *
 * 🔑 Josh, 2026-08-22: "since we are getting close, when we get to 0.2.99 then
 * lets roll to 0.3.00". A rule in a card depends on whoever is awake at 0.2.99
 * having read it, and at the current rate that is three weeks and several
 * people from now. The version is a bare argument to the script, so nothing
 * else stops `0.2.100` being typed at the one moment nobody is thinking about
 * it, and by then it is published and polled by every install.
 *
 * 🛑 EVERY RUN HERE IS AGAINST A COPY, AND THE FIRST VERSION OF THIS FILE WAS
 * NOT. It spawned `tools/release.sh` out of the repo the tests live in, and
 * `release.sh` derives its repo from its own path — so during `yarn release
 * 0.2.80`, step 3 ran the suite, this file ran the real release script with the
 * version in its argument, and that run bumped package.json, committed
 * "v0279 -- version" and PUSHED it, on top of the 0.2.80 bump made ninety
 * seconds earlier. The outer build then stamped the wrong version and the
 * release refused itself.
 *
 * ⚠️ THE LESSON IS NOT "BE CAREFUL WITH THE ARGUMENT". A test that invokes a
 * tool which acts on the tree it lives in has no safe argument: the guard has
 * to be that the tool cannot see that tree at all. So the script is copied into
 * a temp directory with a package.json beside it, which is everything the gate
 * reads, and HOME and KOSMOS_SITE point there too — so the first thing the
 * script needs after the gate, a site checkout, is not there and it stops dead.
 * Before any bump, commit, push, build or deploy, and before it can even reach
 * the operator''s real repository or their real site.
 *
 * ⚠️ AND EVERY CASE ASSERTS THE COPY WAS NOT MODIFIED, because "it exited early"
 * is a claim about behaviour and the file is the evidence.
 */

require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// kosmos#8378: the tests below that need something Windows does not have skip there, each saying what.
const { skipOnWin32 } = require('./test-support/skip-on-win32');
const SKIP_MAC_RELEASE_CUT = skipOnWin32('it runs the Mac release cut (tools/release.sh), which hands POSIX paths from Git Bash to native node, so node reads them as other Windows paths; the release cut only runs on a Mac');

/* #3647: step 1c also checks the Developer ID Installer identity (`security
   find-identity -v`) and the notary key (`secrets-map.sh path`). The sandbox has
   neither (an empty HOME; CI's Linux has no `security`), so the arms that must reach
   step 2 get two stand-ins, as KOSMOS_CODESIGN_BIN gets `true` below. They are
   scripts rather than builtins because each must PRINT something: the identity name
   and the path of a real file. The checks have their own tests in
   tools/test-cut-sign-preflight.sh. */
const SIGN_STUBS = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-signstubs-'));
const SANDBOX_INSTALLER_ID = 'Developer ID Installer: kosmos release-gate sandbox';
fs.writeFileSync(path.join(SIGN_STUBS, 'notary.p8'), 'not a key\n');
test.after(() => fs.rmSync(SIGN_STUBS, { recursive: true, force: true }));
fs.writeFileSync(path.join(SIGN_STUBS, 'security'),
  `#!/bin/sh\nprintf '  1) 0000000000 "%s"\\n' '${SANDBOX_INSTALLER_ID}'\n`, { mode: 0o755 });
fs.writeFileSync(path.join(SIGN_STUBS, 'secrets-map'),
  `#!/bin/sh\nprintf '%s\\n' '${path.join(SIGN_STUBS, 'notary.p8')}'\n`, { mode: 0o755 });

/* #3884: step 1d refuses a prebuilt Plus connector that kosmos-relay main has moved past.
   The sandbox has neither, so the arms that must reach step 2 get a REAL, current fixture
   rather than a skipped check: a tiny relay (bare origin plus a clone) and a connector whose
   .commit sidecar names the clone's HEAD. The check itself runs; it just finds nothing stale.
   Its own arms are in tools/test-connector-currency-3884.sh. */
const RELAY_FX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-relay-'));
test.after(() => fs.rmSync(RELAY_FX, { recursive: true, force: true }));
const gitfx = (...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`relay fixture: git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
};
const RELAY_REPO = path.join(RELAY_FX, 'relay');
gitfx('init', '-q', '--bare', '-b', 'main', path.join(RELAY_FX, 'origin.git'));
gitfx('init', '-q', '-b', 'main', RELAY_REPO);
fs.mkdirSync(path.join(RELAY_REPO, 'crates', 'tunnel'), { recursive: true });
fs.writeFileSync(path.join(RELAY_REPO, 'crates', 'tunnel', 'lib.rs'), '// fixture\n');
// #6628: step 1d refuses a relay main with no copy of the connector's build script, as the real relay has one.
fs.mkdirSync(path.join(RELAY_REPO, 'tools'), { recursive: true });
fs.writeFileSync(path.join(RELAY_REPO, 'tools', 'build-tunnel-release.sh'), '# fixture\n');
gitfx('-C', RELAY_REPO, 'add', '-A');
gitfx('-C', RELAY_REPO, 'commit', '-q', '-m', 'fixture');
gitfx('-C', RELAY_REPO, 'remote', 'add', 'origin', path.join(RELAY_FX, 'origin.git'));
gitfx('-C', RELAY_REPO, 'push', '-q', 'origin', 'main');
const TUNNEL_BIN = path.join(RELAY_FX, 'kosmos-tunnel');
fs.writeFileSync(TUNNEL_BIN, 'MACHO-STAND-IN\n', { mode: 0o755 });
fs.writeFileSync(`${TUNNEL_BIN}.commit`, `${gitfx('-C', RELAY_REPO, 'rev-parse', 'HEAD')}\n`);
fs.writeFileSync(`${TUNNEL_BIN}.sha256`,
  `${require('node:crypto').createHash('sha256').update(fs.readFileSync(TUNNEL_BIN)).digest('hex')}\n`);
/* #5037: step 1d2 reads tools/coordinator-floor and refuses a cut it cannot read. The arms that must reach step 2
   get a REAL floor for this fixture: one relay commit NEWER than the connector that touches no connector input (so
   step 1d still finds the connector current). The connector is a strict ancestor of that line, so 1d2 passes through
   its real "older than every floor line" path and never asks a coordinator over the network. Its own arms are in
   tools/test-coordinator-floor-5037.sh. */
fs.writeFileSync(path.join(RELAY_REPO, 'README.md'), 'fixture: a coordinator-first change, newer than the connector\n');
gitfx('-C', RELAY_REPO, 'add', '-A');
gitfx('-C', RELAY_REPO, 'commit', '-q', '-m', 'fixture: coordinator-first');
gitfx('-C', RELAY_REPO, 'push', '-q', 'origin', 'main');
const FLOOR_FX = gitfx('-C', RELAY_REPO, 'rev-parse', 'HEAD');

const REAL = path.join(__dirname, 'tools', 'release.sh');

/**
 * A disposable repo-shaped directory holding only what the gate reads.
 *
 * `release.sh` resolves its repo as `dirname($0)/..`, so a copy at
 * `<tmp>/tools/release.sh` sees `<tmp>` and nothing of ours.
 */
function sandbox(version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gate-'));
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.copyFileSync(REAL, path.join(dir, 'tools', 'release.sh'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'sandbox', version }, null, 2));
  return dir;
}

/* #4075: the sandbox never inherits KOSMOS_ALLOW_VERSION_JUMP. A cut that sets it runs this file at step 3, and
   an inherited override would turn every refusal below into a pass and refuse the cut itself. */
function sandboxEnv(dir, extra) {
  const env = { ...process.env, HOME: dir, KOSMOS_SITE: path.join(dir, 'nowhere') };
  delete env.KOSMOS_ALLOW_VERSION_JUMP;
  /* 0.7.25 cut, 2026-10-06: a staging cut runs this file at step 3 with KOSMOS_CUT_CHANNEL=staging exported, and
     the sandbox inherited it, so step 1f (#5032, the site's /setup-staging headers) ran against a sandbox site with no
     origin and refused. An arm that wants a channel passes it in `extra`. */
  delete env.KOSMOS_CUT_CHANNEL;
  /* 0.7.71 cut, 2026-10-27: the same for KOSMOS_CUT_LINUX=1 (kosmos#7281), which sent every arm meant to get past the
     guards to step 1d-linux's refusal. release.sh unsets it before its suite too; this keeps the file safe run by hand. */
  delete env.KOSMOS_CUT_LINUX;
  /* #5934: step 1c refuses a cut while KOSMOS_TEST_PART (anything but all) or KOSMOS_TEST_PART_LOCAL is set, and CI
     exports KOSMOS_TEST_PART (and KOSMOS_SHELL_SHARD) for its own part, so every arm meant to get past 1c would stop there. */
  delete env.KOSMOS_TEST_PART;
  delete env.KOSMOS_TEST_PART_LOCAL;
  delete env.KOSMOS_SHELL_SHARD;
  delete env.KOSMOS_SHELL_PLATFORM;   // #6791
  /* #6149: release.sh refuses the setup floor's test knob outright; these sandbox arms stop before step 1a-floor, so this
     is hygiene here (run_git, whose arms do reach it, strips it too). */
  delete env.KOSMOS_SETUP_FLOOR_TEST;
  delete env.KOSMOS_SETUP_FLOOR_LOWER;
  return { ...env, ...(extra || {}) };
}

function run(dir, version) {
  const before = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  /* ⚠️ HOME and the site path are pointed at the sandbox too. The script reads
     `KOSMOS_SITE` and falls back to `$HOME/work/chaoskosmos-site`; a run that
     got further than expected must not find the operator's real site checkout
     sitting where it looks. */
  const r = spawnSync('bash', [path.join(dir, 'tools', 'release.sh'), version], {
    encoding: 'utf8',
    cwd: dir,
    env: sandboxEnv(dir),
  });
  const after = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  return { said: (r.stdout || '') + (r.stderr || ''), status: r.status, touched: before !== after };
}

test('a version past the end of the 0.2 line is refused', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.2.78');
  const r = run(dir, '0.2.100');
  assert.equal(r.status, 1);
  assert.match(r.said, /past the end of the 0\.2 line/);
  assert.equal(r.touched, false, 'it edited the version before refusing it');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('standing at 0.2.99, anything but 0.3.0 is refused', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* The arm that matters, and it is exercised rather than read: the sandbox is
     what makes standing at 0.2.99 free. */
  const dir = sandbox('0.2.99');
  const r = run(dir, '0.2.100');
  assert.equal(r.status, 1);
  assert.match(r.said, /last of the 0\.2 line/);
  assert.match(r.said, /0\.3\.0/, 'the refusal does not name the version it wants');
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('standing at 0.2.99, 0.3.0 gets through', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* 🔑 THE POSITIVE CONTROL, and without it every test above passes on a script
     that refuses everything. "Through" means it reached the first thing the
     script needs and stopped there, on a site checkout the sandbox does not
     have — which is one line further than the gate and still before anything
     is read, written or fetched. */
  const dir = sandbox('0.2.99');
  const r = run(dir, '0.3.0');
  assert.ok(!/line/.test(r.said.split('\n')[0] || ''), 'the gate refused the successor it names');
  assert.match(r.said, /no site checkout at/);
  assert.equal(r.touched, false, 'it got far enough to edit the version, which this must never do');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('standing at 0.2.99, the string Josh actually said is refused too', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /**
   * 🛑 "0.3.00" IS THE LIKELIEST THING TO BE TYPED, because it is the string in
   * his instruction: "when we get to 0.2.99 then lets roll to 0.3.00". The gate
   * wants "0.3.0" and the test above only proves it refuses 0.2.100, which
   * nobody was ever going to type at this point.
   *
   * 🔑 AND REFUSING IT IS CORRECT RATHER THAN PEDANTIC. `engine/update.js`
   * parses a version into three NUMBERS, so "0.3.00" and "0.3.0" are the same
   * version to every install: neither is newer than the other. Publishing one
   * and then the other would be an update that no machine ever sees, which is
   * the silent-no-update failure this project has already shipped once. One
   * spelling per version is what keeps `newer` a total order.
   */
  const dir = sandbox('0.2.99');
  const r = run(dir, '0.3.00');
  assert.equal(r.status, 1, 'a second spelling of 0.3.0 was allowed to publish');
  assert.match(r.said, /0\.3\.0/, 'the refusal does not name the version it wants');
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an ordinary next version is not refused', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.2.78');
  const r = run(dir, '0.2.79');
  assert.ok(!/end of the 0\.2 line|last of the 0\.2 line/.test(r.said), r.said.slice(0, 200));
  assert.match(r.said, /no site checkout at/);
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('it refuses rather than correcting', () => {
  /* ⚠️ Silently shipping 0.3.0 when somebody asked for 0.2.100 is a release
     nobody named, and the entry they already wrote on the versions page is
     stamped with what they typed. */
  const s = fs.readFileSync(REAL, 'utf8');
  assert.ok(!/V="0\.3\.0"/.test(s), 'the gate rewrites the version instead of refusing it');
});

/**
 * From the 0.6 line on, the patch is two digits (#1352).
 *
 * 🔑 Josh, 2026-08-28: he did not want 0.5.100 and up, he wanted "0.6.00 and
 * then 0.6.01". Same argument as the 0.2 guard above, and it is his own: a rule
 * that lives in a message depends on whoever is awake having read it.
 *
 * ⚠️ THE TEST ABOVE ASSERTS THE OPPOSITE FOR THE 0.2 LINE AND BOTH ARE RIGHT.
 * "0.3.00" is refused there because it is a SECOND SPELLING of 0.3.0, and
 * engine/update.js compares three numbers, so publishing both is an update no
 * machine ever sees. Josh's scheme is safe for exactly that reason: from 0.6 on
 * the padded form is the ONLY form. The rule was never "do not pad", it is "one
 * spelling per line".
 */

test('on the 0.6 line an unpadded patch is refused, and the refusal spells it', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.6.00');
  const r = run(dir, '0.6.1');
  assert.equal(r.status, 1, '0.6.1 was allowed to publish alongside 0.6.01');
  assert.match(r.said, /0\.6\.01/, 'the refusal does not name the spelling it wants');
  assert.equal(r.touched, false, 'it edited the version before refusing it');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('on the 0.6 line the padded successor gets through', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* 🔑 THE POSITIVE CONTROL. Without it every case here passes on a script that
     refuses everything, which is the failure mode this file already survived
     once: sourcing a lib above the gate turned both positive controls red while
     every refusal stayed green, and the gate merely looked stricter. */
  const dir = sandbox('0.6.00');
  const r = run(dir, '0.6.01');
  assert.match(r.said, /no site checkout at/, r.said.slice(0, 300));
  assert.equal(r.touched, false, 'it got far enough to edit the version, which this must never do');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a three-digit patch on the 0.6 line is refused, naming the next line', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.6.98');
  const r = run(dir, '0.6.100');
  assert.equal(r.status, 1);
  assert.match(r.said, /past the end of the 0\.6 line/);
  assert.match(r.said, /0\.7\.00/, 'the refusal does not name the successor');
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('standing at 0.6.99, staying on the line is refused', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.6.99');
  const r = run(dir, '0.6.05');
  assert.equal(r.status, 1);
  assert.match(r.said, /last of the 0\.6 line/);
  assert.match(r.said, /0\.7\.00/);
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('standing at 0.6.99, a RE-CUT of 0.6.99 gets through (a cut that aborted after its bump)', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* 2026-09-26: the 0.6.99 cut aborted at step 3 after step 2 had bumped main to 0.6.99, and the
     retry was refused here as "staying on the line". A re-cut of the same version is the same
     release, so it must pass this guard (and reach the next thing the script needs). */
  const dir = sandbox('0.6.99');
  const r = run(dir, '0.6.99');
  assert.doesNotMatch(r.said, /last of the 0\.6 line/, 'a re-cut of the bumped version was refused as staying on the line');
  // Reaching the site check is what proves the version guard let it through.
  assert.match(r.said, /no site checkout at/, r.said.slice(0, 300));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('standing at 0.6.99, 0.7.00 gets through', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.6.99');
  const r = run(dir, '0.7.00');
  assert.match(r.said, /no site checkout at/, r.said.slice(0, 300));
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('#4046: standing at 0.6.99, 0.7.01 gets through (each platform takes the next free number)', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* Baron's ruling on #4046: Windows took 0.7.00, so the Mac opens the 0.7 line at 0.7.01. Measured
     on the card; pinned here so the guard's comment and its code cannot drift apart again. */
  const dir = sandbox('0.6.99');
  const r = run(dir, '0.7.01');
  assert.match(r.said, /no site checkout at/, r.said.slice(0, 300));
  assert.ok(!/last of the 0\.6 line|past the end/.test(r.said), r.said.slice(0, 300));
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('standing at 0.6.99, the unpadded 0.7.0 is refused', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* 🛑 The likeliest thing to be typed, because it is the ordinary spelling
     everywhere else in software, and it is the exact failure the padded scheme
     exists to prevent: 0.7.0 and 0.7.00 are the same version to every install. */
  const dir = sandbox('0.6.99');
  const r = run(dir, '0.7.0');
  assert.equal(r.status, 1, 'a second spelling of 0.7.00 was allowed to publish');
  assert.match(r.said, /0\.7\.00/);
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the 0.5 line keeps its own spelling and is not refused retroactively', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* ⚠️ 0.5.100, 0.5.101 and 0.5.102 are published. A guard that refused the
     line they are on would be rewriting history rather than shaping the next
     cut, and the first person to hit it would have no idea why. */
  const dir = sandbox('0.5.101');
  const r = run(dir, '0.5.102');
  assert.ok(!/two digits|past the end|last of the/.test(r.said), r.said.slice(0, 300));
  assert.match(r.said, /no site checkout at/);
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

/* #4075: a cut moves FORWARD, and by at most one line. Found by the #4046 review: standing at 0.6.99 the
   script let 0.8.00 (a whole line skipped) and 0.5.50 (backwards) through to the site check. A typo such as
   0.5.01 for 0.7.01 is exactly the slip a guard exists for. Each refusal is paired with a control that the
   neighbouring version, the one a person meant, still gets through. */
function runEnv(dir, version, extra) {
  const before = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  const r = spawnSync('bash', [path.join(dir, 'tools', 'release.sh'), version], {
    encoding: 'utf8', cwd: dir, env: sandboxEnv(dir, extra),
  });
  return { said: (r.stdout || '') + (r.stderr || ''), status: r.status, touched: before !== fs.readFileSync(path.join(dir, 'package.json'), 'utf8') };
}
for (const [from, to, re] of [
  ['0.6.50', '0.5.50', /older than 0\.6\.50[^\n]*only moves forward/],
  ['0.6.99', '0.5.50', /older than 0\.6\.99/],
  ['0.7.01', '0.6.50', /older than 0\.7\.01/],
  ['0.6.50', '0.6.49', /older than 0\.6\.50/],
  ['0.6.50', '0.8.00', /skips a line[^\n]*next line is 0\.7, not 0\.8/],
  ['0.6.99', '0.8.00', /last of the 0\.6 line|skips a line/],
  ['0.6.50', '1.0.00', /changes the major version from 0\.6\.50/],
  ['0.6.50', '0.07.00', /not three numbers in this repo's spelling/],
  ['0.6.50', '0.06.51', /not three numbers in this repo's spelling/],
  ['0.6.50', '00.6.51', /not three numbers in this repo's spelling/],
]) {
  test(`#4075: standing at ${from}, ${to} is refused`, { skip: SKIP_MAC_RELEASE_CUT }, () => {
    const dir = sandbox(from);
    const r = run(dir, to);
    assert.equal(r.status, 1, r.said.slice(0, 300));
    assert.match(r.said, re);
    assert.equal(r.touched, false, 'it edited the version before refusing it');
    fs.rmSync(dir, { recursive: true, force: true });
  });
}
for (const [from, to, why] of [
  ['0.6.50', '0.6.51', 'the next patch'],
  ['0.6.50', '0.6.55', 'a skipped patch within the line (an aborted cut can burn one)'],
  ['0.6.50', '0.6.50', 'a re-cut of the same version'],
  ['0.6.50', '0.7.00', 'the next line'],
  ['0.5.102', '0.6.00', 'the move from the 0.5 line to the padded 0.6 line'],
  ['0.2.99', '0.3.0', 'the 0.2 line ending'],
]) {
  test(`#4075 CONTROL: standing at ${from}, ${to} gets through (${why})`, { skip: SKIP_MAC_RELEASE_CUT }, () => {
    const dir = sandbox(from);
    const r = run(dir, to);
    assert.ok(!/older than|skips a line|major version|not three numbers/.test(r.said), r.said.slice(0, 300));
    assert.match(r.said, /no site checkout at/);
    assert.equal(r.touched, false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
}
test('#4075: KOSMOS_ALLOW_VERSION_JUMP=1 lets a deliberate jump through, and only the value 1 does', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.6.50');
  const off = runEnv(dir, '1.0.00', { KOSMOS_ALLOW_VERSION_JUMP: '' });
  const truthy = runEnv(dir, '1.0.00', { KOSMOS_ALLOW_VERSION_JUMP: 'true' });
  assert.equal(truthy.status, 1, 'a value other than 1 let the jump through');
  const on = runEnv(dir, '1.0.00', { KOSMOS_ALLOW_VERSION_JUMP: '1' });
  assert.equal(off.status, 1, 'CONTROL: without the variable the jump is refused');
  assert.match(on.said, /no site checkout at/, on.said.slice(0, 300));
  assert.ok(!/major version/.test(on.said));
  assert.equal(on.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('#4075: the refusals hold when the override is exported to this test run (a cut that set it runs this file)', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const keep = process.env.KOSMOS_ALLOW_VERSION_JUMP;
  process.env.KOSMOS_ALLOW_VERSION_JUMP = '1';
  try {
    const dir = sandbox('0.6.50');
    const r = run(dir, '0.5.50');
    assert.equal(r.status, 1, r.said.slice(0, 300));
    assert.match(r.said, /older than 0\.6\.50/);
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    if (keep === undefined) delete process.env.KOSMOS_ALLOW_VERSION_JUMP; else process.env.KOSMOS_ALLOW_VERSION_JUMP = keep;
  }
});
test('#4075: the override does not waive "three numbers", and an option-shaped version is refused', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  for (const [v, env] of [['0.5.1a', { KOSMOS_ALLOW_VERSION_JUMP: '1' }], ['--version', {}], ['-p', {}], ['--', {}]]) {
    const dir = sandbox('0.5.101');
    const r = runEnv(dir, v, env);
    assert.equal(r.status, 1, v + ': ' + r.said.slice(0, 200));
    assert.match(r.said, /not three numbers/, v + ': ' + r.said.slice(0, 200));
    assert.equal(r.touched, false);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('#4075: a checkout whose own version is not three numbers refuses (fails closed), unless overridden', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('0.6.50-rc1');
  const r = run(dir, '0.6.51');
  const o = runEnv(dir, '0.6.51', { KOSMOS_ALLOW_VERSION_JUMP: '1' });
  assert.equal(r.status, 1, r.said.slice(0, 300));
  assert.match(r.said, /this checkout is at "0\.6\.50-rc1", which is not three numbers/);
  const z = sandbox('0.08.50');   // a leading-zero minor in package.json fails closed too (no octal arithmetic reached)
  const rz = run(z, '0.10.00');
  assert.equal(rz.status, 1, rz.said.slice(0, 300));
  assert.doesNotMatch(rz.said, /value too great for base|no site checkout at/);
  fs.rmSync(z, { recursive: true, force: true });
  assert.match(o.said, /no site checkout at/, 'CONTROL: the override lets it through: ' + o.said.slice(0, 200));
  fs.rmSync(dir, { recursive: true, force: true });
});
test('#4075: the skip message names the real major', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const dir = sandbox('1.0.50');
  const r = run(dir, '1.3.00');
  assert.equal(r.status, 1);
  assert.match(r.said, /next line is 1\.1, not 1\.3/, r.said.slice(0, 300));
  fs.rmSync(dir, { recursive: true, force: true });
});
test('#4075: a version that is not three numbers is refused, not compared', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  // On the 0.5 line: from 0.6 on, the spelling guard above answers first ("past the end of the line").
  const dir = sandbox('0.5.101');
  const r = run(dir, '0.5.1a');
  assert.equal(r.status, 1);
  assert.match(r.said, /not three numbers/);
  assert.equal(r.touched, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A failed bump push is safe for one cut and unsafe for two (#1335).
 *
 * 🔑 The check is on the DIVERGENCE, not on the push. A failed push is only
 * dangerous because of the state it leaves behind, and that state is directly
 * observable, so it cannot go stale the way a remembered incident does.
 *
 * 🛑 THESE NEED A REAL GIT REPO WITH A REMOTE, which the `sandbox()` helper
 * above deliberately does not build. In that sandbox `git status` errors and
 * prints nothing, so the dirty check passes by accident; an ancestry check
 * would REFUSE there instead, which is why the guard is written to skip when
 * `origin/main` does not resolve. That skip is a real behaviour and the third
 * arm below pins it.
 *
 * ⚠️ They also need a SITE directory, because the site check runs earlier than
 * the guard. Without one every arm would stop at "no site checkout" and pass
 * for the wrong reason, which is the failure this file already survived once.
 */
/* ⚠️ THIS IS ONE OF THREE INDEPENDENT PRODUCERS OF THE rel-d FORMAT, against a
   single parser. The others are `stamp_at` in tools/test-versions-entry-gate.sh
   and the real writer, tools/insert-release-entry.js. Change the page's stamp
   format and both fixtures keep passing while the real page fails.

   #1464: all three now build the stamp in America/Chicago with an explicit
   timeZone, and the reader interprets in America/Chicago, so a fixture is Central
   on any test runner rather than the runner's local time. Before that, this
   fixture used the runner's timezone and cancelled the reader's identical bug, so
   the tests passed on a Central box while the real cut failed on a non-Central one.

   The one shape the versions gate accepts: the id it greps for, and a rel-d it
   can parse, stamped now. Kept beside the sandbox rather than inline so an arm
   that wants a STALE entry can pass an offset and get a refusal on purpose. */
function versions_entry(version, minutesStale = 0) {
  const when = new Date(Date.now() - minutesStale * 60000).toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
    timeZoneName: 'short',
  }).replace(' at ', ', ');
  return `<article id="v${version.replace(/\./g, '-')}"><span class="rel-d">${when}</span></article>\n`;
}

function git_sandbox(version, { diverge = 'none', whatsNewFor = null, whatsNewPoolExtra = null, whatsNewAlso = null, serviceKeys = null, breakGuardLoad = false, engineNamesBin = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-'));
  const git = (...a) => {
    const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.copyFileSync(REAL, path.join(dir, 'tools', 'release.sh'));
  /* ⚠️ THE LIBS COME TOO, and this is the trap the header of this file already
     records. `release.sh` sources tools/lib/cut-guard.sh at line 157, which is
     BEFORE the guard under test and AFTER the site check the older sandbox
     stops at. Those tests pass without the libs only because they never get
     that far. Copy just release.sh here and every arm dies on a missing file
     and returns 0, which reads as "did not refuse". */
  fs.cpSync(path.join(__dirname, 'tools', 'lib'), path.join(dir, 'tools', 'lib'), { recursive: true });
  // #5037: the fixture floor (see FLOOR_FX above); step 1d2 refuses a cut with no readable floor file.
  fs.writeFileSync(path.join(dir, 'tools', 'coordinator-floor'), `${FLOOR_FX} fixture: newer than the connector\n`);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'sandbox', version }, null, 2));
  /* #3955: step 1b-ii checks web/whats-new.json with tools/whats-new-check.js (and engine/whatsnew.js);
     the sandbox carries both and a committed highlights file for the version being cut, so the arms
     past step 1 exercise that check in place rather than dying on a missing module. */
  fs.copyFileSync(path.join(__dirname, 'tools', 'whats-new-check.js'), path.join(dir, 'tools', 'whats-new-check.js'));
  /* #5713: step 1b-ii also runs tools/whats-new-pool.js prod-check against what prod serves. The sandbox carries the tool
     and a pool that records prod as this base version, and the site dir (below) serves a prod pointer and manifest for
     it, read through KOSMOS_PROD_POINTER_URL as a file:// URL: no network, and the check passes in place. */
  fs.copyFileSync(path.join(__dirname, 'tools', 'whats-new-pool.js'), path.join(dir, 'tools', 'whats-new-pool.js'));
  fs.mkdirSync(path.join(dir, 'release'), { recursive: true });
  /* kosmos#7617: 1b-ii also checks web/whats-new.json is what this pool builds, so the pool holds the one highlight
     the file below carries (whatsNewPoolExtra adds one merged AFTER the list was built: the arm that must refuse). */
  fs.writeFileSync(path.join(dir, 'release', 'whats-new-pool.json'), JSON.stringify({ lastProd: version, lastProdWin: version, items: [
    { icon: 'spark', title: 'A sandbox highlight', line: 'Here so the cut reaches the step under test.', rank: 10, since: version, status: 'pending' },
    ...(whatsNewPoolExtra ? [whatsNewPoolExtra] : []),
  ] }));
  fs.mkdirSync(path.join(dir, 'engine'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'engine', 'whatsnew.js'), path.join(dir, 'engine', 'whatsnew.js'));
  /* #4160: step 1e runs browser-checks-quarantine-guard.test.js against docs/browser-checks, so the
     sandbox carries the real test and the real checks; the arms past step 1 then exercise step 1e in
     place (green: no check is quarantined on main) rather than refusing on a missing file. */
  fs.copyFileSync(path.join(__dirname, 'browser-checks-quarantine-guard.test.js'), path.join(dir, 'browser-checks-quarantine-guard.test.js'));
  /* #9104: every suite test file requires ./test-support/tmpscope first, so the copy needs it, and what it loads,
     beside it; without them step 1e's node --test fails to load the copy. Before #9120 the inherited NODE_TEST_CONTEXT
     made that load failure exit 0, so the arms passed without step 1e checking anything; since #9120 release.sh clears
     it for step 1e's node --test child (env -u on that one invocation), a missing copy now makes step 1e REFUSE loudly
     (the breakGuardLoad arm below pins exactly that). The copy stays required so the ordinary arms still load the guard
     and reach step 2. */
  fs.mkdirSync(path.join(dir, 'test-support'), { recursive: true });
  for (const f of ['tmpscope.js', 'remove-at-end.js', 'remove-tree.js']) {
    fs.copyFileSync(path.join(__dirname, 'test-support', f), path.join(dir, 'test-support', f));
  }
  /* #9120: the guard's first require (line 2, after `'use strict'`) is `require('./test-support/tmpscope')`. Removing
     it reproduces the measured pre-#9104 load failure on purpose: `node --test` throws at LOAD. release.sh now clears
     NODE_TEST_CONTEXT for step 1e's node --test child (env -u on that invocation), so that is rc 1 and step 1e refuses;
     before the fix the inherited context made it exit 0 and step 1e passed a guard that never loaded. The arm below
     pins this. */
  if (breakGuardLoad) fs.rmSync(path.join(dir, 'test-support', 'tmpscope.js'), { force: true });
  fs.cpSync(path.join(__dirname, 'docs', 'browser-checks'), path.join(dir, 'docs', 'browser-checks'), { recursive: true });
  /* #6149: step 1a-floor checks the cut's own install/setup.sh knows the read-only app, so the sandbox carries the
     real installer and the arms past step 1 exercise that check in place rather than refusing on a missing file. */
  fs.mkdirSync(path.join(dir, 'install'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'install', 'setup.sh'), path.join(dir, 'install', 'setup.sh'));
  /* kosmos#10534: step 1g-ii asks whether a build line makes every file the bundle must carry, so the sandbox carries
     the real check and the real build script (tools/lib is copied whole above) and the arms past step 1 exercise it
     in place: green, since the real build names everything this small tree demands. */
  for (const f of ['check-bundle-names.sh', 'bundle-build-writes.js', 'build-kosmos-bundle.sh']) fs.copyFileSync(path.join(__dirname, 'tools', f), path.join(dir, 'tools', f));
  fs.mkdirSync(path.join(dir, 'web'), { recursive: true });
  // For the version the arms CUT: the next patch of `version` (0.6.02 -> 0.6.03), padding kept.
  const parts = String(version).split('.');
  const last = parts[parts.length - 1];
  parts[parts.length - 1] = String(Number(last) + 1).padStart(last.length, '0');
  const cutVersion = parts.join('.');
  // whatsNewFor: a file for another version (round 9: the arm that proves the real script refuses it).
  fs.writeFileSync(path.join(dir, 'web', 'whats-new.json'), JSON.stringify({ version: whatsNewFor || cutVersion, ...(whatsNewAlso ? { also: whatsNewAlso } : {}),
    highlights: [{ icon: 'spark', title: 'A sandbox highlight', line: 'Here so the cut reaches the step under test.' }] }));
  /* The site check runs before the guard, so the arms need one to get past it.
     ⚠️ IT LIVES OUTSIDE THE REPO, which is both what the real thing is (a
     separate chaoskosmos-site checkout) and what keeps these arms honest: with
     the site inside `dir`, writing the #1463 versions fixture into it makes the
     repo dirty and every arm dies on "main is dirty" -- a refusal from step 1
     that has nothing to do with the guard under test. */
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-site-'));
  fs.mkdirSync(path.join(site, 'dist'), { recursive: true });
  // #5713: the prod pointer step 1b-ii's prod-check reads (see the pool above).
  fs.writeFileSync(path.join(site, 'dist', 'latest.json'), JSON.stringify({ version, manifest: 'kosmos-' + version + '-arm64.manifest.json' }));
  fs.writeFileSync(path.join(site, 'dist', 'kosmos-' + version + '-arm64.manifest.json'), JSON.stringify({ version, app: { commit: 'a'.repeat(40) } }));
  // kosmos#8924: and the Windows prod pointer prod-check now reads too (the pool above records it as lastProdWin).
  fs.writeFileSync(path.join(site, 'dist', 'latest-win.json'), JSON.stringify({ version, arch: 'x64' }));

  /* #1455: mirror the real repo's ignore of the pending entry file, committed BEFORE
     the base commit so a later fixture write leaves the tree clean. Without it the
     pending-entry arms die on "main is dirty" at step 1 -- a refusal from a guard that
     has nothing to do with what they test, which is exactly the trap the site-outside-
     the-repo comment above documents for the versions fixture.
     ⭐ It is also a real coupling worth having in a fixture: the new flow asks the
     operator to leave a file in their checkout, so the .gitignore entry is load-bearing
     and not housekeeping: delete it in the real repo and a cut BY AN OPERATOR WHO WROTE
     A PENDING FILE refuses at step 1 on "main is dirty". A hand-stamped cut leaves no
     such file and is unaffected -- an earlier version of this comment said "every cut",
     which is broader than true. */
  /* kosmos#7568: serviceKeys (a list of SPKI keys) commits engine/service-keys.json listing them, with the check and the
     board code it compares with, so step 1d3 asks the coordinator (KOSMOS_COORDINATOR_URL, a file:// meta the arm
     passes). Without it no set ships and 1d3 asks nothing, as on main today. */
  if (serviceKeys) {
    fs.copyFileSync(path.join(__dirname, 'tools', 'check-service-keys-live.js'), path.join(dir, 'tools', 'check-service-keys-live.js'));
    for (const f of ['servicekeys.js', 'manifest-verify.js']) fs.copyFileSync(path.join(__dirname, 'engine', f), path.join(dir, 'engine', f));
    fs.writeFileSync(path.join(dir, 'engine', 'service-keys.json'), JSON.stringify({ type: 'kosmos-service-keys',
      service_keys: serviceKeys.map((pub, i) => ({ kid: 'k' + i, pub, role: 'current' })), seq: 1, issued: '2026-10-29' }));
  }
  spawnSync('git', ['init', '-b', 'main', dir], { encoding: 'utf8' });
  fs.writeFileSync(path.join(dir, '.gitignore'), '.release-entry.html\n');
  git('config', 'user.email', 'gate@example.invalid');
  git('config', 'user.name', 'gate');
  /* kosmos#10534: engineNamesBin commits an engine file that resolves bin/<name> by path, as engine/keychainwall.js
     named kosmos-kc on the day 0.8.53's cut was refused at step 4b. */
  if (engineNamesBin) fs.writeFileSync(path.join(dir, 'engine', 'names-bin.js'), `module.exports = require('path').join(__dirname, '..', 'bin', '${engineNamesBin}');\n`);
  git('add', '-A');
  git('commit', '-q', '-m', 'base');

  const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-remote-'));
  spawnSync('git', ['init', '--bare', '-b', 'main', remote], { encoding: 'utf8' });
  git('remote', 'add', 'origin', remote);
  git('push', '-q', '-u', 'origin', 'main');

  if (diverge === 'local-ahead') {
    // Exactly the stranded-bump shape: a commit here that origin never got.
    fs.writeFileSync(path.join(dir, 'STRANDED'), 'an unpushed version bump\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'v09999 -- version');
  } else if (diverge === 'local-behind') {
    // origin moves on; local is a strict ancestor. Cutting an older tree on
    // purpose is a real thing to want and must NOT be refused.
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-other-'));
    spawnSync('git', ['clone', '-q', remote, other], { encoding: 'utf8' });
    spawnSync('git', ['-C', other, 'config', 'user.email', 'gate@example.invalid']);
    spawnSync('git', ['-C', other, 'config', 'user.name', 'gate']);
    fs.writeFileSync(path.join(other, 'LATER'), 'landed after\n');
    spawnSync('git', ['-C', other, 'add', '-A']);
    spawnSync('git', ['-C', other, 'commit', '-q', '-m', 'later work']);
    spawnSync('git', ['-C', other, 'push', '-q', 'origin', 'main']);
    fs.rmSync(other, { recursive: true, force: true });
  }
  /* 🔑 HOME MUST NOT BE THE REPO. The script records every cut into
     $HOME/.claude/logs, so pointing HOME at the repo (as the older sandbox
     does) makes the repo dirty the instant the run starts, and step 1 then
     refuses with "main is dirty" before ever reaching the guard under test.
     The older tests never see it because they stop at the site check first. */
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-home-'));
  return { dir, remote, home, site };
}

/* A TMPDIR inside the sandbox (never equal to HOME, which release.sh refuses). */
function tmpdirIn(dir) {
  const t = path.join(dir, 'tmp');
  fs.mkdirSync(t, { recursive: true });
  return t;
}

function run_git(dir, version, home, site, { staleBy = 0, entry = true, pending = null, noWhatsNew = false, env: extraEnv = {} } = {}) {
  /* #1455: the pending-entry shape. The operator may leave the entry as a FILE
     carrying TIMESTAMP instead of hand-stamping the page, and step 1 accepts that as a
     second valid state. Written into the REPO (not the site) because that is where
     KOSMOS_ENTRY_FILE defaults, and expanded before $REPO is reassigned to the frozen
     build tree. `pending: 'malformed'` writes one that is a fragment rather than an
     entry, which is the shape that used to pass step 1 and die after the build. */
  if (pending) {
    const body = pending === 'malformed'
      ? `  <article class="rel" id="v${version.replace(/\./g, '-')}">\n    <p class="rel-d">TIMESTAMP</p>\n  </article>\n`
      : `    <article class="rel" id="v${version.replace(/\./g, '-')}">\n      <p class="rel-d">TIMESTAMP</p>\n    </article>\n`;
    fs.writeFileSync(path.join(dir, '.release-entry.html'), body);
  }
  /* ⚠️ SINCE #1463 THE VERSIONS ENTRY IS A STEP 1 PRECONDITION, so an arm that
     means to reach step 2 needs one or it stops here instead, refusing with the
     versions page rather than with the guard under test. It is written HERE
     rather than in the sandbox because the entry has to name the version being
     CUT, and this is the function that knows it. Stamped from the clock on
     purpose: the gate refuses a guess by design, so a hard-coded date would rot
     this file into a red within twenty minutes. */
  if (entry === 'missing-file') {
    fs.rmSync(path.join(site, 'versions.html'), { force: true });
  } else if (entry) {
    fs.writeFileSync(path.join(site, 'versions.html'), versions_entry(version, staleBy));
  } else {
    /* ⚠️ THE PAGE EXISTS AND SIMPLY LACKS THIS VERSION, which is the real shape:
       the site checkout always has a versions.html, carrying every PRIOR release.
       Deleting the file instead tests a different branch ("cannot read") and would
       leave the ordinary case -- the one every failed cut actually hit -- untested. */
    /* ⚠️ Derived from the version under test rather than hard-coded. It used to
       be a literal '0.6.02', which differs from the cut version only because
       every arm happens to cut 0.6.03. An arm added later that cut 0.6.02 would
       silently turn this "no entry" fixture into a VALID entry, and the arm
       would pass for the wrong reason. */
    const other = version === '0.6.02' ? '0.6.01' : '0.6.02';
    fs.writeFileSync(path.join(site, 'versions.html'), versions_entry(other, staleBy));
  }
  const before = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  const r = spawnSync('bash', [path.join(dir, 'tools', 'release.sh'), version], {
    encoding: 'utf8',
    cwd: dir,
    /* 🔑 KOSMOS_HARNESS_IGNORE_CUT, or these arms pass only when nobody is
       cutting. `cut-guard.sh` refuses to start a release while another
       tools/release.sh is live, which is correct for a real cut and fatal for a
       test: the suite would go green on a quiet machine and red during a
       release, and the failure would look like this guard rather than like the
       harness. Found by running these while 0.6.02 was in flight. */
    env: {
      ...process.env,
      /* ⚠️ STRIP THE BOUND OVERRIDES. docs/releasing.md tells an operator to
         export these when a cut runs long, and step 3 of the cut runs `yarn
         test` in a subshell that inherits them -- so without this, taking the
         documented escape hatch makes the cut die red at step 3, after the
         freeze, on a failure unrelated to the tree. Measured: exporting
         KOSMOS_STEP1_PAST_BOUND=30 turned the 12-minute arm red. */
      /* #1455: KOSMOS_ENTRY_FILE joins the documented-overridable set, so it belongs in
         this strip for the same reason as the bounds. An operator or CI job with it
         exported would redirect the pending arms away from the sandbox fixture and they
         would go red as if the guard were broken rather than the harness. */
      KOSMOS_ENTRY_FILE: undefined,
      /* 0.7.25 cut: a staging cut exports KOSMOS_CUT_CHANNEL=staging, which turned on step 1f here (see sandboxEnv). */
      KOSMOS_CUT_CHANNEL: undefined,
      /* 0.7.71 cut: the same for KOSMOS_CUT_LINUX=1 (see sandboxEnv); release.sh unsets it before step 3 as well. */
      KOSMOS_CUT_LINUX: undefined,
      /* #6149: these arms cut 0.6.x, below the setup floor. Under KOSMOS_ALLOW_VERSION_JUMP=1 release.sh checks the cut's
         own version against the floor, so a shell that exported it (an operator's; release.sh itself unsets it before
         step 3, so a cut never passes it here) would stop every arm past step 1 at 1a-floor: measured, 17 red. The
         floor's test knob is refused outright by release.sh. The arm that tests the override passes it in `env`. */
      KOSMOS_ALLOW_VERSION_JUMP: undefined,
      KOSMOS_SETUP_FLOOR_TEST: undefined,
      KOSMOS_SETUP_FLOOR_LOWER: undefined,
      /* #3955: the highlights opt-out is set only by the arm that tests it; an operator's exported
         one would otherwise let every arm past the check it is meant to exercise. */
      KOSMOS_CUT_NO_WHATS_NEW: noWhatsNew ? '1' : undefined,
      KOSMOS_CUT_NO_WHATS_NEW_WHY: noWhatsNew ? 'a test cut with nothing to announce' : undefined,   // kosmos#10252
      KOSMOS_STEP1_PAST_BOUND: undefined,
      KOSMOS_LATE_PAST_BOUND: undefined,
      /* #5137: step 1c refuses a cut while any of these is set, even empty, so an operator's
         local-build export (KOSMOS_NOTARIZE=0) must not turn every arm red here. */
      KOSMOS_NOTARIZE: undefined,
      KOSMOS_NOTARYTOOL_CMD: undefined,
      KOSMOS_NOTARY_CODESIGN_CMD: undefined,
      KOSMOS_NOTARY_LIPO_CMD: undefined,
      KOSMOS_NOTARY_RETRY_DELAYS: undefined,
      KOSMOS_STAPLER_CMD: undefined,   // #5896 slice 3: refused at 1c like the rest
      KOSMOS_STAPLER_RETRY_DELAYS: undefined,
      KOSMOS_NOTARY_SPCTL_CMD: undefined,
      KOSMOS_NOTARY_XATTR_CMD: undefined,
      /* #5934: and these, which CI exports for its own part (see sandboxEnv). */
      KOSMOS_TEST_PART: undefined,
      KOSMOS_TEST_PART_LOCAL: undefined,
      KOSMOS_SHELL_SHARD: undefined,
      KOSMOS_SHELL_PLATFORM: undefined,   // #6791
      KOSMOS_FUTURE_BOUND: undefined,
      HOME: home,
      KOSMOS_SITE: site,
      KOSMOS_PROD_POINTER_URL: 'file://' + path.join(site, 'dist', 'latest.json'),   // #5713: never the live site
      KOSMOS_HARNESS_IGNORE_CUT: '1',
      /* #3619: and the other direction. release.sh also refuses while an install harness
         (tools/test-install.sh) runs anywhere on the Mac, and tools/test-cut-guard.sh starts
         a real stand-in for one as its fixture. So
         any other suite on the box that is inside test-cut-guard.sh turned these arms red
         with the harness refusal, although none of them tests that guard
         (test-cut-guard.sh does). Measured with a stand-in harness running: 12 of 26 red
         without this, 26 of 26 with it. Since #4410 that stand-in sits in the kt<digits>
         fixture sandbox, which release.sh's harness guard drops, so it no longer reaches
         these arms; the override stays for a REAL harness another agent may be running. */
      KOSMOS_CUT_IGNORE_HARNESS: '1',
      /* #3619, same family: the arms that pass step 2 run on into the load guard (step 2b),
         which waits up to 600 s while the Mac's load is high. They only need to reach step 2,
         so the load is pinned quiet; otherwise a loaded Mac holds each arm to its timeout
         and leaves a live sandbox release.sh that other suites' cut guard takes for a cut. */
      KOSMOS_FAKE_LOAD: '0',
      /* #3619, same family: release.sh recreates $TMPDIR/kosmos-cut-home, so a bare run
         of this file sharing the per-user TMPDIR could wipe a real cut's home. Kept inside
         the sandbox, as tools.cut-home-2724.test.js does. */
      TMPDIR: tmpdirIn(dir),
      /* #3579: step 1c test-signs with the Developer ID cert before the bump. The
         sandbox holds no cert (CI runs on Linux and cert-less macOS), so the arms that
         must reach step 2 point the preflight at the `true` builtin. The preflight has
         its own tests in tools/test-cut-sign-preflight.sh. */
      KOSMOS_CODESIGN_BIN: 'true',
      KOSMOS_SECURITY_BIN: path.join(SIGN_STUBS, 'security'),
      KOSMOS_SECRETS_MAP_BIN: path.join(SIGN_STUBS, 'secrets-map'),
      KOSMOS_INSTALLER_CERT: SANDBOX_INSTALLER_ID,
      /* #5137: step 1c also makes one authenticated request to Apple's notary service. The
         sandbox has no key and CI's Linux has no xcrun, so the probe's own test-only seam
         stands in, as KOSMOS_CODESIGN_BIN does. Step 4 never reads it. */
      KOSMOS_NOTARY_PROBE_BIN: 'true',
      /* #6468: step 1c also proves the manifest-signing key resolves and is pinned; the stub secrets map hands back a
         file that is not a key, so arms meant to pass 1c take the probe seam (its own arm is below). */
      KOSMOS_MANIFEST_KEY_PROBE_BIN: 'true',
      /* #3884: step 1d, against the current fixture connector above. */
      KOSMOS_TUNNEL_BIN: TUNNEL_BIN,
      KOSMOS_RELAY_REPO: RELAY_REPO,
      /* #5934: an arm that tests a refusal passes the variable it refuses here, after every strip above. */
      ...extraEnv,
    },
    timeout: 60000,
    killSignal: 'SIGKILL',
  });
  const after = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  return { said: (r.stdout || '') + (r.stderr || ''), status: r.status, touched: before !== after };
}

test('a cut refuses when local main has commits origin does not (the stranded bump)', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02', { diverge: 'local-ahead' });
  const r = run_git(dir, '0.6.03', home, site);
  assert.equal(r.status, 1, 'it cut from a diverged tree');
  assert.match(r.said, /local main has commits origin\/main does not/);
  assert.match(r.said, /COULD NOT PUSH THE BUMP/, 'the refusal does not name the cause it is usually from');
  assert.match(r.said, /only here:.*v09999/, 'the refusal does not show which commits are stranded');
  assert.equal(r.touched, false, 'it edited the version before refusing');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* 🛑 THE ARM THAT PINS THE ORDER, AND ITS ABSENCE WAS SELF-INFLICTED.
   The step-1 gate runs LAST in step 1, after the divergence guard. Put it first
   and a cut from a diverged tree refuses with "no versions entry" instead of
   naming the stranded commits -- which is how the ordering was discovered, by
   three arms going red.

   Those three arms can no longer catch it. Giving run_git a default valid entry
   (needed so the other arms reach step 2) means the gate returns 0 wherever it
   sits, so the pre-emption became invisible: with the call moved above the
   divergence guard, both suites still pass. The fixture fix destroyed the
   coverage for the very finding that produced it.

   This arm restores it by combining the two conditions that actually conflict:
   a diverged tree AND no entry. Only one of the two guards can speak first, so
   which message comes back IS the ordering. */
test('a diverged tree refuses for DIVERGENCE, not for the missing entry (pins the order)', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02', { diverge: 'local-ahead' });
  const r = run_git(dir, '0.6.03', home, site, { entry: false });
  assert.equal(r.status, 1, 'it did not refuse at all');
  assert.match(r.said, /only here:.*v09999/,
    'it did not name the stranded commits, so the versions gate spoke first');
  assert.ok(!/has no entry/.test(r.said),
    `the versions gate pre-empted the divergence guard:\n${r.said.slice(0, 400)}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('a cut is NOT refused merely for being behind origin', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* 🔑 THE ARM THAT STOPS THIS GUARD OVER-REFUSING. Behind is an ancestor, and
     cutting an older tree deliberately must stay possible. Without this the
     guard could be written as "local must equal origin", which would pass the
     arm above and block ordinary work. */
  const { dir, home, site } = git_sandbox('0.6.02', { diverge: 'local-behind' });
  const r = run_git(dir, '0.6.03', home, site);
  assert.ok(!/local main has commits origin\/main does not/.test(r.said),
    `refused a tree that is merely behind:\n${r.said.slice(0, 400)}`);
  assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not reach the step after the guard');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* 🛑 THE ARMS THAT TEST THE MOVE RATHER THAN THE CHECK (#1463).
   Everything above asserts the cut gets PAST the gate. The unit test asserts the
   gate refuses. Neither proves the refusal now happens EARLY, which is the entire
   claim of #1463 -- and a refusal arriving from step 7 would satisfy both.
   The negative assertion is therefore the load-bearing one: it never reached step 2.
   Their positive control is the arm directly above, same sandbox, entry present,
   which does reach step 2. So the pair is a contrast, not a single reading. */
test('no versions entry refuses at step 1, before anything is built', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { entry: false });
  assert.equal(r.status, 1, 'it did not refuse');
  assert.match(r.said, /has no entry/, 'it refused for some other reason');
  assert.match(r.said, /Nothing has been built yet/, 'it refused with step 7\'s cost sentence, not step 1\'s');
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said),
    `it got past step 1 before refusing, so the check did not move:\n${r.said.slice(0, 400)}`);
  assert.equal(r.touched, false, 'it edited the version before refusing');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('a missing versions page is reported as unreadable, not as a missing entry', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* Two different operator actions: fix the path, versus write the entry. */
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { entry: 'missing-file' });
  assert.equal(r.status, 1);
  assert.match(r.said, /cannot read/);
  assert.ok(!/has no entry/.test(r.said), 'it told the operator to edit a file that is not there');
  /* ⚠️ THE SAME NEGATIVE ASSERTION ITS SIBLINGS CARRY, and it is not decoration:
     "cannot read" is emitted identically by BOTH call sites, so without this the
     arm passes even if the step 1 call were deleted and only step 7 refused. It
     would be testing the check while claiming to test the position. */
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said),
    `the unreadable refusal came from step 7, not step 1:\n${r.said.slice(0, 400)}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('a stale versions entry also refuses at step 1, naming the drift', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { staleBy: 45 });
  assert.equal(r.status, 1, 'it did not refuse');
  /* ⚠️ a RANGE, not a literal 45. The stamp has minute granularity and the sandbox
     takes about a second to build, so pinning an exact minute makes this flake on a
     boundary for a reason that has nothing to do with the gate. */
  const drift = r.said.match(/is (\d+) minutes in the past/);
  assert.ok(drift, `it did not name the drift:\n${r.said.slice(0, 400)}`);
  assert.ok(Number(drift[1]) >= 40, `drift read ${drift[1]}, expected the 45-minute fixture`);
  /* ⚠️ and it must tell the operator to stamp for PUBLICATION here, not "now".
     Advising a now-stamp at step 1 guarantees a second failure at step 7. */
  /* match the STABLE half of the sentence: the word PUBLISH is the distinction
     under test (step 7 says "paste the clock line"), while the rest of the hint
     is prose that will be reworded. Pinning the whole sentence makes this a copy
     test rather than a behaviour test. */
  assert.match(r.said, /expect to PUBLISH/, 'step 1 gave step 7\'s advice');
  assert.ok(!/Paste the clock line/.test(r.said), 'step 1 used the late remediation');
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said),
    `the stale refusal came from step 7, not step 1:\n${r.said.slice(0, 400)}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* 🛑 THE ARM THAT PINS THE ASYMMETRIC BOUND, WHICH IS THIS CHANGE'S CENTRAL CLAIM
   AND WAS ENTIRELY UNGUARDED. Swapping the step 1 call from
   KOSMOS_STEP1_PAST_BOUND to KOSMOS_LATE_PAST_BOUND passed both suites in full:
   the shell test compared the two call sites only on their remediation prose,
   and every stale fixture used 45 minutes, which refuses under either bound.

   12 minutes is the number that separates them: inside the late bound of 20,
   outside the early bound of 4. So this arm is red the moment step 1 stops being
   stricter, and it is the only thing in the tree that is. */
test('an entry 12 minutes old is refused at step 1, which the LATE bound would allow', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { staleBy: 12 });
  assert.equal(r.status, 1, 'step 1 accepted a stamp the cut will age past the late bound');
  assert.match(r.said, /minutes in the past/);
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said),
    `it got past step 1, so step 1 is not using the tighter bound:\n${r.said.slice(0, 400)}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('a clean tree in step with origin gets past the guard', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site);
  assert.ok(!/local main has commits origin\/main does not/.test(r.said), r.said.slice(0, 400));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not reach the step after the guard');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* 🛑 #9120: STEP 1E MUST RUN THE GUARD, NOT MERELY FIND IT PRESENT.
   release.sh step 1e runs `node --test browser-checks-quarantine-guard.test.js`. NODE_TEST_CONTEXT is
   set by `node --test` in the per-file child it spawns, so release.sh inherits it whenever it is run
   under `node --test` -- which is what these gate arms do (they spawn release.sh), and what step 3's
   own `yarn test` does when it later runs these arms. With it set, a `node --test` whose file throws
   at LOAD prints nothing and EXITS 0, so a guard that could not even load read as green and step 1e
   checked nothing -- the exact masking #9104's review measured. release.sh now clears
   NODE_TEST_CONTEXT for step 1e's node --test child (env -u on that one invocation, not a script-wide
   unset, so every other node child keeps the test-process marker engine/store.js reads), so a load
   failure is rc 1 and step 1e refuses.

   This arm breaks the guard's load (removes the `./test-support/tmpscope` it requires first) and
   asserts step 1e REFUSES before step 2. Its positive control is INLINE below -- the same sandbox
   with the guard loading, which reaches step 2 -- so the pair is a contrast, not a single reading,
   and neither half depends on a sibling arm staying put. On the pre-fix script the broken-load run
   reaches step 2 (rc 0 at 1e) and this arm goes red.

   The arm SETS NODE_TEST_CONTEXT explicitly in release.sh's env (the value `node --test` exports)
   rather than relying on the runner to have set it. That makes the result depend only on the fix:
   with the var present, the broken-load step 1e exits 0 and PASSES unless release.sh clears it. So
   the arm is red on the pre-fix script and green on the fix whether the suite runs under process
   isolation, `--test-isolation=none`, or a bare hand-run. */
test('#9120: step 1e refuses when the quarantine guard throws at load (NODE_TEST_CONTEXT cleared)', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02', { breakGuardLoad: true });
  const r = run_git(dir, '0.6.03', home, site, { env: { NODE_TEST_CONTEXT: 'child' } });
  assert.match(r.said, /or a check says PASS and exits before its browser starts/,
    `step 1e did not refuse on an unloadable guard -- NODE_TEST_CONTEXT may still mask the load failure:\n${r.said.slice(0, 600)}`);
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said),
    `it got past step 1e to step 2, so step 1e passed a guard that never loaded:\n${r.said.slice(0, 600)}`);
  assert.equal(r.status, 1, `step 1e did not refuse the cut:\n${r.said.slice(0, 600)}`);
  assert.equal(r.touched, false, 'it edited the version before refusing at step 1e');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });

  /* CONTROL: same sandbox, same injected NODE_TEST_CONTEXT=child, guard LOADING -- the ONLY
     difference from the arm above is guard-loadability. It reaches step 2, so the refusal above is
     step 1e reacting to the load failure specifically, not to the env var (held constant across the
     pair) and not to anything in this sandbox that refuses regardless of the guard. The single-variable
     contrast is what isolates the load failure as the cause of the refusal. */
  const ok = git_sandbox('0.6.02');
  const ro = run_git(ok.dir, '0.6.03', ok.home, ok.site, { env: { NODE_TEST_CONTEXT: 'child' } });
  assert.match(ro.said, /== 2\. the version, in one place ==/,
    `CONTROL: a loadable guard did not reach step 2, so the arm above proves nothing:\n${ro.said.slice(0, 600)}`);
  fs.rmSync(ok.dir, { recursive: true, force: true });
  fs.rmSync(ok.site, { recursive: true, force: true });
});

/* kosmos#7568: step 1d3 refuses a cut whose service key set lacks the key the coordinator answers with, before the
   bump; the same sandbox with the key listed reaches step 2 (the control, so the refusal is the set and not the
   fixture). The coordinator's /v1/meta is a file:// URL: no network. Its own arms: tools/test-service-keys-live-7568.sh. */
function coordinatorMeta(key) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-coord-'));
  fs.mkdirSync(path.join(d, 'v1'));
  fs.writeFileSync(path.join(d, 'v1', 'meta'), JSON.stringify({ build: 'bfdf80be3', coordinator_pubkey: key }));
  return d;
}
const edKey = () => {
  const der = require('node:crypto').generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' });
  return { spki: der.toString('base64'), raw: der.subarray(12).toString('base64url') };
};
for (const listed of [false, true]) {
  test(`#7568: a cut whose service key set ${listed ? 'lists' : 'lacks'} the live coordinator key ${listed ? 'gets past step 1d3' : 'is refused at step 1d3, before the bump'}`, { skip: SKIP_MAC_RELEASE_CUT }, () => {
    const live = edKey();
    const other = edKey();
    const { dir, home, site } = git_sandbox('0.6.02', { serviceKeys: listed ? [other.spki, live.spki] : [other.spki] });
    const coord = coordinatorMeta(live.raw);
    const r = run_git(dir, '0.6.03', home, site, { env: { KOSMOS_COORDINATOR_URL: 'file://' + coord, KOSMOS_COORDINATOR_RETRIES: '0' } });
    assert.match(r.said, /== 1d3\. the service key set this cut ships lists the live coordinator key/, 'it never reached step 1d3:\n' + r.said.slice(-600));
    if (listed) {
      assert.match(r.said, /is listed/, r.said.slice(-600));
      assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not get past step 1d3');
    } else {
      assert.equal(r.status, 1, 'a set without the live key was not refused');
      assert.match(r.said, new RegExp('the live coordinator key ' + live.raw + ' is NOT on the set'));
      assert.ok(!/== 2\. the version, in one place ==/.test(r.said), 'it reached step 2 before refusing');
      assert.equal(r.touched, false, 'it edited the version before refusing');
    }
    for (const d of [dir, site, coord]) fs.rmSync(d, { recursive: true, force: true });
  });
}

/* kosmos#10534: step 1g-ii refuses a cut whose engine names a bin file no build line makes, before the bump and long
   before step 4b would. The control is the same cut naming a file the build does make. The check's own arms:
   tools/test-bundle-names-10534.sh. */
for (const made of [false, true]) {
  test(`#10534: a cut whose engine names a bin file the build ${made ? 'makes gets past step 1g-ii' : 'does not make is refused at step 1g-ii, before the bump'}`, { skip: SKIP_MAC_RELEASE_CUT }, () => {
    const { dir, home, site } = git_sandbox('0.6.02', { engineNamesBin: made ? 'agent-supervisor.sh' : 'no-such-helper-10534' });
    const r = run_git(dir, '0.6.03', home, site);
    assert.match(r.said, /== 1g-ii\. every file the bundle must carry is made by a build line/, 'it never reached step 1g-ii:\n' + r.said.slice(-600));
    if (made) {
      assert.match(r.said, /check-bundle-names: all \d+ files the bundle must carry are written by a command of the build script/, r.said.slice(-600));
      assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not get past step 1g-ii');
    } else {
      assert.equal(r.status, 1, 'a bin file no build makes was not refused');
      assert.match(r.said, /no build line makes it \(the tree and the app need it\): app\/bin\/no-such-helper-10534/);
      assert.ok(!/== 2\. the version, in one place ==/.test(r.said), 'it reached step 2 before refusing');
      assert.equal(r.touched, false, 'it edited the version before refusing');
    }
    for (const d of [dir, site]) fs.rmSync(d, { recursive: true, force: true });
  });
}

/* #6149: under KOSMOS_ALLOW_VERSION_JUMP (which turns #4075's forward-only rule off) a cut naming a version below the
   setup floor is refused at step 1a-floor, before anything is bumped; without the override #4075 stands in for it, and
   the arm above (0.6.03, no override) is the control that the floor does not refuse the fixtures' own versions. */
test('#6149: with the version-jump override, a cut below the setup floor is refused at step 1a-floor, before the bump', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { env: { KOSMOS_ALLOW_VERSION_JUMP: '1' } });
  assert.match(r.said, /setup floor \(kosmos#6149\): this cut's version \(KOSMOS_ALLOW_VERSION_JUMP is set\) names 0\.6\.03/, r.said.slice(-600));
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said), 'it went on past the floor to the bump');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('#6149 CONTROL: with the version-jump override, a cut at or above the setup floor gets past step 1a-floor', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.7.49');
  const r = run_git(dir, '0.7.50', home, site, { env: { KOSMOS_ALLOW_VERSION_JUMP: '1' } });
  assert.ok(!/setup floor \(kosmos#6149\)/.test(r.said), r.said.slice(-600));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not reach the step after the floor');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* #6149: a PROD cut re-publishes the staging pair untouched, and step 1a-floor checks it on real files: an installer
   in setup-staging that does not know the read-only app refuses the cut before the bump; the same pair with a current
   installer is the control (it gets past to step 2). */
function stagingPair(site, installer) {
  fs.writeFileSync(path.join(site, 'dist', 'latest-staging.json'), JSON.stringify({ version: '0.7.49', sha256: 'b'.repeat(64), artifact: 'kosmos-0.7.49-arm64.tar.gz' }));
  fs.writeFileSync(path.join(site, 'setup-staging'), installer);
}
test('#6149: a prod cut refuses at step 1a-floor when the untouched setup-staging does not know the read-only app', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  stagingPair(site, '#!/bin/sh\necho an installer from before 0.7.42\n');
  const r = run_git(dir, '0.6.03', home, site);
  assert.match(r.said, /setup floor \(kosmos#6149\): .*setup-staging.* does not know KOSMOS_READONLY_APP/, r.said.slice(-600));
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said), 'it went on past the floor to the bump');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});
test('#6149 CONTROL: the same untouched staging pair with a current installer gets past step 1a-floor', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  stagingPair(site, '#!/bin/sh\n[ -n "$KOSMOS_READONLY_APP" ] && echo current\n');
  const r = run_git(dir, '0.6.03', home, site);
  assert.ok(!/setup floor \(kosmos#6149\)/.test(r.said), r.said.slice(-600));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not reach the step after the floor');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* #6149: the MAIN path of step 1a-floor reads the site's origin/main after a fetch (the arms above use a plain-directory
   site, so they reach only the fallback). Here the site is a real clone of a bare origin: its working copy is clean and
   carries no staging pair, while origin/main holds one; the floor must read origin/main's. */
function siteWithOrigin(site, installer) {
  const g = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-origin-'));
  g(bare, 'init', '-q', '--bare', '--initial-branch=main');
  g(site, 'init', '-q', '--initial-branch=main'); g(site, 'add', '-A');
  g(site, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'site');
  g(site, 'remote', 'add', 'origin', bare); g(site, 'push', '-q', 'origin', 'main');
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-gitgate-other-'));
  g(other, 'clone', '-q', bare, '.');
  stagingPair(other, installer);
  g(other, 'add', '-A'); g(other, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'a staging pair, pushed elsewhere');
  g(other, 'push', '-q', 'origin', 'main');
  fs.rmSync(other, { recursive: true, force: true });
  return bare;
}
test('#6149: step 1a-floor reads the site origin/main after a fetch: a bad staging pair there refuses the cut', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const bare = siteWithOrigin(site, '#!/bin/sh\necho an installer cut before #4449\n');
  assert.ok(!fs.existsSync(path.join(site, 'setup-staging')), 'the checkout itself must not hold the pair');
  const r = run_git(dir, '0.6.03', home, site);
  assert.match(r.said, /setup floor \(kosmos#6149\): .*setup-staging.* does not know KOSMOS_READONLY_APP/, r.said.slice(-800));
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said), 'it went on past the floor to the bump');
  for (const d of [dir, site, bare]) fs.rmSync(d, { recursive: true, force: true });
});
test('#6149 CONTROL: a current staging pair on the site origin/main gets past step 1a-floor', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const bare = siteWithOrigin(site, '#!/bin/sh\n[ -n "$KOSMOS_READONLY_APP" ] && echo current\n');
  const r = run_git(dir, '0.6.03', home, site);
  assert.ok(!/setup floor \(kosmos#6149\)/.test(r.said), r.said.slice(-800));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not reach the step after the floor');
  for (const d of [dir, site, bare]) fs.rmSync(d, { recursive: true, force: true });
});

/* #5934: step 1c refuses a cut with a leftover KOSMOS_TEST_PART (anything but all) or KOSMOS_TEST_PART_LOCAL,
   because step 3's `yarn test` inherits them and would run part of the suite. Driven through the REAL release.sh,
   which tools/test-cut-testpart-guard-5934.sh (the extracted guard) cannot see. */
test('#5934: a leftover KOSMOS_TEST_PART refuses the cut in step 1c, before the bump', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { env: { KOSMOS_TEST_PART: 'node', KOSMOS_TEST_PART_LOCAL: '1' } });
  assert.equal(r.status, 1, r.said.slice(-400));
  assert.match(r.said, /A cut always tests the whole suite \(#5934\)/);
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said), 'it reached step 2 with a partial suite exported');
  assert.equal(r.touched, false, 'it edited the version before refusing');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* #6468: a cut whose manifest-signing key does not load as a pinned key stops at 1c, before the bump: the stub
   secrets map hands back a file that is not a key at all. (The probe seam the other arms take is the control.) */
test('#6468: a missing or unpinned manifest-signing key refuses the cut in step 1c, before the bump', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { env: { KOSMOS_MANIFEST_KEY_PROBE_BIN: undefined } });
  assert.equal(r.status, 1, r.said.slice(-400));
  assert.match(r.said, /manifest-signing key \(secrets map target kosmos-manifest-signing\) is missing or not pinned/);
  assert.ok(!/== 2\. the version, in one place ==/.test(r.said), 'it reached step 2 without a signing key');
  assert.equal(r.touched, false, 'it edited the version before refusing');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('#5934 CONTROL: KOSMOS_TEST_PART=all (the whole suite) gets past step 1c', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { env: { KOSMOS_TEST_PART: 'all' } });
  assert.ok(!/#5934/.test(r.said), r.said.slice(-400));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not reach the step after 1c');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// #1455: the pending-entry shape, driven through the REAL release.sh
// ---------------------------------------------------------------------------

/* 🛑 THESE ARE BEHAVIOURAL, AND THAT IS THE POINT. The sibling suite
   (tools/test-pending-entry-1455.sh) drives the library function directly and greps
   release.sh for the call sites. Both are useful and neither can see what the SCRIPT
   does with the wrapper's answer -- which is exactly where the first blind review found
   a blocker: an unreadable page plus a valid pending file passed step 1 and the cut
   died after the whole build. A fixture here would have caught it, so here it is. */

test('#1455: a version with NO page entry but a valid pending FILE gets past step 1', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { entry: false, pending: true });
  assert.match(r.said, /is pending as an entry file/, r.said.slice(0, 600));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'it did not reach the step after the gate');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('#1455 CONTROL: the same missing entry with NO pending file still refuses at step 1', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* Without this the arm above could be passing because the gate stopped checking,
     rather than because the pending file was accepted. */
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { entry: false });
  assert.match(r.said, /has no entry in/, r.said.slice(0, 600));
  assert.doesNotMatch(r.said, /== 2\. the version, in one place ==/, 'a version with no entry reached step 2');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('#1455 BLOCKER: an UNREADABLE versions page is not excused by a pending file', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* The finding a grep-based wiring check could never make. Before the fix this
     returned 0 at step 1 and the cut spent the suite, the browser gate, the install
     gate and the build before dying at 7a on a raw node ENOENT. */
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { entry: 'missing-file', pending: true });
  assert.match(r.said, /cannot read/, r.said.slice(0, 600));
  assert.doesNotMatch(r.said, /== 2\. the version, in one place ==/, 'an unreadable page reached step 2');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('#1455: a MALFORMED pending entry is refused at step 1, not after the build', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  /* A 2-space-indented fragment passes a substring check and then kills the cut at 7b,
     because reinsert-versions-entry.js anchors on the 4-space shape. Step 1 is three
     seconds; 7b is after everything. */
  const { dir, home, site } = git_sandbox('0.6.02');
  const r = run_git(dir, '0.6.03', home, site, { entry: false, pending: 'malformed' });
  assert.match(r.said, /is not usable for/, r.said.slice(0, 600));
  assert.doesNotMatch(r.said, /== 2\. the version, in one place ==/, 'a malformed pending entry reached step 2');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// #1449: a failed cut must always be able to say WHICH STEP it died in
// ---------------------------------------------------------------------------

/* 🛑 MEASURED IN THE REAL LOG BEFORE THIS WAS WRITTEN. Of 42 failed cuts,
   17 record no step at all -- and every one of those 17 is from BEFORE
   2026-08-27T05:29Z. `ac65aea3` fixed it and 25 consecutive failures since
   carry a step.

   ⇒ So this guards a fix that already landed, which is the only kind of
   regression guard worth having: the 17 are unattributable forever, and a
   silent return would make the next 17 the same.

   ⭐ Why the log's own history is not enough: a streak of 25 is equally
   consistent with "that failure mode stopped occurring". THREE separate things
   in the script make the field unconditional, and a regression need only
   remove one of them. Each is asserted below, so each can fail on its own. */

// #3955 round 9: the highlights check, driven through the REAL release.sh (the text of the call sites
// is pinned in tools.whats-new-check-3955.test.js; these prove the script stops on the answer).
/* kosmos#7349: since the same checks run before the cut marks itself, a refusal that is true from the start stops there,
   not at 1b-ii. These two arms prove that stop; the '#7349' arm below reaches 1b-ii itself. */
test('#3955: a highlights file for another version stops the cut before it marks itself (kosmos#7349), before anything is bumped', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02', { whatsNewFor: '0.6.02' });
  const r = run_git(dir, '0.6.03', home, site);
  assert.match(r.said, /not ready for 0\.6\.03/, r.said.slice(0, 800));
  assert.match(r.said, /stopped before marking the cut or claiming the machine \(kosmos#7349\)/, 'the refusal did not come from the early check');
  assert.doesNotMatch(r.said, /== 2\. the version, in one place ==/, 'a cut with last release\'s highlights reached step 2');
  assert.equal(r.touched, false, 'the version was bumped before the refusal');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('#3955: KOSMOS_CUT_NO_WHATS_NEW=1 lets the same cut through, and says there will be no window', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02', { whatsNewFor: '0.6.02' });
  const r = run_git(dir, '0.6.03', home, site, { noWhatsNew: true });
  assert.match(r.said, /KOSMOS_CUT_NO_WHATS_NEW=1: 0\.6\.03 ships with no highlights/, r.said.slice(0, 800));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'the opt-out did not get past the check');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

test('#3955 round 11: with the opt-out set and a real highlights file for the version, the cut says the window WILL show', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');   // its whats-new.json is for 0.6.03, the cut version
  const r = run_git(dir, '0.6.03', home, site, { noWhatsNew: true });
  assert.match(r.said, /the highlights check is not enforced; web\/whats-new\.json is for 0\.6\.03, so the "Kosmos has been updated" window will show on the Mac/, r.said.slice(0, 800));
  assert.doesNotMatch(r.said, /0\.6\.03 ships with no highlights/, 'the cut claimed no window over a real highlights file');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

// #5713: step 1b-ii's prod-check, through the REAL release.sh: the pool must record what Mac prod serves.
test('#5713: prod newer than the pool records stops the cut before it marks itself (kosmos#7349), before anything is bumped', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');   // the pool records prod 0.6.02
  fs.writeFileSync(path.join(site, 'dist', 'latest.json'), JSON.stringify({ version: '0.6.05', manifest: 'kosmos-0.6.05-arm64.manifest.json' }));
  fs.writeFileSync(path.join(site, 'dist', 'kosmos-0.6.05-arm64.manifest.json'), JSON.stringify({ version: '0.6.05', app: { commit: 'b'.repeat(40) } }));
  const r = run_git(dir, '0.6.03', home, site);
  assert.match(r.said, /prod serves 0\.6\.05 but the pool records 0\.6\.02/, r.said.slice(0, 1200));
  assert.match(r.said, /stopped before marking the cut or claiming the machine \(kosmos#7349\)/, 'the refusal did not come from the early check');
  assert.doesNotMatch(r.said, /== 2\. the version, in one place ==/, 'a cut with a stale pool reached step 2');
  assert.equal(r.touched, false, 'the version was bumped before the refusal');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
});

/* kosmos#7617: a pool item merged after the list was built. The file is for the cut version and prod matches the pool, so
   both older checks pass; only the list no longer being what the pool builds can stop it. Every other arm here is the
   control: its file IS what its pool builds, and it gets past this check. */
test('#7617: a list that is no longer what the pool builds stops the cut before it marks itself, before anything is bumped', { skip: SKIP_MAC_RELEASE_CUT }, (t) => {
  const { dir, home, site } = git_sandbox('0.6.02', { whatsNewPoolExtra:
    { icon: 'chat', title: 'Merged after the list', line: 'A pool item that landed after web/whats-new.json was built.', rank: 1, since: '0.6.02', status: 'pending' } });
  t.after(() => { for (const d of [dir, site]) fs.rmSync(d, { recursive: true, force: true }); });
  const r = run_git(dir, '0.6.03', home, site);
  assert.match(r.said, /web\/whats-new\.json is not what release\/whats-new-pool\.json builds for 0\.6\.03 now \(kosmos#7617/, r.said.slice(0, 1200));
  assert.match(r.said, /stopped before marking the cut or claiming the machine \(kosmos#7349\)/, 'the refusal did not come from the early check');
  assert.doesNotMatch(r.said, /not ready for 0\.6\.03|prod serves .* but the pool records/, 'CONTROL: an older check refused, so this proves nothing about #7617');
  assert.doesNotMatch(r.said, /does not build a list for 0\.6\.03/, 'CONTROL: the build failed, so this did not compare a list');
  assert.doesNotMatch(r.said, /== 2\. the version, in one place ==/, 'a stale list reached step 2');
  assert.equal(r.touched, false, 'the version was bumped before the refusal');
});

test('#7617: a pool that does not build says so, not that the list is stale, before anything is bumped', { skip: SKIP_MAC_RELEASE_CUT }, (t) => {
  const { dir, home, site } = git_sandbox('0.6.02', { whatsNewPoolExtra:
    // Loads (so prod-check, which reads the pool too, passes), but the window cannot show it, so build exits 3.
    { icon: 'chat', title: 'An item with no line', line: '', rank: 1, since: '0.6.02', status: 'pending' } });
  t.after(() => { for (const d of [dir, site]) fs.rmSync(d, { recursive: true, force: true }); });
  const r = run_git(dir, '0.6.03', home, site);
  assert.match(r.said, /the What's New pool does not build a list for 0\.6\.03 \(kosmos#7617, build exit [1-9]/, r.said.slice(0, 1200));
  assert.match(r.said, /"An item with no line" is not one the window can show/, 'the build\'s own reason was not shown');
  assert.doesNotMatch(r.said, /is not what release\/whats-new-pool\.json builds/, 'a build failure was reported as a stale list');
  assert.doesNotMatch(r.said, /== 2\. the version, in one place ==/, 'a pool that does not build reached step 2');
  assert.equal(r.touched, false, 'the version was bumped before the refusal');
});

/* The positive control for "also" (#4928): a file for another version that names the cut version in "also" passes
   whats-new-check, and its highlights are still what the pool builds, so the freshness check must not refuse it for its
   "version" field. It reaches 1b-ii, says the list is fresh there, and goes on. */
test('#7617: a list shared through "also" that matches the pool goes through, and 1b-ii says it is fresh', { skip: SKIP_MAC_RELEASE_CUT }, (t) => {
  const { dir, home, site } = git_sandbox('0.6.02', { whatsNewFor: '0.6.02', whatsNewAlso: ['0.6.03'] });
  t.after(() => { for (const d of [dir, site]) fs.rmSync(d, { recursive: true, force: true }); });
  const r = run_git(dir, '0.6.03', home, site);
  assert.doesNotMatch(r.said, /kosmos#7617, build exit|is not what release\/whats-new-pool\.json builds/, r.said.slice(0, 1200));
  assert.match(r.said, /web\/whats-new\.json is what release\/whats-new-pool\.json builds for 0\.6\.03 \(kosmos#7617\)/, r.said.slice(0, 2000));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'a fresh "also" list did not get past the check');
});

test('#7617: the same stale list goes through with KOSMOS_CUT_NO_WHATS_NEW=1, as the opt-out skips every What\'s New check', { skip: SKIP_MAC_RELEASE_CUT }, (t) => {
  const { dir, home, site } = git_sandbox('0.6.02', { whatsNewPoolExtra:
    { icon: 'chat', title: 'Merged after the list', line: 'A pool item that landed after web/whats-new.json was built.', rank: 1, since: '0.6.02', status: 'pending' } });
  t.after(() => { for (const d of [dir, site]) fs.rmSync(d, { recursive: true, force: true }); });
  const r = run_git(dir, '0.6.03', home, site, { noWhatsNew: true });
  assert.doesNotMatch(r.said, /kosmos#7617/, r.said.slice(0, 800));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'the opt-out did not get past the check');
});

/* kosmos#7349: 1b-ii still refuses on its own, for a pool that falls behind AFTER the early check (a promote deployed
   while the cut waited on the machine). A stand-in curl, first on PATH, answers the prod pointer's URL with the
   recorded prod on its first read and a newer one after; every other URL goes to the real curl. */
test('#7349: prod moving on after the early check still stops the cut AT 1b-ii, before anything is bumped', { skip: SKIP_MAC_RELEASE_CUT }, (t) => {
  const { dir, home, site } = git_sandbox('0.6.02');   // the pool records prod 0.6.02, and the site serves it
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-curlstub-'));
  t.after(() => { for (const d of [dir, site, bin]) fs.rmSync(d, { recursive: true, force: true }); });   // a red arm too
  const url = 'file://' + path.join(site, 'dist', 'latest.json');
  fs.writeFileSync(path.join(bin, 'later.json'), JSON.stringify({ version: '0.6.05', manifest: 'kosmos-0.6.05-arm64.manifest.json' }));
  const realCurl = spawnSync('/bin/sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).stdout.trim();
  assert.ok(realCurl, 'no curl on PATH to fall back to');
  fs.writeFileSync(path.join(bin, 'curl'), [
    '#!/bin/sh',
    'for a in "$@"; do',
    `  if [ "$a" = '${url}' ]; then`,
    `    n=$(cat '${bin}/n' 2>/dev/null || echo 0); echo $((n + 1)) > '${bin}/n'`,
    `    if [ "$n" = 0 ]; then exec '${realCurl}' "$@"; fi`,
    `    cat '${bin}/later.json'; exit 0`,
    '  fi',
    'done',
    `exec '${realCurl}' "$@"`,
    '',
  ].join('\n'), { mode: 0o755 });
  const r = run_git(dir, '0.6.03', home, site, { env: { PATH: bin + ':' + process.env.PATH } });
  const reads = fs.existsSync(path.join(bin, 'n')) ? Number(fs.readFileSync(path.join(bin, 'n'), 'utf8')) : 0;
  assert.equal(reads, 2, 'the prod pointer was not read once early and once at 1b-ii: ' + reads + '\n' + r.said.slice(-800));
  assert.doesNotMatch(r.said, /stopped before marking the cut/, 'CONTROL: the early check refused, so this did not reach 1b-ii');
  assert.match(r.said, /== 1b-ii\. the What's new highlights are for this version/, r.said.slice(-1200));
  assert.match(r.said, /prod serves 0\.6\.05 but the pool records 0\.6\.02/, r.said.slice(-1200));
  assert.doesNotMatch(r.said, /== 1c\./, 'a pool that fell behind reached step 1c');
  assert.equal(r.touched, false, 'the version was bumped before the refusal');
});

test('#5713: prod that cannot be read is a NOTE, and the cut goes on; CONTROL: a pool that records prod says nothing', { skip: SKIP_MAC_RELEASE_CUT }, () => {
  const { dir, home, site } = git_sandbox('0.6.02');
  const ok = run_git(dir, '0.6.03', home, site);
  assert.match(ok.said, /== 2\. the version, in one place ==/, 'CONTROL: the in-place check did not let the cut through');
  assert.doesNotMatch(ok.said, /could not read what (Windows )?prod/, 'CONTROL: the pointer the sandbox serves was not read');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(site, { recursive: true, force: true });
  const s2 = git_sandbox('0.6.02');
  fs.rmSync(path.join(s2.site, 'dist', 'latest.json'));
  const r = run_git(s2.dir, '0.6.03', s2.home, s2.site);
  assert.match(r.said, /NOTE: could not read what prod \(Mac or Windows\) serves, so the What's New pool was not checked against it; the cut goes on\./, r.said.slice(0, 1200));
  assert.match(r.said, /== 2\. the version, in one place ==/, 'an unreadable prod stopped the cut');
  fs.rmSync(s2.dir, { recursive: true, force: true });
  fs.rmSync(s2.site, { recursive: true, force: true });
});

test('#1449: the cut completion line can never omit its step', () => {
  const s = fs.readFileSync(REAL, 'utf8');

  /* CONTROL FIRST. Without this the three assertions below would all pass on a
     file that had been renamed or emptied, and report the cut instrumented. */
  assert.match(s, /cut_record_done\(\)/,
    'no cut_record_done in release.sh, so this test is asserting against a file it did not find');

  /* ⚠️ FOLLOWS BACKSLASH CONTINUATIONS. This extraction was single-line
     (`[^\n]*`), and #1388 wrapped the completion printf across four lines to add
     the outcome/signal fields. The `${_STEP:-unknown}` default moved past the
     first newline, so the assertion below reported the default GONE while it sat
     two lines down, untouched. The property is what matters; the layout is not.
     Continuations are consumed explicitly rather than by widening to [\s\S],
     which would run on into the rest of the file. */
  const line = (s.match(/printf '[^']*completed[^']*'(?:[^\n\\]*\\\n)*[^\n]*/) || [])[0];
  assert.ok(line, 'the completion line is gone, so nothing records a cut ending at all');
  /* ⚠️ KEYED ON THE CONTINUATIONS, NOT ON LENGTH. A `length > 60` control was
     here and could not detect the very truncation described above it: the old
     single-line regex captures 75 characters, comfortably past 60, so it would
     have passed on the bug it sat beside. What distinguishes a full capture
     from a truncated one is that the full one REACHES THE REDIRECT. */
  assert.match(line, />>/,
    'the extracted completion line stops before the redirect, so it is truncated and the '
    + 'assertions below are reading only its first line');

  // 1. The FORMAT carries the field. Without it there is no step= to parse.
  assert.match(line, /step=%s/,
    'the completion line no longer prints a step= field, so every future failure joins the '
    + '17 that cannot say where they died');

  // 2. The INTERPOLATION defaults. An unset _STEP must render a word, not an
  //    empty string, or the field is present and says nothing.
  assert.match(line, /\$\{_STEP:-[^}]+\}/,
    'the step interpolation lost its default, so an unset _STEP renders step= with nothing '
    + 'after it -- present in the format and absent in meaning');

  // 3. The VARIABLE starts with a value, so a death BEFORE the first step still
  //    names one. This is the `before_step_1` class the card asked for.
  assert.match(s, /^_STEP=["']?\S/m,
    'the _STEP initialiser is gone, so a cut that dies before step 1 falls back to the '
    + 'default rather than saying it never started');
});
