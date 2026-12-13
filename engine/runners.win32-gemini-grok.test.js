'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * The Gemini CLI and the Grok CLI install on Windows (#3713's Windows half).
 *
 * Measured on a Windows 11 box, 2026-09-25: xAI publishes @xai-official/grok-win32-x64 and
 * -win32-arm64 (one brotli-compressed grok.exe each), and Gemini's bundle runs on the node
 * Kosmos ships. Both installed through runners.install and answered --version there.
 *
 * The first block runs everywhere (platform and arch are parameters, so the win32 answer is
 * asserted from a Mac). The last block runs the real unpack with the Windows tar.exe and a
 * real prove through spawnTarget, and is skipped off win32.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { execFileSync, execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runners-win32-gg-'));
process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
delete process.env.AGENT_WORKFORCE_GEMINI_BIN;
delete process.env.AGENT_WORKFORCE_GROK_BIN;
const runners = require('./runners');
const platformGate = require('./platform');

/* #3795: a win32-shaped path handed to fs on macOS/Linux is ONE relative filename with
   backslashes in it, created in the cwd (the repo root), so arms that WRITE to such a path
   run on Windows only. This guard fails the file if any run leaves a backslash-named entry
   behind in the cwd, the leak that made clean validations record "dirty". */
const onWin = process.platform === 'win32';
const cwdBefore = new Set(fs.readdirSync(process.cwd()));
/* #5074: Windows can hold a just-run exe for a moment after it exits (the prove step runs a fresh copy of node.exe),
   so removals go through removeTree's retry. Without it, a passing test went red on its own last line. */
const { removeTree } = require('../test-support/remove-tree');
test.after(() => {
  try { removeTree(SANDBOX); } finally {
    const leaked = fs.readdirSync(process.cwd()).filter((n) => !cwdBefore.has(n) && n.includes('\\'));
    assert.deepEqual(leaked, [], 'win32-shaped paths leaked into the cwd as files');
  }
});
test.afterEach(() => runners.resetForTests());

const LEGACY_GEMINI = path.join(SANDBOX, 'legacy', 'gemini');
const LEGACY_GROK = path.join(SANDBOX, 'legacy', 'grok');
const clear = (p) => removeTree(path.join(runners.managedRoot(), p));

test('the keyed-runner gate lets Windows and Linux through for Gemini and Grok; the Claude link path stays darwin-only', () => {
  assert.equal(platformGate.canDownloadKeyedRunner('win32'), true);
  assert.equal(platformGate.canDownloadKeyedRunner('darwin'), true);
  assert.equal(platformGate.canDownloadKeyedRunner('linux'), true, '#5419 slice 2: Grok publishes Linux builds; Gemini is one tarball');
  for (const p of ['freebsd', 'aix', '', null]) assert.equal(platformGate.canDownloadKeyedRunner(p), false, String(p) + ' fails closed');
  assert.deepEqual(platformGate.KEYED_RUNNER_DOWNLOADS, ['darwin', 'win32', 'linux']);
  assert.ok(Object.isFrozen(platformGate.KEYED_RUNNER_DOWNLOADS));
  assert.equal(platformGate.canDownloadRunner('win32'), false, 'RUNNER_DOWNLOADS is unchanged');
  assert.match(runners.install('claude', { platform: 'win32' }).because, /not supported/);
});

test('manifestFor picks the Windows Grok build per CPU, and keeps one Gemini tarball with a .cmd name', () => {
  const x64 = runners.manifestFor('grok', 'win32', 'x64');
  const arm = runners.manifestFor('grok', 'win32', 'arm64');
  assert.match(x64.url, /grok-win32-x64-1\.0\.41\.tgz$/);
  assert.match(arm.url, /grok-win32-arm64-1\.0\.41\.tgz$/);
  assert.notEqual(x64.integrity, arm.integrity);
  for (const m of [x64, arm]) {
    assert.match(m.integrity, /^sha512-/);
    assert.equal(m.brotliFrom, 'bin/grok.exe.br');
    assert.equal(m.binInPackage, 'bin/grok.exe');
    assert.equal(m.binName, 'grok.exe');
    assert.equal(m.version, runners.MANIFEST.grok.version, 'one pinned release across platforms');
    assert.doesNotMatch(m.url, /darwin/);
  }
  assert.equal(x64.downloadBytes, 46487197);
  assert.equal(arm.downloadBytes, 41583124);
  // A CPU with no build gets the x64 entry, which the arch guard refuses by name.
  assert.equal(runners.manifestFor('grok', 'win32', 'ia32').arch, 'x64');
  const g = runners.manifestFor('gemini', 'win32', 'x64');
  assert.equal(g.url, runners.MANIFEST.gemini.url, 'the same bundle as the Mac');
  assert.equal(g.integrity, runners.MANIFEST.gemini.integrity);
  assert.equal(g.binName, 'gemini.cmd');
  assert.equal(g.launcher, 'node');
  // The Mac answers are untouched.
  assert.equal(runners.manifestFor('gemini', 'darwin', 'arm64'), runners.MANIFEST.gemini);
  assert.equal(runners.manifestFor('grok', 'darwin', 'arm64'), runners.MANIFEST.grok);
});

test('on win32 Grok is the exe inside its tree and Gemini is the .cmd launcher beside its tree', () => {
  const root = runners.managedRoot();
  assert.equal(runners.managedBin(runners.manifestFor('grok', 'win32', 'x64'), 'win32', 'grok'),
    path.win32.join(root, 'grok', 'pkg', 'bin', 'grok.exe'));
  assert.equal(runners.managedBin(runners.manifestFor('gemini', 'win32', 'x64'), 'win32', 'gemini'),
    path.win32.join(root, 'gemini', 'gemini.cmd'));
  assert.equal(runners.verifiedMarker('win32', 'grok'), path.win32.join(root, 'grok', '.verified'));
  assert.equal(runners.verifiedMarker('win32'), path.win32.join(root, 'openai', '.verified'), "codex's marker is where it always was");
});

test('an x64 Windows install of each passes the gate and starts downloading the Windows build', async () => {
  for (const p of ['gemini', 'grok']) {
    let fetchedUrl = null;
    const job = runners.install(p, {
      platform: 'win32', arch: 'x64', legacyBin: p === 'gemini' ? LEGACY_GEMINI : LEGACY_GROK,
      download: (url) => { fetchedUrl = url; return Promise.reject(Object.assign(new Error('offline in a test'), { code: 'ENOTFOUND' })); },
    });
    assert.notEqual(job.phase, 'failed', p + ': not refused at the gate: ' + (job.because || ''));
    await job.settled;
    assert.equal(fetchedUrl, runners.manifestFor(p, 'win32', 'x64').url, p + ': the Windows build was fetched');
    assert.match(job.because, /could not reach the download server/, p + ': a network failure is said plainly');
  }
});

test('a Windows CPU with no published Grok build is refused by name before a byte moves', () => {
  let fetched = false;
  const job = runners.install('grok', { platform: 'win32', arch: 'ia32', legacyBin: LEGACY_GROK, download: () => { fetched = true; return Promise.resolve(); } });
  assert.equal(job.phase, 'failed');
  assert.match(job.because, /is x64 and this computer is ia32/);
  assert.equal(fetched, false);
});

test('winNodeLauncher: a CRLF .cmd that records its node and script, runs node on the bundle, and doubles a percent', () => {
  const text = runners.winNodeLauncher('C:\\Program Files\\Kosmos 100%\\runtime\\node.exe', 'bundle/gemini.js');
  assert.ok(text.includes('\r\n'), 'CRLF');
  assert.doesNotMatch(text.replace(/\r\n/g, ''), /\n/, 'no bare LF');
  assert.match(text, /^@echo off\r\n/);
  assert.ok(text.includes('rem kosmos-node: "C:\\\\Program Files\\\\Kosmos 100%\\\\runtime\\\\node.exe"'), 'the node, JSON-encoded');
  assert.ok(text.includes('rem kosmos-script: "bundle/gemini.js"'));
  assert.ok(text.includes('"C:\\Program Files\\Kosmos 100%%\\runtime\\node.exe" "%~dp0pkg\\bundle\\gemini.js" %*'), 'the percent is doubled for cmd');
  assert.ok(text.includes('exit /b 127'), 'no node: a clear exit, not a hang');
});

test('spawnTarget: node on the bundle for our .cmd launcher; the plain file for everything else', () => {
  const dir = path.join(SANDBOX, 'st');
  fs.mkdirSync(dir, { recursive: true });
  const cmd = path.join(dir, 'gemini.cmd');
  fs.writeFileSync(cmd, runners.winNodeLauncher(process.execPath, 'bundle/gemini.js'));
  const t = runners.spawnTarget(cmd, 'win32');
  assert.equal(t.file, process.execPath, 'the recorded node, still there');
  assert.deepEqual(t.args, [path.win32.join(path.win32.dirname(cmd), 'pkg', 'bundle', 'gemini.js')]);
  // A recorded node that has gone falls back to the node this process runs on.
  fs.writeFileSync(cmd, runners.winNodeLauncher(path.join(dir, 'gone', 'node.exe'), 'bundle/gemini.js'));
  assert.equal(runners.spawnTarget(cmd, 'win32', 'C:\\k\\runtime\\node.exe').file, 'C:\\k\\runtime\\node.exe');
  // Not ours, not a .cmd, or not Windows: spawned exactly as given.
  const other = path.join(dir, 'other.cmd');
  fs.writeFileSync(other, '@echo off\r\necho hi\r\n');
  assert.deepEqual(runners.spawnTarget(other, 'win32'), { file: other, args: [] });
  assert.deepEqual(runners.spawnTarget('C:\\x\\grok.exe', 'win32'), { file: 'C:\\x\\grok.exe', args: [] });
  assert.deepEqual(runners.spawnTarget(cmd, 'darwin'), { file: cmd, args: [] });
});

test('on win32 a Gemini or Grok that exists but carries no verified marker is not present', { skip: !onWin && 'win32 only: it writes to win32-shaped paths (#3795)' }, () => {
  for (const p of ['gemini', 'grok']) {
    clear(p);
    const m = runners.manifestFor(p, 'win32', 'x64');
    const bin = runners.managedBin(m, 'win32', p);
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, p === 'gemini' ? runners.winNodeLauncher(process.execPath, m.binInPackage) : 'x', { mode: 0o755 });
    const legacyBin = p === 'gemini' ? LEGACY_GEMINI : LEGACY_GROK;
    assert.equal(runners.resolveBin(p, { platform: 'win32', arch: 'x64', legacyBin }).present, false, p + ': no marker, not present');
    fs.writeFileSync(runners.verifiedMarker('win32', p), `${m.version} ${m.binInPackage}\n`);
    const r = runners.resolveBin(p, { platform: 'win32', arch: 'x64', legacyBin });
    assert.deepEqual({ present: r.present, managed: r.managed, bin: r.bin }, { present: true, managed: true, bin }, p + ': vouched for, present');
    fs.writeFileSync(runners.verifiedMarker('win32', p), `0.0.1 ${m.binInPackage}\n`);
    assert.equal(runners.resolveBin(p, { platform: 'win32', arch: 'x64', legacyBin }).present, false, p + ': a marker for another build vouches for nothing');
    clear(p);
  }
});

/* ------------------------------------------------------------------------- */
/* The real Windows pipeline: tar.exe, the brotli expand, the .cmd launcher, and a real prove. */

function winFixture(files) {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'fix-'));
  for (const [rel, bytes] of files) {
    const abs = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bytes);
  }
  const tgz = path.join(dir, 'fixture.tgz');
  execFileSync(runners.tarBin('win32'), ['-czf', tgz, '-C', dir, 'package']);
  const integrity = 'sha512-' + crypto.createHash('sha512').update(fs.readFileSync(tgz)).digest('base64');
  return { tgz, integrity };
}

/* kosmos#10735: the Grok install test once ran 73 s against CI's 60 s limit (it usually takes about 4), and nothing
   said which step was slow. It keeps a timeline: each step, each install phase, and any stretch over a second in
   which this file's event loop did not run (a synchronous step holding it). Since the Grok fixture moved into a hook
   (kosmos#10735), the hook keeps its own timeline, which opens the test's. The test prints the timeline once,
   as a MEASURED line (tools/windows-tests.js copies those into the CI log, on a pass too): when it ends, or when it
   is cancelled by a time-out, whichever comes first. */
function timeline() {
  const t0 = Date.now();
  const steps = [];
  const mark = (what) => steps.push((Date.now() - t0) + ' ms ' + what);
  let last = Date.now();
  const beat = setInterval(() => { const now = Date.now(); if (now - last > 1000) mark('event loop held ' + (now - last) + ' ms'); last = now; }, 100);
  beat.unref();   // never what keeps the file running
  let phase;
  const watch = (job) => {
    const look = setInterval(() => { if (job.phase !== phase) { phase = job.phase; mark('phase ' + phase); } }, 50);
    look.unref();
    Promise.resolve(job.settled).then(() => { clearInterval(look); phase = job.phase; mark('settled: ' + job.phase); }, () => { clearInterval(look); mark('settled with an error'); });
  };
  const stop = () => clearInterval(beat);
  const said = () => steps.join(' | ') + (phase ? ' | last phase seen: ' + phase : '');
  let told = false;
  const tell = (how) => { if (told) return; told = true; mark(how); console.log('MEASURED: kosmos#10735 Grok install test ' + how + ': ' + said()); };
  return { mark, watch, stop, said, tell };
}
// Copied asynchronously, as a real download is: the Grok archive is about 42 MB, and a synchronous copy of it holds this
// file's event loop on a slow disk (kosmos#10735). The copy takes as long either way; its timers can run during it.
const downloadFrom = (src) => (url, file, job) => {
  const size = fs.statSync(src).size;
  job.totalBytes = size; job.receivedBytes = size;
  return fs.promises.copyFile(src, file);
};

/* kosmos#10735, measured on twelve green Windows runs of main (2026-12-12): the Grok fixture took 1.6 to 2.5 s on
   eleven and 18.2 s on one (writing its 42 MB file 13.5 s of that, tar.exe 3.8 s), while the rest, the copy and the
   install, took 1.7 to 2.7 s on the eleven and 5.3 s on the slow one. The fixture is setup, not what the test is
   about, so it is built here with its own budget (a hook's timeout replaces --test-timeout for that hook, measured on
   node 26, which .github/workflows/windows.yml pins) and the test's 60 s times only the copy and the install. An
   error in the hook is kept, not thrown, and the Grok test fails on it, naming it, so the file's other tests are not
   failed by it. Running out of the hook's own budget still fails every test in the file, as any timed-out hook does;
   tar is boxed at two minutes, so only the synchronous steps could get there. On Windows the fixture is built for
   every run of this file, a --test-name-pattern run of the Gemini tests too. Its steps, with the event-loop stalls
   timeline() sees, are printed as their own MEASURED line when it ends, and the hook prints its steps so far if it is
   still running 30 s before its budget (or as soon as a synchronous step that ran past that point ends; a hook's own
   signal is not aborted by its time-out, measured). They also open the test's timeline line, on their own clock. */
let grokFixture = null;
let grokSetup = null;
let grokSetupError = '';
test.before(async () => {
  if (!onWin) return;
  grokSetup = timeline();
  // Its own line, so the outcome's tell() below still prints after it.
  const late = setTimeout(() => console.log('MEASURED: kosmos#10735 Grok install test setup still running: ' + grokSetup.said()), 10 * 60000 - 30000);
  late.unref();
  try {
    // The "grok.exe" is a copy of this node.exe, compressed as the vendor ships it; the real
    // prove runs it with --version, which node answers.
    const br = zlib.brotliCompressSync(fs.readFileSync(process.execPath), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } });
    grokSetup.mark('brotli compress done (' + br.length + ' bytes)');
    const dir = fs.mkdtempSync(path.join(SANDBOX, 'fix-'));
    fs.mkdirSync(path.join(dir, 'package', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'package', 'bin', 'grok.exe.br'), br);
    grokSetup.mark('fixture files written');
    const tgz = path.join(dir, 'fixture.tgz');
    // The same two-minute box as the product's own tar call in runners.js.
    await new Promise((resolve, reject) => execFile(runners.tarBin('win32'), ['-czf', tgz, '-C', dir, 'package'],
      { timeout: 120000, windowsHide: true }, (err) => (err ? reject(err) : resolve())));
    grokSetup.mark('tar.exe -czf done');
    const integrity = 'sha512-' + crypto.createHash('sha512').update(fs.readFileSync(tgz)).digest('base64');
    grokSetup.mark('hashed');
    grokFixture = { tgz, integrity };
  } catch (err) {
    // On one line (a MEASURED line ends at a line break), and saying when it was the two-minute box that killed tar.
    grokSetupError = String((err && err.message) || err).replace(/\r?\n/g, ' / ')
      + (err && err.killed ? ' (killed' + (err.signal ? ' by ' + err.signal : '') + ', past its two-minute box)' : '');
    grokSetup.mark('failed: ' + grokSetupError);
  } finally {
    clearTimeout(late);
    grokSetup.tell(grokFixture ? 'setup done' : 'setup failed');
    grokSetup.stop();
  }
}, { timeout: 10 * 60000 });

test('win32: Grok unpacks with tar.exe, expands grok.exe.br, proves, and is vouched for', { skip: !onWin && 'win32 only' }, async (t) => {
  const tl = timeline();
  tl.mark('setup, on its own clock: [' + (grokSetup ? grokSetup.said() : 'not run') + ']');
  // node also aborts the signal when a test ends normally; by then tell() has already run, so this says nothing.
  t.signal.addEventListener('abort', () => tl.tell('cancelled'));
  try {
    assert.ok(grokFixture, 'the Grok fixture was not built (' + (grokSetupError || 'no error kept') + '); ' + tl.said());
    clear('grok');
    tl.mark('cleared');
    const { tgz, integrity } = grokFixture;
    const job = runners.install('grok', { legacyBin: LEGACY_GROK, download: downloadFrom(tgz), integrity });
    tl.watch(job);
    await job.settled;
    assert.equal(job.phase, 'installed', (job.because || '') + '; ' + tl.said());
    assert.equal(job.proved, process.version, 'the expanded exe is the one that ran; ' + tl.said());
    const r = runners.resolveBin('grok', { legacyBin: LEGACY_GROK });
    assert.deepEqual({ present: r.present, managed: r.managed }, { present: true, managed: true });
    assert.equal(r.bin, path.join(runners.managedRoot(), 'grok', 'pkg', 'bin', 'grok.exe'));
    assert.equal(fs.existsSync(path.join(runners.managedRoot(), 'grok', 'pkg', 'bin', 'grok.exe.br')), false, 'the compressed copy is not kept');
    assert.ok(fs.existsSync(runners.verifiedMarker('win32', 'grok')));
    clear('grok');
  } finally { tl.tell('ended'); tl.stop(); }
});

test('win32: Gemini installs as gemini.cmd, proved by running node on its bundle', { skip: !onWin && 'win32 only' }, async () => {
  clear('gemini');
  const { tgz, integrity } = winFixture([['package/bundle/gemini.js', "console.log('0.61.0-fixture ' + process.argv.slice(2).join(' '));\n"]]);
  const job = runners.install('gemini', { legacyBin: LEGACY_GEMINI, download: downloadFrom(tgz), integrity, nodeBin: process.execPath });
  await job.settled;
  assert.equal(job.phase, 'installed', job.because || '');
  assert.equal(job.proved, '0.61.0-fixture --version');
  const r = runners.resolveBin('gemini', { legacyBin: LEGACY_GEMINI });
  assert.equal(r.present, true);
  assert.equal(r.bin, path.join(runners.managedRoot(), 'gemini', 'gemini.cmd'));
  // The launcher also works for a person, through cmd.
  const viaCmd = execFileSync('cmd.exe', ['/d', '/c', r.bin, 'hello'], { encoding: 'utf8' }).trim();
  assert.equal(viaCmd, '0.61.0-fixture hello');
  clear('gemini');
});

test('win32: a Gemini bundle that does not run is never left present, launcher and tree both gone', { skip: !onWin && 'win32 only' }, async () => {
  clear('gemini');
  const { tgz, integrity } = winFixture([['package/bundle/gemini.js', 'process.exit(3);\n']]);
  const job = runners.install('gemini', { legacyBin: LEGACY_GEMINI, download: downloadFrom(tgz), integrity, nodeBin: process.execPath });
  await job.settled;
  assert.equal(job.phase, 'failed');
  assert.match(job.because, /did not run on this computer/);
  assert.equal(runners.resolveBin('gemini', { legacyBin: LEGACY_GEMINI }).present, false);
  assert.equal(fs.existsSync(path.join(runners.managedRoot(), 'gemini', 'gemini.cmd')), false);
  assert.equal(fs.existsSync(runners.verifiedMarker('win32', 'gemini')), false);
  clear('gemini');
});
