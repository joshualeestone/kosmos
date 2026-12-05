'use strict';
/**
 * kosmos#9403: does an account move's async restart hold the board's thread on Windows, measured with the REAL reads?
 *
 * engine/remove.win32-restart-3431.test.js shows it with the processes faked: inside `node --test` the real readers
 * never start a process (win32job refuses schtasks in a test run, and an injected runner is called on the thread). This
 * script runs outside the test runner, on a GitHub-hosted Windows runner only (a machine thrown away after the job), so
 * both reads start real processes:
 *   - the job lookup: the real `schtasks.exe /Query` against real scheduled tasks this script registers;
 *   - the session close's live read: `claude agents --json`, answered by a stub claude.exe that waits STUB_DELAY_MS
 *     (tools/windows/stub-claude-agents-9403.cs), so a read that holds the thread shows as at least that much lag.
 * Only the restart's own commands (/End, /Run, taskkill) are faked; they are async steps already (#6183).
 * NOT COVERED: the board roster the restart asks for (status.paneRosterAsync) is a fixed pane source here. On a real board
 * it is win32roster's cached read, which reads synchronously when cold (no read for 30 s); that is a separate question.
 *
 * Arm A, the async restart (what an account move runs): three agents, one after another, with an event-loop probe.
 *   PASS when every agent restarts, the stub really ran and real schtasks /Query calls were made, NONE of them through a
 *   synchronous call, and the longest gap between probe ticks stays under LAG_LIMIT_MS.
 * Arm B, the control: the sync restart on three other agents. It must make both reads synchronously and block for at
 *   least the stub's delay, or arm A's small gap would prove nothing.
 * Prints PASS/FAIL per check and exits 1 on any FAIL. Run by .github/workflows/windows-restart-lag-9403.yml.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  console.error('Refused: this registers real scheduled tasks and starts real processes; it runs only on a GitHub-hosted Windows runner.');
  process.exit(2);
}

const REPO = path.join(__dirname, '..', '..');
const STUB_DELAY_MS = 600;
const LAG_LIMIT_MS = 250;

let fails = 0;
const say = (what, ok, detail) => {
  if (!ok) fails += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (detail !== undefined ? '  --  ' + detail : ''));
};

/* Every process this run starts is counted by file and by kind (sync or async), BEFORE the engine is required: win32roster
   takes execFileSync at load. Counting adds no blocking. */
Error.stackTraceLimit = 40;   // the engine frames of a synchronous read can sit below node's default 10
const calls = [];
const isSchtasksQuery = (file, args) => /schtasks(\.exe)?$/i.test(String(file)) && Array.isArray(args) && args[0] === '/Query';
const kindOf = (file, args) => (isSchtasksQuery(file, args) ? 'query' : /claude/i.test(path.basename(String(file))) ? 'claude' : 'other');
for (const [fn, sync] of [['execFile', false], ['spawn', false], ['execFileSync', true], ['spawnSync', true], ['execSync', true]]) {
  const real = cp[fn];
  cp[fn] = function counted(file, args, ...rest) {
    const kind = kindOf(file, args);
    /* A synchronous read is the finding when there is one, so keep where it came from (engine frames only). */
    const from = sync ? String(new Error().stack).split('\n').slice(2).filter((l) => /engine[\\/]/.test(l)).slice(0, 10)
      .map((l) => l.trim().replace(/^at /, '').replace(/\(.*[\\/](engine[\\/][^)]*)\)/, '($1)')).join(' < ') : '';
    calls.push({ kind, sync, from });
    return real.call(this, file, args, ...rest);
  };
}
const count = (since, kind, sync) => calls.slice(since).filter((c) => c.kind === kind && c.sync === sync).length;
/* Each distinct caller of a synchronous read since `since`, with how many times: printed beside a failing check. */
const callers = (since, kind) => {
  const n = new Map();
  for (const c of calls.slice(since)) if (c.kind === kind && c.sync) n.set(c.from || '(no engine frame)', (n.get(c.from || '(no engine frame)') || 0) + 1);
  return [...n].map(([f, k]) => k + 'x ' + f).join(' | ');
};

/* Folders, before the engine is required. NOT the data folder: AGENT_WORKFORCE_DATA (or _HOME) makes the board count as
   sandboxed, and a sandboxed board's restart reads each task synchronously to refuse it (win32job.sandboxRefusal, the
   #9549 guard), a path a person's board never takes. On this thrown-away runner the data folder is the runner's own
   profile, as in windows-rootacl-8439's arm A. Asserted below, before arm A. */
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'restart-lag-9403-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');
delete process.env.AGENT_WORKFORCE_DATA;
delete process.env.AGENT_WORKFORCE_HOME;

/* The stub claude.exe, built here. */
const CSC = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const STUB = path.join(SANDBOX, 'claude.exe');
const build = cp.spawnSync(CSC, ['/nologo', '/out:' + STUB, path.join(__dirname, 'stub-claude-agents-9403.cs')], { encoding: 'utf8', windowsHide: true });
if (build.status !== 0 || !fs.existsSync(STUB)) {
  console.log('FAIL  the stub claude.exe could not be built  --  ' + (build.stdout || '') + (build.stderr || '') + (build.error || ''));
  process.exit(1);
}
const STUB_LOG = path.join(SANDBOX, 'stub.log');
const AGENTS_JSON = path.join(SANDBOX, 'agents.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = STUB;
process.env.STUB_DELAY_MS = String(STUB_DELAY_MS);
process.env.STUB_LOG = STUB_LOG;
process.env.STUB_AGENTS_JSON = AGENTS_JSON;
const stubRuns = () => { try { return fs.readFileSync(STUB_LOG, 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };

const remove = require(path.join(REPO, 'engine', 'remove'));
const job = require(path.join(REPO, 'engine', 'win32job'));
const stop = require(path.join(REPO, 'engine', 'win32stop'));
const streamstate = require(path.join(REPO, 'engine', 'win32streamstate'));
const status = require(path.join(REPO, 'engine', 'status'));
const disruption = require(path.join(REPO, 'engine', 'disruption'));
const sessions = require(path.join(REPO, 'engine', 'win32sessions'));
const fleet = require(path.join(REPO, 'test-support', 'fleet'));

const WARM_NAME = 'lagwarm';   // one restart before the probe starts: first module loads and the stub's first start
const ASYNC_NAMES = ['lagone', 'lagtwo', 'lagthree'];
const SYNC_NAMES = ['syncone', 'synctwo', 'syncthree'];
const ALL = [WARM_NAME].concat(ASYNC_NAMES, SYNC_NAMES);
const SCHTASKS = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe');

/* Real scheduled tasks, so /Query answers from the real Task Scheduler. Their action does nothing; /Run is faked anyway. */
function registerTasks() {
  for (const name of ALL) {
    /* An argument line a real agent's task has the shape of (win32argv: two leading quoted words, then <name> <cwd>),
       so win32job.taskSpec reads it as known and remembers it. The first run (47476410357) used a bare
       `cmd.exe /c exit 0`: taskSpec answered known:false, which is never remembered, so every create.recordedRunner
       during the move asked schtasks /Query /XML again, synchronously (6 for 3 agents). A real task parses. */
    const tr = 'cmd.exe /c exit 0 "boot" "shim" "' + name + '" "' + os.tmpdir() + '"';
    const r = cp.spawnSync(SCHTASKS, ['/Create', '/TN', job.taskName(name), '/TR', tr, '/SC', 'ONCE', '/ST', '23:59', '/F'],
      { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new Error('schtasks /Create ' + name + ': ' + r.stdout + r.stderr);
  }
}
function deleteTasks() {
  for (const name of ALL) cp.spawnSync(SCHTASKS, ['/Delete', '/TN', job.taskName(name), '/F'], { encoding: 'utf8', windowsHide: true });
}

/* The board sees every agent live; each has an ownership record and a row in the stub's `claude agents --json`; each
   has a pre-restart baseline, and comes back as a new identity (the liveness seam, which starts no process). */
function seed(names) {
  status.setPaneSource(() => ALL.map((n) => fleet.line({ session: n, claim: n, title: '✳ Claude Code' })).join('\n'));
  const agents = [];
  for (const name of names) {
    const sid = require('node:crypto').randomUUID();
    const rec = sessions.record(sid, { name });
    if (!rec || rec.ok === false) throw new Error('the ownership record for ' + name + ' was not written: ' + JSON.stringify(rec));
    agents.push({ sessionId: sid, pid: 4242, status: 'busy', name });
    streamstate.publisher(name).started(100, 'old');
  }
  fs.writeFileSync(AGENTS_JSON, JSON.stringify(agents));
  stop.setAlive(() => false);
  job.setLiveness(() => ({ pid: process.pid, sessionId: 'new' }));
  let t = 0;
  job.setRunningClock(() => { const v = t; t += 20000; return v; });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  registerTasks();
  remove.setRunner(() => ({ ok: false, code: 99 }));   // the blocking command runner: an async restart never asks it
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  remove.setDryRun(false);

  /* The precondition: this board is not sandboxed, so the restart takes a person's path (no synchronous task read to
     refuse it). Asked of the real guard; it must start no process. */
  const fromGuard = calls.length;
  const refusal = job.sandboxRefusal(ASYNC_NAMES[0]);
  say('precondition: the board is not sandboxed (the #9549 guard does not apply), and asking started no process',
    refusal === null && calls.length === fromGuard, JSON.stringify(refusal) + ', processes ' + (calls.length - fromGuard));

  /* Warm-up, outside the probe: the stub's first start (a new exe may be scanned) and one whole async restart, so the
     modules the restart loads on first use are loaded before the measured window. */
  cp.spawnSync(STUB, ['agents', '--json'], { encoding: 'utf8', windowsHide: true });
  seed([WARM_NAME]);
  const warm = await remove.restartAsync(WARM_NAME, 'account', { platform: 'win32' });
  say('warm-up: the first async restart ran', warm.outcome === remove.OUTCOME.RESTARTED, warm.outcome + (warm.because ? ': ' + warm.because : ''));

  /* ---- Arm A: the async restart, three agents in a row, as an account move runs them ---- */
  seed(ASYNC_NAMES);
  /* Each task's definition must parse as an agent's (or it is never remembered, and every read re-asks). Read with the
     UNCACHED taskSpec, so the cache stays cold: an account move re-registers each task (create.setAccount -> install ->
     forgetTaskSpec) right before restarting it, so a move's restarts always start with the definition forgotten. Review
     round 4 found the previous version warmed it here, which hid the one sync read per agent a real move made. */
  const specs = ASYNC_NAMES.map((n) => job.taskSpec(n));
  say('setup: each task definition parses as an agent task (read uncached, so arm A starts cold, as after a move)',
    specs.every((r) => r && r.known === true && r.registered === true && r.spec && r.spec.name),
    specs.map((r, i) => ASYNC_NAMES[i] + '=' + (r && r.known ? 'known ' + (r.spec && r.spec.name) : 'unknown (' + (r && r.because) + ')')).join(', '));
  const fromA = calls.length, stubA = stubRuns();
  let last = Date.now(), maxGap = 0;
  const probe = setInterval(() => { const now = Date.now(); maxGap = Math.max(maxGap, now - last); last = now; }, 5);
  const t0 = Date.now();
  const outcomes = [];
  let allRestarted = true;
  for (const name of ASYNC_NAMES) {
    const out = await remove.restartAsync(name, 'account', { platform: 'win32' });
    if (out.outcome !== remove.OUTCOME.RESTARTED) allRestarted = false;
    outcomes.push(name + '=' + out.outcome + (out.outcome === remove.OUTCOME.RESTARTED ? '' : ' (' + out.because + ')'));
  }
  const tookA = Date.now() - t0;
  /* The last agent's tail runs with no timer turn after its last read; count it, or a block there is never seen. */
  await sleep(50);
  maxGap = Math.max(maxGap, Date.now() - last);
  clearInterval(probe);
  say('async: every agent restarted', allRestarted, outcomes.join(', '));
  say('async: the stub `claude agents --json` really ran during the move, through execFile', stubRuns() - stubA === ASYNC_NAMES.length && count(fromA, 'claude', false) >= ASYNC_NAMES.length,
    'runs ' + (stubRuns() - stubA) + ', async ' + count(fromA, 'claude', false));
  /* At least one per agent: endSteps and startSteps clear the presence memo, so each agent's job lookup asks again. */
  say('async: real schtasks /Query calls were made, at least one per agent', count(fromA, 'query', false) >= ASYNC_NAMES.length,
    'async ' + count(fromA, 'query', false) + ' for ' + ASYNC_NAMES.length + ' agents');
  say('async: no schtasks /Query through execFileSync', count(fromA, 'query', true) === 0,
    'sync ' + count(fromA, 'query', true) + (count(fromA, 'query', true) ? ', from ' + callers(fromA, 'query') : ''));
  say('async: no `claude agents --json` through execFileSync', count(fromA, 'claude', true) === 0, 'sync ' + count(fromA, 'claude', true));
  /* Any other command started synchronously would hold the thread too, and could stay under the gap limit unseen. */
  say('async: no other command started synchronously', count(fromA, 'other', true) === 0,
    'sync ' + count(fromA, 'other', true) + ', async ' + count(fromA, 'other', false) + (count(fromA, 'other', true) ? ', from ' + callers(fromA, 'other') : ''));
  say('async: the board thread was never held for ' + LAG_LIMIT_MS + ' ms (longest gap between 5 ms probe ticks)', maxGap < LAG_LIMIT_MS,
    'longest gap ' + maxGap + ' ms over a move of ' + tookA + ' ms');

  /* ---- Arm B, the control: the sync restart, on other agents never queried (no presence memo; the live read is uncached). ---- */
  seed(SYNC_NAMES);
  remove.setRunner(() => ({ ok: true, stdout: '' }));   // the sync restart's /End, /Run and taskkill, faked as in the unit test's control
  const fromB = calls.length, stubB = stubRuns();
  const held = [];
  /* The same 5 ms probe as arm A, so the control also shows the instrument arm A's verdict rests on can see a block. */
  let lastB = Date.now(), maxGapB = 0;
  const probeB = setInterval(() => { const now = Date.now(); maxGapB = Math.max(maxGapB, now - lastB); lastB = now; }, 5);
  await sleep(20);
  for (const name of SYNC_NAMES) {
    const s = Date.now();
    const out = remove.restart(name, 'restart', { platform: 'win32' });
    held.push(Date.now() - s);
    if (out.outcome !== remove.OUTCOME.RESTARTED) say('control: ' + name + ' restarted', false, out.outcome + ': ' + out.because);
    await sleep(20);   // a timer turn after each restart, so the probe records each block
  }
  maxGapB = Math.max(maxGapB, Date.now() - lastB);
  clearInterval(probeB);
  say('control: the sync restart read `claude agents --json` synchronously', count(fromB, 'claude', true) >= SYNC_NAMES.length && stubRuns() - stubB === SYNC_NAMES.length,
    'sync ' + count(fromB, 'claude', true) + ', stub runs ' + (stubRuns() - stubB));
  say('control: the sync restart asked schtasks /Query synchronously', count(fromB, 'query', true) >= 1, 'sync ' + count(fromB, 'query', true));
  say('control: the sync restart held the thread for at least the stub\'s ' + STUB_DELAY_MS + ' ms (so the probe above could have seen it)',
    Math.max(...held) >= STUB_DELAY_MS, 'held ' + held.join(', ') + ' ms');
  say('control: the 5 ms probe saw that block (longest gap at least ' + STUB_DELAY_MS + ' ms)', maxGapB >= STUB_DELAY_MS, 'longest gap ' + maxGapB + ' ms');
}

main()
  .catch((e) => { say('the run finished', false, e && e.stack ? e.stack : String(e)); })
  .finally(() => {
    try { deleteTasks(); } catch { /* the runner is thrown away anyway */ }
    for (const n of ALL) { try { disruption.clear(n); } catch { /* best effort */ } }
    console.log(fails ? 'FAILED: ' + fails : 'ALL PASS');
    process.exit(fails ? 1 : 0);
  });
