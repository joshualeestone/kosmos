'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The runner routes (#979), driven against the real server.
 *
 * A separate file from `server.test.js` for the same reason as
 * `server.connect.test.js`: that file's blocks are a standing merge hazard,
 * and this feature can add a file instead of a conflict.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (the server fixes paths at
 * load), plus the two this feature adds: the managed runners dir, and the
 * codex override -- which resolveBin treats as AUTHORITATIVE, so pointing
 * it at a sandbox path is what makes present/absent deterministic here
 * (this Mac genuinely has a hand-installed codex at the legacy path).
 *
 *   node --test server.runners.test.js
 */

const SKIP_ECHO_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('it stands in the runner with /bin/echo, an absolute POSIX path Windows does not have; the route exists on Windows, so its coverage there is owed on kosmos#9262');   // kosmos#8378
const SKIP_FAKE_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('it stands in the agent runner with a shell script named as the real program, which Windows cannot run by name, so the board finds no runner there; the route exists on Windows, so its coverage there is owed on kosmos#9262');   // kosmos#8378
const SKIP_INSTALL_WIN = require('./test-support/skip-on-win32').skipOnWin32('it installs claude from the board, which the board refuses on Windows by design (installing from here is not supported on this kind of computer; openai, gemini and grok do install there)');   // kosmos#8378
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runner-routes-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
// #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too (a sandboxed board without it refuses
// every systemd call, so a create ends partial on a Linux runner). macOS and Windows never read it.
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners');
const MISSING_CODEX = path.join(SANDBOX, 'no-such-codex');
process.env.AGENT_WORKFORCE_CODEX_BIN = MISSING_CODEX; // absent by default; tests flip it

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  require('./engine/agystatus').resetForTests();   // #3568: no agy stub outlives this file
  server.closeAllConnections();
  server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function req(p, options) {
  const res = await fetch(base + p, options);
  return { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
}
const json = (r) => JSON.parse(r.body);

async function post(p, body, origin) {
  return req(p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: origin || base },
    body: JSON.stringify(body || {}),
  });
}

test('#979: GET /api/runners answers the documented shape, absent runner and honest numbers', async () => {
  const got = await req('/api/runners');
  assert.equal(got.status, 200);
  assert.match(got.type, /application\/json/);
  const r = json(got).runners;
  assert.ok(r.openai, 'the openai runner is listed');
  assert.equal(r.openai.present, false, 'the sandboxed override names a missing path, so absent');
  assert.equal(r.openai.bin, MISSING_CODEX, 'and the bin is the path the operator set, not a fallback');
  assert.equal(typeof r.openai.pinnedVersion, 'string');
  assert.ok(r.openai.downloadBytes === null || typeof r.openai.downloadBytes === 'number');
  assert.equal(r.openai.job, null, 'no install has run');
});

test('#979: a prototype-chain provider name in the URL is a refusal, not a job', async () => {
  const got = await post('/api/runners/constructor/install');
  assert.equal(got.status, 400);
  const j = json(got).job;
  assert.equal(j.phase, 'failed');
  assert.match(j.because, /do not know/);
  // The reason ALSO rides at top-level `error`, the field every screen's fetch
  // wrapper reads first. Without it the first-run GPT card said only "We could not
  // start that install." while the real reason sat unread at job.because.
  assert.equal(json(got).error, j.because);
});

test('#979: install on an already-present runner answers installed without a job or a download', { skip: SKIP_ECHO_RUNNER }, async () => {
  process.env.AGENT_WORKFORCE_CODEX_BIN = '/bin/echo'; // exists on every Mac
  try {
    const got = await post('/api/runners/openai/install');
    assert.equal(got.status, 200);
    assert.equal(json(got).job.phase, 'installed');
  } finally {
    process.env.AGENT_WORKFORCE_CODEX_BIN = MISSING_CODEX;
  }
});

test('#979: Add with the runner missing is a STRUCTURED refusal the screen can act on, never a silent no-op', async () => {
  const got = await post('/api/accounts/openai', { key: 'sk-test-not-a-real-key' });
  assert.equal(got.status, 400);
  const j = json(got);
  // The exact legacy sentence is load-bearing: the UI displays it
  // verbatim, so the on-screen wording must not change out from under
  // people until the flow binds the richer shape.
  assert.equal(j.error, 'we could not find the OpenAI runner on this computer, so there is nothing to sign in to');
  assert.equal(j.needsRunner, true);
  assert.equal(j.provider, 'openai');
});

test('#979: Add with the runner present passes the runner gate (no needsRunner in the answer)', { skip: SKIP_ECHO_RUNNER }, async () => {
  process.env.AGENT_WORKFORCE_CODEX_BIN = '/bin/echo';
  try {
    const got = await post('/api/accounts/openai', { key: 'sk-test-not-a-real-key' });
    // /bin/echo is not a real codex, so the add itself may still fail
    // downstream -- the assertion here is ONLY that the runner gate
    // opened: whatever came back, it is not the needs-install shape.
    const j = json(got);
    assert.equal(j.needsRunner, undefined, 'a present runner must never answer needsRunner');
  } finally {
    process.env.AGENT_WORKFORCE_CODEX_BIN = MISSING_CODEX;
  }
});

test('#979: POST /api/runners/claude/install is reachable and answers a refusal over HTTP', { skip: SKIP_INSTALL_WIN }, async () => {
  /* ⚠️ THE ROUTE IS NEWLY REACHABLE FOR claude (the path regex matches any
     lowercase name) and nothing exercised it: every other POST test uses
     openai or a bogus provider.

     🛑 AND THE OBVIOUS VERSION OF THIS TEST IS UNSAFE. Clearing the override
     so the vendor-external branch runs reaches the DEFAULT findElsewhere,
     which probes absolute machine paths and then `which claude` -- on any
     machine that has Claude installed (every fleet Mac) that answers with the
     OPERATOR'S REAL BINARY, which is not equal to the sandbox's canonical
     path, so the self-exclusion does not fire and the job LINKS the sandbox
     at the operator's live install and runs it. I wrote that version first
     and it returned 200 instead of the expected refusal, which is exactly how
     it announced itself.

     So this pins the route through the OVERRIDE arm instead: an override
     naming a path that does not exist. Same HTTP contract, same job shape,
     and it cannot touch anything outside the sandbox. The default probe stays
     covered by nothing, deliberately, and the plan says so. */
  const prev = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'no-such-claude');
  try {
    const got = await req('/api/runners/claude/install', { method: 'POST' });
    assert.equal(got.status, 400, 'a refusal is an HTTP refusal, not a success a screen could read as started');
    const body = json(got);
    assert.equal(body.job.phase, 'failed');
    assert.match(body.job.because, /AGENT_WORKFORCE_CLAUDE_BIN/, 'it names the variable a person must unset');
    assert.equal(body.job.receivedBytes, null, 'no invented byte count crosses the wire');
  } finally {
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
    else process.env.AGENT_WORKFORCE_CLAUDE_BIN = prev;
  }
});

test('#979: claude is listed beside openai with the documented shape (vendor-external kind)', { skip: SKIP_ECHO_RUNNER }, async () => {
  const got = await req('/api/runners');
  assert.equal(got.status, 200);
  const r = json(got).runners;
  assert.ok(r.claude, 'the claude runner is listed');
  // The harness sets AGENT_WORKFORCE_CLAUDE_BIN=/bin/echo, the same
  // authoritative override create.js's suites rely on, so present is true
  // and the bin names the operator-set path.
  assert.equal(r.claude.present, true);
  assert.equal(r.claude.bin, '/bin/echo');
  // A vendor-external entry makes NO pinned-version claim and invents no
  // download size: the version and its checksum are discovered from the
  // vendor's own manifest at install time, not frozen into our manifest.
  // Asserted as null, not undefined: an absence that does not survive
  // JSON.stringify cannot be told apart from a missing field by a screen.
  assert.equal(r.claude.pinnedVersion, null);
  assert.ok('pinnedVersion' in r.claude, 'the honest absence SURVIVES serialisation');
  assert.equal(r.claude.downloadBytes, null);
  assert.equal(r.claude.kind, 'vendor-external');
  assert.equal(r.openai.kind, 'tarball');
});

/* #3568: Gemini on a Google subscription (agy). GET says whether it is installed; POST .../check
   asks it one question and answers true / null (never a guessed "signed out"). */
test('#3568: /api/antigravity reports agy missing, and the check says so without running anything', async () => {
  const agystatus = require('./engine/agystatus');
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = path.join(SANDBOX, 'no-agy', 'agy');
  let ran = 0;
  agystatus.setRunnerForTests((b, done) => { ran += 1; done(null, 'ok'); });
  try {
    const g = await req('/api/antigravity');
    assert.equal(g.status, 200);
    assert.equal(json(g).installed, false);
    const c = await req('/api/antigravity/check', { method: 'POST' });
    assert.equal(c.status, 200);
    assert.equal(json(c).installed, false);
    assert.equal(ran, 0);
  } finally { delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; }
});

test('#3568: with agy installed, the check is signed in on "ok" and could-not-confirm otherwise', { skip: SKIP_FAKE_RUNNER }, async () => {
  const agystatus = require('./engine/agystatus');
  const dir = path.join(SANDBOX, 'agybin'); fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'agy'); fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = bin;
  try {
    assert.equal(json(await req('/api/antigravity')).installed, true);
    agystatus.setRunnerForTests((b, done) => done(null, 'ok'));
    assert.equal(json(await req('/api/antigravity/check', { method: 'POST' })).signedIn, true);
    agystatus.setRunnerForTests((b, done) => done(new Error('timed out'), ''));
    const r = json(await req('/api/antigravity/check', { method: 'POST' }));
    assert.equal(r.signedIn, null, 'a failed check must not read as signed out');
    assert.match(r.because, /may need signing in/);
  } finally { delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; }
});

test('#3568/#3998: POST /api/antigravity/signin and /install answer through the real routes, with their reasons', async () => {
  if (process.platform !== 'darwin') return;
  const agystatus = require('./engine/agystatus');
  const dir = path.join(SANDBOX, 'agyroutes'); fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'agy');
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = bin;
  try {
    // Not installed: the sign-in refuses with its reason, and install runs the installer.
    agystatus.allowSandboxInstallForTests(true);   // this test board is a sandbox by design
    let ran = 0;
    agystatus.setInstallerForTests((done) => { ran += 1; fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 }); done(null); });
    const o1 = await req('/api/antigravity/signin', { method: 'POST' });
    assert.equal(o1.status, 400);
    assert.match(json(o1).error, /not installed/);
    const i1 = await req('/api/antigravity/install', { method: 'POST' });
    assert.equal(i1.status, 200, i1.body);
    assert.deepEqual(json(i1), { ok: true, installed: true });
    assert.equal(ran, 1);
    // Installed: the hidden sign-in starts (its tmux side is engine/agysignin.test.js's; stood in here),
    // its state reads back, a code that is not one is refused, and stop ends it.
    const signin = require('./engine/agysignin');
    const calls = [];
    signin.setForTests({ tmux: (args) => { calls.push(args.join(' ')); if (args[0] === 'capture-pane') throw new Error('none'); return ''; },
      folderRoot: () => dir });
    try {
      const o2 = await req('/api/antigravity/signin', { method: 'POST' });
      assert.equal(o2.status, 200, o2.body);
      assert.equal(json(o2).state, 'starting');
      const id = json(o2).id;
      assert.match(String(id), /^[0-9a-f]{16}$/, 'start did not name its sign-in');
      assert.ok(calls.some((c) => c.startsWith('-f /dev/null new-session -d -s agy-signin') && c.endsWith("exec '" + bin + "'")), 'agy was not started in the hidden session: ' + calls.join(' | '));
      const s1 = await req('/api/antigravity/signin');
      assert.equal(json(s1).state, 'starting');
      assert.equal(json(s1).folder, undefined, 'the folder must not reach the screen');
      const c1 = await req('/api/antigravity/signin/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1', id }) });
      assert.equal(c1.status, 400, 'a code was accepted before Antigravity asked for one');
      const stopAs = (who) => req('/api/antigravity/signin/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: who }) });
      assert.equal((await stopAs('0000000000000000')).status, 409, 'another sign-in\'s Stop ended this one');
      const codeAs = await req('/api/antigravity/signin/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1', id: '0000000000000000' }) });
      assert.equal(codeAs.status, 409, 'a code for an ended sign-in is not a conflict like Stop\'s');
      // #4960: the person's answer to the terms: refused off the terms (400), and for another sign-in (409).
      const agreeAs = (who, dataUse) => req('/api/antigravity/signin/agree', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: who, dataUse }) });
      const a1 = await agreeAs(id, false);
      assert.equal(a1.status, 400, 'an answer to the terms was taken before Antigravity showed them');
      assert.match(json(a1).error, /not showing its terms/);
      assert.equal((await agreeAs('0000000000000000', false)).status, 409, 'an answer for another sign-in was not a conflict');
      assert.equal((await req('/api/antigravity/signin/agree')).status, 405, 'a GET on agree did something');
      assert.equal((await req('/api/antigravity/signin/nowhere')).status, 404, 'a GET on an unknown address should be a 404');
      assert.equal(json(await req('/api/antigravity/signin')).state, 'starting');
      const x = await stopAs(id);
      assert.equal(x.status, 200);
      assert.equal(json(await req('/api/antigravity/signin')).state, 'stopped');
      assert.equal((await req('/api/antigravity/signin/nowhere', { method: 'POST' })).status, 404);
      // #9809: /switch is the same start, marked as one that signs the earlier account out first; a plain start is not.
      assert.equal(json(o2).switching, undefined, 'CONTROL: a plain sign-in is not a switch');
      const w1 = await req('/api/antigravity/signin/switch', { method: 'POST' });
      assert.equal(w1.status, 200, w1.body);
      assert.equal(json(w1).switching, true, 'Use a different account did not start as a switch');
      assert.equal(json(w1).state, 'starting');
      assert.notEqual(json(w1).id, id, 'the switch did not start a sign-in of its own');
      assert.equal((await req('/api/antigravity/signin/switch')).status, 405, 'a GET on switch did something');
      assert.equal((await stopAs(json(w1).id)).status, 200);
      // Review 6: refused on Windows, which has no sign-out step; nothing is started.
      agystatus.setPlatformForTests('win32');
      try {
        const w2 = await req('/api/antigravity/signin/switch', { method: 'POST' });
        assert.equal(w2.status, 400, w2.body);
        assert.match(json(w2).error, /not available on Windows/);
        assert.equal(json(await req('/api/antigravity/signin')).state, 'stopped', 'a switch started on Windows');
      } finally { agystatus.setPlatformForTests(null); }
    } finally { signin.resetForTests(); }
    // CONTROL: a failed install is a 400 with its reason, not a 200.
    fs.rmSync(bin, { force: true });
    agystatus.setInstallerForTests((done) => done(new Error('curl: (6)')));
    const i2 = await req('/api/antigravity/install', { method: 'POST' });
    assert.equal(i2.status, 400);
    assert.match(json(i2).error, /did not finish/);
  } finally { delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; }
});

test('#3998: /api/accounts lists the Gemini subscription from the last confident answer, and forget removes it', async () => {
  if (process.platform !== 'darwin') return;   // offered only where agy runs
  const agystatus = require('./engine/agystatus');
  const dir = path.join(SANDBOX, 'agylast'); fs.mkdirSync(dir, { recursive: true });
  agystatus.setLastFileForTests(() => path.join(dir, 'last.json'));
  const rows = async () => (json(await req('/api/accounts')).accounts || []).filter((a) => a.authMode === 'antigravity');
  const bin = path.join(dir, 'agy');
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = bin;
  try {
    assert.deepEqual(await rows(), [], 'CONTROL: no row before any sign-in');
    agystatus.remember({ installed: true, signedIn: true });
    assert.deepEqual(await rows(), [], 'a row was listed for an Antigravity that is not installed');
    fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const r = await rows();
    assert.equal(r.length, 1, 'a signed-in subscription has no account row');
    assert.equal(r[0].provider, 'antigravity', 'a \'google\' row is an API key to every key path on the page');
    assert.equal(r[0].providerName, 'Gemini');
    assert.equal(r[0].dir, null, 'the row must not point at a key folder');
    /* kosmos#9809: the row names the Google account agy itself reports, and none when agy leaves nothing readable. */
    assert.equal(r[0].email, null, 'an address appeared with nothing of agy\'s to read it from');
    const agyaccount = require('./engine/agyaccount');
    const agyHome = path.join(dir, 'antigravity-cli'); fs.mkdirSync(path.join(agyHome, 'log'), { recursive: true });
    fs.writeFileSync(path.join(agyHome, 'log', 'cli-20261203_094549.log'), 'I1203 09:45:49.180163       1 server_oauth.go:226] OAuth: authenticated successfully as someone@example.com\n');
    agyaccount.setHomeForTests(agyHome);
    try { assert.equal((await rows())[0].email, 'someone@example.com', 'the row does not say which Google account'); }
    finally { agyaccount.setHomeForTests(null); }
    assert.equal(r[0].connection.state, 'connected');
    /* kosmos#9796: the record is only ever written by a check that asked Antigravity itself, so a fresh one IS a
       confirmation and reads green, with when; one a later check could not confirm reads grey again. */
    assert.equal(r[0].connection.badge, 'working', 'a sign-in Antigravity just confirmed read as unconfirmed (#9796)');
    assert.equal(r[0].connection.checkedLive, true);
    assert.ok(Number.isFinite(Date.parse(r[0].connection.checkedAt)), 'the row does not say when it was confirmed');
    agystatus.remember({ installed: true, signedIn: null });
    const doubted = await rows();
    assert.equal(doubted[0].connection.badge, 'signed_in_unverified', 'a check that could not confirm it left the row green');
    assert.ok(doubted[0].connection.lastCheckUnconfirmedAt, 'the row cannot say its last check failed');
    const f = await req('/api/antigravity/forget', { method: 'POST' });
    assert.equal(f.status, 200);
    assert.deepEqual(await rows(), [], 'forget left the row');
  } finally { agystatus.forget(); agystatus.setLastFileForTests(null); delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; }
});

test('#3998 round 15: a throw while starting the sign-in is a 500, not a board that goes down', async () => {
  if (process.platform !== 'darwin') return;
  const signin = require('./engine/agysignin');
  const agystatus = require('./engine/agystatus');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-start-throw-'));
  const bin = path.join(dir, 'agy'); fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = bin;
  // start() itself throws (round 18): the route's own catch must answer, not the engine's inner try.
  signin.setForTests({ folderRoot: () => dir, agyBin: () => { throw new Error('binPaths blew up'); } });
  try {
    assert.equal(agystatus.installed().installed, true, 'CONTROL: agy reads as installed');
    const r = await req('/api/antigravity/signin', { method: 'POST' });
    assert.equal(r.status, 500, 'a throw in start() was not answered by the route (' + r.status + ')');
    const alive = await req('/api/antigravity/signin');
    assert.equal(alive.status, 200, 'the board did not answer after the throw');
  } finally { signin.resetForTests(); delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#6004: POST /api/muse/install runs the installer once and answers installed; a failed install says why', { skip: process.platform !== 'darwin' && 'Meta Muse is Mac only' }, async () => {
  const museinstall = require('./engine/museinstall');
  const was = process.env.AGENT_WORKFORCE_MUSE;
  const wasBin = process.env.AGENT_WORKFORCE_MUSE_BIN;
  const bin = path.join(SANDBOX, 'museinst', 'muse');
  delete process.env.AGENT_WORKFORCE_MUSE;
  process.env.AGENT_WORKFORCE_MUSE_BIN = bin;
  museinstall.allowSandboxInstallForTests(true);
  let runs = 0;
  try {
    museinstall.setInstallerForTests((done) => { runs += 1; done(new Error('exit 1')); });
    const bad = await req('/api/muse/install', { method: 'POST' });
    assert.equal(bad.status, 400);
    assert.match(json(bad).error, /installer did not finish/);
    assert.equal(json(await req('/api/muse')).installed, false, 'a failed install read as installed');
    museinstall.setInstallerForTests((done) => { runs += 1; fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 }); done(null); });
    const ok = await req('/api/muse/install', { method: 'POST' });
    assert.equal(ok.status, 200);
    assert.deepEqual(json(ok), { ok: true, installed: true });
    assert.equal(json(await req('/api/muse')).installed, true, 'after the install /api/muse still says not installed');
    assert.equal(runs, 2);
  } finally {
    museinstall.resetForTests();
    if (was === undefined) delete process.env.AGENT_WORKFORCE_MUSE; else process.env.AGENT_WORKFORCE_MUSE = was;
    if (wasBin === undefined) delete process.env.AGENT_WORKFORCE_MUSE_BIN; else process.env.AGENT_WORKFORCE_MUSE_BIN = wasBin;
  }
});

test('#3939: with nothing set, a Mac board offers Meta Muse, and one without Muse Code says what to do', { skip: process.platform !== 'darwin' && 'Meta Muse is Mac only' }, async () => {
  const musestatus = require('./engine/musestatus');
  const was = process.env.AGENT_WORKFORCE_MUSE;
  const wasBin = process.env.AGENT_WORKFORCE_MUSE_BIN;
  delete process.env.AGENT_WORKFORCE_MUSE;
  process.env.AGENT_WORKFORCE_MUSE_BIN = path.join(SANDBOX, 'no-muse-here', 'muse');   // not on this computer
  try {
    assert.ok(!fs.existsSync(musestatus.offMarker()), 'control: no off marker in the sandbox');
    assert.deepEqual(json(await req('/api/muse')), { enabled: true, installed: false, because: musestatus.NOT_INSTALLED_BECAUSE, signedIn: false },
      'an ordinary Mac board does not offer Meta Muse');
    assert.match(musestatus.NOT_INSTALLED_BECAUSE, /Install it in Settings, AI Models/, 'the not-installed answer does not say what to do');
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_MUSE; else process.env.AGENT_WORKFORCE_MUSE = was;
    if (wasBin === undefined) delete process.env.AGENT_WORKFORCE_MUSE_BIN; else process.env.AGENT_WORKFORCE_MUSE_BIN = wasBin;
  }
});

test('#3939 slice 3: /api/muse is off with AGENT_WORKFORCE_MUSE=0; on, the sign-in starts, reads back, refuses another tab, and stops', { skip: process.platform !== 'darwin' && 'the Muse flag is Mac only' }, async () => {
  const dir = path.join(SANDBOX, 'museroutes'); fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'muse');
  fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  process.env.AGENT_WORKFORCE_MUSE_BIN = bin;
  process.env.AGENT_WORKFORCE_MUSE = '0';   // off is =0 since Muse is on by default on a Mac
  const signin = require('./engine/musesignin');
  const calls = [];
  signin.setForTests({ tmux: (args) => { calls.push(args.join(' ')); if (args[0] === 'capture-pane') throw new Error('none'); return ''; } });
  const xdg = process.env.XDG_CONFIG_HOME; delete process.env.XDG_CONFIG_HOME;   // Muse's file is read from the sandbox home only
  try {
    // Off: nothing but "not enabled", and a start is refused before anything runs.
    assert.deepEqual(json(await req('/api/muse')), { enabled: false });
    const off = await req('/api/muse/signin', { method: 'POST' });
    assert.equal(off.status, 400);
    assert.equal(json(off).error, signin.NOT_ON);
    assert.deepEqual(calls, [], 'tmux ran with the flag off');
    process.env.AGENT_WORKFORCE_MUSE = '1';
    const on = json(await req('/api/muse'));
    assert.deepEqual(on, { enabled: true, installed: true, because: null, signedIn: false });
    const o = await req('/api/muse/signin', { method: 'POST' });
    assert.equal(o.status, 200, o.body);
    const id = json(o).id;
    assert.match(String(id), /^[0-9a-f]{16}$/);
    assert.ok(calls.some((c) => c.startsWith('-f /dev/null new-session -d -s muse-signin') && c.includes('exec /bin/sh -c ') && c.includes(bin) && c.includes(' login;')), 'muse login was not started in the hidden session: ' + calls.join(' | '));
    assert.equal(json(await req('/api/muse/signin')).state, 'starting');
    const post = (p, who) => req(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: who }) });
    assert.equal((await post('/api/muse/signin/stop', '0000000000000000')).status, 409, 'another sign-in\'s Stop ended this one');
    assert.equal((await post('/api/muse/signin/retry', id)).status, 400, 'a retry was taken with no expired code');
    assert.equal((await post('/api/muse/signin/stop', id)).status, 200);
    assert.equal(json(await req('/api/muse/signin')).state, 'stopped');
    assert.equal((await req('/api/muse/signin/nowhere', { method: 'POST' })).status, 404);
  } finally { signin.resetForTests(); delete process.env.AGENT_WORKFORCE_MUSE; delete process.env.AGENT_WORKFORCE_MUSE_BIN; if (xdg !== undefined) process.env.XDG_CONFIG_HOME = xdg; }
});

/* kosmos#5953 slice 4: on Windows the sign-in route drives engine/win32musesignin.js (a pipe, no tmux); everywhere
   else, engine/musesignin.js. Both share NOT_ON's words, so the driver is told apart by which one's spawn seam a start
   reaches. On a Mac the Windows driver must never be reached (the control); on Windows CI it must be. */
test('kosmos#5953 slice 4: /api/muse/signin uses the Windows driver on Windows and only there', { skip: !['darwin', 'win32'].includes(process.platform) && 'a Mac or Windows host' }, async () => {
  const win = require('./engine/win32musesignin');
  const mac = require('./engine/musesignin');
  const gate = require('./engine/live-execution');
  const spawned = [];
  const tmuxed = [];
  win.setForTests({ enabled: () => true, museBin: () => ({ installed: true, bin: 'C:\\K\\muse.exe' }),
    spawn: (bin, args) => { spawned.push(args.join(' ')); throw Object.assign(new Error('no'), { code: 'ENOENT' }); } });
  mac.setForTests({ tmux: (args) => { tmuxed.push(args.join(' ')); throw new Error('none'); } });
  const was = process.env.AGENT_WORKFORCE_MUSE; process.env.AGENT_WORKFORCE_MUSE = '0';   // the Mac driver refuses at once
  gate.allowLiveExecution();
  try {
    const r = await req('/api/muse/signin', { method: 'POST' });
    assert.equal(r.status, 400, r.body);
    if (process.platform === 'win32') {
      assert.deepEqual(spawned, ['login'], 'the route did not start `muse login` through the Windows driver');
      assert.equal(json(r).error, win.COULD_NOT_START);
      assert.equal(json(await req('/api/muse/signin')).state, 'failed', 'GET did not read the Windows driver');
    } else {
      assert.deepEqual(spawned, [], 'the Windows driver was reached on a Mac');
      assert.equal(json(r).error, mac.NOT_ON, 'CONTROL: the Mac driver did not answer');
    }
  } finally {
    win.resetForTests(); mac.resetForTests(); gate.resetForTests();
    if (was === undefined) delete process.env.AGENT_WORKFORCE_MUSE; else process.env.AGENT_WORKFORCE_MUSE = was;
  }
});

/* kosmos#5953 slice 4: not installed, /api/muse says whether an install is under way (the page then says "being
   installed") and, on Windows only, the download's size (said before the press). Installed, neither is said. */
test('kosmos#5953 slice 4: /api/muse says an install is under way, and the Windows download size, only while not installed', { skip: !['darwin', 'win32'].includes(process.platform) && 'a Mac or Windows host' }, async () => {
  const musestatus = require('./engine/musestatus');
  const museinstall = require('./engine/museinstall');
  const real = { enabled: musestatus.enabled, installed: musestatus.installed };
  let here = false;
  musestatus.enabled = () => true;
  musestatus.installed = () => (here ? { installed: true, bin: 'x', because: null } : { installed: false, bin: null, because: musestatus.NOT_INSTALLED_BECAUSE });
  let finish;
  museinstall.setPlatformForTests('darwin');
  museinstall.allowSandboxInstallForTests(true);
  museinstall.setInstallerForTests((done) => { finish = () => { here = true; done(null); }; });
  const about = process.platform === 'win32' && process.arch === 'x64' ? { downloadAbout: museinstall.WIN32_DOWNLOAD_ABOUT } : {};
  const pinned = process.env.AGENT_WORKFORCE_MUSE_BIN; delete process.env.AGENT_WORKFORCE_MUSE_BIN;
  try {
    const base = { enabled: true, installed: false, because: musestatus.NOT_INSTALLED_BECAUSE, signedIn: false };
    assert.deepEqual(json(await req('/api/muse')), { ...base, ...about }, 'CONTROL: no install under way');
    const run = museinstall.install();
    assert.deepEqual(json(await req('/api/muse')), { ...base, installing: true, ...about }, 'an install under way was not said');
    finish();
    await run;
    // Review 1: a pinned copy (the press refuses) is told no size.
    here = false;
    process.env.AGENT_WORKFORCE_MUSE_BIN = 'C:\\elsewhere\\muse.exe';
    assert.deepEqual(json(await req('/api/muse')), base, 'a pinned copy was told a download size');
    delete process.env.AGENT_WORKFORCE_MUSE_BIN;
    here = true;
    assert.deepEqual(json(await req('/api/muse')), { enabled: true, installed: true, because: null, signedIn: false }, 'installed, it still spoke of installing');
  } finally {
    if (pinned === undefined) delete process.env.AGENT_WORKFORCE_MUSE_BIN; else process.env.AGENT_WORKFORCE_MUSE_BIN = pinned;
    if (finish) finish();   // a failed assertion must not leave the run pending (it held the file open until killed)
    musestatus.enabled = real.enabled; musestatus.installed = real.installed;
    museinstall.resetForTests();
  }
});

test('#3939 3c-2 / #4569: /api/accounts lists Meta Muse only when it is on and installed: green once seen working, red Not connected after a refusal', { skip: process.platform !== 'darwin' && 'the Muse flag is Mac only' }, async () => {
  const musestatus = require('./engine/musestatus');
  const dir = path.join(SANDBOX, 'museacct'); fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'muse');
  const rows = async () => (json(await req('/api/accounts')).accounts || []).filter((a) => a.authMode === 'muse');
  const clean = () => { fs.rmSync(musestatus.signedInMarker(), { force: true }); fs.rmSync(musestatus.eventsFolder(), { recursive: true, force: true }); };
  const xdg = process.env.XDG_CONFIG_HOME; delete process.env.XDG_CONFIG_HOME;   // Muse's own file from the sandbox home only
  process.env.AGENT_WORKFORCE_MUSE_BIN = bin;
  process.env.AGENT_WORKFORCE_MUSE = '0';   // off is =0 since Muse is on by default on a Mac
  try {
    clean();
    const t = Date.now() - 60000;
    musestatus.markKosmosSignedIn(t);
    fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    assert.deepEqual(await rows(), [], 'a Meta Muse row was listed with the flag off');
    process.env.AGENT_WORKFORCE_MUSE = '1';
    const r = await rows();
    assert.equal(r.length, 1, 'a signed-in Meta Muse has no account row');
    assert.equal(r[0].provider, 'meta');
    assert.equal(r[0].providerName, 'Meta');
    assert.equal(r[0].dir, null, 'the row must not point at a folder');
    /* #4569 (Josh, 10:47: "After I signed in I didn't get a green Signed In"): Kosmos's own sign-in is Meta
       accepting it, so it is green, with how long ago; slice 3c-2 had kept it muted. */
    assert.equal(r[0].connection.badge, 'working', 'Kosmos\'s own sign-in did not read green');
    assert.equal(r[0].connection.observedFrom, 'sign');
    assert.ok(r[0].connection.observedAgeMs >= 59000 && r[0].connection.observedAgeMs < 120000, 'the age is not the sign-in\'s: ' + r[0].connection.observedAgeMs);
    musestatus.markSignedOut(t + 1000);
    const out = await rows();
    assert.equal(out.length, 1, 'a refused sign-in vanished instead of reading Not connected (#4569)');
    assert.equal(out[0].connection.badge, 'rejected');
    assert.equal(out[0].connection.state, 'none');
    musestatus.markKosmosSignedIn(t + 2000);
    assert.equal((await rows())[0].connection.badge, 'working', 'CONTROL: a sign-in after the refusal is green again');
    clean();
    assert.deepEqual(await rows(), [], 'never signed in, and no refusal, still lists nothing');
    musestatus.markKosmosSignedIn(t + 3000);
    fs.rmSync(bin, { force: true });
    assert.deepEqual(await rows(), [], 'a row was listed for a Muse Code that is not installed');
    assert.equal((await req('/api/accounts')).status, 200, 'the rest of the list still answered');
  } finally { clean(); delete process.env.AGENT_WORKFORCE_MUSE; delete process.env.AGENT_WORKFORCE_MUSE_BIN; if (xdg !== undefined) process.env.XDG_CONFIG_HOME = xdg; fs.rmSync(dir, { recursive: true, force: true }); }
});
