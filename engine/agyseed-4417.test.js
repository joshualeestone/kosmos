'use strict';
/**
 * #4417 (from #4414, Josh 2026-09-28 15:15: one Gemini agent "didn't update its status indicator", even after
 * a restart): agy has no session-start hook, only PreInvocation (working) and Stop (idle), so an Antigravity
 * agent just (re)started and not yet spoken to sent the board nothing and read "Can't tell" until its first
 * message. The supervisor now sends one idle report the moment the pane is up, through the same bridge.
 *
 * The bridge half is RUN here against a local stand-in board (the report it sends is the product). The
 * supervisor half is RUN in supervisor.agyseed-4417.test.js (a fake tmux and a fake agy); this file also pins its
 * shape in source.
 *
 *   node --test engine/agyseed-4417.test.js
 */
/* FIRST, for its side effect: the bridge this test runs writes its throttle marker under os.tmpdir(), and the child
   inherits TMPDIR, so the marker lands in this process's own temp dir and goes with it (the #4273 leak gate). */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const { skipOnWin32 } = require('../test-support/skip-on-win32');   // kosmos#8378
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const BRIDGE_FILE = path.join(__dirname, '..', 'bin', 'agy-report-bridge.js');
const TRACE_FILE = path.join(__dirname, '..', 'test-support', 'agy-bridge-trace.js');   // #5576
const bridge = require(BRIDGE_FILE);
const { answerProof, boardTokens } = require('../test-support/boardproof-stub');

/* #1765: `holds` is what the board this stands in for holds (read per request), so it proves those tokens. */
function standInBoard(holds = () => []) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (answerProof(req, res, holds)) return;
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ url: req.url, method: req.method, headers: req.headers, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port })));
}

/* #5560: one run of the bridge, and everything about how it ended. On a loaded CI runner (GitHub-hosted; the same run
   logged EAGAIN from another test) the failing run's child ended with code null after 56 ms: a SIGNAL ended it (a
   refused start gives an `error` and a negative code instead, measured on node 26). The old helper heard neither. */
function runOnce(event, env, spawnFn = spawn) {
  return new Promise((resolve) => {
    let child;
    /* #5576: the child carries a preload that marks, straight to fd 2, its stdio fds at start and exit, its fetch and
       its exit (test-support/agy-bridge-trace.js), so a libuv abort that only a loaded CI runner shows says which
       path it died on. Not NODE_DEBUG: that opens a stream on fd 2 the bridge never has, the kind of handle the
       abort is about, so it could change what it measures. A quiet stretch after this lands is still not evidence. */
    // Quoted, so a checkout path with a space stays one argument (review 2).
    const childEnv = { ...env, NODE_OPTIONS: ((env.NODE_OPTIONS || '') + ' --require ' + JSON.stringify(TRACE_FILE)).trim() };
    try { child = spawnFn(process.execPath, [BRIDGE_FILE, event], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] }); }   // </dev/null, as the supervisor runs it
    catch (err) { resolve({ code: null, signal: null, error: String(err && err.code || err), out: '', err: '' }); return; }
    let out = '';
    let errText = '';
    let spawnError = null;
    let hung = null;
    /* The error listener goes on FIRST (review 5): a spawn refused for lack of file handles (EMFILE, ENFILE) returns
       before stdio exists, so `child.stdout` is undefined and `close` may never come. That try ends on its error at
       once and is reported, rather than throwing on stdout or waiting out the 10 s. */
    child.on('error', (e) => {
      spawnError = String((e && e.code) || e);
      if (!child.stdout || !child.stderr) { if (hung) clearTimeout(hung); resolve({ code: null, signal: null, error: spawnError, out, err: errText }); }
    });
    if (child.stdout) child.stdout.on('data', (d) => { out += d; });
    if (child.stderr) child.stderr.on('data', (d) => { errText += d; });
    /* A try that has not closed in 10 s is ended and reported as a hang (`signal: 'timeout'`, never retried). */
    hung = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } resolve({ code: null, signal: 'timeout', error: spawnError, out, err: errText }); }, 10000);
    child.on('close', (code, signal) => { clearTimeout(hung); resolve({ code, signal, error: spawnError, out, err: errText }); });
  });
}
/* Only a try the RUNNER ended is tried again, up to three times with a short wait: a refused start (a spawn error)
   or a kill from outside (SIGKILL, SIGTERM). A child that exited with a code, crashed on its own (SIGABRT, SIGSEGV) or
   hung past 10 s is the bridge's failure and is never retried, so a bridge that really fails still fails here. */
const RUNNER_SIGNALS = new Set(['SIGKILL', 'SIGTERM']);
/* Node's OWN startup failing for lack of threads or processes aborts the child (SIGABRT) with a CHECK or a thread
   create error on stderr (review 3: the likeliest cause of a 56 ms death on a runner logging EAGAIN). Only that abort
   is the runner's; any other SIGABRT is the bridge's. The set is a reasoned guess: what this change surely adds is the
   signal and stderr in the message, so the next red names its cause. */
/* uv_thread_create and pthread_create are the arms that catch Node's own startup abort; `Check failed:` is V8's fatal
   line (Node's own CHECKs print "Assertion ... failed" instead). Never a bare EAGAIN (review 5). A hang is never
   retried, even with a spawn error beside it (review 7). */
const STARTUP_ABORT = /uv_thread_create|pthread_create|Check failed:/;
/* libuv's own `uv__close` assertion (fd > STDERR_FILENO), #5576. The bridge now guards against the one mechanism the
   Linux trace showed (fd 0 freed, then the report's socket on it; what frees fd 0 is still not measured). An abort whose
   own trace shows that state again is a real failure: red, never retried. Any other uv__close abort (the untraced macOS
   one of 2026-10-08 was never shown to share that path) is still retried as the runtime's, and named in the message.
   Blind spots (review 4): fd 0 freed after the last trace line before the abort, and anything after fd 2 is replaced
   (the trace then stops writing); both read as "no fd 0 trace" and are retried. */
const UV_CLOSE_ABORT = /fd > STDERR_FILENO/;
const FD0_TAKEN = /^agy-trace [^|]*\| 0:(?:EBADF|sock@)/m;
const retriedUvClose = (err) => UV_CLOSE_ABORT.test(err) && !FD0_TAKEN.test(err);
const RUNNER_SPAWN_ERRORS = new Set(['EAGAIN', 'EMFILE', 'ENFILE', 'ENOMEM']);   // short of resources; never ENOENT/EACCES (review 4)
const endedByRunner = (r) => r.signal !== 'timeout' && (RUNNER_SPAWN_ERRORS.has(r.error) || (r.code === null && (RUNNER_SIGNALS.has(r.signal)
  || (r.signal === 'SIGABRT' && (STARTUP_ABORT.test(String(r.err || '')) || retriedUvClose(String(r.err || '')))))));
async function runBridge(event, env, run = runOnce, wait = (ms) => new Promise((res) => setTimeout(res, ms))) {
  const tries = [];
  for (let i = 0; i < 3; i += 1) {
    const r = await run(event, env);
    tries.push(r);
    if (!endedByRunner(r)) return { ...r, tries };
    if (i < 2) await wait(200 * (i + 1));
  }
  return { ...tries[tries.length - 1], tries };
}
/* #5576: the head AND the tail of stderr. With the trace markers on, an abort's own line comes LAST, after them. */
const stderrOf = (t) => (t.length <= 1600 ? t : t.slice(0, 300) + ' [...] ' + t.slice(-1200));
const howItEnded = (r) => JSON.stringify((r.tries || [r]).map((x) => ({ code: x.code, signal: x.signal, error: x.error, stderr: stderrOf(String(x.err || '')) })));

test('#4417: the launch event reports a start marked launch (kosmos#11983; it was an idle) from the new pane, with its launch token', async (t) => {
  /* An empty store root, so the child finds no board token of this Mac's to send to the stand-in (review 1). */
  const data = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'aw-agyseed-data-'));
  let launchToken = '';   // #1765: the token the try under way carries, which the board it stands in for minted
  const board = await standInBoard(() => boardTokens(data, launchToken));
  const pane = '%seed-' + process.pid;
  const env = { ...process.env, AGENT_WORKFORCE_DATA: data, KOSMOS_PORT: String(board.port), TMUX_PANE: pane, KOSMOS_AGENT_TOKEN: 'abc123' };
  try {
    /* Each try carries its own launch token, and only the LAST try's reports count: a try the runner killed after its
       report left would otherwise read as a double report, even one the stand-in records after the retry began
       (reviews 6 and 7). The count of 1 below still catches a bridge that reports twice in one run. */
    let tryNo = 0;
    const r = await runBridge(bridge.LAUNCH_EVENT, env, (e, v) => { tryNo += 1; launchToken = 'abc123' + tryNo; return runOnce(e, { ...v, KOSMOS_AGENT_TOKEN: launchToken }); });
    const token = 'abc123' + tryNo;   // hex only: the bridge sends no other token
    // A retry that rescued the run is printed, so how often the runner kills a child can be counted, not hidden.
    if (r.tries.length > 1) t.diagnostic('#5560: the bridge child was retried: ' + howItEnded(r));
    assert.equal(r.code, 0, 'the bridge did not exit 0: ' + howItEnded(r));
    const reports = board.seen.filter((x) => x.url === '/api/report' && x.headers['x-kosmos-agent-token'] === token);
    // CONTROL: a report under no try's token would be a bug in the stand-in or the bridge, not a retry.
    assert.equal(board.seen.filter((x) => x.url === '/api/report' && !/^abc123[0-9]+$/.test(String(x.headers['x-kosmos-agent-token']))).length, 0, 'a report arrived under a token no try sent');
    assert.equal(reports.length, 1, reports.length === 0
      ? 'a launched agy agent told the board nothing, so it reads "Can\'t tell" until its first turn: ' + howItEnded(r)
      : 'the board got ' + reports.length + ' launch reports from one run: ' + howItEnded(r));
    const body = JSON.parse(reports[0].body);
    assert.equal(body.state, 'started');   // kosmos#11983: a launch is a session start (it was an idle)
    assert.equal(body.turn, 'launch', 'the launch start is not marked: the message reader would count it as a session');
    assert.equal(body.auto, true, 'a launch report without auto is no launch start: the guard that keeps a wait on a person would not apply');
    assert.equal(body.from_pane, pane, 'the report is not identified as the new pane');
    assert.equal(reports[0].headers['x-kosmos-agent-token'], token, 'the launch token did not travel, so an enforcing board refuses it');
    assert.equal(reports[0].headers['x-kosmos-board-token'], undefined, 'the test sent this Mac\'s real board token');
  } finally {
    try { fs.rmSync(bridge.markerFile(env), { force: true }); } catch { /* none */ }
    board.server.close();
  }
});

test('#4417: agy\'s own hook map is unchanged: the launch event is Kosmos\'s, and agy never fires it', () => {
  assert.equal(bridge.LAUNCH_EVENT, 'KosmosLaunch');
  assert.deepEqual(Object.keys(bridge.STATE_FOR_EVENT).sort(), ['PostToolUse', 'PreInvocation', 'PreToolUse', 'Stop']);
  assert.deepEqual(bridge.reportFor('KosmosLaunch', null), { state: 'started', text: '', turn: 'launch' });   // kosmos#11983
  assert.equal(bridge.reportFor('SessionStart', null), null, 'control: an event nobody wired is still ignored, not guessed at');
});

test('#4417: the supervisor seeds idle AFTER claiming the session, only for an agy it launched with the hook on, the folder trusted and a confirmed sign-in (SOURCE pin)', () => {
  const sh = fs.readFileSync(path.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
  const at = sh.indexOf('elif [ "$RUNNER" = antigravity ]; then');
  assert.ok(at > -1, 'the antigravity branch moved: re-anchor this pin');
  const end = sh.indexOf('elif [ "$RUNNER" = muse ]; then', at);
  assert.ok(end > at, 'the branch after antigravity moved: re-anchor this pin');
  const arm = sh.slice(at, end);
  /* The launch arm produces the three values and the pane id; nothing in it reports. */
  assert.match(arm, /_AGY_TRUSTED="\$\("\$NODE_BIN" "\$_eng\/agytrust\.js" "\$WORKDIR" \|\| true\)"/);
  assert.match(arm, /_AGY_PANE="\$\(tmux_new_session -d -s "\$SESSION" -P -F '#\{pane_id\}' -c "\$WORKDIR"/,
    'the pane id is not taken from new-session itself (a lookup by name can resolve another agent\'s session)');
  const reset = sh.indexOf('_AGY_TRUSTED=""; _AGY_HOOKED=""; _AGY_PANE=""; _AGY_BRIDGE=""');
  assert.ok(reset > -1 && reset < sh.indexOf('\nadopt='), 'the gate values are not reset before any path runs, so an inherited value could pass the gate on the adopt path');
  assert.ok(!arm.includes('KosmosLaunch'), 'the seed is inside the launch arm again, BEFORE the session is claimed: the board drops it');
  /* The seed itself: after the claim, because the board ties a report to an agent only through @kosmos_agent. */
  const claim = sh.indexOf('"$TMUX_BIN" set-option -t "$TARGET:" @kosmos_agent "$SESSION"');
  const runner = sh.indexOf('"$TMUX_BIN" set-option -t "$TARGET:" @kosmos_runner "$RUNNER"');
  const seed = sh.indexOf('"$NODE_BIN" "$_AGY_BRIDGE" KosmosLaunch </dev/null >/dev/null 2>&1');
  assert.ok(claim > -1 && runner > -1 && seed > -1, 'the claim, the runner record or the seed is gone: re-anchor this pin');
  assert.ok(seed > claim && seed > runner, 'the seed is sent before the session is claimed, so the board cannot tie it to the agent');
  const gateAt = sh.lastIndexOf('if [ "$RUNNER" = antigravity ]', seed);
  assert.ok(gateAt > runner, 'the seed is not inside its own gate after the claim');
  const gate = sh.slice(gateAt, seed);
  assert.match(gate, /\[ "\$\{_AGY_HOOKED:-\}" = hooked \] && \[ "\$\{_AGY_TRUSTED:-\}" = trusted \] && \[ -n "\$\{_AGY_PANE:-\}" \]; then/,
    'the seed is sent with no hook in place, or while agy asks to trust the folder: an idle that never decays');
  assert.match(gate, /require\(process\.argv\[1\] \+ "\/agystatus"\)\.lastKnown\(\); if \(r && r\.signedIn === true\)/, 'the seed is sent for an agy never signed in on this Mac');
  assert.match(gate, /if \[ "\$_AGY_SIGNED" = signed-in \]; then/);
  // #4491 slice 9: the pane's empty KOSMOS_AGENT_TOKEN_ONLY pin is skipped (the seed is handed this launch's own value
  // after the list), so the one arm that keeps anything is still exactly the three the bridge reads.
  assert.match(gate, /case "\$_x" in\s+KOSMOS_AGENT_TOKEN_ONLY=\*\) ;;[^\n]*\n\s+KOSMOS_\*=\*\|AGENT_WORKFORCE_\*=\*\|HOME=\*\) _AGY_SEED_ENV\+=\("\$_x"\) ;;\s+esac/,
    'the seed adds more of the pane\'s env list than the bridge reads (the list also carries API keys)');
  assert.equal((gate.match(/_AGY_SEED_ENV\+=/g) || []).length, 1, 'a second arm adds to the seed env');
  assert.match(gate, /KOSMOS_AGENT_TOKEN_ONLY="\$\{_LAUNCH_TOKEN_ONLY:-\}" TMUX_PANE="\$_AGY_PANE"/, 'the seed does not carry this launch\'s own token-only switch');
  assert.ok(sh.indexOf('unset _AGY_BRIDGE') > seed, 'the bridge path is unset before the seed can use it');
});

test('#4417: agyhooks says `hooked` only for a hook in place and on; a git project or the person\'s off switch says nothing', () => {
  const { spawnSync } = require('node:child_process');
  const os = require('node:os');
  const hooks = require('./agyhooks');
  const run = (dir) => spawnSync(process.execPath, [path.join(__dirname, 'agyhooks.js'), dir, '/opt/node', '/b.js', '1.2.12'], { encoding: 'utf8' });
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agyseed-plain-'));
  assert.equal(run(plain).stdout.trim(), 'hooked', 'control: a plain folder gets the hook and says so');
  const f = path.join(plain, '.agents', 'hooks.json');
  const h = JSON.parse(fs.readFileSync(f, 'utf8'));
  h[hooks.HOOK_NAME].enabled = false;
  fs.writeFileSync(f, JSON.stringify(h));
  assert.equal(run(plain).stdout.trim(), '', 'the person switched the hook off and the supervisor would still seed idle');
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agyseed-repo-'));
  fs.mkdirSync(path.join(repo, '.git'));
  const r = run(repo);
  assert.equal(r.status, 0, 'a hook we could not write must never stop the launch');
  assert.equal(r.stdout.trim(), '', 'a folder inside a git project has no hook, and the supervisor would still seed idle');
});

test('#4417: agytrust says `trusted` only when the folder is in agy\'s trusted list', () => {
  const { spawnSync } = require('node:child_process');
  const os = require('node:os');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agyseed-agyhome-'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agyseed-trust-'));
  const run = (d) => spawnSync(process.execPath, [path.join(__dirname, 'agytrust.js'), d], { encoding: 'utf8', env: { ...process.env, AGENT_WORKFORCE_DATA: path.join(home, 'data-4796'), AGENT_WORKFORCE_AGY_HOME: home } });
  const ok = run(dir);
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout.trim(), 'trusted', 'control: a folder it could trust says so');
  const missing = run(path.join(dir, 'no-such-folder'));
  assert.equal(missing.status, 0, 'a folder it cannot trust must never stop the launch');
  assert.equal(missing.stdout.trim(), '', 'a folder agy will ask about says `trusted`, and the supervisor would seed idle over the prompt');
});

test('#5560: only a bridge child the runner ended is tried again; one that exited with a code never is', async () => {
  const fake = (results) => { let i = 0; const calls = []; return { calls, run: async () => { calls.push(i); return results[Math.min(i++, results.length - 1)]; } }; };
  const killed = { code: null, signal: 'SIGKILL', error: null, out: '', err: '' };
  const refused = { code: -11, signal: null, error: 'EAGAIN', out: '', err: '' };
  const ok = { code: 0, signal: null, error: null, out: '', err: '' };
  const failed = { code: 1, signal: null, error: null, out: '', err: 'boom' };
  let f = fake([killed, refused, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, 0); assert.equal(f.calls.length, 3, 'a killed then refused child was not retried');
  f = fake([{ code: -2, signal: null, error: 'ENOENT', out: '', err: '' }, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).error, 'ENOENT', 'a missing bridge or node was retried as if the runner were short');
  assert.equal(f.calls.length, 1);
  f = fake([failed, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, 1, 'a bridge that ran and exited 1 was retried into a pass');
  assert.equal(f.calls.length, 1);
  // Node's own startup abort for lack of threads is the runner's, so it IS retried (review 3).
  f = fake([{ code: null, signal: 'SIGABRT', error: null, out: '', err: 'node[1]: ... uv_thread_create ... Resource temporarily unavailable' }, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, 0, 'a startup abort for lack of threads was not retried');
  for (const own of [{ code: null, signal: 'SIGABRT' }, { code: null, signal: 'SIGSEGV' }, { code: null, signal: 'timeout' }]) {
    f = fake([Object.assign({ error: null, out: '', err: '' }, own), ok]);
    assert.equal((await runBridge('x', {}, f.run, async () => {})).code, null, own.signal + ' was retried into a pass, hiding a bridge crash or hang');
    assert.equal(f.calls.length, 1);
  }
  f = fake([killed, killed, killed, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, null, 'more than three tries');
  assert.equal(f.calls.length, 3);
  // A hang is the bridge's even with a spawn error beside it (review 7).
  f = fake([{ code: null, signal: 'timeout', error: 'EAGAIN', out: '', err: '' }, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).signal, 'timeout', 'a hang with a spawn error beside it was retried into a pass');
  assert.equal(f.calls.length, 1);
  // #5576: a uv__close abort whose trace shows fd 0 freed or a socket on it is the guarded mechanism again: NOT retried.
  const uv = 'Assertion failed: (fd > STDERR_FILENO), function uv__close, file core.c, line 646.\n';
  f = fake([{ code: null, signal: 'SIGABRT', error: null, out: '', err: 'agy-trace fetch begin | 0:EBADF 1:sock@1 2:sock@2\n' + uv }, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, null, 'a uv__close abort with fd 0 freed was retried into a pass');
  assert.equal(f.calls.length, 1);
  f = fake([{ code: null, signal: 'SIGABRT', error: null, out: '', err: 'agy-trace fetch end ok | 0:sock@7 1:sock@1 2:sock@2\n' + uv }, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, null, 'a uv__close abort with a socket on fd 0 was retried into a pass');
  // CONTROL: one whose trace shows fd 0 held (another cause, not shown to be this one) is still retried.
  f = fake([{ code: null, signal: 'SIGABRT', error: null, out: '', err: 'agy-trace start | 0:chr@5 1:sock@1 2:sock@2\n' + uv }, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, 0, 'a uv__close abort with fd 0 held was not retried');
  // A SIGABRT whose stderr merely mentions EAGAIN is the bridge's, not Node's startup (review 5).
  f = fake([{ code: null, signal: 'SIGABRT', error: null, out: '', err: 'bridge: write failed EAGAIN' }, ok]);
  assert.equal((await runBridge('x', {}, f.run, async () => {})).code, null, 'a bridge abort mentioning EAGAIN was retried into a pass');
  assert.equal(f.calls.length, 1);
});

test('#5560 review 5: a spawn refused before stdio exists (EMFILE) ends at once with its error, not a throw or a 10 s wait', async () => {
  const { EventEmitter } = require('node:events');
  const noStdio = () => {
    const child = new EventEmitter();
    child.stdout = undefined; child.stderr = undefined; child.kill = () => {};
    process.nextTick(() => child.emit('error', Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE' })));
    return child;
  };
  const started = Date.now();
  const r = await runOnce('x', {}, noStdio);
  assert.ok(Date.now() - started < 5000, 'the try waited out the hang timer instead of ending on its error');
  assert.equal(r.error, 'EMFILE');
  assert.equal(r.code, null);
  assert.notEqual(r.signal, 'timeout');
});

test('#5560 review 11: every member of the retry sets is pinned, both ways', async () => {
  const fake = (first) => { const calls = []; return { calls, run: async () => { calls.push(1); return calls.length === 1 ? first : { code: 0, signal: null, error: null, out: '', err: '' }; } }; };
  const tried = async (first) => { const f = fake(first); await runBridge('x', {}, f.run, async () => {}); return f.calls.length > 1; };
  const base = { code: null, signal: null, error: null, out: '', err: '' };
  for (const e of ['EAGAIN', 'EMFILE', 'ENFILE', 'ENOMEM']) assert.equal(await tried({ ...base, code: -1, error: e }), true, e + ' was not retried');
  for (const e of ['ENOENT', 'EACCES']) assert.equal(await tried({ ...base, code: -2, error: e }), false, e + ' was retried');
  for (const sig of ['SIGKILL', 'SIGTERM']) assert.equal(await tried({ ...base, signal: sig }), true, sig + ' was not retried');
  for (const line of ['uv_thread_create failed', 'pthread_create: Resource temporarily unavailable', '# Check failed: x']) assert.equal(await tried({ ...base, signal: 'SIGABRT', err: line }), true, 'not retried: ' + line);
  // #5576: the uv__close abort, in both formats: retried with no trace of fd 0 taken, not retried with one.
  for (const line of ['Assertion failed: (fd > STDERR_FILENO), function uv__close, file core.c, line 646.',
    "node: ../deps/uv/src/unix/core.c:646: uv__close: Assertion `fd > STDERR_FILENO' failed."]) {
    assert.equal(await tried({ ...base, signal: 'SIGABRT', err: line }), true, 'not retried with no fd 0 trace: ' + line);
    assert.equal(await tried({ ...base, signal: 'SIGABRT', err: 'agy-trace fetch begin | 0:EBADF 1:x@1 2:x@2\n' + line }), false, 'retried with fd 0 freed: ' + line);
  }
  assert.equal(await tried({ ...base, signal: 'SIGABRT', err: 'bridge: something else' }), false, 'a bridge abort was retried');
});

test('#5576: a failure message keeps the END of a long stderr, where the abort line is', () => {
  const abort = 'Assertion failed: (fd > STDERR_FILENO), function uv__close, file core.c, line 646.';
  const long = 'NET 1: connect '.repeat(400) + abort;
  const said = JSON.parse(howItEnded({ code: null, signal: 'SIGABRT', error: null, err: long }))[0].stderr;
  assert.ok(said.includes(abort), 'the abort line at the end of a long stderr was cut from the message');
  assert.ok(said.startsWith('NET 1: connect'), 'the head was dropped');
  assert.ok(said.length < 1600, 'the message is not bounded');
  assert.equal(JSON.parse(howItEnded({ code: 1, signal: null, error: null, err: 'short' }))[0].stderr, 'short', 'CONTROL: a short stderr is kept whole');
});

test('#5576: the bridge child carries the trace preload, and it records the fds at start, fetch and exit on stderr only', async () => {
  // The setting reaches the child (a fake spawn sees the options it was given).
  let seen = null;
  await runOnce('x', { NODE_OPTIONS: '--max-old-space-size=64' }, (_bin, _args, opts) => {
    seen = opts.env.NODE_OPTIONS;
    throw Object.assign(new Error('fake'), { code: 'ENOENT' });
  });
  assert.match(String(seen), /^--max-old-space-size=64 --require "[^"]+agy-bridge-trace\.js"$/, 'the preload did not reach the child quoted, or replaced its options');
  // A real run, through the same retry as the other real runs here (review 3: it can meet the very abort it hunts).
  const data = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'aw-agyseed-trace-'));   // a local require, as the file's other tests do
  let board = null;
  try {
    board = await standInBoard(() => boardTokens(data, String(process.env.KOSMOS_AGENT_TOKEN || '').trim()));
    const r = await runBridge('Stop', { ...process.env, AGENT_WORKFORCE_DATA: data, KOSMOS_PORT: String(board.port), TMUX_PANE: '%trace-' + process.pid });
    assert.equal(r.code, 0, howItEnded(r));
    const fds = '0:\\w+@\\d+ 1:\\w+@\\d+ 2:\\w+@\\d+';
    for (const step of ['start', 'fetch begin', 'fetch end ok', 'exit called 0', 'exit 0']) {
      assert.match(r.err, new RegExp('^agy-trace ' + step + ' \\| ' + fds + '$', 'm'), 'no "' + step + '" line with the fd record: ' + r.err.slice(0, 400));
    }
    assert.ok(!/agy-trace/.test(r.out), 'a line reached stdout, the hook\'s answer');
  } finally {
    if (board) board.server.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('#5576: a line is never written into fd 2 once its number belongs to something else', { skip: skipOnWin32('it closes fd 0 or fd 2 in a child and counts on the next open taking that lowest free number, a POSIX rule that Windows file handles do not follow') }, async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'aw-agyseed-fd2-'));
  try {
    const file = path.join(dir, 'took-fd-2.txt');
    // The child closes fd 2 and opens a file, which takes the lowest free number, 2; then it exits (an exit line is due).
    const script = 'const fs=require("node:fs");fs.closeSync(2);const fd=fs.openSync(' + JSON.stringify(file) + ',"w");'
      + 'process.stdout.write(String(fd),()=>process.exit(0));';
    const out = await new Promise((resolve) => {
      // Its own data root (#4796), as every child here gets, though this one never reaches a board.
      const c = spawn(process.execPath, ['-e', script], { env: { ...process.env, AGENT_WORKFORCE_DATA: dir, NODE_OPTIONS: '--require ' + JSON.stringify(TRACE_FILE) }, stdio: ['ignore', 'pipe', 'pipe'] });
      let text = '';
      c.stdout.on('data', (d) => { text += d; });
      c.on('close', () => resolve(text));
    });
    assert.equal(out, '2', 'CONTROL: the file did not take fd 2, so this test cannot see a write into it');
    assert.equal(fs.readFileSync(file, 'utf8'), '', 'a trace line was written into the file that took fd 2');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#5576 fix: holdStdioFds fills a free fd 0 to 2 with the null device, and leaves the rest alone', () => {
  const opened = []; const closed = [];
  const fake = (free, next) => ({
    fstatSync: (fd) => { if (free.includes(fd)) throw Object.assign(new Error('bad'), { code: 'EBADF' }); if (free.includes('other' + fd)) throw Object.assign(new Error('other'), { code: 'EIO' }); return {}; },
    openSync: (p, flag) => { opened.push([p, flag]); return next.shift(); },
    closeSync: (fd) => { closed.push(fd); },
  });
  assert.deepEqual(bridge.holdStdioFds(fake([0], [0]), '/nul'), [0], 'a free fd 0 was not filled');
  assert.deepEqual(opened, [['/nul', 'r']], 'fd 0 is opened for reading');
  opened.length = 0;
  assert.deepEqual(bridge.holdStdioFds(fake([0, 2], [0, 2]), '/nul'), [0, 2]);
  assert.deepEqual(opened.map((o) => o[1]), ['r', 'w'], 'fd 2 is opened for writing');
  // An open that landed on another number is closed again, not left behind.
  assert.deepEqual(bridge.holdStdioFds(fake([1], [7]), '/nul'), []);
  assert.deepEqual(closed, [7]);
  // An fd that fails to read for another reason (not EBADF) is not free: it is left alone.
  opened.length = 0;
  assert.deepEqual(bridge.holdStdioFds(fake(['other1'], [1]), '/nul'), []);
  assert.deepEqual(opened, [], 'an fd that failed for another reason was treated as free');
  // CONTROL: nothing free, nothing opened.
  assert.deepEqual(bridge.holdStdioFds(fake([], []), '/nul'), []);
  assert.deepEqual(opened, []);
});

test('#5576 fix: in a real process, after fd 0 is freed the guard holds it, so the next open is never fd 0', { skip: skipOnWin32('it closes fd 0 or fd 2 in a child and counts on the next open taking that lowest free number, a POSIX rule that Windows file handles do not follow') }, async () => {
  const run = (guard) => new Promise((resolve) => {
    const script = 'const fs=require("node:fs");const b=require(' + JSON.stringify(BRIDGE_FILE) + ');fs.closeSync(0);'
      + (guard ? 'b.holdStdioFds();' : '') + 'const fd=fs.openSync(' + JSON.stringify(BRIDGE_FILE) + ',"r");'
      + 'let zero="EBADF";try{zero=fs.fstatSync(0).isCharacterDevice()?"chr":"other";}catch{}'
      + 'process.stdout.write(fd+" "+zero,()=>process.exit(0));';
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'aw-agyseed-hold-'));
    const c = spawn(process.execPath, ['-e', script], { env: { ...process.env, AGENT_WORKFORCE_DATA: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; c.stdout.on('data', (d) => { out += d; });
    c.on('close', (code) => { fs.rmSync(dir, { recursive: true, force: true }); resolve(code === 0 ? out.trim() : 'child exited ' + code); });
  });
  const [fd, zero] = (await run(true)).split(' ');
  assert.notEqual(fd, '0', 'with the guard, an fd opened after fd 0 was freed still took number 0');
  assert.equal(zero, 'chr', 'fd 0 is not held by the null device');
  // CONTROL: without the guard, the same open takes fd 0 (the state the abort needs), so this test can fail.
  assert.equal((await run(false)).split(' ')[0], '0', 'premise: a freed fd 0 is taken by the next open');
});

test('#5576 fix: the real bridge holds a freed fd 0 before its report, so the report\'s socket is never numbered 0', { skip: skipOnWin32('it closes fd 0 or fd 2 in a child and counts on the next open taking that lowest free number, a POSIX rule that Windows file handles do not follow') }, async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'aw-agyseed-free0-'));
  const closer = path.join(dir, 'close-fd-0.js');
  /* stdout first, then fd 0: on a Mac, making process.stdout reopens the null device on a closed fd 0 (measured), which
     hid this on Macs; with stdout made before the close, fd 0 stays free into the report, as on the Linux lane. Loads
     before the trace, so "start" sees it freed. */
  fs.writeFileSync(closer, 'void process.stdout;\nrequire("node:fs").closeSync(0);\n');
  let board = null;
  try {
    board = await standInBoard(() => boardTokens(dir, String(process.env.KOSMOS_AGENT_TOKEN || '').trim()));
    const r = await runBridge('Stop', { ...process.env, AGENT_WORKFORCE_DATA: dir, KOSMOS_PORT: String(board.port), TMUX_PANE: '%free0-' + process.pid,
      NODE_OPTIONS: '--require ' + JSON.stringify(closer) });
    assert.equal(r.code, 0, howItEnded(r));
    assert.match(r.err, /^agy-trace start \| 0:EBADF /m, 'premise: fd 0 was not freed before the bridge ran: ' + r.err.slice(0, 300));
    assert.match(r.err, /^agy-trace fetch begin \| 0:chr@/m, 'fd 0 was not held by the null device when the report went: ' + r.err.slice(0, 400));
    assert.doesNotMatch(r.err, /^agy-trace [^|]*\| 0:sock@/m, 'a socket took fd 0');
  } finally {
    if (board) board.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
