#!/usr/bin/env node
'use strict';
/**
 * kosmos#7404 DRILL (Splinter 12-08): personal backup on a TEST account on the coordinator's trial list, at no
 * charge; one backup on computer K, then a SECOND computer L signs in as the same account and restores the files with
 * the recovery code. Prints the minutes each part took. Built from tools/companybackup-e2e-8529.js (its sign-in,
 * services and teardown); nothing here is production: every service and board runs under one mktemp sandbox on free
 * high ports, with a fake bucket on loopback and placeholder keys (unless FEDPROOF_REAL_BUCKET=1, below).
 *
 * USAGE
 *   1. Build the three debug binaries from a kosmos-relay that carries pbtrial-7404 (KOSMOS_PERSONAL_BACKUP_ACCOUNTS):
 *        cd <kosmos-relay> && CARGO_TARGET_DIR=<dir> cargo build --locked \
 *          --bin kosmos-coordinator --bin kosmos-relay --bin kosmos-tunnel
 *   2. From this repo's root:
 *        FEDPROOF_BIN_DIR=<dir>/debug FEDPROOF_BUCKET=<kosmos-relay>/tools/dev-backup-bucket.mjs \
 *          node tools/personalbackup-drill-7404.js
 *      FEDPROOF_KEEP=1 keeps the sandbox and prints its path.
 *   3. Real-store mode (kosmos#7404): FEDPROOF_REAL_BUCKET=1 in place of FEDPROOF_BUCKET runs against the TEST bucket
 *      kosmos-backup-drill-test-7404 with the three test-only keys on the secrets map (kosmos-backup-drill-7404-up,
 *      -read, -list). What it uploads stays COMPLIANCE-locked for 30 to 38 days. See REAL below.
 *
 * WHAT IT PROVES
 *   0-2  the fake bucket, a local coordinator (trial list and allowance set, no escrow key in the process) and a relay
 *        come up.
 *   4-5  the test account signs in on board K, which offers personal backup at no charge
 *        (KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY=1, no price).
 *   6    the coordinator restarts with that account on its trial list.
 *   7    K previews: Kosmos+ answers complimentary with no plans, the words say no charge, Turn on takes the recovery
 *        code, and personal backup is on.
 *   B1-B2 an agent's chat and a file are on K; ONE backup run (the hourly tick's roots, started by hand) finishes.
 *   R1   a second board L signs in as the same account, is allowed from K, and takes the recovery code.
 *   R2   L lists K's backup.
 *   R3   the restore on L finishes with nothing failed, and the agent's notes are on L with the same bytes.
 * Not proven by the default run: a real bucket or a real upload (the bucket is a fake). FEDPROOF_REAL_BUCKET=1 runs the
 * same steps against the one TEST bucket named in the code, with test-only keys from the secrets map; what it uploads is
 * locked for 30 to 38 days, and FEDPROOF_KEEP=1 then keeps K's backup key, which opens those objects. Windows is not
 * proven either way.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const https = require('node:https');
const dns = require('node:dns');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
// Absolute: the services run with cwd SANDBOX and the boards with cwd REPO, and the orphan
// sweep compares command lines against these exact paths.
// Required (rounds 1, 4, 6, 8): the three binaries must be built from a kosmos-relay carrying pbtrial-7404 for this run, so no default can be
// trusted to hold them. USAGE above says how to build them.
if (!process.env.FEDPROOF_BIN_DIR) { console.error('set FEDPROOF_BIN_DIR to the debug dir holding kosmos-coordinator, kosmos-relay and kosmos-tunnel built from a kosmos-relay carrying pbtrial-7404 (see USAGE at the top of this file)'); process.exit(2); }
const BIN_DIR = path.resolve(process.env.FEDPROOF_BIN_DIR);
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
/* kosmos#7404 real-store mode (Ice Cream Kitty, Splinter 12-08 12:49): FEDPROOF_REAL_BUCKET=1 runs the same drill against
   the TEST bucket kosmos-backup-drill-test-7404 (AWS us-east-2, Object Lock COMPLIANCE, made-up data only, remove by
   2027-01-16), with no fake bucket and no https front: the coordinator gets no KOSMOS_BACKUP_ENDPOINT, so it presigns to
   https://<bucket>.s3.<region>.amazonaws.com/, and board L restores over that real https with no rewrite. Its three
   test-only keys come from the secrets map by PATH (upload: PutObject and PutObjectRetention; read: GetObject; list:
   ListBucket), each read here from its file and never printed or put on a command line. Every object it uploads stays
   COMPLIANCE-locked for 30 to 38 days (backup.rs retain_until_at): nobody can delete it before then. */
const REAL = process.env.FEDPROOF_REAL_BUCKET === '1';
const REAL_BUCKET = 'kosmos-backup-drill-test-7404';
const REAL_REGION = 'us-east-2';
function realKeys(target) {
  // Review 6: read through the secrets map's value accessor, one variable at a time (the documented way for an env-shaped
  // credential), never by parsing the file here. stdout is a pipe, so the accessor's terminal refusal does not apply.
  const value = (name) => { try { return execFileSync(path.join(os.homedir(), '.claude', 'scripts', 'secrets-map.sh'), ['value', target, name], { encoding: 'utf8', timeout: SYNC_MS, stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\n$/, ''); } catch { return ''; } };
  const vals = { KOSMOS_BACKUP_BUCKET: value('KOSMOS_BACKUP_BUCKET'), AWS_ACCESS_KEY_ID: value('AWS_ACCESS_KEY_ID'), AWS_SECRET_ACCESS_KEY: value('AWS_SECRET_ACCESS_KEY') };
  if (vals.KOSMOS_BACKUP_BUCKET !== REAL_BUCKET || !vals.AWS_ACCESS_KEY_ID || !vals.AWS_SECRET_ACCESS_KEY) {
    throw new Error(target + ' is not a key for the test bucket ' + REAL_BUCKET + ': refusing');
  }
  SECRETS.push(vals.AWS_SECRET_ACCESS_KEY, vals.AWS_ACCESS_KEY_ID);
  return { id: vals.AWS_ACCESS_KEY_ID, secret: vals.AWS_SECRET_ACCESS_KEY };
}
/* Review 6: text from a service, a child or S3 can carry a presigned AWS URL (X-Amz-Credential names the access key id;
   X-Amz-Signature and a security token are live for minutes). Every such echo goes through this. */
// Review 7: case-insensitive (header dumps are lowercase), the URL-encoded '=' too, the S3 error body's signature fields,
// and, by exact match, every secret this run read (SECRETS below), wherever it appears.
const SECRETS = [];
const redact = (t) => {
  let out = String(t)
    .replace(/(x-amz-[a-z-]+(?:=|%3d|:\s*))[^&\s"'<]*/gi, '$1[redacted]')
    .replace(/<(SignatureProvided|StringToSign|StringToSignBytes|CanonicalRequest|AWSAccessKeyId)>[^<]*</gi, '<$1>[redacted]<')
    .replace(/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, '[key id]');
  for (const v of SECRETS) if (v) out = out.split(v).join('[secret]');
  return out;
};
/* Every object in the test bucket, as [{ key, size }], signed by curl (--aws-sigv4) with the list key on its STDIN, so the
   secret is never in an argument. A truncated listing (over 1000 objects) is refused rather than read as whole. */
function realList(list) {
  const xml = execFileSync('curl', ['-q', '-sS', '--fail-with-body', '--max-time', '60', '--aws-sigv4', 'aws:amz:' + REAL_REGION + ':s3', '-K', '-',
    'https://' + REAL_BUCKET + '.s3.' + REAL_REGION + '.amazonaws.com/?list-type=2'],
  { input: 'user = "' + list.id + ':' + list.secret + '"\n', encoding: 'utf8', timeout: SYNC_MS * 2 });
  if (/<IsTruncated>true<\/IsTruncated>/.test(xml)) throw new Error('the test bucket listing is truncated (over 1000 objects)');
  if (!/<ListBucketResult/.test(xml)) throw new Error('the test bucket did not answer a listing: ' + redact(xml.slice(0, 300)));
  const out = [];
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const k = /<Key>([^<]*)<\/Key>/.exec(m[1]); const s = /<Size>(\d+)<\/Size>/.exec(m[1]);
    if (k) out.push({ key: k[1], size: s ? Number(s[1]) : 0 });
  }
  return out;
}
// The watchdog: the company drill's 19 minutes, kept. A run slower than that goes red on the watchdog, never green.
const WATCHDOG_MS = Number(process.env.FEDPROOF_WATCHDOG_MS) || 19 * 60 * 1000;
const RUN = crypto.randomBytes(3).toString('hex');
// Round 11: a synchronous child (the preflight, dev-cert, org-create) blocks the watchdog's timer, so each has its own.
const SYNC_MS = 30000;
// One table: each step's label prefix and how many checks it makes. EXPECTED_CHECKS and the "never ran" list both come
// from it, so adding a check means changing one number here.
const STEP_CHECKS = { 'step 0': 1, 'step 1': 1, 'step 2': 1, 'step 4': 3, 'step 5': 1, 'step 6': 1, 'step 7': 4,
  'step B1': 1, 'step B2': 2, 'step R1': 2, 'step R2': 1, 'step R3': 2 };
/* One personal backup run with the board's env, as the personal tick runs it (backuptick startPersonal: rootsFor(inputsHere())
   then personalbackup.runJob). Prints one JSON line. */
const PBDRILL_SHIM = [
  "'use strict';",
  "const dns = require('node:dns'); const Module = require('node:module');",
  "const orig = dns.lookup;",
  "dns.lookup = function (host, opts, cb) { if (typeof opts === 'function') { cb = opts; opts = {}; }",
  "  if (String(host).toLowerCase() === 'bucket.pbdrill.test') return opts && opts.all ? process.nextTick(cb, null, [{ address: '127.0.0.1', family: 4 }]) : process.nextTick(cb, null, '127.0.0.1', 4);",
  "  return orig.call(this, host, opts, cb); };",
  "const FROM = process.env.PBDRILL_FROM, TO = process.env.PBDRILL_TO;",
  "const swap = (v) => typeof v === 'string' ? (v.startsWith(FROM + '/') ? TO + v.slice(FROM.length) : v) : Array.isArray(v) ? v.map(swap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v;",
  "const load = Module._load;",
  "Module._load = function (req, parent, isMain) { const out = load.apply(this, arguments);",
  "  try { const f = Module._resolveFilename(req, parent, isMain); if (/[\\/]engine[\\/]remote\\.js$/.test(f) && out && !out.__pbdrill) { const mr = out.macRequest;",
  "    out.macRequest = async (m, route, body) => { const a = await mr(m, route, body); return /\\/v1\\/org\\/backup\\/mine\\/read$/.test(route) ? swap(a) : a; }; out.__pbdrill = true; } } catch { /* not ours */ }",
  "  return out; };",
].join('\n');
const PERSONAL_RUN_ONCE = "(async()=>{const out={ok:false};try{const tick=require('./engine/backuptick');const pb=require('./engine/personalbackup');"
  + "out.may=pb.mayBackUp();const plan=tick.rootsFor(tick.inputsHere());out.roots=plan.roots.map((r)=>r.name);"
  + "const r=await pb.runJob({roots:plan.roots});out.ok=!!(r&&r.ok);out.because=r&&r.because;out.keys=r&&typeof r==='object'?Object.keys(r):null;}"
  + "catch(e){out.because=String(e&&e.stack||e).slice(0,800);}console.log(JSON.stringify(out));process.exit(0);})();";
const EXPECTED_CHECKS = Object.values(STEP_CHECKS).reduce((a, b) => a + b, 0);
const T0 = Date.now();

const results = [];
let halted = false;   // a signal or the watchdog is tearing the run down: main's late checks are not reported
// kosmos#6287: the helpers and module state named in tools.fedproof-helpers-in-sync-6287.test.js are kept identical in
// tools/fed-own-e2e.js and every copy that test lists (family, companybackup, fed-two, this drill; whole-line // comments
// may differ). A fix to one is made to all, or that test fails.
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
const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pbdrill-7404-')));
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
    const p = 28000 + Math.floor(Math.random() * 1000);   // round 12: not fed-own-e2e.js's 27000s, so the two can run at once
    if (taken.has(p)) continue;
    if (await fedproofPortFree(p)) { taken.add(p); return p; }
  }
  throw new Error('no free port in 28000-28999');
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
/* Every process on this machine with its parent, read once (the teardown walks descendants from it). */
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
  // editor, a grep) runs something else and is never matched. Limit: a board (node <repo>/server.js)
  // never names the sandbox, so boards are stopped through the started list and their remembered
  // descendants only; an orphan that does not name the sandbox is not swept here.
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
const BUCKET = { name: 'kosmos-backup-dev', port: 0, base: '' };   // kosmos#8529: the fake bucket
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
    /* kosmos#6887: the tunnel inherits this. Its gate asks for the second sign-in step unless told otherwise, and this
       run's coordinator mints none (KOSMOS_REQUIRE_SECOND 0), so without it a board's gate refuses a browser it should
       ask about as "not valid any more". */
    KOSMOS_REQUIRE_SECOND: '0',
    // kosmos#7404 drill: the board offers personal backup at no charge.
    KOSMOS_PERSONAL_BACKUP: '1', KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY: '1',
  }, b.extraEnv || {});
}
async function startBoard(letter, extraEnv) {
  // Checked before any file is made: a board started during teardown would write into the
  // sandbox the cleanup is about to remove.
  if (stopping) throw new Error('the run is stopping; not starting board ' + letter);
  const root = path.join(SANDBOX, 'board-' + letter);
  const b = { letter, root, extraEnv };
  for (const k of ['data', 'workers', 'launch', 'projects', 'home', 'state']) { b[k] = path.join(root, k); fs.mkdirSync(b[k], { recursive: true }); }
  fs.chmodSync(b.state, 0o700);
  b.port = await freePort();
  b.base = 'http://127.0.0.1:' + b.port;
  b.agent = 'roomer' + letter.toLowerCase();
  const fleet = require(path.join(REPO, 'test-support', 'fleet'));
  fs.writeFileSync(path.join(b.data, 'fake-panes'), fleet.line({ session: b.agent + '-discord', claim: b.agent, title: '✳ idle' }) + '\n');
  fs.writeFileSync(path.join(b.data, 'fake-sessions'), b.agent + '-discord\n');
  fs.writeFileSync(path.join(b.data, 'fake-screen'), '❯ \n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n');
  // The fake tmux (no agent runs here; the boards only need one to read).
  b.tmuxWrap = path.join(REPO, 'test-support', 'fake-tmux.sh');
  const s = start('board-' + letter, process.execPath, [path.join(REPO, 'server.js')], { cwd: REPO, env: boardEnv(b) });
  // Stamped at spawn: the board arms its rollup timers during its start, a little after this, so the modelled ticks fall
  // slightly EARLY. A join just past a modelled tick then waits for the next one, which is longer but never misses one.
  b.startedAt = Date.now();
  b.proc = s;
  // A board that EXITED (a port taken between the check and its bind) is reported at once.
  const up = await waitFor(async () => {
    if (s.child.exitCode !== null) return { exited: true };
    return (await fetch(b.base + '/api/projects', { signal: AbortSignal.timeout(3000) })).ok;
  }, 60000, 250);
  b.answeredAt = Date.now();   // the timers were armed somewhere between startedAt and this
  if (!up || up.exited) throw new Error('board ' + letter + (up ? ' exited at start' : ' did not answer on ' + b.base) + ' (log: ' + s.log + ')\n' + fedproofReadLog(s.log).slice(-2000));
  return b;
}
/* The web sign-up, as coordinator/src/signin.html drives it: the terms version is read off the served page (never
   hardcoded here), then signup start + verify with the dev code; the answer's session is the browser's. */
async function webSignupSession(email, deviceId) {
  const page = await fetch(REL.coordinator + '/signup', { signal: AbortSignal.timeout(10000) }).then((r) => r.text());
  const terms = (page.match(/var TERMS_VERSION = "([^"]+)"/) || [])[1];
  if (!terms) { info('the sign-up page carries no TERMS_VERSION'); return null; }
  const before = devCodes(email).length;
  let r = await http(REL.coordinator, 'POST', '/v1/signup/start', { email });
  if (r.status !== 200) { info('signup/start ' + r.status + ' ' + r.text.slice(0, 200)); return null; }
  const code = await nextCode(email, before);
  if (!code) { info('no signup code for ' + email); return null; }
  r = await http(REL.coordinator, 'POST', '/v1/signup/verify', { email, code, device_id: deviceId, device_name: 'personalbackup-drill browser', accepted_terms: terms });
  if (r.status !== 200 || !r.json || !r.json.token) { info('signup/verify ' + r.status + ' ' + r.text.slice(0, 200)); return null; }
  return r.json;
}
const bearer = (tok) => ({ authorization: 'Bearer ' + tok });
/* kosmos#6887: a browser opens board b through the relay with its session, as the gate's sign-in page posts it
   (kosmos-relay crates/e2e/tests/door.rs sends the same request). Since kosmos-relay #433 (kosmos#6407) a computer lists
   only devices that asked it, and this POST is that asking: the gate notes the knock. TLS ends at b's tunnel, trusted by
   the CA in its state folder, under the address it registered. Resolves { status, text }; status 0 when no HTTP answer
   came back (the relay drops a name with no tunnel attached, measured: "visitor dropped: no tunnel registered"). */
function knockAt(b, token) {
  let host = null;
  let ca = null;
  try { host = fs.readFileSync(path.join(b.state, 'address'), 'utf8').trim() || null; } catch { /* said below */ }
  try { ca = fs.readFileSync(path.join(b.state, 'ca.crt')); } catch { /* said below */ }
  if (!host || !ca) return Promise.resolve({ status: 0, text: 'no ' + (host ? 'ca.crt' : 'address') + ' in ' + b.letter + '\'s tunnel state' });
  const body = JSON.stringify({ token });
  return new Promise((res) => {
    let done = false;
    const end = (status, text) => { if (!done) { done = true; res({ status, text }); } };
    let req;
    try {
      req = https.request({ host: '127.0.0.1', port: REL.publicPort, servername: host, ca, agent: false, method: 'POST', path: '/_kosmos/session',
        headers: { host, origin: 'https://' + host, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), connection: 'close' } },
      (r) => { let text = ''; r.setEncoding('utf8'); r.on('data', (d) => { text += d; }); r.on('end', () => end(r.statusCode || 0, text)); r.on('error', (e) => end(0, String(e.message || e))); });
    } catch (e) { end(0, String(e.message || e)); return; }
    req.on('error', (e) => end(0, String(e.message || e)));
    req.setTimeout(5000, () => { end(0, 'no answer in 5 s'); req.destroy(); });
    req.end(body);
  });
}

async function main() {
  console.log('#7404 personal backup drill, run ' + RUN + ', sandbox ' + SANDBOX);
  const { isRunnable } = require(path.join(REPO, 'engine', 'runners'));
  for (const [k, p] of Object.entries(BIN)) {
    if (!isRunnable(p)) throw new Error('missing or not executable: ' + k + ' binary at ' + p + ' (set FEDPROOF_BIN_DIR)');
  }
  // Review 4: binaries built before relay#398 have no family kind, and every family step would go red for that reason
  // alone. Such a coordinator does not know --kind; one that does refuses an unknown kind by name.
  {
    let said = '';
    let returned = false;   // round 18: exited 0, as opposed to killed, timed out or failing
    fs.mkdirSync(path.join(SANDBOX, 'kindcheck'), { recursive: true });
    try { execFileSync(BIN.coordinator, ['org-create', '--name', 'x', '--slug', 'x', '--admin', 'x@example.com', '--kind', 'nonsense'], { stdio: ['ignore', 'pipe', 'pipe'], timeout: SYNC_MS, killSignal: 'SIGKILL', env: Object.assign(process.env.PATH ? { PATH: process.env.PATH } : {}, { HOME: SANDBOX, KOSMOS_DATA_DIR: path.join(SANDBOX, 'kindcheck') }) }); returned = true; }
    catch (e) {
      said = String(e.stderr || '') + String(e.stdout || '');
      if (!said) said = e.signal ? '(killed by ' + e.signal + (e.signal === 'SIGKILL' ? ', after ' + SYNC_MS / 1000 + ' s' : '') + ')' : '(' + (e.code || 'failed') + ', no output)';
    }
    if (returned && said === '') said = '(it exited 0: it accepted a nonsense kind)';
    if (!/--kind is company or family/.test(said)) {
      // Round 6: "stale" only when it does not know --kind; anything else is said as itself.
      // An older binary answers an unknown flag with its org-create usage line, which has no --kind (relay main before
      // #398: "org-create: usage: org-create --name <n> --slug <s> --admin <email> [--domain <d>]"). Anything else is
      // a different failure, said as itself.
      const stale = /usage: org-create/.test(said) && !/--kind/.test(said);
      throw new Error(stale
        ? 'the coordinator binary at ' + BIN.coordinator + ' predates the family kind (relay#398); rebuild from kosmos-relay origin/main (see USAGE). It said: ' + said.slice(0, 300)
        : 'the family-kind check could not run the coordinator binary at ' + BIN.coordinator + '. It said: ' + (said.slice(0, 600) || '(nothing)'));
    }
  }

  // 0 (real-store mode). the test bucket answers a listing with its list key; the objects already there (earlier runs,
  // the key check's) are the baseline that step B2 compares against.
  let realUp = null, realRead = null, realListKey = null, realBefore = null;
  if (REAL) {
    realUp = realKeys('kosmos-backup-drill-7404-up');
    realRead = realKeys('kosmos-backup-drill-7404-read');
    realListKey = realKeys('kosmos-backup-drill-7404-list');
    realBefore = new Set(realList(realListKey).map((o) => o.key));
    chk(true, 'step 0: the real test bucket ' + REAL_BUCKET + ' answers a listing (' + realBefore.size + ' objects before this run)');
  }
  // 0. the fake bucket, on loopback (kosmos-relay tools/dev-backup-bucket.mjs: refuses any other address).
  if (!REAL && !process.env.FEDPROOF_BUCKET) throw new Error('set FEDPROOF_BUCKET to kosmos-relay tools/dev-backup-bucket.mjs (see USAGE)');
  if (!REAL) {
  BUCKET.port = await freePort();
  BUCKET.base = 'http://127.0.0.1:' + BUCKET.port;
  // With FEDPROOF_KEEP=1 the bucket also writes each object to disk, for a reader to open afterwards.
  BUCKET.dir = KEEP ? path.join(SANDBOX, 'bucket-objects') : null;
  const bk = start('bucket', process.execPath, [path.resolve(process.env.FEDPROOF_BUCKET), '--port', String(BUCKET.port)].concat(BUCKET.dir ? ['--dir', BUCKET.dir] : []),
    { env: serviceEnv(path.join(SANDBOX, 'bucket-home'), {}) });
  const bucketUp = await waitFor(async () => {
    if (bk.child.exitCode !== null) return { exited: true };
    const r = await http(BUCKET.base, 'GET', '/_index'); return r.status === 200;
  }, 20000);
  if (!bucketUp || bucketUp.exited) throw new Error('the fake bucket did not come up:\n' + fedproofReadLog(bk.log).slice(-2000));
  chk(true, 'step 0: the fake bucket answers on loopback (' + BUCKET.base + ')');
  }
  const escrowKey = path.join(SANDBOX, 'escrow.key');
  fs.writeFileSync(escrowKey, crypto.randomBytes(32), { mode: 0o600 });

  // 1. coordinator (as #4693: a loopback-only name, an allowlisted env, dev codes to its log)
  const coordAll = await dns.promises.lookup(FEDPROOF_COORD_HOST, { all: true }).catch((e) => ({ error: e }));
  if (coordAll.error || !coordAll.length || coordAll.some((a) => !['127.0.0.1', '::1'].includes(a.address))) {
    throw new Error(FEDPROOF_COORD_HOST + ' must resolve ONLY to this machine, got ' + (coordAll.error ? coordAll.error.code : coordAll.map((a) => a.address).join(', ')));
  }
  const coordAt = coordAll[0];
  const coordPort = await freePort();
  REL.coordinator = 'http://' + FEDPROOF_COORD_HOST + ':' + coordPort;
  const coordData = path.join(SANDBOX, 'coordinator');
  fs.mkdirSync(coordData);
  const coordEnv = serviceEnv(path.join(SANDBOX, 'coordinator-home'), {
    KOSMOS_DEV_MODE: '1', KOSMOS_REQUIRE_SECOND: '0', KOSMOS_FEDERATION_LIVE: '1', KOSMOS_DOMAIN: FEDPROOF_DOMAIN,
    KOSMOS_LISTEN: (coordAt.family === 6 ? '[::1]:' : '127.0.0.1:') + coordPort, KOSMOS_DATA_DIR: coordData,
    // Backup ON, to the local bucket (kosmos#8529: the endpoint is honoured only with KOSMOS_DEV_MODE=1, no live Stripe key
    // and a loopback endpoint), personal backup with it. The credentials are well-formed placeholders: the fake bucket
    // checks no signature. With FEDPROOF_REAL_BUCKET=1 the block below replaces them.
    KOSMOS_ORG_BACKUP: '1', KOSMOS_PERSONAL_BACKUP: '1',
    // A restore reads with its own key (read_off without it); placeholders, the fake bucket checks no signature.
    KOSMOS_ORG_BACKUP_READ_KEY_ID: 'AKIADEVBUCKETREAD000', KOSMOS_ORG_BACKUP_READ_SECRET: 'devbucket/placeholder/read/key00000', KOSMOS_BACKUP_BUCKET: BUCKET.name, KOSMOS_BACKUP_REGION: 'us-east-2',
    KOSMOS_BACKUP_AWS_ACCESS_KEY_ID: 'AKIADEVBUCKET0000000', KOSMOS_BACKUP_AWS_SECRET_ACCESS_KEY: 'devbucket/placeholder/secret/key0000',
    KOSMOS_BACKUP_ENDPOINT: BUCKET.base + '/' + BUCKET.name });
  if (REAL) {
    // Real-store mode: the test bucket and its test-only keys, and NO endpoint, so every grant names real AWS https.
    delete coordEnv.KOSMOS_BACKUP_ENDPOINT;
    Object.assign(coordEnv, { KOSMOS_BACKUP_BUCKET: REAL_BUCKET, KOSMOS_BACKUP_REGION: REAL_REGION,
      KOSMOS_BACKUP_AWS_ACCESS_KEY_ID: realUp.id, KOSMOS_BACKUP_AWS_SECRET_ACCESS_KEY: realUp.secret,
      KOSMOS_ORG_BACKUP_READ_KEY_ID: realRead.id, KOSMOS_ORG_BACKUP_READ_SECRET: realRead.secret });
  }
  // No escrow key: a personal backup uses none, and a restore refuses while an org key is in this process
  // (read_needs_escrowd, content.rs refuse_escrow_in_process).
  void escrowKey;
  // kosmos#7404 drill: coordinator #1 has a trial list naming NOBODY real (a placeholder id), so K is refused (control).
  // After K's account exists it is restarted on the same data with K's account on the list.
  const coordEnvFor = (accounts) => Object.assign({}, coordEnv, { KOSMOS_PERSONAL_BACKUP_ACCOUNTS: accounts, KOSMOS_PERSONAL_BACKUP_TRIAL_GB: '5' });
  const startCoord = async (accounts) => {
    coord = start('coordinator', BIN.coordinator, [], { env: coordEnvFor(accounts) });
    const m = await waitFor(async () => {
      if (coord.child.exitCode !== null) return { exited: true };
      const r = await http(REL.coordinator, 'GET', '/v1/meta'); return r.status === 200 && r.json;
    }, 60000);
    if (!m || m.exited) throw new Error('the coordinator did not come up:\n' + fedproofReadLog(coord.log).slice(-2000));
    return m;
  };
  const meta = await startCoord('acct-nobody-' + RUN);
  chk(typeof meta.coordinator_pubkey === 'string', 'step 1: local coordinator answers /v1/meta (personal backup on, trial list naming nobody here)');

  // 2. relay, exactly as #8529.
  const relayEnv = serviceEnv(path.join(SANDBOX, 'relay-home'), { RUST_LOG: 'info' });
  const tlsDir = path.join(SANDBOX, 'relay-tls');
  try {
    execFileSync(BIN.relay, ['dev-cert', '--hosts', '127.0.0.1', '--out-dir', tlsDir], { stdio: ['ignore', 'pipe', 'pipe'], env: relayEnv, timeout: SYNC_MS, killSignal: 'SIGKILL' });
  } catch (e) { throw new Error('relay dev-cert failed: ' + String(e.stderr || e.message || e).slice(0, 600)); }
  const pinned = path.join(SANDBOX, 'relay-coordinator-key');
  fs.writeFileSync(pinned, meta.coordinator_pubkey + '\n');
  const pub = await freePort();
  const tun = await freePort();
  REL.tunnelAddr = '127.0.0.1:' + tun;
  REL.publicPort = pub;
  REL.ca = path.join(tlsDir, 'ca.pem');
  REL.args = ['serve', '--public-addr', '127.0.0.1:' + pub, '--tunnel-addr', REL.tunnelAddr,
    '--tunnel-cert', path.join(tlsDir, 'cert.pem'), '--tunnel-key', path.join(tlsDir, 'key.pem'), '--coordinator-key', pinned, '--domain', FEDPROOF_DOMAIN];
  const rl = start('relay', BIN.relay, REL.args, { env: relayEnv });
  REL.proc = rl; REL.log = rl.log;
  const relayUp = await waitFor(() => {
    if (rl.child.exitCode !== null) return { exited: true };
    return new Promise((res) => { const s = net.connect(tun, '127.0.0.1', () => { s.destroy(); res(true); }); s.on('error', () => res(false)); });
  }, 30000);
  if (!relayUp || relayUp.exited) throw new Error('the relay did not come up:\n' + fedproofReadLog(rl.log).slice(-2000));
  chk(true, 'step 2: local relay listens (tunnel ' + REL.tunnelAddr + ')');

  // 3-4. K (the first computer) signs up and in as a TEST account.
  const K = await startBoard('K');
  const email = 'pbdrill-' + RUN + '@example.com';
  chk(await webSignupSession(email, 'pbdrill-web-' + RUN) !== null, 'step 4: the test account is made through the web sign-up');
  chk(await boardSignin(K, email, 'pbk-' + RUN), 'step 4: K signs in as the test account');
  const g0 = await http(K.base, 'GET', '/api/personal-backup', undefined, SCREEN);
  chk(g0.status === 200 && g0.json && g0.json.shown === true && g0.json.complimentary === true && g0.json.price === null,
    'step 4: K shows personal backup at no charge (board switches on, no price)', g0.status + ' ' + g0.text.slice(0, 160));

  // 5. CONTROL: K's account is not on the trial list, so Kosmos+ refuses the preview and nothing is turned on.
  const pv0 = await http(K.base, 'POST', '/api/personal-backup/preview', {}, SCREEN);
  chk(pv0.json && pv0.json.ok === false && pv0.json.code === 'personal_backup_off', 'step 5 control: an account not on the trial list is refused at the preview', pv0.status + ' ' + pv0.text.slice(0, 200));

  // 6. the operator puts THIS test account on the list: the coordinator restarts on the same data with its id.
  let acct = '';
  try {
    const { DatabaseSync } = require('node:sqlite');
    const dbFile = fs.readdirSync(coordData).map((f) => path.join(coordData, f)).find((f) => /\.(db|sqlite3?)$/.test(f));
    const db = new DatabaseSync(dbFile, { readOnly: true });
    acct = (db.prepare('SELECT id FROM accounts WHERE email = ?').get(email) || {}).id || '';
    db.close();
  } catch (e) { info('accounts read: ' + String(e && e.message || e).slice(0, 300)); }
  await stopPids([coord.child.pid]);
  await startCoord(acct);
  chk(/^[A-Za-z0-9_-]+$/.test(acct), 'step 6: the coordinator restarts with the test account on the trial list', acct ? 'set' : '-');
  // K's tunnel reconnects by itself; wait until the board reaches Kosmos+ again.
  const back = await waitFor(async () => { const r = await http(K.base, 'GET', '/api/org', undefined, SCREEN); return r.status === 200; }, 60000, 1500);
  info('K after the restart: ' + (back ? 'answers' : 'no answer'));

  // 7. K turns personal backup on: preview (complimentary), accept the words, get the recovery code once.
  const T_ON = Date.now();
  let pv = null;
  await waitFor(async () => { pv = await http(K.base, 'POST', '/api/personal-backup/preview', {}, SCREEN); return pv.json && pv.json.ok === true; }, 60000, 3000);
  chk(pv && pv.json && pv.json.ok === true && pv.json.complimentary === true && typeof pv.json.ticket === 'string',
    'step 7: K previews personal backup: the words, at no charge, confirmed by Kosmos+', pv ? pv.status + ' ' + redact(pv.text.slice(0, 200)) : '-');
  let code = '';
  if (pv && pv.json && pv.json.ticket) {
    const on = await http(K.base, 'POST', '/api/personal-backup/on', { ticket: pv.json.ticket, accepted: true }, SCREEN);
    code = on.json && typeof on.json.recoveryCode === 'string' ? on.json.recoveryCode : '';
    chk(on.json && on.json.ok === true && !!code, 'step 7: K accepts the words and is shown a recovery code', on.status + ' ' + (code ? on.text.split(code).join('[code]') : on.text).slice(0, 200));
    const sv = await http(K.base, 'POST', '/api/personal-backup/saved', { org: on.json && on.json.org, member: on.json && on.json.member }, SCREEN);
    chk(sv.json && sv.json.ok === true, 'step 7: "I saved my recovery code" is accepted', sv.status + ' ' + sv.text.slice(0, 160));
  }
  const g1 = await http(K.base, 'GET', '/api/personal-backup', undefined, SCREEN);
  chk(g1.json && g1.json.state === 'on', 'step 7: K says personal backup is on', g1.text.slice(0, 160));
  const minOn = (Date.now() - T_ON) / 60000;

  // B1. an agent on K has work and a chat; the bucket is empty (control).
  const agentDir = path.join(K.workers, K.agent);
  fs.mkdirSync(agentDir, { recursive: true });
  const NOTE = 'drill notes ' + RUN + ' ' + crypto.randomBytes(8).toString('hex') + '\n';
  fs.writeFileSync(path.join(agentDir, 'notes.md'), NOTE);
  const sid = crypto.randomUUID();
  const projDir = path.join(K.home, '.claude', 'projects', agentDir.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(path.join(projDir, sid + '.jsonl'), JSON.stringify({ type: 'user', cwd: agentDir, sessionId: sid, message: { role: 'user', content: 'a question ' + RUN } }) + '\n');
  if (REAL) {
    // Real-store mode: the test bucket keeps earlier runs' locked objects, so the control is that nothing NEW is there yet.
    const fresh0 = realList(realListKey).filter((o) => !realBefore.has(o.key));
    chk(fresh0.length === 0, 'step B1 control: nothing new in the test bucket before the backup', fresh0.length + ' new objects');
  } else {
  const idx0 = await http(BUCKET.base, 'GET', '/_index');
  chk(idx0.status === 200 && Array.isArray(idx0.json) && idx0.json.length === 0, 'step B1 control: the bucket holds nothing before the backup', String(idx0.text).slice(0, 120));
  }

  // B2. ONE personal backup on K, as its hourly tick runs it (pb.runJob over the tick's roots), with K's environment.
  const T_BK = Date.now();
  let run = null;
  {
    let out = '';
    try {
      out = execFileSync(process.execPath, ['-e', PERSONAL_RUN_ONCE], { cwd: REPO, env: boardEnv(K), encoding: 'utf8', timeout: 300000, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { out = String(e.stdout || ''); info('run-once: ' + redact(String(e.stderr || e.message || e).slice(0, 600))); }
    try { run = JSON.parse(out.trim().split('\n').pop()); } catch { run = null; }
    info('run-once said: ' + redact(run ? JSON.stringify(run).slice(0, 600) : out.slice(-400)));
  }
  chk(!!run && run.ok === true, 'step B2: one personal backup on K finishes, with no paid plan (the trial allowance)', run ? String(run.because || '').slice(0, 300) : '-');
  let objs;
  if (REAL) objs = realList(realListKey).filter((o) => !realBefore.has(o.key));
  else { const idx1 = await http(BUCKET.base, 'GET', '/_index'); objs = Array.isArray(idx1.json) ? idx1.json : []; }
  chk(objs.length > 0, REAL ? 'step B2: its objects are in the real test bucket' : 'step B2: its objects are in the local bucket', objs.length + ' objects, ' + objs.reduce((a, o) => a + o.size, 0) + ' bytes');
  const minBackup = (Date.now() - T_BK) / 60000;

  // R. K is turned off and goes away (the person moves to a new computer); a SECOND computer, L, signs in as the same
  // account and restores with the recovery code.
  const T_RS = Date.now();
  /* The coordinator presigns only to a loopback endpoint in dev mode (backup.rs dev_endpoint), and a board's restore
     refuses any link that is not https to a host name (restorefetch.js linkFor). So, on L only: the fake bucket is
     served over https as bucket.pbdrill.test (a TLS front in this harness, a CA from relay dev-cert, a dns.lookup shim
     preloaded into L and its restore child), and the read links Kosmos+ answers are rewritten to that origin before L
     sees them. linkFor and the rest of the restore run unchanged. */
  let L;
  if (REAL) {
    // Real-store mode: L is an ordinary board; its restore reads AWS over real https with no front, shim or rewrite.
    L = await startBoard('L', {});
  } else {
  const tlsB = path.join(SANDBOX, 'bucket-tls');
  execFileSync(BIN.relay, ['dev-cert', '--hosts', 'bucket.pbdrill.test', '--out-dir', tlsB], { stdio: ['ignore', 'pipe', 'pipe'], timeout: SYNC_MS, killSignal: 'SIGKILL' });
  const httpsMod = require('node:https');
  const front = httpsMod.createServer({ cert: fs.readFileSync(path.join(tlsB, 'cert.pem')), key: fs.readFileSync(path.join(tlsB, 'key.pem')) }, (q, r) => {
    const chunks = []; q.on('data', (c) => chunks.push(c)); q.on('end', async () => {
      try {
        const g = await fetch(BUCKET.base + q.url, { method: q.method, body: chunks.length ? Buffer.concat(chunks) : undefined });
        const h = {}; g.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'connection'].includes(k)) h[k] = v; });
        r.writeHead(g.status, h); r.end(Buffer.from(await g.arrayBuffer()));
      } catch (e) { r.writeHead(502); r.end(String(e && e.message || e)); }
    });
  });
  await new Promise((res) => front.listen(0, '127.0.0.1', res));
  const FRONT = 'https://bucket.pbdrill.test:' + front.address().port;
  const shim = path.join(SANDBOX, 'pbdrill-shim.js');
  fs.writeFileSync(shim, PBDRILL_SHIM);
  L = await startBoard('L', { NODE_OPTIONS: '--require ' + shim, NODE_EXTRA_CA_CERTS: path.join(tlsB, 'ca.pem'), PBDRILL_FROM: BUCKET.base, PBDRILL_TO: FRONT });
  }
  chk(await boardSignin(L, email, 'pbl-' + RUN), 'step R1: L (the second computer) signs in as the same test account');
  // A second computer on an account waits until one already on it allows it (own_lineage): K allows L, as a person would.
  const waitingL = await waitFor(async () => {
    const p = await http(K.base, 'GET', '/api/remote/pending');
    const devs = p.json && Array.isArray(p.json.devices) ? p.json.devices : [];
    // The code both screens show is worked out between the two computers (pair/send), a little after L asks.
    return devs.find((d) => d && typeof d.code === 'string' && d.code !== '') || null;
  }, 240000, 2000);
  // Baron's review 5: the pairing code is a secret for its minute; print only that one is there.
  info('K lists as waiting: ' + (waitingL ? 'device ' + String(waitingL.device_id).slice(0, 12) + ' with a code' : 'nothing'));
  if (waitingL) {
    const a = await http(K.base, 'POST', '/api/remote/devices/allow', { device_id: waitingL.device_id, code: waitingL.code }, SCREEN);
    info('K allows L: ' + a.status + ' ' + a.text.slice(0, 160));
  }
  // Then K turns personal backup off and goes away.
  const offK = await http(K.base, 'POST', '/api/personal-backup/off', {}, SCREEN);
  info('K off: ' + offK.status + ' ' + offK.text.slice(0, 200));
  await stopPids([K.proc.child.pid]);
  let pvL = null;
  await waitFor(async () => { pvL = await http(L.base, 'POST', '/api/personal-backup/preview', {}, SCREEN); return pvL.json && pvL.json.ok === true; }, 120000, 3000);
  let onL = null;
  if (pvL && pvL.json && pvL.json.ticket) onL = await http(L.base, 'POST', '/api/personal-backup/on', { ticket: pvL.json.ticket, accepted: true }, SCREEN);
  info('L preview: ' + (pvL ? pvL.status + ' ' + pvL.text.slice(0, 200) : '-'));
  // Baron's review 5: L's /on answer carries a recovery code on success; mask any code it holds, K's included.
  const maskCodes = (t) => {
    let out = String(t);
    if (code) out = out.split(code).join('[code]');
    out = out.replace(/"recoveryCode"\s*:\s*"[^"]*"/g, '"recoveryCode":"[code]"');
    return out;
  };
  info('L on: ' + (onL ? onL.status + ' ' + maskCodes(onL.text).slice(0, 200) : '-'));
  const rs = await http(L.base, 'POST', '/api/personal-backup/restore', { code }, SCREEN);
  chk(rs.json && rs.json.ok === true, 'step R1: L takes the recovery code (the backup key is now on L)', rs.status + ' ' + (code ? rs.text.split(code).join('[code]') : rs.text).slice(0, 200));
  let list = null;
  await waitFor(async () => { list = await http(L.base, 'POST', '/api/personal-backup/backups', {}, SCREEN); return list.json && list.json.ok === true && Array.isArray(list.json.backups) && list.json.backups.length > 0; }, 120000, 3000);
  const bks = list && list.json && Array.isArray(list.json.backups) ? list.json.backups : [];
  chk(bks.length > 0 && !bks[0].problem, 'step R2: L lists K\'s backup', list ? list.status + ' ' + redact(list.text.slice(0, 200)) : '-');
  let fin = null;
  if (bks.length) {
    const st = await http(L.base, 'POST', '/api/personal-backup/files', { key: bks[0].key }, SCREEN);
    info('files start: ' + st.status + ' ' + redact(st.text.slice(0, 160)));
    await waitFor(async () => { const g = await http(L.base, 'GET', '/api/personal-backup/files', undefined, SCREEN); fin = g.json; return g.json && g.json.running === false && g.json.last; }, 600000, 3000);
  }
  const last = fin && fin.last;
  chk(!!last && last.ok === true && (last.failed || 0) === 0, 'step R3: the restore of files on L finishes with nothing failed', last ? redact(JSON.stringify(last).slice(0, 400)) : '-');
  // The note's exact bytes are somewhere under L now (in the new Kosmos the restore made), and were not before.
  const found = [];
  const walk = (d, depth) => { if (depth > 12) return; let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, depth + 1); else if (e.isFile() && e.name === 'notes.md') { try { if (fs.readFileSync(p, 'utf8') === NOTE) found.push(p); } catch { /* unreadable */ } } } };
  walk(L.root, 0); walk(path.join(L.home), 0);
  chk(found.length >= 1, 'step R3: the agent\'s notes are on L with the same bytes', found.map((p) => path.relative(SANDBOX, p)).join(', ') || 'not found');
  const minRestore = (Date.now() - T_RS) / 60000;
  console.log('DRILL MINUTES  turn on ' + minOn.toFixed(1) + '  first backup ' + minBackup.toFixed(1) + '  second computer to files back ' + minRestore.toFixed(1)
    + '  whole run ' + ((Date.now() - T0) / 60000).toFixed(1));

  // Review 1: a guarded step that did not run would leave the verdict on fewer checks; every one must have run.
  const ran = results.length;
  // Round 10: name the steps that never ran, so a gap explains itself.
  const stepOf = (label) => ((label || '').match(/^step (\d+b?|[BR]\d+)/) || [''])[0];
  const stepsSeen = new Set(results.map((x) => stepOf(x.label)));
  const never = Object.keys(STEP_CHECKS).filter((x) => !stepsSeen.has(x));
  // A step whose own count is off names itself too (a check added without updating STEP_CHECKS).
  const counts = {};
  for (const x of results) { const k = stepOf(x.label); if (k) counts[k] = (counts[k] || 0) + 1; }
  // A gap after an earlier red is usually that red's cascade: name the first one.
  const firstRed = results.find((x) => !x.ok);
  const off = Object.keys(STEP_CHECKS).filter((k) => (counts[k] || 0) !== STEP_CHECKS[k] && stepsSeen.has(k)).map((k) => k + ' ' + (counts[k] || 0) + '/' + STEP_CHECKS[k]);
  chk(ran === EXPECTED_CHECKS && !never.length && !off.length, 'end: every check ran (' + EXPECTED_CHECKS + ')', ran + ' ran' + (never.length ? '; never ran: ' + never.join(', ') : '') + (off.length ? '; counts off: ' + off.join(', ') : '') + ((never.length || off.length) && firstRed ? '; first red: ' + firstRed.label : ''));   // a new chk above: update STEP_CHECKS
}

(async () => {
  const dog = setTimeout(() => {
    // Review 4: say where it was, so a hang names its step.
    const last = results.length ? results[results.length - 1].label : 'before step 1';
    console.log('FAIL  watchdog: the run took over ' + WATCHDOG_MS / 1000 + ' s; the last check was: ' + last);
    results.push({ ok: false, label: 'watchdog' }); halted = true; fedproofFinish(1);
  }, WATCHDOG_MS);
  let crashed = null;
  try { await main(); } catch (err) { crashed = err; }
  clearTimeout(dog);
  if (stopping) return;   // the watchdog or a signal is already finishing the run
  if (crashed) chk(false, 'harness stopped early: ' + redact(crashed && crashed.message ? crashed.message.split('\n')[0] : crashed));
  const failed = results.filter((x) => !x.ok).length;
  if (failed || crashed) {
    if (crashed && crashed.message && crashed.message.includes('\n')) console.log(redact(crashed.message));   // review 8: a failed listing's curl error carries S3's error XML
    for (const e of started) { console.log('---- tail of ' + e.name + ' ----'); console.log(redact(stripAnsi(fedproofReadLog(e.log)).split('\n').slice(-25).join('\n'))); }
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
  console.log('FAIL  harness error (' + ev + '): ' + redact(err && err.message ? err.message : err));
  results.push({ ok: false, label: 'harness error (' + ev + ')' }); halted = true; fedproofFinish(1);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) process.on(sig, () => { if (!halted) console.log('interrupted (' + sig + ')'); results.push({ ok: false, label: 'interrupted (' + sig + ')' }); halted = true; fedproofFinish(1); });
