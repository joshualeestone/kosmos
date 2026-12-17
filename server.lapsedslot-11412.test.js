'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11412: a label-less Gemini or Grok key add takes the first free work folder, and a folder that exists with no
 * key counts as free (a cancelled add leaves that shape). A key account whose key lapsed has the same shape, yet its
 * agents still name it, so a new key landing there would run those agents on another person's key and drop the old
 * account's name. The add must skip such a folder; a keyless folder nobody uses is still reused.
 *
 *   node --test server.lapsedslot-11412.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-lapsedslot-11412-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_GEMINI_HOME = path.join(SANDBOX, '.gemini');
process.env.AGENT_WORKFORCE_GROK_HOME = path.join(SANDBOX, '.grok');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
require('./test-support/faketmux-win').serveOnWindows();

const jobfix = require('./test-support/jobfixture');
const store = require('./engine/store');
const create = require('./engine/create');
const geminiAccounts = require('./engine/geminiaccounts');
const grokAccounts = require('./engine/grokaccounts');
const runners = require('./engine/runners');
const { start, server } = require('./server');

/* A stand-in grok for the subscription sign-in: it prints the device prompt and waits, so a sign-in stays pending on
   the folder it chose until it is cancelled. A shell script, so the sign-in arm skips on Windows (as
   server.grok-subscription-3391.test.js does). */
const FAKE_GROK = path.join(SANDBOX, 'fake-grok.sh');
fs.writeFileSync(FAKE_GROK, '#!/bin/bash\nprintf "\\nTo sign in, open this URL in your browser:\\n\\n  https://accounts.x.ai/oauth2/device?user_code=ZXCV-BNMM\\n"\nexec sleep 30\n', { mode: 0o755 });
const SKIP_FAKE_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('the stand-in grok is a shell script, which Windows cannot run by name');
const { eventually } = require('./test-support/eventually');

const _origResolveBin = runners.resolveBin;
runners.resolveBin = (p) => ({ present: true, bin: p === 'grok' ? FAKE_GROK : `/mock/${p}` });

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  runners.resolveBin = _origResolveBin;
  geminiAccounts.setFetcher(null); grokAccounts.setFetcher(null);
  try { server.close(); } catch { /* best effort */ }
});
test.afterEach(() => { geminiAccounts.setFetcher(null); grokAccounts.setFetcher(null); });

const post = (p, obj) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });

/** An agent of `runner` whose launch file names `configDir` as its account folder. */
function agentOn(name, runner, configDir) {
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  store.writeProfile(name, { role: 'writer' });
  const pp = jobfix.jobPath(name);
  fs.mkdirSync(path.dirname(pp), { recursive: true });
  fs.writeFileSync(pp, jobfix.jobFor(name, `/mock/${runner}`, '/bin/tmux', null, configDir, runner));
}

/** A lapsed key account: its folder and name are there, its key is gone. */
function lapsed(mod) {
  const spot = mod.nextWorkDir();
  fs.mkdirSync(spot.dir, { recursive: true });
  fs.writeFileSync(path.join(spot.dir, '.kosmos-name'), 'Old account');
  assert.equal(fs.existsSync(mod.keyFile(spot.dir)), false, 'CONTROL: the lapsed folder must hold no key');
  return spot;
}

/* First, while no work folder exists yet, so the only keyless folder is the one this test makes. */
test('#11412 nextWorkDir: inUse is asked only about an existing keyless folder, and true skips it', () => {
  for (const mod of [geminiAccounts, grokAccounts]) {
    const spot = mod.nextWorkDir();
    fs.mkdirSync(spot.dir, { recursive: true });
    const asked = [];
    const next = mod.nextWorkDir(undefined, (d) => { asked.push(d); return true; });
    assert.deepEqual(asked, [spot.dir], 'inUse must be asked about the keyless folder and nothing else');
    assert.notEqual(next.dir, spot.dir, 'a folder inUse called used was handed out');
    assert.equal(fs.existsSync(next.dir), false, 'the next slot should be a fresh folder');
    assert.equal(mod.nextWorkDir(undefined, () => false).dir, spot.dir, 'CONTROL: inUse false keeps the reuse');
    fs.rmSync(spot.dir, { recursive: true, force: true });
  }
});

test('#11412 gemini: a label-less add skips a lapsed account folder its agent still names, and keeps that name', async () => {
  geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const old = lapsed(geminiAccounts);
  agentOn('gem-lapsed-11412', 'gemini', old.dir);
  assert.equal(path.resolve(create.readJob('gem-lapsed-11412').configDir), path.resolve(old.dir), 'CONTROL: the agent must name the lapsed folder');
  const r = await post('/api/accounts/gemini/apikey', { key: 'AIzaSy-lapsed-slot-key-11412000' });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.notEqual(b.account.dir, old.dir, 'the new key landed in the folder the lapsed account\'s agent still uses');
  assert.equal(fs.existsSync(geminiAccounts.keyFile(old.dir)), false, 'a key was written into the lapsed folder');
  assert.equal(fs.readFileSync(path.join(old.dir, '.kosmos-name'), 'utf8'), 'Old account', 'the lapsed account lost its name');
});

test('#11412 grok: the same for a Grok key add', async () => {
  grokAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const old = lapsed(grokAccounts);
  agentOn('grok-lapsed-11412', 'grok', old.dir);
  const r = await post('/api/accounts/grok/apikey', { key: 'xai-lapsed-slot-key-11412000' });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.notEqual(b.account.dir, old.dir, 'the new key landed in the folder the lapsed account\'s agent still uses');
  assert.equal(fs.readFileSync(path.join(old.dir, '.kosmos-name'), 'utf8'), 'Old account', 'the lapsed account lost its name');
});

/* Runs after the two tests above on purpose: their lapsed folders sit before this one, so the add must walk past
   folders an agent names to reach a keyless folder nobody names. */
test('#11412 CONTROL: a keyless folder no agent names is still reused, and an agent of ANOTHER runner does not hold it', async () => {
  geminiAccounts.setFetcher(async () => ({ status: 200, body: {} }));
  const spot = geminiAccounts.nextWorkDir(undefined, () => true);   // a fresh folder, not the lapsed one above
  fs.mkdirSync(spot.dir, { recursive: true });
  agentOn('grok-elsewhere-11412', 'grok', spot.dir);   // a grok agent can never hold a gemini folder
  const r = await post('/api/accounts/gemini/apikey', { key: 'AIzaSy-free-slot-key-11412111' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).account.dir, spot.dir, 'a free keyless folder was skipped');
});

test('#11412 grok sign-in: a label-less subscription sign-in skips a lapsed account folder its agent still names', { skip: SKIP_FAKE_RUNNER }, async () => {
  grokAccounts.setGrokTimers({ forceKill: 200 });
  const GROK_WORK_ROOT = path.dirname(grokAccounts.nextWorkDir().dir);   // where the work folders live
  const old = lapsed(grokAccounts);
  agentOn('grok-signin-lapsed-11412', 'grok', old.dir);
  const r = await post('/api/accounts/grok/subscription/start', {});
  assert.equal(r.status, 200);
  const { sessionId } = await r.json();
  try {
    assert.equal(grokAccounts.isSignInPending(old.dir), false, 'the sign-in took the folder the lapsed account\'s agent still uses');
    const taken = grokAccounts.nextWorkDir(undefined, () => true);   // the first folder that does not exist yet
    const pendingOn = fs.readdirSync(GROK_WORK_ROOT).filter((n) => /^\.grok-work\d+$/.test(n)).map((n) => path.join(GROK_WORK_ROOT, n)).filter((d) => grokAccounts.isSignInPending(d));
    assert.equal(pendingOn.length, 1, 'exactly one work folder should hold the pending sign-in: ' + pendingOn.join(', '));
    assert.notEqual(pendingOn[0], taken.dir, 'CONTROL: the probe of the next free folder must not name the one the sign-in holds');
    assert.equal(fs.readFileSync(path.join(old.dir, '.kosmos-name'), 'utf8'), 'Old account', 'the lapsed account lost its name');
  } finally {
    await post('/api/accounts/grok/subscription/cancel', { sessionId });
  }
  // The cancel must end the stand-in grok, or it would outlive the test: wait until no work folder holds a sign-in.
  const anyPending = () => fs.readdirSync(GROK_WORK_ROOT).some((n) => /^\.grok-work\d+$/.test(n) && grokAccounts.isSignInPending(path.join(GROK_WORK_ROOT, n)));
  await eventually(anyPending, (pending) => !pending, { timeoutMs: 5000, stepMs: 50 });
});
