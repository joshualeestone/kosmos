'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #3660, end to end through the real server: Giddy Up on an install with a connected
 * model creates the setup guide ON that model; without the explicit test switch, a
 * dry-run board creates nothing (review round 2 measured test boards creating an
 * unasserted guide). RUNS THE REAL SERVER as a child process, every root sealed the
 * way server.projects.test.js seals them.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { stopBoard } = require('./test-support/board-child');
const { scaleBudget } = require('./test-support/eventually');

const REPO = __dirname;

function signIn(home) {
  // A signed-in default Claude account; the fake claude bin makes its liveness check pass.
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'guide-test@example.com' } }));
}

function sandbox({ signedIn = true } = {}) {
  const sb = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-3660-')));
  const home = path.join(sb, 'home');
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  if (signedIn) signIn(home);
  fs.writeFileSync(path.join(sb, 'panes.txt'), '');
  return { sb, home, data: path.join(sb, 'data') };
}

function boot(box, extraEnv) {
  const child = spawn(process.execPath, [...require('./test-support/faketmux-win').childArgs(), path.join(REPO, 'server.js')], {   // kosmos#8378: fake tmux's reads on Windows
    env: {
      PATH: process.env.PATH,
      HOME: box.home,
      PORT: '0',
      AGENT_WORKFORCE_HOME: box.home,
      AGENT_WORKFORCE_DATA: box.data,
      AGENT_WORKFORCE_WORKERS: path.join(box.sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: path.join(box.sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: path.join(box.sb, 'projects'),
      AGENT_WORKFORCE_CLAUDE_CONFIG: path.join(box.sb, 'claude-config.json'),
      AGENT_WORKFORCE_CLAUDE_BIN: require('./test-support/runnerstub').writeRunnerStub(path.join(box.sb, 'bin'), 'claude'),   // kosmos#8378: runnable on Windows too
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
      AGENT_WORKFORCE_BOARD_TOKEN_OFF_FOR_TESTS: '1',   // relay#928: a throwaway test board on Windows, which calls itself with no token
      AGENT_WORKFORCE_FAKE_PANES: path.join(box.sb, 'panes.txt'),
      AGENT_WORKFORCE_DRY_RUN: '1',
      /* #4253: this env is built by hand, so NODE_TEST_CONTEXT does not reach the
         board and its install ping would go to installkosmos.com on every run. */
      AGENT_WORKFORCE_CREATED_URL: 'http://127.0.0.1:9/api/created',
      AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback',
      AGENT_WORKFORCE_COMMUNITY_URL: 'http://127.0.0.1:9/',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let out = '';
    const t = setTimeout(() => { try { child.kill(); } catch { /* gone */ } reject(new Error('server never announced a port:\n' + out)); }, 15000);
    child.stdout.on('data', (b) => {
      out += b;
      const m = out.match(/http:\/\/[^\s]*?:(\d+)/);
      if (m) { clearTimeout(t); resolve({ child, base: `http://127.0.0.1:${m[1]}` }); }
    });
  });
}

const flagFile = (box) => path.join(box.data, 'Kosmos', 'setup-assistant.json');
const armFile = (box) => path.join(box.data, 'Kosmos', 'setup-assistant-armed.json');

/* #6432: the flag as a parsed object, or null while it is missing OR not yet whole. A reader that saw the file
   exist and parsed it at once failed with "Unexpected end of JSON input"; the inferred cause (not reproduced) is
   that it caught a write in progress. The board now saves it by rename, and this read keeps polling past a partial one rather than failing the test on it.
   The raw text is kept, so a flag that stays unparsable fails with its bytes, not as "never created".
   A return to in-place writing is caught by the "#6432 ATOMIC" test in engine.setup-assistant-3034.test.js. */
function readFlag(box) {
  let raw;
  try { raw = fs.readFileSync(flagFile(box), 'utf8'); } catch { return null; }
  try { return JSON.parse(raw); } catch { readFlag.lastRaw = raw; return null; }
}
const unparsed = () => (readFlag.lastRaw === undefined ? '' : ' (the flag was seen but never parsed: ' + JSON.stringify(readFlag.lastRaw) + ')');
/* One wait for the flag, starting with no remembered bytes, so a failure never reports an earlier wait's (or box's). */
function waitForFlag(box, ms) { readFlag.lastRaw = undefined; return waitFor(() => readFlag(box), scaleBudget(ms)); }

async function waitFor(fn, ms) {
  const until = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > until) return null;
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('#3660: Giddy Up with a connected model creates the setup guide on that model, once', async () => {
  const box = sandbox();
  let child;
  try {
    const booted = await boot(box, { AGENT_WORKFORCE_SETUP_GUIDE: 'on' });
    child = booted.child;
    const base = booted.base;
    assert.equal(fs.existsSync(flagFile(box)), false, 'CONTROL: no guide before Giddy Up (boot does not arm)');
    const r = await fetch(base + '/api/first-run/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 200);
    assert.ok(fs.existsSync(armFile(box)), 'Giddy Up did not arm the guide');
    const flag = await waitForFlag(box, 10000);
    assert.ok(flag, 'no guide was created after Giddy Up with a connected Claude account' + unparsed());
    assert.equal(flag.provider, 'anthropic', 'the guide was not created on the connected model');
    assert.equal(flag.via, 'first-run');
    assert.match(String(flag.name), /^josh$/i);
  } finally {
    if (child) await stopBoard(child);
    fs.rmSync(box.sb, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });   // kosmos#8378: Windows frees a stopped board's files a moment later (EPERM)
  }
});

test('#3660: a dry-run board creates no guide unless a test turns it on, even after Giddy Up', async () => {
  const box = sandbox();
  let child;
  try {
    const booted = await boot(box, {});
    child = booted.child;
    const base = booted.base;
    const r = await fetch(base + '/api/first-run/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 200);
    assert.ok(fs.existsSync(armFile(box)), 'CONTROL: the install is armed, so only the dry-run default can be what stops it');
    await new Promise((res) => setTimeout(res, 2500));
    assert.equal(fs.existsSync(flagFile(box)), false, 'a test board created a guide nobody asked for');
  } finally {
    if (child) await stopBoard(child);
    fs.rmSync(box.sb, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });   // kosmos#8378: Windows frees a stopped board's files a moment later (EPERM)
  }
});

test('#3660: a model connected AFTER Giddy Up is picked up by the sweep, and the guide is created on it', async () => {
  const box = sandbox({ signedIn: false });
  let child;
  try {
    const booted = await boot(box, { AGENT_WORKFORCE_SETUP_GUIDE: 'on', AGENT_WORKFORCE_GUIDE_SWEEP_MS: '300' });
    child = booted.child;
    const r = await fetch(booted.base + '/api/first-run/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 200);
    assert.ok(fs.existsSync(armFile(box)), 'Giddy Up did not arm');
    await new Promise((res) => setTimeout(res, 1200));
    assert.equal(fs.existsSync(flagFile(box)), false, 'CONTROL: no model yet, so no guide (the sweep has run several times)');
    signIn(box.home);   // they connect Claude later, from Settings
    const flag = await waitForFlag(box, 10000);
    assert.ok(flag, 'the sweep did not create the guide after a model was connected' + unparsed());
    assert.equal(flag.via, 'model-connected', 'created, but not by the sweep');
    assert.equal(flag.provider, 'anthropic');
  } finally {
    if (child) await stopBoard(child);
    fs.rmSync(box.sb, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });   // kosmos#8378: Windows frees a stopped board's files a moment later (EPERM)
  }
});
