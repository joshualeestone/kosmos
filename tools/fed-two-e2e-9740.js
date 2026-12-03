#!/usr/bin/env node
'use strict';
/**
 * kosmos#9740 (item 2): END-TO-END PROOF that two Kosmos boards on this Mac, signed in to
 * TWO DIFFERENT Kosmos+ accounts, share a project by an owner's invite through a LOCAL debug
 * coordinator and relay (never production): invite, verify and join, posts both ways, remove,
 * withdraw. It replaces the 10-03 hand run on two Macs (#3311 stage 1) with a one-Mac script,
 * itself run by hand. Made from tools/fed-own-e2e.js (#4693, one account's two computers); the
 * helpers both share are kept identical by tools.fedproof-helpers-in-sync-6287.test.js. The live
 * run (#9740 item 3, #3311 stage 2) is not this file: it waits for real test accounts (#9752).
 *
 * USAGE
 *   1. Build the three debug binaries from kosmos-relay origin/main. The coordinator must give an
 *      invite its invite_id and list removed edges to the owner, and both the coordinator and the
 *      tunnel must carry the withdraw route; a build without it fails step 9 with reason unsupported:
 *        cd <kosmos-relay> && CARGO_TARGET_DIR=<dir> cargo build --locked \
 *          --bin kosmos-coordinator --bin kosmos-relay --bin kosmos-tunnel
 *      Name all THREE binaries. With a single `--bin kosmos-coordinator`, the --bin filter applies to the whole
 *      command: only the coordinator binary is rebuilt, and an old kosmos-relay and kosmos-tunnel left in the
 *      target dir from an earlier build are run without anyone seeing it (found 2026-10-11)
 *   2. From this repo's root:
 *        FEDPROOF_BIN_DIR=<dir>/debug node tools/fed-two-e2e-9740.js
 *      FEDPROOF_BIN_DIR defaults to /Volumes/BigLobsterStorage/targets/renet-4693/debug,
 *      which is an external SSD on ONE Mac (agent1's). On any other machine set it. That build
 *      (2026-10-15) meets the requirements above: this proof passed on it on 2026-12-02. With
 *      another build, a red at step 5 (no invite_id) or step 9 (reason unsupported) means the
 *      build is too old before it means a product bug.
 *      FEDPROOF_KEEP=1 keeps the sandbox (logs, data roots) and prints its path.
 *      FEDPROOF_WATCHDOG_MS (default 20 min, the sum of the bounded waits below plus
 *      margin), FEDPROOF_DELIVERY_MS (30 s) and FEDPROOF_ABSENCE_MS (12 s) tune the waits.
 *
 * WHAT IT DOES (every file under ONE mktemp sandbox, every port a free high port,
 * checked free before use; the live board and 16180-16199 are never touched)
 *   1. Starts the coordinator (KOSMOS_DEV_MODE=1: codes to stdout, REQUIRE_SECOND=0,
 *      FEDERATION_LIVE=1, KOSMOS_DOMAIN=fedproof.localhost) and waits on GET /v1/meta.
 *      Everything reaches it as http://login.fedproof.localhost:<port>, never by IP. That is only
 *      for parity with fed-own-e2e.js, whose own codes need the computer domain (#4699); this
 *      harness makes no own code.
 *      The coordinator and relay get an ALLOWLISTED environment (PATH, TMPDIR, a sandboxed HOME,
 *      and only the KOSMOS_* keys set here), never this shell's, which may carry real keys.
 *   2. Cuts dev relay certs and starts the relay, pinned to the coordinator pubkey
 *      /v1/meta reports (the same key every Mac state dir pins at setup). Controls: the relay-log
 *      parser on a fixture keeps a seated member and drops a disconnected one, and each service got
 *      an allowlisted env with a sandboxed HOME.
 *   3. Starts boards A (the owner) and B (the outsider) from this checkout, each with its own
 *      data root, workers, projects, launch dir, HOME, tunnel state and a fake tmux that logs
 *      what Kosmos types into the agent (typed.log). Controls: the pane recorder logs every typing
 *      verb, and the env allowlist check flags a board's env (which is not service-shaped).
 *   4. Two Kosmos+ accounts, each made through the coordinator's web sign-up (/v1/signup, with
 *      the terms version read off the served /signup page, #4454); A signs in to one and B to the
 *      other through the board's Plus wizard routes, reading each dev code off the coordinator's
 *      stdout. Distinct mac_id, standing good (joining from outside needs Kosmos+, fed-plus-gate).
 *   5. A makes a project with its agent and invites a person from outside: a code carrying its
 *      sealing half, and A's Members list shows the invite pending.
 *   6. B is refused a code one character off (the control), then verifies the real code, sees
 *      the project's name and joins. A's Members list shows B joined, by B's edge.
 *   7. One relay room with two seats of two DIFFERENT accounts. A posts and the post arrives on B
 *      as an external row; B posts and it arrives on A. Neither is typed into the other board's
 *      pane (typed.log), while each board's own post is (the positive control); the detector
 *      reports FAIL for a string never posted.
 *   8. A removes B: the Members list shows removed; B posts at once, A posts once A's room key has
 *      rotated (#9765), and neither crosses (watched, each post shown to have left, the relay running
 *      and both seated, both rooms readable); the spent code is refused. #5404 (B is not
 *      told its post was refused) is a known gap and not asserted.
 *   9. A makes a second invite and withdraws it: the Members list shows withdrawn, and the code
 *      is refused as not found.
 *  10. The typed.logs are read again, then PASS/FAIL per step, a verdict, exit 1 on any FAIL.
 *      Every process it started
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
/* The coordinator is reached by a NAME, not 127.0.0.1, only for parity with fed-own-e2e.js (#4693), whose own
   codes a board refuses without a computer domain (#4699); this harness makes no own code. `.localhost` names resolve to
   this machine (RFC 6761), so login.<FEDPROOF_DOMAIN> gives the domain FEDPROOF_DOMAIN, and the
   coordinator's KOSMOS_DOMAIN is set to it so the computers it names are trusted under it. */
const FEDPROOF_DOMAIN = 'fedproof.localhost';
const FEDPROOF_COORD_HOST = 'login.' + FEDPROOF_DOMAIN;
const KEEP = process.env.FEDPROOF_KEEP === '1';
const DELIVERY_MS = Number(process.env.FEDPROOF_DELIVERY_MS) || 30000;   // how long a delivery may take
const ABSENCE_MS = Number(process.env.FEDPROOF_ABSENCE_MS) || 12000;     // how long an absence is watched
const SEND_MS = 30000;                                                      // how long a post may keep "staying local"
// The bounded waits, worst case: coordinator 60 + relay 30 + 2 boards x 60 + 4 codes x 20 + 2 Members
// polls x 30 + seats 90 + 2 sends x 30 + 2 deliveries x 30 + the rotation 30 + an absence 12 + the
// detector 2 = ~604 s, before HTTP timeouts and the sign-in retry's settle. 20 min covers it with margin.
const WATCHDOG_MS = Number(process.env.FEDPROOF_WATCHDOG_MS) || 20 * 60 * 1000;
const RUN = crypto.randomBytes(3).toString('hex');
const T0 = Date.now();

const results = [];
let halted = false;   // a signal or the watchdog is tearing the run down: main's late checks are not reported
// kosmos#6287: the helpers and module state named in tools.fedproof-helpers-in-sync-6287.test.js are kept identical in
// tools/fed-own-e2e.js and each harness copied from it (whole-line // comments may differ). A fix to one is made to all, or that test fails.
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
const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fedtwo-9740-')));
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
  r = await http(REL.coordinator, 'POST', '/v1/signup/verify', { email, code, device_id: 'fedproof-web-' + email.split('@')[0], device_name: 'fedproof browser', accepted_terms: terms });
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
    // #4253: two boards per run, each a fresh install id; never phone home, report, or post to the community.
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
/* The room lines AFTER the (last) line carrying `text`, or null if `text` is not there. */
async function linesAfter(b, id, text) {
  const lines = (await roomText(b, id)).split('\n');
  let at = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].includes(text)) at = i;
  return at < 0 ? null : lines.slice(at + 1);
}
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
  console.log('#9740 two-account room proof, run ' + RUN + ', sandbox ' + SANDBOX);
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
  // below (seats up in step 7, A still seated in step 8) could not tell anything apart.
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

  // 4. TWO Kosmos+ accounts, each made the way a person makes one (the web sign-up, terms accepted), and each board
  // signs in to its own through the board's Plus wizard routes. A is the owner, B the outsider.
  const emailA = 'fedproof-owner-' + RUN + '@example.com';
  const emailB = 'fedproof-guest-' + RUN + '@example.com';
  chk(await webSignup(emailA), 'step 4: the owner\'s Kosmos+ account is created through the web sign-up');
  chk(await webSignup(emailB), 'step 4: the outsider\'s Kosmos+ account is created through the web sign-up');
  chk(await boardSignin(A, emailA, 'fedtwo-a-' + RUN), 'step 4: A signs in to the owner\'s account');
  chk(await boardSignin(B, emailB, 'fedtwo-b-' + RUN), 'step 4: B signs in to the outsider\'s account');
  const macA = fedproofStateFile(A, 'mac_id');
  const macB = fedproofStateFile(B, 'mac_id');
  chk(macA && macB && macA !== macB, 'step 4: both enrolled with distinct mac_id', (macA || '-') + ' / ' + (macB || '-'));
  chk(remoteJson(A).standing === 'good' && remoteJson(B).standing === 'good', 'step 4: both hold standing good (Kosmos+, which joining from outside needs)',
    remoteJson(A).standing + ' / ' + remoteJson(B).standing);

  // 5. A makes a project with its agent and invites a person from outside. The Members list shows the code as pending.
  const name = 'Shared ' + RUN;
  let r = await http(A.base, 'POST', '/api/projects', { name });
  const pidA = r.json && r.json.project && r.json.project.id;
  chk(!!pidA, 'step 5: A creates the project', r.status + ' ' + (pidA || r.text.slice(0, 200)));
  if (!pidA) throw new Error('A could not make the project; see board logs');
  r = await http(A.base, 'POST', '/api/project/' + encodeURIComponent(pidA) + '/agent/' + A.agent);
  chk(r.status === 200, 'step 5: A adds its agent to the project', r.status + ' ' + r.text.slice(0, 160));
  const members = async () => {
    const m = await http(A.base, 'GET', '/api/federation/members?project=' + encodeURIComponent(pidA), undefined, SCREEN);
    return m.status === 200 && m.json && Array.isArray(m.json.invites) ? m.json : null;
  };
  const rowOf = async (id) => { const m = await members(); return m ? m.invites.find((x) => x.invite_id === id) || null : null; };
  r = await http(A.base, 'POST', '/api/federation/invite', { project: pidA, invited_kind: 'person', label: 'Guest ' + RUN }, SCREEN);
  const code = r.json && r.json.code;
  const inviteId = r.json && r.json.invite_id;
  chk(r.status === 200 && typeof code === 'string' && typeof inviteId === 'string', 'step 5: A invites a person from outside (a code and an invite id)',
    r.status + ' ' + (code ? code.slice(0, 8) + '...' : r.text.slice(0, 200)));
  if (!code) throw new Error('A could not make an invite; see board logs');
  chk(code.lastIndexOf('.') > 0 && code.lastIndexOf('.') < code.length - 1, 'step 5: the code carries a sealing half after its last dot');
  let row = await rowOf(inviteId);
  chk(!!row && row.state === 'pending', 'step 5: A\'s Members list shows the invite as pending', JSON.stringify(row));

  // 6. B enters the code, sees the project's name, and joins. A's Members list then shows B as joined.
  // Control first: a code that differs from the real one is refused, so the verify below can say no.
  // Character 4 must be in the coordinator's half (before the last dot): the board keeps the sealing half and sends
  // only the first half to the coordinator, so a change after the dot would not be a different code to it.
  if (code.lastIndexOf('.') <= 5) throw new Error('the code\'s coordinator half is too short for the one-character control: ' + code.slice(0, 12));
  const bad = code.slice(0, 4) + (code[4] === 'a' ? 'b' : 'a') + code.slice(5);
  r = await http(B.base, 'POST', '/api/federation/verify', { code: bad }, SCREEN);
  chk(r.status === 409 && r.json && r.json.reason === 'not-found', 'step 6 control: B is refused a code one character off, as not found (verify 409)', r.status + ' ' + r.text.slice(0, 160));
  r = await http(B.base, 'POST', '/api/federation/verify', { code }, SCREEN);
  const snap = r.status === 200 && r.json ? r.json : null;
  chk(!!snap && typeof snap.edge_id === 'string' && snap.project_name === name, 'step 6: B verifies the code and sees the project\'s name',
    r.status + ' ' + r.text.slice(0, 200));
  if (!snap) throw new Error('B could not verify the code; see board logs');
  r = await http(B.base, 'POST', '/api/federation/join', { edge_id: snap.edge_id, agents: [] }, SCREEN);
  const pidB = r.json && r.json.id;
  chk(r.status === 200 && !!pidB, 'step 6: B joins the project', r.status + ' ' + (pidB || r.text.slice(0, 200)));
  if (!pidB) throw new Error('B could not join; see board logs');
  r = await http(B.base, 'POST', '/api/project/' + encodeURIComponent(pidB) + '/agent/' + B.agent);
  chk(r.status === 200, 'step 6: B adds its agent to the joined project', r.status + ' ' + r.text.slice(0, 160));
  row = await waitFor(async () => { const x = await rowOf(inviteId); return x && x.state === 'joined' ? x : null; }, 30000, 1000);
  chk(!!row && row.edge_id === snap.edge_id, 'step 6: A\'s Members list shows B as joined, by the edge B joined on', JSON.stringify(row || await rowOf(inviteId)));

  // 7. Seats, then posts both ways.
  const seats = await waitFor(() => {
    const byRoom = new Map();
    for (const s of relayMembers()) byRoom.set(s.room, (byRoom.get(s.room) || new Set()).add(s.member));
    for (const [room, set] of byRoom) if (set.size >= 2) return { room, members: [...set] };
    return null;
  }, 90000, 500);
  chk(!!seats, 'step 7: two seats up in ONE relay room', seats ? 'room ' + seats.room.slice(0, 12) + '... members ' + seats.members.join(', ') : 'live: ' + JSON.stringify(relayMembers()));
  if (!seats) throw new Error('the seats never came up; see board logs');
  // A relay member is <account>:<mac_id> for the owner's computer and a bare <account> for a guest (kosmos-relay).
  const accts = seats.members.map((m) => m.split(':')[0]);
  const seatA = seats.members.find((m) => m.endsWith(':' + macA)) || null;
  chk(new Set(accts).size === 2, 'step 7: the two seats belong to two DIFFERENT accounts', accts.join(' / '));
  chk(!!seatA && seats.members.some((m) => m !== seatA && !m.includes(':')), 'step 7: A holds the owner\'s seat (its own mac_id) and B a guest seat (account only)', seats.members.join(', '));
  const sa = await postUntilSent(A, pidA, 'from-A-' + RUN);
  const aText = sa.text;
  chk(!!aText && sa.r.json && sa.r.json.delivery && sa.r.json.delivery.state !== 'could_not', 'step 7: A posts into the room (placed, and no stayed or held note after it)',
    'attempts ' + sa.tried.length + ', ' + sa.r.text.slice(0, 160));
  chk(!!aText && !!(await waitFor(() => hasExternal(B, pidB, aText), DELIVERY_MS)), 'step 7: A\'s post arrives on B as an external row');
  const sb = await postUntilSent(B, pidB, 'from-B-' + RUN);
  const bText = sb.text;
  chk(!!bText && sb.r.json && sb.r.json.delivery && sb.r.json.delivery.state !== 'could_not', 'step 7: B posts into the room (placed, and no stayed or held note after it)',
    'attempts ' + sb.tried.length + ', ' + sb.r.text.slice(0, 160));
  chk(!!bText && !!(await waitFor(() => hasExternal(A, pidA, bText), DELIVERY_MS)), 'step 7: B\'s post arrives on A as an external row');
  chk(!!aText && fedproofReadLog(A.typed).includes(aText), 'step 7 control: A\'s typed.log records what Kosmos types (A\'s own post reached A\'s agent)');
  chk(!!bText && fedproofReadLog(B.typed).includes(bText), 'step 7 control: B\'s typed.log records what Kosmos types (B\'s own post reached B\'s agent)');
  chk(!!aText && !fedproofReadLog(B.typed).includes(aText), 'step 7: A\'s post was NOT typed into B\'s agent pane (an outsider\'s room is read, never typed)');
  chk(!!bText && !fedproofReadLog(A.typed).includes(bText), 'step 7: B\'s post was NOT typed into A\'s agent pane');
  TYPED_WATCH.push({ board: A, text: aText, expect: true }, { board: B, text: bText, expect: true },
    { board: B, text: aText, expect: false }, { board: A, text: bText, expect: false });
  // Earlier tries that got a stayed or held note are kept and may be sent later, so each must never be typed across either.
  for (const t of sa.tried) if (t !== aText) TYPED_WATCH.push({ board: B, text: t, expect: false });
  for (const t of sb.tried) if (t !== bText) TYPED_WATCH.push({ board: A, text: t, expect: false });
  const never = 'never-posted-' + RUN;
  chk(!(await waitFor(() => hasExternal(B, pidB, never), 2000)), 'step 7 control: the detector reports FAIL for a string that was never posted');

  // 8. A removes B. From then on nothing crosses either way, and the spent code cannot be used again.
  // The room's key epoch on A (engine/fedseal.js keeps it in fed-seal-rooms.json beside remote.json), read before the
  // remove so its rotation can be seen after.
  const epochA = () => {
    try { const j = JSON.parse(fs.readFileSync(path.join(A.data, 'Kosmos', 'fed-seal-rooms.json'), 'utf8')); const st = j && j.rooms && j.rooms[pidA]; return st && Number.isInteger(st.epoch) ? st.epoch : null; } catch { return null; }
  };
  const epochBefore = epochA();
  chk(epochBefore !== null, 'step 8: A\'s room has a key epoch before the remove (the seal record is readable)', String(epochBefore));
  r = await http(A.base, 'POST', '/api/federation/remove', { project: pidA, edge_id: snap.edge_id }, SCREEN);
  chk(r.status === 200 && r.json && r.json.removed === true, 'step 8: A removes B', r.status + ' ' + r.text.slice(0, 200));
  row = await waitFor(async () => { const x = await rowOf(inviteId); return x && x.state === 'removed' ? x : null; }, 30000, 1000);
  chk(!!row, 'step 8: A\'s Members list shows B as removed (it showed joined, above)', JSON.stringify(row || await rowOf(inviteId)));
  // #5404 (B's side is not told a post after removal was refused) is a known gap, so only delivery is asserted.
  // B posts at once: its posts arriving on A are held until a check made after the remove (holdForCheck, #5191), so
  // this direction does not depend on timing. A posts only once A's room key has rotated: A's own posts have no such
  // hold, so one sent before the rotation can go under the old key (#9765, reasoned, not seen in this harness's runs).
  // This proves the settled state, not that window.
  const bAfter = 'after-remove-B-' + RUN;
  const aAfter = 'after-remove-A-' + RUN;
  const pb = await post(B, pidB, bAfter);
  const rotated = await waitFor(() => { const e = epochA(); return e !== null && epochBefore !== null && e > epochBefore ? e : null; }, 30000, 500);
  chk(!!rotated, 'step 8: A\'s room key rotates after the remove (epoch ' + epochBefore + ' -> ' + (rotated || epochA()) + ')',
    epochBefore === null ? 'no epoch could be read before the remove (see the check above)' : '');
  const pa = await post(A, pidA, aAfter);
  // Each post left its board: a 200 that is not could_not, and no stayed or held note after it (the federation signal;
  // delivery.state is about the board's own agent pane). Without this an absence below could be a post that never left,
  // so a red here means the remove could not be tested this run (for example A's seat no longer connected: "nobody else is
  // in this shared project now"), not that the remove failed; the note it shows says which. B's half depends on today's
  // relay keeping a removed guest's seat until its room ticket lapses (kosmos-relay serve.rs fed_ticket_left): a relay
  // that cut the seat at once would make B's post stay on B here, and this check would then have to change.
  const leftNote = async (b, id, t) => (await linesAfter(b, id, t) || []).find((l) => ANY_STAYED.test(l) || /is held on this computer:/i.test(l)) || null;
  for (const [b, id, t, p] of [[A, pidA, aAfter, pa], [B, pidB, bAfter, pb]]) {
    const note = await leftNote(b, id, t);
    chk(p.status === 200 && p.json && p.json.delivery && p.json.delivery.state !== 'could_not' && !note,
      'step 8: ' + b.letter + '\'s post after the remove left ' + b.letter + ' (no stayed or held note after it)',
      p.status + ' ' + (note || JSON.stringify(p.json && p.json.delivery)).slice(0, 160));
  }
  info('after the remove: B\'s post ' + pb.status + ' ' + JSON.stringify(pb.json && pb.json.delivery && pb.json.delivery.state) + ', A\'s post ' + pa.status + ' '
    + JSON.stringify(pa.json && pa.json.delivery && pa.json.delivery.state) + '; seats in the room now: ' + relayMembers().filter((x) => x.room === seats.room).map((x) => x.member).join(', '));
  let aLeak = false;
  let bLeak = false;
  await waitFor(async () => {
    if (await hasExternal(A, pidA, bAfter)) bLeak = true;
    if (await hasExternal(B, pidB, aAfter)) aLeak = true;
    return aLeak && bLeak;
  }, ABSENCE_MS);
  chk(!bLeak, 'step 8: after the remove, B\'s post does not reach A (watched ' + ABSENCE_MS / 1000 + ' s)');
  chk(!aLeak, 'step 8: after the rotation, A\'s post does not reach B (watched ' + ABSENCE_MS / 1000 + ' s)');
  // So the absence is not a dead relay or a gone receiver: at the end of the watch the relay runs and both A's seat and
  // B's guest seat from step 7 are live in the room (the log parser nets connects and disconnects, so a reconnect in
  // between reads the same). Without B's seat, A's post could not reach B whatever the key did.
  const seatB = seats.members.find((m) => m !== seatA) || null;
  const liveNow = relayMembers().filter((x) => x.room === seats.room).map((x) => x.member);
  chk(alive(REL.proc.child.pid) && liveNow.includes(seatA) && !!seatB && liveNow.includes(seatB),
    'step 8 control: at the end of that watch the relay runs and both A and B hold live seats in the room', relayMembers().map((x) => x.room.slice(0, 8) + ' ' + x.member).join(', '));
  chk((await roomText(A, pidA)).includes(aAfter) && (await roomText(B, pidB)).includes(bAfter),
    'step 8 control: both rooms were readable at the end of that watch (each holds its own post)');
  TYPED_WATCH.push({ board: A, text: bAfter, expect: false }, { board: B, text: aAfter, expect: false });
  // already-used, not double-join: the coordinator checks a spent code before it checks membership (redeem in its
  // db.rs). A coordinator that reordered those would answer double-join and turn this red without a product bug here.
  r = await http(B.base, 'POST', '/api/federation/verify', { code }, SCREEN);
  chk(r.status === 409 && r.json && r.json.reason === 'already-used', 'step 8: the code B used is refused a second time as already used (each code works once)', r.status + ' ' + r.text.slice(0, 160));

  // 9. A withdraws an invite nobody used: its code then works for nobody.
  r = await http(A.base, 'POST', '/api/federation/invite', { project: pidA, invited_kind: 'person', label: 'Withdrawn ' + RUN }, SCREEN);
  const code2 = r.json && r.json.code;
  const inviteId2 = r.json && r.json.invite_id;
  chk(r.status === 200 && typeof code2 === 'string' && typeof inviteId2 === 'string', 'step 9: A makes a second invite', r.status + ' ' + r.text.slice(0, 160));
  if (!code2) throw new Error('A could not make a second invite; see board logs');
  r = await http(A.base, 'POST', '/api/federation/withdraw', { project: pidA, invite_id: inviteId2 }, SCREEN);
  chk(r.status === 200 && r.json && r.json.withdrawn === true, 'step 9: A withdraws it', r.status + ' ' + r.text.slice(0, 200));
  row = await rowOf(inviteId2);
  chk(!!row && row.state === 'withdrawn', 'step 9: A\'s Members list shows it as withdrawn', JSON.stringify(row));
  // The coordinator answers a withdrawn code exactly as an unknown one, and before it checks membership (B is a removed
  // member of this project): a coordinator that reordered those would turn this red without a product bug here.
  r = await http(B.base, 'POST', '/api/federation/verify', { code: code2 }, SCREEN);
  chk(r.status === 409 && r.json && r.json.reason === 'not-found', 'step 9: the withdrawn code is refused as not found (verify 409)', r.status + ' ' + r.text.slice(0, 160));

  // End of run: a delayed typing path would put a federated text into a pane late.
  for (const w of TYPED_WATCH) {
    if (!w.text) continue;
    const has = fedproofReadLog(w.board.typed).includes(w.text);
    const what = w.text.replace('-' + RUN, '');
    chk(has === w.expect, 'end: ' + w.board.letter + '\'s typed.log ' + (w.expect ? 'still holds its own post ' + what + ' (control)' : 'still does NOT hold the federated ' + what));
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
