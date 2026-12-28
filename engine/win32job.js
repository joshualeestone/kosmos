'use strict';
/**
 * The Windows analog of a launchd job: a Scheduled Task per agent.
 *
 * 🛑 WHAT launchd GAVE THE MAC FOR FREE, and what has to be earned here.
 * `create.js` writes a `.plist` with `RunAtLoad` (start at login), `KeepAlive`
 * (respawn on any exit) and `ThrottleInterval=30`. Windows has none of that, so
 * the two halves are split by where each belongs:
 *
 *      RunAtLoad ............ THIS module (an at-logon Scheduled Task)
 *      KeepAlive + Throttle .. engine/win32supervisor.js (the loop, in code)
 *
 * The task starts ONE supervisor per agent at logon; the supervisor keeps that
 * agent alive while the box is up. Neither half covers for the other, and the
 * seam is where the platforms genuinely differ rather than where it was
 * convenient.
 *
 * 🔑 STOP IS A JOB-LEVEL ACT, NOT A KILL -- the distinction Splinter's write-up
 * turns on, and the one that makes "stopped" mean anything. On the Mac a DEATH
 * leaves the job loaded so KeepAlive respawns it; a deliberate STOP is
 * `launchctl bootout` + `launchctl disable`, a persisted per-user override that
 * survives the next login. Here: killing the agent process is a death (the
 * supervisor restarts it, which is correct), and stopping means DISABLING THE
 * TASK. Anything that only killed processes would be undone at the next logon,
 * which is precisely the bug the Mac's ordering comment warns about.
 *
 * ⚠️ AN AT-LOGON TASK NEEDS A LOGIN, and so does launchd's RunAtLoad -- it is a
 * per-user agent, not a system daemon. A box that reboots to a locked login
 * screen brings back no fleet on either platform until somebody signs in. Stated
 * here because "survives a reboot" is exactly the claim people will read into
 * this file, and it is true only once a user logs in.
 */

const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const win32anchor = require('./win32anchor');
const launchidentity = require('./launchidentity');
const liveExec = require('./live-execution');

/* One namespace so a person reading Task Scheduler can see what these are, and
   so `list()` can find ours without guessing. The Mac's serviceLabel plays the
   same role. */
const TASK_PREFIX = 'Kosmos\\agent-';
/* kosmos#10188: a SANDBOXED board's agents (a test's or a check's throwaway store, see guardBoot) live in a folder of
   their own. The person's board lists `Kosmos\` with the plain query and never reads the task line, so a throwaway
   board's agents sharing that folder appeared on the person's roster for as long as their tasks existed (seen on the
   Windows PC 12-05: zz9087a and zz9087b from an isolated 0.8.48 board). A sibling folder, not a subfolder, so no
   query of `Kosmos\` can reach it. The product's names and its listing are exactly what they were. */
const SANDBOX_TASK_PREFIX = 'KosmosSandbox\\agent-';
/* The prefix this process names its agents' tasks with: the sandbox folder for a sandbox that names its own anchor, else
   the person's. The fail-closed sandbox ('': its anchor cannot be told from the person's, #9557) keeps the person's
   folder: it registers none, lists none and acts on none there already, so its folder changes nothing it does, and a
   product ever misjudged as one would still find the person's agents by name, as before kosmos#10188. */
function taskPrefix() {
  return prefixFor(guardBoot());
}
/* The one rule, from a guardBoot answer already read, so the roster (folderRowsNow) and the names cannot disagree. */
function prefixFor(boot) {
  return boot ? SANDBOX_TASK_PREFIX : TASK_PREFIX;
}
/* The Task Scheduler folder a prefix names, as a query names it (`Kosmos\`, `KosmosSandbox\`). */
function folderOf(prefix) {
  return prefix.split('\\')[0] + '\\';
}

/* 🔑 KEYED BY WORLD (#1704 / #2828). A task name is machine-wide, but an agent
   belongs to one Kosmos, so a named world's agent is `Kosmos\agent-<name>+<world>`
   and the default world's is unchanged. The world is this process's own
   (launchidentity.currentWorldId: the board's booted world, or the agent's), so
   every caller that names a task by agent name -- install, disable, enable, end,
   start, remove, presence, and remove.js / delete-leftover.js through here --
   reaches THIS world's task and can never reach another Kosmos's agent of the
   same name. */
function taskName(agentName, worldId) {
  const world = worldId === undefined ? launchidentity.currentWorldId() : worldId;
  return taskPrefix() + launchidentity.launchKey(agentName, world);
}

/* kosmos#8454: the file Task Scheduler keeps a registered task in, the Windows sibling of the macOS plist and the Linux
   unit (linuxjob.unitPath). Its time is when the job last changed: registering with /Create /F, which every rewrite of
   an agent's job does (a move between accounts included), rewrites it (measured: a re-registration 3 s later moved it
   3 s). Switching the task off or on (/Change /DISABLE, /ENABLE: a stop, a start, a world switch, a put-back) rewrites
   it too (measured: 3 s each), while /Run does not; so on Windows those also count as a change, and a reader that filters
   by this time hides more than the macOS and Linux arms do, never less. The registering user owns the file, so a board
   that is not elevated can read its time. A sandboxed board
   (AGENT_WORKFORCE_LAUNCH) keeps its tasks folder in the sandbox, as linuxjob does its units, and never stats the real
   one. */
function taskFilePath(agentName, worldId) {
  const root = process.env.AGENT_WORKFORCE_LAUNCH
    ? path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'win32-tasks')
    : path.join(process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows', 'System32', 'Tasks');
  return path.join(root, ...taskName(agentName, worldId).split('\\'));
}

/* The command seam. Tests replace it; production shells schtasks. Returns
   { ok, out } and never throws, so every caller can report rather than unwind. */
let runFn = null;
/**
 * 🛑 #2717: A TASK'S DEFINITION, REMEMBERED. The argument line is immutable for the
 * life of a registration; only `install` (`/Create /F`) and `remove` (`/Delete`)
 * change it. So this caches the answer to "what did this task record" (its
 * runner, model, account dir, binary), never anything that moves under a
 * registered task -- whether an account directory still EXISTS is checked live
 * by the caller on every ask.
 *
 * Why it is worth caching at all: reading a task shells `schtasks /Query /XML`,
 * and two readers ask on the board's five-second poll, once per agent:
 * `/api/removed` through `configDirFor` (one spawn per removed agent), and every
 * `create.readJob` caller on the status path through `cachedTaskSpec`
 * (`accountForAgent`, `status.readCodexSession`). Uncached that is one process
 * spawn per agent, every five seconds, forever. On darwin the same questions are
 * cheap plist reads, which is why the first instance went unnoticed: the
 * accepted-cost note on #2615 was measured on the Mac.
 *
 * 🔑 ONE CACHE FOR BOTH READERS, deliberately. It started as a configDir-only
 * cache; when `readJob` gained its win32 arm the alternative was a second cache
 * of the same `/Query /XML` answer with its own busting rules, which is two
 * derivations of one fact (convention 5). `configDirFor` is now a projection of
 * the remembered spec.
 *
 * ⚠️ ONLY A `known` ANSWER IS CACHED. A read that failed (`known: false`) is a
 * statement about the moment, not about the task; caching it would turn one
 * transient schtasks failure into a permanently disarmed safety check, or a
 * setter that refuses forever.
 *
 * ⚠️ AND IT IS BUSTED WHERE THE CACHED ANSWER CAN CHANGE: `install` (a
 * re-registered agent can carry a different account, model or runner), `remove`,
 * and -- since #3013 -- `disable`/`enable`. The cached spec now also carries the
 * task's `<Settings><Enabled>` flag (for the trust-card enabled gate, so one cached
 * read yields both the config and a locale-safe enabled state with no per-poll
 * spawn), and `/Change /DISABLE|/ENABLE` flips exactly that flag. So disable/enable
 * MUST forget the entry or the cached enabled state would go stale -- the freshness
 * a switch-flip requires. They still cannot move the argv, so the config half is
 * unaffected either way.
 */
const TASK_SPEC_CACHE = new Map();
/* kosmos#9403 review 4: moves on every forget, so an async read in flight across a re-registration does not remember the
   definition it read before it (cachedTaskSpecAsync). Per task (review 5: one shared counter let any other agent's
   forget drop this one's read), plus one for the runner swap's whole-cache clear. */
const SPEC_GENERATION = new Map();
let SPEC_CLEARS = 0;
const specGeneration = (tn) => SPEC_CLEARS + ':' + (SPEC_GENERATION.get(tn) || 0);
function forgetTaskSpec(name, worldId) {
  const tn = taskName(name, worldId);
  SPEC_GENERATION.set(tn, (SPEC_GENERATION.get(tn) || 0) + 1);
  TASK_SPEC_CACHE.delete(taskName(name, worldId));
  SWITCH_SEEN.delete(taskName(name, worldId));   // kosmos#8417: switchedOffNames' remembered switch, the same rule
}
/* 🔑 ONE WRITER, so "which answers are cacheable" is decided in a single place.
   Every read goes through it, failures included, which keeps the `known === true`
   test LOAD-BEARING: delete it and the arm asserting "a failed read is never
   cached" goes red (an earlier version routed only successes here, which left
   that test vacuous).
   ⚠️ FROZEN ON THE WAY IN, spec included. Callers share the one object, so a
   caller that mutated what it got would poison every later answer. */
function rememberTaskSpec(name, worldId, answer) {
  if (answer && answer.known === true) {
    if (answer.spec) Object.freeze(answer.spec);
    TASK_SPEC_CACHE.set(taskName(name, worldId), Object.freeze(answer));
  }
  return answer;
}

/* 🔑 The runner swap clears it too. Without this a stubbed answer outlives the
   stub and the NEXT test reads the previous one's task, which is the kind of
   cross-test leak that reads as a flake rather than as a cache. It also clears
   the `runningSteps()` seams (liveness + clock), mirroring the spec-cache clear, so a
   stubbed liveness or fake clock cannot outlive the runner it was set up beside. */
function setRunner(fn) {
  runFn = typeof fn === 'function' ? fn : null;
  TASK_SPEC_CACHE.clear();
  SPEC_CLEARS += 1;
  PRESENCE_MEMO.clear();
  READS_GENERATION += 1;   // kosmos#9403: a read in flight across a seam reset is not stored after it
  FOLDER_MEMO.at = null; LIST_FAIL.at = null;   // kosmos#9998
  SWITCH_SEEN.clear();   // kosmos#8417: a stubbed task's switch must not outlive the stub either
  livenessFn = null; nowFn = null;
}

/* Whether a schtasks call made now would either go to an injected runner or is
   authorized to reach the real Task Scheduler (#1598). The same two halves as
   `remove.commandsAreReal`, for this module's own seam, which no other module can
   see. A caller about to change a task (create.js's setters re-registering one)
   asks this first and refuses rather than act unauthorized. */
function commandsAreReal() { return !!runFn || liveExec.liveExecutionAllowed(); }

/* The sentence `run` answers with when it will not spawn from a test process.
   Worded to match neither NO_SUCH_TASK nor a success, so every reader classifies
   it as "we could not look" and concludes nothing. */
const REFUSED_IN_TEST = 'schtasks is never run from a test process that has installed no runner';

/* #6183: the timeout for every schtasks.exe call this module makes -- run()'s own execFileSync and the async
   restart step generators (endSteps/startSteps), which route the command through engine/remove.js's run(), so the
   two forms share one value and cannot drift on it. */
const SCHTASKS_TIMEOUT_MS = 20000;

/* #6183: remove.js's run()/runAsync answer a step's { exec } with { ok, stdout, stderr, code }, but this module's
   parsers read `out` (the shape run() above produces). Normalize a step result to that shape so ONE parse serves
   both the sync acts and their async step twins, and they cannot drift. A failure carries stderr (then stdout);
   the exit code is preserved for parsers that read it. */
function win32StepResult(r) {
  return {
    ok: Boolean(r && r.ok),
    out: String((r && (r.ok ? r.stdout : (r.stderr || r.stdout))) || ''),
    code: r && r.code,
  };
}

/**
 * May a real schtasks be spawned from THIS process? ONE answer for every module that
 * shells schtasks (#2973: engine/win32board.js asks it too), so the reasons below
 * cannot be kept in one runner and forgotten in another -- which is what happened: the
 * board's runner had no refusal, and engine/machine.test.js read the live
 * `\Kosmos\board` task on the Windows box. Only asked once a module has found no
 * injected runner; a runner seam is always allowed.
 */
function schtasksMayRunInThisProcess() {
  return !liveExec.inTestRun();
}

function run(args) {
  /* Anything but a read may change a task, so what the reads remember goes. */
  if (!Array.isArray(args) || args[0] !== '/Query') forgetReads();
  if (runFn) return runFn(args);
  /* 🛑 A TEST PROCESS NEVER REACHES THE REAL TASK SCHEDULER, not even to read it.
     The fleet's Windows box runs the suite beside the live fleet, whose tasks
     share this namespace. Once `create.readJob` follows the platform, every Mac
     test that seeds a plist and reads it back takes the win32 arm on that box,
     and without this it would query real `Kosmos\agent-*` tasks. On a Mac this
     is behaviour-equivalent: `schtasks.exe` does not exist there, so the spawn
     already failed as ok:false.
     🛑 AND A BOARD A TEST SPAWNS IS REFUSED TOO, which is where this deliberately
     parts from live-execution's detector. Several suites stand up a real server
     with `node -e` (server.leftover-removable, server.stray-removable,
     web.not-running, server.forget-*): that child has no `--test` in its execArgv,
     so `inTestProcess()` cannot see it, and on a Windows host it read real tasks
     (measured: /Query /XML for Kosmos\agent-leftover and five more fixture names).
     live-execution keys on execArgv so a spawned server can still use launchctl
     against a sandboxed fake; nothing here can be faked that way, because
     schtasks has no sandbox, so the inherited NODE_TEST_CONTEXT, which node's
     test runner sets and nothing else does, refuses it as well. */
  if (!schtasksMayRunInThisProcess()) return { ok: false, out: REFUSED_IN_TEST };
  try {
    /* ⚠️ stderr PIPED, NOT INHERITED, and that is not tidiness. execFileSync's
       default sends the child's stderr straight to OUR stderr, so every ordinary
       miss printed `ERROR: The system cannot find the file specified.` into the
       board's log. Harmless with a handful of calls; `presence` below is asked
       once per agent by a screen that polls every five seconds, which would turn
       one honest answer into a stream of alarming lines about nothing. */
    const out = cp.execFileSync('schtasks.exe', args, {
      encoding: 'utf8', timeout: SCHTASKS_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, out: String(out || '') };
  } catch (e) {
    /* stderr FIRST: schtasks says why on stderr ("cannot find", "access is
       denied"), and that sentence is both what `presence` reads to tell an
       absent job from an unreadable one and what every `because` shows a
       person. `e.message` carries it too, behind "Command failed: schtasks.exe
       …", so it stays as the last resort rather than the first. */
    const said = (e && (e.stderr || e.stdout)) || '';
    return { ok: false, out: String(said || (e && e.message) || ''), code: (e && e.status) };
  }
}

/* kosmos#9403: run() without holding the board's thread, for the reads an account move's async restart makes (the
   job lookup). The same seam (runFn), the same test-process refusal, the same forget rule and the same answer shape as
   run() above, with execFile in place of execFileSync (and windowsHide; stdin is not read). The runner is called on a
   later microtask, never before this returns. Never rejects unless an injected runner throws, as run() would. */
function runAsync(args) {
  if (!Array.isArray(args) || args[0] !== '/Query') forgetReads();
  if (runFn) { const fn = runFn; return Promise.resolve().then(() => fn(args)); }   // the runner installed now, as run() uses
  if (!schtasksMayRunInThisProcess()) return Promise.resolve({ ok: false, out: REFUSED_IN_TEST });
  return new Promise((resolve) => {
    try {
      cp.execFile('schtasks.exe', args, { encoding: 'utf8', timeout: SCHTASKS_TIMEOUT_MS, windowsHide: true }, (e, stdout, stderr) => {
        if (!e) { resolve({ ok: true, out: String(stdout || '') }); return; }
        const said = stderr || stdout || '';   // stderr first, as run() reads it
        resolve({ ok: false, out: String(said || (e && e.message) || ''), code: typeof (e && e.code) === 'number' ? e.code : null });
      });
    } catch (e) { resolve({ ok: false, out: String((e && e.message) || ''), code: null }); }
  });
}

/* The anchor seam, alongside the command seam above and for the same reason.
   Tests replace it so a suite never copies a 92 MB interpreter, and never asks a
   Mac to write a Windows path -- both of which happen the moment `installJob` is
   driven with `platform: 'win32'` from the fleet's Macs, which is exactly how
   this branch is asserted. Production anchors for real. */
let anchorFn = null;
function setAnchorer(fn) { anchorFn = typeof fn === 'function' ? fn : null; }
function shimReadsPort(bootAt) {
  try { return String(fs.readFileSync(bootAt, 'utf8')).includes(win32anchor.BOOT_READS_PORT); } catch { return false; }
}

function anchorFor(spec) {
  return anchorFn ? anchorFn(spec) : win32anchor.ensureAnchored(spec);
}

/**
 * The command line the task runs: a node, an entry script, and the per-agent
 * facts as positional arguments.
 *
 * 🛑 BOTH PATHS MUST BE ANCHORED ONES, NOT THIS APP'S. A task is durable and this
 * app is not -- `process.execPath` and `__dirname` both resolve under the extract
 * root, which a version update replaces (engine/win32anchor.js states the whole
 * defect). `install()` below anchors them first and passes the durable pair.
 * These defaults exist so the function stays callable and testable on its own;
 * they are the EPHEMERAL answer, which is why nothing in production uses them.
 *
 * ⚠️ EVERY PATH QUOTED, because `C:\Program Files\...` is an ordinary install
 * location and an unquoted argument silently truncates at the space -- the task
 * would register fine and run the wrong thing.
 */
function taskExec(spec, env) {
  const s = spec || {};
  const node = s.node || process.execPath;
  const supervisor = s.supervisor || path.resolve(__dirname, 'win32supervisor.js');
  /* Positional and append-only; see specFromArgv. A missing middle argument is
     '-' rather than omitted, so position never shifts.

     🔑 `claudeBin` IS THE SIXTH AND IT WAS ADDED WITH 7c-2. Once the task became
     the only launcher, everything the agent needs has to survive on this line --
     and the runner's RESOLVED path did not, so a task-started agent fell back to
     a bare `claude` and quietly depended on the logon PATH. `win32launch.binFor`
     treats it as a hint rather than a contract, so a path that goes stale between
     now and some logon months from now falls back instead of stranding the agent. */
  const argv = [s.name, s.cwd, s.model || '-', s.configDir || '-', s.runner || 'claude', s.claudeBin || '-'];
  /* #1704: the seventh is the agent's Kosmos, and only a NAMED one is written, so a
     default-world task's line is exactly what it was. Exec actions carry no
     environment, so this line is the only way the world reaches the agent; the
     anchored boot shim applies it before anything loads (win32anchor.BOOT_JS). */
  const world = s.world !== undefined ? s.world : launchidentity.currentWorldId();
  if (!launchidentity.isDefaultWorld(world)) argv.push(world);
  /* kosmos#9764: the eighth is a SANDBOXED board's own data root, and only then (sandboxDataRoot), so the
     supervisor the task starts reaches the sandbox's store and not the person's. The world's place is kept
     with '-' when there is no named world, as the line is positional. */
  const dataRoot = lineDataRoot(s.dataRoot !== undefined ? s.dataRoot : sandboxDataRoot(env));
  if (dataRoot) {
    while (argv.length < 7) argv.push('-');
    argv.push(dataRoot);
    /* kosmos#10803: the ninth is that sandboxed board's own port, when it is not the default, so the agent's hooks
       report to the board that made it (the Mac's plist carries KOSMOS_PORT the same way, #577). Per agent, never in the
       anchor's shared files: a person whose real store is a chosen folder shares one anchor with every board on it. A
       board with no data root of its own shares the person's store, so its agents reporting to the default board is
       right, and nothing is added. */
    const port = linePort(s, env);
    if (port) argv.push(port);
  }
  return {
    command: node,
    args: ['"' + supervisor + '"'].concat(argv.map((a) => '"' + String(a) + '"')).join(' '),
  };
}

/* kosmos#10803: the port a task line names: the spec's own (a test), else this board's when it is not the default. */
function linePort(s, env) {
  if (s.port !== undefined) return s.port === null || s.port === '' ? '' : String(s.port);
  return win32anchor.ownBoardPort(env || process.env);
}

/* kosmos#9764 review 1: a data root as it can sit inside the line's double quotes, or null. A trailing backslash would
   escape the closing quote (`"C:\d\"` reads as `C:\d"`), so trailing separators go, and a bare drive root keeps
   one as `D:\.`. Only a full path that names its drive or a share (win32anchor.WIN_FULL_PATH). */
function lineDataRoot(v) {
  if (typeof v !== 'string' || !v || v.includes('"')) return null;
  let at = v.replace(/[\\/]+$/, '');
  if (/^[A-Za-z]:$/.test(at)) at += '\\.';
  return win32anchor.WIN_FULL_PATH.test(at) ? at : null;
}
/* kosmos#9764: the data root a task must carry so its supervisor uses this board's store: the board's own
   AGENT_WORKFORCE_DATA from before any world (a world's is taken back out, as every world shares the install's
   anchor, #1704), from the SAME environment the anchor is made with (installPlan's s.env, else this process's), and
   only where this process could reach Task Scheduler (the sandbox guard's predicate, guardBoot), so the test files
   that set their own AGENT_WORKFORCE_DATA keep the lines they pin. A real install sets none, so its line is
   unchanged; a board started with its own AGENT_WORKFORCE_DATA hands it to its agents too. A test turns this on with
   setSandboxGuard(true). */
function sandboxDataRoot(env) {
  if (!sandboxGuardForced && (runFn || !schtasksMayRunInThisProcess())) return null;
  const data = require('./worlds').preWorldEnv(env || process.env).AGENT_WORKFORCE_DATA;
  return typeof data === 'string' && data ? data : null;
}

/* XML, not a command line, so the five characters that end an element or an
   attribute cannot come from a path. `C:\a & b\node.exe` is an ordinary folder. */
function xmlEscape(v) {
  return String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/**
 * Whose logon starts this. `DOMAIN\user`, injectable so a Mac can assert it.
 *
 * ⚠️ FIELD-BY-FIELD FALLBACK TO THE REAL ENVIRONMENT, and it is load-bearing
 * rather than defensive. `install` passes the caller's `env` -- which exists so a
 * test can redirect the ANCHOR to a sandbox, and such an env carries no
 * USERNAME. Reading it wholesale produced `<UserId></UserId>`: a definition
 * schtasks rejects, from a function whose unit test passed. Caught by the test
 * asserting the trigger names a user, which is exactly the assertion that looked
 * like belt-and-braces when it was written.
 */
function taskUser(env) {
  const e = env || {};
  const p = process.env;
  const domain = e.USERDOMAIN || e.COMPUTERNAME || p.USERDOMAIN || p.COMPUTERNAME || '';
  /* 🔑 `os.userInfo()` IS THE LAST FALLBACK, AND IT IS WHAT LETS A MAC ASSERT THIS
     ARM. `USERNAME` is a Windows spelling; POSIX sets `USER`. So on the fleet's
     CI -- which is a Mac, and which drives this module with `platform: 'win32'`
     exactly as the branch's discipline requires -- `taskUser` found nothing and
     `install` refused with "we could not tell which user this computer signs in
     as". Five win32 tests were red there for that one reason, on a branch whose
     whole method is that a Mac can exercise the Windows arm.

     ⚠️ AND IT IS NOT A TEST ACCOMMODATION. `os.userInfo().username` is the account
     this process actually runs as, which is precisely what the task's principal
     and logon trigger have to name; on Windows it agrees with `USERNAME`. An env
     that carries the field still wins, so the sandbox seam (#570 defect 4, where
     an injected env with no USERNAME produced an empty `<UserId>`) is unchanged --
     this only replaces "give up" with "ask the operating system". */
  let user = e.USERNAME || p.USERNAME || '';
  if (!user) {
    try { user = (os.userInfo() || {}).username || ''; } catch { user = ''; }
  }
  if (!user) return '';
  return domain ? domain + '\\' + user : user;
}

/**
 * Wrap a task's command so it runs with NO WINDOW.
 *
 * 🛑 MEASURED 2026-09-10: a task that starts `node.exe` directly opens a visible
 * Windows Terminal window, and closing it kills the agent or board with
 * 0xC000013A, which is exactly what a person does with a stray black window. The
 * same command under `conhost.exe --headless` opens nothing. ONE wrapper for the
 * agent and the board, so the two task definitions cannot drift apart.
 *
 * ⚠️ `/End` then kills only the conhost. The node under it leaves on its own
 * through engine/win32orphan.js, so every Kosmos stop still stops.
 *
 * `SystemRoot` comes from the env passed in (then the real one), so a Mac can
 * assert the Windows shape.
 */
function headlessExec(exec, env) {
  const e = env || {};
  const root = e.SystemRoot || e.SYSTEMROOT || process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows';
  return {
    command: path.win32.join(root, 'System32', 'conhost.exe'),
    args: '--headless "' + exec.command + '" ' + exec.args,
    workingDir: exec.workingDir,
  };
}

/**
 * The task definition, as XML.
 *
 * 🛑 THIS IS NOT A STYLE CHOICE -- `/SC ONLOGON` CANNOT BE USED. Measured on a
 * real box, 2026-09-08, unelevated: `schtasks /Create /SC ONLOGON` fails with
 * "ERROR: Access is denied.", while `/SC ONCE` and `/SC MINUTE` succeed from the
 * same shell. Task creation is not the problem; that trigger is. `/SC ONLOGON`
 * builds a LogonTrigger with NO UserId, which means "at any user's logon" -- a
 * machine-wide act, so Windows requires administrator. Adding `/RU`, `/IT` or
 * dropping `/RL` does not help; all four spellings were tried and all four were
 * denied.
 *
 * 🔑 A LOGON TRIGGER SCOPED TO ONE USER NEEDS NO ELEVATION, which is also the
 * honest shape: this is launchd's RunAtLoad analog, and RunAtLoad is a per-USER
 * agent. So the trigger and the principal both name the current user, and the
 * task is created from XML. Verified unelevated end to end -- create, query,
 * disable, enable, run, end, delete.
 *
 * ⚠️ REQUIRING ADMIN WOULD HAVE BEEN A PRODUCT DEFECT, NOT AN INCONVENIENCE.
 * Kosmos is a desktop app a person runs as themselves; a fleet that could only be
 * made durable from an elevated prompt would have shipped a keep-alive that
 * silently failed for every ordinary user -- and failed at REGISTRATION, hours
 * before the logon where anyone would notice.
 *
 * `ExecutionTimeLimit PT0S` is "no limit": the supervisor is meant to run for as
 * long as the box is up, and the default three days would kill the fleet mid-week.
 * `IgnoreNew` is the multiple-instances policy that matches adopt-not-replace --
 * a second logon must not start a second supervisor for the same agent.
 */
function taskXml(spec, env) {
  const exec = headlessExec(taskExec(spec, env), env);
  const user = xmlEscape(taskUser(env));
  return '<?xml version="1.0" encoding="UTF-16"?>\n'
    + '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n'
    + '  <RegistrationInfo><Description>Kosmos agent ' + xmlEscape(spec && spec.name) + '</Description></RegistrationInfo>\n'
    + '  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>' + user + '</UserId></LogonTrigger></Triggers>\n'
    + '  <Principals><Principal id="Author"><UserId>' + user + '</UserId>'
    + '<LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>\n'
    + '  <Settings>'
    + '<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>'
    + '<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>'
    + '<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>'
    + '<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>'
    /* The task's own switch, as the spec says (round 1 SAFETY). Creation passes
       nothing and registers an enabled task; a setter re-registering an agent
       passes the state the task had, so a removed or paused agent stays off.
       Only an explicit `false` disables: a spec that says nothing means enabled,
       which is every caller that existed before this field. The LogonTrigger's
       own Enabled above stays true; the task setting is what /DISABLE flips. */
    + '<Enabled>' + (spec && spec.enabled === false ? 'false' : 'true') + '</Enabled>'
    + '</Settings>\n'
    + '  <Actions Context="Author"><Exec>'
    + '<Command>' + xmlEscape(exec.command) + '</Command>'
    + '<Arguments>' + xmlEscape(exec.args) + '</Arguments>'
    + '</Exec></Actions>\n'
    + '</Task>\n';
}

/**
 * Register (or re-register) the at-logon job for one agent.
 *
 * `/F` overwrites an existing task of the same name, which is what makes this
 * idempotent -- re-registering after a spec change is how an account flip or a
 * model change takes effect at the next logon.
 */
/* #6231 item 7: the pre-work of `install` -- everything up to (not including) the `/Create /F` spawn --
   extracted so the sync `install` and the async `installSteps` SHARE it and cannot drift (the #6183 "one
   parse, two call shapes" discipline, applied to the write side). Returns an early `{ ok: false, because }`
   refusal, or `{ ok: true, args, task, cleanup }`: `args` is the `/Create` argv, `task` the registered name,
   `cleanup` unlinks the transient xml (the caller runs it in a `finally`, as install()'s own finally did). */
function installPlan(spec) {
  const s = spec || {};
  if (!s.name || !s.cwd) return { ok: false, because: 'a job needs an agent name and a folder' };
  /* 🔑 #1704: THE WORLD IS DECIDED ONCE, HERE, and the task name, the task line
     and the remembered path all use it. The task's NAME and the world on its
     LINE must agree, or the supervisor would serve one world's pipe under
     another world's task and nothing could find it again (review round 1). */
  const world = s.world !== undefined ? s.world : launchidentity.currentWorldId();
  /* 🛑 kosmos#9549: `/Create /F` OVERWRITES, so it is the most destructive act of all on a task this sandboxed
     board did not create: a model or account change on a sandbox agent that shares a real agent's name would
     rewrite the real task to run the SANDBOX's shim (and from then on the task would read as "created here").
     A new task (absent) and the board's own task go ahead; any other registered one is refused. Shared by
     install and installSteps. */
  const refused = sandboxRefusal(s.name, world) || sandboxSameNameRefusal(s.name, world);
  if (refused) return refused;
  /* 🛑 #2717: FORGET THE REMEMBERED DEFINITION AT THE TOP (after only the sandbox refusal above, which changes nothing), before anything can
     fail partway. `/Create /F` REWRITES the definition, so a re-registered agent
     can carry a different account or model, and a cache kept across that would
     hand out the OLD one on a SAFETY check or to the next setter.
     ⚠️ Deliberately broader than "only when the write succeeded": this also
     forgets when `install` bails early and nothing changed. That costs ONE
     re-read, and it removes the reasoning step "did this particular failure
     reach the create?" from a correctness argument. A first version put it
     beside the `/Create` and an early return walked straight past it. */
  forgetTaskSpec(s.name, world);
  /* 🔑 ANCHOR FIRST, THEN REGISTER, and the order is the point: a task built from
     this app's paths outlives the app. `ensureAnchored` copies node out of the
     extract tree and refreshes the shared engine pointer, so the command written
     below names nothing that a version update can take away. A failure here
     refuses the job rather than registering a task that would never start --
     silently, at some logon months from now, which is the worst way to find out. */
  const anchor = anchorFor({
    platform: s.platform, home: s.home, env: s.env,
    node: s.node, engineDir: s.engineDir,
  });
  if (!anchor.ok) return { ok: false, because: anchor.because };
  /* kosmos#10803: a port on the line is read only by a shim that knows field 9. The anchor keeps an older shim when this
     app runs from the updater's folder or a newer build is pointed at, and such a shim would start the agent with its
     reports going to the default board: refused with a sentence instead of a half-connected agent. */
  const onOwnStore = Boolean(lineDataRoot(s.dataRoot !== undefined ? s.dataRoot : sandboxDataRoot(s.env)));
  /* Review 3: PORT=0 has the system pick the board's port, which this process cannot name, so the agent could not be
     told it: refused, as below, rather than registered with its reports going to the default board. */
  if (onOwnStore && s.port === undefined && Number((s.env || process.env).PORT) === 0 && String((s.env || process.env).PORT).trim() !== '') {
    return { ok: false, refused: 'port', because: 'this board runs on a port the computer picked, which Kosmos cannot tell its agents, so it did not start ' + s.name };
  }
  const portLine = onOwnStore ? linePort(s, s.env) : '';
  if (portLine && !shimReadsPort(anchor.boot)) {
    return {
      ok: false, refused: 'port',
      because: 'this board runs on port ' + portLine + ', and the startup files its agents use are from another version of Kosmos that cannot tell them that port, so it did not start ' + s.name,
    };
  }

  /* 🛑 A LOGON TRIGGER NEEDS A USER, and an empty one registers a task that can
     never fire. Refuse with a sentence rather than write a definition schtasks
     will reject with its own opaque one. */
  if (!taskUser(s.env)) {
    return { ok: false, because: 'we could not tell which user this computer signs in as, so a startup job would never run' };
  }

  /* ⚠️ UTF-16 WITH A BOM, because schtasks refuses anything else for /XML -- and
     the file is transient by design: it is consumed by the next line and deleted
     in the `finally`. Nothing durable points at it, so it carries none of the
     ephemeral-path hazard the anchor exists to solve. */
  const xmlAt = path.join(os.tmpdir(), 'kosmos-task-' + process.pid + '-' + Date.now() + '.xml');
  const cleanup = () => { try { fs.unlinkSync(xmlAt); } catch { /* best effort; it is in the temp root */ } };
  const task = taskName(s.name, world);
  try {
    fs.writeFileSync(xmlAt, Buffer.from('﻿' + taskXml({ ...s, world, node: anchor.node, supervisor: anchor.boot }, s.env), 'utf16le'));
  } catch (e) {
    cleanup();
    return { ok: false, because: 'we could not write the startup job definition (' + ((e && e.message) || 'no detail') + ')' };
  }
  return { ok: true, args: ['/Create', '/F', '/TN', task, '/XML', xmlAt], task, cleanup };
}

/* The one parse of a `/Create /F` result ({ ok, out }), shared by the sync `install` and the async
   `installSteps` so they cannot drift on what counts as a registered job. */
function installResult(r, task) {
  if (!r.ok) return { ok: false, because: 'we could not register the startup job (' + (r.out || 'no detail').trim().split('\n')[0] + ')' };
  return { ok: true, task };
}

/**
 * Register (or re-register) the at-logon job for one agent.
 *
 * `/F` overwrites an existing task of the same name, which is what makes this
 * idempotent -- re-registering after a spec change is how an account flip or a
 * model change takes effect at the next logon.
 */
function install(spec) {
  const plan = installPlan(spec);
  if (!plan.ok) return plan;
  let r;
  try { r = run(plan.args); } finally { plan.cleanup(); }
  return installResult(r, plan.task);
}

/* #6231 item 7: `install` as an async step -- the put-back's job write run OFF the board's thread under the
   async driver (engine/remove.js's runner answers the yielded `{ exec }`), the way `endSteps`/`startSteps` do
   their own schtasks. Mirrors `install()` command-for-command through the SHARED installPlan/installResult, so
   the two forms cannot diverge on the pre-work or the parse. Clears PRESENCE_MEMO before the mutating spawn
   exactly as `run()` does on a non-`/Query` call (the step bypasses `run()`), and only on the spawn path -- an
   early refuse from installPlan never reaches `run()` in the sync form either. The `finally` unlinks the
   transient xml on every path past the write, as install()'s own finally does -- including a driver
   `.return()` abandon at the cap, where it may unlink while the `/Create` schtasks is still reading it; that is
   safe, because an abandoned put-back's outcome is already worded as unconfirmed (remove.js `capped: true`). */
function* installSteps(spec) {
  const plan = installPlan(spec);
  if (!plan.ok) return plan;
  forgetReads();
  let r;
  try { r = win32StepResult(yield { exec: ['schtasks.exe', plan.args, { timeout: SCHTASKS_TIMEOUT_MS }] }); }
  finally { plan.cleanup(); }
  return installResult(r, plan.task);
}

/*
 * 🛑 kosmos#9549: A SANDBOXED BOARD ACTS ONLY ON THE TASKS IT CREATED. Task Scheduler is the
 * computer's, not the store's: a board started with its own AGENT_WORKFORCE_DATA (a test's or a
 * check's throwaway store) named `Kosmos\agent-<name>` exactly as the real install does, so its Remove,
 * Restart and Restore reached the person's REAL agents' tasks (read in code at 0.8.39, #9549 item 1).
 * Since kosmos#10188 it names `KosmosSandbox\agent-<name>` (taskPrefix), so it can no longer name the
 * person's tasks at all; this guard still keeps it off other sandboxes' tasks in that folder.
 *
 * 🔑 WHAT "CREATED HERE" MEANS, READ FROM THE TASK ITSELF. Every agent task runs the supervisor
 * shim anchored under the store that registered it (taskExec + anchorFor: `<anchor>\runtime\
 * supervisor-boot.js`, quoted on the task's line). win32anchor.anchorDir already tells the two
 * cases apart: it takes a NAMED WORLD's data root back out (every world shares the install's one
 * anchor, #1704) and keeps a sandbox's own. So:
 *   - not sandboxed (the product, in any world): `sandboxBootPath()` is null and nothing here runs;
 *   - sandboxed: a task is this board's only if its line names THIS anchor's supervisor-boot.js.
 * No record to keep in step and none to lose: the answer is on the task.
 *
 * ⚠️ FAIL CLOSED. A task whose line could not be read is refused too, with its own sentence. A
 * task that does not exist is left to the act itself (there is nothing of anyone's to reach).
 *
 * 📌 THE PER-NAME READS ARE NOT FILTERED, ON PURPOSE: presence, status, taskSpec, cachedTaskSpec and
 * configDirFor read whatever task taskName names, which for a sandbox is now its own folder's (kosmos#10188). A
 * sandbox registering an agent the person already has by name is refused by sandboxSameNameRefusal, in installPlan.
 * Only the roster (folderRowsNow) and the acts (here and installPlan) follow the sandbox. remove.js (remove, restart,
 * put-back) and delete-leftover ask sandboxRefusal up front, so a refusal reaches the person as its own sentence.
 *
 * 📌 A SANDBOX HERE IS AGENT_WORKFORCE_DATA (without a world's marker), OR (kosmos#9557) AGENT_WORKFORCE_HOME alone. A
 * HOME-only board's store moves (store.js), but its anchor does not: anchorDir puts it under the account's
 * own AppData\Local\Kosmos, the install's, so its tasks run the install's shim and nothing on a task tells them from the
 * person's. So it is a sandbox whose own tasks cannot be shown to be its own: it FAILS CLOSED ('', as an anchor that cannot
 * be named): it acts on no registered task, lists none and registers none (review 2: its anchor is the person's). Production
 * never sets HOME (it only reads it), and a test run skips the guard, so nothing else changes. (Refusing such a board at
 * start, in engine/sandbox.js, was the other way; it would throw for every test that requires server.js with HOME set.)
 */
/* One folder, however it is spelled: resolved, a trailing separator off, case-blind, and through the file system's own
   name where it exists (an 8.3 short name, a junction), as win32anchor.bundleIsInUpdateWork compares. */
function sameDir(a, b) {
  const norm = (p) => {
    let at = path.win32.resolve(String(p));
    try { at = fs.realpathSync.native(at); } catch { /* not there, or unreadable: its spelling is all there is */ }
    return at.replace(/[\\/]+$/, '').toLowerCase();
  };
  try { return norm(a) === norm(b); } catch { return false; }
}
/* The account's own home, from the account itself: os.homedir() reads USERPROFILE, which a sandbox commonly moves too. */
function accountHome() {
  try { return os.userInfo().homedir || null; } catch { return null; }
}
function sandboxBootPath(env) {
  const e = env || process.env;
  const pre = require('./worlds').preWorldEnv(e);
  /* #9557 review 2: HOME set to the account's own home is the product, as tools/setup.sh and tools/browser-checks.sh
     already read it; only another HOME is a sandbox. Review 3: "own" is the ACCOUNT's home, and USERPROFILE must still be
     it too: a sandbox that moved USERPROFILE along with HOME would otherwise read as the product, with the guard off,
     while the board and watchdog task names are still the person's. Anything unsure is a sandbox (fail closed). */
  if (!pre.AGENT_WORKFORCE_DATA) {
    if (!pre.AGENT_WORKFORCE_HOME) return null;
    const own = accountHome();
    return own && sameDir(pre.AGENT_WORKFORCE_HOME, own) && sameDir(os.homedir(), own) ? null : '';
  }
  try { return path.win32.join(win32anchor.anchorDir('win32', os.homedir(), e), win32anchor.BOOT_NAME); }
  catch { return ''; }   // sandboxed, but its own anchor cannot be named: nothing can be shown to be its own
}
/* The anchor the guard and the roster filter judge against, or null when neither applies. A stand-in runner
   (setRunner) reaches no real task, so the guard has nothing to protect there and the 249 test files that set
   their own AGENT_WORKFORCE_DATA keep the commands they pin; a test of THIS guard turns it on with
   setSandboxGuard(true). A test process cannot run the real schtasks at all (REFUSED_IN_TEST), so this only
   changes what a test sees, never what reaches Task Scheduler. */
let sandboxGuardForced = false;
function setSandboxGuard(on) { sandboxGuardForced = on === true; forgetReads(); }   // a roster read under the old setting does not outlive it
/* kosmos#9998: is this board sandboxed (guardBoot), so that its task listing shows only the tasks it made? */
function sandboxed() { return guardBoot() !== null; }
/* kosmos#9998: the task folder's listing for create.jobPresence's YES, or null to ask by name. Only while the reads'
   memo is on (the board's 2 s; off under an injected runner, where each call would list the folder AND ask by name),
   never on a sandboxed board, and (review 2) a listing that failed is not tried again for the same memo window, so a
   slow or refused listing costs one try per snapshot, not one per agent. */
const LIST_FAIL = { at: null, world: null };
function listForPresence() {
  const ttl = presenceTtl();
  if (!(ttl > 0) || sandboxed()) return null;
  const world = launchidentity.currentWorldId();
  if (LIST_FAIL.at !== null && LIST_FAIL.world === world && Date.now() - LIST_FAIL.at < ttl) return null;
  const l = list();
  if (!l.known) { LIST_FAIL.at = Date.now(); LIST_FAIL.world = world; return null; }
  return l;
}
function guardBoot() {
  if (sandboxGuardForced) return sandboxBootPath();
  /* Skipped ONLY where nothing could reach Task Scheduler: a stand-in runner, or a test run, the very predicate run()
     refuses schtasks on (schtasksMayRunInThisProcess). Everywhere run() could reach it -- a board, the uninstall CLI, any
     script -- the guard is on, whatever live execution says (review 2: run() does not read that gate). A test that
     drives these acts through remove.js's own runner (no setRunner) keeps the commands it pins. */
  if (runFn || !schtasksMayRunInThisProcess()) return null;
  return sandboxBootPath();
}
/* Does a task's command line run THIS anchor's supervisor shim? Matched as the QUOTED argument taskExec writes, so the
   path cannot match as a prefix of a longer one; case-blind, as Windows paths are. */
function lineRunsBoot(line, boot) {
  return Boolean(boot) && typeof line === 'string' && line.toLowerCase().includes(('"' + boot + '"').toLowerCase());
}
/* A task's whole command line from its XML: the program and its arguments, unescaped. */
function taskLineFromXml(xml) {
  const cmd = /<Command>([\s\S]*?)<\/Command>/.exec(String(xml || ''));
  const args = /<Arguments>([\s\S]*?)<\/Arguments>/.exec(String(xml || ''));
  if (!cmd && !args) return null;
  return xmlUnescape((cmd ? cmd[1] : '') + ' ' + (args ? args[1] : ''));
}
/**
 * The refusal for an act on a task this sandboxed board did not create, or null when the act may go
 * ahead (not sandboxed; no such task; or the task is this board's). Same { ok:false, because } shape
 * as every act below, plus `refused: 'sandbox'` so a caller or a test can tell it from a failed act.
 */
function sandboxRefusal(name, worldId) {
  const boot = guardBoot();
  if (boot === null) return null;
  return foreignTaskRefusal({
    tn: taskName(name, worldId), expected: boot, kind: 'agent',
    query: (args) => run(args), ask: run,
    /* #9557 review 2: a HOME-only sandbox's anchor is the PERSON's, so a new agent task it registered would run the
       person's shim (their board would take it for theirs), the anchoring before it would rewrite their pointer, and
       the sandbox could never remove it again (it fails closed on every registered task). So it registers none. */
    absentRefused: boot === '' ? "its startup files cannot be told from the person's own" : null,
  });
}

/* kosmos#10188: a sandbox's agents live in KosmosSandbox\, so its own presence reads can no longer see the person's agent
   of the same name, and create's duplicate-name refusal (which reads presence) no longer stops it. A second supervisor of
   that name would share the person's agent's pipe (win32channel keys the pipe by name and world only). So a sandbox
   registers no agent whose name the person's folder already has, read from the whole task list (locale-free); a list
   that cannot be read refuses too (fail closed). Null for the product, or when the person has no agent of that name. */
function sandboxSameNameRefusal(name, worldId) {
  if (guardBoot() === null) return null;
  const world = worldId === undefined ? launchidentity.currentWorldId() : worldId;
  const theirs = TASK_PREFIX + launchidentity.launchKey(name, world);
  const all = machineTaskPaths(run);
  if (all.known && !all.paths.some((at) => at.toLowerCase() === theirs.toLowerCase())) return null;
  return {
    ok: false, refused: 'sandbox',
    because: 'this board runs in a sandbox and an agent named "' + name + '" is already registered in the person\'s folder (' + theirs + ')'
      + (all.known ? '' : ', or Task Scheduler could not say whether they do')
      + ', so it does not register a second one of that name',
  };
}

/* kosmos#9557: the file a task of THIS sandbox runs from its anchor (`board-boot.js`, `board-watchdog.js`, ...), or null
   for the product (any world), or '' when sandboxed but the anchor cannot be named (so nothing is shown to be its own). */
function sandboxAnchoredPath(fileName, env) {
  const boot = sandboxBootPath(env);
  if (boot === null || boot === '') return boot;
  return path.win32.join(path.win32.dirname(boot), fileName);
}

/**
 * kosmos#9549 / #9557: THE ONE RULE for any Kosmos task with a fixed, machine-wide name (an agent's, the board's, the
 * watchdog's): a sandboxed board acts on it only if its line runs THIS sandbox's own anchored file (`expected`, quoted,
 * case-blind). Null when the act may go ahead (absent, or its own); otherwise the refusal, `{ ok:false, refused:'sandbox',
 * because }`. `query(args)` and `ask` are the CALLER's schtasks runner (win32board has its own seam), so the same read
 * serves every module; `kind` names what a foreign task is in the sentence ('agent', 'board', 'board check').
 */
function foreignTaskRefusal(o) {
  const tn = o.tn;
  /* #9557 review 1: `absentRefused` (a sentence) refuses even a task that is not there. The board's and the watchdog's
     names are the person's singletons: a sandbox that registered one while it was missing would start ITS board at the
     person's next sign-in, against their data, and their own next boot would then refresh it as theirs. */
  const absent = () => (o.absentRefused
    ? { ok: false, refused: 'sandbox', because: 'this board runs in a sandbox, so it does not register the startup job ' + tn + ' (' + o.absentRefused + ')' }
    : null);
  const read = taskXmlFromQuery(o.query(['/Query', '/TN', tn, '/XML']));
  if (read.known && !read.registered) return absent();
  /* Review 4: "no such task" is read from schtasks' ENGLISH sentence (NO_SUCH_TASK), so on another Windows language an
     absent task comes back unreadable, and a sandbox could not register even a new task of its own. The machine's whole
     task list is the locale-free answer (machineTaskPaths): a task it does not list is absent. */
  if (!read.known) {
    const all = machineTaskPaths(o.ask);
    if (all.known && !all.paths.some((at) => at.toLowerCase() === tn.toLowerCase())) return absent();
  }
  const line = read.known ? taskLineFromXml(read.xml) : null;
  if (lineRunsBoot(line, o.expected)) return null;
  /* Each sentence says what was found (review 3): a task read whole that runs no program is not one we "could not read".
     A sandbox whose own anchor cannot be named (HOME alone) cannot show ANY task is its own, so it says that (#9557 r1). */
  const what = o.kind || 'agent';
  const why = o.expected === '' ? 'this sandbox cannot tell its own startup job from the person\'s'
    : !read.known ? 'we could not read what it runs, so we cannot show it is this board\'s'
      : line ? "it runs another Kosmos's " + what
        : 'it runs no ' + what + " of this board's";
  return {
    ok: false,
    refused: 'sandbox',
    because: 'this board runs in a sandbox and did not create the startup job ' + tn + ' (' + why + '), so it leaves that job alone',
  };
}

/**
 * Stop this agent ACROSS LOGINS. Disabling rather than deleting mirrors
 * `launchctl disable`: the job stays on disk so a later `enable` restores it,
 * and `remove.js` on the Mac records prior state for exactly that reason.
 *
 * `worldId` (like `taskName`'s) targets a SPECIFIC world's task; omit it for the
 * board's current world. It is load-bearing for #2935's hide, which stops the
 * agents of a NON-current (hidden) world -- without it every act would resolve
 * against `currentWorldId()` and hit the booted world's same-named task instead.
 */
/* `worldId` (win32-installer-native): the uninstall reaches ANOTHER Kosmos's agent task by
   that world's key, parsed from the task path, never by guessing. Absent means this
   process's own world, which is every other caller. */
function disable(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  // #3013: the cached spec carries the enabled flag now, and this flips it, so
  // forget the entry -- the same discipline install/remove keep, for the same
  // reason (a cached answer this call can change must not outlive it).
  forgetTaskSpec(name, worldId);
  const r = run(['/Change', '/TN', taskName(name, worldId), '/DISABLE']);
  if (!r.ok) return { ok: false, because: 'we could not stop it from starting again (' + (r.out || '').trim().split('\n')[0] + ')' };
  return { ok: true };
}

function enable(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  forgetTaskSpec(name, worldId);   // #3013: flips the cached enabled flag; see disable()
  const r = run(['/Change', '/TN', taskName(name, worldId), '/ENABLE']);
  if (!r.ok) return { ok: false, because: 'we could not set it to start again (' + (r.out || '').trim().split('\n')[0] + ')' };
  return { ok: true };
}

/* The parse `end` reads from a schtasks /End result ({ ok, out }), in ONE place so the sync `end` and the async
   `endSteps` cannot drift. A task that is not running is the end state we wanted -- the same posture the Mac takes
   toward launchd's exit 3 ("no such service"). */
function endedOk(r) {
  if (!r.ok && !/not running|cannot find|does not exist/i.test(r.out || '')) {
    return { ok: false, because: 'we could not stop it now (' + (r.out || '').trim().split('\n')[0] + ')' };
  }
  return { ok: true };
}

/**
 * End the RUNNING instance -- launchd's `bootout`, and the other half of a stop.
 *
 * 🛑 DISABLING IS NOT STOPPING, and on this platform the gap is wider than on the
 * Mac. `disable` only decides what happens at the NEXT logon; the supervisor
 * started at the last one is still looping, and it will faithfully restart the
 * agent it is watching. A "stop" that only disabled would leave the agent running
 * and tell the person it had stopped -- so both acts are required, in the order
 * `remove.js` already documents for the Mac (disable first, so a login in the
 * window between the two cannot bring it back).
 */
function end(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  return endedOk(run(['/End', '/TN', taskName(name, worldId)]));
}
/* #6183: `end` as an async step. Yields the schtasks /End to engine/remove.js's run()/runAsync (off the board's
   thread under the async driver) and reads the SAME endedOk parse via the result-shape normalizer. It clears
   PRESENCE_MEMO up front exactly as run() does on a mutating call (the step bypasses run(), so presence() would
   otherwise serve a stale answer for the memo's TTL after a step-driven stop). Mirrors end() command-for-command. */
function* endSteps(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  forgetReads();
  const r = yield { exec: ['schtasks.exe', ['/End', '/TN', taskName(name, worldId)], { timeout: SCHTASKS_TIMEOUT_MS }] };
  return endedOk(win32StepResult(r));
}

/* The parse `start` reads from a schtasks /Run result, shared by the sync `start` and the async `startSteps`. */
function startedOk(r) {
  if (!r.ok) return { ok: false, because: 'we could not start it again now (' + (r.out || '').trim().split('\n')[0] + ')' };
  return { ok: true };
}

/**
 * Run it NOW without waiting for a logon -- launchd's `bootstrap`, and the other
 * half of a restore. `enable` alone would leave the agent off until the person
 * next signed in, which is not what "start it again" says.
 */
function start(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  return startedOk(run(['/Run', '/TN', taskName(name, worldId)]));
}
/* #6183: `start` as an async step; mirrors start() command-for-command through remove.js's runner. Clears
   PRESENCE_MEMO up front as run() does on a mutating call (the step bypasses run()). */
function* startSteps(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  forgetReads();
  const r = yield { exec: ['schtasks.exe', ['/Run', '/TN', taskName(name, worldId)], { timeout: SCHTASKS_TIMEOUT_MS }] };
  return startedOk(win32StepResult(r));
}

/* The liveness seam, alongside the command seam above and cleared with it (see
   setRunner). A test injects the supervisor-authored identity source so the
   fleet's Macs can drive `runningSteps()` exactly as they drive the rest of this
   module. Production reads the real state file. */
let livenessFn = null;
function setLiveness(fn) { livenessFn = typeof fn === 'function' ? fn : null; }
/* 🔑 THE CLOCK SEAM, AND WHY IT IS A SEPARATE ONE. `runningSteps()` polls, so its
   `now` is injectable on the opts as well -- but its one production caller
   (remove.js's `loaded` step) forwards only `before`, never the clock. So a test
   that drives the probe THROUGH remove cannot ride the clock in on opts; this
   module-level seam lets such a test fake time so no real time passes. The poll's
   wait is a yielded { sleep } the async driver answers, so only `now` is seamed
   here. Cleared with the runner, like the liveness seam. */
let nowFn = null;
function setRunningClock(now) {
  nowFn = typeof now === 'function' ? now : null;
}

/* Whether a liveness identity proves the supervisor came up: a live pid, and (for a restart) a session id
   different from the pre-restart baseline. ONE place for the `runningSteps` poll's acceptance test. #6183. */
function idAccepts(id, isAlive, before) {
  return Boolean(id && isAlive(id.pid) && (before == null || id.sessionId !== before.sessionId));
}

/**
 * Is this agent's SUPERVISOR actually up after a start, as an async step? The win32
 * analog of the Mac's `launchctl print` "loaded" probe (#3431, #6183).
 *
 * 🛑 WHY `status().registered` IS NOT ENOUGH. That only proves the TASK EXISTS, never
 * that a process came up: a `/Run` that returned ok can leave no supervisor running,
 * which is the win32 shape of Nora (#3418) -- a restart reporting success over an agent
 * that silently vanished. So this reads the LIVENESS signal instead:
 * `win32streamstate.liveIdentity(name)`, the `{ pid, sessionId }` the supervisor itself
 * authors into its state file, polled with a timeout. NOT schtasks "Status: Running":
 * that text is localized (the very thing this file avoids everywhere else) and it
 * false-positives on the conhost wrapper the instant `/Run` fires, before the node
 * under it has come up.
 *
 * 🔑 DISCRIMINATED AGAINST A PRE-RESTART BASELINE. A dying supervisor can leave its OWN
 * state file behind, so a live-looking identity that still names the session that was
 * there BEFORE the relaunch is not evidence the new one came up. `before` (the identity
 * read before `/End`+`/Run`) is rejected: an accepted identity must be alive AND carry a
 * session id different from the baseline (or there was no baseline, a fully-dead start).
 * The acceptance test is the shared idAccepts, the one place that judgement lives.
 *
 * The liveness signal is a STATE-FILE read (liveIdentity + pidAlive), not a command, so
 * there is nothing to shell: the generator reads it in-line (cheap, non-blocking) and
 * yields { sleep: intervalMs } between polls, so the async driver answers each wait with
 * a timer, off the board's thread. The FIRST read happens before any yield, so an
 * already-live pid returns at once with no spurious wait. Injectable deps default to the
 * real sources (lazy-required as this file already does for win32argv); `now` falls back
 * to the module-level setRunningClock seam so a caller that forwards only `before` can
 * still fake the clock from a test, and `before` is the baseline identity or null for a
 * fully-dead start. The loop is bounded by its own deadline and, under the async driver,
 * by the driver's abandon check and the 300 s restart cap.
 *
 * Returns { ok: true } once the supervisor is confirmed up, or
 * { ok: false, because: '<plain sentence>' } on timeout.
 */
function* runningSteps(name, worldId, opts) {
  const o = opts || {};
  const liveIdentity = o.liveIdentity || livenessFn || require('./win32streamstate').liveIdentity;
  const isAlive = o.isAlive || require('./win32orphan').pidAlive;
  const now = o.now || nowFn || Date.now;
  const before = o.before || null;
  const intervalMs = Number.isFinite(o.intervalMs) ? o.intervalMs : 250;
  const deadlineMs = Number.isFinite(o.deadlineMs) ? o.deadlineMs : 12000;

  const start = now();
  for (;;) {
    if (idAccepts(liveIdentity(name), isAlive, before)) return { ok: true };
    if (now() - start >= deadlineMs) return { ok: false, because: 'its supervisor did not come up' };
    yield { sleep: intervalMs };
  }
}

/* schtasks' way of saying "there is no such task". It is the ONE token that
   separates a proven absence from a look that failed (access denied, the
   Task Scheduler service stopped, schtasks itself missing) -- `presence` below
   turns on it, and `remove` uses it to stay idempotent. One spelling, two
   readers.
   ⚠️ ENGLISH ONLY, and that is the SAFE direction rather than an oversight: this
   text is localized, so on a non-English Windows an absent job reads as "we
   could not look". `presence` answers UNKNOWN there, and every caller treats
   unknown as "do not claim" -- a screen says nothing instead of saying no. The
   inverse (matching loosely and calling a failed look an absence) is the bug
   this whole change is about. Measured on en-US: ERROR: The system cannot find
   the file specified. */
const NO_SUCH_TASK = /cannot find|does not exist/i;

/** Remove the job entirely (the agent is being deleted, not stopped). */
function remove(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  forgetTaskSpec(name, worldId);   // #2717: the task is going; its remembered definition goes with it
  const r = run(['/Delete', '/F', '/TN', taskName(name, worldId)]);
  /* A job that was never registered is already gone -- the same posture
     win32sessions.forget takes, so a delete is idempotent. */
  if (!r.ok && !NO_SUCH_TASK.test(r.out || '')) {
    return { ok: false, because: 'we could not remove the startup job (' + (r.out || '').trim().split('\n')[0] + ')' };
  }
  return { ok: true };
}

/**
 * Is there a job for this agent -- and did we manage to look?
 *
 * 🛑 THE THREE-STATE ANSWER, AND WHY IT EXISTS (#570, roadmap §3b). Several
 * modules answered "does this agent have a startup job?" by stat-ing a `.plist`.
 * On the Mac the plist IS the job, so a missing file is a real no. On Windows no
 * plist is ever written, so those readers did not refuse -- they answered NO,
 * confidently and wrongly, about agents whose Scheduled Task was registered and
 * would bring them back at the next logon (MEASURED on this box: three
 * registered tasks, three `job: false` rows).
 *
 * 🔑 "COULD NOT LOOK" IS NOT "NO", and a boolean cannot say so. `status` below
 * folds both into `registered: false` because its callers act on the job either
 * way (a stop that finds nothing has nothing to stop). The callers HERE make a
 * CLAIM to a person -- "this will not come back", "nothing of it is left" -- and
 * a claim manufactured from a failed look is the exact defect this fixes.
 * `create.js`'s `disabledJobs()`/`runningJobs()` already take this posture on
 * the Mac; this is the same rule on the substrate that needed it.
 *
 * Returns { known, registered, enabled }. `known: false` means the look failed
 * and NOTHING may be concluded -- `registered` is false there only so a caller
 * that ignores `known` errs toward doing nothing rather than acting.
 */
/* `worldId` (#1704 PR4): ask about ANOTHER Kosmos's task, whose name carries that
   world's key. Absent means this process's own world, which is every other caller.
   ⚠️ `enabled` HERE IS FOR DISPLAY, NEVER A DECISION (review round 2). It comes from
   the localized LIST text, which also carries the task's and the machine's names,
   so a task named `agent-disabled-bot` reads as off and a non-English Windows reads
   every task as on. Anything that ACTS on the switch reads `taskEnabled`. */
function presence(name, worldId) {
  const tn = taskName(name, worldId);
  const ttl = presenceTtl();
  const kept = ttl > 0 ? PRESENCE_MEMO.get(tn) : null;
  if (kept && Date.now() - kept.at < ttl) return Object.assign({}, kept.answer);
  const answer = presenceNow(tn);
  // Only an answer is kept: "we could not look" is asked again next time.
  if (ttl > 0 && answer.known) { const now = Date.now(); PRESENCE_MEMO.set(tn, { at: now, started: now, answer: Object.assign({}, answer) }); }
  return answer;
}

/**
 * 🔑 ONE LOOK PER AGENT PER MOMENT (send-lag). `presence` is asked several times
 * per agent by ONE snapshot (the job verdict, "never recorded", "not yet
 * started", "has a job"), and a snapshot runs on every status poll and every DM
 * send. Each ask was its own `schtasks /Query`, about 17ms on the fleet box and
 * far more on a weak laptop, so seven agents cost a status poll ~0.5s of spawns on
 * the page's only thread. Remembered for a couple of seconds, and forgotten the
 * moment this process runs anything but a read (see `run`), so Kosmos's own
 * changes are seen at once. Off under an injected runner unless a test turns it
 * on, so no stubbed answer outlives the step that set it.
 */
const PRESENCE_TTL_MS = 2000;
const PRESENCE_MEMO = new Map();
/* Forget what the reads remember: presence's answers and the folder listing (#8417). Every call that may change a task
   runs this before it spawns: run() for its own calls, and the step forms, which bypass run(). */
/* kosmos#9403 review 1: READS_GENERATION moves on every forget, so a read that was in flight across a forget (an async
   /Query, then a mutating run()) does not store its older answer after it. */
let READS_GENERATION = 0;
function forgetReads() { PRESENCE_MEMO.clear(); FOLDER_MEMO.at = null; LIST_FAIL.at = null; READS_GENERATION += 1; }
let presenceTtlOverride = null;
function presenceTtl() {
  if (presenceTtlOverride !== null) return presenceTtlOverride;
  return runFn ? 0 : PRESENCE_TTL_MS;
}
/* The test seam: a number turns the memo on (or off, 0) even under a runner; null restores the default. */
function setPresenceTtl(ms) {
  presenceTtlOverride = Number.isFinite(ms) ? ms : null;
  PRESENCE_MEMO.clear();
  READS_GENERATION += 1;
  FOLDER_MEMO.at = null; LIST_FAIL.at = null;   // kosmos#9998
}

function presenceNow(tn) {
  return presenceFrom(run(['/Query', '/TN', tn, '/FO', 'LIST']));
}
/* kosmos#9403: what one /Query answer says, shared by presenceNow and presenceAsync so the two cannot read it two ways. */
function presenceFrom(r) {
  if (r.ok) {
    /* schtasks prints a localized "Scheduled Task State" / "Status" line. Read
       the DISABLED token rather than a positive spelling: the disabled word is
       stable across the shapes seen, and defaulting to enabled-when-unsure would
       claim a job is running when we could not tell. Fail toward the honest
       answer. */
    return { known: true, registered: true, enabled: !/disabled/i.test(r.out || '') };
  }
  if (NO_SUCH_TASK.test(r.out || '')) return { known: true, registered: false };
  return { known: false, registered: false, because: (r.out || '').trim().split('\n')[0] || 'schtasks would not answer' };
}

/**
 * Every agent job registered on this machine, in ONE probe.
 *
 * 🔑 THE SHAPE `create.js` ALREADY USES for the same question on the Mac
 * (`disabledJobs`, `runningJobs`): one call for the whole fleet rather than one
 * per agent, because the screen that asks polls every five seconds. A board's
 * tasks all live under one folder (the person's `Kosmos\`, or a sandbox's own
 * `KosmosSandbox\`, kosmos#10188), so the folder query IS the fleet query.
 *
 * ⚠️ CSV, NOT LIST, and the reason is localization: `/FO LIST` labels each row
 * with a translated field name ("TaskName:"), so parsing it would find nothing
 * on a non-English Windows and report an empty fleet. CSV emits the VALUES with
 * no labels, so column one is the task path in every locale.
 *
 * Returns { known, names:Set } -- an empty folder is a real empty fleet
 * (schtasks says "cannot find"), anything else it will not answer is unknown.
 */
/**
 * The quoted fields of one `schtasks /FO CSV` row, left to right. ONE reader for the
 * shape, shared by `list` (column one) and engine/win32board.js (#2973: the board
 * task's path and its Last Result code), so the two cannot parse the same row two ways.
 *
 * schtasks quotes every field. It stops at the first thing that is not a quoted field
 * followed by a comma, so a later field it cannot delimit (a "Task To Run" command line
 * with its own quotes in it) ends the row there and never shifts the fields before it.
 * A line that does not start with a quote (a blank line, an INFO sentence) has no fields.
 */
function csvFields(line) {
  const fields = [];
  const s = String(line || '').trim();
  let at = 0;
  while (at < s.length && s[at] === '"') {
    const close = s.indexOf('"', at + 1);
    if (close < 0) break;
    fields.push(s.slice(at + 1, close));
    at = close + 1;
    if (s[at] !== ',') break;
    at += 1;
  }
  return fields;
}

/* kosmos#9549: every field of one VERBOSE row (`/V`). schtasks quotes each field but does NOT escape a quote inside
   one, and the "Task To Run" command line is full of them (measured on the Windows box, 2026-11-30: raw `"` inside
   the field; csvFields above, which stops there by design, returned 9 of 28 fields and a line cut at its first
   quote). What schtasks does write between fields is exactly `","`, and an agent task's line separates its quoted
   arguments with `" "`, never `","`, so the row is split on that delimiter (28 fields on the box). A row too short to
   reach Task To Run is not one we can judge and has no fields; a Windows with more columns after it still reads.
   Only the verbose listing reads this; csvFields' callers are unchanged. */
function verboseCsvFields(line) {
  const s = String(line || '').trim();
  if (s.length < 2 || s[0] !== '"' || s[s.length - 1] !== '"') return [];
  const fields = s.slice(1, -1).split('","');
  return fields.length > VERBOSE_TASK_TO_RUN_FIELD ? fields : [];
}

/* The Task Scheduler folder every Kosmos task lives in, as a query names it. */
const TASK_FOLDER = folderOf(TASK_PREFIX);

/**
 * Every task path on this machine, from its whole task list (`/Query /FO CSV /NH`, no task name).
 * ONE reader, shared by engine/win32board.js (#2973: is the board's task PROVEN absent?) and
 * engine/win32uninstall.js (win32-installer-native: which Kosmos tasks are there, and are they
 * gone afterwards?).
 *
 * 🔑 LOCALE-INDEPENDENT, WHICH A FOLDER QUERY IS NOT. `/Query /TN Kosmos\` answers an empty
 * folder with the translated "cannot find" sentence, so on a German Windows an empty folder is
 * indistinguishable from a failed look. The whole list is labelless, column one is the task path
 * in every locale (measured 2026-09-12: exit 0, 259 rows, every one quoted), and a machine with
 * no Kosmos tasks simply has no rows for them.
 * ⚠️ An EMPTY list proves nothing (every Windows ships Microsoft tasks), so it is unknown.
 *
 * Returns `{known: true, paths}` (unrooted, in schtasks' own spelling) or
 * `{known: false, paths: [], because}`. `ask` is a caller's own runner (win32board's has a deadline).
 */
function machineTaskPaths(ask) {
  const r = (ask || run)(['/Query', '/FO', 'CSV', '/NH']);
  if (!r.ok) return { known: false, paths: [], because: (r.out || '').trim().split('\n')[0] || 'schtasks would not answer' };
  const paths = [];
  let rows = 0;
  for (const line of String(r.out || '').split('\n')) {
    const fields = csvFields(line);
    if (!fields.length) continue;
    rows += 1;
    // Task paths come back rooted ("\Kosmos\agent-ava"); our names are not.
    const at = fields[0].replace(/^\\+/, '');
    if (!paths.includes(at)) paths.push(at);
  }
  if (!rows) return { known: false, paths: [], because: 'Task Scheduler listed no tasks at all, which is not an answer' };
  return { known: true, paths };
}

/**
 * Every task in Kosmos's Task Scheduler folder, by path (`Kosmos\agent-ava`, `Kosmos\agent-ava+qa`,
 * `Kosmos\board`, and anything else somebody put there), across EVERY Kosmos: the machine's whole
 * list (machineTaskPaths), filtered to the folder. engine/win32uninstall.js reads it before
 * removing anything and again afterwards, to see that nothing is left.
 * kosmos#10188: the person's folder only. A sandbox's agents (KosmosSandbox\) are not the person's, so uninstall
 * neither removes them nor counts them as left behind.
 * kosmos#10190: the same read also returns `sandboxPaths`, the tasks in KosmosSandbox\ (test agents a crashed
 * throwaway board left behind), so uninstall can remove those separately without a second query.
 */
function kosmosFolderTasks(ask) {
  const all = machineTaskPaths(ask);
  if (!all.known) return { known: false, paths: [], sandboxPaths: [], because: all.because };
  const sandboxFolder = folderOf(SANDBOX_TASK_PREFIX).toLowerCase();
  return {
    known: true,
    paths: all.paths.filter((at) => at.toLowerCase().startsWith(TASK_FOLDER.toLowerCase())),
    sandboxPaths: all.paths.filter((at) => at.toLowerCase().startsWith(sandboxFolder)),
  };
}

/* kosmos#10190: is this path the one shape #10188 writes, KosmosSandbox\agent-<key>? No subfolder, no '..', no bare
   folder (review 2). Uninstall tries only these; anything else in that folder is named, never touched. */
function isSandboxAgentTask(taskPath) {
  const at = String(taskPath || '');
  const leaf = at.toLowerCase().startsWith(SANDBOX_TASK_PREFIX.toLowerCase()) ? at.slice(SANDBOX_TASK_PREFIX.length) : '';
  return Boolean(leaf) && !/[\\/"]|\.\./.test(leaf);
}

/**
 * kosmos#10190: ends and removes one sandbox-folder task by its exact path. Only the product does this (a sandbox
 * would reach another live sandbox's agents), and only for a path in KosmosSandbox\: the person's own tasks are
 * never reached by path. A task already gone counts as removed on an English Windows only (NO_SUCH_TASK); uninstall
 * decides by its read after, not by this answer.
 */
function removeSandboxTask(taskPath) {
  const at = String(taskPath || '');
  if (guardBoot() !== null) return { ok: false, refused: 'sandbox', because: 'a sandbox does not remove another board\'s test agents' };
  if (!isSandboxAgentTask(at)) {
    return { ok: false, because: 'it is not a test agent\'s task in the KosmosSandbox folder' };
  }
  run(['/End', '/TN', at]);   // a task not running answers an error here; the delete below decides
  const r = run(['/Delete', '/F', '/TN', at]);
  if (!r.ok && !NO_SUCH_TASK.test(r.out || '')) {
    return { ok: false, because: 'Task Scheduler would not remove it (' + (r.out || '').trim().split(/\r?\n/)[0] + ')' };
  }
  return { ok: true };
}

/**
 * kosmos#10803 slice 3: a test board's agent tasks (KosmosSandbox\, #10188) outlive the test board. Removing an agent
 * only disables its task, on purpose (Restore turns it back on), and only an uninstall sweeps that folder (#10190). So
 * the person's board deletes a test agent's task once its test board is provably gone. Deleting cannot be undone, so
 * every one of these must hold, and anything unsure keeps the task:
 *   - its path is the one shape #10188 writes, and its line's name and world give back that same path (so field 8 is
 *     read from the line taskExec wrote, not from a shifted one);
 *   - its data folder (field 8, #9764) is a full path inside this account's temp folder, where test boards live (a
 *     folder elsewhere could be an unplugged drive, a mount or a link to one; a link made INSIDE temp to such a drive
 *     is not detected, and nothing in Kosmos makes one);
 *   - that data folder AND the startup file the task runs (its boot shim or supervisor) are both missing, read with
 *     lstat, so a dangling link counts as present, and any error but "not found" keeps it.
 * Only the product does this, never a sandbox. The listing, reads and deletes run off the board's thread (runAsync),
 * at most `reads` definitions and `limit` deletions a call. A task's line is read again just before its delete and
 * kept if it changed. Ending the task stops a test agent still running with its folders gone, which is intended.
 * Callers get { swept, kept }; a throw part-way loses the count, never a task. Known and safe: a temp folder written
 * in its 8.3 short form on one side and long on the other reads as outside temp, so such tasks are kept.
 */
function deadSandboxTaskWhy(at, argStr, o) {
  if (!argStr || argStr.indexOf('�') !== -1) return 'unread';
  const tokens = argTokens(argStr);
  const spec = require('./win32argv').specFromArgv(tokens.slice(2));
  if (!spec.name) return 'unread';
  const own = SANDBOX_TASK_PREFIX + launchidentity.launchKey(spec.name, spec.world || launchidentity.DEFAULT_WORLD_ID);
  if (own.toLowerCase() !== String(at).toLowerCase()) return 'name';
  const root = spec.dataRoot;
  if (!root || !win32anchor.WIN_FULL_PATH.test(root)) return 'no-root';
  if (typeof o.temp !== 'string' || !o.temp) return 'not-temp';
  const rel = path.win32.relative(o.temp, root);
  if (!rel || rel.startsWith('..') || path.win32.isAbsolute(rel)) return 'not-temp';
  if (!tokens[1] || !win32anchor.WIN_FULL_PATH.test(tokens[1])) return 'unread';
  if (o.state(root) !== 'missing') return 'present';
  if (o.state(tokens[1]) !== 'missing') return 'present';
  return null;
}
async function sandboxTaskArgs(at) {
  const def = taskXmlFromQuery(await runAsync(['/Query', '/TN', at, '/XML']));
  const m = def.known && def.registered ? /<Arguments>([\s\S]*?)<\/Arguments>/.exec(def.xml) : null;
  return m ? xmlUnescape(m[1]) : '';
}
function lstatState(at) {
  try { fs.lstatSync(at); return 'present'; } catch (e) { return e && e.code === 'ENOENT' ? 'missing' : 'unsure'; }
}
async function sweepDeadSandboxTasks(opts) {
  const o = opts || {};
  const limit = Number.isInteger(o.limit) && o.limit > 0 ? o.limit : 20;
  const reads = Number.isInteger(o.reads) && o.reads > 0 ? o.reads : 60;
  const ctx = { state: o.state || lstatState, temp: o.temp !== undefined ? o.temp : os.tmpdir() };
  const out = { swept: [], kept: [], known: true };
  if (guardBoot() !== null) return Object.assign(out, { known: false, because: 'a sandbox sweeps nothing' });
  const listed = await runAsync(['/Query', '/FO', 'CSV', '/NH']);   // review 2: the listing off the board's thread too
  const found = kosmosFolderTasks(() => listed);
  if (!found.known) return Object.assign(out, { known: false, because: found.because });
  let read = 0;
  /* Review 3: start at a varying place, so tasks that are always kept (live ones, ones outside temp) cannot use up the
     read budget ahead of the same dead ones at every start. */
  const all = found.sandboxPaths;
  const from = all.length ? (Number.isInteger(o.offset) ? o.offset : Math.floor(Math.random() * all.length)) % all.length : 0;
  for (const at of all.slice(from).concat(all.slice(0, from))) {
    if (!isSandboxAgentTask(at)) { out.kept.push({ path: at, why: 'shape' }); continue; }
    if (out.swept.length >= limit || read >= reads) { out.kept.push({ path: at, why: 'limit' }); continue; }
    read += 1;
    const argStr = await sandboxTaskArgs(at);
    const why = deadSandboxTaskWhy(at, argStr, ctx);
    if (why) { out.kept.push({ path: at, why }); continue; }
    if (guardBoot() !== null) break;   // the same refusal removeSandboxTask makes, checked again before each delete
    /* Review 2: a live test board can register the same name again (/Create /F) after the read above; read it once
       more right before deleting, and keep it if its line changed. */
    const again = await sandboxTaskArgs(at);
    if (again !== argStr) { out.kept.push({ path: at, why: 'changed' }); continue; }
    /* Review 3: a test board back at the same folder writes the very same line, so the folders are checked again too. */
    const whyNow = deadSandboxTaskWhy(at, again, ctx);
    if (whyNow) { out.kept.push({ path: at, why: whyNow }); continue; }
    await runAsync(['/End', '/TN', at]);   // a task not running answers an error here; the delete decides
    const r = await runAsync(['/Delete', '/F', '/TN', at]);
    if (r.ok || NO_SUCH_TASK.test(r.out || '')) out.swept.push({ path: at });
    else out.kept.push({ path: at, why: 'Task Scheduler would not remove it (' + (r.out || '').trim().split(/\r?\n/)[0] + ')' });
  }
  return out;
}

function list() {
  const rows = folderRows();
  return { known: rows.known, names: new Set(rows.rows.map((row) => row.name)) };
}

/* The rows `list` reads, one per agent task of THIS Kosmos: its name and the third CSV column, the task's Status word
   ("Ready", "Running", "Disabled"), localized. kosmos#8417: `switchedOffNames` reads the rows through this same parse. */
const FOLDER_MEMO = { at: null, world: null, answer: null };   // kosmos#8417: one listing per poll, kept as `presence` keeps its answers
function folderRows() {
  const ttl = presenceTtl();
  const world = launchidentity.currentWorldId();
  if (ttl > 0 && FOLDER_MEMO.at !== null && FOLDER_MEMO.world === world && Date.now() - FOLDER_MEMO.at < ttl) return FOLDER_MEMO.answer;
  const answer = folderRowsNow();
  if (ttl > 0 && answer.known) { FOLDER_MEMO.at = Date.now(); FOLDER_MEMO.world = world; FOLDER_MEMO.answer = answer; }
  return answer;
}
/* kosmos#9549: the verbose listing's columns (`/V /FO CSV /NH`). Their ORDER is fixed on every Windows
   language (only the header words are translated, and /NH drops them): HostName, TaskName, Next Run Time,
   Status, Logon Mode, Last Run Time, Last Result, Author, Task To Run, ... (measured on the Windows box,
   2026-11-30: 28 fields, the agent's quoted supervisor-boot.js in the ninth). */
const VERBOSE_NAME_FIELD = 1;
const VERBOSE_STATUS_FIELD = 3;
const VERBOSE_TASK_TO_RUN_FIELD = 8;
function folderRowsNow() {
  /* kosmos#9549: a sandboxed board lists only the tasks IT created (see sandboxRefusal), so it reads the
     verbose listing, whose Task To Run column says whose supervisor each task runs. The product's query
     is exactly what it was. */
  const boot = guardBoot();
  const verbose = boot !== null;   // a sandbox only; /V is slower than the plain listing, which the product keeps
  /* kosmos#10188: a sandbox lists its own folder (SANDBOX_TASK_PREFIX); the product's query is unchanged. */
  const prefix = prefixFor(boot);
  const r = run(['/Query', '/TN', folderOf(prefix), '/FO', 'CSV', '/NH'].concat(verbose ? ['/V'] : []));
  if (!r.ok) {
    if (NO_SUCH_TASK.test(r.out || '')) return { known: true, rows: [] };
    /* kosmos#10188: a sandbox's folder does not exist until its first agent, and NO_SUCH_TASK reads only the English
       sentence, so on another Windows language ask the locale-free whole list: no task in that folder is an empty fleet. */
    if (verbose) {
      const all = machineTaskPaths(run);
      const folder = folderOf(prefix).toLowerCase();
      if (all.known && !all.paths.some((at) => at.toLowerCase().startsWith(folder))) return { known: true, rows: [] };
    }
    return { known: false, rows: [] };
  }
  const rows = [];
  const named = new Set();
  for (const line of String(r.out || '').split('\n')) {
    let fields = verbose ? verboseCsvFields(line) : csvFields(line);
    if (!fields.length) continue;
    if (verbose) {
      if (!lineRunsBoot(fields[VERBOSE_TASK_TO_RUN_FIELD], boot)) continue;   // not this board's (verboseCsvFields read it whole)
      fields = [fields[VERBOSE_NAME_FIELD], '', fields[VERBOSE_STATUS_FIELD]];   // the plain listing's shape, below
    }
    // Task paths come back rooted ("\Kosmos\agent-ava"); our prefix is not.
    const at = fields[0].replace(/^\\+/, '');
    if (!at.startsWith(prefix)) continue;
    /* #1704: the folder holds every Kosmos's agents; a board lists only its own,
       so another world's task is neither a member of this fleet nor a "stray". */
    const name = launchidentity.nameInWorld(at.slice(prefix.length), launchidentity.currentWorldId());
    if (name && !named.has(name)) { named.add(name); rows.push({ name, status: fields.length > 2 ? fields[2] : '' }); }
  }
  return { known: true, rows };
}

/**
 * kosmos#8417: which of this Kosmos's agent tasks are switched off, for the board's "switched off" sentence. The win32
 * arm of `create.disabledJobsResult`, which had none, so a switched-off agent read as a plain stopped one.
 *
 * The answer is the task's own `<Settings><Enabled>`, read by `taskEnabled` (the locale-safe read). The board polls
 * every five seconds, so the switch is remembered per task beside the Status word it was read under, and read again
 * only when that word changes or the task is new to this process. The word is compared, never interpreted.
 *
 * Returns `{ known: true, names, unreadNames }`, or `{ known: false }` when the folder could not be listed.
 * `unreadNames` (kosmos#11825) holds the tasks whose switch has not been read, so a caller can tell an unread switch
 * from one that is on. A task whose switch
 * could not be read is left out of `names`, and is asked again SWITCH_RETRY_MS later or when its Status word changes. A
 * switch that was read is asked again SWITCH_RECHECK_MS later even if the word never moved.
 * At most SWITCH_READS_PER_CALL definitions are read per call, because each is a synchronous schtasks spawn on the
 * board's poll; a task not read yet, or not read again since its word moved, is left out until a later call reaches
 * it. The clock is `setRunningClock`'s seam.
 * `opts.all` (kosmos#11927): only the tasks named in `opts.names` are read, each one now (not served from the memory
 * above, so a switch turned off under an unchanged Status word is seen); with no names (no caller does this today, only
 * the tests), every task not read yet or due. An empty `names` lists nothing and reads nothing.
 * No capped read is made for the rest, so a folder full of old tasks (about 125, most switched off, on one real box)
 * costs one folder listing plus one read per named agent, and old tasks first in the folder cannot spend the time.
 * `opts.deadline` (a Date.now() time) ends the reads: past it nothing more is asked (already past at the start, not even
 * the folder listing: the answer is unknown). A named task not read in this call, for time or because its read failed,
 * is in `unreadNames` and never in `names`, whatever was remembered; a failed read leaves the memory as it was. Each read keeps run()'s own SCHTASKS_TIMEOUT_MS, so one started just before the deadline can run that long past
 * it. For a one-off read that must answer whole (`kosmos after-restart`), never for the poll.
 */
const SWITCH_SEEN = new Map();   // task name -> { status, enabled, dueAt } (enabled undefined: the switch could not be read)
const SWITCH_READS_PER_CALL = 4;
const SWITCH_RETRY_MS = 60000;
const SWITCH_RECHECK_MS = 600000;
function switchedOffNames(opts) {
  const all = !!(opts && opts.all === true);
  const want = all && opts && Array.isArray(opts.names) ? new Set(opts.names) : null;
  const deadline = all && opts && Number.isFinite(opts.deadline) ? opts.deadline : null;
  if (want && want.size === 0) return { known: true, names: new Set(), unreadNames: new Set() };   // nothing asked for
  if (deadline !== null && Date.now() >= deadline) return { known: false };   // no time left even to list the folder
  const rows = folderRows();
  if (!rows.known) return { known: false };
  const now = (nowFn || Date.now)();
  let reads = all ? 0 : SWITCH_READS_PER_CALL;   // kosmos#11927: an all-read makes no capped reads
  const names = new Set();
  const unreadNames = new Set();
  const seen = new Map();
  for (const row of rows.rows) {
    const tn = taskName(row.name);
    let kept = SWITCH_SEEN.get(tn);
    if (kept && kept.status !== row.status) kept = null;   // the word moved: what was read under the old one is not used
    const whole = all && (!want || want.has(row.name)) && (deadline === null || Date.now() < deadline);   // kosmos#11927
    const due = !kept || now >= kept.dueAt || (whole && (want !== null || kept.enabled === undefined));
    /* kosmos#11927: a named switch counts in this answer only if it was read now. One not reached in time, or whose read
       failed, is said unread rather than taken from memory; a failed read keeps what the poll already knew. */
    const named = want !== null && want.has(row.name);
    let readNow = false;
    if (due && (whole || reads > 0)) {
      if (!whole) reads -= 1;
      let en;
      try { en = taskEnabled(row.name); } catch { en = null; }
      const enabled = (en && en.known && en.registered) ? en.enabled : undefined;
      readNow = enabled !== undefined;
      if (!(named && enabled === undefined && kept && kept.enabled !== undefined)) {
        kept = { status: row.status, enabled, dueAt: now + (enabled === undefined ? SWITCH_RETRY_MS : SWITCH_RECHECK_MS) };
      }
    }
    const notThisTime = named && !readNow;
    if (!kept || kept.enabled === undefined || notThisTime) unreadNames.add(row.name);
    if (!kept) continue;
    seen.set(tn, kept);
    if (kept.enabled === false && !notThisTime) names.add(row.name);
  }
  /* kosmos#11927: a named agent with no row in this listing (its task gone or made again since the caller listed the
     folder) was not read, so it is unread, never on. */
  if (want) for (const n of want) if (!rows.rows.some((r) => r.name === n)) unreadNames.add(n);
  SWITCH_SEEN.clear();
  for (const [tn, kept] of seen) SWITCH_SEEN.set(tn, kept);
  return { known: true, names, unreadNames };
}

/**
 * Is a job registered for this agent, and is it enabled?
 * Returns { registered, enabled } or { registered:false } -- never throws.
 *
 * 📌 KEPT AS A BOOLEAN ON PURPOSE. `remove.js` asks this to decide what to DO,
 * and there both "no job" and "we could not see one" lead to the same act. Use
 * `presence` wherever the answer becomes a sentence somebody reads.
 */
function status(name, worldId) {
  const p = presence(name, worldId);
  return p.registered ? { registered: true, enabled: p.enabled } : { registered: false };
}
/* kosmos#9403: presence and status without holding the board's thread (runAsync), with the same memo: an answer kept
   within the TTL is served, and only a known answer is kept. */
async function presenceAsync(name, worldId) {
  const tn = taskName(name, worldId);
  const ttl = presenceTtl();
  const kept = ttl > 0 ? PRESENCE_MEMO.get(tn) : null;
  if (kept && Date.now() - kept.at < ttl) return Object.assign({}, kept.answer);
  const generation = READS_GENERATION;
  const started = Date.now();
  const answer = presenceFrom(await runAsync(['/Query', '/TN', tn, '/FO', 'LIST']));
  // Not across a forget (generation), and never over an answer from a look that STARTED later (a sync look while this
  // one was in flight, or a later async one that finished first); start is compared with start.
  const newer = PRESENCE_MEMO.get(tn);
  if (ttl > 0 && answer.known && generation === READS_GENERATION && !(newer && (newer.started ?? newer.at) >= started)) {
    PRESENCE_MEMO.set(tn, { at: Date.now(), started, answer: Object.assign({}, answer) });
  }
  return answer;
}
async function statusAsync(name, worldId) {
  const p = await presenceAsync(name, worldId);
  return p.registered ? { registered: true, enabled: p.enabled } : { registered: false };
}

/* kosmos#9705: `taskEnabled` and `start` without holding the board's thread, for the board's stop notice
   (engine/stopnotice.js), which runs on a timer. The same reads and the same answers as the sync forms (taskEnabled
   decodes through the same taskEnabledFromQuery; start refuses a sandbox's task the same way), over runAsync. */
async function taskEnabledAsync(name, worldId) {
  return taskEnabledFromQuery(await runAsync(['/Query', '/TN', taskName(name, worldId), '/XML']));
}
async function startAsync(name, worldId) {
  const refused = sandboxRefusal(name, worldId);   // kosmos#9549
  if (refused) return refused;
  return startedOk(await runAsync(['/Run', '/TN', taskName(name, worldId)]));
}

/* The reverse of xmlEscape. `&amp;` is undone LAST: xmlEscape escapes `&` FIRST,
   so a literal `&lt;` in a path was written `&amp;lt;`, and undoing `&amp;` before
   `&lt;` would wrongly collapse it to `<`. Undo the named entities first, the
   ampersand last, and the round-trip is exact. */
function xmlUnescape(v) {
  return String(v)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, '\'')
    .replace(/&amp;/g, '&');
}

/**
 * The account directory a registered agent's task carries (#2614) -- the win32
 * analogue of the launchd plist's CLAUDE_CONFIG_DIR that `create.readJob` reads
 * on a Mac. A win32 agent has no plist; its configDir rides the Scheduled Task
 * argv (position 4, `taskExec`), so restore-refuse (#2609/remove.js) had nothing
 * to read on Windows and skipped the check, leaving a win32 agent restorable into
 * the #1659 blank-agent state.
 *
 * Read it back from the task's own definition: `/Query /XML` returns the XML
 * `taskXml` wrote, so unescape the `<Arguments>` element and split its quoted
 * tokens (every token is quoted, and a Windows path cannot contain `"`). Those
 * tokens ARE node's `process.argv`: `taskXml` wraps the command as a headless
 * conhost, so the argument line is `--headless "<node>" "<supervisor>"
 * "<name>" "<cwd>" ...`, and `tokens.slice(2)` reconstructs exactly the
 * `process.argv.slice(2)` that `win32supervisor.main` itself consumes. Hand that
 * to the ONE canonical parser (`win32supervisor.specFromArgv`) rather than
 * re-deriving the positions here -- a second derivation of the same fact is the
 * defect this lane is warned against, and slicing at 2 stays correct as the argv
 * grows append-only (a new trailing field cannot move `configDir` off index 3).
 * `specFromArgv` maps `'-'`/empty to undefined (a default-account agent), which we
 * surface as null: no configDir to check, exactly as the Mac side leaves
 * `configDir: null` untouched.
 *
 * ⚠️ SELF-CHECK ON THE NAME. The 2-token wrapper prefix (node + supervisor) is an
 * assumption about the current headless shape, not an invariant like the argv's
 * append-only order. If a future wrapper prepends a different number of tokens,
 * `slice(2)` would land mid-argv and hand back some other field as the configDir
 * -- a silent wrong directory that would falsely block or falsely allow a restore.
 * So we require the reconstructed `spec.name` to equal the name we queried by
 * (`taskExec` writes it at argv[0]); a mismatch means the line is not the shape we
 * understand, and admitting `known: false` is far safer than guessing a configDir
 * from a misparsed line. A pre-headless task (one wrapper token) fails this check
 * and simply does not get the guard, which is no worse than before this change.
 *
 * Shape mirrors `presence`: `{ known: false }` when schtasks would not answer, or
 * the line is not the shape we understand (an unreadable task must never read as
 * "no account dir set" and silently drop the guard); `{ known: true, configDir }`
 * otherwise, with configDir null when the task carries none. `specFromArgv` is
 * required lazily so win32job does not pull the supervisor's whole module tree at
 * load time.
 *
 * ⚠️ EACH CALL SHELLS ONE schtasks PROCESS. That is right for the single
 * restore-time check, but the #2615 screen field calls the caller once per removed
 * agent on the board's 5s poll, so on a win32 board this is a per-agent spawn per
 * poll. Bounded by removed-agent count and deferred rather than cached here (a
 * stale configDir in a safety check is worse than a bounded spawn); the batched
 * read is tracked in #2717.
 */
/* #1704 PR4: the read and parse, factored out of configDirFor so importing an agent
   can read the whole spec (runner, model, account) of ANOTHER Kosmos's task
   (`worldId`). `{known: true, registered: false}` when there is no such task;
   `{known: false, because}` when it could not be read or is not a shape we
   understand; `{known: true, registered: true, spec}` otherwise. This is the RAW
   read, uncached; every production reader goes through `cachedTaskSpec` below. */
/* ONE read of a task's own definition (`/Query /XML`), shared by the spec parse
   below and the enabled-state read (`taskEnabled`, review round 2), so the two
   cannot disagree about what the query answered or how it was decoded. Uncached.
   `{known: true, registered: false}` for no such task; `{known: false, because}`
   when schtasks would not answer; `{known: true, registered: true, xml}` otherwise. */
function readTaskXml(name, worldId) {
  return taskXmlFromQuery(run(['/Query', '/TN', taskName(name, worldId), '/XML']));
}

/* The classify-and-decode half of `readTaskXml`, over a `/Query /XML` answer from ANY
   runner (#2973). The board's task (`Kosmos\board`) is queried through
   engine/win32board.js's own command seam, and it has to be read exactly the way an
   agent's is, so both hand their raw answer here rather than keeping a second copy
   of the decode or the not-found rule. */
function taskXmlFromQuery(r) {
  if (!r.ok) {
    if (NO_SUCH_TASK.test(r.out || '')) return { known: true, registered: false };
    return { known: false, because: (r.out || '').trim().split('\n')[0] || 'schtasks would not answer' };
  }
  /* WARNING: schtasks /Query /XML output encoding is NOT guaranteed utf8, and run()
     decodes as utf8. Two defenses, for two different reports, because guessing the
     encoding wrong would silently disarm the guard on real Windows while every Mac
     test passed (the round-trip tests inject a JS string and cannot see the decode
     at all):
     - A genuine UTF-8-with-BOM report decodes to a leading U+FEFF; strip it.
     - A UTF-16 report decoded as utf8 arrives with a NUL between every character
       (its FF FE BOM does NOT survive as U+FEFF -- utf8 turns those bytes into
       U+FFFD -- so the NUL strip, not the BOM strip, is what rescues this case);
       strip the NULs and an ASCII task line comes back whole.
     A genuine utf8 report carries neither a BOM nor NULs, so this is a no-op there.
     The true encoding is confirmed on a live box in the QA loop; this keeps a wrong
     guess from disarming the guard rather than merely mis-reading it. */
  const out = String(r.out || '').replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  return { known: true, registered: true, xml: out };
}

/* The quoted tokens of a task's argument line (taskExec writes every argument quoted). kosmos#10803: shared by
   taskSpec and sweepDeadSandboxTasks, so the two read a line one way. */
function argTokens(argStr) {
  const tokens = [];
  const re = /"([^"]*)"/g;
  let t;
  while ((t = re.exec(String(argStr || ''))) !== null) tokens.push(t[1]);
  return tokens;
}

/* The spec parse, over the one shared definition read above. */
function taskSpec(name, worldId, given) {
  const read = given || readTaskXml(name, worldId);   // `given`: the same read made by an async caller (cachedTaskSpecAsync)
  if (!read.known || !read.registered) return read;
  const m = /<Arguments>([\s\S]*?)<\/Arguments>/.exec(read.xml);
  /* A registered task whose definition carries no argument line we can read is not a
     shape we understand, so admit it (known:false) rather than asserting a confident
     "no configDir" the way an absent task legitimately can. */
  if (!m) return { known: false, because: 'the task definition had no argument line we could read' };
  const argStr = xmlUnescape(m[1]);
  /* A U+FFFD in the argument line means the utf8 decode hit bytes it could not
     represent -- a UTF-16 report whose NON-ASCII path (an accented account folder)
     the NUL strip cannot recover. Returning the corrupted directory would be a
     silently wrong configDir that the (usually ASCII) name self-check below would not
     catch, so refuse to guess rather than block or allow a restore on it. */
  if (argStr.indexOf('\uFFFD') !== -1) {
    return { known: false, because: 'the task argument line came back in an encoding we could not decode cleanly' };
  }
  const { specFromArgv } = require('./win32argv');
  const spec = specFromArgv(argTokens(argStr).slice(2));
  if (spec.name !== name) {
    return { known: false, because: 'the task argument line is not the shape we can read a configDir from' };
  }
  /* #3013: carry the task's enabled state too, parsed from the SAME XML this read
     already holds -- via the shared `enabledFromTaskXml`, NOT a second derivation
     (convention 5). One cached read then yields both the config (argv) and a
     locale-safe enabled flag (`<Settings><Enabled>`), so the trust card's enabled
     gate costs no extra spawn. `undefined` when the setting could not be read; a
     reader that needs it (the trust card) fails closed on that. disable/enable bust
     this cache (see the TASK_SPEC_CACHE header), so the flag stays fresh. */
  const en = enabledFromTaskXml(read);
  const enabled = (en && en.known && en.registered) ? en.enabled : undefined;
  return { known: true, registered: true, spec, enabled };
}

/* The task's definition, answered from memory when it is known (#2717). Same
   three shapes as `taskSpec`. "There is no task" is as stable as a definition,
   and it is the case a REMOVED agent whose task is already gone hits on every
   single poll, so it is remembered like any other known answer; `install`
   re-registering one busts it. `worldId` names ANOTHER Kosmos's task, keyed
   apart from this world's. */
function cachedTaskSpec(name, worldId) {
  const remembered = TASK_SPEC_CACHE.get(taskName(name, worldId));
  if (remembered) return remembered;
  return rememberTaskSpec(name, worldId, taskSpec(name, worldId));
}
/* kosmos#9403 review 4: `cachedTaskSpec` without holding the board's thread. An account move re-registers each agent's
   task (create.setAccount -> install), which forgets its definition, so the restart's first sync reader
   (status.readIdentity -> create.recordedRunner -> readJob) ran one `schtasks /Query /XML` on the board's thread per
   agent (measured on a Windows runner, PR #9991). remove.restartSteps asks this first, through the async runner, so
   those readers find it remembered. The same read, decode and parse as the sync form (taskSpec over taskXmlFromQuery),
   the same one writer (rememberTaskSpec, known answers only); not stored across a forget, and never over an answer a
   sync read stored while this one was in flight. */
async function cachedTaskSpecAsync(name, worldId) {
  const tn = taskName(name, worldId);
  const remembered = TASK_SPEC_CACHE.get(tn);
  if (remembered) return remembered;
  const generation = specGeneration(tn);
  const answer = taskSpec(name, worldId, taskXmlFromQuery(await runAsync(['/Query', '/TN', tn, '/XML'])));
  const now = TASK_SPEC_CACHE.get(tn);
  if (now) return now;
  return generation === specGeneration(tn) ? rememberTaskSpec(name, worldId, answer) : answer;
}

/* What a task's definition means when it says nothing about whether it is switched
   on. Microsoft's Task Scheduler schema declares `settingsType/Enabled` as
   `type="boolean" default="true"` (learn.microsoft.com, "Enabled (settingsType)
   Element"), so an absent element is an enabled task. */
const TASK_ENABLED_DEFAULT = true;

/**
 * Is this task switched on? Read from its OWN DEFINITION (review round 2).
 *
 * 🛑 NOT FROM `presence`'s LIST TEXT, which is what a DECISION must never use.
 * `presence` searches the whole `/FO LIST` output for "disabled", and that output
 * also prints the task's name and the machine's: measured, an ENABLED
 * `agent-disabled-bot` read as switched off. It is also localized, so on a
 * non-English Windows a switched-off task reads as on. `<Settings><Enabled>` in
 * `/Query /XML` is neither: the XML is locale-independent, and that element holds
 * only the switch. Measured: `<Enabled>false</Enabled>` after `/Change /DISABLE`.
 *
 * UNCACHED, deliberately: the callers decide something (a setter's re-register,
 * a Kosmos switch's pause), and a switch flipped since the definition was
 * remembered has to be seen. `install` and `/Change` would not bust the cache.
 *
 * `{known: true, registered: false}` for no such task; `{known: false, because}`
 * when schtasks would not answer or the definition is not a shape we can read;
 * `{known: true, registered: true, enabled}` otherwise.
 */
function taskEnabled(name, worldId) {
  return enabledFromTaskXml(readTaskXml(name, worldId));
}

/* `taskEnabled` over a `/Query /XML` answer another module's runner produced (#2973:
   the board's own task). Same three shapes, same decode, same Settings-scoped parse
   and schema default, because it IS the same code: measured 2026-09-12 on a scratch
   task, Windows omits `<Settings><Enabled>` for an enabled task and writes
   `<Enabled>false</Enabled>` there after `/Change /DISABLE`. */
function taskEnabledFromQuery(r) {
  return enabledFromTaskXml(taskXmlFromQuery(r));
}

/* #6231 item 7: `taskEnabled` as an async step -- the put-back's "keep its switch" read run off the board's
   thread. Yields the one `/Query /XML` to engine/remove.js's runner and decodes it through the SAME
   `taskEnabledFromQuery` (= enabledFromTaskXml . taskXmlFromQuery) the sync path uses, so the enabled flag a
   reinstall preserves cannot differ between the sync and step forms. A read (`/Query`), so it does NOT clear
   PRESENCE_MEMO -- `run()` clears only on a mutating call, and the sync `taskEnabled` reads through `run` the
   same way. Same three return shapes as `taskEnabled`. */
function* taskEnabledSteps(name, worldId) {
  const r = yield { exec: ['schtasks.exe', ['/Query', '/TN', taskName(name, worldId), '/XML'], { timeout: SCHTASKS_TIMEOUT_MS }] };
  return taskEnabledFromQuery(win32StepResult(r));
}

function enabledFromTaskXml(read) {
  if (!read.known || !read.registered) return read;
  const settings = /<Settings>([\s\S]*?)<\/Settings>/.exec(read.xml);
  if (!settings) return { known: false, because: 'the task definition had no settings we could read' };
  const flag = /<Enabled>\s*(true|false|1|0)\s*<\/Enabled>/.exec(settings[1]);
  if (!flag && /<Enabled>/.test(settings[1])) {
    return { known: false, because: 'the task setting that says whether it is switched on was not true or false' };
  }
  return { known: true, registered: true, enabled: flag ? (flag[1] === 'true' || flag[1] === '1') : TASK_ENABLED_DEFAULT };
}

function configDirFor(name) {
  /* A projection of the one remembered definition. Existence is not cached and
     is still checked by the caller on every ask. Each answer is a fresh frozen
     object, so a caller cannot poison the next one. */
  const read = cachedTaskSpec(name);
  if (!read.known) return { known: false, because: read.because };
  if (!read.registered) return Object.freeze({ known: true, configDir: null });
  return Object.freeze({ known: true, configDir: read.spec.configDir || null });
}

module.exports = {
  sandboxed /* kosmos#9998 */, listForPresence /* kosmos#9998 */,
  TASK_PREFIX, SANDBOX_TASK_PREFIX, taskPrefix, taskName, taskExec, taskXml, taskUser, xmlEscape, xmlUnescape, headlessExec,
  install, installSteps, disable, enable, end, start, endSteps, startSteps, runningSteps, win32StepResult, remove, status, presence, list, machineTaskPaths, kosmosFolderTasks, configDirFor, taskSpec, taskFilePath,
  cachedTaskSpec, cachedTaskSpecAsync /* kosmos#9403 */, forgetTaskSpec /* kosmos#11426: another Kosmos's task, read fresh */, switchedOffNames, taskEnabled, taskEnabledFromQuery, taskEnabledSteps, csvFields, commandsAreReal, REFUSED_IN_TEST,
  schtasksMayRunInThisProcess,
  sandboxBootPath, sandboxRefusal, sandboxSameNameRefusal /* kosmos#10188 */, removeSandboxTask, isSandboxAgentTask, sweepDeadSandboxTasks /* kosmos#10803 */, guardBoot /* kosmos#10190: for win32uninstall's own sandbox check only */, setSandboxGuard, verboseCsvFields /* kosmos#9549 */, sandboxAnchoredPath, foreignTaskRefusal /* kosmos#9557 */,
  setRunner, setAnchorer, setLiveness, setRunningClock, setPresenceTtl, PRESENCE_TTL_MS, statusAsync, presenceAsync, runAsync /* kosmos#9403 */, taskEnabledAsync, startAsync /* kosmos#9705 */ };
