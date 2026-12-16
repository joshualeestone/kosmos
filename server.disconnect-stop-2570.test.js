'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #2570: DISCONNECT AND STOP. Option 2 from #1659.
 *
 * #1659 shipped the safe half: an account with agents on it REFUSES to
 * disconnect, and names them. This adds the useful half behind an explicit
 * `stopAgents` flag, so one press stops those agents and disconnects the
 * account instead of sending the person off to stop each one by hand.
 *
 * 🛑 THE FIRST ARM IS A CONTROL, AND IT IS THE MOST IMPORTANT ONE. The whole
 * design rests on the default request being unchanged. An arm that only proved
 * the new flag works would pass just as happily on a route that had started
 * stopping agents whether or not anyone asked.
 *
 * 🔑 WHY THIS FILE RUNS THE SERVER IN-PROCESS AND INJECTS A RUNNER, unlike its
 * #1659 sibling which spawns a sandboxed subprocess. Under `DRY_RUN` alone,
 * `engine/remove.js` short-circuits EVERY command (`run()` returns success
 * without executing) and `recordRemoval` returns true without writing. So a
 * subprocess suite can never produce a real stop: every outcome is PARTIAL,
 * the tmux fake's kill and look-again branches are never reached, and the
 * "you can restore them" promise can only be asserted as a substring of a
 * sentence rather than as the removal record that makes it true.
 *
 * `removal.setRunner` intercepts at the same seam production uses, so the stop
 * is real: `removed.json` is written, and the arms below assert it. DRY_RUN
 * stays armed underneath as the fail-safe -- with a runner installed `run()`
 * never reaches it, but if the runner were ever missing the suite dry-runs
 * instead of stopping the operator's own agents.
 *
 *   node --test server.disconnect-stop-2570.test.js
 */

const os = require('node:os');
const { skipOnWin32 } = require('./test-support/skip-on-win32');   // kosmos#8378: the tmux stop and the bash sign-in mocks
const jobfix = require('./test-support/jobfixture');   // #5432: the agent's job as this platform writes it (plist / systemd unit)
const fs = require('node:fs');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-stop-2570-'));
const HOME = nodePath.join(SANDBOX, 'home');
const LAUNCH = nodePath.join(SANDBOX, 'launch');
const WORKERS = nodePath.join(SANDBOX, 'workers');
const DATA = nodePath.join(SANDBOX, 'data');
const PANES = nodePath.join(SANDBOX, 'panes.txt');
for (const d of [HOME, LAUNCH, WORKERS, DATA]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(PANES, '');

/* Every root sandboxed BEFORE any require, the same discipline server.connect.test.js
   states: several engines fix their paths at load, and one unsandboxed root makes the
   suite decide from the operator's real fleet. */
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;   // kosmos#8378: os.homedir() reads USERPROFILE on Windows, where HOME is not asked
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = DATA;
process.env.AGENT_WORKFORCE_WORKERS = WORKERS;
process.env.AGENT_WORKFORCE_LAUNCH = LAUNCH;
// #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too (a sandboxed board without it refuses
// every systemd call, so a create ends partial on a Linux runner). macOS and Windows never read it.
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = nodePath.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = PANES;
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./engine/store');
const { start, server } = require('./server');
const { eventually } = require('./test-support/eventually');
const removal = require('./engine/remove');
const create = require('./engine/create');

/* kosmos#8378: on Windows the roster is the PANES file handed to the board through the pane source the Windows board
   itself uses (status.setPaneSource), because the fake tmux that reads it elsewhere is a shebang script, which Windows
   cannot run. The same lines reach the same parser. macOS and Linux still read it through the fake tmux, as before. */
if (process.platform === 'win32') require('./engine/status').setPaneSource(() => fs.readFileSync(PANES, 'utf8'));

const REMOVED_JSON = nodePath.join(SANDBOX, 'data', store.APP, 'removed.json');

let base;
test.before(async () => {
  await start(0);
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => {
  /* Clearing the runner re-arms dry-run (remove.js:96), so the process cannot
     end up in a state where a stray call reaches a real launchctl. */
  removal.setRunner(null);
  if (procs) procs.stop();   // kosmos#8456: win32stop's own seams back, and the state files it wrote gone
  unwatchActs();   // And the scheduler watch this file set at load
  try { server.close(); } catch { /* already down */ }
  // kosmos#8456: and this file's sandbox, which it made and nothing else removes.
  require('./test-support/remove-tree').removeTree(SANDBOX);
});

/* The injected runner. It answers the four commands a removal actually makes.
   `sessionsStillAlive` is what makes a PARTIAL producible on purpose: the
   look-again after the kill is the check that decides REMOVED versus PARTIAL,
   and a route that skipped the kill would leave the session alive here. */
let sessionsStillAlive = new Set();
let calls = [];
/* kosmos#8456: on Windows the running agent is a process, not a pane. The stop reaches it through engine/win32stop.js
   (the live list, `taskkill /PID <pid> /T /F`, and a look at whether the pid is still there) and reaches its job through
   the Task Scheduler, so both stand-ins from test-support/jobfixture are installed, and both report into `calls` the
   way the runner above does on a Mac: the scheduler's acts as `schtasks <args>`, and the table's kills and looks as
   `taskkill.exe /PID <pid> /T /F` and `alive <pid>`. Its reads (/Query) are not acts, as tmux's and launchctl's reads
   never reach the runner here either. A survivor (markSurvivor) means the same there: the kill answers SUCCESS and
   the process is still there when it is looked at again. */
const procs = process.platform === 'win32' ? jobfix.win32Processes({ onCall: (line) => calls.push(line) }) : null;
const SCHEDULER_ACTS = new Set(['/Change', '/End', '/Run', '/Create', '/Delete']);
const unwatchActs = procs ? jobfix.watchScheduler((a) => { if (SCHEDULER_ACTS.has(a[0])) calls.push(['schtasks', ...a].join(' ')); }) : () => {};
/* An agent whose kill does not take: tmux still has its session when it is asked again (the runner above), and on
   Windows its process is still in the table (kosmos#8456). Cleared for every arm by installRunner. */
function markSurvivor(name) {
  sessionsStillAlive.add(name);
  if (procs) procs.survive(name);
}
function installRunner() {
  sessionsStillAlive = new Set();
  calls = [];
  if (procs) {
    procs.calls.length = 0;
    procs.reset();   // kosmos#8456: a fresh fleet per arm, as the pane list below is (no agent, task or survivor left over)
  }
  /* 🛑 THE PANE LIST IS TRUNCATED PER ARM, NOT APPENDED TO. Appending made every
     arm inherit every earlier arm's agents, and the enumeration is fail-closed:
     ONE undiagnosable agent anywhere makes `complete` false for every account,
     so the fail-closed fixture silently turned all seven arms after it into the
     same "could not check" answer. They failed loudly here, which is luck; an
     arm asserting a 400 would have passed for the wrong reason. */
  fs.writeFileSync(PANES, '');
  removal.setRunner((file, args) => {
    calls.push([file, ...(args || [])].join(' '));
    const verb = (args || [])[0];
    if (verb === 'has-session') {
      const target = String((args || [])[2] || '').replace(/^=/, '');
      return sessionsStillAlive.has(target)
        ? { ok: true, stdout: '' }               // still there: the stop is a PARTIAL
        : { ok: false, code: 1 };                // gone: tmux answers 1, which is success here
    }
    return { ok: true, stdout: '' };
  });
}

function readRemoved() {
  try { return JSON.parse(fs.readFileSync(REMOVED_JSON, 'utf8')); } catch { return []; }
}
/* One line of `calls` (`<program> <args...>`, as the stand-ins log it) as the program and its arguments. */
function act(line, program, want) {
  const [first, ...args] = String(line).split(' ');
  return first === program && jobfix.argsMatch(args, want);
}
/* The acts a stop of `name` is made of, as `calls` records them on this platform: switch the job off, end it, end the
   agent's session, and look again. On a Mac launchctl and tmux; on Linux systemctl and tmux; kosmos#8456: on Windows the
   Scheduled Task's /Change /DISABLE and /End, `taskkill /PID <pid> /T /F` on the agent's process, and the look at
   whether that pid is still there (`pid` is the one agentOn gave it). */
function stopActs(name, pid) {
  if (process.platform === 'win32') {
    const tn = require('./engine/win32job').taskName(name);
    return {
      /* Matched as the verb, the /TN or /PID value and the flags, in any order (jobfix.argsMatch). */
      disable: (c) => act(c, 'schtasks', { first: '/Change', values: { '/TN': tn }, flags: ['/DISABLE'] }),
      unload: (c) => act(c, 'schtasks', { first: '/End', values: { '/TN': tn } }),
      unloadSaid: 'the scheduled task was never ended',
      kill: (c) => act(c, 'taskkill.exe', { values: { '/PID': pid }, flags: ['/T', '/F'] }),
      lookAgain: (c) => c === `alive ${pid}`,
    };
  }
  const linux = process.platform === 'linux';
  const DISABLE = linux ? new RegExp(`systemctl --user disable kosmos-agent-${name}\\.service`) : new RegExp(`launchctl disable .*${name}`);
  const UNLOAD = linux ? new RegExp(`systemctl --user stop kosmos-agent-${name}\\.service`) : new RegExp(`launchctl bootout .*${name}`);
  return {
    disable: (c) => DISABLE.test(c),
    unload: (c) => UNLOAD.test(c),
    unloadSaid: linux ? 'the unit was never stopped' : 'the launchd job was never booted out',
    kill: (c) => new RegExp(`kill-session -t =${name}`).test(c),
    lookAgain: (c) => new RegExp(`has-session -t =${name}`).test(c),
  };
}

/* kosmos#8456: a stop reported for a running agent left no process behind. On Windows the stand-in table is
   asked; a Mac's stop is checked by its kill and look-again in `calls`, and the tmux stub keeps no process list. */
function assertProcessGone(name) {
  if (!procs) return;
  assert.equal(procs.pidOf(name), null, `${name} is still running after the answer said it was stopped`);
  // And its ownership row forgotten with it (win32stop forgets the session it ended).
  assert.deepEqual(procs.rowsOf(name), [], `${name}'s ownership row was never forgotten after its stop`);
}

function removedNames() {
  const list = readRemoved();
  return (Array.isArray(list) ? list : []).map((r) => r && r.name).filter(Boolean);
}

async function del(provider, body) {
  const res = await fetch(`${base}/api/accounts/${provider}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { json = null; }
  return { code: res.status, json };
}

function claudeAccount(label) {
  const dir = nodePath.join(HOME, '.claude-' + label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: label + '@example.com' } }));
  return dir;
}
function codexAccount(label) {
  const dir = nodePath.join(HOME, '.codex-' + label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-test-' + label }));
  return dir;
}

/* A running agent: a launch file naming the account, and a live pane.
   🛑 THE CLAIM DEFAULTS TO THE SESSION'S OWN NAME, WHICH IS WHAT MAKES THE PANE
   OURS. `isNamedOurs` is true only when the tmux claim equals the pane's name; a
   pane with an EMPTY claim belongs to a stranger and the removal correctly
   refuses to touch it. The #1659 fixtures leave it empty because they only need
   the agent ENUMERATED, never stopped. */
function agentOn(name, configDir, runner, claim) {
  const fleet = require('./test-support/fleet');
  fs.mkdirSync(nodePath.join(WORKERS, name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name),
    jobfix.jobFor(name, '/bin/claude', '/bin/tmux', null, configDir, runner), 'utf8');
  fs.appendFileSync(PANES,
    fleet.line({ session: name, claim: claim === undefined ? name : claim }) + '\n');
  assert.ok(fs.existsSync(jobfix.jobPath(name)),
    'the seeded launch file is missing, so every assertion below would be right for the wrong reason');
  /* kosmos#8456: on Windows the pane line above is the roster, and the agent behind it is a process: running now, in
     the process table (its ownership row, a live entry and its pid), which is what a Windows stop finds and ends. */
  if (procs) assert.equal(procs.pidOf(name), null, `${name} is already running from an earlier arm, so this arm would read its agent`);
  return procs ? procs.start(name, runner).pid : null;
}

/* Registered but NOT running: a launch file and a profile, no pane. The
   #1693/#1697 union means these block a disconnect exactly as a running agent
   does, so they are a real case rather than a convenience. */
function registeredNotRunning(name, configDir, runner) {
  fs.mkdirSync(nodePath.join(WORKERS, name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name),
    jobfix.jobFor(name, '/bin/claude', '/bin/tmux', null, configDir, runner), 'utf8');
  const profiles = nodePath.join(DATA, store.APP, 'profiles');
  fs.mkdirSync(profiles, { recursive: true });
  fs.writeFileSync(nodePath.join(profiles, name + '.json'), JSON.stringify({ name }));
}

/* ── the control ─────────────────────────────────────────────────────────── */

test('#2570 CONTROL: with no stopAgents the route still REFUSES and names the agent, exactly as #1659 shipped', async () => {
  installRunner();
  const dir = claudeAccount('busy');
  agentOn('marlowe', dir, 'claude');
  const r = await del('claude', { dir });
  assert.equal(r.code, 400, 'the default must be unchanged. body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.usedBy, ['marlowe']);
  assert.match(String(r.json.error), /marlowe is set up to run on this account/);
  assert.ok(!('stopped' in r.json), 'nothing may report a stop when nobody asked for one');
  /* 🔑 AND NOT `notStopped` EITHER, which is the half that discriminates. A route
     that ignored the flag and always stopped could still answer 400 and still
     name `usedBy`; only the presence of a stop REPORT tells the two apart. */
  assert.ok(!('notStopped' in r.json), 'the stop loop ran without being asked');
  assert.deepEqual(calls, [], 'the runner was called, so something tried to stop an agent unasked');
  assert.ok(fs.existsSync(dir), 'and the account is still there');
});

/* ── the feature ─────────────────────────────────────────────────────────── */

test('#2570: with stopAgents the agent is really stopped and the account IS disconnected', async () => {
  installRunner();
  const dir = claudeAccount('busy2');
  const pid = agentOn('spade', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.forgotten, true);
  assert.deepEqual(r.json.stopped, ['spade'], 'the answer must name who was stopped');
  assertProcessGone('spade');
  assert.ok(!fs.existsSync(dir), 'the account directory did not move, so the stop bought nothing');
  /* THE STOP IS REAL, not a reported one. Both halves of the primitive ran. #5500: on Linux the job is a systemd
     unit, disabled and then stopped (remove.js's Linux ops), in the same order. kosmos#8456: on Windows the job is a
     Scheduled Task, switched off (/Change /DISABLE) and then ended (/End), in the same order; the agent is a process,
     ended with taskkill on its pid, and the look-again asks whether that pid is still there. */
  const acts = stopActs('spade', pid);
  assert.ok(calls.some(acts.disable), 'the job was never disabled');
  assert.ok(calls.some(acts.unload), acts.unloadSaid);
  const killAt = calls.findIndex(acts.kill);
  assert.ok(killAt >= 0, 'the session was never killed');
  assert.ok(calls.slice(killAt + 1).some(acts.lookAgain),
    'nothing looked again after the kill, so a reported stop was never verified');
  const disableAt = calls.findIndex(acts.disable);
  const bootoutAt = calls.findIndex(acts.unload);
  assert.ok(disableAt >= 0 && disableAt < bootoutAt,
    'bootout ran before disable, so KeepAlive can revive the job it just stopped');
});

/* 🔑 THE SENTENCE IS PART OF THE FEATURE, AND THE RECORD IS WHAT MAKES IT TRUE.
   A stop the person cannot undo is a different product from one they can. */
test('#2570: the stopped agent is on the removed list, which is what the answer promises', async () => {
  installRunner();
  const dir = claudeAccount('busy3');
  agentOn('archer', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.match(String(r.json.because), /archer was stopped first/);
  assertProcessGone('archer');
  assert.match(String(r.json.because), /put it back from the removed list once you add this account again under the same name/);
  assert.ok(removedNames().includes('archer'),
    'the answer says the agent can be restored, and no removal record was written, so it cannot be');
  /* And the original disconnect sentence survives: the stop note is APPENDED,
     never a replacement. Losing "nothing was deleted" would be the more
     alarming half going missing. */
  assert.match(String(r.json.because), /nothing was deleted/);
});

test('#2570: two agents are both stopped, and both are named', async () => {
  installRunner();
  const dir = claudeAccount('crowded');
  registeredNotRunning('wolfe', dir, 'claude');
  registeredNotRunning('goodwin', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual([...r.json.stopped].sort(), ['goodwin', 'wolfe']);
  assert.match(String(r.json.because), /2 agents were stopped first \(/);
  assert.match(String(r.json.because), /put them back from the removed list once you add this account again under the same name/);
});

/* ── the guards ──────────────────────────────────────────────────────────── */

/* 🛑 THE LOAD-BEARING ONE. `complete === false` means we do not know which
   agents are on this account. Stopping a GUESSED set is worse than refusing:
   the agent we missed goes on running against a directory renamed out from
   under it, which is the #1659 hazard the refusal exists to prevent. */
test('#2570 FAIL-CLOSED: an unreadable launch file refuses and stops NOBODY, even with stopAgents', async () => {
  installRunner();
  const fleet = require('./test-support/fleet');
  const dir = claudeAccount('guarded');
  fs.appendFileSync(PANES, fleet.line({ session: 'ghost', claim: 'ghost' }) + '\n');
  fs.mkdirSync(nodePath.join(WORKERS, 'ghost'), { recursive: true });
  // A DIRECTORY where the launch file should be: readJob throws, jobMissing says
  // it is not simply absent, so `complete` goes false.
  fs.mkdirSync(jobfix.jobPath('ghost'), { recursive: true });
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'it must REFUSE. body: ' + JSON.stringify(r.json));
  assert.match(String(r.json.error), /could not check which agents/,
    'and it must say it could not LOOK, not that a stop failed');
  assert.ok(!('stopped' in r.json), 'no stop may be reported from an uncertain enumeration');
  assert.deepEqual(calls, [], 'the stop loop ran on a set we could not enumerate');
  assert.ok(!removedNames().includes('ghost'), 'an agent was recorded as removed on the path that must not act');
  assert.ok(fs.existsSync(dir), 'refusing means nothing moved');
  /* Undo the undiagnosable agent. It is not scoped to this account: `complete`
     is a property of the whole enumeration, so leaving it behind would make
     every later arm answer "could not check" no matter what it was testing. */
  fs.rmSync(jobfix.jobPath('ghost'), { recursive: true, force: true });
});

/* 🛑 A PARTIAL means the launchd job was disabled but the shut-down could not be
   CONFIRMED, so the agent may still be live. Renaming its account out from under
   it is the exact #1659 hazard, so a PARTIAL is a failure and not "mostly
   stopped". Produced deliberately here: the injected runner reports the session
   still alive when the removal looks again after the kill. */
test('#2570 PARTIAL: a stop that could not be confirmed leaves the account CONNECTED', async () => {
  installRunner();
  const dir = claudeAccount('halfway');
  agentOn('quirke', dir, 'claude');
  markSurvivor('quirke');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.notStopped.map((x) => x.outcome), ['partial'],
    'the fixture stopped producing a PARTIAL, so this arm is no longer about what it says');
  assert.deepEqual(r.json.stopped, []);
  assert.ok(fs.existsSync(dir), 'THE ACCOUNT MUST STILL BE CONNECTED while an agent may be live on it');
  /* 🛑 AND IT MUST NOT SAY "nothing was changed", WHICH IS WHAT IT USED TO SAY.
     On a PARTIAL the launchd job IS disabled and the removed-list record IS
     written before the look-again fails, so the agent's card has left the board
     and it is on the removed list. This arm asserted the code and the arrays and
     never the sentence, which is how that claim survived.
     ⚠️ The engine's own per-agent reason is what reaches the screen, because the
     page renders `error` and never reads `notStopped[].because`. */
  assert.doesNotMatch(String(r.json.error), /nothing was changed/,
    'a PARTIAL disabled the job and wrote a removal record, so nothing-was-changed is false');
  assert.match(String(r.json.error), /^This account was left connected\. quirke: /,
    'the engine per-agent reason did not reach the sentence the page renders');
  assert.match(String(r.json.error), /put it back from the removed list/,
    'the person is not told the agent is on the removed list, which it is');
});

test('#2570 REFUSED: an agent the primitive will not touch leaves the account CONNECTED, and is named', async () => {
  installRunner();
  const dir = claudeAccount('stubborn');
  // A pane whose claim names somebody else: `isNamedOurs` is false, so the
  // removal plan refuses rather than killing a stranger's session.
  agentOn('borrowed', dir, 'claude', 'some-other-machine');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, [], 'nothing stopped, so nothing may be claimed as stopped');
  assert.deepEqual(r.json.notStopped.map((x) => x.name), ['borrowed'], 'the person needs the NAME');
  assert.match(String(r.json.error), /could not stop borrowed/);
  assert.ok(fs.existsSync(dir), 'THE ACCOUNT MUST STILL BE CONNECTED: an agent is still live on it');
});

/* 🛑 THE DRY-RUN ARM, and it is the reason this file injects a runner at all.
   With no runner, `remove()` answers REMOVED having executed nothing and
   written no record. A route that trusted that outcome would clear `usedBy` and
   go on to a REAL rename, taking the account out from under agents that are
   still running, and then tell the person they can restore them. */
test('#2570: a "removed" from commands that never ran is not a stop, and the account is left alone', async () => {
  removal.setRunner(null);          // re-arms dry-run (remove.js:96)
  calls = [];
  fs.writeFileSync(PANES, '');
  const dir = claudeAccount('dryrun');
  /* 🛑 REGISTERED-BUT-NOT-RUNNING, AND THE CHOICE IS THE WHOLE ARM. A RUNNING
     agent under dry-run comes back PARTIAL, because the look-again after the
     kill answers "still there" and the removal will not claim an unverified
     kill. PARTIAL is refused by the outcome check one line up, so this arm
     would go green with the dry-run guard DELETED, and its `/dry-run/` match
     would be satisfied by markDryRun's own appended sentence rather than by
     the guard's. Measured: with `agentOn` here, removing the guard left all
     twelve arms green. An agent with no session has no session to end, so
     dry-run produces a real REMOVED, which is the one outcome that lies and
     the only one that reaches the guard. */
  registeredNotRunning('lamb', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'a dry-run stop was accepted as real. body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, []);
  assert.deepEqual(r.json.notStopped.map((x) => x.name), ['lamb']);
  /* 🔑 WHICH HALF OF THE GUARD THIS ARM PROVES, stated rather than blurred.
     `removal.commandsAreReal()` is false here for the SECOND reason, not the
     first: no runner is installed, and live execution is not armed in this
     process because server.js arms it inside `if (require.main === module)` and
     the suite REQUIRES the module. That is the path a top-level `dryRun` marker
     never covers (`markDryRun` marks only the DRY_RUN-flag path), and it is
     therefore the one a route could not otherwise see.

     ⚠️ THE OTHER HALF IS NOT COVERED HERE AND CANNOT BE. `markDryRun` marks only
     when no runner is installed, and with no runner `commandsAreReal()` already
     answers false, so the two conditions are mutually exclusive in this harness.
     Both are reachable in production (a real board arms live execution, and an
     operator can still set AGENT_WORKFORCE_DRY_RUN in its environment), which is
     why the guard tests both. */
  assert.equal(removal.commandsAreReal(), false,
    'commands would really run here, so this arm is not about a stop that never happened');
  assert.equal(String(r.json.notStopped[0].because),
    'no command actually ran, so nothing was stopped',
    'the reason is not the guard\'s, so this arm may be passing on an adjacent string');
  assert.equal(r.json.notStopped[0].outcome, removal.OUTCOME.REMOVED,
    'the underlying outcome must be the lying REMOVED; anything else and the guard was never reached');
  assert.equal(r.json.notStopped[0].verified, false, 'the verdict field must be the thing that refused it');
  /* 🛑 AND `recorded` MUST BE FALSE HERE, WHICH IS THE HALF THIS HARNESS CAN
     PROVE. The two fake-success paths differ in whether they leave a trace: under
     DRY_RUN with no runner `recordRemoval` returns early and writes nothing,
     while a MISSED live-execution opt-in writes the removed-list record and
     revokes the agent's token. Both answer REMOVED and unverified, so the
     sentence keys on this flag. If it were true here, a dry-run stop would tell
     the person their agent had been taken off the board when it had not.
     ⚠️ THE OTHER HALF IS UNREACHABLE IN THIS HARNESS, BY THE ENGINE'S OWN
     DESIGN: `setDryRun(false)` throws unless a runner is installed, and
     `setRunner(null)` re-arms dry-run, so "no runner AND not dry-run" cannot be
     constructed here. That interlock exists to stop a test stopping the
     operator's real agents, and it is worth more than the arm it costs. What is
     unpinned is therefore the WORDING of the recorded case, not the flag that
     selects it. */
  assert.equal(r.json.notStopped[0].recorded, false,
    'a dry-run stop wrote no record, so it must not be reported as taken off the board');
  assert.match(String(r.json.error), /nothing was changed/,
    'with no record written, nothing-was-changed is the true sentence here');
  assert.ok(fs.existsSync(dir), 'THE ACCOUNT MUST STILL BE THERE: nothing was actually stopped');
});

/* ⚠️ THE QUIET-SUCCESS BRANCH, which is the one place a real stop could go
   unmentioned. Both engines answer `{ok: true, forgotten: false}` for an account
   that is not there, and the page renders `because` and never reads the
   `stopped` array, so a person whose agents were really just stopped would see
   only "That account was already gone from this computer." Reachable exactly as
   documented: a launch file naming a directory that has since gone. */
test('#2570: an account that was already gone still SAYS the agents were stopped', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.claude-ghosted');   // never created
  registeredNotRunning('sherlock', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.forgotten, false, 'this arm is about the quiet-success branch');
  assert.deepEqual(r.json.stopped, ['sherlock']);
  assert.match(String(r.json.because), /already gone from this computer/, 'the engine sentence must survive');
  assert.match(String(r.json.because), /sherlock was stopped first/,
    'the page renders `because` only, so a stop the sentence omits is a stop nobody is told about');
  /* And NOT the re-add condition, which is what was nonsense here: there is no
     account to add again under the same name. */
  assert.doesNotMatch(String(r.json.because), /under the same name/,
    'it promises a way back that names re-adding an account that was never there');
});

test('#2570: stopAgents is inert when no agent is on the account', async () => {
  installRunner();
  const dir = claudeAccount('lonely');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.forgotten, true);
  assert.ok(!('stopped' in r.json),
    'an empty stop list must not add a sentence about agents to an account that had none');
  assert.deepEqual(calls, [], 'nothing should have been stopped');
});

/* #2684: THE DEFAULT `.claude` IS REMOVABLE NOW, and the agents guard still
   gates it. Removing the primary connection clears ONLY the `oauthAccount` key
   from <HOME>/.claude.json (identity) and leaves the `.claude` dir + every other
   key intact -- so the running-agents refusal is the guard that matters, not a
   blanket default refusal. Two arms: without `stopAgents` a live agent refuses
   the removal and NOBODY is stopped (the pre-flight non-acting property survives,
   now via the agents guard rather than a default guard); with `stopAgents` the
   agent is stopped and the identity is cleared while the dir survives. This is
   Josh's #2684 use case: move/stop the agents, then delete the original. */
test('#2684: the default .claude refuses removal while an agent runs on it, stopping NOBODY', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  // The DEFAULT's identity lives BESIDE the dir (configFile: <HOME>/.claude.json),
  // not inside it -- so list() sees the default and the stop is available.
  fs.writeFileSync(nodePath.join(HOME, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' }, numStartups: 9 }));
  agentOn('holmes', dir, 'claude');
  const r = await del('claude', { dir }); // no stopAgents
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.match(String(r.json.error), /holmes is set up to run on this account/,
    'the refusal names the agent, not a blanket default refusal');
  assert.deepEqual(calls, [], 'nobody stopped without stopAgents');
  assert.ok(!removedNames().includes('holmes'), 'and none was written to the removed list');
  assert.ok(fs.existsSync(dir), 'the default folder is untouched');
  assert.ok(JSON.parse(fs.readFileSync(nodePath.join(HOME, '.claude.json'), 'utf8')).oauthAccount,
    'the identity is intact on a refusal');
});

test('#2684: the default .claude is removed by clearing ONLY its oauth identity once its agent is stopped', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.claude');
  fs.mkdirSync(nodePath.join(dir, 'projects'), { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'projects', 'keep.jsonl'), '{"kept":true}\n');
  // identity + unrelated config BESIDE the dir, at <HOME>/.claude.json.
  fs.writeFileSync(nodePath.join(HOME, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' }, numStartups: 9, mcpServers: { x: { command: 'y' } } }));
  registeredNotRunning('holmes', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'the default is removable once its agent is stopped. body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['holmes'], 'the agent was really stopped and named');
  const after = JSON.parse(fs.readFileSync(nodePath.join(HOME, '.claude.json'), 'utf8'));
  assert.ok(!('oauthAccount' in after), 'ONLY the oauth identity is cleared');
  assert.equal(after.numStartups, 9, 'unrelated config preserved');
  assert.deepEqual(after.mcpServers, { x: { command: 'y' } }, 'MCP config preserved');
  assert.ok(fs.existsSync(dir), 'the .claude dir survives (Claude Code home + any shared history)');
  assert.equal(fs.readFileSync(nodePath.join(dir, 'projects', 'keep.jsonl'), 'utf8'), '{"kept":true}\n',
    'history under the dir is untouched');
});

/* #2684 COVERAGE: a PRODUCTION-shape default agent has NO config dir in its launch
   file (create.js writes `isDefault ? null : dir`), so `readJob().configDir` is
   null and the route attributes it to the default ONLY via the `onIt = home ?
   path=== : isDefault` fallback (server.js ~6012). Every other arm here seeds
   `configDir === dir`, which exercises the path-compare arm and leaves the fallback
   untested -- so `: isDefault` -> `: false` would pass green while the default's
   running-agents guard silently stopped firing in production (the "working agent
   behaves like a blank one" hazard). This arm seeds the null-configDir shape and
   pins that the default's guard fires. */
test('#2684: a default agent with NO configDir is attributed to the default (the isDefault fallback), so disconnect refuses without stopAgents', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(HOME, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }));
  agentOn('mycroft', null, 'claude'); // null configDir == a default agent (no CLAUDE_CONFIG_DIR)
  const r = await del('claude', { dir }); // no stopAgents
  assert.equal(r.code, 400, 'a default with a running default agent must refuse. body: ' + JSON.stringify(r.json));
  assert.match(String(r.json.error), /mycroft is set up to run on this account/,
    'the null-configDir default agent was NOT attributed to the default: the isDefault fallback is broken');
  assert.deepEqual(calls, [], 'nobody stopped without stopAgents');
  assert.ok(JSON.parse(fs.readFileSync(nodePath.join(HOME, '.claude.json'), 'utf8')).oauthAccount,
    'identity intact on the refusal');
});

/* 🛑 THE REFUSAL THE PRE-FLIGHT STRUCTURALLY CANNOT SEE. The engine's identity
   guard ("that is not a Claude account on this computer") sits AFTER its agents
   guard in all four functions, and cannot be hoisted: `identityOf` answers null
   for a missing directory too, so moving it above the existence check would turn
   "already gone" into "not an account". So a directory that exists with an
   account-shaped name but no credential would have had every agent on it stopped
   before the refusal arrived. Reachable when a credential is removed out from
   under still-registered agents. The route asks `list()` instead, which is the
   engine's own answer to the same question. */
test('#2570: a directory that is not an account stops NOBODY, even with stopAgents', async () => {
  installRunner();
  // Account-shaped name, real directory, NO credential file: `list()` omits it
  // and the engine's identity guard refuses it, but only after its agents guard.
  const dir = nodePath.join(HOME, '.claude-hollow');
  fs.mkdirSync(dir, { recursive: true });
  registeredNotRunning('adler', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(calls, [],
    'AGENTS WERE STOPPED FOR A DIRECTORY THAT WAS NEVER AN ACCOUNT');
  assert.ok(!removedNames().includes('adler'), 'and none was written to the removed list');
  assert.ok(!('stopped' in r.json), 'no stop may be reported');
  assert.ok(fs.existsSync(dir), 'nothing was renamed or deleted');
  /* The sentence is the AGENTS refusal, not the identity one, and that is the
     documented trade: clearing `usedBy` to get the better sentence would rely on
     guard ordering that has been wrong three times on this branch, and the
     failure mode there is a real rename under live agents. Pinned so the trade is
     visible rather than assumed. */
  assert.match(String(r.json.error), /adler is set up to run on this account/,
    'if this is now the identity sentence, the route started clearing usedBy: re-read the trade');
});

/* 🛑 A FAILURE AFTER THE STOP SUCCEEDED. Every one of these four paths used to
   answer with the engine's sentence alone, so the person was told the account
   was untouched while N of their agents had just been stopped, with nothing on
   screen saying so. Forced here by filling every name `forgetAccount` would move
   the account to, which is a real refusal it carries for exactly this reason. */
test('#2570: when the account operation fails AFTER the stop, the answer says the agents are stopped', async () => {
  installRunner();
  const dir = claudeAccount('boxedin');
  registeredNotRunning('lestrade', dir, 'claude');
  // `.removed-claude-boxedin`, then -2 .. -499: the loop gives up at 500.
  fs.mkdirSync(nodePath.join(HOME, '.removed-claude-boxedin'), { recursive: true });
  for (let n = 2; n < 500; n += 1) {
    fs.mkdirSync(nodePath.join(HOME, `.removed-claude-boxedin-${n}`), { recursive: true });
  }
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['lestrade'],
    'the answer does not say which agents are already stopped, so the person cannot act on it');
  /* 🛑 THE WHOLE SENTENCE, NOT TWO SUBSTRINGS. This arm used to match
     /could not find a free name/ and /lestrade was already stopped/ separately,
     and both matched while the text BETWEEN them was a run-on: the engine's
     reason has no trailing stop, so the join read "...to move that account to
     lestrade was already stopped", which sounds like the account was being moved
     TO an agent. Two passing substring matches cannot see the sentence they sit
     in; only reading it whole can. */
  assert.equal(String(r.json.error),
    'we could not find a free name to move that account to. lestrade was already stopped, '
    + 'and it is still stopped. You can put it back from the removed list.',
    'the joined sentence is not what a person would read');
  assert.ok(fs.existsSync(dir), 'the account is still connected, which is what the refusal says');
});

/* 🛑 THE MIXED CASE, which is the only shape the failure sentence has when one
   agent stops and one does not, and it was the one sentence of the four with no
   test at all. It also read "Put the stopped ones back ... or stop the rest
   yourself" with exactly one agent on each side. */
test('#2570: one stopped and one not names BOTH agents, singular', async () => {
  installRunner();
  const dir = claudeAccount('mixed');
  registeredNotRunning('watson', dir, 'claude');        // stops cleanly
  agentOn('mycroft', dir, 'claude', 'another-machine'); // not ours: the primitive refuses
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['watson']);
  assert.deepEqual(r.json.notStopped.map((x) => x.name), ['mycroft']);
  assert.equal(String(r.json.error),
    'We stopped watson but could not stop mycroft, so this account was left connected. '
    + 'Put watson back from the removed list. Stop mycroft yourself and try again.',
    'the mixed-case sentence is not what a person would read');
  assert.ok(fs.existsSync(dir), 'an agent may still be live on it, so it stays connected');
});

/* 🛑 A PARTIAL AND A REFUSAL IN ONE BATCH, WITH NOTHING FULLY STOPPED. This is
   the branch that names the partial agent's own reason, and its first version
   mapped over the partials ALONE, so the refused agent vanished from the only
   field the page renders. `notStopped` carried both and nothing reads it. */
test('#2570: a PARTIAL and a REFUSAL in one batch names BOTH, not just the partial', async () => {
  installRunner();
  const dir = claudeAccount('twoways');
  agentOn('holmes2', dir, 'claude');                    // will go PARTIAL
  markSurvivor('holmes2');
  agentOn('mycroft2', dir, 'claude', 'someone-elses');  // not ours: REFUSED
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, [], 'this arm is about the nothing-fully-stopped branch');
  assert.deepEqual([...r.json.notStopped.map((x) => x.outcome)].sort(), ['partial', 'refused'],
    'the fixture stopped producing one of each, so this arm is no longer about what it says');
  assert.match(String(r.json.error), /holmes2: /, 'the partial agent and its reason must be named');
  assert.match(String(r.json.error), /We could not stop mycroft2 at all/,
    'THE REFUSED AGENT VANISHED from the only field the page renders');
});

test('#2684: the Claude DELETE door removes the default by clearing its identity, keeping the folder', async () => {
  installRunner();
  /* kosmos#10943: an earlier test here removed this same default account, and a removal is remembered on purpose (the
     same account written back stays hidden). This test is about a fresh default, so it starts with none recorded. */
  require('./engine/accounts').clearRemovedDefault();
  const dir = nodePath.join(HOME, '.claude');
  fs.mkdirSync(nodePath.join(dir, 'projects'), { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'projects', 'keep.jsonl'), '{"kept":true}\n');
  fs.writeFileSync(nodePath.join(HOME, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' }, numStartups: 3 }));
  fs.writeFileSync(nodePath.join(dir, '.credentials.json'), 'made-up-11291');
  registeredNotRunning('mycroft', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true, remove: true });
  assert.equal(r.code, 200, 'the default is deletable via the remove door once its agent is stopped. body: ' + JSON.stringify(r.json));
  assert.equal(r.json.removed, true, 'removed');
  assert.match(String(r.json.because), /main Claude connection is removed/,
    'the delete-door message says the folder + history are kept, not that history goes with it');
  /* kosmos#11291: the Delete door leaves Claude's saved sign-in too, so neither its sentence nor the stopped agent's
     way back may say that the sign-in was cleared. */
  assert.match(String(r.json.because), /This does not sign Claude out: its saved sign-in stays on this computer/);
  assert.match(String(r.json.because), /it runs on the main folder, whose account you just removed, so give it another Claude account first\./);
  assert.doesNotMatch(String(r.json.because), /cleared/);
  assert.equal(fs.readFileSync(nodePath.join(dir, '.credentials.json'), 'utf8'), 'made-up-11291', 'the saved sign-in is untouched');
  const after = JSON.parse(fs.readFileSync(nodePath.join(HOME, '.claude.json'), 'utf8'));
  assert.ok(!('oauthAccount' in after), 'identity cleared');
  assert.equal(after.numStartups, 3, 'unrelated config preserved');
  assert.ok(fs.existsSync(dir), 'the .claude dir survives the DELETE door too');
  assert.equal(fs.readFileSync(nodePath.join(dir, 'projects', 'keep.jsonl'), 'utf8'), '{"kept":true}\n',
    'history kept');
});

/* #2684: THE OpenAI DELETE DOOR CAN DELETE ITS DEFAULT NOW. Unlike Claude, an
   OpenAI account's identity and config live inside its own `.codex` dir and
   disconnect already moves the whole default dir aside, so delete is the same
   whole-dir rmSync for the default as for a secondary -- gated by the same
   running-agents guard. Two arms mirror the Claude pair: a registered agent
   refuses without stopAgents (nobody stopped); with stopAgents the agent is
   stopped and the default `.codex` is deleted. */
test('#2684: the OpenAI default .codex refuses deletion while an agent is registered on it', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.codex');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-test-default' }));
  registeredNotRunning('codexdefault', dir, 'codex');
  const r = await del('openai', { dir, remove: true }); // no stopAgents
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.match(String(r.json.error), /codexdefault is set up to run on this account/,
    'the refusal names the agent, not a blanket default refusal');
  assert.deepEqual(calls, [], 'nobody stopped without stopAgents');
  assert.ok(!removedNames().includes('codexdefault'));
  assert.ok(fs.existsSync(dir), 'the default account is untouched on a refusal');
});

test('#2684: the OpenAI default .codex is deleted once its registered agent is stopped', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.codex');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-test-default' }));
  registeredNotRunning('codexdefault', dir, 'codex');
  const r = await del('openai', { dir, stopAgents: true, remove: true });
  assert.equal(r.code, 200, 'the default is deletable once its agent is stopped. body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['codexdefault'], 'the agent was stopped and named');
  assert.ok(!fs.existsSync(dir), 'the default .codex dir is deleted');
});

/* 🛑 STOPPED + PARTIAL, which is the mixed shape that had no arm. The mixed
   branch used to tell the person to "stop the rest yourself and try again" for
   an agent whose job is ALREADY disabled and which is ALREADY on the removed
   list, describing state they can see as untrue. Only the nothing-fully-stopped
   branch had been fixed for that. */
test('#2570: stopped plus PARTIAL does not tell you to go and stop the partial yourself', async () => {
  installRunner();
  const dir = claudeAccount('halfmixed');
  registeredNotRunning('bell', dir, 'claude');   // stops cleanly
  agentOn('moriarty', dir, 'claude');            // running, and the kill is unconfirmable
  markSurvivor('moriarty');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['bell']);
  assert.deepEqual(r.json.notStopped.map((x) => x.outcome), ['partial'],
    'the fixture stopped producing stopped+PARTIAL, so this arm is no longer about what it says');
  assert.match(String(r.json.error), /Put bell back from the removed list\./);
  assert.doesNotMatch(String(r.json.error), /Stop moriarty yourself/,
    "moriarty's job is already disabled and it is on the removed list; this tells the person to redo it");
  assert.match(String(r.json.error), /moriarty: we stopped moriarty from starting again/,
    "the engine's own reason for the partial did not reach the sentence the page renders");
});

/* 🔑 A PIN ON AN ORDERING THE ROUTE DEPENDS ON, IN ANOTHER MODULE. The
   disconnect-and-stop pre-flight learns the engine's non-agents refusals by
   calling it with a NON-EMPTY `usedBy`, which means it can only ever see checks
   that run BEFORE the agents guard. The OpenAI reauth refusal used to sit after
   it, so a stopAgents request against an account with a sign-in in flight
   stopped every agent and only then refused.

   ⚠️ ASSERTED ON THE SOURCE. Since #5994 the account's OWN reauth is no longer such a
   refusal, and the last test in this file drives one through this route with a mock
   codex. This pin stays for every other hold, which still refuses ahead of the agents
   guard. It goes red if anybody moves either guard back. */
test('#2570: every OpenAI refusal that ignores the agents runs BEFORE the agents guard', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'engine', 'openaiaccounts.js'), 'utf8');
  for (const fn of ['function forgetAccount(dir, usedBy) {', 'function removeAccount(dir, usedBy) {']) {
    const start = src.indexOf(fn);
    assert.ok(start > 0, `${fn} moved or was renamed; restate this pin`);
    const body = src.slice(start, start + 6000);
    const reauth = body.indexOf('activeChatgptDirs.has(clean)');
    const agents = body.indexOf('const agents = (Array.isArray(usedBy)');
    assert.ok(reauth > 0 && agents > 0, `${fn}: could not find both guards, so this pin proves nothing`);
    assert.ok(reauth < agents,
      `${fn}: the sign-in-in-progress refusal (any hold but the account's own reauth, #5994) sits AFTER the agents guard, so #2570's `
      + 'pre-flight cannot see it and will stop every agent on the account before learning '
      + 'the operation was refused');
  }
});

/* 🛑 CONSENT: THE SET NAMED AND THE SET ACTED ON MUST MATCH. The confirm names
   the agents from the first refusal; the route re-enumerates at press time. An
   agent created on the account in between would otherwise be stopped having
   never been shown to anybody. */
test('#2570: an agent the confirm never named is REFUSED, not swept along', async () => {
  installRunner();
  const dir = claudeAccount('newcomer');
  registeredNotRunning('hastings', dir, 'claude');
  registeredNotRunning('japp', dir, 'claude');       // appeared after the confirm
  // The page would have named only `hastings` on the first refusal.
  const r = await del('claude', { dir, stopAgents: true, stopNames: ['hastings'] });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.consentStale, true, 'the page needs a flag to know it may re-offer');
  assert.match(String(r.json.error), /japp is also set up to run on this account now/);
  assert.match(String(r.json.error), /you were not asked about it/);
  assert.deepEqual([...r.json.usedBy].sort(), ['hastings', 'japp'],
    'the answer must carry the CURRENT set, or the re-offer names the stale one again');
  assert.deepEqual(calls, [], 'NOBODY may be stopped on a consent mismatch, including the named one');
  assert.ok(fs.existsSync(dir));
});

/* 🛑 THE DELETE DOOR'S consent-stale SENTENCE MUST NOT SAY "disconnect". It is
   the one sentence that reaches a screen on the irreversible path, and it
   hardcoded the softer verb while its three siblings all branched. */
test('#2570: the DELETE door consent refusal says what pressing again will really do', async () => {
  installRunner();
  const dir = claudeAccount('doomedset');
  registeredNotRunning('marlowe3', dir, 'claude');
  registeredNotRunning('spade3', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true, remove: true, stopNames: ['marlowe3'] });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.consentStale, true);
  assert.match(String(r.json.error), /Press again to delete this account for good and stop it too/,
    'the delete door tells the person the next press DISCONNECTS, when it deletes for good');
  assert.doesNotMatch(String(r.json.error), /Press again to disconnect/);
  assert.deepEqual(calls, []);
  assert.ok(fs.existsSync(dir));
});

/* When the route declines to stop for a directory that is not one of the
   engine's accounts, it must SAY so to the page, or the page offers a confirm
   that can never succeed and the person can repeat it forever. */
test('#2570: a stop the route will not attempt is flagged so the page cannot re-offer it', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.claude-hollow2');
  fs.mkdirSync(dir, { recursive: true });
  registeredNotRunning('adler2', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.stopUnavailable, true,
    'without this the page re-arms an offer that can never succeed');
  assert.deepEqual(calls, []);
});

test('#2570: naming the whole set proceeds, so the consent check is not just a wall', async () => {
  installRunner();
  const dir = claudeAccount('agreed');
  registeredNotRunning('poirot2', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true, stopNames: ['poirot2'] });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['poirot2']);
});

/* A board API caller that sends no names is unchanged, deliberately: `stopAgents`
   alone is a complete request and demanding a list would break every caller that
   is not this page. */
test('#2570 CONTROL: a caller that sends no stopNames is not held to a consent set', async () => {
  installRunner();
  const dir = claudeAccount('nonames');
  registeredNotRunning('lecoq', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['lecoq']);
  assert.ok(!('consentStale' in r.json));
});

/* ── the other three doors ───────────────────────────────────────────────── */

/* #2264 put DELETE behind the same route. It is strictly more dangerous than a
   disconnect, so assert the pairing rather than assuming the shared code path. */
test('#2570: the DELETE door honours stopAgents, and does NOT promise a restore', async () => {
  installRunner();
  const dir = claudeAccount('doomed');
  agentOn('maigret', dir, 'claude');
  const r = await del('claude', { dir, stopAgents: true, remove: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.removed, true);
  assert.deepEqual(r.json.stopped, ['maigret']);
  assertProcessGone('maigret');
  assert.ok(!fs.existsSync(dir), 'the account was not deleted');
  /* 🛑 THE SENTENCE MUST DIFFER FROM THE DISCONNECT DOOR'S. The account
     directory is GONE, so restoring the agent would re-enable a launchd job
     whose config dir does not exist, and a fresh sign-in makes a
     differently-named directory anyway. */
  /* `/put it back|restore/i`, matching the OpenAI sibling. A bare /restore/i
     CANNOT return the dangerous answer here: the disconnect door's copy says
     "you can put it back from the removed list" and contains no "restore", so
     the assertion passed whatever this door did. */
  assert.doesNotMatch(String(r.json.because), /put it back|restore/i,
    'the delete door promises a way back that cannot work');
  assert.match(String(r.json.because), /needs a different one before it can start again/);
});

test('#2570: the OpenAI route stops its own agents the same way', async () => {
  installRunner();
  const dir = codexAccount('busy');
  const pid = agentOn('poirot', dir, 'codex');
  const r = await del('openai', { dir, stopAgents: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.stopped, ['poirot'], 'the OpenAI door must not be the one that still refuses');
  assertProcessGone('poirot');
  assert.match(String(r.json.because), /put it back from the removed list once you add this account again under the same name/);
  assert.ok(removedNames().includes('poirot'), 'no removal record, so the restore promise is false here too');
  /* kosmos#8456: on Windows a codex agent is found through the codex live list, not `claude agents --json`, so a stop
     that could not see it would answer "already gone" and still be recorded. The kill and its look-again are what
     show it was found and ended. Windows only: the Mac's codex agent is a tmux pane like any other. */
  if (procs) {
    const acts = stopActs('poirot', pid);
    const killAt = calls.findIndex(acts.kill);
    assert.ok(killAt >= 0, 'the codex agent was never killed, so the stop could not see it running');
    assert.ok(calls.slice(killAt + 1).some(acts.lookAgain), 'nothing looked again after the kill');
  }
});

/* Delete is the more dangerous door, and it was covered on one provider only.
   The `restorable=false` copy branch and the OpenAI removeAccount pairing are
   what this adds. */
test('#2570: the OpenAI DELETE door honours stopAgents, and does NOT promise a restore', async () => {
  installRunner();
  const dir = codexAccount('doomed');
  registeredNotRunning('lupin', dir, 'codex');
  const r = await del('openai', { dir, stopAgents: true, remove: true });
  assert.equal(r.code, 200, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.removed, true);
  assert.deepEqual(r.json.stopped, ['lupin']);
  assert.ok(!fs.existsSync(dir), 'the account was not deleted');
  assert.doesNotMatch(String(r.json.because), /put it back|restore/i,
    'the OpenAI delete door promises a way back that cannot work');
  assert.match(String(r.json.because), /needs a different one before it can start again/);
});

/* 🛑 THREE BEHAVIOURS WERE PINNED ON THE CLAUDE ROUTE ONLY, and the ~100-line
   gate is duplicated verbatim into both. This file's own stated hazard is that
   two spellings of one thing fail asymmetrically, so the OpenAI copy gets its
   own arms for consent staleness, the unavailable flag, and the post-stop
   failure join. */
test('#2570 OpenAI: an agent the confirm never named is REFUSED there too', async () => {
  installRunner();
  const dir = codexAccount('newcomer');
  registeredNotRunning('codexa', dir, 'codex');
  registeredNotRunning('codexb', dir, 'codex');
  const r = await del('openai', { dir, stopAgents: true, stopNames: ['codexa'] });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.consentStale, true);
  assert.match(String(r.json.error), /codexb is also set up to run on this account now/);
  assert.deepEqual(calls, [], 'nobody may be stopped on a consent mismatch');
  assert.ok(fs.existsSync(dir));
});

test('#2570 OpenAI: a directory that is not an account is flagged unavailable there too', async () => {
  installRunner();
  const dir = nodePath.join(HOME, '.codex-hollow');
  fs.mkdirSync(dir, { recursive: true });     // account-shaped, no auth.json
  registeredNotRunning('codexghost', dir, 'codex');
  const r = await del('openai', { dir, stopAgents: true });
  assert.equal(r.code, 400, 'body: ' + JSON.stringify(r.json));
  assert.equal(r.json.stopUnavailable, true);
  assert.deepEqual(calls, []);
  assert.ok(!removedNames().includes('codexghost'));
});

test('#2570 CONTROL: the OpenAI route with no flag still refuses and names the agent', async () => {
  installRunner();
  const dir = codexAccount('busy2');
  agentOn('marple', dir, 'codex');
  const r = await del('openai', { dir });
  assert.equal(r.code, 400, 'the OpenAI default must be unchanged too. body: ' + JSON.stringify(r.json));
  assert.deepEqual(r.json.usedBy, ['marple']);
  assert.ok(!('notStopped' in r.json), 'the stop loop ran on the OpenAI route without being asked');
  assert.deepEqual(calls, [], 'the runner was called, so something tried to stop an agent unasked');
  assert.ok(fs.existsSync(dir));
});

/* #5994 end to end through this route: an account whose own "Sign in again" was left unfinished. Without stopAgents the
   request is refused and cancels nothing; with stopAgents the agent is stopped, the account is deleted, and the abandoned
   sign-in is cancelled rather than refusing the delete after the agent was already stopped. */
test('#5994: disconnect-and-stop on an account with its own unfinished Sign in again stops, deletes and cancels', { skip: skipOnWin32('it runs a #!/bin/bash sign-in mock directly by its shebang line, which Windows cannot do') }, async () => {
  installRunner();
  const openai = require('./engine/openaiaccounts');
  const slotsBefore = new Set(fs.readdirSync(HOME).filter((n) => /^\.codex-work/.test(n)));
  const ourSlots = () => fs.readdirSync(HOME).filter((n) => /^\.codex-work/.test(n) && !slotsBefore.has(n));
  const dir = nodePath.join(HOME, '.codex-reauth5994');
  fs.mkdirSync(dir, { recursive: true });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const idToken = `${b64({ alg: 'none' })}.${b64({ email: 'r5994@example.com' })}.`;
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken } }));
  const mock = nodePath.join(SANDBOX, 'codex-reauth-5994.sh');
  fs.writeFileSync(mock, '#!/bin/bash\necho "Sign in at https://auth.openai.com/device and enter code WXYZ-1234"\nexec sleep 30\n');
  fs.chmodSync(mock, 0o755);
  const started = openai.startChatgptLogin({ codexBin: mock, mode: 'browser', reauthDir: dir });
  assert.equal(started.ok, true, started.because);
  try {   // from here on, any failure still cancels the sign-in below
    // the sign-in is under way (its URL printed) before the first request. #5727: wait for the
    // state to leave 'starting'; non-throwing like the old loop, the assert below is the check.
    await eventually(() => openai.chatgptLoginStatus(started.sessionId).state, (s) => s !== 'starting', { timeoutMs: 4000, stepMs: 25 }).catch(() => {});
    assert.equal(openai.chatgptLoginStatus(started.sessionId).state, 'awaiting-browser');
    registeredNotRunning('reauth5994', dir, 'codex');
    // CONTROL, without stopAgents: refused, names the agent, and the sign-in is NOT cancelled. (That the #2570
    // pre-flight inside the next request cancels nothing is pinned at engine level, where it is observable.)
    const refused = await del('openai', { dir, remove: true });
    assert.equal(refused.code, 400, JSON.stringify(refused.json));
    assert.match(String(refused.json.error), /reauth5994 is set up to run on this account/);
    assert.notEqual(openai.chatgptLoginStatus(started.sessionId).state, 'cancelled', 'a refused call cancelled the sign-in');
    assert.ok(fs.existsSync(dir));
    // The real call.
    const r = await del('openai', { dir, stopAgents: true, remove: true });
    assert.equal(r.code, 200, 'the abandoned sign-in still blocked the delete. body: ' + JSON.stringify(r.json));
    assert.deepEqual(r.json.stopped, ['reauth5994']);
    assert.ok(!fs.existsSync(dir), 'the account was not deleted');
    assert.equal(openai.chatgptLoginStatus(started.sessionId).state, 'cancelled');
  } finally {
    openai.cancelChatgptLogin(started.sessionId);
  }
  // let the killed child exit so nothing outlives this test. #5727: wait for the slots to drain;
  // non-throwing like the old loop, the assert below is the check.
  await eventually(() => ourSlots(), (s) => s.length === 0, { timeoutMs: 4000, stepMs: 25 }).catch(() => {});
  assert.deepEqual(ourSlots(), [], 'the cancelled sign-in never exited');
});

/* #6000 end to end through the Grok route (the #5994 shape; this route has no stopAgents): an account whose own "Sign
   in again" was left unfinished. With an agent on the account the request is refused and cancels nothing; once the agent
   is gone the delete goes ahead and the abandoned sign-in is cancelled instead of refusing the delete. */
test('#6000: the Grok route deletes an account with its own unfinished Sign in again and cancels it; refused with an agent on it', { skip: skipOnWin32('it runs a #!/bin/bash sign-in mock directly by its shebang line, which Windows cannot do') }, async () => {
  installRunner();   // a clean pane list and runner, as every arm here (one undiagnosable agent anywhere fails closed)
  const grok = require('./engine/grokaccounts');
  const slotsBefore = new Set(fs.readdirSync(HOME).filter((n) => /^\.grok-work/.test(n)));
  const ourSlots = () => fs.readdirSync(HOME).filter((n) => /^\.grok-work/.test(n) && !slotsBefore.has(n));
  const dir = nodePath.join(HOME, '.grok-reauth6000');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ 'https://auth.x.ai::u1': { email: 'r6000@example.com', refresh_token: 'OLD' } }));
  const mock = nodePath.join(SANDBOX, 'grok-reauth-6000.sh');
  fs.writeFileSync(mock, '#!/bin/bash\nprintf "\\n  https://accounts.x.ai/oauth2/device?user_code=QWER-TYUI\\n\\n  QWER-TYUI\\n\\n"\nexec sleep 30\n');
  fs.chmodSync(mock, 0o755);
  const started = grok.startGrokLogin({ grokBin: mock, reauthDir: dir });
  assert.equal(started.ok, true, started.because);
  try {   // from here, so a setup failure still cancels the sign-in and removes the agent (as #5994's route test)
    // the sign-in is under way (its code printed) before the first request. #5727: wait for the
    // userCode to appear; non-throwing like the old loop, the assert below is the check.
    await eventually(() => grok.grokLoginStatus(started.sessionId).userCode, (c) => !!c, { timeoutMs: 4000, stepMs: 25 }).catch(() => {});
    assert.ok(grok.grokLoginStatus(started.sessionId).userCode, 'the mock sign-in never printed its code');
    registeredNotRunning('reauth6000', dir, 'grok');
    // CONTROL: an agent on the account, so the request is refused, names it, and the sign-in is NOT cancelled.
    const refused = await del('grok', { dir, remove: true });
    assert.equal(refused.code, 400, JSON.stringify(refused.json));
    assert.match(String(refused.json.error), /reauth6000 is set up to run on this account/);
    assert.notEqual(grok.grokLoginStatus(started.sessionId).state, 'cancelled', 'a refused call cancelled the sign-in');
    assert.ok(fs.existsSync(dir));
    // The agent is removed (its job and profile gone); now the delete goes ahead and cancels the abandoned sign-in.
    fs.rmSync(jobfix.jobPath('reauth6000'), { force: true });
    fs.rmSync(nodePath.join(DATA, store.APP, 'profiles', 'reauth6000.json'), { force: true });
    fs.rmSync(nodePath.join(WORKERS, 'reauth6000'), { recursive: true, force: true });
    const r = await del('grok', { dir, remove: true });
    assert.equal(r.code, 200, 'the abandoned sign-in still blocked the delete. body: ' + JSON.stringify(r.json));
    assert.ok(!fs.existsSync(dir), 'the account was not deleted');
    assert.equal(grok.grokLoginStatus(started.sessionId).state, 'cancelled');
    assert.deepEqual(calls, [], 'the runner was called: this route has no stopAgents, so nothing may stop an agent');
  } finally {
    grok.cancelGrokLogin(started.sessionId);
    fs.rmSync(jobfix.jobPath('reauth6000'), { force: true });
    fs.rmSync(nodePath.join(DATA, store.APP, 'profiles', 'reauth6000.json'), { force: true });
    fs.rmSync(nodePath.join(WORKERS, 'reauth6000'), { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // let the killed child exit so nothing outlives this test. #5727: wait for the slots to drain;
  // non-throwing like the old loop, the assert below is the check.
  await eventually(() => ourSlots(), (s) => s.length === 0, { timeoutMs: 4000, stepMs: 25 }).catch(() => {});
  assert.deepEqual(ourSlots(), [], 'the cancelled sign-in never exited');
});
