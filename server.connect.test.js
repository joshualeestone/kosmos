'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The connect routes, driven against the real server.
 *
 * A separate file from `server.test.js` for the same reason as
 * `server.projects.test.js`: that file's blocks are a standing merge hazard,
 * and this feature can add a file instead of a conflict.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE, plus one this feature adds: the
 * Claude config. `subscription` fixes its path at load and the real file is
 * the operator's live account -- and `connect.start()` DECIDES things by
 * reading it, so an unsandboxed run would decide from the operator's reality.
 * DRY_RUN is armed so nothing here can run a real program.
 *
 *   node --test server.connect.test.js
 */

const SKIP_WIN_SIGNIN = require('./test-support/skip-on-win32').skipOnWin32('these arms check the sign-in Kosmos launches in tmux, through a fake tmux that is a shell script; on Windows the sign-in runs through engine/win32signin.js instead, which engine/connect.win32signin.test.js covers');   // kosmos#8378
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-connect-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;   // kosmos#8378: os.homedir() reads USERPROFILE on Windows, not HOME
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects'); // sandboxed whole (#634)
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
/* Both sandbox knobs travel together (#527): the scoped check resolves
   the DEFAULT account's record through accounts, whose HOME is its own
   seam; without this, a future default-dir scoped check in this file
   would read the operator's real ~/.claude.json while believing itself
   sandboxed. */
process.env.AGENT_WORKFORCE_HOME = HOME;
// The two sandbox seams travel together (launchSignin warns loudly otherwise,
// and a warning that fires on every green run trains people to ignore it).
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
// `/bin/echo` exists and is executable, which is all "Claude is installed"
// means to `start` -- so no test here ever reaches the download path.
// kosmos#8378: Windows has no /bin/echo, so there the stand-in is node itself, which is a runnable file the same way.
process.env.AGENT_WORKFORCE_CLAUDE_BIN = process.platform === 'win32' ? process.execPath : '/bin/echo';
/* ⚠️ A FAKE TMUX, NOT /bin/echo (#332). echo stubbed the writes and printed
   its arguments to the reads, which the parser refused, so every read fell
   through to the real tmux on the PATH and these tests measured the
   operator's live fleet. The fake answers reads from fixtures (none set here:
   an empty board) and echoes everything else, so write-side receipts hold. */
process.env.AGENT_WORKFORCE_TMUX_BIN = require('node:path').join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
/* #4309: never run the host's gh or vercel with this sandbox as HOME (see test-support/nohostcli.js). */
const hostClis = require('./test-support/nohostcli').sandboxHostClis(SANDBOX);

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const connect = require('./engine/connect');
// #5419: download() and sign-in refuse on a real Linux host with no tmux; pinned to "present" so a Linux box without
// tmux still runs these tests for what they name.
connect.setTmuxCheckForTests(() => false);
connect.setMuslLibsCheckForTests(() => false);   // #5419: nor the host's musl libraries
const accounts = require('./engine/accounts');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await connect.cancel().catch(() => {});
  connect.resetForTests();
  server.closeAllConnections();
  server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

/* kosmos#8378: every request asks for its own connection (connection: close). On the Windows runner a request
   reset (ECONNRESET), each time on the test after a skipped one; a reused keep-alive socket the board had closed is the
   likely cause (kosmos#9282): with a fresh connection per request, no request reset in runner passes 11 and 12. */
async function req(p, options) {
  const o = options || {};
  const res = await fetch(base + p, { ...o, headers: { ...(o.headers || {}), connection: 'close' } });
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

const CONNECTED_CONFIG = {
  oauthAccount: {
    organizationType: 'claude_max',
    billingType: 'stripe_subscription',
    organizationRateLimitTier: 'default_claude_max_20x',
  },
};

/* kosmos#8378: a pid that is not this process and is alive while the test runs. pid 1 off Windows, as before (on a
   Mac the probe meets EPERM there, which reads as alive); Windows has no pid 1, so there it is the process that started
   this one. */
const ALIVE_PID = process.platform === 'win32' ? process.ppid : 1;

test('the state route answers idle before anything has happened', async () => {
  const got = await req('/api/connect');
  assert.match(got.type, /application\/json/);
  assert.equal(got.status, 200);
  assert.equal(json(got).phase, 'idle');
});

test('the state route never 500s, even when the engine itself throws', async () => {
  /**
   * ⚠️ Same contract as /api/machine: a state question always gets an answer.
   * Proven by making the engine throw, not by trusting the catch to be there.
   */
  const real = connect.state;
  connect.state = () => { throw new Error('engine on fire'); };
  try {
    const got = await req('/api/connect');
    assert.equal(got.status, 200, 'a state question was answered with an error status');
    // `unsure`, not `stuck`: the page paints stuck as a failed ATTEMPT, and
    // an engine crash is "we cannot tell", which is a third answer.
    assert.equal(json(got).phase, 'unsure');
    assert.match(json(got).tail, /engine on fire/, 'the reason was swallowed');
  } finally {
    connect.state = real;
  }
});

test('every connect write is a POST behind the cross-site guard', async () => {
  // ⚠️ /start DOWNLOADS AND RUNS SOFTWARE. Without the guard, any website you
  // visit could make this machine fetch and execute a binary.
  for (const p of ['/api/connect/start', '/api/connect/code', '/api/connect/cancel']) {
    const cross = await post(p, {}, 'https://example.com');
    assert.equal(cross.status, 403, `${p} accepted a cross-site POST`);
  }
});

test('a code with no flow running is refused with the reason', async () => {
  const got = await post('/api/connect/code', { code: 'abCD1234#efGH5678' });
  assert.equal(got.status, 409);
  assert.match(json(got).error, /not running/);
});

test('the page and the engine agree on which phases are active', () => {
  /**
   * ⚠️ `frConnActive` is a hand copy of the engine's ACTIVE_PHASES (one-file
   * page, no imports). The drift consequence is named in both comments: a
   * phase added to the engine and missed in the page becomes a panel-less
   * state whose watcher stops polling -- a frozen screen. This is the test
   * those comments ask for.
   */
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const m = raw.match(/function frConnActive[\s\S]*?return \[([\s\S]*?)\]\.includes/);
  assert.ok(m, 'frConnActive (or its list) vanished from the page');
  const pageList = m[1].match(/'[^']+'/g).map((s) => s.slice(1, -1)).sort();
  assert.deepEqual(pageList, [...connect.ACTIVE_PHASES].sort(),
    'the page and the engine disagree about which phases are live');
});

test('a live record from ANOTHER process is reported as it stands, not as interrupted', () => {
  /**
   * ⚠️ "Another pid" is not "a dead pid". ALIVE_PID is alive while this test
   * runs, so a mid-flight record carrying it must keep its phase; only a
   * pid the kernel says is gone earns the interrupted verdict.
   */
  connect.resetForTests();
  const file = connect.STATE_FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, JSON.stringify({
      phase: 'downloading', progress: { got: 5, total: 10 }, pid: ALIVE_PID,
      updatedAt: new Date().toISOString(),
    }));
    assert.equal(connect.state().phase, 'downloading',
      'a live flow in another process was declared interrupted from pid inequality alone');

    // ⚠️ But a live pid with an HOUR-stale record is a recycled pid, not a
    // flow: without the freshness bound, that record renders as live progress
    // nobody is moving, forever.
    fs.writeFileSync(file, JSON.stringify({
      phase: 'downloading', progress: { got: 5, total: 10 }, pid: ALIVE_PID,
      updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    }));
    assert.equal(connect.state().phase, 'interrupted',
      'an hour-dead record with a recycled pid was reported as live progress');

    // ⚠️ And NO timestamp fails CLOSED. The first version leaned on
    // Date.parse coercion and would have failed OPEN into "live forever" if
    // the parse ever changed; the comment records the rule, this pins it.
    fs.writeFileSync(file, JSON.stringify({
      phase: 'downloading', progress: { got: 5, total: 10 }, pid: ALIVE_PID,
    }));
    assert.equal(connect.state().phase, 'interrupted',
      'a live-pid record with no timestamp at all was treated as a live foreign flow');

    fs.writeFileSync(file, JSON.stringify({
      phase: 'downloading', progress: { got: 5, total: 10 }, pid: 999999999,
      updatedAt: new Date().toISOString(),
    }));
    // CONTROL: the dead-pid case still earns the verdict.
    assert.equal(connect.state().phase, 'interrupted');
  } finally {
    fs.rmSync(file, { force: true });
    connect.resetForTests();
  }
});

test('cancel refuses to destroy a LIVE flow belonging to another process', () => {
  /**
   * ⚠️ `state()` deliberately reports a second server's live flow as it
   * stands; a cancel posted to the WRONG server must then refuse to kill
   * that flow's session and clobber its record -- the reporting side and the
   * destructive side must agree about whose flow it is. ALIVE_PID is
   * alive; the fresh timestamp makes it a live flow.
   */
  connect.resetForTests();
  const file = connect.STATE_FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const record = {
    phase: 'downloading', progress: { got: 5, total: 10 }, pid: ALIVE_PID,
    updatedAt: new Date().toISOString(),
  };
  return (async () => {
    try {
      fs.writeFileSync(file, JSON.stringify(record));
      const st = await connect.cancel();
      assert.equal(st.phase, 'downloading',
        'cancel on the non-owning server reported it had cancelled a flow it does not own');
      const after = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(after.phase, 'downloading',
        'cancel on the non-owning server clobbered the owner\'s live record');

      // CONTROL: the same record from a DEAD pid is the orphan case, and
      // cancel must clean that one.
      fs.writeFileSync(file, JSON.stringify({ ...record, pid: 999999999 }));
      const st2 = await connect.cancel();
      assert.equal(st2.phase, 'idle', 'the orphan case stopped being cleanable');
    } finally {
      // the second cancel rewrote the file to idle; remove it for later tests
      fs.rmSync(file, { force: true });
      connect.resetForTests();
    }
  })();
});

test('start also refuses to clobber a LIVE flow belonging to another process', async () => {
  /**
   * ⚠️ Start is a write path too: without the same refusal cancel carries, a
   * start on the non-owning server wrote IDLE over the owner's live record
   * and then killed the shared-named session out from under it.
   */
  connect.resetForTests();
  const file = connect.STATE_FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const record = {
    phase: 'signin-awaiting-code', url: 'https://claude.com/oauth?x=1', pid: ALIVE_PID,
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(file, JSON.stringify(record));
    const st = await connect.start();
    assert.equal(st.phase, 'signin-awaiting-code',
      'start on the non-owning server did not report the owner\'s flow');
    const after = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(after.phase, 'signin-awaiting-code',
      'start on the non-owning server clobbered the owner\'s live record');
    assert.equal(after.pid, ALIVE_PID, 'the record changed hands');
  } finally {
    fs.rmSync(file, { force: true });
    connect.resetForTests();
  }
});

test('a code posted to the non-owning server is refused with the TRUE sentence', () => {
  /**
   * ⚠️ state() on this server reports the other server's live paste prompt,
   * so the UI renders a paste box here -- and "the sign-in is not running"
   * would then be a false sentence. The refusal must say where the code
   * actually goes.
   */
  connect.resetForTests();
  const file = connect.STATE_FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, JSON.stringify({
      phase: 'signin-awaiting-code', url: 'https://claude.com/oauth?x=1', pid: ALIVE_PID,
      updatedAt: new Date().toISOString(),
    }));
    const put = connect.submitCode('abCD1234#efGH5678');
    assert.equal(put.ok, false);
    assert.match(put.because, /another Kosmos window/,
      'the refusal claims the sign-in is not running while state() reports it running');
    // CONTROL: with no record at all, the plain not-running sentence returns.
    fs.rmSync(file, { force: true });
    assert.match(connect.submitCode('abCD1234#efGH5678').because, /not running/);
  } finally {
    fs.rmSync(file, { force: true });
    connect.resetForTests();
  }
});

test('a malformed code is a 400; asking at the wrong moment stays a 409', async () => {
  // The state conflict, through the real engine: nothing is running.
  const conflict = await post('/api/connect/code', { code: 'abCD1234#efGH5678' });
  assert.equal(conflict.status, 409);

  // The format refusal is only reachable with a flow parked at awaiting-code,
  // which the DRY_RUN harness cannot reach -- so the ROUTE MAPPING is tested
  // by handing it the engine's format verdict directly. The verdict itself
  // (bad charset => kind: 'format') is pinned in engine/connect.test.js.
  const real = connect.submitCode;
  connect.submitCode = () => ({ ok: false, kind: 'format', because: 'that does not look like a sign-in code' });
  try {
    const bad = await post('/api/connect/code', { code: 'nope;`$(x)`' });
    assert.equal(bad.status, 400, 'a malformed code was answered as a state conflict');
    assert.match(json(bad).error, /does not look like/);
  } finally {
    connect.submitCode = real;
  }
});

test('a body that is not JSON is a 400, not a crash', async () => {
  const got = await req('/api/connect/code', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: 'not json {',
  });
  assert.equal(got.status, 400);
  assert.match(json(got).error, /could not read/);
});

test('#1937: a non-boolean reauth is a 400, not a silent falsy', async () => {
  // Validated like its `installConfirmed`/`another` siblings so a mangled value
  // is refused loudly rather than coerced to a falsy that would run the wrong
  // flow (a re-auth silently downgraded to a plain start would take the
  // already-connected short-circuit this flag exists to skip).
  const got = await post('/api/connect/start', { reauth: 'yes' });
  assert.equal(got.status, 400, got.body);
  assert.match(json(got).error, /reauth must be true or false/);
});

test('start on an already-connected machine answers connected and runs nothing', async () => {
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  try {
    const got = await post('/api/connect/start');
    assert.equal(got.status, 200, got.body);
    assert.equal(json(got).phase, 'connected');
    assert.equal(json(got).plan, 'Claude Max 20x');
  } finally {
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    connect.resetForTests();
  }
});

/**
 * #1585: THE ROUTE SUITE COULD NOT SEE THE #1560 GUARD. Measured before writing
 * this: replacing connect.js's `live.state === NONE` branch with `if (false)`
 * left every test in THIS file green, while it correctly reds
 * engine/connect.test.js. The engine suite drives the guard through
 * `subscription.setRunner`; the route suite never did, so a paid-plan file plus
 * a signed-out world was never exercised at the /api/connect/start layer. These
 * three tests are the route-layer mirror of the engine's #1560 trio
 * (NONE / CONNECTED-agree / UNKNOWN). The seam is `subscription.setRunner` (the
 * same seam the /api/accounts live tests below use).
 */
test('#1585: a connected-looking FILE does not answer connected through the route when the world says signed out', async () => {
  const subscription = require('./engine/subscription');
  // The paid-plan file alone answers connected, proven by the test above.
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  // Force the LIVE check to report signed-out. The #1560 guard must then run
  // the sign-in the person asked for rather than refusing it on the file alone.
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  try {
    const got = await post('/api/connect/start');
    assert.equal(got.status, 200, got.body);
    assert.notEqual(json(got).phase, 'connected',
      'the file said connected and the person is signed out: the route must run the sign-in, not answer connected (was: ' + json(got).phase + ')');
  } finally {
    subscription.setRunner(null);
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    // This is the only arm that reaches the fall-through and launches an
    // un-awaited runFlow. Cancel it before teardown, matching the sibling
    // fall-through tests (#1492); resetForTests alone would leave a small
    // window. The two controls below hit the synchronous else branch and
    // never launch a flow, so they need no cancel.
    await post('/api/connect/cancel');
    connect.resetForTests();
  }
});

test('#1585 CONTROL: when the world agrees the file, the route still answers connected', async () => {
  // Without this arm the test above is satisfied by a change that simply never
  // reports connected, which would break every genuinely connected person. This
  // is the arm that must stay green, so the guard is not free to answer "not
  // connected" always.
  const subscription = require('./engine/subscription');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  try {
    const got = await post('/api/connect/start');
    assert.equal(got.status, 200, got.body);
    assert.equal(json(got).phase, 'connected',
      'the file and the live check both say connected: the route must answer connected');
    assert.equal(json(got).plan, 'Claude Max 20x');
  } finally {
    subscription.setRunner(null);
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    connect.resetForTests();
  }
});

// #2645: a PRESENT-but-DEAD credential (the file claims CONNECTED, the live check says
// signed-out -- the #1560 fall-through) must launch a REAL login. A bare `claude` drops
// into the "Not logged in" REPL against a dead credential and never opens the browser
// (the #1937 hazard, previously fixed only for reauth). The launch argv is captured
// through connect.setRunner (the same seam the "start, poll, cancel" test above uses).
test('#2645: a present-but-dead credential launches a real login (auth login --claudeai), not a bare claude', { skip: SKIP_WIN_SIGNIN }, async () => {
  const subscription = require('./engine/subscription');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  const calls = [];
  connect.setRunner((file, args) => {
    calls.push({ file, args: args || [] });
    if ((args || []).includes('--version')) return { ok: true, stdout: '2.1.0' };
    return { ok: true, stdout: '' };
  });
  try {
    const got = await post('/api/connect/start');
    assert.equal(got.status, 200, got.body);
    // start() fires runFlow unawaited, so the new-session launch lands in a background
    // promise chain -- poll for it rather than trusting the HTTP response to reflect it.
    for (let end = Date.now() + 2000; Date.now() < end && !calls.some((c) => (c.args || []).includes('new-session')); ) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const launch = calls.find((c) => (c.args || []).includes('new-session'));
    assert.ok(launch, 'no tmux new-session -- the sign-in never launched');
    assert.match(launch.args.join(' '), /auth login --claudeai/,
      'a present-but-dead credential must launch a REAL login; got: ' + launch.args.join(' '));
  } finally {
    connect.setRunner(null);
    subscription.setRunner(null);
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    await post('/api/connect/cancel').catch(() => {});
    connect.resetForTests();
  }
});

// #3326 (Josh, 2026-09-24: "force a fresh login everytime"): the DEFAULT sign-up start with
// reauth:true must launch a REAL login even when the credential is file-connected AND LIVE.
// #3367 had gated this on a liveness probe, which launched nothing for a live credential; this
// drives the real route to prove the gate is gone. The already-connected test above (no reauth,
// answers connected, runs nothing) is the control.
test('#3326: sign-up with reauth forces a real login even when the credential is LIVE', { skip: SKIP_WIN_SIGNIN }, async () => {
  const subscription = require('./engine/subscription');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const calls = [];
  connect.setRunner((file, args) => {
    calls.push({ file, args: args || [] });
    if ((args || []).includes('--version')) return { ok: true, stdout: '2.1.0' };
    return { ok: true, stdout: '' };
  });
  try {
    const got = await post('/api/connect/start', { reauth: true });
    assert.equal(got.status, 200, got.body);
    assert.notEqual(json(got).phase, 'connected', 'a live credential short-circuited to connected: the probe gate is back');
    for (let end = Date.now() + 2000; Date.now() < end && !calls.some((c) => (c.args || []).includes('new-session')); ) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const launch = calls.find((c) => (c.args || []).includes('new-session'));
    assert.ok(launch, 'no tmux new-session -- sign-up with reauth did not launch a login for a live credential');
    assert.match(launch.args.join(' '), /auth login --claudeai/,
      'sign-up with reauth must launch a REAL login; got: ' + launch.args.join(' '));
  } finally {
    connect.setRunner(null);
    subscription.setRunner(null);
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    await post('/api/connect/cancel').catch(() => {});
    connect.resetForTests();
  }
});

// #3326, the card's own case (a credential last used ~6 months ago that the local file still calls
// connected), measured through the sign-up route for the two live answers the LIVE test above
// does not cover. EXPIRED: the live check says signed out. UNVERIFIABLE: the live check cannot reach
// Claude at all; WITHOUT reauth that answers connected (the #1585 control below), so this arm is the
// one that fails if the route stops forwarding reauth or connect.start stops honouring it.
for (const [label, runner] of [
  ['EXPIRED (live check says signed out)', async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null })],
  ['UNVERIFIABLE (live check cannot reach Claude)', async () => { throw new Error('claude is not reachable'); }],
]) {
  test('#3326: sign-up with reauth never accepts a stale Connected, credential ' + label, { skip: SKIP_WIN_SIGNIN }, async () => {
    const subscription = require('./engine/subscription');
    fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
    subscription.setRunner(runner);
    const calls = [];
    connect.setRunner((file, args) => {
      calls.push({ file, args: args || [] });
      if ((args || []).includes('--version')) return { ok: true, stdout: '2.1.0' };
      return { ok: true, stdout: '' };
    });
    try {
      const got = await post('/api/connect/start', { reauth: true });
      assert.equal(got.status, 200, got.body);
      assert.notEqual(json(got).phase, 'connected', 'sign-up accepted the stale Connected without a login');
      for (let end = Date.now() + 2000; Date.now() < end && !calls.some((c) => (c.args || []).includes('new-session')); ) {
        await new Promise((r) => setTimeout(r, 10));
      }
      const launch = calls.find((c) => (c.args || []).includes('new-session'));
      assert.ok(launch, 'no tmux new-session -- sign-up did not launch a login over the stale credential');
      assert.match(launch.args.join(' '), /auth login --claudeai/,
        'sign-up must launch a REAL login over a stale credential; got: ' + launch.args.join(' '));
    } finally {
      connect.setRunner(null);
      subscription.setRunner(null);
      fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
      await post('/api/connect/cancel').catch(() => {});
      connect.resetForTests();
    }
  });
}

// #2645 CONTROL: a genuinely FRESH machine (no credential -> check() NONE -> the
// deadCredential fall-through is never entered) must still launch a BARE claude for its
// own onboarding. Without this arm, the test above is satisfied by a change that ALWAYS
// forces a login, which would break the fresh-machine path the #1937 comment protects.
test('#2645 CONTROL: a fresh machine (no credential) still launches a bare claude, no forced login', { skip: SKIP_WIN_SIGNIN }, async () => {
  const subscription = require('./engine/subscription');
  fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  const calls = [];
  connect.setRunner((file, args) => {
    calls.push({ file, args: args || [] });
    if ((args || []).includes('--version')) return { ok: true, stdout: '2.1.0' };
    return { ok: true, stdout: '' };
  });
  try {
    const got = await post('/api/connect/start');
    assert.equal(got.status, 200, got.body);
    // start() fires runFlow unawaited, so the new-session launch lands in a background
    // promise chain -- poll for it rather than trusting the HTTP response to reflect it.
    for (let end = Date.now() + 2000; Date.now() < end && !calls.some((c) => (c.args || []).includes('new-session')); ) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const launch = calls.find((c) => (c.args || []).includes('new-session'));
    assert.ok(launch, 'no tmux new-session -- the sign-in never launched');
    assert.doesNotMatch(launch.args.join(' '), /auth login --claudeai/,
      'a fresh machine must launch a bare claude for onboarding, not a forced login; got: ' + launch.args.join(' '));
  } finally {
    connect.setRunner(null);
    subscription.setRunner(null);
    await post('/api/connect/cancel').catch(() => {});
    connect.resetForTests();
  }
});

test('#1585 CONTROL: an UNVERIFIABLE live check keeps connected rather than forcing a sign-in through the route', async () => {
  // The third live state matters and is load-bearing (connect.js reads NONE,
  // not "!== CONNECTED"). checkLive answers UNKNOWN when it cannot reach Claude
  // Code at all, which is a statement about our instrument, not the person.
  // Treating that as signed-out would push a genuinely connected customer into
  // a sign-in every time the probe was flaky: this card's harm from the other
  // side. So the route must still answer connected on an unverifiable check.
  const subscription = require('./engine/subscription');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  subscription.setRunner(async () => { throw new Error('claude is not reachable'); });
  try {
    const got = await post('/api/connect/start');
    assert.equal(got.status, 200, got.body);
    assert.equal(json(got).phase, 'connected',
      'an unverifiable live check must not be read as positive evidence the file is wrong (was: ' + json(got).phase + ')');
  } finally {
    subscription.setRunner(null);
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    connect.resetForTests();
  }
});

/**
 * #1922: RE-AUTH ON THE DEFAULT ACCOUNT MUST NOT PASS A `configDir`.
 *
 * 🛑 THE DEFECT. `/api/connect/start` with an `accountDir` passed
 * `connect.start({ configDir: known.dir })` UNCONDITIONALLY. For a LABELLED
 * account that is right. For the DEFAULT account it is the one thing the rest of
 * this codebase deliberately never does, and it sent the refreshed credential to
 * a file nothing reads.
 *
 * ⭐ WHY THE DEFAULT IS DIFFERENT, and the measurement is `accounts.js`'s own at
 * its `listLive`: the default account's config is `<HOME>/.claude.json`, a file
 * BESIDE `<HOME>/.claude` -- but `CLAUDE_CONFIG_DIR=<HOME>/.claude` makes the
 * real `claude` binary read and write `<HOME>/.claude/.claude.json` INSTEAD. Two
 * files, two accounts. `accounts.listLive` and `/api/agent/:name/account-status`
 * both scope the default with NO configDir for this reason; this route did not.
 *
 * 🔑 BOTH ARMS INSTALL A SIGNED-OUT LIVE CHECK VIA `subscription.setRunner`,
 * BECAUSE THAT IS THE STATE THE CARD IS ABOUT -- a person whose credential is
 * dead, asking to repair it. **INSTALLED IS NOT INVOKED, and only the default
 * arm invokes it:** the labelled arm's fixture writes `work1/.claude.json` with
 * only `oauthAccount.emailAddress`, so `subscription.check` never returns
 * CONNECTED, and that arm's injected runner is never called at all. ⚠️ An
 * earlier version said `start()` "never enters the block holding the sole
 * `checkLive` call". **There are TWO `checkLive` calls in `engine/connect.js`**
 * (one in `start()`, one in `runFlow()`), so "sole" was wrong; the conclusion
 * holds for a different reason, which is that these arms return at the
 * install-confirm guard before `runFlow` is entered at all.
 *
 * ⚠️ WHAT IT DOES NOT BUY, STATED BECAUSE AN EARLIER VERSION OF THIS BLOCK
 * CLAIMED IT DID. These arms do NOT reach a launch decision either way: the
 * harness sets `AGENT_WORKFORCE_DRY_RUN=1`, so `start()` returns at the
 * install-confirm guard before claiming a driver. ⚠️ NOT because of `/bin/echo`:
 * that makes `claudeResolved.present` TRUE, and `haveBinary` starts as exactly
 * that. It is the dry-run probe refusal that flips it
 * (`if (!probe.ok || probe.dryRun) haveBinary = false`); the test that pins this
 * is `'a dry-run probe does not score the binary as working (#1568/#1571)'`
 * BELOW in this file. ⚠️ An earlier version cited "the header of this file, 400
 * lines above". **The header says no such thing** -- it says only that
 * `/bin/echo` is all "Claude is installed" means to `start` -- and the passage
 * that does state the mechanism is BELOW, not above. Cited by test name rather
 * than by a line offset, since the offset is what drifted. An earlier version of this block
 * credited `/bin/echo` and contradicted its own file. The routing value they assert is written by
 * `writeState({phase: IDLE})` ABOVE both gates, so it is reachable regardless --
 * mutation-proven: with the pre-fix route and `setRunner` removed, the routing
 * arm is still RED. **`setRunner` is load-bearing only for the connected-gate
 * behaviour, not for the routing assertion.** The launch itself is covered in
 * `engine/connect.test.js`, which intercepts the tmux runner.
 *
 * 📌 THE GREEN CHECK IS A SEPARATE DEFECT (#1916) AND IS NOT EVIDENCE HERE.
 * `checkLive` shells `claude auth status --json`, which reports that a login
 * EXISTS and never that it WORKS, so it would have gone green even if this
 * write had succeeded.
 *
 * 🛑 NOTHING HERE MINTS, CAPTURES OR PRINTS A CREDENTIAL. The assertion is which
 * directory the route TARGETS.
 *
 * 📌 FIXTURE LIMIT, INHERITED FROM THIS HARNESS RATHER THAN INTRODUCED HERE. The
 * sandbox splits across two files what production keeps in one:
 * `subscription.check()` reads `AGENT_WORKFORCE_CLAUDE_CONFIG` while
 * `accounts.identityOf()` reads `<HOME>/.claude.json`, whereas in production
 * `configFile()` resolves both to the same file. It does not affect the routing
 * conclusion, but the arm's premise is carried by the harness seam rather than
 * by the default account's own record.
 */
test('#1922: signing in again to the DEFAULT account does not aim the CLI at the decoy config', async () => {
  const subscription = require('./engine/subscription');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  const defaultDir = path.join(HOME, '.claude');
  /* The default account's record lives BESIDE the dir, not inside it -- the very
     asymmetry under test, so the fixture must use the real shape or it would
     exercise a labelled account wearing the default's name. */
  const defaultConfig = path.join(HOME, '.claude.json');
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  try {
    fs.mkdirSync(defaultDir, { recursive: true });
    fs.writeFileSync(defaultConfig,
      JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }), 'utf8');

    const row = accounts.list().find((a) => a.dir === defaultDir);
    assert.ok(row, 'the fixture did not produce a default account, so this would test nothing');
    assert.equal(row.isDefault, true, 'the fixture account is not the DEFAULT one, the only case under test');

    const got = await post('/api/connect/start', { accountDir: defaultDir });
    assert.equal(got.status, 200, got.body);

    /* 🔑 THE ROUTING ASSERTION. `publicView` reports `configDir: s.configDir ||
       null`, so null means the flow was started with none -- which is what lets
       `claude` use its own default resolution and land on the REAL account. A
       path here means the CLI was aimed at `<HOME>/.claude`, whose config file
       is the decoy. */
    assert.equal(json(got).configDir, null,
      're-auth on the DEFAULT account passed a configDir, so the CLI writes '
      + '<HOME>/.claude/.claude.json while every reader looks at <HOME>/.claude.json');

    /* 🛑 AND IT MUST ACTUALLY RUN THE SIGN-IN. Routing correctly to "no
       configDir" is worthless if the person clicks Sign in again and nothing
       happens; with the world signed out, #1560 requires the flow to run. */
    /* ⚠️ A NEGATIVE ASSERTION, AND ITS MESSAGE SAYS ONLY WHAT IT CAN SEE. This
       passes on `idle` as readily as on a launched flow, so it establishes that
       the connected early exit was NOT taken -- nothing more. It is deliberately
       not named "a sign-in ran", because it cannot see one. */
    assert.notEqual(json(got).phase, 'connected',
      'the world says signed out and the route still answered connected, so the '
      + 'connected early exit swallowed a press that named a dead account');
  } finally {
    subscription.setRunner(null);
    /* Cancel before resetForTests, matching the #1585 arm's order. ⚠️ NOT for
       the reason that arm gives: MEASURED, these arms return at the
       install-confirm guard BEFORE a driver is claimed, so there is no
       un-awaited runFlow here and the cancel is a no-op. Kept for consistency
       with the file, and the reason is stated correctly so a reader does not
       inherit a false one. */
    await post('/api/connect/cancel');
    connect.resetForTests();
    fs.rmSync(defaultDir, { recursive: true, force: true });
    fs.rmSync(defaultConfig, { force: true });
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
  }
});

/**
 * ⭐ THE CONTROL, AND WITHOUT IT THE ARM ABOVE IS SATISFIED BY DELETING THE
 * FEATURE. A labelled account MUST still be targeted by its own directory; a fix
 * that simply stopped passing `configDir` would make re-auth sign in to whatever
 * the ambient default is, which is a worse bug than the one being fixed.
 */
test('#1922 CONTROL: signing in again to a LABELLED account still targets that account', async () => {
  const subscription = require('./engine/subscription');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  const work1 = path.join(HOME, '.claude-work1');
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  try {
    await post('/api/connect/start', { another: true });
    await post('/api/connect/cancel');
    assert.ok(fs.existsSync(work1), 'the fixture never made the labelled account');
    fs.writeFileSync(path.join(work1, '.claude.json'),
      JSON.stringify({ oauthAccount: { emailAddress: 'work1@example.com' } }), 'utf8');
    assert.ok(accounts.list().some((a) => a.dir === work1 && a.isDefault !== true),
      'the fixture account is not a labelled one, so this control proves nothing');

    const got = await post('/api/connect/start', { accountDir: work1 });
    assert.equal(got.status, 200, got.body);
    assert.equal(json(got).configDir, work1,
      'a labelled account lost its own configDir, so re-auth would sign in to the ambient default instead');
  } finally {
    subscription.setRunner(null);
    /* Cancel before resetForTests, matching the file's order. As above, this
       arm returns at the install-confirm guard before claiming a driver, so the
       cancel is a no-op rather than the window #1585 describes. */
    await post('/api/connect/cancel');
    connect.resetForTests();
    fs.rmSync(work1, { recursive: true, force: true });
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
  }
});

/**
 * #2420: REFUSE an OAuth sign-in ("Sign in again") into an api-key Claude account.
 * The listing slice made api-key dirs visible to list(), so `known` can now BE one
 * and this route would otherwise run the OAuth flow into it -- writing an
 * oauthAccount beside the stored key + apiKeyHelper, which Claude Code prefers, so
 * billing would silently stay on the key while the row reclassified as a
 * subscription. This is the MIRROR of the create route's taken-label guard (which
 * blocks a key over an existing oauth); here we block an oauth over an existing key.
 * The refusal must be MY guard, not the earlier `!known` arm (both return 400), so
 * the fixture is a KNOWN api-key account and the assertion keys on the billing
 * message, not a generic one.
 */
test('#2420: signing in again is REFUSED for an api-key account (no OAuth sign-in over a stored key)', async () => {
  const claudeaccounts = require('./engine/claudeaccounts');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  // An api-key account: a stored key file, NO .claude.json (so identityOf is null).
  const keyacct = path.join(HOME, '.claude-apikeyacct');
  fs.mkdirSync(keyacct, { recursive: true });
  fs.writeFileSync(path.join(keyacct, claudeaccounts.KEY_BASENAME), 'sk-ant-storedkey', { mode: 0o600 });
  try {
    /* Precondition: list() must surface it as an api-key account, or the guard is
       untested -- an unknown dir is refused by the earlier `!known` arm for a
       different reason. */
    const row = accounts.list().find((a) => a.dir === keyacct);
    assert.ok(row && row.apiKey === true,
      'the fixture is not seen as an api-key account, so this would test the wrong refusal');

    const got = await post('/api/connect/start', { accountDir: keyacct });
    assert.equal(got.status, 400, got.body);
    assert.match(json(got).error, /API key|how it is billed/,
      'the refusal must name the billing reason (my guard), not the generic "we do not know that account"');
  } finally {
    await post('/api/connect/cancel');
    connect.resetForTests();
    fs.rmSync(keyacct, { recursive: true, force: true });
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
  }
});

/**
 * #2420: the connect-start guard keys on the KEY FILE, not list()'s `apiKey` flag,
 * and THIS is the scenario that proves why. A dual-marker dir carries BOTH an
 * oauthAccount and a stored key; list() classifies it `apiKey:false` (the oauth
 * identity wins), yet an OAuth reauth there still writes over a stored key and
 * muddies billing. A flag-keyed guard would let it through; the file-keyed guard
 * refuses it. Without this arm, a refactor to `known.apiKey` would silently reopen
 * the contamination with nothing to catch it -- the one scenario justifying the
 * whole file-vs-flag choice, otherwise left untested.
 */
test('#2420: the connect-start guard refuses a DUAL-MARKER dir (oauth + key) that list() calls apiKey:false', async () => {
  const claudeaccounts = require('./engine/claudeaccounts');
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  // A dir carrying BOTH markers: an oauthAccount .claude.json AND a stored key.
  const dual = path.join(HOME, '.claude-dualmarker');
  fs.mkdirSync(dual, { recursive: true });
  fs.writeFileSync(path.join(dual, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: 'dual@example.com' } }), 'utf8');
  fs.writeFileSync(path.join(dual, claudeaccounts.KEY_BASENAME), 'sk-ant-dualkey', { mode: 0o600 });
  try {
    /* list() classifies it as a SUBSCRIPTION account (oauth identity wins), so a
       flag-keyed guard would NOT fire here -- this is the exact gap the file check
       closes, and asserting apiKey:false is what makes the 400 below meaningful. */
    const row = accounts.list().find((a) => a.dir === dual);
    assert.ok(row, 'the dual-marker dir must be listed');
    assert.equal(row.apiKey, false,
      'oauth identity wins, so list() classifies it apiKey:false -- the flag a guard must NOT trust here');

    const got = await post('/api/connect/start', { accountDir: dual });
    assert.equal(got.status, 400, got.body);
    assert.match(json(got).error, /API key|how it is billed/,
      'the file-keyed guard must still refuse a dual-marker dir; a flag-keyed guard would have let this OAuth-over-key through');
  } finally {
    await post('/api/connect/cancel');
    connect.resetForTests();
    fs.rmSync(dual, { recursive: true, force: true });
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
  }
});

test('#1492: start with accountDir signs in to an EXISTING account instead of making a second one', async () => {
  /* Josh's sister, first outside install: her Claude login expired, Settings
     correctly said not connected, and the ONLY affordance was "add a provider".
     That route is `another:true` below, which picks a FREE spot and makes a NEW
     record -- so an expired token became a duplicate account and she could not
     move her agent onto either.

     ⭐ The engine could always do this: `connect.start()` has taken a configDir
     since it was written and `another:true` already uses it. What was missing
     was a way to ASK for a directory that already exists. */
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  const work1 = path.join(process.env.HOME, '.claude-work1');
  const work2 = path.join(process.env.HOME, '.claude-work2');
  try {
    // Make one extra account the ordinary way, so there is something to go back to.
    await post('/api/connect/start', { another: true });
    await post('/api/connect/cancel');
    assert.ok(fs.existsSync(work1), 'the fixture never made the first work account');
    /* 🛑 AND GIVE IT AN IDENTITY, because that is her actual state. `list()`
       reports an account only when `identityOf()` finds an `oauthAccount`, so a
       PREPARED-but-never-signed-in directory is not an account yet. Hers was: it
       existed, Settings named it, and only the TOKEN had expired. A fixture
       without this tests a directory nobody could have been looking at. */
    fs.writeFileSync(path.join(work1, '.claude.json'),
      JSON.stringify({ oauthAccount: { emailAddress: 'expired@example.com' } }), 'utf8');
    assert.ok(accounts.list().some((a) => a.dir === work1),
      'the fixture account is not one the engine reports, so this would test the wrong refusal');

    const got = await post('/api/connect/start', { accountDir: work1 });
    assert.equal(got.status, 200, got.body);
    assert.equal(json(got).configDir, work1,
      'signing in again did not target the account that was asked for');

    /* 🛑 THE ASSERTION THE CARD IS ABOUT. Re-authenticating must not leave a
       second record behind, which is the whole defect. */
    assert.ok(!fs.existsSync(work2),
      'signing in again to an existing account created ANOTHER account, which is the duplicate this card exists to stop');
  } finally {
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    fs.rmSync(work1, { recursive: true, force: true });
    fs.rmSync(work2, { recursive: true, force: true });
    await post('/api/connect/cancel');
    connect.resetForTests();
  }
});

test('#1492: a non-canonical path still names the account it points at', async () => {
  /* Same reason as #1486: `accounts.list()` stores a resolved dir, so comparing
     an unresolved request would miss an account that is genuinely here and send
     the person straight back to the duplicate-making route. Built by
     CONCATENATION because path.join would normalise it away. */
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  const work1 = path.join(process.env.HOME, '.claude-work1');
  try {
    await post('/api/connect/start', { another: true });
    await post('/api/connect/cancel');
    fs.writeFileSync(path.join(work1, '.claude.json'),
      JSON.stringify({ oauthAccount: { emailAddress: 'expired@example.com' } }), 'utf8');
    const wobbly = work1 + '/../' + path.basename(work1) + '/';
    assert.notEqual(wobbly, work1, 'the fixture normalised itself');
    const got = await post('/api/connect/start', { accountDir: wobbly });
    assert.equal(got.status, 200, got.body);
    assert.equal(json(got).configDir, work1);
  } finally {
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    fs.rmSync(work1, { recursive: true, force: true });
    await post('/api/connect/cancel');
    connect.resetForTests();
  }
});

test('#1492 CONTROL: an unknown folder is REFUSED, never quietly made into an account', async () => {
  /* Without this the mode above would be a back door that creates accounts from
     any string, which is the very defect it exists to remove, arriving under a
     helpful name. */
  const stranger = path.join(process.env.HOME, '.claude-not-an-account');
  const got = await post('/api/connect/start', { accountDir: stranger });
  assert.equal(got.status, 400, got.body);
  assert.match(json(got).error, /do not know that account/);
  assert.ok(!fs.existsSync(stranger), 'an unknown folder was created by asking to sign in to it');
});

test('#1492 CONTROL: asking for both a new account and an existing one is refused', async () => {
  const work1 = path.join(process.env.HOME, '.claude-work1');
  const got = await post('/api/connect/start', { another: true, accountDir: work1 });
  assert.equal(got.status, 400, got.body);
  assert.match(json(got).error, /not both/);
});

test('#248: start with another:true points the flow at a fresh prepared work account', async () => {
  /* The global machine is CONNECTED, which is exactly when a person adds a
     second account; without the scoped flow this would answer connected
     and run nothing. */
  fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(CONNECTED_CONFIG));
  try {
    const got = await post('/api/connect/start', { another: true });
    assert.equal(got.status, 200, got.body);
    const st = json(got);
    const workDir = path.join(process.env.HOME, '.claude-work1');
    assert.equal(st.configDir, workDir, 'the flow does not name the fresh account directory');
    assert.notEqual(st.phase, 'connected',
      'the second-account flow early-exited on the GLOBAL account');
    /* Prepared from birth: the directory exists and its memory is the one
       shared tree, so the account is right before anybody signs in to it. */
    assert.ok(fs.existsSync(workDir), 'the work directory was never made');
    const projects = path.join(workDir, 'projects');
    assert.ok(fs.lstatSync(projects).isSymbolicLink(), 'the shared-memory link was not wired');
    /* And the plain start still answers for the global account with no
       directory, byte for byte the call it always was. */
    await post('/api/connect/cancel');
    const plain = await post('/api/connect/start');
    assert.equal(json(plain).phase, 'connected');
    assert.equal(json(plain).configDir, null);
  } finally {
    fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true });
    fs.rmSync(path.join(process.env.HOME, '.claude-work1'), { recursive: true, force: true });
    await post('/api/connect/cancel');
    connect.resetForTests();
  }
});

/* --------------------------------------------------------------------------
   The connect painter, RUN rather than grepped -- same harness discipline as
   server.test.js's first-run render tests.
   -------------------------------------------------------------------------- */

function pageFunction(name, prelude = '') {
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = raw.match(/<script>([\s\S]*?)<\/script>/)[1];
  const start = script.indexOf('function ' + name + '(');
  assert.ok(start > -1, name + ' vanished from the page');
  let depth = 0; let end = -1;
  for (let k = script.indexOf('{', start); k < script.length; k += 1) {
    if (script[k] === '{') depth += 1;
    else if (script[k] === '}') { depth -= 1; if (depth === 0) { end = k + 1; break; } }
  }
  assert.ok(end > -1, 'could not find the end of ' + name);
  // eslint-disable-next-line no-new-func
  return new Function(`${prelude}\n${script.slice(start, end)}\nreturn ${name};`)();
}

function connectHarness(st, { cloud = false, words = false } = {}) {
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = raw.match(/<script>([\s\S]*?)<\/script>/)[1];
  const tables = ['FR_SAY', 'FR_GLYPH', 'FR_CONN_SAY'].map((n) => {
    const m = script.match(new RegExp('const ' + n + ' = \\{[^}]*\\};'));
    assert.ok(m, n + ' vanished from the page');
    return m[0];
  }).join('\n');
  const realEsc = pageFunction('esc');
  const realSentence = pageFunction('pjSentence');   // #11159: the stuck reason reads as a sentence
  const realRow = pageFunction('frCheckRow', 'const esc = ' + realEsc.toString() + ';\n' + tables);
  const realMB = pageFunction('frMB');
  const realBefore = pageFunction('frConnBefore');
  const realProgress = pageFunction('frConnPaintProgress',
    'const frMB = ' + realMB.toString() + ';\n'
    + 'const document = { getElementById: () => null };');
  /* kosmos#4903 S5: a cloud machine (the page's onCloudMachine, read from the served meta) is given here as a stub;
     without `cloud` the function is absent, which the page reads as "not a cloud machine" (the Mac wording). */
  /* kosmos#8728: the "no browser opens here" question is always lifted (both painters ask it); `words` lifts the
     sign-in wording on a Mac too, for a remote-started flow (st.noOpener), without the cloud stub. */
  const cloudFns = (cloud ? 'function onCloudMachine() { return true; }\n' : '')
    + pageFunction('signinOpensNoBrowserHere').toString() + '\n'
    + (cloud || words
      ? script.match(/const CLOUD_SIGNIN_SAY = \{[^}]*\};/)[0] + '\n' + pageFunction('signinSay').toString() + '\n'
        + pageFunction('frCloudSigninDetail').toString() + '\n'
      : '');
  const realPaintUrl = pageFunction('frConnPaintUrl',
    'const esc = ' + realEsc.toString() + ';\n' + cloudFns
    + 'const document = { getElementById: () => null };');

  /* win32-board-copy: the painter's Windows arms ask the platform copy layer; lifted as
     the page's own source, and "not Windows" here unless a state names win32. */
  const platformCopyLayer = require('./test-support/page').PLATFORM_COPY_FNS.map((n) => pageFunction(n).toString()).join('\n');
  const prelude = `
    const esc = ${realEsc.toString()};
    ${tables}
    ${cloudFns}
    ${platformCopyLayer}
    const frCheckRow = ${realRow.toString()};
    const pjSentence = ${realSentence.toString()};
    const frMB = ${realMB.toString()};
    const frConnBefore = ${realBefore.toString()};
    let FR_CONN_LAST = null;
    let FR_STEP = 3;
    const __els = {};
    const document = { querySelector: () => null, getElementById: (id) => (__els[id] = __els[id] || { innerHTML: '', textContent: '', style: {}, onclick: null, onkeydown: null }) };
    const frConnPaintProgress = ${realProgress.toString()};
    const frConnPaintUrl = ${realPaintUrl.toString()};
    let __actions = null;
    /* ⚠️ THIS STUB MUST MIRROR THE REAL frActions, INCLUDING ITS GUARD. The page
       gained "no primary means no action yet" for the screen that searches for
       agents already on this computer: it paints before it has an answer, and
       any button it offered then would be a guess. This copy still dereferenced
       primary.label, so FIVE tests died with "Cannot read properties of null"
       on a product that was correct -- and a red suite refuses a cut.
       📌 A stub is a copy of a contract, and it goes stale silently. */
    function frActions(primary, alt) {
      __actions = { primary: primary && primary.label, alt: alt && alt.label };
    }
    function frGo() {}
    function frRecheck() {}
    function frConnectStart() {}
    function frConnCancel() {}
    function frConnSubmitCode() {}
    let __reveals = 0;
    const FR_INTERRUPTION_SEEN_KEY = 'k'; let FR_INTERRUPTION_SEEN = null;
    const localStorage = { getItem: () => null, setItem: () => {} };
    const frInterruptionIsNews = ${pageFunction('frInterruptionIsNews').toString()};
    const frOtherOpenForm = ${pageFunction('frOtherOpenForm').toString()};
    const frMayMoveToClaude = ${pageFunction('frMayMoveToClaude').toString()};
    let FR_CLAUDE_OWED = null, FR_CLAUDE_OWED_WATCH = null, FR_CLAUDE_OWED_LINE = null, FR_CLAUDE_OWED_LEFT = false;   // kosmos#11324
    let FR_CONN_PAINTS = 0, FR_CLAUDE_OWN_CODE = false, FR_CLAUDE_OWED_CODE = null;   // kosmos#11424
    const frOpenFormLine = () => null;
    function frSawClaude() {}
    function frClaudeInView() { return false; }
    const frHoldClaude = ${pageFunction('frHoldClaude').toString()};
    const frOwesClaude = ${pageFunction('frOwesClaude').toString()};
    const frRevealClaude = ${pageFunction('frRevealClaude').toString()};
    function frConnRevealCode() { __reveals += 1; }   // kosmos#8783: counted here; the real one is tested on its own below
    globalThis.__els = __els;
    globalThis.__actions = () => __actions;
    globalThis.__reveals = () => __reveals;
  `;
  const paint = pageFunction('frPaintConnect', prelude);
  paint(st);
  return { paint, els: globalThis.__els, actions: globalThis.__actions(), reveals: globalThis.__reveals() };
}

test('every phase the server can answer renders a panel with a way onward', () => {
  const phases = {
    downloading: /Downloading Claude/,
    installing: /Setting Claude up/,
    'signin-launching': /Getting the sign-in ready/,
    'signin-browser-open': /Your browser has opened/,
    'signin-awaiting-code': /put it here/,
    'signin-completing': /Finishing the sign-in/,
    stuck: /could not finish connecting/,
    interrupted: /interrupted/,
  };
  for (const [phase, wants] of Object.entries(phases)) {
    const { els, actions } = connectHarness({ phase, because: 'x', progress: { got: 0, total: null } });
    assert.match(els['fr-sub'].innerHTML, wants, `phase ${phase} did not render its panel`);
    assert.ok(actions && (actions.primary || actions.alt),
      `phase ${phase} left the person short of a way onward`);
  }
});

test('what the terminal said is shown escaped, never executed', () => {
  /**
   * ⚠️ The tail is CAPTURED TERMINAL OUTPUT -- whatever the CLI printed,
   * including anything an error message quotes back. It goes to innerHTML, so
   * an unescaped tail is script injection into the page that manages every
   * agent on the machine.
   */
  const { els } = connectHarness({
    phase: 'stuck',
    because: 'a <b>reason</b> with markup',
    tail: '<script>alert(1)</script> & <img src=x onerror=y>',
  });
  const out = els['fr-sub'].innerHTML;
  assert.ok(!out.includes('<script>alert'), 'the pane tail reached the page unescaped');
  assert.ok(!out.includes('<img src=x'), 'the pane tail reached the page unescaped');
  assert.ok(out.includes('&lt;script&gt;'), 'the tail is not shown at all, which hides what happened');
  assert.ok(!out.includes('<b>reason</b>'), 'the because sentence reached the page unescaped');
});

test('#11159: a stuck sign-in reads as sentences, with no monospace box when there is nothing for the person in it', () => {
  const closed = connectHarness({ phase: 'stuck', because: 'the sign-in closed before Claude finished. Try again to start a new one', tail: null });
  const out = closed.els['fr-sub'].innerHTML;
  assert.match(out, /The sign-in closed before Claude finished\. Try again to start a new one\./);
  assert.doesNotMatch(out, /fr-conn-tail/, 'an empty box is drawn under the reason');
  assert.deepEqual(closed.actions, { primary: 'Try again', alt: 'Continue anyway' }, 'the button the sentence names');
  // CONTROL: Claude's own screen is still shown.
  const screen = connectHarness({ phase: 'stuck', because: 'Claude showed a screen we do not recognise', tail: 'Accept the new terms' });
  assert.match(screen.els['fr-sub'].innerHTML, /fr-conn-tail">Accept the new terms</);
});

test('the sign-in URL lands in the href escaped', () => {
  const { els } = connectHarness({
    phase: 'signin-awaiting-code',
    url: 'https://claude.com/oauth?a=1&state="><script>x</script>',
  });
  // The link lives in its own in-place-updatable container now.
  const out = els['fr-conn-url'].innerHTML;
  assert.ok(out.includes('href="https://claude.com/oauth?a=1&amp;state=&quot;&gt;'),
    'the URL was not escaped into the href');
  assert.ok(!out.includes('"><script>'), 'the URL broke out of its attribute');
});

test('kosmos#8728: on a Mac, a first-run sign-in started from a remote session leads with the link and never says a browser opened', () => {
  const URL = 'https://claude.com/cai/oauth/authorize?code=true&x=1';
  for (const phase of ['signin-browser-open', 'signin-awaiting-code']) {
    const remote = connectHarness({ phase, url: URL, noOpener: true }, { words: true });
    const all = remote.els['fr-sub'].innerHTML + remote.els['fr-conn-url'].innerHTML + remote.els['fr-conn-say'].textContent;
    assert.doesNotMatch(all, /browser has opened|Browser did not open|just opened/i, phase + ': nothing opened, yet the screen said so');
    assert.match(remote.els['fr-conn-url'].innerHTML, /class="btn uprime" href="https:\/\/claude\.com\/cai\/oauth\/authorize\?code=true&amp;x=1"[^>]*>Open the Claude sign-in page</, phase + ': the link is not the primary button');
    // CONTROL: the same Mac, a sign-in started at the computer, keeps the Mac words (its browser did open).
    const local = connectHarness({ phase, url: URL, noOpener: false }, { words: true });
    assert.match(local.els['fr-sub'].innerHTML, /Your browser has opened/, phase + ': the local Mac wording changed');
    assert.match(local.els['fr-conn-url'].innerHTML, /Browser did not open\?/, phase);
  }
});

test('kosmos#4903 S5: on a cloud machine the sign-in screen leads with the link, and never says a browser opened', () => {
  const URL = 'https://claude.com/cai/oauth/authorize?code=true&x=1';
  for (const phase of ['signin-browser-open', 'signin-awaiting-code']) {
    const cloudH = connectHarness({ phase, url: URL }, { cloud: true });
    const all = cloudH.els['fr-sub'].innerHTML + cloudH.els['fr-conn-url'].innerHTML;
    assert.doesNotMatch(all, /browser has opened|Browser did not open/i, phase + ': a cloud machine was told a browser opened');
    assert.match(cloudH.els['fr-sub'].innerHTML, /Sign in to Claude/, phase);
    assert.match(cloudH.els['fr-conn-url'].innerHTML, /class="btn uprime" href="https:\/\/claude\.com\/cai\/oauth\/authorize\?code=true&amp;x=1"[^>]*>Open the Claude sign-in page</, phase + ': the link is not the primary way in');
    // CONTROL: the same state on a Mac keeps its words.
    const mac = connectHarness({ phase, url: URL });
    assert.match(mac.els['fr-sub'].innerHTML, /Your browser has opened/, phase + ': the Mac wording changed');
    assert.match(mac.els['fr-conn-url'].innerHTML, /Browser did not open\?/, phase);
  }
  // Review 2: while Claude is finishing, a cloud machine offers no link (it is the primary button there); the Mac keeps its fallback.
  const finishing = connectHarness({ phase: 'signin-completing', url: URL }, { cloud: true });
  assert.equal(finishing.els['fr-conn-url'].innerHTML, '', 'the link stayed while Claude was finishing');
  // Review 3: the page repaints every second, and a repeat of the same phase takes its own path; it must agree.
  finishing.paint({ phase: 'signin-completing', url: URL });
  assert.equal(finishing.els['fr-conn-url'].innerHTML, '', 'the link came back on the next poll while Claude was finishing');
  assert.match(connectHarness({ phase: 'signin-completing', url: URL }).els['fr-conn-url'].innerHTML, /Browser did not open\?/, 'CONTROL: the Mac fallback changed');
  // The code step on a cloud machine says where the code comes from.
  const code = connectHarness({ phase: 'signin-awaiting-code', url: URL }, { cloud: true });
  assert.match(code.els['fr-sub'].innerHTML, /Claude then shows a code: paste it here/);
});

test('kosmos#4903 S5 design: a cloud machine says "below" once the link is there, and asks for the code once', () => {
  const URL = 'https://claude.com/cai/oauth/authorize?code=true&x=1';
  for (const phase of ['signin-browser-open', 'signin-awaiting-code']) {
    const withUrl = connectHarness({ phase, url: URL }, { cloud: true });
    assert.match(withUrl.els['fr-sub'].innerHTML, /Open the Claude sign-in page below/, phase + ': the sentence does not point at the link');
    assert.doesNotMatch(withUrl.els['fr-sub'].innerHTML, /its link appears|in a moment/i, phase + ': it still says the link is coming while it is there');
    const early = connectHarness({ phase, url: null }, { cloud: true });
    assert.match(early.els['fr-sub'].innerHTML, /Its link appears here in a moment/, phase + ': with no link yet it must say one is coming');
    assert.doesNotMatch(early.els['fr-sub'].innerHTML, /below/, phase + ': it pointed at a link that is not there');
  }
  // The link arriving inside the phase (no rebuild) re-says the sentence.
  const late = connectHarness({ phase: 'signin-awaiting-code', url: null }, { cloud: true });
  late.paint({ phase: 'signin-awaiting-code', url: URL });
  assert.match(late.els['fr-conn-cloudsay-code'].textContent, /sign-in page below/, 'a late link left the sentence saying it is coming');
  assert.match(late.els['fr-conn-say'].textContent, /sign-in page below/, 'review 3: a late link left the SPOKEN line saying it is coming');
  // Review 2 (W1): the hidden live region says the same as the screen, link or no link.
  for (const phase of ['signin-browser-open', 'signin-awaiting-code']) {
    assert.match(connectHarness({ phase, url: URL }, { cloud: true }).els['fr-conn-say'].textContent, /sign-in page below/, phase + ': the spoken line says the link is coming while it is there');
    assert.match(connectHarness({ phase, url: null }, { cloud: true }).els['fr-conn-say'].textContent, /in a moment/, phase + ': the spoken line points at a link that is not there');
  }
  // Note 3: on a cloud machine the code field has a placeholder and no second "paste the code" label.
  const code = connectHarness({ phase: 'signin-awaiting-code', url: URL }, { cloud: true }).els['fr-sub'].innerHTML;
  assert.doesNotMatch(code, /If Claude gives you a code to paste/, 'the code step still asks twice');
  assert.match(code, /<input id="fr-conn-code"[^>]*placeholder="Paste the code from Claude"/);
  assert.match(code, /<input id="fr-conn-code"[^>]*aria-describedby="fr-conn-cloudsay-code"/, 'the code field lost its description');
  assert.match(code, /<span id="fr-conn-cloudsay-code">/, 'the field is described by an element that is not there');
  // CONTROL: the Mac keeps its label (a code is the exception there) and has no placeholder, and its words are unchanged.
  const mac = connectHarness({ phase: 'signin-awaiting-code', url: URL }).els['fr-sub'].innerHTML;
  assert.match(mac, /If Claude gives you a code to paste, put it here:/);
  assert.doesNotMatch(mac, /placeholder=/);
  assert.match(mac, /Sign in to Claude there\. This screen will notice when it is done\./);
});

test('kosmos#4903 S5 design: on a cloud machine the sign-in link is the gold primary, which #firstrun .btn would otherwise paint white', () => {
  // `#firstrun .btn` (1,1,0) outranks `.btn.uprime` (0,2,0), so the link needs its own scoped rule (as the confirm has).
  assert.match(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'), /#acct-claude-open \{ text-decoration: none; \}/, 'Settings\' cloud link is underlined again');
  assert.match(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'),
    /#firstrun #fr-conn-url \.btn\.uprime \{ background: var\(--gold-bright\);[^}]*text-decoration: none; \}/);
});

test('a URL that arrives after the phase painted still surfaces, without a rebuild', () => {
  /**
   * ⚠️ The terminal prints the URL a capture-tick after the paste prompt
   * sometimes; the engine writes it late for exactly that case, and the
   * page's repaint key deliberately ignores it (a rebuild would empty the
   * code input mid-typing). The targeted updater is what reconciles the two:
   * link appears, panel untouched.
   */
  const h = connectHarness({ phase: 'signin-awaiting-code', url: null });
  assert.equal(h.els['fr-conn-url'].innerHTML, '', 'a link rendered before any URL existed');
  h.els['fr-sub'].innerHTML = 'SENTINEL: unchanged means untouched';
  h.paint({ phase: 'signin-awaiting-code', url: 'https://claude.com/oauth?late=1' });
  assert.ok(h.els['fr-conn-url'].innerHTML.includes('href="https://claude.com/oauth?late=1"'),
    'the late URL never surfaced; the fallback link is missing for the whole phase');
  assert.equal(h.els['fr-sub'].innerHTML, 'SENTINEL: unchanged means untouched',
    'the late URL rebuilt the panel, which empties the code input mid-typing');
});

test('a repaint on the same phase does not rebuild the screen under the person', () => {
  /**
   * ⚠️ The poll runs every second and a person may be halfway through typing
   * the code -- an innerHTML rebuild empties the input under their cursor.
   */
  const h = connectHarness({ phase: 'signin-awaiting-code', url: null });
  h.els['fr-sub'].innerHTML = 'SENTINEL: unchanged means untouched';
  h.paint({ phase: 'signin-awaiting-code', url: null });
  assert.equal(h.els['fr-sub'].innerHTML, 'SENTINEL: unchanged means untouched',
    'polling the same phase rebuilt the panel, which empties the code input mid-typing');
});

test('download progress is honest: a real total gets a bar, no total gets a count', () => {
  const h = connectHarness({ phase: 'downloading', progress: { got: 50000000, total: 100000000 } });
  assert.equal(h.els['fr-conn-fill'].style.width, '50%');
  assert.match(h.els['fr-conn-prog'].textContent, /50MB of 100MB/);

  const bare = connectHarness({ phase: 'downloading', progress: { got: 50000000, total: null } });
  assert.equal(bare.els['fr-conn-fill'].style.width, '0%',
    'with no Content-Length the bar pretended to know how far along it is');
  assert.match(bare.els['fr-conn-prog'].textContent, /50MB so far/);
});

test('start, poll, cancel: the flow is drivable through the routes alone', { skip: SKIP_WIN_SIGNIN }, async () => {
  /**
   * DRY_RUN makes every subprocess a no-op that reports ok, so the driver
   * launches and then sits looking at a blank pane -- which is exactly enough
   * to prove the routes drive the engine: start answers with a live phase,
   * the poll sees it, cancel ends it.
   */
  connect.setTickInterval(15);
  /* The binary-present branch must be reached on the probe's own merits, not on
     the dry-run fake that #1568/#1571 taught start() to distrust. An injected
     runner is a deliberate test control: run() returns it before it consults
     DRY_RUN, so `claude --version` comes back a real ok and haveBinary stays
     true. Every other subprocess is the same no-op the dry-run comment above
     describes, so the flow still launches and sits at a blank pane. */
  connect.setRunner((file, args) => ({ ok: true, stdout: '' }));
  try {
    const started = await post('/api/connect/start');
    assert.equal(started.status, 200, started.body);
    assert.notEqual(json(started).phase, 'idle', 'start answered but nothing started');

    const polled = await req('/api/connect');
    assert.ok(String(json(polled).phase).startsWith('signin'),
      `expected a sign-in phase mid-flight, got ${json(polled).phase}`);

    const cancelled = await post('/api/connect/cancel');
    assert.equal(cancelled.status, 200);
    assert.equal(json(cancelled).phase, 'idle');
    assert.equal(json(await req('/api/connect')).phase, 'idle',
      'cancel answered idle but the state route still shows a flow');
  } finally {
    await connect.cancel().catch(() => {});
    connect.setTickInterval(700);
    connect.setRunner(null);
    connect.resetForTests();
  }
});

test('a dry-run probe does not score the binary as working (#1568/#1571)', async () => {
  /* The sandbox guard (engine/sandbox.js) names AGENT_WORKFORCE_DRY_RUN=1 as a
     remedy for a live tmux, and under it run() returns { ok:true, dryRun:true }
     WITHOUT executing. start() must NOT trust that un-run --version as a working
     binary: with a bin present (/bin/echo passes X_OK) but no injected runner,
     the probe comes back dry-run, so haveBinary is refused and the flow takes
     the install path rather than skipping it on a launcher it never invoked.
     Before the #1568 fix this went straight to a sign-in phase. */
  connect.resetForTests();          // no injected runner: a genuine dry-run probe
  connect.setTickInterval(15);
  try {
    await connect.start();
    const phase = connect.state().phase;
    assert.ok(
      phase === connect.PHASE.DOWNLOADING || phase === connect.PHASE.INSTALLING || phase === connect.PHASE.STUCK,
      `dry-run probe was trusted as a working binary (#1568): expected the install path, got ${phase}`,
    );
    assert.ok(!String(phase).startsWith('signin'),
      `dry-run probe skipped the install and went to sign-in (#1568): ${phase}`);
  } finally {
    await connect.cancel().catch(() => {});
    connect.setTickInterval(700);
    connect.resetForTests();
  }
});

test('the stuck screen offers the Terminal way out only when there is something to run', () => {
  /**
   * 🛑 #205. This note was concatenated for EVERY stuck cause, and three of the
   * five mean the program it names was never installed: the download failed, the
   * binary is not where it should be, or the install step — which is also the
   * PATH step — did not finish. **So the screen where somebody is most stuck
   * told them to open a Terminal and type a command that answers `command not
   * found`.**
   *
   * ⚠️ A STRANGER WALKS THIS PATH TONIGHT. Josh is demoing to people who will
   * install it themselves, so a dead end on step 3 of seven is a first impression
   * rather than a screenshot.
   *
   * 📌 THE FLAG IS ASKED OF THE DISK BY THE ENGINE, never inferred from which
   * cause fired — branching on the cause would derive the binary's existence
   * from the code path we happened to take.
   */
  /* This file has `pageFunction` (a callable) but no source-slicer; the
     assertions here are about the SHAPE of the branch rather than its output,
     and rendering it would need most of the first-run DOM stubbed. Sliced the
     same brace-matched way, anchored with the paren so a longer-named sibling
     cannot capture it. */
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = raw.match(/<script>([\s\S]*?)<\/script>/)[1];
  const at = script.indexOf('function frPaintConnect(');
  assert.ok(at > -1, 'frPaintConnect vanished from the page');
  let depth = 0; let end = -1;
  for (let k = script.indexOf('{', at); k < script.length; k += 1) {
    if (script[k] === '{') depth += 1;
    else if (script[k] === '}') { depth -= 1; if (depth === 0) { end = k + 1; break; } }
  }
  const src = script.slice(at, end);

  assert.match(src, /st && st\.canRunClaude/,
    'the note is unconditional again, so a person with nothing installed is told to run it');

  /* Both arms present, and only the offered one names the command. */
  assert.match(src, /open Terminal, type <b>claude<\/b>/,
    'the way out vanished entirely, including for the cases where it works');
  assert.match(src, /carry on and connect later from Settings/,
    'the no-binary case has no way forward at all, which is where it started');

  /* 🔑 THE SENTENCE THAT MUST SURVIVE BOTH ARMS. "Nothing is broken by this" is
     true whether or not there is a fallback, and it is doing the most work for
     somebody stuck part way through setup. */
  /* ⚠️ MATCHED WITHOUT THE CLOSING QUOTE. This pinned `try again'` and so was
     really asserting where the JS string ENDED, which changed the moment both
     arms started leading into the same Settings clause (#996). The sentence is
     what must survive, not its punctuation. */
  assert.match(src, /Nothing is broken by this\. You can try again/,
    'the reassurance was moved inside a branch, so one of the two paths loses it');
});

test('the port-collision message names what was seen, and the escape clears the OTLP range', () => {
  /**
   * 🛑 KOSMOS BINDS 4317, WHICH IS THE OPENTELEMETRY OTLP/gRPC DEFAULT. Found by
   * Shredder on an independent walk of the install, verified in source by
   * Splinter, and it matters tonight specifically: Josh is demoing to somebody
   * who already runs agents, which makes a collector on 4317 materially likelier
   * than average.
   *
   * ⚠️ TWO THINGS WENT WRONG AT ONCE, AND EVERY STEP BEFORE THEM SUCCEEDED.
   * The install finished, the browser correctly did not open, and the last
   * paragraph asserted a cause it could not know — *"often another account's
   * Kosmos"* — sending a person to look for a second Kosmos that does not exist.
   * Then it suggested `PORT + 1`, which is **4318, the OTLP/HTTP default**: on
   * the machine most likely to have 4317 taken, the escape hatch pointed at the
   * second-most-likely-occupied port on the box.
   *
   * 📌 A SOURCE READ, said plainly: driving a real install against a held port
   * belongs in `tools/test-install.sh`, and this pins the two properties that
   * were actively harmful so they cannot come back quietly.
   */
  /* ⚠️ COMMENT LINES STRIPPED FIRST, for the reason this file keeps re-learning:
     the comment that RECORDS a removed phrase contains that phrase, so an
     unstripped check reads the explanation as the defect. It then punishes
     writing the explanation down, which is the opposite of what it is for.
     Whole-line only — a '#' inside a printf string is part of the message. */
  const setup = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8')
    .split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');

  assert.ok(!setup.includes('often another'),
    'the message asserts a cause again; it can see the port is busy, not who has it');
  /* 🛑 THIS TEST USED TO REQUIRE THE OTLP SENTENCE AND NOW FORBIDS IT, which is
     a reversal worth stating rather than a quiet edit. It was written when the
     default port WAS 4317, where naming the collector was the single most
     useful thing the message could say. The default is 16180 now: 16180 is the
     default for nothing, so the same sentence became a confident wrong cause —
     the exact defect this test's neighbour above ("often another") exists to
     prevent. The claim did not change; the value under it did.
     🔑 A test that pins an explanation pins it relative to a value. When the
     value moves, the test is the thing that keeps the stale copy alive. */
  assert.ok(!/OpenTelemetry|collector/i.test(setup),
    'the install messages name a cause that stopped being true when the port moved off 4317');

  /* 🛑 THE ESCAPE MUST NOT BE PORT+1. */
  assert.ok(!setup.includes('_alt=$((PORT + 1))'),
    'the suggested port is 4318 again, which is the other OpenTelemetry default');
  assert.ok(setup.includes('_alt=16181'), 'the escape no longer clears the OTLP range');

  /* And the sentence that has to survive either way: the install DID work. */
  assert.ok(setup.includes('Kosmos is installed, but something else is already answering'),
    'a person whose port is busy is no longer told the install itself succeeded');
});

test('a first-time installer meets the port precondition before anything is downloaded', () => {
  /**
   * 🛑 A COLLISION USED TO BE DISCOVERED AT THE VERY END OF A FIRST INSTALL:
   * every step succeeded, the browser correctly refused to open, and the last
   * paragraph was the whole product the person ever saw. Now it is checked
   * beside the macOS floor, before the folders are made and long before the
   * tmux download — three seconds instead of a full run.
   *
   * ⚠️ FRESH INSTALLS ONLY, AND THAT IS THE LOAD-BEARING PART. On an update our
   * own board is legitimately answering until the pause stops it, so running
   * this early would abort every update with "a Kosmos board is already
   * running" — true, and exactly the wrong thing to do about it. Splinter
   * corrected his own reading of that block, which is what surfaced it: the
   * check inside the update gate is a POST-condition of `kosmos stop`, not a
   * pre-check that had been misfiled.
   */
  const setup = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8');

  const early = setup.indexOf('_portbody="$(curl');
  const mkdirAt = setup.indexOf('mkdir -p "$KOSMOS_HOME" "$BIN_DIR"');
  const download = setup.indexOf('step "Setting up the pieces Kosmos needs."');
  assert.ok(early > -1, 'the early port precondition is gone');
  assert.ok(early < mkdirAt, 'the precondition runs after the folders are made');
  assert.ok(early < download, 'the precondition runs after the download starts, which is the whole point');

  /* It must be inside a fresh-install gate, or every update dies on our own board. */
  const gate = setup.lastIndexOf('if [ "$FRESH_INSTALL" = "yes" ]; then', early);
  assert.ok(gate > -1 && gate < early,
    'the early check is not gated to fresh installs, so an update would abort on its own board');

  /* And the update path keeps its own check AFTER the stop, where it means
     "the stop did not work" rather than "somebody else is here". */
  const updGate = setup.indexOf('if [ "$FRESH_INSTALL" = "no" ] && [ -f "$KOSMOS_HOME/bin/kosmos" ] && [ -x "$KOSMOS_HOME/bin/kosmos" ]; then');
  const stop = setup.indexOf('"$KOSMOS_HOME/bin/kosmos" stop', updGate);
  const verify = setup.indexOf('_pausebody="$(curl', updGate);
  assert.ok(updGate > -1 && verify > stop, 'the update no longer verifies that its pause worked');

  /* 🛑 AND THE UNINSTALL MUST NOT HAVE ONE. An earlier version of this change
     put the verification into the uninstall path by matching the first `kosmos
     stop` in the file — which would abort `--uninstall` whenever a board was
     still answering, breaking the reversibility this installer is built on.
     `bash -n` passed it; only reading the placement caught it. */
  const uninstallStop = setup.indexOf('"$KOSMOS_HOME/bin/kosmos" stop');
  assert.ok(uninstallStop < updGate, 'expected the uninstall stop to come first in the file');
  const between = setup.slice(uninstallStop, updGate);
  assert.ok(!between.includes('_pausebody="$(curl'),
    'the uninstall path verifies the port, so a running board would abort an uninstall');

  /* Same reversal as above, on the early notice: no named cause on 16180.
     ⚠️ AGAINST THE CODE, NOT THE FILE. `setup` here is raw, comments and all,
     and the comment recording WHY the OTLP sentence was dropped contains the
     word — so this fired on the explanation of the fix. Third time this exact
     shape has bitten in two days, so the stripper is the answer rather than a
     cleverer pattern, and it is proved below rather than trusted. */
  const code = setup.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  assert.ok(/^\s*#.*OpenTelemetry/m.test(setup),
    'the premise: a comment mentioning OTLP is what this stripper has to survive');
  assert.ok(!/OpenTelemetry|collector/i.test(code),
    'the early notice names a cause that stopped being true when the port moved');

  /**
   * 🛑 AND IT WARNS RATHER THAN ABORTS. An earlier version of this change made
   * an occupied port a hard stop, and `tools/test-install.sh` caught it: the
   * considered design is that such an install EXITS 0, says so, and does not
   * open a browser onto the stranger's board. Aborting would leave somebody
   * with nothing installed over a port they can change with one word.
   */
  const arm = setup.slice(early, setup.indexOf('esac', early));
  assert.ok(!arm.includes('die "'),
    'a busy port aborts the install again; it should say so and finish');
  assert.ok(arm.includes('this install will finish'),
    'the early notice does not tell a person the install still completes');
});

test('every copy of the default port agrees, and none of them sits in the ephemeral range', () => {
  /**
   * 🛑 WAS THREE COPIES OF ONE FACT; now four independent formulas, plus
   * one pinned literal each has to agree on (#910). The primary/first
   * macOS account (uid 501 -- pinned so the single most common Kosmos
   * install changes zero observable bytes) still gets the literal
   * unchanged port; a change to any of the four computing sites
   * (`server.js` is a consumer, not a computing site: it always reads
   * whatever PORT `install/kosmos`'s `cmd_start` already resolved and
   * passed it, and only its own bare-`node server.js` dev fallback ever
   * reaches its own `|| 16180`) is invisible until somebody starts the
   * board a way that reaches a different copy -- then the icon opens one
   * port and the board is listening on another.
   *
   * 🔑 MOVED OFF 4317 because that is the OpenTelemetry OTLP/gRPC default, so
   * the people likeliest to collide with Kosmos were the people already running
   * agents -- this product's own audience. Josh picked 16180, the golden ratio:
   * unregistered, nothing clustered near it, and memorable enough to type.
   *
   * ⚠️ AND DELIBERATELY NOT IN 49152-65535, which was the tempting answer since
   * nothing ships a default there. MEASURED on macOS: that range IS the
   * ephemeral pool (`net.inet.ip.portrange.first: 49152`), so a fixed listener
   * in it collides at random, occasionally, and only sometimes -- an intermittent
   * failure nobody can reproduce, which is worse than the deterministic one it
   * would replace. The derived range for non-primary accounts (16181-20179)
   * stays inside the same safe registered band, checked below too.
   */
  const read = (rel) => fs.readFileSync(path.join(__dirname, rel), 'utf8');
  const strip = (s) => s.split('\n').filter((l) => !/^\s*(#|\/\/|\*|\/\*)/.test(l)).join('\n');

  const fromServer = /process\.env\.PORT \|\| (\d+)/.exec(strip(read('server.js')));
  const fromLauncher = /_kosmos_default_port=(\d+)/.exec(strip(read('install/kosmos')));
  const fromSetup = /_kosmos_default_port=(\d+)/.exec(strip(read('install/setup.sh')));
  // postinstall uses its own variable names (_KOSMOS_PAGE_PORT, not
  // _kosmos_default_port) since it computes the page's port as root, ahead
  // of the board it hands off to -- same fact, differently-named copy.
  const fromPostinstall = /_KOSMOS_PAGE_PORT=(\d+)$/m.exec(strip(read('install/pkg-scripts/postinstall')));
  // main.swift's pinned literal, read as text (this is a JS test, it cannot
  // compile or run Swift) -- the ONLY thing this catches is the primary-
  // account (uid 501) literal drifting; a drift in the Swift SIDE of the
  // non-primary formula still needs tools/test-install.sh's compiled-binary
  // --kosmos-app-port-selftest check, which this fast unit-test suite does
  // not run. Still worth having here: a plain `yarn test`/`node --test`
  // (no built bundle required) now catches the cheapest, most consequential
  // drift -- the one that would move the single most common Kosmos install.
  const fromSwift = /if uid == 501 \{ return (\d+) \}/.exec(strip(read('native-app/main.swift')));
  assert.ok(fromServer && fromLauncher && fromSetup && fromPostinstall && fromSwift, 'one of the five pinned-primary defaults could not be found');

  const ports = [fromServer[1], fromLauncher[1], fromSetup[1], fromPostinstall[1], fromSwift[1]].map(Number);
  assert.equal(new Set(ports).size, 1,
    'the five copies of the pinned-primary default port disagree: ' + ports.join(', ')
    + ' -- the icon and the board would open different ports for the primary account');

  const port = ports[0];
  assert.equal(port, 16180, 'the pinned-primary default moved off the literal every real install already uses');
  assert.notEqual(port, 4317, 'back on the OpenTelemetry OTLP/gRPC default');
  assert.notEqual(port, 4318, 'on the OpenTelemetry OTLP/HTTP default');
  assert.ok(port >= 1024 && port < 49152,
    'the default is in macOS\'s ephemeral range (49152+), where the kernel hands out '
    + 'ports at random -- a fixed listener there fails intermittently');

  /* #910: all THREE shell formulas that compute a NON-primary account's
     port must also agree with each other, and the whole derived range
     they can produce (16181-20179 for realistic uids) must stay clear
     of the ephemeral pool the same way the pinned literal does.
     Variable-name-agnostic on purpose: install/kosmos and install/setup.sh
     name theirs _kosmos_uid/_kosmos_default_port, postinstall names its
     own CONSOLE_UID/_KOSMOS_PAGE_PORT (it computes as root, ahead of the
     board) -- the shape (16180 + 1 + (UID % N)) is the fact that must
     hold, not the identifier spelling it. */
  const formulaOf = (src) => {
    const m = /=\$\(\(16180 \+ 1 \+ \([A-Za-z_][A-Za-z0-9_]* % (\d+)\)\)\)/.exec(strip(src));
    return m ? Number(m[1]) : null;
  };
  const modLauncher = formulaOf(read('install/kosmos'));
  const modSetup = formulaOf(read('install/setup.sh'));
  const modPostinstall = formulaOf(read('install/pkg-scripts/postinstall'));
  assert.ok(modLauncher !== null && modSetup !== null && modPostinstall !== null, 'the non-primary derivation formula could not be found in one of the three shell files');
  assert.equal(modLauncher, modSetup, 'install/kosmos and install/setup.sh use different moduli for the non-primary derivation');
  assert.equal(modLauncher, modPostinstall, 'install/pkg-scripts/postinstall uses a different modulus for the non-primary derivation -- the installing page would poll a port the board never binds');
  // The `+ 1` in the formula (16180 + 1 + (uid % mod)) is what keeps the
  // smallest possible result at 16181, never back onto the pinned-primary
  // 16180 -- structural, not something worth re-deriving in a separate
  // assertion here; the shell test-install.sh suite already pins a live
  // uid (502) through the real formula and checks the same property.
  const maxDerived = 16180 + 1 + (modLauncher - 1);
  assert.ok(maxDerived < 49152, 'the widest possible derived port reaches into the ephemeral range');
});

/* ---- the shelf's one read (#805) ---------------------------------------- */
test('/api/connections answers every built door from the engines, and a connected token door is reported connected', async () => {
  const tokendoors = require('./engine/tokendoors');
  const hetzner = tokendoors.byName('Hetzner');
  hetzner.setFetcher(async () => ({ ok: true, status: 200, body: { server: { id: 1 } } }));
  try {
    const before = json(await req('/api/connections'));
    assert.ok(before.doors, 'no doors object');
    for (const [route, st] of Object.entries(before.doors)) {
      assert.ok(st.connected === true || st.connected === false || st.connected === null, route + ' answered a fourth thing: ' + JSON.stringify(st));
    }
    assert.equal(before.doors['/api/svc/hetzner'].connected, false, 'nothing is held yet');
    assert.ok('/api/github' in before.doors && '/api/cloudflare' in before.doors && '/api/vercel' in before.doors, 'a named door is missing from the shelf');
    assert.equal(Object.keys(before.doors).length, 3 + Object.keys(tokendoors.routes()).length, 'the shelf and the page inventory disagree on how many doors there are');
    const c = await hetzner.connect('hetzner-token-long-enough-to-be-real-0123456789');
    assert.equal(c.connected, true, JSON.stringify(c));
    const after = json(await req('/api/connections'));
    assert.equal(after.doors['/api/svc/hetzner'].connected, true, 'the door says Connected and the shelf does not');
    /* A door whose check throws is could-not-check, not nothing. */
    hetzner.setFetcher(async () => { throw new Error('the verifier died'); });
    const broken = json(await req('/api/connections'));
    assert.equal(broken.doors['/api/svc/hetzner'].connected, null);
  } finally {
    await hetzner.forget().catch(() => {});
    hetzner.setFetcher(null);
  }
});

/* ---- #881: GET /api/accounts, end to end through the real route -------- */
test('GET /api/accounts confirms each Claude account live, through the real route', async () => {
  /* Vertical slice, not just the engine functions: iteration 1's review
     found no test anywhere exercised server.js's own route wiring
     (async, calling accounts.listLive() instead of list()) -- this hits
     the real, listening server the way a browser would. */
  const subscription = require('./engine/subscription');
  fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });
  fs.writeFileSync(path.join(HOME, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: 'route-881@example.com' } }));
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  try {
    const got = json(await req('/api/accounts'));
    assert.ok(Array.isArray(got.accounts), 'no accounts array in the response');
    const row = got.accounts.find((a) => a.email === 'route-881@example.com');
    assert.ok(row, 'the fixture account did not come back through the route');
    assert.equal(row.provider, 'anthropic');
    assert.equal(row.connection.state, subscription.STATE.CONNECTED, 'the route did not carry the live connection through');
    assert.equal(row.connection.checkedLive, true);
  } finally {
    subscription.setRunner(null);
    fs.rmSync(path.join(HOME, '.claude.json'), { force: true });
    fs.rmSync(path.join(HOME, '.claude'), { recursive: true, force: true });
  }
});

/* ---- #960: GET /api/accounts, OpenAI rows through the real route ------- */
test('GET /api/accounts confirms each OpenAI account live too, through the real route', async () => {
  const openaiAccounts = require('./engine/openaiaccounts');
  const subscription = require('./engine/subscription');
  const dir = path.join(HOME, '.codex');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-route960keyROUT' }));
  openaiAccounts.setFetcher(async () => ({ status: 200, body: { data: [] } }));
  try {
    const got = json(await req('/api/accounts'));
    assert.ok(Array.isArray(got.accounts), 'no accounts array in the response');
    const row = got.accounts.find((a) => a.provider === 'openai' && a.keyTail === 'ROUT');
    assert.ok(row, 'the fixture OpenAI account did not come back through the route');
    assert.equal(row.connection.state, subscription.STATE.CONNECTED, 'the route did not carry the live OpenAI connection through');
    assert.equal(row.connection.checkedLive, true);
  } finally {
    openaiAccounts.setFetcher(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HEAD /api/accounts answers without paying for a live check', async () => {
  /* Caught in challenge-loop iteration 7: the new HEAD short-circuit
     (server.js, added so a HEAD does not pay accounts.listLive()'s real
     per-account subprocess cost) had no test of its own -- only
     incidental confidence from the GET tests. This exercises it
     directly: an injected runner that would fail the test if it were
     ever actually called proves the live check is genuinely skipped,
     not just fast. Extended for #960: the OpenAI fetcher must be
     skipped too, now that GET pays for a real network call on that side
     as well. */
  const subscription = require('./engine/subscription');
  const openaiAccounts = require('./engine/openaiaccounts');
  let calledClaude = false;
  let calledOpenai = false;
  subscription.setRunner(async () => { calledClaude = true; return { stdout: JSON.stringify({ loggedIn: true }), err: null }; });
  openaiAccounts.setFetcher(async () => { calledOpenai = true; return { status: 200, body: {} }; });
  try {
    const got = await req('/api/accounts', { method: 'HEAD' });
    assert.equal(got.status, 200);
    assert.match(got.type, /application\/json/);
    assert.equal(got.body, '', 'a HEAD response must carry no body');
    assert.equal(calledClaude, false, 'HEAD must not invoke the Claude live check at all');
    assert.equal(calledOpenai, false, 'HEAD must not invoke the OpenAI live check at all');
  } finally { subscription.setRunner(null); openaiAccounts.setFetcher(null); }
});

test('#996: the first-run wizard never INSTRUCTS anybody to open a Terminal', () => {
  /**
   * 🛑 THE NORTH STAR THIS IS MEASURED AGAINST: someone non-technical gets from
   * nothing to a working agent without a Terminal. This sentence fired at the
   * least technical moment in the product -- step 3 of seven, first run, after a
   * failure -- so for the person it was written for it was a wall with a
   * helpful sign on it.
   *
   * ⭐ IT ASSERTS THE SHAPE, NOT THE ABSENCE OF A WORD. Deleting the hatch
   * would trade a non-technical person's problem for a technical one's. What
   * must be true is that the plain sentence carries no command and the command
   * sits behind a CLOSED disclosure that names the tool it needs.
   */
  const { els } = connectHarness({ phase: 'stuck', because: 'x', canRunClaude: true,
    progress: { got: 0, total: null } });
  const html = els['fr-sub'].innerHTML;
  const note = html.slice(html.indexOf('fr-note'));
  const upToHatch = note.slice(0, note.indexOf('fr-hatch') > -1 ? note.indexOf('fr-hatch') : note.length);
  assert.doesNotMatch(upToHatch, /Terminal/,
    'the plain sentence tells a first-run person to open a Terminal again');
  assert.match(note, /carry on and connect later from Settings/,
    'the branch with a runnable Claude stopped offering the in-app way forward');

  /* The hatch is present, and CLOSED: a <details> with no `open` attribute. An
     opened one is the same instruction with extra steps. */
  assert.match(note, /<details class="fr-hatch"><summary>/,
    'the escape hatch was deleted rather than moved behind a disclosure');
  assert.doesNotMatch(note, /<details class="fr-hatch"[^>]*\sopen/,
    'the hatch renders already open, so it is still addressing everybody');
  assert.match(note, /open Terminal, type <b>claude<\/b>/,
    'the hatch no longer contains the command it exists to carry');
});

test('#996: and it is not offered at all when there is nothing to run', () => {
  /* Three of the five stuck causes mean Claude was never installed, so the
     command would answer `command not found` at the worst possible moment
     (#205). The engine asks the DISK; this pins that the answer is used. */
  const { els } = connectHarness({ phase: 'stuck', because: 'x', canRunClaude: false,
    progress: { got: 0, total: null } });
  const html = els['fr-sub'].innerHTML;
  assert.doesNotMatch(html, /Terminal/,
    'a person with no Claude on disk was told to type a command that cannot run');
  assert.match(html, /carry on and connect later from Settings/);
});

/* --------------------------------------------------------------------------
   #5449: the Linux arm of the stuck card. A headless Linux server reached from a
   browser has no Terminal app; the way out is a shell on the server itself (over
   SSH), then `claude`. The platform is INJECTED (publicView serves it), so this
   runs from any box. Mac and Windows copy are unchanged (controls below).
   -------------------------------------------------------------------------- */

test('kosmos#4903 S5 review 1: on a cloud machine the stuck card offers no shell or Terminal hatch (it is reached only through a browser)', () => {
  const st = { phase: 'stuck', because: 'x', platform: 'linux', canRunClaude: true, progress: { got: 0, total: null } };
  const cloudNote = connectHarness(st, { cloud: true }).els['fr-sub'].innerHTML;
  assert.doesNotMatch(cloudNote, /fr-hatch|SSH|Terminal|Have a shell/, 'a cloud machine was offered a way out it cannot take');
  assert.match(cloudNote, /Nothing is broken by this\. You can try again/, 'the way on is gone too');
  // CONTROL: the same state on a Linux server that is NOT a cloud machine keeps its #5449 hatch.
  assert.match(connectHarness(st).els['fr-sub'].innerHTML, /Have a shell on the server\?/);
});

test('#5449: on Linux the stuck card names a way out a headless-server person can take', () => {
  const { els } = connectHarness({ phase: 'stuck', because: 'x', platform: 'linux',
    canRunClaude: true, progress: { got: 0, total: null } });
  const html = els['fr-sub'].innerHTML;
  const note = html.slice(html.indexOf('fr-note'));
  /* The way out is behind a CLOSED disclosure, like the Mac one. */
  assert.match(note, /<details class="fr-hatch"><summary>Have a shell on the server\?<\/summary>/,
    'the Linux escape hatch is missing or not behind a disclosure');
  assert.doesNotMatch(note, /<details class="fr-hatch"[^>]*\sopen/,
    'the Linux hatch renders already open, so it addresses everybody');
  assert.match(note, /connect over SSH/,
    'the Linux hatch does not name the way onto a headless server');
  assert.match(note, /type <b>claude<\/b>/,
    'the Linux hatch lost the command it exists to carry');
  /* The Mac imperative must not reach a Linux reader: there is no Terminal app. */
  assert.doesNotMatch(note, /open Terminal, type <b>claude<\/b>/,
    'a headless Linux server is told to open a Terminal app it does not have');
});

test('#5449 CONTROL: the Linux hatch appears nowhere on a Mac, and the Mac hatch nowhere on Linux', () => {
  /* Same painter, same phase, one field different, so neither arm leaks into the
     other. Without this both hatches could render on every platform. */
  const mac = connectHarness({ phase: 'stuck', because: 'x', platform: 'darwin',
    canRunClaude: true, progress: { got: 0, total: null } }).els['fr-sub'].innerHTML;
  assert.doesNotMatch(mac, /Have a shell on the server|connect over SSH/,
    'the Linux way out is shown on a Mac');
  assert.match(mac, /open Terminal, type <b>claude<\/b>/,
    'the Mac arm lost its own way out');

  const linux = connectHarness({ phase: 'stuck', because: 'x', platform: 'linux',
    canRunClaude: true, progress: { got: 0, total: null } }).els['fr-sub'].innerHTML;
  assert.doesNotMatch(linux, /Already use Terminal\?/,
    'the Mac hatch is shown on Linux');
});

test('#5449: and the Linux hatch is not offered when there is nothing to run', () => {
  /* Same canRunClaude gate as Mac: three of five stuck causes mean Claude was
     never installed, so the command would answer `command not found` (#205). */
  const { els } = connectHarness({ phase: 'stuck', because: 'x', platform: 'linux',
    canRunClaude: false, progress: { got: 0, total: null } });
  const html = els['fr-sub'].innerHTML;
  assert.doesNotMatch(html, /Have a shell on the server|connect over SSH/,
    'a Linux box with no Claude on disk is told to run a command that cannot run');
  assert.match(html, /carry on and connect later from Settings/);
});

/* --------------------------------------------------------------------------
   #570: the Windows arm of the stuck card. Every input is INJECTED into the
   painter -- the platform arrives in the state `publicView` serves, never from
   `process.platform` -- so both arms run from either kind of box.
   -------------------------------------------------------------------------- */

/** The stuck state as the engine serves it on a clean Windows box. */
function win32Stuck(over) {
  return {
    phase: 'stuck',
    because: 'this platform (win32) is not supported; the Claude Code binary is a macOS build and was not downloaded',
    platform: 'win32',
    canInstallClaude: false,
    canRunClaude: false,
    progress: { got: 0, total: null },
    ...over,
  };
}

test('#570: on Windows the stuck card says whose job the install is, and how to do it', () => {
  /**
   * 🛑 THE DEFECT: THE CARD WAS HONEST AND STILL A DEAD END. `download()`
   * refuses on win32 before any bytes move -- correctly, the binary it would
   * fetch is a macOS build -- and that sentence reaches the card verbatim. What
   * followed was "Try again" (the same doomed download) and "Continue anyway"
   * (a board that cannot make a working agent). Nowhere in the engine, the web
   * assets, the README or the docs was a Windows user told how to get Claude
   * Code, while `engine/platform.js`'s own note assumed they would install it
   * themselves.
   *
   * ⚠️ THE COMMAND IS PINNED BECAUSE IT IS THE WHOLE POINT. A card that says
   * "install it yourself" without saying how has moved the dead end forward by
   * one sentence. Measured 2026-09-09: `https://claude.ai/install.ps1` answers
   * 200 with a PowerShell installer that reads the same `downloads.claude.ai`
   * manifest this module's own downloader reads, verifies a SHA256, and runs
   * `claude install` -- which lands `claude.exe` on the rung
   * `runners.resolveBin('claude')` looks at.
   */
  const { els, actions } = connectHarness(win32Stuck());
  const html = els['fr-sub'].innerHTML;

  /* win32-board-copy (W-14): the audit's wording. It says whose step it is and how to open
     PowerShell, and it no longer explains the internal "macOS build" reason. */
  assert.match(html, /Kosmos can&rsquo;t install Claude Code for you on Windows yet, so this one step is yours/,
    'the Windows card still does not say that the install is the person\'s to do');
  assert.match(html, /Open the Start menu, type <b>PowerShell<\/b>, and press Enter/,
    'the card assumes the person can already open PowerShell');
  /* Scoped to the NOTE: the engine's refusal (the detail line above it) still names the
     macOS build, and rewording that refusal is a separate card (parity audit P2 #16). */
  const noteHtml = html.slice(html.indexOf('<div class="fr-note">'));
  assert.ok(noteHtml.length > 20, 'the note is not on the card');
  assert.doesNotMatch(noteHtml, /macOS build/, 'the note explains Kosmos internals to a Windows user again');
  assert.match(html, /irm https:\/\/claude\.ai\/install\.ps1 \| iex/,
    'the card names no command, so "install it yourself" is a dead end one sentence further on');
  assert.match(html, /<button class="btn-quiet fr-copy" type="button" data-copy-command>Copy<\/button>/,
    'the command a person must paste has no Copy button');
  assert.match(html, /click <b>Try again<\/b>/,
    'nothing tells the person what to do once the install finishes');
  /* The durable half, BESIDE the command rather than instead of it: a command in
     shipped source ages, a vendor page does not. */
  assert.match(html, /code\.claude\.com\/docs\/en\/quickstart/,
    'no durable pointer, so a changed install route leaves this card wrong with nothing to check');
  assert.ok(actions && actions.primary === 'Try again' && actions.alt === 'Continue anyway',
    'the Windows arm changed the buttons; the refusal and its two exits are unchanged on purpose');

  /* 🔑 THE COMMAND'S BOX HAS TO BE DRESSED, the same check the roster's state
     pill carries. An undressed class renders the one line a person must copy
     exactly as unstyled body text -- and the whole card is about that line. */
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const cls = (html.match(/<pre class="([^"]+)">irm /) || [])[1];
  assert.ok(cls, 'the command is no longer in a <pre>, so it wraps into the sentence around it');
  assert.match(page, new RegExp('\\.' + cls + '\\s*\\{'),
    `the stylesheet dresses no .${cls}, so the command renders as plain body text`);
});

test('#570 CONTROL: the Windows sentence appears nowhere on a Mac', () => {
  /* Same painter, same phase, two fields different. Without this the test above
     passes for a card that shows the PowerShell command to everybody. */
  const { els } = connectHarness({ phase: 'stuck', because: 'x', platform: 'darwin',
    canInstallClaude: true, canRunClaude: false, progress: { got: 0, total: null } });
  const html = els['fr-sub'].innerHTML;
  assert.doesNotMatch(html, /PowerShell|install\.ps1/,
    'a Mac is being told to run a Windows command');
  assert.match(html, /Nothing is broken by this\. You can try again/,
    'the Mac arm lost the sentence it has always had');
});

test('#570: the note retires itself the day Kosmos can install Claude Code on Windows', () => {
  /**
   * 🔑 GATED ON THE CAPABILITY, NOT ON THE PLATFORM ALONE. "Install it yourself"
   * is true because Kosmos publishes no runner build for this OS, and that is a
   * fact that can change -- `platform.js` split `RUNNER_DOWNLOADS` out of
   * `SUPPORTED` for exactly that reason. Keyed on `win32` alone this card would
   * go on naming a command nobody needs.
   */
  const { els } = connectHarness(win32Stuck({ canInstallClaude: true }));
  assert.doesNotMatch(els['fr-sub'].innerHTML, /install\.ps1/,
    'the card still hands the install to the person after Kosmos gained the ability to do it');
});

/* win32-signin-web-copy: the reason connect.js serves on a Windows PC while its sign-in host
   is off (engine/connect.win32signin.test.js pins the engine half). Read from the source so
   this file keeps requiring nothing that freezes a data root. */
const WINDOWS_SIGNIN_UNAVAILABLE = fs.readFileSync(path.join(__dirname, 'engine', 'connect.js'), 'utf8')
  .match(/const WINDOWS_SIGNIN_UNAVAILABLE_BECAUSE = '([^']+)';/)[1];

/* The line connect.js records for a Windows PC whose Claude Code sits under a user name with a
   space and an apostrophe, built by the engine's own quoting (engine/win32signin.test.js pins it). */
const WINDOWS_CLAUDE_FILE = "C:\\Users\\Mary O'Brien\\.local\\bin\\claude.exe";
const WINDOWS_SIGNIN_LINE = require('./engine/win32signin').signinLineForClaudeFile(WINDOWS_CLAUDE_FILE);
const WINDOWS_SIGNIN_LINE_ON_THE_CARD = '<div class="fr-cmd-row"><pre class="fr-cmd">'
  + "&amp; 'C:\\Users\\Mary O''Brien\\.local\\bin\\claude.exe' auth login --claudeai"
  + '</pre><button class="btn-quiet fr-copy" type="button" data-copy-command>Copy</button></div>';

test('win32-signin-web-copy: a Windows PC that already has Claude Code is not told to install it, and sees the sign-in steps open', () => {
  /**
   * 🛑 THE DEFECT, AND WHY THIS REPLACES #570's "keeps both notes" ARM. The install note was
   * gated on the platform and canInstallClaude alone, and canInstallClaude is false on every
   * Windows PC. So a PC where `runners.resolveBin('claude')` FOUND Claude Code (the engine's
   * canRunClaude) was still told "this one step is yours" and handed the install command,
   * above the hatch telling it to run the program it has. There is no "part way" box here:
   * canRunClaude is the disk saying the program is there.
   */
  const { els, actions } = connectHarness(win32Stuck({ because: WINDOWS_SIGNIN_UNAVAILABLE, canRunClaude: true,
    claudeSigninCommand: WINDOWS_SIGNIN_LINE }));
  const html = els['fr-sub'].innerHTML;
  assert.doesNotMatch(html, /install\.ps1|this one step is yours/, 'a PC that has Claude Code was told to install it');
  assert.equal(html.split(WINDOWS_SIGNIN_UNAVAILABLE).length - 1, 1, 'the engine\'s reason is not on the card exactly once');
  assert.ok(html.includes('<details class="fr-hatch" open><summary>Sign in to Claude yourself</summary>'),
    'the one way through is closed behind a disclosure, or gone');
  assert.ok(html.includes(WINDOWS_SIGNIN_LINE_ON_THE_CARD), 'the engine\'s line is not on the card verbatim beside a Copy button: ' + html);
  assert.equal((html.match(/<pre class="fr-cmd">/g) || []).length, 1, 'the card shows more than one command');
  assert.doesNotMatch(html, /type <b>claude<\/b>/i, 'the card tells the person to type bare claude, which a PATH may not find');
  assert.match(html, /If PowerShell asks for a code, copy the code your browser shows and paste it into PowerShell\. When PowerShell says <b>Login successful<\/b>, come back here and click <b>Try again<\/b>\.<\/details>/,
    'the hatch no longer tells the person what to do if PowerShell asks for a code');
  assert.match(html, /Nothing is broken by this\. You can try again, or carry on and connect later from Settings\./);
  assert.ok(actions && actions.primary === 'Try again' && actions.alt === 'Continue anyway');
});

test('win32-signin-web-copy #2645: an EXPIRED sign-in stuck with no Windows host is shown the auth login line, never bare claude', () => {
  /* The record as the engine serves it: engine/connect.win32signin.test.js drives a dead
     credential with the Windows host off to STUCK and pins that becomeStuck records this line.
     Here the real publicView serves it and the real painter shows it. A bare `claude` would
     drop that credential into the REPL ("Not logged in") with nothing to follow. */
  const served = connect.publicView({ phase: 'stuck', because: connect.WINDOWS_SIGNIN_UNAVAILABLE_BECAUSE, tail: null,
    startedOnce: true, deadCredential: true, canRunClaude: true, claudeSigninCommand: WINDOWS_SIGNIN_LINE }, 'win32');
  const { els } = connectHarness({ ...served, progress: { got: 0, total: null } });
  const html = els['fr-sub'].innerHTML;
  const shown = (html.match(/<pre class="fr-cmd">([^<]*)<\/pre>/) || [])[1];
  assert.equal(shown, "&amp; 'C:\\Users\\Mary O''Brien\\.local\\bin\\claude.exe' auth login --claudeai",
    'the expired sign-in card does not show the engine\'s auth login line');
  assert.doesNotMatch(html, /type <b>claude<\/b>/i);
});

test('win32-signin-web-copy: a Windows PC the engine named no file for gets the card for a PC without Claude Code', () => {
  /* canRunClaude with no line means the two asks disagreed at stuck time; the hatch is withheld
     rather than offered with nothing to paste. */
  const { els } = connectHarness(win32Stuck({ because: WINDOWS_SIGNIN_UNAVAILABLE, canRunClaude: true, claudeSigninCommand: null }));
  const html = els['fr-sub'].innerHTML;
  assert.match(html, /irm https:\/\/claude\.ai\/install\.ps1 \| iex/, 'a PC with no line lost the way to get Claude Code');
  assert.doesNotMatch(html, /fr-hatch/, 'a hatch was offered with no line to paste');
});

test('win32-signin-web-copy CONTROL: a Windows PC without Claude Code still gets the install steps, and no sign-in hatch', () => {
  /* The other side of the same gate. A gate that dropped the note for everybody would pass
     the arm above; this one reds it. */
  const { els } = connectHarness(win32Stuck());
  const html = els['fr-sub'].innerHTML;
  assert.match(html, /irm https:\/\/claude\.ai\/install\.ps1 \| iex/, 'a PC with no Claude Code lost the way to get it');
  assert.doesNotMatch(html, /fr-hatch/, 'a PC with no Claude Code was told to run it');
});

test('win32-signin-web-copy MAC UNCHANGED: the stuck card note is byte-identical for every capability the engine can serve', () => {
  const MAC_NOTE = '<div class="fr-note">Nothing is broken by this. You can try again, or carry on and connect later from Settings.';
  const MAC_HATCH = '<details class="fr-hatch"><summary>Already use Terminal?</summary>'
    + 'You can sign in to Claude outside Kosmos: open Terminal, type <b>claude</b>, '
    + 'and follow its sign-in. Then come back and press Try again.</details>';
  for (const platform of ['darwin', undefined]) {
    for (const canInstallClaude of [true, false]) {
      for (const canRunClaude of [true, false]) {
        /* A line in the state too: a Mac never records one, and must not show one if it did. */
        const { els } = connectHarness({ phase: 'stuck', because: 'we could not open the window Claude signs in through',
          platform, canInstallClaude, canRunClaude, claudeSigninCommand: WINDOWS_SIGNIN_LINE, progress: { got: 0, total: null } });
        const html = els['fr-sub'].innerHTML;
        assert.equal(html.slice(html.indexOf('<div class="fr-note">')), MAC_NOTE + (canRunClaude ? MAC_HATCH : '') + '</div>',
          `the Mac note changed for platform=${platform} canInstallClaude=${canInstallClaude} canRunClaude=${canRunClaude}`);
      }
    }
  }
});

/* #4309: no sweep in this file may have started the host's gh or vercel (a writer the test cannot stop). */
test('#4309: no host gh or vercel ran with this sandbox as its home', () => {
  hostClis.assertNoHostCli(assert, HOME);
});

test('kosmos#8783: the cloud code step brings the sign-in box into view when drawn, and not on the waiting step', () => {
  const code = connectHarness({ phase: 'signin-awaiting-code', progress: null }, { cloud: true });
  assert.equal(code.reveals, 1, 'the code step was drawn without bringing it into view');
  const waiting = connectHarness({ phase: 'signin-launching', progress: null }, { cloud: true });
  assert.equal(waiting.reveals, 0, 'CONTROL: a step with no code field does not scroll');
});

test('kosmos#11249: a failed sign-in is brought into view once, and a repeat poll of the same failure does not scroll', () => {
  const stuck = { phase: 'stuck', because: 'the sign-in closed before Claude finished. Try again to start a new one' };
  const first = connectHarness(stuck);
  assert.equal(first.reveals, 1, 'the failure was drawn without bringing its reason into view');
  first.paint(stuck);
  assert.equal(globalThis.__reveals(), 1, 'a repeat poll must not scroll again (it would fight the person)');
  first.paint({ ...stuck, because: 'Claude said the sign-in failed. Try again to start a new one' });
  assert.equal(globalThis.__reveals(), 2, 'a different reason is brought into view');
  const old = connectHarness({ phase: 'idle' });
  old.paint({ ...stuck, arriving: true });
  assert.match(old.els['fr-sub'].innerHTML, /closed before Claude finished/i, 'an old failure is still drawn');
  assert.equal(globalThis.__reveals(), 0, 'an old failure met on arriving at the step must not move the page');
});

test('kosmos#11253: an interruption is brought into view the first time it is met, arriving or not, and never again', () => {
  const one = { phase: 'interrupted', before: 'downloading', interruptedAt: '2026-12-16T01:00:00.000Z', arriving: true };
  const { paint, els } = connectHarness(one);
  assert.match(els['fr-sub'].innerHTML, /Kosmos was closed while it was/, 'the explanation is not drawn');
  assert.equal(globalThis.__reveals(), 1, 'the first meeting, on arriving at the step, did not bring the explanation into view');
  paint({ phase: 'idle' });   // something else drawn in between, so the repeat-paint return is not what stops it
  paint(one);
  assert.equal(globalThis.__reveals(), 1, 'the same interruption moved the page a second time');
  paint({ ...one, interruptedAt: '2026-12-16T02:00:00.000Z', arriving: undefined });
  assert.equal(globalThis.__reveals(), 1, 'the painter redraws only on a new phase or reason');
  paint({ phase: 'signin-launching' });
  paint({ ...one, interruptedAt: '2026-12-16T02:00:00.000Z', arriving: undefined });
  assert.equal(globalThis.__reveals(), 2, 'a new interruption was not brought into view');
});

test('kosmos#11253: an interruption met while another provider\'s form is open, or setup is closed, moves nothing, and is still news afterwards', () => {
  const one = { phase: 'interrupted', before: 'downloading', interruptedAt: '2026-12-16T01:00:00.000Z', arriving: true };
  const { paint, els } = connectHarness({ phase: 'idle' });
  let open = true;
  const asked = [];
  els['fr-pane-5'] = { querySelector: (sel) => { asked.push(sel); return open ? {} : null; } };
  paint(one);
  assert.match(els['fr-sub'].innerHTML, /Kosmos was closed while it was/, 'the explanation is not drawn');
  assert.equal(globalThis.__reveals(), 0, 'the page moved under an open form');
  assert.deepEqual(asked, ['.fr-confirm:not([hidden]):not(#fr-claude-confirm)']);
  open = false;
  els.firstrun = { hidden: true };
  paint({ phase: 'signin-launching' });
  paint(one);
  assert.equal(globalThis.__reveals(), 0, 'setup is closed, so nothing could be brought into view');
  els.firstrun.hidden = false;
  paint({ phase: 'signin-launching' });
  paint(one);
  assert.equal(globalThis.__reveals(), 1, 'an interruption that was not brought into view was remembered as shown');
});

test('kosmos#11253: which interruption was shown is remembered past a reload, and without storage for the page', () => {
  const make = (storage) => pageFunction('frInterruptionIsNews',
    "const FR_INTERRUPTION_SEEN_KEY = 'k'; let FR_INTERRUPTION_SEEN = null; const localStorage = globalThis.__store11253;", globalThis.__store11253 = storage);
  const kept = {};
  const store = { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = v; } };
  assert.equal(make(store)('a'), true);
  const reloaded = make(store);
  assert.equal(reloaded('a'), false, 'a reload forgot the interruption was shown');
  assert.equal(reloaded('b'), true, 'CONTROL: another interruption is news');
  const refuses = () => { throw new Error('no storage'); };
  const bare = make({ getItem: refuses, setItem: refuses });
  assert.equal(bare('a'), true);
  assert.equal(bare('a'), false, 'with no storage the page itself forgot');
});

test('kosmos#11253: the board says which interruption it is, the same every time, and only for an interruption', () => {
  connect.resetForTests();
  const file = connect.STATE_FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const at = new Date(Date.now() - 60000).toISOString();
  try {
    fs.writeFileSync(file, JSON.stringify({ phase: 'signin-browser-open', pid: 999999999, updatedAt: at }));
    assert.equal(connect.state().phase, 'interrupted');
    assert.equal(connect.state().interruptedAt, at);
    assert.equal(connect.state().interruptedAt, at, 'a second look dated the same interruption differently');
    assert.equal(connect.publicView({ phase: 'stuck', because: 'x', updatedAt: at }).interruptedAt, null, 'CONTROL: a failure is not an interruption');
  } finally {
    fs.rmSync(file, { force: true });
    connect.resetForTests();
  }
});

test('kosmos#8783: the late link (a tick after the code step) brings the box into view again, once per new link (never on a repeat poll)', () => {
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const script = raw.match(/<script>([\s\S]*?)<\/script>/)[1];
  let reveals = 0;
  const els = { 'fr-conn-url': { innerHTML: '' }, 'fr-conn-code': {} };
  globalThis.__rv = () => { reveals += 1; };
  globalThis.__els8783 = els;
  const paintUrl = pageFunction('frConnPaintUrl', 'const esc = ' + pageFunction('esc').toString() + ';\n'
    + 'function onCloudMachine() { return true; }\n' + pageFunction('signinOpensNoBrowserHere').toString() + '\n'
    + script.match(/const CLOUD_SIGNIN_SAY = \{[^}]*\};/)[0] + '\n' + pageFunction('frCloudSigninDetail').toString() + '\n'
    + 'const document = { getElementById: (id) => globalThis.__els8783[id] || null };\n'
    + 'function frRevealClaude() { globalThis.__rv(); }');   // kosmos#11324: the link asks the rule, which is tested on its own
  const st = { phase: 'signin-awaiting-code' };
  paintUrl('https://claude.ai/oauth/a', st);
  assert.equal(reveals, 1, 'the link arrived and the box was not brought into view');
  paintUrl('https://claude.ai/oauth/a', st);
  assert.equal(reveals, 1, 'a repeat poll with the same link must not scroll again (it would fight the person)');
  paintUrl('https://claude.ai/oauth/b', st);
  assert.equal(reveals, 2, 'a new link scrolls once more');
  delete els['fr-conn-code'];
  paintUrl('https://claude.ai/oauth/c', st);
  assert.equal(reveals, 2, 'CONTROL: with no code field on screen (another step) nothing scrolls');
});

test('kosmos#8783: frConnRevealCode scrolls the whole sign-in box, then the field row (in that order), and never focuses', () => {
  const order = [];
  globalThis.__box8783 = { scrollIntoView: (o) => order.push(['box', o.block]) };
  const reveal = pageFunction('frConnRevealCode', 'const document = { getElementById: (id) => id === "fr-sub" ? globalThis.__box8783 : null };\n'
    + 'const requestAnimationFrame = (f) => f();');
  reveal();
  assert.deepEqual(order, [['box', 'nearest']], 'with no field drawn only the box is scrolled');
  order.length = 0;
  globalThis.__field8783 = { parentNode: { scrollIntoView: (o) => order.push(['row', o.block]) } };
  const reveal2 = pageFunction('frConnRevealCode', 'const document = { getElementById: (id) => id === "fr-sub" ? globalThis.__box8783 : id === "fr-conn-code" ? globalThis.__field8783 : null };\n'
    + 'const requestAnimationFrame = (f) => f();');
  reveal2();
  assert.deepEqual(order, [['box', 'nearest'], ['row', 'nearest']], 'the box first, then the field row, so a tall box cannot leave the field under the footer');
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const fn = raw.slice(raw.indexOf('function frConnRevealCode()'), raw.indexOf('\n}\n', raw.indexOf('function frConnRevealCode()')));
  assert.doesNotMatch(fn, /\.focus\(/, 'the field must not be focused (the keyboard covers the sign-in link)');
});

test('kosmos#11324: what Claude\'s box could not show while another form was open is shown once, after it closes, if it still says the same', () => {
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const fns = ['frRevealClaude', 'frHoldClaude', 'frRevealClaudeLine', 'frClaudeStillSays', 'frOwesClaude', 'frSawClaude', 'frPayClaude', 'frMayMoveToClaude', 'frOtherOpenForm'].map((n) => {
    const at = raw.indexOf(`function ${n}(`); assert.ok(at > 0, `${n} is gone`);
    return raw.slice(at, raw.indexOf('\n}\n', at) + 2);
  }).join('\n');
  const w = new Function(`
    let FR_CLAUDE_OWED = null, FR_CLAUDE_OWED_WATCH = null, FR_CLAUDE_OWED_LINE = null, FR_CLAUDE_OWED_LEFT = false, FR_CONN_LAST = 'stuck|a', FR_STEP = 5;
    const w = { msg: { textContent: '' }, lineMoves: 0, scrolls: new Set(), moves: 0, open: true, setup: true, box: false, watching: 0, changed: null, frames: [], form: { textContent: '' } };
    const pane = { querySelector: () => (w.open ? {} : null) };
    const body = { addEventListener: (_, f) => w.scrolls.add(f), removeEventListener: (_, f) => w.scrolls.delete(f) };
    const document = { querySelector: () => body, getElementById: (id) => (id === 'fr-sub-msg' ? w.msg : id === 'fr-pane-5' ? pane : id === 'firstrun' ? { hidden: !w.setup } : null) };
    class MutationObserver { constructor(f) { w.changed = f; } observe() { w.watching += 1; } disconnect() { w.watching -= 1; w.changed = null; } }
    const requestAnimationFrame = (f) => { w.frames.push(f); };
    const frCollapseProviders = () => {};
    const frClaudeOwedLine = () => String(FR_CLAUDE_OWED).startsWith('line|');
    const frRevealReason = (el) => { if (el === w.msg) w.lineMoves += 1; };
    const frClaudeInView = () => w.box;
    const frOpenFormLine = () => (w.open ? { el: w.form, said: w.form.textContent } : null);
    function frConnRevealCode() { w.moves += 1; }
    ${fns}
    w.reveal = frRevealClaude; w.line = frRevealClaudeLine; w.pressed = () => { frCollapseProviders.opening = true; }; w.answered = () => { frCollapseProviders.opening = false; }; w.owed = () => FR_CLAUDE_OWED; w.says = (t) => { FR_CONN_LAST = t; }; w.step = (n) => { FR_STEP = n; if (n !== 5) FR_CLAUDE_OWED_LEFT = true; };
    w.frame = () => { for (const f of w.frames.splice(0)) f(); };
    w.close = () => { w.open = false; if (w.changed) w.changed(); w.frame(); };
    return w;`);
  const held = () => { const x = w(); x.reveal(); x.frame(); return x; };

  let x = held();
  assert.deepEqual([x.moves, x.owed(), x.watching], [0, 'stuck|a', 1], 'with a form open the page must not move, and the box is owed');
  x.reveal(); x.frame();
  assert.equal(x.watching, 1, 'one watch, however often it is held back');
  x.close();
  assert.deepEqual([x.moves, x.owed(), x.watching], [1, null, 0], 'the form closed: shown once, and nothing is watched any more');

  x = held(); x.changed(); x.frame();
  assert.deepEqual([x.moves, x.owed()], [0, 'stuck|a'], 'one panel gave way to the next: a form is still open');

  x = held(); x.says('signin-completing|'); x.close();
  assert.deepEqual([x.moves, x.owed(), x.watching], [0, null, 0], 'the box says something else by now: nothing to show');

  x = held(); x.step(6); x.close();
  assert.deepEqual([x.moves, x.owed()], [0, 'stuck|a'], 'closed by leaving the step: not seen, so still owed for coming back');
  x.step(5); x.changed(); x.frame();
  assert.deepEqual([x.moves, x.owed()], [0, 'stuck|a'], 'back on the step before the board answered: the box is empty, so that is not showing it');
  x.reveal();
  assert.deepEqual([x.moves, x.owed(), x.watching], [1, null, 0], 'the answer drew the box: shown, once');

  x = held(); x.form.textContent = 'Grok is connected'; x.close();
  assert.deepEqual([x.moves, x.owed()], [0, 'stuck|a'], 'the form closed because it is done: the page stays with that line, and the box is still owed');
  x = w(); x.form.textContent = 'That key was refused'; x.reveal(); x.frame(); x.close();
  assert.equal(x.moves, 1, 'CONTROL: a line that was there before does not hold it back');

  x = held(); x.box = true; for (const f of [...x.scrolls]) f(); x.box = false; x.close();
  assert.deepEqual([x.moves, x.owed(), x.watching, x.scrolls.size], [0, null, 0, 0], 'the person scrolled to it by themselves: seen, so never moved to, and nothing is watched any more');
  assert.match(raw.slice(raw.indexOf('function frGo(step)'), raw.indexOf('function frGo(step)') + 4000), /if \(step !== 5\) FR_CLAUDE_OWED_LEFT = true;/, 'frGo no longer notes that the step was left');

  x = held(); x.pressed(); x.close();
  assert.deepEqual([x.moves, x.owed()], [0, 'stuck|a'], 'another provider was pressed and its form is still on its way: not closed, so nothing moves');
  x.answered(); x.open = true; x.changed(); x.frame(); x.close();
  assert.deepEqual([x.moves, x.owed()], [1, null], 'that form came and was closed: shown once');

  x = w(); x.open = false; x.pressed(); x.reveal(); x.frame();
  assert.deepEqual([x.moves, x.owed()], [0, 'stuck|a'], 'a failure that lands while the next form is on its way waits too');

  x = w(); x.msg.textContent = 'Claude needs a download first.'; x.line(); x.frame();
  assert.equal(x.owed(), 'line|Claude needs a download first.', 'a line written while a form is open is owed too');
  x.close();
  assert.deepEqual([x.lineMoves, x.moves, x.owed()], [1, 0, null], 'and the line itself is shown once');
  x = w(); x.msg.textContent = 'a'; x.line(); x.frame(); x.msg.textContent = ''; x.close();
  assert.deepEqual([x.lineMoves, x.owed()], [0, null], 'a line that is gone is not shown');
  x = w(); x.open = false; x.msg.textContent = 'a'; x.line(); x.frame();
  assert.deepEqual([x.lineMoves, x.owed()], [0, null], 'CONTROL: no other form open: as before');

  x = w(); x.box = true; x.reveal(); x.frame(); x.close();
  assert.equal(x.moves, 0, 'it was in view beside the form: seen, so never moved to');

  x = w(); x.open = false; x.reveal();
  assert.deepEqual([x.moves, x.owed(), x.watching], [1, null, 0], 'CONTROL: no other form open: the page moves at once, as before');
});

test('kosmos#8783: the wizard body fades its bottom edge only while content sits below (Mona Lisa\'s design)', () => {
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(raw, /#firstrun \.fr-body\[data-edge="b"\] \{ -webkit-mask-image: linear-gradient\(to bottom, #000 calc\(100% - 32px\), transparent\);/,
    'the fade CSS is missing or changed');
  assert.match(raw, /#firstrun \.fr-body\[data-edge="b"\][^}]*[;\s]mask-image: linear-gradient\(to bottom, #000 calc\(100% - 32px\), transparent\);/,
    'the unprefixed mask-image line is missing');
  const margin = raw.match(/#firstrun \.fr-code-row \{ scroll-margin-bottom: (\d+)px; \}/);
  assert.ok(margin && Number(margin[1]) > 32, 'the code row must stop clear of the 32px fade when brought into view');
  const start = raw.indexOf('(function frBodyEdge() {');
  assert.ok(start > 0, 'the edge script is missing');
  const iife = raw.slice(start, raw.indexOf('})();', start) + 5);
  let onScroll = null;
  const body = { scrollHeight: 900, clientHeight: 500, scrollTop: 0, dataset: {},
    addEventListener: (ev, fn) => { if (ev === 'scroll') onScroll = fn; } };
  const run = new Function('document', 'window', 'ResizeObserver', 'MutationObserver', 'requestAnimationFrame', iife);
  const observers = [];
  class FakeObserver { constructor(cb) { this.cb = cb; observers.push(this); } observe(target, opts) { this.target = target; this.opts = opts; } }
  run({ querySelector: (q) => (q === '#firstrun .fr-body' ? body : null) }, { addEventListener() {} }, FakeObserver, FakeObserver, (f) => f());
  const mo = observers.find((o) => o.opts && o.opts.childList);
  assert.ok(mo, 'a MutationObserver watches the body');
  assert.ok(!mo.opts.attributeFilter.includes('data-edge'), 'its own data-edge write must not wake it (a loop)');
  assert.ok(observers.some((o) => !o.opts), 'a ResizeObserver watches the body');
  assert.equal(body.dataset.edge, 'b', 'content below the fold: the fade is on');
  body.scrollTop = 400; onScroll();
  assert.equal(body.dataset.edge, '', 'scrolled to the bottom: the fade is gone');
  body.scrollTop = 100; onScroll();
  assert.equal(body.dataset.edge, 'b', 'scrolled back up: on again');
  body.scrollTop = 400; onScroll(); assert.equal(body.dataset.edge, '');
  body.scrollHeight = 1400; mo.cb();   // a step redraws and grows after it appeared (the late sign-in link)
  assert.equal(body.dataset.edge, 'b', 'a redraw that adds content below re-marks the edge');
  const short = { scrollHeight: 400, clientHeight: 500, scrollTop: 0, dataset: {}, addEventListener() {} };
  run({ querySelector: () => short }, { addEventListener() {} }, undefined, undefined, (f) => f());
  assert.equal(short.dataset.edge, '', 'CONTROL: nothing to scroll, no fade');
});

test('kosmos#11424: an answer to "Use code" comes into view with another form open, once, unless the person is in that form', async () => {
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const fns = ['frRevealClaude', 'frClaudeOwnCode', 'frClaudeOwnCodeEnd', 'frMayMoveToClaude', 'frOtherOpenForm', 'frOwesClaude', 'frHoldClaude', 'frProviderPressed', 'frInOtherOpenForm'].map((n) => {
    const at = raw.indexOf(`function ${n}(`); assert.ok(at > 0, `${n} is gone`);
    return raw.slice(at, raw.indexOf('\n}\n', at) + 2);
  }).join('\n');
  const submitAt = raw.indexOf('async function frConnSubmitCode()'); assert.ok(submitAt > 0, 'frConnSubmitCode is gone');
  const submit = raw.slice(submitAt, raw.indexOf('\n}\n', submitAt) + 2);
  const settleAt = raw.indexOf('async function frConnSettle()'); assert.ok(settleAt > 0, 'frConnSettle is gone');
  const settle = raw.slice(settleAt, raw.indexOf('\n}\n', settleAt) + 2);
  assert.match(raw, /addEventListener\('click', frClaudeOwnCodeEnd, true\)/, 'a press in another form ends it (a click: a touch scroll that starts there is not one)');
  assert.doesNotMatch(raw, /addEventListener\('pointerdown', frClaudeOwnCodeEnd/, 'not on pointerdown');
  assert.match(raw, /addEventListener\('focusin', frClaudeOwnCodeEnd, true\)/, 'the cursor moving into another form ends it');
  const w = new Function(`
    let FR_CLAUDE_OWED = null, FR_CLAUDE_OWED_WATCH = null, FR_CLAUDE_OWED_LINE = null, FR_CLAUDE_OWED_LEFT = false, FR_CONN_LAST = 'signin-awaiting-code|no', FR_STEP = 5, FR_CLAUDE_OWN_CODE = false, FR_CONN_PAINTS = 1, FR_CLAUDE_OWN_AT = 0;
    const w = { moves: 0, open: true, at: null };
    const field = {}, form = { contains: (el) => el === field };
    const other = { contains: () => false };
    const pane = { querySelector: () => (w.open ? (w.two ? other : form) : null), querySelectorAll: () => (w.open ? (w.two ? [other, form] : [form]) : []) };
    const input = { value: 'the-code' }, line = { textContent: '' };
    let reply = null;
    const fetch = () => new Promise((ok, no) => { reply = { ok, no }; });
    const frRecheck = async () => true;
    const body = { addEventListener() {}, removeEventListener() {} };
    const setup = { hidden: false };
    const document = { get activeElement() { return w.at; }, querySelector: () => body, getElementById: (id) => ({ 'fr-pane-5': pane, firstrun: setup, 'fr-conn-code': input, 'fr-sub-msg': line })[id] || null };
    const MutationObserver = undefined;
    const frames = [];
    const requestAnimationFrame = (f) => frames.push(f);
    const frCollapseProviders = () => {};
    const frOpenFormLine = () => null;
    const frSawClaude = () => {};
    const frClaudeInView = () => false;
    function frConnRevealCode() { w.moves += 1; }
    ${fns}
    ${submit}
    ${settle}
    w.press = () => { FR_CLAUDE_OWN_CODE = true; };
    w.frame = () => { for (const f of frames.splice(0)) f(); };
    w.key = (k) => { FR_CONN_LAST = k; FR_CONN_PAINTS += 1; };
    w.sending = () => { w.sent = frConnSubmitCode(); };
    w.received = async () => { reply.ok({ ok: true, json: async () => ({}) }); await w.sent; };
    w.refused = async () => { reply.ok({ ok: false, json: async () => ({ error: 'no' }) }); await w.sent; };
    w.lost = async () => { reply.no(new Error('offline')); await w.sent; };
    w.mark = () => FR_CLAUDE_OWN_CODE; w.settle = frConnSettle;
    w.reveal = frRevealClaude; w.end = (target) => frClaudeOwnCodeEnd({ target }); w.field = field; w.owed = () => FR_CLAUDE_OWED;
    w.pressed = (opening) => frProviderPressed(opening); w.answered = () => { frCollapseProviders.opening = false; }; w.close = () => { setup.hidden = true; }; w.reopen = () => { setup.hidden = false; }; w.opening = () => { frCollapseProviders.opening = true; };
    return w;`);

  let x = w(); x.reveal();
  assert.deepEqual([x.moves, x.owed()], [0, 'signin-awaiting-code|no'], 'CONTROL: with no press the page stays with the other form (kosmos#11324)');
  x = w(); x.press(); x.reveal();
  assert.deepEqual([x.moves, x.owed()], [1, null], "the refused code answers the person's own press: the field comes into view");
  x.reveal();
  assert.deepEqual([x.moves, x.owed()], [2, null], "the same paint's second reveal (its link, then the field) is the same answer: it moves and owes nothing");
  x.frame(); x.reveal();
  assert.equal(x.moves, 2, 'once: a reveal in a later paint holds back again');
  x = w(); x.press(); x.at = x.field; x.reveal();
  assert.equal(x.moves, 0, 'the cursor is in the other form: the page does not move');
  x = w(); x.press(); x.end(x.field); x.reveal();
  assert.equal(x.moves, 0, 'a press in the other form since "Use code" ends it');
  x = w(); x.press(); x.end({}); x.reveal();
  assert.equal(x.moves, 1, 'CONTROL: a press outside the other form leaves it');
  x = w(); x.press(); x.pressed(true); x.answered(); x.reveal();
  assert.equal(x.moves, 0, "a provider's Connect pressed since \"Use code\" ends it (the person moved on)");
  x = w(); x.press(); x.answered(); x.opening(); x.reveal();
  assert.equal(x.moves, 0, 'another form on its way: the mark does not lift that part of the guard');
  x = w(); x.press(); x.key('signin-awaiting-code|'); x.reveal();
  assert.equal(x.moves, 0, 'a repaint of the code step with no reason (its link arriving, say) is not the answer: it holds back');
  x.key('signin-awaiting-code|that code did not work'); x.reveal();
  assert.equal(x.moves, 1, 'and does not use the mark: the refused code after it still moves');
  x = w(); x.key('signin-awaiting-code|that code did not work'); x.sending(); await x.received(); x.reveal();
  assert.equal(x.moves, 0, 'a second code: the first refusal, still on screen, is not its answer');
  x.key('signin-completing|'); x.key('signin-awaiting-code|that code still did not work'); x.reveal();
  assert.equal(x.moves, 1, 'its own refusal is');
  x = w(); x.press(); x.close(); x.reveal();
  assert.equal(x.moves, 0, 'setup closed: the mark does not lift that part of the guard');
  x.frame(); x.reopen(); x.reveal();
  assert.equal(x.moves, 1, 'and a reveal refused there does not use the mark: shown again, the answer moves');
  x = w(); x.sending(); x.reveal();
  assert.equal(x.moves, 0, 'a reveal while the code is on its way does not move the page');
  await x.received(); x.reveal();
  assert.equal(x.moves, 0, 'what was on screen when the board took the code is not its answer');
  x.key('signin-awaiting-code|that code did not work'); x.reveal();
  assert.equal(x.moves, 1, 'nor did that use the mark: the refusal painted after the receipt moves');
  x = w(); x.sending(); x.end(x.field); await x.received(); x.key('signin-awaiting-code|refused'); x.reveal();
  assert.equal(x.moves, 0, 'a press in the other form while the code is on its way ends it: the receipt does not bring it back');
  x = w(); x.sending(); x.key('signin-completing|'); x.key('signin-awaiting-code|refused'); x.reveal();
  assert.equal(x.moves, 0, 'a refusal painted before the receipt: the code is still on its way, so it holds back');
  await x.received(); x.reveal();
  assert.equal(x.moves, 1, 'and once the board has the code, that refusal is its answer: it comes into view');
  x = w(); x.sending(); x.end({}); await x.received(); x.key('signin-awaiting-code|refused'); x.reveal();
  assert.equal(x.moves, 1, 'CONTROL: a press outside the other form while the code is on its way leaves it');
  x = w(); x.sending(); assert.equal(x.mark(), 'sending', 'the press of "Use code" marks the code as on its way');
  await x.refused(); assert.equal(x.mark(), false, 'a code the board answers with an error is not a mark');
  x = w(); x.sending(); await x.lost(); assert.equal(x.mark(), false, 'nor is one that never reached it');
  x = w(); x.sending(); await x.received(); assert.equal(x.mark(), true, 'CONTROL: one the board has is');
  await x.settle(); assert.equal(x.mark(), false, 'the sign-in settling (connected, idle, cancelled) ends it');
  x.key('signin-awaiting-code|refused'); x.reveal();
  assert.equal(x.moves, 0, 'so a later sign-in no press started does not move the page');
  x = w(); x.two = true; x.press(); x.at = x.field; x.reveal();
  assert.equal(x.moves, 0, 'the cursor in a second open form holds back too, not only in the first');
  x = w(); x.two = true; x.press(); x.end(x.field); x.reveal();
  assert.equal(x.moves, 0, 'and a press in the second form ends the mark');
  x = w(); x.two = true; x.press(); x.end({}); x.reveal();
  assert.equal(x.moves, 1, 'CONTROL: two forms open, a press in neither leaves it');
  const paintAt = raw.indexOf('function frPaintConnect(st) {'); assert.ok(paintAt > 0, 'frPaintConnect is gone');
  const paint = raw.slice(paintAt, raw.indexOf('\n}\n', paintAt));
  assert.match(paint, /if \(phase !== 'signin-awaiting-code' && phase !== 'signin-completing'\) FR_CLAUDE_OWN_CODE = false;/,
    'the mark outlives `signin-completing` (the board says that before a refused code comes back) and ends once the sign-in is past the code');
});

test('kosmos#11424: a refused Cancel line counts as seen without the code step once the box no longer shows that step', () => {
  const raw = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const at = raw.indexOf('function frClaudeInView('); assert.ok(at > 0, 'frClaudeInView is gone');
  const src = raw.slice(at, raw.indexOf('\n}\n', at) + 2);
  const view = (owedCode, last, seen) => new Function('owedCode', 'last', 'seen', `
    const FR_CLAUDE_OWED_CODE = owedCode, FR_CONN_LAST = last;
    const frClaudeOwedLine = () => true;
    const document = { getElementById: (id) => ({ id }) };
    const frClaudeSees = (el) => seen.includes(el.id);
    ${src}
    return frClaudeInView();`)(owedCode, last, seen);
  const code = 'signin-awaiting-code|no';
  assert.equal(view(code, code, ['fr-sub-msg']), false, 'CONTROL: the box still shows the code step, so the line alone is not the box seen');
  assert.equal(view(code, code, ['fr-sub-msg', 'fr-sub']), true, 'CONTROL: the line and the code step both in view is seen');
  assert.equal(view(code, 'connected|', ['fr-sub-msg']), true, 'the box has moved past that code step: the line alone is what is owed, and it is seen');
  assert.equal(view(null, code, ['fr-sub-msg']), true, 'no code step kept: the line alone is seen');
  assert.equal(view(code, 'connected|', []), false, 'CONTROL: nothing in view is not seen');
});
