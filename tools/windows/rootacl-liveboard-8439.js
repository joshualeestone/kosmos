'use strict';
/**
 * kosmos#8439: a REAL board start on Windows, with board auth enforced, on a GitHub-hosted runner only (a machine thrown
 * away after the job). Splinter's ruling (12-01): no half-sandboxed board on anyone's PC; this is the one safe place.
 *
 * It refuses to run anywhere but a GitHub-hosted Windows runner (GITHUB_ACTIONS=true and RUNNER_ENVIRONMENT=github-hosted;
 * the repo's own runners are self-hosted macOS, labelled self-hosted,kosmos-ci, measured 12-01). Run by
 * .github/workflows/windows-rootacl-8439.yml.
 *
 * Arm A, the runner's own fresh profile, no sandbox at all: the board starts on %APPDATA%\Kosmos (the person's profile,
 *   already private), changes nothing and says nothing about it. Started twice.
 * Arm B, a data folder under a loose parent (AGENT_WORKFORCE_DATA under a folder that lets Users read, like C:\tmp):
 *   the first start makes it private and says, in one line, where and how to undo; the board token and every file in
 *   the folder are then private; a second start changes nothing and says nothing. AGENT_WORKFORCE_HALF_SANDBOX_OK=1 is
 *   needed to boot with only the data folder moved, which keeps board auth enforced (a fully sandboxed board would
 *   never run the hook). Arm C, the off switch: the same loose setup with KOSMOS_PRIVATE_DATA_FOLDER=0 is left loose,
 *   and the log says it was turned off.
 * Prints PASS/FAIL per check and exits 1 on any FAIL.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const http = require('node:http');

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  console.error('Refused: this starts a real board with no sandbox and changes folder permissions; it runs only on a GitHub-hosted Windows runner.');
  process.exit(2);
}

const REPO = path.join(__dirname, '..', '..');
const rootacl = require(path.join(REPO, 'engine', 'win32rootacl'));
const recordacl = require(path.join(REPO, 'engine', 'win32recordacl'));
const ICACLS = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
const icacls = (...args) => {
  const r = cp.spawnSync(ICACLS, args, { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('icacls ' + args.join(' ') + ': ' + r.stdout + r.stderr);
};
const verdictOf = async (p) => rootacl.decide(await recordacl.readAcls([p])).verdict;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'PASS ' : 'FAIL ') + what); if (!ok) failed++; };

function answers(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 2000 }, (res) => { res.resume(); resolve(true); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

/* Starts `node server.js`, waits for it to answer, then up to `settleMs` for `until(log)` (or the whole time when no
   `until`), stops it, and returns its stderr. */
async function boardRun(label, env, { port, settleMs, until }) {
  const child = cp.spawn(process.execPath, [path.join(REPO, 'server.js')], { cwd: REPO, env: { ...env, PORT: String(port) }, windowsHide: true });
  let log = '';
  child.stderr.on('data', (d) => { log += d; });
  child.stdout.on('data', (d) => { log += d; });
  let up = false;
  for (let i = 0; i < 90 && !up; i++) { up = await answers(port); if (!up) await sleep(1000); }
  check(up, `${label}: the board answered on port ${port}`);
  const deadline = Date.now() + settleMs;
  while (Date.now() < deadline && !(until && until(log))) await sleep(1000);
  child.kill();
  await new Promise((r) => { if (child.exitCode !== null) r(); else child.once('exit', r); });
  console.log(`---- ${label}: board log lines about the data folder:`);
  for (const l of log.split(/\r?\n/)) if (/data folder/.test(l)) console.log('   ' + l);
  return log;
}

const MADE = /Kosmos: made the data folder (.+?) private/;
const UNDO = /To undo: setx KOSMOS_PRIVATE_DATA_FOLDER 0, restart Kosmos, then run: icacls ".+" \/inheritance:e/;
const NOT_PRIVATE = /the data folder .* is not private/;

(async () => {
  const base = { ...process.env, AGENT_WORKFORCE_CREATED_URL: 'http://127.0.0.1:9/api/created' };
  for (const k of Object.keys(base)) if (/^(NODE_TEST_CONTEXT|KOSMOS_TEST_RUN)$/.test(k)) delete base[k];

  // Arm A: the profile.
  const profileRoot = path.join(process.env.APPDATA, 'Kosmos');
  for (const n of [1, 2]) {
    const log = await boardRun(`profile start ${n}`, base, { port: 16301, settleMs: 45000 });
    check(!MADE.test(log) && !NOT_PRIVATE.test(log), `profile start ${n}: nothing changed and nothing reported for ${profileRoot}`);
    check(fs.existsSync(profileRoot) && await verdictOf(profileRoot) === 'private', `profile start ${n}: ${profileRoot} is private`);
  }

  // Arm B: a loose parent.
  const loose = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'kosmos-loose-'));
  icacls(loose, '/grant', '*S-1-5-32-545:(OI)(CI)RX');
  const dataEnv = { ...base, AGENT_WORKFORCE_DATA: loose, AGENT_WORKFORCE_HALF_SANDBOX_OK: '1' };
  const root = path.join(loose, 'Kosmos');
  check(await verdictOf(loose) === 'protect', 'loose: control, the parent lets Users in');
  let log = await boardRun('loose start 1', dataEnv, { port: 16302, settleMs: 180000, until: (l) => MADE.test(l) || NOT_PRIVATE.test(l) });
  const made = log.split(/\r?\n/).filter((l) => MADE.test(l));
  check(made.length === 1, `loose start 1: one "made private" line (${made.length})`);
  check(made.length === 1 && UNDO.test(made[0]) && made[0].includes(root), 'loose start 1: that line names the folder and the undo');
  check(!NOT_PRIVATE.test(log), 'loose start 1: no "not private" line');
  check(await verdictOf(root) === 'private', `loose start 1: ${root} is private`);
  const files = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isSymbolicLink()) continue; if (e.isDirectory()) walk(p); else files.push(p); } })(root);
  check(files.some((f) => path.basename(f) === 'board.token'), `loose start 1: the board wrote its token in the folder (${files.length} files)`);
  let loosePaths = [];
  for (const f of files) if (await verdictOf(f) !== 'private') loosePaths.push(f);
  check(loosePaths.length === 0, `loose start 1: every file the board wrote is private${loosePaths.length ? ': ' + loosePaths.slice(0, 5).join(', ') : ''}`);
  log = await boardRun('loose start 2', dataEnv, { port: 16302, settleMs: 45000 });
  check(!MADE.test(log) && !NOT_PRIVATE.test(log), 'loose start 2: nothing to do, nothing said');
  check(await verdictOf(root) === 'private', 'loose start 2: still private');

  // Arm C: the off switch.
  const loose2 = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'kosmos-loose-off-'));
  icacls(loose2, '/grant', '*S-1-5-32-545:(OI)(CI)RX');
  log = await boardRun('switched off', { ...dataEnv, AGENT_WORKFORCE_DATA: loose2, KOSMOS_PRIVATE_DATA_FOLDER: '0' }, { port: 16303, settleMs: 45000,
    until: (l) => /not checked or changed/.test(l) });
  check(/not checked or changed: turned off by KOSMOS_PRIVATE_DATA_FOLDER/.test(log), 'switched off: the log says so');
  check(!MADE.test(log), 'switched off: nothing made private');
  check(await verdictOf(path.join(loose2, 'Kosmos')) === 'protect', 'switched off: the folder is left as it was (loose)');

  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL the script itself: ' + (e && e.stack || e)); process.exit(1); });
