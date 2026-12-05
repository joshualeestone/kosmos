'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#2036 -- the boot-time silent-revert diagnostic (observability slice).
 *
 * A box INSTALLED from the staging channel but RESOLVING prod has silently lost its
 * staging subscription at login (kosmos#2969): the board's launchd job carries no update
 * channel, so updateChannel() falls back to prod and the box quietly stops being ahead of
 * prod, with no error. `stagingRevertWarning(recorded, resolved)` is the pure predicate the
 * boot diagnostic fires on; the warn itself lives inside the listen callback, which a
 * require-only test never reaches, so the predicate is the testable seam.
 *
 * The signature is EXACTLY one of the four combinations: installed-from-staging yet
 * polling-prod. The other three are negative controls, and each is a real, correct state:
 *  - (staging, staging): a healthy staging subscriber. No warn.
 *  - (prod, prod): a plain prod box. No warn.
 *  - (prod, staging): installed from prod but deliberately pointed at staging (an explicit
 *    override, e.g. a tester who set the channel). NOT the #2969 silence, so no warn -- the
 *    predicate must not fire here, or it would cry wolf on an intentional staging aim.
 *
 * `recorded` is the RAW install stamp (recordedSourceChannel), never sourceChannelNow()'s
 * #2934-rederived badge, which would report 'prod' for a legitimately-promoted staging build
 * and mask a genuine revert. That distinction is documented at the predicate; this test pins
 * only the four-way truth table.
 *
 *   node --test server.staging-revert-warn-2036.test.js
 */

const SKIP_WIN_CHANNEL = require('./test-support/skip-on-win32').skipOnWin32('it reads the update channel from the source-channel stamp of the install, which the Mac and Linux updater does and the Windows updater by design does not (it reads only KOSMOS_UPDATE_CHANNEL, engine/update.js)');   // kosmos#8378
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const store = require('./engine/store');
const { stagingRevertWarning } = require('./server');

const REPO = __dirname;
const RUNNING = require('./package.json').version;

test('the silent-revert signature (installed staging, resolving prod) warns', () => {
  assert.equal(stagingRevertWarning('staging', 'prod'), true);
});

test('a healthy staging subscriber (installed staging, resolving staging) does not warn', () => {
  assert.equal(stagingRevertWarning('staging', 'staging'), false);
});

test('a plain prod box (installed prod, resolving prod) does not warn', () => {
  assert.equal(stagingRevertWarning('prod', 'prod'), false);
});

test('a prod box deliberately aimed at staging (installed prod, resolving staging) does not warn', () => {
  // The #2969 failure is a LOST staging subscription, not a gained one. An override toward
  // staging is intentional, not the silent revert, so the diagnostic must stay quiet.
  assert.equal(stagingRevertWarning('prod', 'staging'), false);
});

test('only the staging->prod combination is the revert (exhaustive truth table)', () => {
  const channels = ['staging', 'prod'];
  const fired = [];
  for (const recorded of channels) {
    for (const resolved of channels) {
      if (stagingRevertWarning(recorded, resolved)) fired.push(`${recorded}->${resolved}`);
    }
  }
  assert.deepEqual(fired, ['staging->prod']);
});

/*
 * The WIRING, not just the predicate. The truth table above cannot protect the one choice that
 * matters: that the boot site reads recordedSourceChannel() (the RAW install stamp) and NOT
 * sourceChannelNow() (the #2934-rederived badge). A future edit swapping the accessor would keep
 * every truth-table test green while silently defeating the diagnostic, so we exercise the no-arg
 * stagingRevertWarningNow() in the ONE state where the two accessors diverge: a legitimately
 * promoted staging build (installed from staging, and prod now publishes this exact version). The
 * sandbox + injected-fetcher setup mirrors server.sourcechannel-promote-2934.test.js so the
 * updater's cache carries the shape production writes, not a hand-built stand-in.
 */
function warnNowWith({ content, latest, channel, look = true }) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-revert2036-'));
  const dataRoot = nodePath.join(sb, 'data', store.APP);
  fs.mkdirSync(nodePath.join(dataRoot, 'profiles'), { recursive: true });
  fs.mkdirSync(nodePath.join(sb, 'workers'), { recursive: true });
  fs.mkdirSync(nodePath.join(sb, 'launch'), { recursive: true });
  if (content !== undefined) fs.writeFileSync(nodePath.join(dataRoot, 'source-channel'), content);
  const bin = nodePath.join(sb, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const script = `
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const updates = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'update.js'))});
    const LATEST = ${JSON.stringify(latest)};
    const LOOK = ${JSON.stringify(look)};
    updates.setAutoPref(() => false);
    updates.setInstalledRoot(() => null);
    updates.setFetcher(async () => {
      if (LATEST === null) throw new Error('offline');
      // kosmos#10142: a pointer every arm can read (the Linux arm also needs a sha256 and its build's name).
      return { ok: true, json: async () => ({ version: LATEST, sha256: 'a'.repeat(64), versioned: updates.linuxBuildName(LATEST) }) };
    });
    (async () => {
      if (LOOK) await updates.refresh().catch(() => {});
      // Capture what the boot emit writes, via the injected sink, so the if-block + the exact
      // warning text are exercised (not just the predicate).
      let emitted = '';
      const fired = app.emitStagingRevertWarning((s) => { emitted += s; });
      // Also exercise the REAL DEFAULT sink (no argument): monkeypatch both streams so we can
      // assert the default routes the warning to STDERR (not stdout) -- a regression swapping the
      // default binding would otherwise pass every injected-sink test. Restore before the JSON.
      const errChunks = []; const outChunks = [];
      const origErr = process.stderr.write.bind(process.stderr);
      const origOut = process.stdout.write.bind(process.stdout);
      process.stderr.write = (s) => { errChunks.push(String(s)); return true; };
      process.stdout.write = (s) => { outChunks.push(String(s)); return true; };
      const firedDefault = app.emitStagingRevertWarning();
      process.stderr.write = origErr; process.stdout.write = origOut;
      process.stdout.write(JSON.stringify({
        warn: app.stagingRevertWarningNow(),
        badge: app.sourceChannelNow(),
        resolved: updates.updateChannel(),
        fired,
        emitted,
        firedDefault,
        defaultToStderr: errChunks.join(''),
        defaultToStdout: outChunks.join(''),
      }));
      process.exit(0);
    })();
  `;
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    AGENT_WORKFORCE_DRY_RUN: '1',
    AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
    AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
    AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
    AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
    AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
  };
  // An operator running the suite on a staging-subscribed box must not change the answer.
  delete env.AGENT_WORKFORCE_UPDATE_CHANNEL;
  delete env.KOSMOS_UPDATE_CHANNEL;
  if (channel) env.AGENT_WORKFORCE_UPDATE_CHANNEL = channel;

  try {
    return JSON.parse(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8', env }));
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
}

/* #2969: the updater now falls back to the install stamp, so a staging-stamped box with NO channel
   variable polls staging and is not in the revert state at all. The only way in is an explicit
   non-staging variable, so the revert-state arms below set channel: 'prod'. */
test('#2969: installed from staging with NO channel variable resolves staging and does not warn (the silent revert is gone)', { skip: SKIP_WIN_CHANNEL }, () => {
  const got = warnNowWith({ content: 'staging', latest: RUNNING });
  assert.equal(got.resolved, 'staging', 'the install stamp is the subscription: the launchd job needs no channel variable');
  assert.equal(got.warn, false);
  assert.equal(got.fired, false);
});

test('WIRING: a promoted staging build (installed staging, prod publishes our version, channel env prod) still warns -- because the boot site reads the raw stamp, not the #2934 badge', { skip: SKIP_WIN_CHANNEL }, () => {
  const got = warnNowWith({ content: 'staging', latest: RUNNING, channel: 'prod' });
  // The divergence that makes this test meaningful: the badge re-derives to 'prod' here...
  assert.equal(got.badge, 'prod', 'a promoted staging build reads prod on the #2934 badge (sourceChannelNow)');
  assert.equal(got.resolved, 'prod', 'an explicit prod variable wins over the stamp, so the poller resolves prod');
  // ...yet the warn MUST still fire, because it is wired to the raw install stamp. If a future
  // edit swaps recordedSourceChannel() -> sourceChannelNow(), this flips to false and fails.
  assert.equal(got.warn, true, 'the raw install stamp is still staging, so the silent revert is surfaced');
});

test('WIRING: a healthy staging subscriber (installed staging, channel env still staging) does not warn', { skip: SKIP_WIN_CHANNEL }, () => {
  const got = warnNowWith({ content: 'staging', latest: RUNNING, channel: 'staging' });
  assert.equal(got.resolved, 'staging', 'the channel env survived, so the poller resolves staging');
  assert.equal(got.warn, false, 'still on staging: nothing reverted, no warn');
});

test('WIRING: a plain prod box (no source-channel stamp) does not warn', () => {
  const got = warnNowWith({ content: undefined, latest: RUNNING });
  assert.equal(got.warn, false, 'never installed from staging, so there is no revert to report');
});

/*
 * EMIT: the boot site's actual observable behavior -- the if-block firing and the exact warning
 * TEXT -- exercised through emitStagingRevertWarning() with an injected sink. The truth-table and
 * wiring tests above pin the DECISION; these pin that the decision is emitted and what it says, so
 * deleting the emit or mangling the message is a test failure rather than a silent loss of the
 * feature's only user-visible output. (The one remaining untested seam -- that the listen callback
 * calls emitStagingRevertWarning() -- needs a full server boot to exercise and is a documented
 * tradeoff; see the function's docstring.)
 */
test('EMIT: on the promoted-staging revert, the emit fires and the message names the cause and the durable remedy', () => {
  const got = warnNowWith({ content: 'staging', latest: RUNNING, channel: 'prod' });
  assert.equal(got.fired, true, 'the emit fires in the revert case');
  assert.match(got.emitted, /WARNING/, 'the message is a loud WARNING');
  assert.match(got.emitted, /source-channel=staging/, 'it states the box installed from staging');
  assert.match(got.emitted, /kosmos#2969/, 'it cites the silent-revert cause');
  assert.match(got.emitted, /kosmos#2036/, 'it cites the tracking card');
  assert.doesNotMatch(got.emitted, /launchd|EnvironmentVariables/, 'the remedy stays platform-neutral (this callback runs on Windows too)');
  assert.match(got.emitted, /environment names a channel other than staging/, '#2969: it names the override that causes it now');
  assert.doesNotMatch(got.emitted, /not yet shipped|across login/, '#2969: the old "not carried across login" story is no longer true');
});

test('EMIT: a healthy staging subscriber emits nothing', { skip: SKIP_WIN_CHANNEL }, () => {
  const got = warnNowWith({ content: 'staging', latest: RUNNING, channel: 'staging' });
  assert.equal(got.fired, false, 'no revert, so the emit does not fire');
  assert.equal(got.emitted, '', 'and writes nothing');
});

test('EMIT: a plain prod box emits nothing', () => {
  const got = warnNowWith({ content: undefined, latest: RUNNING });
  assert.equal(got.fired, false, 'no staging stamp, so nothing to warn about');
  assert.equal(got.emitted, '', 'and writes nothing');
});

test('EMIT: the DEFAULT sink (no argument) routes the warning to stderr, not stdout', () => {
  // Exercises the real `write = (s) => process.stderr.write(s)` default, not just an injected one.
  // The file's convention is informational lines -> stdout, warnings/errors -> stderr; a regression
  // swapping the default to stdout would pass every injected-sink test but fail here.
  const got = warnNowWith({ content: 'staging', latest: RUNNING, channel: 'prod' });
  assert.equal(got.firedDefault, true, 'the default-sink emit fires in the revert case');
  assert.match(got.defaultToStderr, /WARNING/, 'the default routes the warning to stderr');
  assert.equal(got.defaultToStdout, '', 'and nothing to stdout');
});

/*
 * BOOT: the one seam the unit tests above cannot reach -- that the listen callback actually CALLS
 * emitStagingRevertWarning(). Deleting that single line disables the whole feature yet leaves every
 * unit test green, so this boots the real server via app.start(0) in a child (the sibling
 * server.sourcechannel-promote-2934.test.js establishes that booting in a child sandbox is viable)
 * and asserts the warning does / does not appear on the child's STDERR. This closes the last
 * coverage gap end-to-end through the real boot path.
 */
function bootStderrWith({ content, latest, channel }) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-revertboot-'));
  const dataRoot = nodePath.join(sb, 'data', store.APP);
  fs.mkdirSync(nodePath.join(dataRoot, 'profiles'), { recursive: true });
  fs.mkdirSync(nodePath.join(sb, 'workers'), { recursive: true });
  fs.mkdirSync(nodePath.join(sb, 'launch'), { recursive: true });
  if (content !== undefined) fs.writeFileSync(nodePath.join(dataRoot, 'source-channel'), content);
  const bin = nodePath.join(sb, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const script = `
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const updates = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'update.js'))});
    updates.setAutoPref(() => false);
    updates.setInstalledRoot(() => null);
    updates.setFetcher(async () => ({ ok: true, json: async () => ({ version: ${JSON.stringify(latest)} }) }));
    (async () => {
      await updates.refresh().catch(() => {});
      // start(0) runs the real listen callback, whose emitStagingRevertWarning() writes to stderr.
      await app.start(0);
      // The warn is written synchronously inside onListening before start() resolves; a small
      // margin covers any deferred boot logging. The board's timers are unref'd, so exit is clean.
      setTimeout(() => process.exit(0), 300);
    })();
  `;
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    AGENT_WORKFORCE_DRY_RUN: '1',
    AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
    AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
    AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
    AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
    AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
  };
  delete env.AGENT_WORKFORCE_UPDATE_CHANNEL;
  delete env.KOSMOS_UPDATE_CHANNEL;
  if (channel) env.AGENT_WORKFORCE_UPDATE_CHANNEL = channel;

  try {
    const r = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', env, timeout: 20000 });
    return { status: r.status, signal: r.signal, stderr: r.stderr || '', stdout: r.stdout || '' };
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
}

test('BOOT: a real app.start() on a promoted-staging revert box writes the warning to stderr', () => {
  const r = bootStderrWith({ content: 'staging', latest: RUNNING, channel: 'prod' });
  assert.equal(r.signal, null, 'the boot did not hang/timeout');
  assert.equal(r.status, 0, 'the board booted cleanly');
  assert.match(r.stderr, /WARNING/, 'the boot path emitted the revert warning to stderr');
  assert.match(r.stderr, /source-channel=staging/, 'and it is the #2969 revert warning');
});

test('BOOT: a real app.start() on a healthy staging box writes NO warning', { skip: SKIP_WIN_CHANNEL }, () => {
  const r = bootStderrWith({ content: 'staging', latest: RUNNING, channel: 'staging' });
  assert.equal(r.signal, null, 'the boot did not hang/timeout');
  assert.equal(r.status, 0, 'the board booted cleanly');
  assert.doesNotMatch(r.stderr, /this box installed from the staging channel/, 'still on staging: the boot emits no revert warning');
});
