#!/usr/bin/env node
'use strict';
/**
 * kosmos#4693: END-TO-END PROOF that two Kosmos boards on this Mac, signed in as
 * two computers of ONE Kosmos+ account, share a project room through a LOCAL debug
 * coordinator and relay (never production). The proof for #4649 (own-account room,
 * a seat per computer).
 *
 * USAGE
 *   1. Build the three debug binaries from kosmos-relay (origin/main, which carries
 *      #213 own-room ticket + per-computer seat, #214, #215 `fed-room --own-project`):
 *        cd <kosmos-relay> && CARGO_TARGET_DIR=<dir> cargo build --locked \
 *          --bin kosmos-coordinator --bin kosmos-relay --bin kosmos-tunnel
 *      Name all THREE binaries. With `-p ... --bin kosmos-coordinator`, the --bin filter applies to the whole
 *      command: only the coordinator binary is rebuilt, and an old kosmos-relay and kosmos-tunnel left in the
 *      target dir from an earlier build are run without anyone seeing it (found 2026-10-11)
 *   2. From this repo's root:
 *        FEDPROOF_BIN_DIR=<dir>/debug node tools/fed-own-e2e.js
 *      FEDPROOF_BIN_DIR defaults to /Volumes/BigLobsterStorage/targets/renet-4693/debug,
 *      which is an external SSD on ONE Mac (agent1's). On any other machine set it.
 *      FEDPROOF_KEEP=1 keeps the sandbox (logs, data roots) and prints its path.
 *      FEDPROOF_WATCHDOG_MS (default 20 min, the sum of the bounded waits below plus
 *      margin), FEDPROOF_DELIVERY_MS (30 s) and FEDPROOF_ABSENCE_MS (12 s) tune the waits.
 *
 * WHAT IT DOES (every file under ONE mktemp sandbox, every port a free high port,
 * checked free before use; the live board and 16180-16199 are never touched)
 *   1. Starts the coordinator (KOSMOS_DEV_MODE=1: codes to stdout, REQUIRE_SECOND=0,
 *      FEDERATION_LIVE=1, KOSMOS_DOMAIN=fedproof.localhost) and waits on GET /v1/meta.
 *      Everything reaches it as http://login.fedproof.localhost:<port>, never by IP: a
 *      board refuses own codes when its Kosmos+ address has no computer domain (#4699). The coordinator and relay
 *      get an ALLOWLISTED environment (PATH, TMPDIR, a sandboxed HOME, and only the KOSMOS_*
 *      keys set here), never this shell's, which may carry real keys.
 *   2. Cuts dev relay certs and starts the relay, pinned to the coordinator pubkey
 *      /v1/meta reports (the same key every Mac state dir pins at setup).
 *   3. Starts boards A, B (and later C) from this checkout, each with its own data
 *      root, workers, projects, launch dir, HOME, tunnel state and a fake tmux that
 *      logs what Kosmos types into the agent (typed.log).
 *   4. The Kosmos+ account is made through the coordinator's web sign-up (/v1/signup,
 *      with the terms version read off the served /signup page: the board's own setup
 *      route refuses to CREATE an account, #4454). A and B then both sign in to it
 *      through the board's Plus wizard routes (signin-start/verify/register), reading
 *      each dev code off the coordinator's stdout. Distinct mac_id, standing good.
 *   4b. B is ALLOWED by A (#4681): B's join code, A's Allow with that code, B's "codes match".
 *   5. A makes a project and its own code; B verifies and joins it (edge "own:<ref>").
 *   6. Both seats up; A posts, B must hold it as an external row; then B is let in (6b); B posts, A must hold
 *      it. Each computer has its own seat (two distinct relay members in one room).
 *      The inbound federated text never reaches the other board's pane (typed.log),
 *      while each board's OWN local post does (the instrument's positive control, on
 *      both boards). Both typed.logs are read again at the very end of the run.
 *   6b. Before B posts, B is let into the room (#4658): B's first post is held while it waits,
 *      B shows a code with pending:true, A lists B (its mac_id) as waiting with that same code,
 *      the held post is not on A yet, A allows, B confirms, B is no longer pending, and the
 *      held post then arrives on A (never typed into A's pane).
 *   7. Controls that can fail: (a) board C on a DIFFERENT account must be refused A's
 *      own code with verify 409, reason other-account (#4699), on every path. Should a
 *      build accept it anyway (a FAIL), C must still end up in a different room,
 *      exchanging nothing with A or B; then C is stopped and its seat must LEAVE the
 *      relay's member list (the control for the log parser's "disconnected" half),
 *      while A's and B's stay; (b) with the relay
 *      stopped, a post on A must not arrive on B (bounded wait) and a "not connected"
 *      note must be the very next row after THAT post in A's room (and the row after an
 *      earlier post must not be one); (c) the harness's own detector reports FAIL for a
 *      string that was never posted, and each absence watch ends with every room it read
 *      shown readable; (d) the relay-log parser is run on a fixture and must
 *      keep a seated member and drop a disconnected one; (e) the env allowlist check must
 *      flag a board's env, which is not service-shaped; (f) the pane recorder (typed.log)
 *      is driven with each typing verb and must log all of them.
 *   8. PASS/FAIL per step, a verdict, exit 1 on any FAIL. Every process it started
 *      (and each one's descendants: seats, tunnels) is stopped by exact pid, and the
 *      sandbox removed, on success and on failure. Once stopping has begun no new
 *      process is started, and the stop is repeated until nothing it owns is left.
 *
 * SAFETY: processes are only ever signalled by exact pid, and only pids this run
 * started while they are live, their descendants (walked only while the parent is live,
 * then re-checked by command line), or a process that runs one of this run's binaries
 * (or a shell running a sandbox script) AND names this run's sandbox. Never a process-group, user-wide
 * or name-pattern kill. SIGINT, SIGTERM, SIGHUP and SIGQUIT all tear down.
 *
 * Helper names carry a `fedproof` prefix where a plain name (cleanup, readLog...) could
 * match an engine export: engine.reachable.test.js counts any file under tools/ that
 * names an export as its caller, so a generic name here could hide a real orphan.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
// This Mac's external SSD; on any other machine FEDPROOF_BIN_DIR must be set.
// Absolute: the services run with cwd SANDBOX and the boards with cwd REPO, and the orphan
// sweep compares command lines against these exact paths.
const BIN_DIR = path.resolve(process.env.FEDPROOF_BIN_DIR || '/Volumes/BigLobsterStorage/targets/renet-4693/debug');
const BIN = {
  coordinator: path.join(BIN_DIR, 'kosmos-coordinator'),
  relay: path.join(BIN_DIR, 'kosmos-relay'),
  tunnel: path.join(BIN_DIR, 'kosmos-tunnel'),
};
/* kosmos#4693: the coordinator is reached by a NAME, not 127.0.0.1. Since #4699 a board refuses
   an own code when its Kosmos+ address has no domain for computers to live under (an IP, a
   localhost, a two-label host: engine/account-computers.js computerDomain), so an IP-addressed
   coordinator fails the own-code join before anything is shared. `.localhost` names resolve to
   this machine (RFC 6761), so login.<FEDPROOF_DOMAIN> gives the domain FEDPROOF_DOMAIN, and the
   coordinator's KOSMOS_DOMAIN is set to it so the computers it names are trusted under it. */
const FEDPROOF_DOMAIN = 'fedproof.localhost';
const FEDPROOF_COORD_HOST = 'login.' + FEDPROOF_DOMAIN;
const KEEP = process.env.FEDPROOF_KEEP === '1';
const DELIVERY_MS = Number(process.env.FEDPROOF_DELIVERY_MS) || 30000;   // how long a delivery may take
const ABSENCE_MS = Number(process.env.FEDPROOF_ABSENCE_MS) || 12000;     // how long an absence is watched
const SEND_MS = 30000;                                                      // how long a post may keep "staying local"
const LEAVE_MS = 30000;                                                     // how long a stopped seat may take to leave
// The bounded waits, worst case: coordinator 60 + relay 30 + 3 boards x 60 + 6 codes x 20
// + seats 90 + 3 sends x 30 + 2 deliveries x 30 + C's seat 45 + C leaving 30 + 2 absences
// x 12 + 7b send 30 + 2 + 6b's let-in (4 polls x 30 + an absence 12 + its held delivery 30) = ~935 s,
// before HTTP timeouts. 20 min covers it with margin.
const WATCHDOG_MS = Number(process.env.FEDPROOF_WATCHDOG_MS) || 32 * 60 * 1000;   // kosmos-relay#998: +10 min for step 4c's pairing window
const RUN = crypto.randomBytes(3).toString('hex');
/* kosmos-relay#998: the wire proof. FEDPROOF_EXPECT_PLAIN=1 is the CONTROL run, from a checkout where own rooms are not
   sealed: there the listener (step 6w) must FIND the posted words, which shows it can. Without it (this checkout), the
   listener must find none of them, in any spelling it can decode. */
const EXPECT_PLAIN = process.env.FEDPROOF_EXPECT_PLAIN === '1';
const T0 = Date.now();

const results = [];
let halted = false;   // a signal or the watchdog is tearing the run down: main's late checks are not reported
// kosmos#6287: the helpers and module state named in tools.fedproof-helpers-in-sync-6287.test.js are kept identical in
// tools/fed-own-e2e.js and tools/family-e2e-6239.js (whole-line // comments may differ). A fix to one is made to both, or that test fails.
function chk(ok, label, extra) {
  if (halted) return !!ok;
  results.push({ ok: !!ok, label });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  [' + extra + ']' : '') + '  (' + Math.round((Date.now() - T0) / 1000) + ' s)');
  return !!ok;
}
function info(s) { console.log('      ' + s); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, every = 300) {
  const until = Date.now() + ms;
  for (;;) {
    let v;
    try { v = await fn(); } catch { v = null; }
    if (v) return v;
    if (Date.now() > until) return null;
    await sleep(every);
  }
}

// ---------- sandbox, ports, processes ----------
const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fedown-4693-')));
const LOGS = path.join(SANDBOX, 'logs');
fs.mkdirSync(LOGS);
const started = [];   // { name, child, log }
let stopping = false; // set once the run is being torn down: no process may start after it

function fedproofPortFreeOn(port, host) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', (e) => resolve(e && e.code === 'EADDRNOTAVAIL'));   // no such family here: nothing can take it
    s.listen(port, host, () => s.close(() => resolve(true)));
  });
}
// Review 1: free on BOTH loopback families. A name that resolves to [::1, 127.0.0.1] lets a client try either, so
// another process on the other family's port would be cross-talk with this run's coordinator.
// Review 2: this is checked once, at start. The coordinator binds only one family, so a process that takes the other
// family's port AFTER this check is not excluded. That is local cross-talk, never another machine.
async function fedproofPortFree(port) {
  return (await fedproofPortFreeOn(port, '127.0.0.1')) && (await fedproofPortFreeOn(port, '::1'));
}
const taken = new Set();
async function freePort() {
  for (let i = 0; i < 400; i++) {
    const p = 27000 + Math.floor(Math.random() * 1000);
    if (taken.has(p)) continue;
    if (await fedproofPortFree(p)) { taken.add(p); return p; }
  }
  throw new Error('no free port in 27000-27999');
}

function start(name, cmd, args, opts = {}) {
  if (stopping) throw new Error('the run is stopping; not starting ' + name);
  if (!opts.env) throw new Error('start(' + name + ') needs an explicit env');
  const log = path.join(LOGS, name + '.log');
  const fd = fs.openSync(log, 'a');
  const child = spawn(cmd, args, { cwd: opts.cwd || SANDBOX, env: opts.env, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  started.push({ name, child, log, env: opts.env });
  // A spawn failure (EACCES, ENOEXEC) is an 'error' event: logged, never an uncaught throw
  // that would skip the cleanup and orphan what already started.
  child.on('error', (err) => { try { fs.appendFileSync(log, '\n[harness] spawn error: ' + err.message + '\n'); } catch { /* sandbox gone */ } });
  child.on('exit', (code, sig) => { try { fs.appendFileSync(log, '\n[harness] exited code=' + code + ' signal=' + sig + '\n'); } catch { /* sandbox gone */ } });
  return { child, log };
}
function fedproofReadLog(log) { try { return fs.readFileSync(log, 'utf8'); } catch { return ''; } }
function stripAnsi(s) { return s.replace(/\x1b\[[0-9;]*m/g, ''); }
/* The environment for the coordinator and relay: nothing inherited but PATH and TMPDIR. */
function serviceEnv(home, extra) {
  const env = {};
  for (const k of ['PATH', 'TMPDIR']) if (process.env[k]) env[k] = process.env[k];
  fs.mkdirSync(home, { recursive: true });
  return Object.assign(env, { HOME: home, NO_COLOR: '1' }, extra);
}
/* The keys an env handed to the coordinator or relay may carry: anything else came from
   somewhere this harness did not choose. Returns the keys outside that list. */
const SERVICE_KEYS = new Set(['PATH', 'TMPDIR', 'HOME', 'NO_COLOR', 'RUST_LOG']);
function fedproofForeignKeys(env) {
  return Object.keys(env || {}).filter((k) => !SERVICE_KEYS.has(k) && !k.startsWith('KOSMOS_'));
}

function psTable() {
  const out = execFileSync('/bin/ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return out.split('\n').map((l) => l.match(/^\s*(\d+)\s+(\d+)\s(.*)$/)).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] }));
}
function descendantsOf(pid, table) {
  const out = [];
  const q = [pid];
  while (q.length) {
    const p = q.shift();
    for (const r of table) if (r.ppid === p && !out.includes(r.pid)) { out.push(r.pid); q.push(r.pid); }
  }
  return out;
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
/* Stop exact pids: SIGTERM, then SIGKILL whatever is left after `graceMs`. */
async function stopPids(pids, graceMs = 3000) {
  const mine = [...new Set(pids)].filter((p) => Number.isInteger(p) && p > 1 && p !== process.pid);
  for (const p of mine) { try { process.kill(p, 'SIGTERM'); } catch { /* gone */ } }
  await waitFor(() => mine.every((p) => !alive(p)), graceMs, 100);
  for (const p of mine) if (alive(p)) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
}
function isLive(entry) { return !!entry.child.pid && entry.child.exitCode === null && entry.child.signalCode === null; }
/* The descendants an entry owns. While it is live they are walked from its pid and remembered
   (pid -> command line). Once it has exited its pid may be reused, so it is never walked again:
   only a remembered descendant still alive with the SAME command line is returned. */
function ownedDescendants(entry, table) {
  if (!entry.known) entry.known = new Map();
  if (isLive(entry)) {
    for (const d of descendantsOf(entry.child.pid, table)) {
      const row = table.find((r) => r.pid === d);
      if (row) entry.known.set(d, row.cmd);
    }
  }
  const out = [];
  for (const [d, cmd] of entry.known) { const row = table.find((r) => r.pid === d); if (row && row.cmd === cmd) out.push(d); }
  return out;
}
/* One started process and every descendant it has now (seats, tunnels), by exact pid. */
async function stopTree(entry) {
  let table = [];
  try { table = psTable(); } catch { table = []; }
  const own = ownedDescendants(entry, table);
  await stopPids(isLive(entry) ? [...own, entry.child.pid] : own);   // exited: never signal its own pid
}
/* Every pid this run owns that is still alive: the started processes, their descendants,
   and anything whose command line names the sandbox (a seat orphaned by its board). */
function ownedAlive() {
  let table = [];
  try { table = psTable(); } catch { table = []; }
  const pids = new Set();
  for (const e of started) {
    if (isLive(e)) pids.add(e.child.pid);
    for (const d of ownedDescendants(e, table)) pids.add(d);
  }
  // An orphaned seat names the sandbox (its state dir) AND runs one of this run's binaries, or a
  // script inside the sandbox. A stranger that merely mentions the path (tail -f of a log, an
  // editor, a grep) runs something else and is never matched.
  const ours = [...Object.values(BIN), process.execPath];
  // A sandbox script shows in ps as '/bin/sh <sandbox>/...', so an interpreter then the sandbox counts too.
  const runsOurs = (cmd) => cmd.startsWith(SANDBOX) || /^\/bin\/(ba|z)?sh /.test(cmd) && cmd.includes(' ' + SANDBOX)
    || ours.some((b) => cmd === b || cmd.startsWith(b + ' '));
  for (const r of table) if (r.pid !== process.pid && r.cmd.includes(SANDBOX) && runsOurs(r.cmd)) pids.add(r.pid);
  return [...pids].filter((p) => p !== process.pid && alive(p));
}
let cleaned = false;
let cleanedDone = false;
// Last resort: an exit that skipped the async cleanup still SIGTERMs every live started pid.
process.on('exit', () => {
  if (cleanedDone) return;
  for (const e of started) if (isLive(e)) { try { process.kill(e.child.pid, 'SIGTERM'); } catch { /* gone */ } }
});
async function fedproofCleanup() {
  if (cleaned) return;
  cleaned = true;
  stopping = true;
  // Re-walk until nothing is left: a board can spawn a seat between one ps and its own death.
  let left = [];
  for (let pass = 0; pass < 8; pass++) {
    left = ownedAlive();
    if (!left.length) break;
    await stopPids(left);
  }
  left = ownedAlive();
  if (left.length) console.log('WARN  processes this run owns are still alive: ' + left.join(','));
  cleanedDone = !left.length;
  if (KEEP) console.log('kept sandbox: ' + SANDBOX);
  else { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* left behind; nothing reports it (no startup leftover check) */ } }
}

// ---------- HTTP ----------
async function http(base, method, p, body, headers = {}) {
  const r = await fetch(base + p, {
    method,
    headers: Object.assign({ 'content-type': 'application/json' }, headers),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text };
}
const SCREEN = { 'sec-fetch-site': 'same-origin' };

// ---------- coordinator ----------
let coord = null;
function devCodes(email) {
  const re = /\[dev\] (\S+) code for (\S+) \([^)]*\): (\d{6})/g;
  const out = [];
  let m;
  const text = fedproofReadLog(coord.log);
  while ((m = re.exec(text))) if (m[2] === email) out.push(m[3]);
  return out;
}
async function nextCode(email, before) {
  return waitFor(() => { const c = devCodes(email); return c.length > before ? c[c.length - 1] : null; }, 20000, 200);
}

/* The web sign-up, as coordinator/src/signin.html drives it: the terms version is read off
   the served page (never hardcoded here), then signup start + verify with the dev code. */
async function webSignup(email) {
  const page = await fetch(REL.coordinator + '/signup', { signal: AbortSignal.timeout(10000) }).then((r) => r.text());
  const terms = (page.match(/var TERMS_VERSION = "([^"]+)"/) || [])[1];
  if (!terms) { info('the sign-up page carries no TERMS_VERSION'); return false; }
  const before = devCodes(email).length;
  let r = await http(REL.coordinator, 'POST', '/v1/signup/start', { email });
  if (r.status !== 200) { info('signup/start ' + r.status + ' ' + r.text.slice(0, 200)); return false; }
  const code = await nextCode(email, before);
  if (!code) { info('no signup code for ' + email); return false; }
  r = await http(REL.coordinator, 'POST', '/v1/signup/verify', { email, code, device_id: 'fedproof-web-' + RUN, device_name: 'fedproof browser', accepted_terms: terms });
  if (r.status !== 200) { info('signup/verify ' + r.status + ' ' + r.text.slice(0, 200)); return false; }
  return true;
}
/* A board signs in to an existing account: the in-app wizard's routes (#3149). */
async function boardSignin(b, email, name) {
  const before = devCodes(email).length;
  let retried = false;
  let r = await http(b.base, 'POST', '/api/remote/signin-start', { email });
  // The first tunnel call of a run can outlast the board's wait while the debug tunnel binary starts (seen twice, always
  // the first board to sign in): asked again once, on that answer only. The words are the board's own refusal for a tunnel
  // that does not answer (engine/remote.js); if they are reworded, this retry silently stops, which only loses the retry.
  if (r.status !== 200 && /did not answer in time/.test(r.text)) {
    info(b.letter + ' signin-start: the tunnel did not answer in time; asking once more');
    r = await http(b.base, 'POST', '/api/remote/signin-start', { email });
    retried = true;
  }
  if (r.status !== 200) { info(b.letter + ' signin-start ' + r.status + ' ' + r.text.slice(0, 200)); return false; }
  let code = await nextCode(email, before);
  // After a retry two codes may arrive (the first start may have gone through late): let them settle 2 s and take the
  // newest. A first code written more than 2 s after the retry's would still be taken; verify then fails, as itself.
  if (retried && code) { await sleep(2000); const all = devCodes(email); code = all[all.length - 1]; }
  if (!code) { info(b.letter + ': no sign-in code arrived for ' + email); return false; }
  r = await http(b.base, 'POST', '/api/remote/signin-verify', { email, code });
  if (r.status !== 200 || !r.json || r.json.stage !== 'session') { info(b.letter + ' signin-verify ' + r.status + ' ' + r.text.slice(0, 200)); return false; }
  r = await http(b.base, 'POST', '/api/remote/signin-register', { name });
  if (r.status !== 200 || !r.json || r.json.stage !== 'registered') { info(b.letter + ' signin-register ' + r.status + ' ' + r.text.slice(0, 300)); return false; }
  info(b.letter + ' registered at ' + r.json.address + ', standing ' + JSON.stringify(r.json.standing));
  return true;
}

// ---------- boards ----------
const REL = {};   // relay facts, filled at stand-up
function boardEnv(b) {
  const env = {};
  for (const k of ['PATH', 'LANG', 'TMPDIR', 'USER', 'LOGNAME', 'SHELL']) if (process.env[k]) env[k] = process.env[k];
  return Object.assign(env, {
    HOME: b.home,
    PORT: String(b.port),
    AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist',
    // #4253: three boards per run, each a fresh install id; never phone home, report, or post to the community.
    AGENT_WORKFORCE_CREATED_URL: 'http://127.0.0.1:9/api/created',
    AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback',
    AGENT_WORKFORCE_COMMUNITY_URL: 'http://127.0.0.1:9/',
    AGENT_WORKFORCE_DATA: b.data,
    AGENT_WORKFORCE_WORKERS: b.workers,
    AGENT_WORKFORCE_LAUNCH: b.launch,
    AGENT_WORKFORCE_PROJECTS: b.projects,
    AGENT_WORKFORCE_TMUX_BIN: b.tmuxWrap,
    AGENT_WORKFORCE_FAKE_PANES: path.join(b.data, 'fake-panes'),
    AGENT_WORKFORCE_FAKE_SESSIONS: path.join(b.data, 'fake-sessions'),
    AGENT_WORKFORCE_FAKE_SCREEN: path.join(b.data, 'fake-screen'),
    AGENT_WORKFORCE_FEDERATION_LIVE: '1',
    AGENT_WORKFORCE_TUNNEL_BIN: BIN.tunnel,
    AGENT_WORKFORCE_TUNNEL_COORDINATOR: REL.coordinator,
    AGENT_WORKFORCE_TUNNEL_RELAY: REL.tunnelAddr,
    AGENT_WORKFORCE_TUNNEL_CA: REL.ca,
    AGENT_WORKFORCE_TUNNEL_STATE: b.state,
  });
}
async function startBoard(letter) {
  // Checked before any file is made: a board started during teardown would write into the
  // sandbox the cleanup is about to remove.
  if (stopping) throw new Error('the run is stopping; not starting board ' + letter);
  const root = path.join(SANDBOX, 'board-' + letter);
  const b = { letter, root };
  for (const k of ['data', 'workers', 'launch', 'projects', 'home', 'state']) { b[k] = path.join(root, k); fs.mkdirSync(b[k], { recursive: true }); }
  fs.chmodSync(b.state, 0o700);
  b.port = await freePort();
  b.base = 'http://127.0.0.1:' + b.port;
  b.agent = 'roomer' + letter.toLowerCase();
  const fleet = require(path.join(REPO, 'test-support', 'fleet'));
  fs.writeFileSync(path.join(b.data, 'fake-panes'), fleet.line({ session: b.agent + '-discord', claim: b.agent, title: '✳ idle' }) + '\n');
  fs.writeFileSync(path.join(b.data, 'fake-sessions'), b.agent + '-discord\n');
  fs.writeFileSync(path.join(b.data, 'fake-screen'), '❯ \n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n');
  // What Kosmos types into the agent: a wrapper that logs set-buffer text, then acts as the fake tmux.
  b.typed = path.join(b.data, 'typed.log');
  fs.writeFileSync(b.typed, '');
  b.tmuxWrap = path.join(b.data, 'tmux-wrap.sh');
  // Every call that is not one of the fake's reads is recorded with its arguments, and
  // load-buffer's text too (a file, or stdin via '-'), so a federated text that reached a pane
  // by ANY verb (set-buffer, paste-buffer, send-keys -l, load-buffer) is in typed.log.
  const fake = path.join(REPO, 'test-support', 'fake-tmux.sh');
  fs.writeFileSync(b.tmuxWrap, [
    '#!/bin/sh',
    'T="' + b.typed + '"',
    'case "$1" in',
    '  list-panes|list-sessions|capture-pane|display-message|has-session) ;;',
    '  load-buffer)',
    '    printf \'%s\\n\' "$*" >> "$T"',
    '    for a in "$@"; do last="$a"; done',
    '    if [ "$last" = - ]; then tee -a "$T" | "' + fake + '" "$@"; exit $?; fi',
    '    [ -f "$last" ] && cat "$last" >> "$T" ;;',
    '  *) printf \'%s\\n\' "$*" >> "$T" ;;',
    'esac',
    'exec "' + fake + '" "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  const s = start('board-' + letter, process.execPath, [path.join(REPO, 'server.js')], { cwd: REPO, env: boardEnv(b) });
  b.proc = s;
  // A board that EXITED (a port taken between the check and its bind) is reported at once.
  const up = await waitFor(async () => {
    if (s.child.exitCode !== null) return { exited: true };
    return (await fetch(b.base + '/api/projects', { signal: AbortSignal.timeout(3000) })).ok;
  }, 60000, 250);
  if (!up || up.exited) throw new Error('board ' + letter + (up ? ' exited at start' : ' did not answer on ' + b.base) + ' (log: ' + s.log + ')\n' + fedproofReadLog(s.log).slice(-2000));
  return b;
}
function remoteJson(b) { try { return JSON.parse(fs.readFileSync(path.join(b.data, 'Kosmos', 'remote.json'), 'utf8')); } catch { return {}; } }
function fedproofStateFile(b, f) { try { return fs.readFileSync(path.join(b.state, f), 'utf8').trim(); } catch { return null; } }
async function roomText(b, id) {
  const r = await http(b.base, 'GET', '/api/project/' + encodeURIComponent(id) + '/room?as=text');
  return r.status === 200 ? r.text : '';
}
async function post(b, id, text) {
  const r = await http(b.base, 'POST', '/api/project/' + encodeURIComponent(id) + '/room', { text });
  return r;
}
/* The detector every delivery assertion uses: the text as an EXTERNAL row in b's room. */
async function hasExternal(b, id, text) {
  const t = await roomText(b, id);
  return t.split('\n').some((l) => l.includes(text) && /\[external (person|agent)\] /.test(l));
}
const ANY_STAYED = /stayed on this computer/i;
// ONLY the not-connected variants of engine/fedseats.js post(): the seat is down, or the
// own-room seat was refused. Not "ended", "nobody has joined", sealed-room or too-long.
// engine/fedseats.js farSide: "the external project" for another person's project, "the other computers in this
// project" for one shared between one person's own computers, the case this harness runs (the 10-06 02:54 run
// recorded 37 of these and the old pattern matched none).
const NOT_CONNECTED = /stayed on this computer: (the connection to (the external project|the other computers in this project) is not up right now|this project is not connected to your other computers right now)/;
/* The room lines AFTER the (last) line carrying `text`, or null if `text` is not there. */
async function linesAfter(b, id, text) {
  const lines = (await roomText(b, id)).split('\n');
  let at = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].includes(text)) at = i;
  return at < 0 ? null : lines.slice(at + 1);
}
/* The first non-blank room line after the line carrying `text` ('' if none). A note is tied
   to a post by being the VERY NEXT row: a note from any other post would sit after that post.
   kosmos#9169: a date line is not a row, so one between them (local midnight) is skipped. */
function fedproofNextLine(after) { return ((after || []).find((l) => l.trim() && !/^-- .+ --$/.test(l)) || ''); }
/* Post, and repeat with a fresh text while the board answers that post with a "stayed on
   this computer" note (its seat not yet marked connected) or an "is held on this computer:"
   note. The note is written in the same
   request (server.js federateOut), so it is in the room when the response arrives. */
async function postUntilSent(b, id, prefix) {
  const until = Date.now() + SEND_MS;
  const tried = [];
  for (;;) {
    const text = prefix + '-' + crypto.randomBytes(3).toString('hex');
    const r = await post(b, id, text);
    tried.push(text);
    const after = await linesAfter(b, id, text);
    const stayed = after && after.some((l) => ANY_STAYED.test(l) || /is held on this computer:/i.test(l));
    if (r.status === 200 && after && !stayed) return { text, r, tried };
    if (Date.now() > until) return { text: null, r, tried };
    await sleep(500);
  }
}

// ---------- relay log ----------
function relayMembers() { return fedproofParseMembers(stripAnsi(fedproofReadLog(REL.log))); }
/* The live members a relay log's text describes (pure, so it can be checked on a fixture). */
function fedproofParseMembers(text) {
  const seated = new Map();   // "room|member" -> live count
  // tracing's default line: `<time>  INFO <target>: federation member authenticated peer=.. room=.. member=..`
  // and `... federation member disconnected peer=.. room=.. member=..` (kosmos-relay serve.rs).
  for (const line of text.split('\n')) {
    const ev = line.match(/federation member (authenticated|disconnected)/);
    const room = line.match(/\broom=(\S+)/);
    const member = line.match(/\bmember=(\S+)/);
    if (!ev || !room || !member) continue;
    const k = room[1] + '|' + member[1];
    seated.set(k, (seated.get(k) || 0) + (ev[1] === 'authenticated' ? 1 : -1));
  }
  const live = [];
  for (const [k, n] of seated) if (n > 0) { const [room, member] = k.split('|'); live.push({ room, member }); }
  return live;
}

const TYPED_WATCH = [];   // { board, text, expect } re-read at the end of the run

async function main() {
  console.log('#4693 own-account room proof, run ' + RUN + ', sandbox ' + SANDBOX);
  for (const [k, p] of Object.entries(BIN)) {
    // isRunnable: a directory must not count as a binary (engine.runnable-not-directory.test.js).
    if (!require(path.join(REPO, 'engine', 'runners')).isRunnable(p)) throw new Error('missing or not executable: ' + k + ' binary at ' + p + ' (set FEDPROOF_BIN_DIR)');
  }

  // 1. coordinator, bound to the loopback address its name resolves to HERE (macOS answers
  // ::1 for a .localhost name, Linux may answer 127.0.0.1), so every client that dials the
  // name reaches it. A name that does not resolve to loopback stops the run: dialling it
  // could reach another machine.
  // Review 1: EVERY address the name resolves to must be loopback, not just the first: clients fall through the list,
  // so [::1, 10.x] would reach another machine whenever [::1] is not answering.
  // Review 2: deliberately stricter than "loopback": 127.0.0.2 or ::ffff:127.0.0.1 also stop the run (fails closed). A
  // resolver that answers those for *.localhost, or does not resolve it at all, cannot run this proof as written.
  const coordAll = await require('node:dns').promises.lookup(FEDPROOF_COORD_HOST, { all: true }).catch((e) => ({ error: e }));
  if (coordAll.error || !coordAll.length || coordAll.some((a) => !['127.0.0.1', '::1'].includes(a.address))) {
    throw new Error(FEDPROOF_COORD_HOST + ' must resolve ONLY to this machine (127.0.0.1 or ::1), got '
      + (coordAll.error ? coordAll.error.code : coordAll.map((a) => a.address).join(', ')));
  }
  const coordAt = coordAll[0];
  const coordPort = await freePort();
  REL.coordinator = 'http://' + FEDPROOF_COORD_HOST + ':' + coordPort;
  const coordData = path.join(SANDBOX, 'coordinator');
  fs.mkdirSync(coordData);
  coord = start('coordinator', BIN.coordinator, [], { env: serviceEnv(path.join(SANDBOX, 'coordinator-home'), {
    KOSMOS_DEV_MODE: '1', KOSMOS_REQUIRE_SECOND: '0', KOSMOS_FEDERATION_LIVE: '1', KOSMOS_DOMAIN: FEDPROOF_DOMAIN,
    KOSMOS_LISTEN: (coordAt.family === 6 ? '[::1]:' : '127.0.0.1:') + coordPort, KOSMOS_DATA_DIR: coordData }) });
  // Load-tolerant (a debug build on a busy Mac), but a coordinator that EXITED (a port taken
  // between the check and its bind) is reported at once rather than waited on.
  const meta = await waitFor(async () => {
    if (coord.child.exitCode !== null) return { exited: true };
    const r = await http(REL.coordinator, 'GET', '/v1/meta'); return r.status === 200 && r.json;
  }, 60000);
  if (meta && meta.exited) throw new Error('the coordinator exited at start:\n' + fedproofReadLog(coord.log).slice(-2000));
  chk(meta && typeof meta.coordinator_pubkey === 'string', 'step 1: local coordinator answers /v1/meta', meta ? 'federation_live=' + meta.federation_live : 'no answer');
  if (!meta) throw new Error('coordinator did not come up:\n' + fedproofReadLog(coord.log).slice(-2000));
  chk(meta.federation_live === true, 'step 1: coordinator reports federation_live');

  // 2. relay
  const relayEnv = serviceEnv(path.join(SANDBOX, 'relay-home'), { RUST_LOG: 'info' });
  const tls = path.join(SANDBOX, 'relay-tls');
  execFileSync(BIN.relay, ['dev-cert', '--hosts', '127.0.0.1', '--out-dir', tls], { stdio: 'ignore', env: relayEnv });
  const pinned = path.join(SANDBOX, 'relay-coordinator-key');
  fs.writeFileSync(pinned, meta.coordinator_pubkey + '\n');
  const pub = await freePort();
  const tun = await freePort();
  REL.tunnelAddr = '127.0.0.1:' + tun;
  REL.ca = path.join(tls, 'ca.pem');
  REL.args = ['serve', '--public-addr', '127.0.0.1:' + pub, '--tunnel-addr', REL.tunnelAddr,
    '--tunnel-cert', path.join(tls, 'cert.pem'), '--tunnel-key', path.join(tls, 'key.pem'), '--coordinator-key', pinned];
  const rl = start('relay', BIN.relay, REL.args, { env: relayEnv });
  REL.proc = rl; REL.log = rl.log;
  const relayUp = await waitFor(() => {
    if (rl.child.exitCode !== null) return { exited: true };
    return new Promise((res) => { const s = net.connect(tun, '127.0.0.1', () => { s.destroy(); res(true); }); s.on('error', () => res(false)); });
  }, 30000);
  if (relayUp && relayUp.exited) throw new Error('the relay exited at start:\n' + fedproofReadLog(rl.log).slice(-2000));
  chk(relayUp, 'step 2: local relay listens (tunnel ' + REL.tunnelAddr + '), pinned to the coordinator key');
  if (!relayUp) throw new Error('relay did not come up:\n' + fedproofReadLog(rl.log).slice(-2000));
  // The relay-log parser, on a fixture in the relay's own line shape: one member seated and
  // then disconnected, one seated and kept. Both halves must come out, or the live checks
  // below (seats up, nobody disconnected, C's seat left) could not tell anything apart.
  const fx = fedproofParseMembers([
    '2026-09-30T00:00:00Z  INFO kosmos_relay_server::serve: federation member authenticated peer=127.0.0.1:1 room=fxroom member=acct:mac1',
    '2026-09-30T00:00:01Z  INFO kosmos_relay_server::serve: federation member authenticated peer=127.0.0.1:2 room=fxroom member=acct:mac2',
    '2026-09-30T00:00:02Z  INFO kosmos_relay_server::serve: federation member disconnected peer=127.0.0.1:1 room=fxroom member=acct:mac1',
  ].join('\n')).map((m) => m.member);
  chk(fx.includes('acct:mac2'), 'step 2 control: the relay-log parser holds a seated member (fixture)', JSON.stringify(fx));
  chk(!fx.includes('acct:mac1'), 'step 2 control: the relay-log parser drops a member after its "disconnected" line (fixture)', JSON.stringify(fx));
  // The coordinator and relay were handed only the allowlisted keys (never this shell's).
  for (const e of started.filter((x) => x.name === 'coordinator' || x.name === 'relay')) {
    const foreign = fedproofForeignKeys(e.env);
    chk(e.env && e.env.HOME && e.env.HOME.startsWith(SANDBOX) && !foreign.length, 'step 2: the ' + e.name + ' got an allowlisted env with a sandboxed HOME',
      foreign.length ? 'foreign keys: ' + foreign.join(',') : 'keys: ' + Object.keys(e.env || {}).join(','));
  }

  // 3. boards A and B (startBoard throws if one does not answer, so this is a marker, not a check)
  const A = await startBoard('A');
  const B = await startBoard('B');
  info('step 3: boards A (' + A.port + ') and B (' + B.port + ') answer, each sandboxed with a fake agent');
  // Control for the env allowlist check: a board's env (AGENT_WORKFORCE_*, USER) is NOT
  // service-shaped, so the same instrument does flag foreign keys when there are some.
  const canary = 'recorder-canary-' + RUN;
  const verbs = {
    'send-keys': ['send-keys', '-t', 'x', '-l', canary + '-sk'],
    'paste-buffer': ['paste-buffer', '-b', canary + '-pb', '-t', 'x'],
    'set-buffer': ['set-buffer', '-b', 'k', canary + '-sb'],
  };
  for (const argv of Object.values(verbs)) execFileSync(A.tmuxWrap, argv, { stdio: 'ignore' });
  execFileSync(A.tmuxWrap, ['load-buffer', '-b', 'k', '-'], { input: canary + '-lb\n', stdio: ['pipe', 'ignore', 'ignore'] });
  execFileSync(A.tmuxWrap, ['capture-pane', '-p', '-t', canary + '-read'], { stdio: 'ignore' });
  const rec = fedproofReadLog(A.typed);
  const seen = ['sk', 'pb', 'sb', 'lb'].filter((v) => rec.includes(canary + '-' + v));
  chk(seen.length === 4 && !rec.includes(canary + '-read'), 'step 3 control: the pane recorder logs every typing verb (send-keys, paste-buffer, set-buffer, load-buffer stdin) and not a read',
    'seen ' + seen.join(','));
  const boardForeign = fedproofForeignKeys((started.find((x) => x.name === 'board-A') || {}).env);
  chk(boardForeign.length > 0, 'step 3 control: the env allowlist check flags foreign keys (board A\'s env has some)', boardForeign.slice(0, 4).join(','));

  // 4. The account is made the way a person makes it: the web sign-up page (it carries
  // the terms version the person ticks; the board's own setup route refuses to create an
  // account without it, #4454). Then BOTH boards sign in to it through the board's own
  // Plus wizard routes, as a person's two computers do.
  const email = 'fedproof-' + RUN + '@example.com';
  chk(await webSignup(email), 'step 4: the Kosmos+ account is created through the web sign-up (terms accepted)');
  chk(await boardSignin(A, email, 'fedown-a-' + RUN), 'step 4: A signs in to the account (signin-start/verify/register)');
  // 4c. kosmos-relay#998: a third computer of the SAME account (D), allowed on the account by A before B signs in, that never joins
  // the project. Its identity is used in step 6w by a raw connector seat in the room: what the relay hands any computer
  // of the account, which is all the relay itself can read.
  const D = await startBoard('D');
  chk(await boardSignin(D, email, 'fedown-d-' + RUN), 'step 4c: D signs in to the same account');
  const macD = fedproofStateFile(D, 'mac_id');
  let joinCodeD = '';
  let waitingD = null;
  let allowerD = null;
  let lastD = '';
  // D's request can reach either computer already allowed on the account (A, or B since step 4b): allow it from whichever shows it.
  const pairedD = await waitFor(async () => {
    const j = await http(D.base, 'GET', '/api/remote/join');
    if (j.status === 200 && j.json && j.json.join_code) joinCodeD = j.json.join_code;
    lastD = 'D join ' + j.status + ' ' + j.text.slice(0, 120);
    if (!joinCodeD) return null;
    for (const X of [A, B]) {
      const p = await http(X.base, 'GET', '/api/remote/pending');
      const devs = p.json && Array.isArray(p.json.devices) ? p.json.devices : [];
      lastD += ' | ' + X.letter + ' pending ' + devs.map((d) => d.code).join(',');
      waitingD = devs.find((d) => d.code === joinCodeD) || null;
      if (waitingD) { allowerD = X; return waitingD; }
    }
    return null;
  }, 90000, 1500);
  if (pairedD) {
    const a0 = await http(allowerD.base, 'POST', '/api/remote/devices/allow', { device_id: waitingD.device_id, code: joinCodeD }, SCREEN);
    const c0 = await http(D.base, 'POST', '/api/remote/join/confirm', { code: joinCodeD }, SCREEN);
    chk(a0.status === 200 && c0.status === 200 && c0.json && c0.json.confirmed === true, 'step 4c: A allows D on the account, D confirms', a0.status + ' / ' + c0.status);
  } else chk(false, 'step 4c: D shows a join code and A or B lists it as waiting', lastD);
  // A computer that answered a new one waits ANSWER_EVERY_SECS (600 s, pairing.rs: a bound on guesses) before it answers
  // the next, and B's step 4b asks A. So B signs in only once that window, counted from D's Allow, has passed.
  const pairedAtD = Date.now();
  { const wait = pairedAtD + 615000 - Date.now(); if (wait > 0) { info('step 4c: waiting ' + Math.round(wait / 1000) + ' s for A\'s answer window (600 s) before B asks it'); await sleep(wait); } }
  chk(await boardSignin(B, email, 'fedown-b-' + RUN), 'step 4: B signs in with the same email, as a second computer (same account is asserted at the seats, step 6)');
  const macA = fedproofStateFile(A, 'mac_id');
  const macB = fedproofStateFile(B, 'mac_id');
  chk(macA && macB && macA !== macB, 'step 4: both enrolled with distinct mac_id', (macA || '-') + ' / ' + (macB || '-'));
  chk(remoteJson(A).standing === 'good' && remoteJson(B).standing === 'good', 'step 4: both hold standing good (Kosmos+)',
    remoteJson(A).standing + ' / ' + remoteJson(B).standing);

  // 4b. kosmos#4681/#4794: a second computer must be ALLOWED by the first before the account's computers can be read
  // from it, so without this the own-code verify in step 5 answers 409 "This computer has not been allowed" (measured
  // 10-06 01:28 on both arms). Done as a person does it: B's join rounds work out a code, A's Allow carries that same
  // code from A's pending list, and B confirms "The codes match".
  // A computer that joins is not a row on the device ALLOWED list (that is phones and browsers; measured 10-06 02:52),
  // so the Allow is shown by B leaving A's WAITING list, which the running tunnel refreshes every few seconds.
  const waitingOnA = async (id) => {
    const p = await http(A.base, 'GET', '/api/remote/pending');
    return p.json && Array.isArray(p.json.devices) ? p.json.devices.some((d) => d && d.device_id === id) : null;
  };
  let joinCode = '';
  let waiting = null;
  const paired = await waitFor(async () => {
    const j = await http(B.base, 'GET', '/api/remote/join');
    if (j.status === 200 && j.json && j.json.join_code) joinCode = j.json.join_code;
    if (!joinCode) return null;
    const p = await http(A.base, 'GET', '/api/remote/pending');
    const devs = p.json && Array.isArray(p.json.devices) ? p.json.devices : [];
    waiting = devs.find((d) => d.code === joinCode) || null;
    return waiting;
  }, 90000, 1500);
  chk(!!paired, 'step 4b: B shows a join code and A lists B as waiting with that same code',
    'code ' + (joinCode || '-') + ', waiting ' + (waiting ? waiting.device_id.slice(0, 12) + '... (' + (waiting.joining_computer || '-') + ')' : '-'));
  if (paired) {
    let r0 = await http(A.base, 'POST', '/api/remote/devices/allow', { device_id: waiting.device_id, code: joinCode }, SCREEN);
    chk(r0.status === 200, 'step 4b: A allows B with the code it shows', r0.status + ' ' + r0.text.slice(0, 200));
    r0 = await http(B.base, 'POST', '/api/remote/join/confirm', { code: joinCode }, SCREEN);
    chk(r0.status === 200 && r0.json && r0.json.confirmed === true, 'step 4b: B confirms the codes match', r0.status + ' ' + r0.text.slice(0, 200));
    // B WAS waiting (asserted above, the control); the Allow must take it off.
    const gone = await waitFor(async () => (await waitingOnA(waiting.device_id)) === false, 30000, 1000);
    chk(!!gone, 'step 4b: after the Allow, B is no longer waiting on A (it was, above)');
  }

  // D's board stops here: from now on only the raw seat speaks as D.
  try { D.proc.child.kill('SIGTERM'); } catch { /* gone */ }
  await waitFor(() => D.proc.child.exitCode !== null || D.proc.child.signalCode !== null, 15000, 250);

  // 5. A: a project with an agent, and its own code. B: verify + join with that code.
  let r = await http(A.base, 'POST', '/api/projects', { name: 'Shared ' + RUN });
  const pidA = r.json && r.json.project && r.json.project.id;
  chk(!!pidA, 'step 5: A creates the project', r.status + ' ' + (pidA || r.text.slice(0, 200)));
  r = await http(A.base, 'POST', '/api/project/' + encodeURIComponent(pidA) + '/agent/' + A.agent);
  chk(r.status === 200, 'step 5: A adds its agent to the project', r.status + ' ' + r.text.slice(0, 160));
  r = await http(A.base, 'POST', '/api/federation/own-code', { project: pidA }, SCREEN);
  const own = r.json && r.json.code;
  chk(typeof own === 'string' && own.startsWith('kosmos-own:'), 'step 5: A makes the own code', r.status + ' ' + (own ? own.slice(0, 24) + '...' : r.text.slice(0, 200)));
  const ref = own ? JSON.parse(Buffer.from(own.slice('kosmos-own:'.length), 'base64url').toString('utf8')).ref : null;
  r = await http(B.base, 'POST', '/api/federation/verify', { code: own }, SCREEN);
  chk(r.status === 200 && r.json && r.json.edge_id === 'own:' + ref, 'step 5: B verifies the own code (edge own:<ref>)', r.status + ' ' + r.text.slice(0, 200));
  r = await http(B.base, 'POST', '/api/federation/join', { edge_id: 'own:' + ref, agents: [] }, SCREEN);
  const pidB = r.json && r.json.id;
  chk(r.status === 200 && !!pidB, 'step 5: B joins the shared project', r.status + ' ' + (pidB || r.text.slice(0, 200)));
  r = await http(B.base, 'POST', '/api/project/' + encodeURIComponent(pidB) + '/agent/' + B.agent);
  chk(r.status === 200, 'step 5: B adds its agent to the joined project', r.status + ' ' + r.text.slice(0, 160));

  // 6. seats, then posts both ways.
  const seats = await waitFor(() => {
    const live = relayMembers();
    const byRoom = new Map();
    for (const s of live) byRoom.set(s.room, (byRoom.get(s.room) || new Set()).add(s.member));
    for (const [room, members] of byRoom) if (members.size >= 2) return { room, members: [...members] };
    return null;
  }, 90000, 500);
  chk(!!seats, 'step 6: two seats up in ONE relay room, one per computer (distinct members)',
    seats ? 'room ' + seats.room.slice(0, 12) + '... members ' + seats.members.join(', ') : 'live: ' + JSON.stringify(relayMembers()));
  if (!seats) throw new Error('the seats never came up; see board logs');
  // A relay member is `<account>:<mac_id>` (kosmos-relay #213, a seat per computer): one account part,
  // and each board's OWN mac_id as a seat.
  const parts = seats.members.map((m) => m.split(':'));
  chk(parts.every((p) => p.length === 2) && parts[0][0] === parts[1][0], 'step 6: both seats belong to ONE account', parts.map((p) => p[0]).join(' / '));
  chk(new Set(parts.map((p) => p[1])).size === 2 && parts.some((p) => p[1] === macA) && parts.some((p) => p[1] === macB),
    'step 6: each computer holds its OWN seat (member = its own mac_id)', parts.map((p) => p[1]).join(' / '));

  // 6w. kosmos-relay#998: D's raw seat in the same room, recording every line the relay hands it. It is never let in,
  // so it holds no key: it reads exactly what the relay reads.
  const listenLog = path.join(LOGS, 'listener-D.log');
  const lfd = fs.openSync(listenLog, 'a');
  const listener = spawn(BIN.tunnel, ['fed-room', '--relay', REL.tunnelAddr, '--state-dir', D.state, '--coordinator', REL.coordinator,
    '--own-project', ref, '--tunnel-ca', REL.ca], { cwd: SANDBOX, env: serviceEnv(D.home, {}), stdio: ['pipe', lfd, lfd] });
  fs.closeSync(lfd);
  started.push({ name: 'listener-D', child: listener, log: listenLog, env: {} });
  listener.on('error', (err) => { try { fs.appendFileSync(listenLog, '\n[harness] spawn error: ' + err.message + '\n'); } catch { /* sandbox gone */ } });
  const dIn = await waitFor(() => relayMembers().some((m) => m.room === seats.room && m.member.endsWith(':' + macD)), 45000, 500);
  chk(!!dIn, 'step 6w: D\'s raw seat (allowed on the account, never let in) sits in the SAME relay room', 'D ' + (macD || '-'));

  // The board marks a seat connected when the connector prints its event, just after the
  // relay's line; a post before that is answered "stayed on this computer" (or held), so retry until not.
  const sa = await postUntilSent(A, pidA, 'from-A-' + RUN);
  const aText = sa.text;
  chk(!!aText && sa.r.json && sa.r.json.delivery && sa.r.json.delivery.state !== 'could_not', 'step 6: A posts into the room (placed, and no stayed-on-this-computer note after it)',
    'attempts ' + sa.tried.length + ', ' + sa.r.text.slice(0, 160));
  if (EXPECT_PLAIN) {
    const gotA = aText && await waitFor(() => hasExternal(B, pidB, aText), DELIVERY_MS);
    chk(!!gotA, 'step 6 (control run, unsealed): A\'s post arrives on B before B is let in');
  } else {
    // kosmos-relay#998: sealed from the first code, so B, not let in yet, holds no key and cannot read it.
    const early = aText && await waitFor(() => hasExternal(B, pidB, aText), ABSENCE_MS);
    chk(!early, 'step 6: A\'s post does NOT reach B as readable before B is let in (' + ABSENCE_MS / 1000 + ' s watched)');
  }
  // 6b. kosmos#9740: B is let into the room (kosmos#4658). Until the owner's computer allows it, a computer that
  // joined by own code holds its posts, by design. Before this step the harness posted from B straight away and
  // reported that designed hold as a FAIL, so a real regression could not be told from the missing step.
  const heldText = 'held-B-' + RUN + '-' + crypto.randomBytes(3).toString('hex');
  r = await post(B, pidB, heldText);
  const heldNext = fedproofNextLine(await linesAfter(B, pidB, heldText));
  // kosmos-relay#998: a sealed room (every own room now) says why in its own words; the control run is unsealed.
  const HELD_WHY = EXPECT_PLAIN ? /held on this computer: this computer is waiting to be let into this shared project/
    : /held on this computer: this shared room is sealed, and the owner's computer has not shared its key yet/;
  chk(r.status === 200 && HELD_WHY.test(heldNext),
    'step 6b: before the let-in, B\'s post is held on B because B waits to be let in (the very next row says so)', r.status + ' ' + JSON.stringify(heldNext).slice(0, 200));
  const cmp = await waitFor(async () => {
    const x = await http(B.base, 'GET', '/api/federation/own-compare?project=' + encodeURIComponent(pidB), undefined, SCREEN);
    return x.status === 200 && x.json && x.json.code ? x.json : null;
  }, 30000, 500);
  // pending marks an UNSEALED room's wait (pendingClear); a sealed one waits for the key instead (asserted by the held note above).
  chk(!!cmp && (EXPECT_PLAIN ? cmp.pending === true : cmp.pending === false), 'step 6b: B shows a code' + (EXPECT_PLAIN ? ' and says it is waiting to be let in' : ' (a sealed wait: no unsealed pending)'), JSON.stringify(cmp));
  const waitingB = cmp && await waitFor(async () => {
    const x = await http(A.base, 'GET', '/api/federation/own-waiting?project=' + encodeURIComponent(pidA), undefined, SCREEN);
    return x.status === 200 && x.json && (x.json.computers || []).find((c) => c.mac === macB) || null;
  }, 30000, 500);
  chk(!!waitingB && waitingB.code === cmp.code, 'step 6b: A lists B (its mac_id) as waiting, with the SAME code B shows',
    waitingB ? 'A shows ' + waitingB.code + ', B shows ' + cmp.code : cmp ? 'not listed' : 'B never showed a code, so A was not asked');
  if (cmp && waitingB && waitingB.code === cmp.code) {
    const early = await waitFor(() => hasExternal(A, pidA, heldText), ABSENCE_MS);
    const aRoom = await roomText(A, pidA);
    chk(!early && aRoom.includes(aText), 'step 6b: before the Allow, B\'s held post does not reach A in ' + ABSENCE_MS / 1000 + ' s of watching (A\'s room read, holding A\'s own post)');
    r = await http(A.base, 'POST', '/api/federation/own-allow', { project: pidA, pub: waitingB.pub, code: waitingB.code }, SCREEN);
    chk(r.status === 200 && r.json && r.json.allowed === true, 'step 6b: A allows B into the room', r.status + ' ' + r.text.slice(0, 200));
    let lastConfirm = '';
    const conf = await waitFor(async () => {
      const now = await http(B.base, 'GET', '/api/federation/own-compare?project=' + encodeURIComponent(pidB), undefined, SCREEN);
      if (now.json && now.json.code && now.json.code !== cmp.code) { lastConfirm = 'B now shows ' + now.json.code + ', not ' + cmp.code; return null; }
      const x = await http(B.base, 'POST', '/api/federation/own-confirm', { project: pidB, code: cmp.code }, SCREEN);
      lastConfirm = x.status + ' ' + x.text.slice(0, 200);
      return x.status === 200 && x.json && x.json.confirmed === true ? x : null;
    }, 30000, 1000);
    chk(!!conf, 'step 6b: B confirms the codes match', lastConfirm);
    const letIn = await waitFor(async () => {
      if (!EXPECT_PLAIN) return /This shared room is sealed: only the computers in it can read its messages\./.test(await roomText(B, pidB));
      const x = await http(B.base, 'GET', '/api/federation/own-compare?project=' + encodeURIComponent(pidB), undefined, SCREEN);
      return x.status === 200 && x.json && x.json.pending === false;
    }, 30000, 500);
    chk(!!letIn, EXPECT_PLAIN ? 'step 6b: B is no longer waiting to be let in (it was, above)' : 'step 6b: B took the room\'s key: its room says the room is sealed');
    if (EXPECT_PLAIN) chk(/This computer was let into this shared project/.test(await roomText(B, pidB)), 'step 6b: B\'s room says it was let in');
    const heldArrived = await waitFor(() => hasExternal(A, pidA, heldText), DELIVERY_MS);
    chk(!!heldArrived, 'step 6b: the post B held while waiting arrives on A after the let-in');
    chk(!fedproofReadLog(A.typed).includes(heldText), 'step 6b: B\'s held post was NOT typed into A\'s agent pane');
    TYPED_WATCH.push({ board: A, text: heldText, expect: false });
  }
  // After the let-in B holds the key: a post from A now arrives.
  const sa2 = await postUntilSent(A, pidA, 'from-A2-' + RUN);
  const a2Text = sa2.text;
  const gotA2 = a2Text && await waitFor(() => hasExternal(B, pidB, a2Text), DELIVERY_MS);
  chk(!!gotA2, 'step 6: after the let-in, A\'s post arrives on B as an external row');
  const sb = await postUntilSent(B, pidB, 'from-B-' + RUN);
  const bText = sb.text;
  chk(!!bText && sb.r.json && sb.r.json.delivery && sb.r.json.delivery.state !== 'could_not', 'step 6: B posts into the room (placed, and no stayed-on-this-computer or held note after it)',
    'attempts ' + sb.tried.length + ', ' + sb.r.text.slice(0, 160));
  const gotB = bText && await waitFor(() => hasExternal(A, pidA, bText), DELIVERY_MS);
  chk(!!gotB, 'step 6: B\'s post arrives on A as an external row');
  // 6w. What D recorded. Every line, and every base64 or base64url run in it decoded (twice, for a payload inside a
  // frame), is searched for each posted text; a split word is caught by also searching for its two halves.
  await sleep(3000);
  const rawD = fedproofReadLog(listenLog);
  const decoded = [rawD];
  let frontier = [rawD];
  for (let round = 0; round < 2; round++) {
    const next = [];
    for (const t of frontier) for (const m of t.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) || []) {
      for (const enc of ['base64', 'base64url']) { try { const d = Buffer.from(m, enc).toString('utf8'); if (/[ -~]{6,}/.test(d)) next.push(d); } catch { /* not that */ } }
    }
    decoded.push(...next); frontier = next;
  }
  const hay = decoded.join('\n');
  const words = [aText, heldText, a2Text, bText].filter(Boolean);
  const found = words.filter((w) => hay.includes(w) || hay.includes(w.slice(0, Math.ceil(w.length / 2))) || hay.includes(w.slice(Math.floor(w.length / 2))));
  // Post envelopes only ({v, epoch, nonce, ct}, no "t"): a key frame (key-own-share and the like) carries ct too.
  const sealedSeen = rawD.split('\n').filter((l) => {
    try { const o = JSON.parse(l); return o.event === 'message' && o.data && typeof o.data.ct === 'string' && o.data.t === undefined; } catch { return false; }
  }).length;
  info('step 6w: D recorded ' + rawD.length + ' bytes, ' + rawD.split('\n').length + ' lines; sealed envelopes seen ' + sealedSeen);
  if (EXPECT_PLAIN) {
    chk(found.length === words.length, 'step 6w CONTROL (unsealed room): the listener finds every posted text, so it can see one', found.length + '/' + words.length);
  } else {
    chk(found.length === 0, 'step 6w: the listener finds NONE of the posted texts, plain, base64 or split', found.length + ' found: ' + found.join(', '));
    chk(sealedSeen >= words.length, 'step 6w control: the listener did receive the posts, as sealed post envelopes (key frames not counted)', sealedSeen + ' for ' + words.length + ' posts');
  }
  // D's listener leaves now, so the seat counts below (step 6 and 7a) count only A and B.
  try { listener.kill('SIGTERM'); } catch { /* gone */ }
  await waitFor(() => listener.exitCode !== null || listener.signalCode !== null, 15000, 250);
  // Read off the relay log's authenticated/disconnected pairs. The "disconnected" half is
  // proven parseable by the live control at the end of 7a (C's seat must leave).
  const still = relayMembers().filter((s) => s.room === seats.room);
  chk(still.length >= 2 && new Set(still.map((s) => s.member)).size >= 2, 'step 6: after both posts, the relay log shows no disconnect of either seat',
    still.map((s) => s.member).join(', '));
  // Inbound is a stored row, never typed into a pane. The instrument must be able to see
  // a typed line at all, on BOTH boards: each board's OWN local post is typed into its agent.
  chk(!!aText && fedproofReadLog(A.typed).includes(aText), 'step 6 control: A\'s typed.log records what Kosmos types (A\'s own post reached A\'s agent)');
  chk(!!bText && fedproofReadLog(B.typed).includes(bText), 'step 6 control: B\'s typed.log records what Kosmos types (B\'s own post reached B\'s agent)');
  chk(!fedproofReadLog(B.typed).includes(aText), 'step 6: A\'s federated post was NOT typed into B\'s agent pane (inbound is a stored row)');
  chk(!fedproofReadLog(A.typed).includes(bText), 'step 6: B\'s federated post was NOT typed into A\'s agent pane');
  TYPED_WATCH.push({ board: A, text: aText, expect: true }, { board: B, text: bText, expect: true },
    { board: B, text: aText, expect: false }, { board: A, text: bText, expect: false });

  // 7c. the harness's own detector reports absence for a string never posted.
  const never = 'never-posted-' + RUN;
  const falsePos = await waitFor(() => hasExternal(B, pidB, never), 2000);
  chk(!falsePos, 'step 7c: negative control, the detector reports FAIL for a string that was never posted');

  // 7a. a DIFFERENT account cannot use A's own code to reach A's room.
  const C = await startBoard('C');
  const emailC = 'fedproof-other-' + RUN + '@example.com';
  const cOk = (await webSignup(emailC)) && (await boardSignin(C, emailC, 'fedother-c-' + RUN));
  chk(cOk && remoteJson(C).standing === 'good' && fedproofStateFile(C, 'mac_id'), 'step 7a: board C signs in on a DIFFERENT Kosmos+ account (standing good)');
  r = await http(C.base, 'POST', '/api/federation/verify', { code: own }, SCREEN);
  const cVerify = r.status;
  const cReason = r.json && r.json.reason ? String(r.json.reason) : null;   // review 1: WHICH refusal, not just a 4xx
  let pidC = null;
  let cJoin = null;
  if (r.status === 200) {
    r = await http(C.base, 'POST', '/api/federation/join', { edge_id: 'own:' + ref, agents: [] }, SCREEN);
    cJoin = r.status;
    pidC = r.status === 200 && r.json ? r.json.id : null;
  }
  info('C verify ' + cVerify + ', join ' + (pidC ? 'made project ' + pidC : 'refused'));
  // Since #4699 a board refuses another account's own code. Review 1: verify answers 409 for several unrelated reasons
  // (among them unchecked: no computer domain or not yet allowed; old-code; no-remote; already_joined), and 'unchecked' is exactly what main's
  // IP-addressed harness got, so only reason 'other-account' shows the account check itself refusing.
  // Review 2: asserted HERE, on every path. Inside the refusal branch only, a build that ACCEPTED the code would skip
  // it and pass on the relay checks below.
  chk(cVerify === 409 && cReason === 'other-account', 'step 7a: C is REFUSED A\'s own code BECAUSE it is another account (verify 409, reason other-account)',
    'verify ' + cVerify + ' reason ' + cReason + ', join ' + cJoin);
  // Should a build accept it anyway, the SAFETY property (nothing crosses accounts) is still checked on the relay
  // (C's seat must sit in its own account's room, never A's), as extra evidence beside the failure above.
  if (pidC) console.log('NOTE  a different account\'s computer ACCEPTED the own code (verify ' + cVerify + ', join 200): it gets a project that can never connect, and no refusal says why');
  if (pidC) {
    // C joined locally; its seat must be in ITS account's room, never A's.
    const cSeat = await waitFor(() => relayMembers().find((s) => s.room !== seats.room && !seats.members.includes(s.member)), 45000, 500);
    const cInARoom = relayMembers().filter((s) => s.room === seats.room);
    chk(cInARoom.length === 2, 'step 7a: A\'s room still holds exactly the two same-account seats (C is not in it)', cInARoom.map((s) => s.member).join(', '));
    // Without this the absence below could be C simply having no seat; with it, C is seated,
    // in its own account's room.
    chk(!!cSeat && cSeat.member.split(':')[0] !== parts[0][0], 'step 7a: C holds a seat, in a DIFFERENT room, as a DIFFERENT account', cSeat ? 'room ' + cSeat.room.slice(0, 12) + '... member ' + cSeat.member : 'no seat seen');
    const sc = await postUntilSent(C, pidC, 'from-C-' + RUN);
    const cText = sc.text;
    chk(!!cText && sc.r.json && sc.r.json.delivery && sc.r.json.delivery.state !== 'could_not', 'step 7a: C posts into its room (placed, and no stayed-on-this-computer note after it)',
      'attempts ' + sc.tried.length + ', ' + sc.r.text.slice(0, 160));
    const aText2 = 'from-A-again-' + RUN;
    r = await post(A, pidA, aText2);
    chk(r.status === 200, 'step 7a: A posts a second time', r.status + ' ' + r.text.slice(0, 120));
    TYPED_WATCH.push({ board: B, text: aText2, expect: false });
    const cTexts = sc.tried;   // every C attempt, not only the one that went
    const leak = await waitFor(async () => {
      for (const t of cTexts) if ((await hasExternal(A, pidA, t)) || (await hasExternal(B, pidB, t))) return true;
      return hasExternal(C, pidC, aText2);
    }, ABSENCE_MS);
    chk(!leak, 'step 7a: nothing crosses between C and A/B (watched ' + ABSENCE_MS / 1000 + ' s)');
    // The absence is only evidence if each room the watch read was readable at its end: an
    // unreadable room reads as '' and can hold no leaked row.
    chk((await roomText(A, pidA)).includes(aText2) && (await roomText(B, pidB)).includes(bText) && !!cText && (await roomText(C, pidC)).includes(cText),
      'step 7a control: A\'s, B\'s and C\'s rooms were readable at the end of that watch (each holds its own post)');
    // The watch was live: A's second post DID reach B in the same window.
    chk(await hasExternal(B, pidB, aText2), 'step 7a control: in that window A\'s second post did reach B');
    const cNotes = (await roomText(C, pidC)).split('\n').filter((l) => l.includes('[kosmos]'));
    info('what C\'s room tells its person: ' + (cNotes.length ? cNotes.map((l) => l.trim()).join(' | ') : '(no Kosmos note)'));
    // Control for the relay-log parser's "disconnected" half: stop board C (its exact pid and
    // descendants) and C's member must LEAVE the live list, while A's and B's stay. Without
    // this, the "no disconnect" checks could not fail if the relay's wording changed.
    if (cSeat) {
      await stopTree(C.proc);
      const gone = await waitFor(() => !relayMembers().some((s) => s.member === cSeat.member && s.room === cSeat.room), LEAVE_MS, 300);
      chk(!!gone, 'step 7a control: board C stopped, and its seat LEAVES the relay\'s member list (the parser sees a disconnect)',
        'live: ' + relayMembers().map((s) => s.member).join(', '));
      const kept = relayMembers().filter((s) => s.room === seats.room).map((s) => s.member);
      chk(seats.members.every((m) => kept.includes(m)), 'step 7a: A\'s and B\'s seats are still held after C\'s left (a disconnect of theirs would show)', kept.join(', '));
    }
  } else {
    // The parser's "disconnected" half still has its step 2 fixture control.
    console.log('NOTE  C never held a seat, so the relay-log parser\'s "disconnected" half had only its step 2 fixture control this run');
  }

  // 7b. relay down: a post is not delivered, and A does not claim it was.
  await stopTree(REL.proc);
  const down = await waitFor(() => !alive(REL.proc.child.pid), 5000, 100);
  chk(!!down, 'step 7b: relay stopped');
  // Post until A answers a post with the not-connected note (its seat has seen the relay go).
  // The note must follow THAT post in A's room, and the count of such notes must rise.
  const bReadable = (await roomText(B, pidB)).includes(bText);
  const dTried = [];
  let dText = null;
  let dResp = null;
  const noteCount = async () => (await roomText(A, pidA)).split('\n').filter((l) => NOT_CONNECTED.test(l)).length;
  const notesBefore = await noteCount();
  await waitFor(async () => {
    const t = 'while-relay-down-' + RUN + '-' + crypto.randomBytes(3).toString('hex');
    const pr = await post(A, pidA, t);
    dTried.push(t);
    const after = await linesAfter(A, pidA, t);
    if (NOT_CONNECTED.test(fedproofNextLine(after))) { dText = t; dResp = pr; return true; }
    return false;
  }, SEND_MS, 500);
  const notesAfter = await noteCount();
  chk(!!dText && dResp.status === 200 && dResp.json && dResp.json.delivery && dResp.json.delivery.state !== 'could_not',
    'step 7b: A\'s post while the relay is down is placed locally (response 200, not could_not)',
    dResp ? dResp.status + ' ' + dResp.text.slice(0, 160) : 'no post was answered with a not-connected note');
  if (dTried.length > 1) console.log('NOTE  ' + (dTried.length - 1) + ' post(s) after the relay stopped got no note (the seat had not yet seen it go); they are watched below too');
  const aAfter = dText ? await linesAfter(A, pidA, dText) : null;
  const aNext = fedproofNextLine(aAfter);
  chk(!!dText && NOT_CONNECTED.test(aNext) && notesAfter > notesBefore,
    'step 7b: A says THAT post stayed on this computer, not connected (the note is the very next row after it, count ' + notesBefore + ' -> ' + notesAfter + ')',
    (aNext || 'no such note').trim().slice(0, 160));
  // Control for that tie: the row right after an EARLIER post (A's second post in 7a, or its
  // first in step 6) is not a not-connected note, so "the next row" does not pass for any post.
  const earlier = TYPED_WATCH.find((w) => w.board === A && w.expect && w.text);
  const earlierAfter = earlier ? await linesAfter(A, pidA, earlier.text) : null;
  const earlierNext = fedproofNextLine(earlierAfter);
  chk(!!earlierAfter && !NOT_CONNECTED.test(earlierNext), 'step 7b control: the row after A\'s step 6 post is NOT a not-connected note (the tie discriminates)',
    (earlierNext || '(end of room)').trim().slice(0, 120));
  const delivered = await waitFor(async () => { for (const t of dTried) if (await hasExternal(B, pidB, t)) return true; return false; }, ABSENCE_MS);
  chk(!delivered, 'step 7b: with the relay down, none of A\'s posts arrives on B (watched ' + ABSENCE_MS / 1000 + ' s)');
  // B's room was readable across that window (before: checked when the posts began; after: now).
  chk(bReadable && (await roomText(B, pidB)).includes(bText), 'step 7b control: B\'s room was readable at the start and end of that watch (it holds B\'s own post)');

  // End of run: a delayed typing path would put a federated text into a pane late.
  for (const w of TYPED_WATCH) {
    if (!w.text) continue;
    const has = fedproofReadLog(w.board.typed).includes(w.text);
    chk(has === w.expect, 'end: ' + w.board.letter + '\'s typed.log ' + (w.expect ? 'still holds its own post (control)' : 'still does NOT hold the federated ' + w.text.split('-' + RUN)[0]));
  }
}

(async () => {
  const dog = setTimeout(() => { console.log('FAIL  watchdog: the run took over ' + WATCHDOG_MS / 1000 + ' s'); results.push({ ok: false }); halted = true; fedproofFinish(1); }, WATCHDOG_MS);
  let crashed = null;
  try { await main(); } catch (err) { crashed = err; }
  clearTimeout(dog);
  if (stopping) return;   // the watchdog or a signal is already finishing the run
  if (crashed) chk(false, 'harness stopped early: ' + (crashed && crashed.message ? crashed.message.split('\n')[0] : crashed));
  const failed = results.filter((x) => !x.ok).length;
  if (failed || crashed) {
    if (crashed && crashed.message && crashed.message.includes('\n')) console.log(crashed.message);
    for (const e of started) { console.log('---- tail of ' + e.name + ' ----'); console.log(stripAnsi(fedproofReadLog(e.log)).split('\n').slice(-25).join('\n')); }
  }
  await fedproofFinish(failed ? 1 : 0);
})();
let finishing = false;
async function fedproofFinish(code) {
  if (finishing) return;
  finishing = true;
  stopping = true;
  await fedproofCleanup();
  const failed = results.filter((x) => !x.ok).length;
  console.log('VERDICT ' + (code === 0 && !failed ? 'PASS' : 'FAIL') + '  (' + (results.length - failed) + '/' + results.length + ' checks, '
    + Math.round((Date.now() - T0) / 1000) + ' s)');
  process.exit(code === 0 && !failed ? 0 : 1);
}
// A closed terminal (SIGHUP) makes stdout writes fail; that must not feed the error handler below.
for (const st of [process.stdout, process.stderr]) st.on('error', () => { /* terminal gone */ });
// Anything thrown outside main's own try (an event handler, a stray rejection) still tears down.
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, (err) => {
  console.log('FAIL  harness error (' + ev + '): ' + (err && err.message ? err.message : err));
  results.push({ ok: false }); halted = true; fedproofFinish(1);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) process.on(sig, () => { if (!halted) console.log('interrupted (' + sig + ')'); results.push({ ok: false }); halted = true; fedproofFinish(1); });
