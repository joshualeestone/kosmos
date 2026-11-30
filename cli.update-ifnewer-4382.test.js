'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4382: `kosmos update --if-newer`, the update look the Mac app runs on a computer that connects to
 * agents on another computer and so runs no board. Driven end to end: the real install/kosmos and the
 * real engine modules, copied into an installed layout (installedRoot() reads the layout, so the
 * repo itself would answer "not an installed copy"), against a file:// release host whose /setup is a
 * stand-in installer that records how it was run. The real installer, and a board staying stopped
 * through it, are tools/test-install.sh's arm for #4382.
 *
 *   node --test cli.update-ifnewer-4382.test.js
 */
const test = require('node:test');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const SKIP_MAC_LAYOUT = require('./test-support/skip-on-win32').skipOnWin32('it checks the Mac installed layout (runtime/bin/node), which a Windows bundle does not have; the Windows look is checked on every host by the kosmos#9280 test after it');   // kosmos#8378
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');

const REPO = __dirname;
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-update-ifnewer-'));
test.after(() => fs.rmSync(T, { recursive: true, force: true }));

const HOME = path.join(T, 'home');      // KOSMOS_HOME, an installed layout
const DATA = path.join(T, 'data');      // the data root (autoupdate.json, source-channel)
const DIST = path.join(T, 'dist');      // the release host's /dist
const RAN = path.join(T, 'ran.txt');    // what the stand-in installer saw
const RUNNING = '1.0.0';

function layout() {
  fs.mkdirSync(path.join(HOME, 'runtime', 'bin'), { recursive: true });
  if (!SKIP_POSIX_SHELL) fs.symlinkSync(process.execPath, path.join(HOME, 'runtime', 'bin', 'node'));   // kosmos#8378: only the Mac CLI runs it
  fs.mkdirSync(path.join(HOME, 'app', 'engine'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'app', 'package.json'), JSON.stringify({ version: RUNNING }) + '\n');
  fs.writeFileSync(path.join(HOME, 'app', 'server.js'), '');
  // Copied, not linked: node resolves a linked module to its real path, and installedRoot() would
  // then read the repo, which has no runtime/ beside it.
  for (const f of fs.readdirSync(path.join(REPO, 'engine'))) {
    if (f.endsWith('.js') && !f.endsWith('.test.js')) fs.copyFileSync(path.join(REPO, 'engine', f), path.join(HOME, 'app', 'engine', f));
  }
  fs.mkdirSync(path.join(HOME, 'bin'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'install', 'kosmos'), path.join(HOME, 'bin', 'kosmos'));
  fs.chmodSync(path.join(HOME, 'bin', 'kosmos'), 0o755);
  fs.mkdirSync(DATA, { recursive: true });
  fs.mkdirSync(DIST, { recursive: true });
  // The only computer the verb serves: one set to connect elsewhere (the app writes this word).
  fs.writeFileSync(path.join(HOME, 'mode'), 'connect\n');
  // The stand-in installers: each records its own name and the three variables beginInstall hands it, then exits
  // as told. Two of them, because a box on the staging pointer runs /setup-staging, prod's /setup otherwise (#5032).
  for (const name of ['setup', 'setup-staging']) {
    fs.writeFileSync(path.join(T, name),
      'printf "installer=' + name + ' base=%s pointer=%s channel=%s\\n" "$KOSMOS_RELEASE_BASE" "$KOSMOS_UPDATE_CHANNEL" "$KOSMOS_SOURCE_CHANNEL" >> "' + RAN + '"\n'
      + 'echo "installer output"\nexit "${FAKE_SETUP_RC:-0}"\n');
  }
}
layout();

/* #6468 ask 3: `kosmos update` now has the installed copy check the installer against the target version's SIGNED
   manifest before running it. The installed verifier here pins a throwaway key (as tools/test-install.sh does), and
   reset() publishes a manifest + .sig per pointer version naming that stand-in installer's sha256. */
const crypto = require('node:crypto');
const SIGNER = crypto.generateKeyPairSync('ed25519');
{
  const iv = path.join(HOME, 'app', 'engine', 'manifest-verify.js');
  const src = fs.readFileSync(iv, 'utf8');
  const pub = SIGNER.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const out = src.replace(/const KEYS = \[[\s\S]*?\];/, 'const KEYS = [' + JSON.stringify(pub) + '];');
  if (out === src) throw new Error('the KEYS list moved; this fixture cannot pin its key');
  fs.writeFileSync(iv, out);
}
function publishSigned(version, setupName, { setupSha } = {}) {
  const sha = setupSha || crypto.createHash('sha256').update(fs.readFileSync(path.join(T, setupName))).digest('hex');
  const m = path.join(DIST, 'kosmos-' + version + '-arm64.manifest.json');
  fs.writeFileSync(m, JSON.stringify({ manifest: 1, version, arch: 'arm64', setup_sha256: sha, files: [] }) + '\n');
  fs.writeFileSync(m + '.sig', crypto.sign(null, fs.readFileSync(m), SIGNER.privateKey).toString('base64') + '\n');
}

function reset({ prod, staging, consent, stamp } = {}) {
  for (const f of [RAN, path.join(HOME, 'logs', 'install.status'), path.join(HOME, 'logs', 'install.started'),
    path.join(DIST, 'latest.json'), path.join(DIST, 'latest-staging.json'), path.join(DIST, 'latest-win.json'), path.join(DATA, 'Kosmos', 'autoupdate.json'),
    path.join(DATA, 'Kosmos', 'source-channel')]) fs.rmSync(f, { force: true });
  for (const f of fs.readdirSync(DIST)) if (/\.manifest\.json(\.sig)?$/.test(f)) fs.rmSync(path.join(DIST, f), { force: true });
  if (prod !== undefined) fs.writeFileSync(path.join(DIST, 'latest.json'), JSON.stringify({ version: prod }));
  if (staging !== undefined) fs.writeFileSync(path.join(DIST, 'latest-staging.json'), JSON.stringify({ version: staging }));
  if (prod !== undefined && /^\d+\.\d+\.\d+$/.test(String(prod))) publishSigned(prod, 'setup');
  if (staging !== undefined && /^\d+\.\d+\.\d+$/.test(String(staging)) && staging !== prod) publishSigned(staging, 'setup-staging');
  fs.mkdirSync(path.join(DATA, 'Kosmos'), { recursive: true });
  if (consent !== undefined) fs.writeFileSync(path.join(DATA, 'Kosmos', 'autoupdate.json'), consent);
  if (stamp !== undefined) fs.writeFileSync(path.join(DATA, 'Kosmos', 'source-channel'), stamp + '\n');
}

function run(args, extra = {}) {
  // kosmos#7935: the verb's rules differ on Linux, so every call names its platform (a Mac unless the test says
  // otherwise), and the suite means the same thing on a Linux host as on a Mac.
  const env = { ...process.env, KOSMOS_HOME: HOME, AGENT_WORKFORCE_DATA: DATA, KOSMOS_RELEASE_BASE: 'file://' + DIST,
    KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_PLATFORM: 'Darwin', ...extra };
  // The agent markers too: this suite is often run by an agent, and the verb refuses one.
  for (const k of ['AGENT_WORKFORCE_RELEASE_BASE', 'AGENT_WORKFORCE_UPDATE_CHANNEL', 'KOSMOS_UPDATE_CHANNEL', 'KOSMOS_SOURCE_CHANNEL',
    'KOSMOS_AGENT_SESSION', 'KOSMOS_AGENT_TOKEN', 'TMUX_PANE']) {
    if (!(k in extra)) delete env[k];
  }
  return new Promise((resolve, reject) => {
    execFile(path.join(HOME, 'bin', 'kosmos'), ['update', ...args], { env, timeout: 30000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('no exit code (' + (err.signal || err.code) + ') ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '', last: (stdout || '').trim().split('\n').pop() });
    });
  });
}
const ran = () => (fs.existsSync(RAN) ? fs.readFileSync(RAN, 'utf8') : '');

test('#4382: nothing newer says current and runs nothing', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: RUNNING });
  const r = await run(['--if-newer']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.last, 'current ' + RUNNING);
  assert.equal(ran(), '');
});

test('#4382: newer with no Updates file (consent on, as on a connect Mac) installs, with the board\'s three variables', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0' });
  const r = await run(['--if-newer']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.last, 'updated 1.2.0');
  assert.equal(ran(), 'installer=setup base=file://' + DIST + ' pointer=prod channel=prod\n');
  // The record a board started later reads (update.js readStatusRecord): code 0, and no in-flight marker left.
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.status'), 'utf8'), /^0 \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n$/);
  assert.equal(fs.existsSync(path.join(HOME, 'logs', 'install.started')), false);
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.log'), 'utf8'), /installer output/);
});

test('#4382: Updates switched off offers and installs nothing; --install installs it', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0', consent: '{"on":false}' });
  let r = await run(['--if-newer']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.last, 'newer 1.2.0');
  assert.equal(ran(), '', 'consent off must not run the installer');
  r = await run(['--if-newer', '--install']);
  assert.equal(r.last, 'updated 1.2.0');
  assert.equal(ran(), 'installer=setup base=file://' + DIST + ' pointer=prod channel=prod\n');
});

test('#4382: an Updates file that cannot be read is OFF, never consent (autoupdate.js)', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0', consent: 'not json' });
  const r = await run(['--if-newer']);
  assert.equal(r.last, 'newer 1.2.0');
  assert.equal(ran(), '');
  // CONTROL: the same pointer with the switch on does install, so the line above is the consent's doing.
  reset({ prod: '1.2.0', consent: '{"on":true}' });
  assert.equal((await run(['--if-newer'])).last, 'updated 1.2.0');
});

test('#4382: a staging install follows its stamp, and takes a newer prod build while staying on staging (#2969)', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.1.0', staging: '1.3.0', stamp: 'staging' });
  let r = await run(['--if-newer']);
  assert.equal(r.last, 'updated 1.3.0');
  assert.equal(ran(), 'installer=setup-staging base=file://' + DIST + ' pointer=staging channel=staging\n');
  reset({ prod: '1.4.0', staging: '1.3.0', stamp: 'staging' });
  r = await run(['--if-newer']);
  assert.equal(r.last, 'updated 1.4.0');
  assert.equal(ran(), 'installer=setup base=file://' + DIST + ' pointer=prod channel=staging\n');
  // CONTROL: with no stamp the same files are prod's 1.1.0 vs 1.0.0, never staging's.
  reset({ prod: '1.1.0', staging: '1.3.0' });
  assert.equal((await run(['--if-newer'])).last, 'updated 1.1.0');
});

test('#4382: a failed installer is failed, exit 1, and its code is recorded', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0' });
  const r = await run(['--if-newer'], { FAKE_SETUP_RC: '7' });
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(r.last, 'failed 1.2.0');
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.status'), 'utf8'), /^7 /);
  assert.equal(fs.existsSync(path.join(HOME, 'logs', 'install.started')), false);
});

test('#4382: a host with no pointer, or an unreadable one, is unknown, never current', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({});
  let r = await run(['--if-newer']);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.last, /^unknown\t/);
  reset({ prod: 'garbage' });
  r = await run(['--if-newer']);
  assert.equal(r.code, 1);
  assert.match(r.last, /^unknown\t/);
  assert.equal(ran(), '');
});

test('#4382: a running board updates itself; the verb does nothing', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0' });
  // A process whose command line carries app/server.js, as running_pid checks.
  const { spawn } = require('node:child_process');
  // exit code not read (#3628): a stand-in held open for its pid and command line; it is killed below.
  const fake = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)', path.join(HOME, 'app', 'server.js')], { stdio: 'ignore' });
  try {
    fs.writeFileSync(path.join(HOME, 'board.pid'), String(fake.pid));
    const r = await run(['--if-newer']);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.equal(r.last, 'board');
    assert.equal(ran(), '');
  } finally {
    fake.kill();
    fs.rmSync(path.join(HOME, 'board.pid'), { force: true });
  }
});

test('#4382: a wrong call is a usage line and exit 2; --help is help', { skip: SKIP_POSIX_SHELL }, async () => {
  for (const args of [[], ['--install'], ['--if-newer', '--bogus']]) {
    const r = await run(args);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.stdout + r.stderr);
    assert.match(r.stdout, /Usage: kosmos update --if-newer/);
  }
  reset({ prod: '1.2.0' });
  const h = await run(['--help']);
  assert.equal(h.code, 0);
  assert.match(h.stdout, /Usage: kosmos update --if-newer/);
  assert.equal(ran(), '', '--help must never install');
});

test('#4382: only a computer set to connect elsewhere, and only a person, may update this way', { skip: SKIP_POSIX_SHELL }, async () => {
  const MODE = path.join(HOME, 'mode');
  try {
    for (const [word, why] of [['run\n', 'run'], ['both\n', 'both'], ['connect-ish\n', 'not exactly connect'], [null, 'no mode file']]) {
      reset({ prod: '1.2.0' });
      if (word === null) fs.rmSync(MODE, { force: true }); else fs.writeFileSync(MODE, word);
      const r = await run(['--if-newer', '--install']);
      assert.equal(r.code, 3, why + ': ' + r.stdout + r.stderr);
      assert.match(r.last, /^refused\t/, why);
      assert.equal(ran(), '', why + ': nothing may be installed');
    }
    fs.writeFileSync(MODE, 'connect\n');
    reset({ prod: '1.2.0' });
    const a = await run(['--if-newer', '--install'], { KOSMOS_AGENT_SESSION: 'someone' });
    assert.equal(a.code, 3, a.stdout + a.stderr);
    assert.match(a.last, /^refused\tan agent/);
    assert.equal(ran(), '');
    // CONTROL: the same call, as a person on a connect computer, installs.
    reset({ prod: '1.2.0' });
    assert.equal((await run(['--if-newer', '--install'])).last, 'updated 1.2.0');
  } finally {
    fs.writeFileSync(MODE, 'connect\n');
  }
});

/* The look, run in the installed layout as the app runs it: the board's update.js with both of its install seams
   spying, then decide(). installRunner is checked first in beginInstall on every platform, so any install the look
   starts lands there. windowsInstaller is spied too, as a second net; no route in the look reaches it today.
   Each spy writes its own seam's name. `pre` is code run first, against `update`. Resolves to what decide printed. */
async function lookWithSpies(pre, began) {
  fs.rmSync(began, { force: true });
  const script = `
    const update = require(${JSON.stringify(path.join(HOME, 'app', 'engine', 'update.js'))});
    ${pre}
    const mark = (w) => { require('fs').appendFileSync(${JSON.stringify(began)}, w); return null; };
    update.setInstallRunner(() => mark('installRunner'));
    update.setWindowsInstaller(() => mark('windowsInstaller'));
    require(${JSON.stringify(path.join(HOME, 'app', 'engine', 'update-ifnewer.js'))}).decide()
      .then((d) => { process.stdout.write(d.line.join(' ')); setTimeout(() => {}, 300); });`;
  // kosmos#8378: a file URL built for the host (a Windows path needs file:///C:/...), not 'file://' + a path.
  const env = { ...process.env, KOSMOS_HOME: HOME, AGENT_WORKFORCE_DATA: DATA, KOSMOS_RELEASE_BASE: require('node:url').pathToFileURL(DIST).href };
  for (const k of ['AGENT_WORKFORCE_RELEASE_BASE', 'AGENT_WORKFORCE_UPDATE_CHANNEL', 'KOSMOS_UPDATE_CHANNEL', 'KOSMOS_SOURCE_CHANNEL']) delete env[k];
  return new Promise((resolve, reject) => {
    // exit code not read (#3628): any failure, a non-zero exit included, rejects with the error and stderr.
    // kosmos#8378: this node itself, not the runtime's symlink to it (a symlink needs a privilege on Windows).
    execFile(process.execPath, ['-e', script], { env, timeout: 30000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(err) + stderr)); else resolve(stdout);
    });
  });
}

test('#4382: the look never starts the board\'s own install, even with Updates on (the Mac layout)', { skip: SKIP_MAC_LAYOUT }, async () => {
  reset({ prod: '1.2.0' });   // no Updates file: consent on
  const BEGAN = path.join(T, 'began.txt');
  const out = await lookWithSpies('', BEGAN);
  assert.match(out, /^newer 1\.2\.0 on /, out);
  assert.equal(fs.existsSync(BEGAN), false, 'checkNow() reached an installer: the board\'s auto-install ran inside the look');
});

/* kosmos#9280: the same on Windows, where the look reads the Windows pointer (latest-win.json) and the bundle root is
   the portable zip's layout. Run on every host: the platform is pinned to win32 and the bundle root named through
   update.js's own seams (setPlatform, setWindowsBundleRoot), so a Mac and a Windows runner check the same thing. */
test('kosmos#9280: the look never starts the board\'s own install on Windows either, even with Updates on', async () => {
  reset({ prod: '1.2.0' });
  // Only the Windows pointer: a look that fell back to the Mac pair could not report the newer build.
  fs.rmSync(path.join(DIST, 'latest.json'), { force: true });
  const winPointer = (versioned) => fs.writeFileSync(path.join(DIST, 'latest-win.json'),
    JSON.stringify({ version: '1.2.0', sha256: 'a'.repeat(64), versioned }));
  const pre = `update.setPlatform('win32', 'x64'); update.setWindowsBundleRoot(() => ${JSON.stringify(HOME)});`;
  const BEGAN = path.join(T, 'began-win.txt');
  winPointer('kosmos-1.2.0-win-x64.zip');
  const out = await lookWithSpies(pre, BEGAN);
  assert.match(out, /^newer 1\.2\.0 on /, 'the Windows look reports the newer build: ' + out);
  assert.equal(fs.existsSync(BEGAN), false, 'checkNow() reached an installer on Windows: ' + (fs.existsSync(BEGAN) ? fs.readFileSync(BEGAN, 'utf8') : ''));
  // CONTROL: a Windows pointer naming another arch's zip is no offer, so the arm reads the Windows rule, not any pointer.
  winPointer('kosmos-1.2.0-win-arm64.zip');
  const bad = await lookWithSpies(pre, BEGAN);
  assert.doesNotMatch(bad, /^newer /, 'a pointer for another arch was offered: ' + bad);
});

test('#4382: an install already under way here (a fresh logs/install.started) is not raced; an interrupted one is not in the way', { skip: SKIP_POSIX_SHELL }, async () => {
  const MARK = path.join(HOME, 'logs', 'install.started');
  reset({ prod: '1.2.0' });
  fs.mkdirSync(path.dirname(MARK), { recursive: true });
  fs.writeFileSync(MARK, '2026-10-02T15:00:00Z\n');
  const r = await run(['--if-newer', '--install']);
  assert.equal(r.code, 3, r.stdout + r.stderr);
  assert.equal(r.last, 'refused\tan update is already being installed on this computer');
  assert.equal(ran(), '', 'a second installer ran beside the first');
  assert.equal(fs.existsSync(MARK), true, 'the other install\'s marker was taken away');
  // An interrupted install leaves its marker behind; 31 minutes old, it no longer holds anything off.
  reset({ prod: '1.2.0' });
  fs.writeFileSync(MARK, '2026-10-02T15:00:00Z\n');
  const old = new Date(Date.now() - 31 * 60 * 1000);
  fs.utimesSync(MARK, old, old);
  assert.equal((await run(['--if-newer', '--install'])).last, 'updated 1.2.0');
});

/* #6468 ask 3: the installer runs only after the installed copy has checked it against the target's signed manifest. */
test('#6468: an installer that does not match its signed release is not run: 97 recorded, failed, the reason logged', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0' });
  publishSigned('1.2.0', 'setup', { setupSha: 'f'.repeat(64) });
  const r = await run(['--if-newer']);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(r.last, 'failed 1.2.0');
  assert.equal(ran(), '', 'the installer ran though it did not match');
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.status'), 'utf8'), /^97 /);
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.log'), 'utf8'), /does not match its signed release, so the installer was not run/);
});
test('#6468: a missing signature, or a manifest signed by another key, runs nothing', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0' });
  fs.rmSync(path.join(DIST, 'kosmos-1.2.0-arm64.manifest.json.sig'));
  let r = await run(['--if-newer']);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(ran(), '');
  reset({ prod: '1.2.0' });
  const m = path.join(DIST, 'kosmos-1.2.0-arm64.manifest.json');
  const stranger = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(m + '.sig', crypto.sign(null, fs.readFileSync(m), stranger.privateKey).toString('base64') + '\n');
  r = await run(['--if-newer']);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(ran(), '');
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.log'), 'utf8'), /not signed by the Kosmos release key/);
});
test('#6468: a signed manifest that records no installer runs NOTHING (a cut gone wrong is not a pass)', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0' });
  const m = path.join(DIST, 'kosmos-1.2.0-arm64.manifest.json');
  fs.writeFileSync(m, JSON.stringify({ manifest: 1, version: '1.2.0', arch: 'arm64', files: [] }) + '\n');
  fs.writeFileSync(m + '.sig', crypto.sign(null, fs.readFileSync(m), SIGNER.privateKey).toString('base64') + '\n');
  const r = await run(['--if-newer']);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(ran(), '');
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.log'), 'utf8'), /records no installer, so the installer was not run/);
});

/* #6781: while the fleet's updates are paused, a connect computer's look answers `paused <version>`, a word the app
   reads (native-app/main.swift UpdateAnswer.paused), and runs nothing. The address is named per test: under the test
   runner the ask is otherwise skipped (engine/manifest-verify.js pauseUrl). */
function pauseAnswer(body) {
  const f = path.join(T, 'meta-' + crypto.randomBytes(4).toString('hex') + '.json');
  fs.writeFileSync(f, body);
  return 'file://' + f;
}
test('#6781: paused, a newer version answers paused and runs nothing; CONTROL: not paused, it installs', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0' });
  const held = await run(['--if-newer'], { KOSMOS_UPDATE_PAUSE_URL: pauseAnswer('{"updates_paused": true}') });
  assert.equal(held.code, 0, held.stdout + held.stderr);
  assert.equal(held.last, 'paused 1.2.0');
  assert.equal(ran(), '', 'the installer ran during a pause');
  assert.equal(fs.existsSync(path.join(HOME, 'logs', 'install.status')), false, 'a held look records no install');
  assert.match(fs.readFileSync(path.join(HOME, 'logs', 'install.log'), 'utf8'), /1\.2\.0 is newer, and updates are paused, so nothing was installed\n$/,
    'install.log says why this computer did not update');
  reset({ prod: '1.2.0' });
  const control = await run(['--if-newer'], { KOSMOS_UPDATE_PAUSE_URL: pauseAnswer('{"updates_paused": false}') });
  assert.equal(control.last, 'updated 1.2.0', control.stdout + control.stderr);
});
test('#6781: --install does not pass a pause, an unreachable coordinator does not hold, and a pause does not hide that nothing is newer', { skip: SKIP_POSIX_SHELL }, async () => {
  reset({ prod: '1.2.0', consent: '{"on":false}' });
  const forced = await run(['--if-newer', '--install'], { KOSMOS_UPDATE_PAUSE_URL: pauseAnswer('{"updates_paused": true}') });
  assert.equal(forced.last, 'paused 1.2.0', forced.stdout + forced.stderr);
  assert.equal(ran(), '');
  reset({ prod: '1.2.0' });
  const open = await run(['--if-newer'], { KOSMOS_UPDATE_PAUSE_URL: 'file://' + path.join(T, 'no-such-meta.json') });
  assert.equal(open.last, 'updated 1.2.0', 'no answer is not paused: ' + open.stdout + open.stderr);
  reset({ prod: RUNNING });
  const current = await run(['--if-newer'], { KOSMOS_UPDATE_PAUSE_URL: pauseAnswer('{"updates_paused": true}') });
  assert.equal(current.last, 'current ' + RUNNING, 'a pause does not hide that nothing is newer');
});

test('#7935: on Linux the board cannot install, so a person runs this verb even with a board running and no connect mode', { skip: SKIP_POSIX_SHELL }, async () => {
  const MODE = path.join(HOME, 'mode');
  const linux = { KOSMOS_PLATFORM: 'Linux' };
  const { spawn } = require('node:child_process');
  // exit code not read (#3628): a stand-in board held open for its pid and command line; it is killed below.
  const fake = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)', path.join(HOME, 'app', 'server.js')], { stdio: 'ignore' });
  try {
    fs.writeFileSync(MODE, 'run\n');
    fs.writeFileSync(path.join(HOME, 'board.pid'), String(fake.pid));
    // CONTROL: the stand-in IS seen as a running board (a Mac in connect mode answers `board`), so the Linux arm
    // below passes the running-board guard, not a board the verb failed to notice.
    fs.writeFileSync(MODE, 'connect\n');
    reset({ prod: '1.2.0' });
    assert.equal((await run(['--if-newer', '--install'])).last, 'board', 'CONTROL: the stand-in board was not detected');
    fs.writeFileSync(MODE, 'run\n');
    // CONTROL: the same computer as a Mac is refused, so the arm below is the Linux rule at work.
    reset({ prod: '1.2.0' });
    const mac = await run(['--if-newer', '--install']);
    assert.equal(mac.code, 3, mac.stdout + mac.stderr);
    assert.match(mac.last, /^refused\t/);
    assert.equal(ran(), '');
    // Linux: installs, through the signed check, with the board's three variables, over this home.
    reset({ prod: '1.2.0' });
    const r = await run(['--if-newer', '--install'], linux);
    assert.equal(r.last, 'updated 1.2.0', r.stdout + r.stderr);
    assert.match(ran(), /^installer=setup base=file:\/\/\S+ pointer=prod channel=prod$/m);
    // A staging stamp stays staging (#2969): the verb, not the pasted line, works out the channel.
    reset({ prod: '1.2.0', staging: '1.3.0', stamp: 'staging' });
    const st = await run(['--if-newer', '--install'], linux);
    assert.equal(st.last, 'updated 1.3.0', st.stdout + st.stderr);
    assert.match(ran(), /^installer=setup-staging base=\S+ pointer=staging channel=staging$/m);
    // Still never an agent, and never over an install already under way.
    reset({ prod: '1.2.0' });
    const a = await run(['--if-newer', '--install'], { ...linux, KOSMOS_AGENT_SESSION: 'someone' });
    assert.match(a.last, /^refused\tan agent/);
    fs.mkdirSync(path.join(HOME, 'logs'), { recursive: true });
    fs.writeFileSync(path.join(HOME, 'logs', 'install.started'), 'now\n');
    const busy = await run(['--if-newer', '--install'], linux);
    assert.match(busy.last, /^refused\tan update is already being installed/);
    assert.equal(ran(), '');
  } finally {
    fake.kill();
    fs.rmSync(path.join(HOME, 'board.pid'), { force: true });
    fs.rmSync(path.join(HOME, 'logs', 'install.started'), { force: true });
    fs.writeFileSync(MODE, 'connect\n');
  }
});

test('#7935: on Linux with the board stopped (mode run), the person running the verb installs; the Mac is still refused', { skip: SKIP_POSIX_SHELL }, async () => {
  const MODE = path.join(HOME, 'mode');
  try {
    fs.writeFileSync(MODE, 'run\n');
    fs.rmSync(path.join(HOME, 'board.pid'), { force: true });
    reset({ prod: '1.2.0' });
    const mac = await run(['--if-newer', '--install']);
    assert.match(mac.last, /^refused\t/, 'CONTROL: a stopped Mac board in run mode is still left to its board');
    reset({ prod: '1.2.0' });
    const r = await run(['--if-newer', '--install'], { KOSMOS_PLATFORM: 'Linux' });
    assert.equal(r.last, 'updated 1.2.0', r.stdout + r.stderr);
    assert.match(ran(), /^installer=setup base=\S+ pointer=prod channel=prod$/m);
  } finally {
    fs.writeFileSync(MODE, 'connect\n');
  }
});
