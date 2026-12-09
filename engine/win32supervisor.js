'use strict';
/**
 * Keeping a Windows agent alive: what launchd gives the Mac for free.
 *
 * 🛑 THE MAC'S SHAPE, WHICH THIS MIRRORS RATHER THAN REINVENTS (Splinter, the
 * 2026-09-07 lifecycle write-up). A Mac agent is a launchd job with
 * `RunAtLoad=true` (start at login), `KeepAlive=true` (respawn on ANY exit) and
 * `ThrottleInterval=30` (a crash-loop limps at 30s instead of spinning). Its
 * ProgramArguments run `bin/agent-supervisor.sh`, which does NOT exit while the
 * agent lives -- it parks in `while tmux has-session; do sleep; done`. The chain
 * is: agent dies -> session vanishes -> loop exits -> supervisor exits ->
 * KeepAlive respawns the supervisor -> it starts a new agent.
 *
 * 🔑 ONE SUPERVISOR FOR EVERY AGENT, NEVER A COPY PER AGENT. That is the Mac's
 * hardest-won rule on this file: the per-agent-copy version "shipped every bug N
 * times". This module is that one implementation; the per-agent facts arrive as
 * arguments.
 *
 * ⚠️ WHERE THIS DELIBERATELY DIVERGES, AND WHY. On the Mac the RESPAWN belongs to
 * launchd and the supervisor only watches. Windows has no launchd: the analog is
 * a Scheduled Task, and a task's restart-on-failure keys on a NON-ZERO exit, so a
 * supervisor that exited cleanly when its agent died would not be restarted at
 * all. Rather than encode the respawn in a task setting whose semantics differ
 * from KeepAlive's, the loop lives HERE -- respawn and throttle in code, where
 * both are testable from any platform. The task keeps only the half Windows does
 * well: start at logon. Nothing restarts a supervisor that dies -- the task has
 * no restart-on-failure (`win32job.taskXml`) -- until the next logon.
 *
 *      launchd                          this module
 *      RunAtLoad ......................  Scheduled Task, at-logon trigger
 *      KeepAlive ......................  the respawn loop below
 *      ThrottleInterval 30 ............  THROTTLE_MS below
 *      supervisor parks on has-session   watch() polls the recorded session id
 *
 * ⚠️ AND A REBOOT NEEDS A LOGIN, on both platforms. launchd's RunAtLoad is a
 * per-user agent: it fires at the next USER LOGIN, not at headless boot. An
 * at-logon Scheduled Task has exactly the same property, so this does not paper
 * over the difference -- a box that reboots to a locked login screen brings no
 * fleet back on either OS until somebody signs in.
 */

const cp = require('node:child_process');

const win32channel = require('./win32channel');
const win32launch = require('./win32launch');
const win32sessions = require('./win32sessions');
const { specFromArgv } = require('./win32argv');

/* The Mac's ThrottleInterval, in the same units the Mac states it. A crash-loop
   must limp, not spin: without this a agent that dies instantly would be
   respawned as fast as the loop runs, which is a fork bomb with extra steps. */
const THROTTLE_MS = 30 * 1000;

/* How often the watch loop asks whether the agent is still there. The Mac's
   `tmux has-session` poll is the same idea; this is cheap (one `claude agents
   --json`) and 5s is far below any human-visible restart delay. */
const POLL_MS = 5 * 1000;

/* How long after a start to check the agent actually REGISTERED before calling it
   stuck (#2281). win32launch measured a trust-pre-accepted streaming session
   registering in `claude agents --json` in ~5s; 90s is far past that AND past a
   large-repo cold start (which a 45s bar could cross, crying wolf on a healthy
   agent), so a session still absent at 90s genuinely started and did not register.
   Checked ONCE per start (a one-shot timer that self-cancels the moment the agent
   is its own child no longer), never a poll: a healthy agent registers long before
   it fires. Whether that non-registration is a TRUST hang is decided by a positive
   signal -- is the folder recorded trusted in the config the agent reads -- not by
   the timer alone (a slow start and a trust hang look identical from the timer). */
const REGISTRATION_GRACE_MS = 90 * 1000;

/* The liveness seam. Tests replace it; production asks the runner. Returns the
   array `claude agents --json` produces, or null when we could not ask -- and
   NULL IS NOT DEATH, which is the distinction the whole loop turns on. */
let liveFn = null;
function setLiveReader(fn) { liveFn = typeof fn === 'function' ? fn : null; }
function liveSessions(bin) {
  if (liveFn) return liveFn();
  try {
    /* 🔑 THE RUNNER'S BINARY WHEN WE HAVE IT, `claude` WHEN WE DO NOT. A task
       starts with the user's logon environment, and whether `%USERPROFILE%\.local\bin`
       is on that PATH is not ours to assume -- `claude install` puts it there, and a
       fleet must not go blind because it did not. The absolute path rides argv (see
       specFromArgv); this is the same fallback win32launch takes for the spawn. */
    const out = cp.execFileSync(bin || 'claude', ['agents', '--json'], { encoding: 'utf8', timeout: 15000 });
    const v = JSON.parse(out);
    return Array.isArray(v) ? v : null;
  } catch { return null; }
}

/**
 * Is this session still running?
 *
 * 🛑 THREE ANSWERS, NOT TWO, and collapsing them is how a fleet eats itself.
 * `true` it is alive; `false` it is provably gone; `null` WE COULD NOT ASK.
 * Treating null as death would respawn a healthy agent every time the runner was
 * briefly unreadable -- and then adopt-not-replace would be the only thing
 * standing between that and two agents under one name.
 */
function isAlive(sessionId, live) {
  const list = live === undefined ? liveSessions() : live;
  if (list === null) return null;
  return list.some((a) => a && a.sessionId === sessionId);
}

/**
 * Is somebody ELSE already running under this name?
 *
 * ⚠️ ADOPT, NEVER REPLACE -- and on a foreign session, WAIT. The Mac's supervisor
 * adopts an existing healthy session and only creates one when none exists; a
 * same-named session it does not own makes it wait rather than kill. Killing
 * would let a stale supervisor take out a live agent, so the conservative answer
 * is the safe one in both directions.
 */
function ourLiveSession(name, live) {
  const list = live === undefined ? liveSessions() : live;
  if (list === null) return null;
  /* The ownership record is the only thing that ties a live session to a Kosmos
     name -- `claude agents --json` reports a cwd-derived name, not ours (measured:
     a session recorded as `winagent-1` reports itself as `real-launch-8c`). Read
     once per cycle rather than per session; the record is a single small file. */
  let recorded;
  try { recorded = win32sessions.read(); } catch { return null; }
  if (!recorded) return null;
  for (const a of list) {
    if (!a || !a.sessionId) continue;
    const rec = recorded[a.sessionId];
    if (win32sessions.rowIsUnder(rec, name)) return a.sessionId;
  }
  return null;
}

/* kosmos#6570: the Claude account folder a supervised agent's usage readings are recorded in, or null. Claude only:
   another runner's configDir is its own provider's home (a CODEX_HOME, a GROK_HOME), never a Claude account. */
function usageDirFor(spec) {
  const s = spec || {};
  return (s.runner || 'claude') === 'claude' ? require('./win32streamstate').claudeAccountDirFor(s.configDir) : null;   // an omitted runner means Claude (win32launch)
}

/**
 * One supervision cycle: make sure an agent for `spec` is running, and return
 * what happened. Pure-ish -- it does no waiting, so a test can drive the whole
 * state machine without a clock.
 *
 * Returns { action, sessionId?, because? } where action is one of:
 *   'adopted'   an agent for this name was already live; we did not start one
 *   'started'   none was live, so we launched
 *   'waiting'   we could not ask the runner -- do NOTHING, ask again later
 *   'refused'   the launch itself was refused (trust, a bad folder, a dead spawn)
 *
 * kosmos#10589: its launch carries no agentChat (nor permissionSettings or mcpConfig): a Claude agent started here would
 * run a chat plugin the account turns on in the default chat folder. Nothing in production selects this path today;
 * one that does must pass the spec main() builds.
 */
function ensureRunning(spec) {
  const s = spec || {};
  const live = liveSessions();
  if (live === null) {
    /* ⚠️ THE MOST IMPORTANT BRANCH IN THE FILE. An unreadable runner is not an
       absent agent. Starting one here is how a transient failure becomes two
       agents under one name -- the exact collision adopt-not-replace exists to
       prevent, arriving through the back door. */
    return { action: 'waiting', because: 'we could not ask which agents are running, so we changed nothing' };
  }

  const mine = ourLiveSession(s.name, live);
  if (mine) return { action: 'adopted', sessionId: mine };

  const r = win32launch.launch({
    name: s.name, runner: s.runner, cwd: s.cwd,
    claudeBin: s.claudeBin, configDir: s.configDir, model: s.model,
    platform: s.platform || 'win32',
  });
  if (!r.ok) return { action: 'refused', because: r.because };
  return { action: 'started', sessionId: r.sessionId };
}

/**
 * The supervision loop. Runs until `stop()` is called on the returned handle --
 * it does NOT exit when the agent dies, because on this platform there is no
 * KeepAlive above it to notice.
 *
 * `sleep` is injected so a test can drive years of supervision in milliseconds.
 */
function supervise(spec, opts) {
  const o = opts || {};
  const sleep = o.sleep || ((ms) => new Promise((res) => setTimeout(res, ms)));
  const throttleMs = o.throttleMs === undefined ? THROTTLE_MS : o.throttleMs;
  const pollMs = o.pollMs === undefined ? POLL_MS : o.pollMs;
  const onEvent = typeof o.onEvent === 'function' ? o.onEvent : () => {};

  let running = true;
  const handle = { stop() { running = false; } };

  handle.done = (async () => {
    let lastStart = 0;
    while (running) {
      const now = o.now ? o.now() : Date.now();
      /* THE THROTTLE, and it gates the START rather than the loop: a healthy
         adopted agent must not be made to wait 30s to be noticed, but a crashing
         one must not be restarted faster than that. */
      const sinceStart = now - lastStart;
      if (lastStart && sinceStart < throttleMs) {
        const alive = isAlive(handle.sessionId, undefined);
        if (alive === true) { await sleep(pollMs); continue; }
        onEvent({ action: 'throttled', waitMs: throttleMs - sinceStart });
        await sleep(Math.min(pollMs, throttleMs - sinceStart));
        continue;
      }

      const r = ensureRunning(spec);
      onEvent(r);
      if (r.action === 'started') { lastStart = now; handle.sessionId = r.sessionId; }
      else if (r.action === 'adopted') { handle.sessionId = r.sessionId; }
      await sleep(pollMs);
    }
  })();

  return handle;
}

/* The argument vector the Scheduled Task runs is parsed by `win32argv.specFromArgv`
   (required above), which states the positional, append-only contract. It moved
   into that leaf module (#1704) because the anchored boot shim has to read the
   agent's world from the same line BEFORE this module's store-using requires
   load; it is re-exported below so existing callers keep working. */

/* kosmos#8928 slice 2: whether this run may end the agent's orphaned browser servers. OFF on Windows until measured
   there: the scripts have never run on Windows, and one premise (that a server whose parent is gone belongs to an
   ended session) would end a LIVE session's browser if Claude on Windows started its server through a process that
   exits. When a Windows box has measured the real parent chain and one real pass, turning it on is this line: a real
   start calls main(args) with no deps (the anchored boot shim, win32anchor.BOOT_JS, and the entry below), so return
   `deps === undefined || ...`. */
function endOrphansFor(deps) { return deps !== null && typeof deps === 'object' && deps.endOrphans === true; }
/* kosmos#8928: the agent's own browser config, asked by its name. A function of the spec so a test can check the
   name reaches launchConfig without starting an agent. */
function browserFor(spec, ab, live) {
  return () => (ab || require('./agentbrowser')).launchConfig({ agent: spec.name, orphans: { live: live === true } });
}
/**
 * The process entry point.
 *
 * 🔑 EXPORTED, BECAUSE THE TASK NO LONGER RUNS THIS FILE DIRECTLY. A Scheduled
 * Task is durable and this file is not: it lives under the extract root, which
 * moves with every update (see engine/win32anchor.js). The task runs the anchored
 * shim instead, and the shim resolves the current engine and calls THIS. Keeping
 * the `require.main` guard as well means the file still runs standalone, which is
 * how it gets driven by hand on the box.
 *
 * 🛑 IT SUPERVISES THE STREAMING AGENT, NOT THE DETACHED ONE (7c-2). This called
 * `supervise()` -- which watches a detached agent nobody holds the stdin of, and
 * that is precisely why a Windows agent could not be TOLD anything. Pointing the
 * task at `superviseStreaming` is what makes delivery possible at all: the agent
 * the supervisor starts is its own child, its stdin is the message channel, and
 * `handle.send()` is the thing `chat.js`'s win32 arm will call.
 *
 * ⚠️ AND IT IS ONE SWITCH, NOT A MODE FLAG, ON PURPOSE. Two supervision shapes
 * selectable at runtime would mean two live paths, each half-exercised, which is
 * the shape every defect in this lane arrived in. `supervise()` stays exported
 * and tested -- it is the adoption watcher, and the measured knowledge in it is
 * worth keeping -- but nothing in production selects it.
 */
function main(argv, deps) {
  const d = deps || {};
  const spec = specFromArgv(argv);
  if (!spec.name || !spec.cwd) {
    process.stderr.write('kosmos win32 supervisor: needs <name> <cwd>\n');
    process.exit(2);
  }
  let last = null;
  /* 🔑 THE PERSISTED SIDE OF THE STDERR WRITES (#3441). The task does not redirect
     this process's stderr anywhere, so every line said below would otherwise be
     dropped the instant it is written -- which is why a codex agent could fail
     silently for days (#3439) with no error to see on the box. `say` writes to
     BOTH: stderr (kept, for where a task log IS captured) and a bounded, redacted
     per-agent file the box can read back. Lazy require, like win32streamstate
     below, so the boot shim reads argv before this store-using module loads.
     Never fatal: the file write swallows its own errors, and the stderr write is
     wrapped so a broken pipe cannot blank a tick either. Every agent through this
     sink benefits -- the codex arm below emits its turn-failed lines here too. */
  const log = require('./win32supervisorlog').logger(spec.name);
  const say = (line) => {
    try { process.stderr.write(line + '\n'); } catch { /* best effort, as the raw writes were */ }
    log.line(line);
  };
  /* 🔑 THE RUNNER PICKS THE SUPERVISION SHAPE (#3380). A codex agent cannot be held
     as a persistent `stream-json` child -- codex does not speak that protocol -- so
     it gets its own per-turn loop. The claude path is UNCHANGED and remains the
     default; the codex path reuses the same channel, host-watch and stop wiring
     below because its handle exposes the same `send`/`stop`/`sessionId` surface. */
  /* 🔑 THE AGENT'S OWN BROWSER (engine/agentbrowser.js), wired HERE and nowhere
     else, the way the state publisher below is: main() is the one production
     launch, so no suite that drives the loops directly grows a flag. A function,
     asked at every (re)launch, so an install that finishes while this agent runs
     reaches it on its next restart. Claude only for now; codex is a follow-up. */
  const perTurn = spec.runner === 'codex' || spec.runner === 'gemini' || spec.runner === 'grok' || spec.runner === 'antigravity'   // #3568: agy too (engine/win32agy.js)
    || spec.runner === 'muse';   // kosmos#5953: Meta's Muse Code too (engine/win32muse.js)
  /* kosmos#5953 (Homer's 10-12 build): a Muse turn runs through engine/muserun.js, which goes live only once a real-start
     path has said so (CLAUDE.md convention 3). This is the Windows Muse agent's real start, as musefront.main() is the
     Mac pane's; never in a test process, which stays fail-closed. */
  if (spec.runner === 'muse') {
    const gate = require('./live-execution');
    if (!gate.inTestProcess()) gate.allowLiveExecution();
  }
  if (!perTurn) {
    const browser = d.agentBrowser || browserFor(spec, d.agentBrowserModule, endOrphansFor(deps));
    spec.mcpConfig = () => browser();
    /* #5406: the agent does not stop on a prompt the person's own ask rules raise (a Kosmos-owned settings file with
       one PermissionRequest hook, engine/agentpermission.js). Asked per launch, like the browser; never throws. */
    const permission = d.agentPermission || (() => require('./agentpermission').ensureSettings());
    spec.permissionSettings = () => permission();
    /* kosmos#10589: the chat plugin decided for this agent at every launch, as the Mac pane does (engine/agentchat.js):
       its own settings file with the plugin OFF and DISCORD_STATE_DIR on Kosmos's empty chat folder. No home is passed,
       so the own-bot arm (a ~/.claude/channels/discord-<name> folder, and --channels) is never taken here: no Windows
       agent has its own chat bot, and the streaming launch has no way to deliver chat messages as turns. A caller turns
       the step off only by saying so (agentChat: null), never as a side effect of another seam. */
    if (!('agentChat' in d)) spec.agentChat = () => require('./agentchat').launchFor({ session: spec.name });
    else if (typeof d.agentChat === 'function') spec.agentChat = d.agentChat;
  }
  /* Gemini and Grok are per-turn on Windows too (engine/win32keyed.js), so they take the
     codex loop, which picks their turn by `spec.runner`. */
  const superviseFor = perTurn
    ? (sp, op) => require('./win32codexsup').superviseCodexStreaming(sp, op)
    : superviseStreaming;
  const handle = superviseFor(spec, {
    /* 🛑 NEVER START AN AGENT FOR A TASK THAT WAS JUST ENDED (#570 headless). `/End`
       kills the host at once but this process for up to a second after, and a
       remove kills the agent right after its `/End` -- so without this check the
       dying supervisor could relaunch the agent that was just removed. */
    mayStart: d.hostAlive || (() => require('./win32orphan').pidAlive(process.ppid)),
    /* 🔑 THE ONE PRODUCTION PUBLISHER (7c-5): the agent's working/idle, kept in a
       file the board's capture reads. A state it could not record is said on the
       task log, where a missing card state can be traced back to it. */
    stream: require('./win32streamstate').publisher(spec.name, {
      onProblem: (why) => say(new Date().toISOString() + ' ' + spec.name + ' state-unrecorded -- ' + why),
      /* kosmos#8951: a message it took in and never started on, on the task log as the card says it. */
      onUnstarted: (u) => say(new Date().toISOString() + ' ' + spec.name + ' message-unstarted -- ' + u.count + ' message' + (u.count === 1 ? '' : 's') + ' taken in since ' + u.since + (u.lost ? ', and it ended before running ' + (u.count === 1 ? 'it' : 'them') : ', no turn started')),
      /* kosmos#6570: a Claude agent's account usage, from its own stream (Claude Code runs no status line headless).
         Claude only: another runner's configDir is its own provider's home, never a Claude account. */
      usageDir: () => usageDirFor(spec),   // asked at each reading: a folder made after this start is still found
    }),
    onEvent: (e) => {
      /* One line per transition, on stderr and the persisted log so it survives.
         ⚠️ A REPEATED `waiting` IS NOT A TRANSITION. Everything else here happens
         once per start or per death; waiting repeats every poll for as long as
         somebody else's session holds the name, which would be a line every five
         seconds forever. Narrated on the EDGE, so the reason is still on the
         record and the flood is not -- and every other action still prints every
         time, because a supervisor that hides a restart storm is worse than one
         that is chatty about it. */
      if (e.action === 'waiting' && last === 'waiting') return;
      last = e.action;
      say(taskLogLine(new Date().toISOString(), spec.name, e));
    },
  });
  /**
   * 🔑 AND IT SERVES THE CHANNEL, BECAUSE IT IS THE ONLY PROCESS THAT COULD (7c-3).
   * `handle.send()` types at the agent, and until now nothing outside this process
   * could call it -- the board is somewhere else entirely. The pipe is opened here,
   * in the process that holds the agent's stdin, which is the whole reason the
   * server half lives in the supervisor rather than in the board.
   *
   * ⚠️ A CHANNEL THAT COULD NOT BE OPENED DOES NOT STOP THE SUPERVISOR. An agent
   * that runs and cannot be messaged is the state Windows has been in all along;
   * refusing to supervise it as well would turn a lost capability into a lost
   * agent. It is said once, on stderr, where the task log keeps it.
   */
  const channel = win32channel.serve(spec.name, {
    onSay: (text, replyWith) => { handle.send(text, replyWith); },
    /* A listen that failed after serve() returned -- anything but the retried
       "the previous supervisor still has it" -- is said on the task log. */
    onProblem: (why) => say(new Date().toISOString() + ' ' + spec.name + ' channel-refused -- ' + why),
  });
  if (!channel.ok) {
    say(new Date().toISOString() + ' ' + spec.name
      + ' channel-refused -- ' + channel.because);
  }
  /* kosmos#8415: this supervisor's own presence (a pipe it holds, named in win32-state), so the board can see the
     agent is up while a Claude child is between runs. A pipe that cannot open is said here and changes nothing else. */
  const presence = (d.presence || require('./win32presence').start)(spec.name, {
    onProblem: (why) => say(new Date().toISOString() + ' ' + spec.name + ' presence-unrecorded -- ' + why),
  });

  /* ⚠️ STOPPING HAS TO CLOSE THE CHANNEL TOO, and hanging that off `stop` rather
     than off the signal handlers is what makes it true for every caller. A pipe
     server holds the event loop open, so a supervisor that stopped supervising and
     left its channel listening is a process that never exits -- which is a hung
     Scheduled Task in production and a test run that never returns. */
  /**
   * 🔑 AND IT LEAVES WHEN ITS HOST DOES (#570). The task runs this under
   * `conhost.exe --headless` so no window opens, and `/End` kills only that
   * conhost. This watch is what makes every Kosmos stop still stop the agent:
   * the supervisor stops its agent and exits. See engine/win32orphan.js. Under
   * an older windowed task the parent is Task Scheduler's svchost, which never
   * leaves, so nothing changes there.
   */
  const watchHost = d.watchHost || require('./win32orphan').exitWhenParentGone;
  const exitLater = d.exitLater || ((ms) => { const t = setTimeout(() => process.exit(0), ms); if (t.unref) t.unref(); });
  const hostWatch = watchHost({
    onGone: () => {
      say(new Date().toISOString() + ' ' + spec.name
        + ' host-gone -- its task was ended, so its agent is being stopped');
      handle.stop();
      exitLater(HOST_GONE_GRACE_MS);
    },
  });

  const supervisionStop = handle.stop;
  handle.stop = function stop() {
    supervisionStop();
    if (channel.ok) channel.close();
    if (presence && typeof presence.stop === 'function') presence.stop();
    if (hostWatch && typeof hostWatch.stop === 'function') hostWatch.stop();
  };
  /* 🛑 kosmos#9705: NO WAY OUT IS SILENT. reh-a's supervisor ended with task result 0 and not one line in its log. Every
     deliberate exit above writes a line first, but a signal did not: SIGINT and SIGTERM stopped it unsaid, and SIGHUP
     (a console close, CTRL_CLOSE_EVENT on its headless conhost) and SIGBREAK (Ctrl+Break, Windows) had no handler, so
     Node ended at once with no line. Each now writes one line and stops the agent. Synchronous (the log's line() is
     appendFileSync): after a console close Windows gives the process only a few seconds (Homer, 12-02). And an `exit`
     line says the end itself, whatever led to it. A hard kill (taskkill /F) runs neither; the board's notice
     (engine/stopnotice.js) covers that. `d.onProcess` is the test seam; the default is the real process. */
  const onProcess = d.onProcess || ((ev, fn) => process.on(ev, fn));
  const offProcess = d.offProcess || ((ev, fn) => process.removeListener(ev, fn));
  /* The signal listeners STAY after the first stop (round 2): with none, Node's default would end the process at once on
     a second signal (a console close, then Ctrl+Break), cutting off the child's stop and the presence record's removal,
     and a dead pid with its record left behind reads to the board as a stop on its own. A second signal is said and
     asks for the same stop again, which is safe to repeat (each part has its own stopped flag). */
  let stopping = false;
  for (const sig of EXIT_SIGNALS) {
    onProcess(sig, () => {
      say(new Date().toISOString() + ' ' + spec.name + ' signal -- it was sent ' + sig
        + (stopping ? ' again while stopping' : ', so its agent is being stopped'));
      /* Round 3: and it leaves, as host-gone does. Before, SIGBREAK and SIGHUP ended Node at once; now the stop runs
         first, and this backstop ends the process if anything still holds it open after the grace (a supervisor alive
         with no agent and its presence already removed would read to the board as a stop, and a /Run into a task still
         running is ignored). */
      if (!stopping) exitLater(HOST_GONE_GRACE_MS);
      stopping = true;
      handle.stop();
    });
  }
  /* An end no stop path saw (the event loop ran dry, an uncaught throw): said with its code. */
  const exiting = (code) => say(new Date().toISOString() + ' ' + spec.name + ' supervisor-exiting -- code ' + code);
  onProcess('exit', exiting);
  const stopAndHandlers = handle.stop;
  handle.stop = function stop() {
    stopAndHandlers();
    offProcess('exit', exiting);   // every stop path says its own line first (a signal, host-gone), so none is lost
  };
  handle.channel = channel;
  return handle;
}

/* kosmos#9705: the signals that end a supervisor, each said on its log before it stops (main above). SIGBREAK and
   SIGHUP are how Windows delivers Ctrl+Break and a console close to Node. */
const EXIT_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'];

/* istanbul ignore next -- the process wrapper; the state machine above is what
   the tests drive. */
if (require.main === module) main(process.argv.slice(2));

/* ── the streaming supervisor (7c-1) ───────────────────────────────────────── */

/* A stream sink that records nothing: the default, so only `main()` publishes. */
const NO_STREAM = { started() {}, event() {}, wrote() {}, wroteUntracked() {}, stopped() {}, rekey() {}, restarting() {} };

/* kosmos#9649 half 1: the board-written header a delivered message opens with ("[message from your operator ... to
   answer, run: kosmos reply]", "[message from your colleague leo \u00b7 m2 \u00b7 ...]", a room post's with its project),
   or null. Only the header, never the words after it: a session told of a lost message is told who sent it and how to
   answer, not handed the message to run again (replaying can repeat work; #9601's and #9602's choice). */
/* N1: a whole-room post opens '[from your operator in project'; review 3 N3: '[background from your colleague';
   kosmos#9661: a Kosmos automatic line opens '[sent automatically on this computer' (messages.js automaticWake). */
const HEADER_RE = /^\[(?:(?:message |background )?from your (?:operator|colleague)|sent automatically on this computer)[^\]\r\n]{0,400}\]/;
const HEADER_MAX = 300;
const HEADS_KEPT = 50;
/* How many times one lost message is told: a second try covers a told session that died before reading it (a resume
   that found no conversation, then a fresh start); no more, so an agent that dies on every write is not told forever. */
const TELLS_PER_MESSAGE = 2;
function headerOf(text) {
  const m = HEADER_RE.exec(String(text || ''));
  if (!m) return null;
  /* Review 4 N2: a long header keeps its start (who, which message) and its end (how to answer), cut in the middle. */
  return m[0].length > HEADER_MAX ? m[0].slice(0, 150) + ' .. ' + m[0].slice(m[0].length - (HEADER_MAX - 154)) : m[0];
}

/* kosmos#9649 half 1: the line a new session gets when the process before it ended with messages it had taken in and
   not run (`lost` from win32streamstate's started()). How many, the header of each that had one, and how to read each
   kind: the person's with `kosmos inbox --since` (it reads only the person's direct messages, #4784), a room post with
   `kosmos room <project-id> --post <post-id>` (#8616), and a colleague's `kosmos msg`, which no command reads again, by
   answering it from its header. The board's own resume line (#9602, at the SessionStart hook) says what is waiting on
   the agent overall; this one says only what this process took in and lost, so both are kept. */
function lostLine(lost, heads, n) {
  const them = n === 1 ? 'it' : 'them';
  const what = n === 1 ? '1 message' : n + ' messages';
  /* A second tell (review 2): the session that just ended was told and may not have read it, so the words describe the
     messages, not that session's end. */
  /* Review 4 N1: a message that died inside its own turn may have been answered before the crash, so the words say it
     may not have run to the end, and ask the agent to check, never that nothing answered it. N3: "Kosmos here:", as
     every other line Kosmos writes into an agent opens. */
  const head = lost.retell
    ? 'Kosmos here: your last session ended before it ran ' + what + ' an earlier session of yours took in, and Kosmos started you again.'
    : lost.lost
      ? 'Kosmos here: your last session ended right after ' + what + ' reached it, before it finished with ' + them + ', and Kosmos started you again.'
      : 'Kosmos here: your last session ended with ' + what + ' it had taken in and never started on, and Kosmos started you again.';
  const lines = [head + ' ' + (n === 1 ? 'It may not have been' : 'They may not have been') + ' answered. If you already answered one, leave it:'];
  for (const h of heads) lines.push('- ' + h.head + ' (reached you ' + h.atIso + ')');
  const unnamed = n - heads.length;
  if (unnamed > 0) lines.push('- ' + (heads.length ? unnamed + ' more' : n === 1 ? 'one' : 'all ' + n) + ' with no header Kosmos can name');
  /* The person's own direct message, not a room post they addressed to the agent (review 3 N3: that header names its project). */
  const person = heads.some((h) => h.head.startsWith('[message from your operator') && !h.head.includes(' \u00b7 project '));
  lines.push('To read ' + them + ': the person\'s messages with `kosmos inbox --since ' + lost.since + '`'
    + (person ? ' (a message from the person is also in your unanswered count, if Kosmos told you one)' : '')
    + '; a room post with `kosmos room <project-id> --post <post-id>`; a colleague\'s message cannot be read again, so answer it with the command in its header, or ask them to send it again.'
    + ' Work you already finished before the stop is done: do not repeat it.');
  return lines.join('\n');
}

/* How long between attempts to record an agent's new session id after a `/clear`
   (#2669), and how many attempts. The failures worth retrying are short: a rename
   refused while the board reads the file, or the record's lock held by another
   writer. Thirty tries two seconds apart give those a full minute. */
const REKEY_RETRY_MS = 2 * 1000;
const REKEY_ATTEMPTS = 30;

/* What `claude` answers when asked to `--resume` a session that has no saved
   conversation -- an agent that never had a turn (#2726). Measured on the box,
   Claude Code 2.1.268: the resumed child emits ONE `result` event with
   `is_error: true` and this at the start of an `errors` entry, then exits 1 about
   a second after it started. */
const NO_CONVERSATION_PREFIX = 'No conversation found with session ID';

/** Did this stream event say the resumed session has nothing to resume? The
    structured field, not the stderr text, so a reworded banner cannot fake it. */
function saysNothingToResume(e) {
  return Boolean(e) && e.type === 'result' && e.is_error === true && Array.isArray(e.errors)
    && e.errors.some((m) => typeof m === 'string' && m.startsWith(NO_CONVERSATION_PREFIX));
}

/** How much of a dying agent's stderr rides on its `died` line. Enough for the
    one sentence that explains a crash; small enough that a chatty agent cannot
    flood the task log through it. */
const STDERR_TAIL_CHARS = 500;

/** kosmos#8967: the most of one stdout error that rides on a `died` line. */
const STDOUT_ERROR_CHARS = 300;

/** kosmos#8967: the longest a death waits for the child's stdout to end, so its last
    line (often the error that explains the death) is read before the line is written. */
const STDOUT_DRAIN_MS = 500;

/**
 * kosmos#8967: what a stdout line has to say about a death, or '' when it says nothing.
 * An error `result` (is_error, or an `error...` subtype) gives its subtype and its
 * text. A line that is not a stream event (not JSON, or JSON that is not an object:
 * a number, an array, or a literal `null`, which parseEvent returns as null just like
 * unparseable text) gives itself, labelled as such and NOT called an error: stream-json
 * output is all objects, so it is the CLI talking, but not necessarily about a failure.
 * A successful result, or any other event, gives nothing: its text is the agent's
 * reply, which has no place on the task log. Clipped on whole characters, so a cut
 * never leaves half of a surrogate pair on the log.
 */
function stdoutError(e, line) {
  /* Cut the raw text first: it runs on every stdout line, which lineReader lets through
     at up to MAX_LINE_CHARS, and collapsing a 16 MB line whole would hold the loop. A
     raw slice of 4x is room for the whitespace the collapse removes. */
  const clip = (t) => Array.from(String(t).slice(0, STDOUT_ERROR_CHARS * 4).replace(/\s+/g, ' ').trim())
    .slice(0, STDOUT_ERROR_CHARS).join('');
  if (e === null || e === undefined || typeof e !== 'object' || Array.isArray(e)) {
    const t = clip(line || '');
    return t ? 'a line that was not an event: ' + t : '';
  }
  if (e.type !== 'result') return '';
  const subtype = typeof e.subtype === 'string' ? e.subtype : '';
  if (e.is_error !== true && !subtype.startsWith('error')) return '';
  /* An error result carries its message in `errors: string[]` (the shape
     saysNothingToResume reads); `result` is the fallback some results use. */
  const listed = Array.isArray(e.errors) ? e.errors.filter((m) => typeof m === 'string' && m.trim()) : [];
  const text = (listed.length ? listed.join(' | ') : (typeof e.result === 'string' ? e.result : '')).trim();
  /* The label is the subtype only when it names an error. Claude Code reports an API
     failure (a usage limit, credit, auth) as `subtype: 'success'` with is_error true,
     and a death reason that reads "success: usage limit reached" says the opposite. */
  const label = subtype.startsWith('error') ? subtype : 'error' + (subtype ? ' (' + subtype + ')' : '');
  return clip(label + (text ? ': ' + text : ''));
}

/** kosmos#8967: does this event close the story of the last stdout error? A result
    (a success; an error one is recorded before this is asked) or a new turn's init. */
function endsLastError(e) {
  return Boolean(e) && typeof e === 'object' && (e.type === 'result' || (e.type === 'system' && e.subtype === 'init'));
}

/**
 * kosmos#8967: how an exit reads on the task log. A Windows exit code past 255 is an
 * NTSTATUS (0xC0000005 is an access violation, 0xC000013A a Ctrl+C), so it is shown
 * in hex as well; a death with no code and no signal says nothing rather than guess.
 */
function exitWords(code, signal) {
  if (signal) return ' (signal ' + signal + ')';
  const text = require('./win32streamstate').exitCodeText(code);   // kosmos#8979: one spelling, shared with the card
  return text ? ' (' + text + ')' : '';
}

/** kosmos#8967: one task-log line for one supervisor event. A `died` line carries its exit. */
function taskLogLine(at, name, e) {
  return at + ' ' + name + ' ' + e.action
    + (e.action === 'died' ? exitWords(e.code, e.signal) : '')
    + (e.because ? ' -- ' + e.because : '');
}

/** How long the supervisor gives its agent to leave, once its host is gone, before
    exiting anyway. Closing stdin was measured ending the agent in ~800ms, so this
    is room enough without leaving a stopped agent up for long. ⚠️ The death's
    stdout drain (STDOUT_DRAIN_MS, kosmos#8967) is spent inside this same budget:
    shrink this below their sum and the last `died` line can be cut off. */
const HOST_GONE_GRACE_MS = 2000;

/**
 * Supervise an agent whose PIPES WE HOLD.
 *
 * 🛑 THE ONE PROPERTY THIS TRADES AWAY, AND ITS EXACT SHAPE. `supervise()` above
 * watches a DETACHED agent: it outlives its supervisor, so a supervisor restart
 * ADOPTS it. A piped agent cannot be adopted -- adoption would mean holding a
 * stdin somebody else holds -- so the question is what happens to the agent when
 * its holder dies. Measured on the box rather than reasoned about:
 *
 *      holder closes stdin cleanly  -> agent gone in ~800ms, out of agents --json
 *      holder KILLED, pipes broken  -> agent gone in ~800ms, out of agents --json
 *
 * 🔑 NO ORPHANS, IN EITHER DIRECTION, and that is what makes this design safe.
 * A dead supervisor leaves nothing live to collide with. Two different returns
 * follow from that, and an earlier version of this comment ran them together:
 *   - an AGENT that dies under a living supervisor is relaunched by it with
 *     `--resume` -- the SAME session id, the same conversation (measured);
 *   - a SUPERVISOR that dies is not restarted by anything (the task has no
 *     restart-on-failure). The next start of its task -- a logon, a restore, a
 *     restart from the board -- runs `main()`, which mints a NEW session: a fresh
 *     conversation, as a Mac restart gives.
 * Neither can put two agents under one name.
 *
 * ⚠️ SO THE EXIT EVENT IS THE SIGNAL, NOT THE POLL. `supervise()` asks
 * `claude agents --json` every POLL_MS because a detached agent's death is
 * invisible otherwise. Here the child IS ours: its 'exit' fires immediately and
 * cannot be missed, so death is known in milliseconds rather than up to a poll
 * late, and the runner is not asked anything on the happy path.
 */
function superviseStreaming(spec, opts) {
  const s = spec || {};
  const o = opts || {};
  const throttleMs = o.throttleMs === undefined ? THROTTLE_MS : o.throttleMs;
  const pollMs = o.pollMs === undefined ? POLL_MS : o.pollMs;
  const onEvent = typeof o.onEvent === 'function' ? o.onEvent : () => {};
  const now = o.now || (() => Date.now());
  const timer = o.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const launcher = o.launch || win32launch.launchStreaming;
  /* The liveness seam, per-handle rather than module-wide, because this loop asks
     the question at a different moment than `supervise()` does and a test needs to
     drive the two independently. Defaults to the real runner. */
  const readLive = o.liveReader || (() => liveSessions(s.claudeBin));
  /* Asked right before every launch; `main()` answers "is my host still alive". */
  const mayStart = typeof o.mayStart === 'function' ? o.mayStart : () => true;
  /* How a finished run's credential is retired. Each launch mints one token
     (win32create.mintForRun); without this every crash-restart would leave one
     more live credential behind for the agent. Injectable so a test never touches
     a real token store. */
  const retireRun = typeof o.retireRun === 'function' ? o.retireRun
    : (name, instance) => require('./win32create').retireRun(name, instance);
  /* The ownership record, injectable so a test can make a record fail. */
  const sessions = o.sessions || win32sessions;
  /* How long a start is given to register before the unregistered diagnostic
     fires (#2281), and how "is this pid waiting at a trust prompt" is answered.
     Both injectable so a test drives the diagnostic without a real clock or a
     real Claude session dir. The trustWait default reads Claude Code's own
     sessions dir for the agent's account, the same account its CLAUDE_CONFIG_DIR
     names -- lazily required so it never loads on the happy path. */
  const registrationGraceMs = o.registrationGraceMs === undefined ? REGISTRATION_GRACE_MS : o.registrationGraceMs;
  /* kosmos#8967: how long a death waits for stdout to end; a test passes a short one. */
  const stdoutDrainMs = o.stdoutDrainMs === undefined ? STDOUT_DRAIN_MS : o.stdoutDrainMs;
  /* THE POSITIVE SIGNAL (#2281 review r1): is the agent's folder recorded trusted
     in the config it runs under? trust.folderTrusted answers true/false/null with
     the SAME key derivation and config resolution trust.trustFolder wrote under,
     so the question matches the runner's own lookup. The strong "waiting at a
     trust prompt" wording is used ONLY on an explicit false; true or null (a slow
     start, or a config we could not read) falls back to hedged wording. cwd-based,
     so it does not depend on the child pid. Lazily required, injectable for tests. */
  const trustCheck = typeof o.trustCheck === 'function' ? o.trustCheck
    : (cwd, configDir) => require('./trust').folderTrusted(cwd, { configDir, agentDefaultAccount: !configDir });
  /* Corroboration only (#2281 review r1): a lone sessions/<pid>.key with no
     <pid>.json. It enriches the wording when trust is absent; it is NOT the
     discriminator, because a pid may not be the agent's (win32launch launch()
     spawns via cmd) and a lone .key cannot tell a slow start from a hang. */
  const trustWait = typeof o.trustWait === 'function' ? o.trustWait
    : (pid, configDir) => require('./win32trustwait').pidWaiting(pid, { configDir, olderThanMs: 0 });
  /* ⚠️ ITS OWN TIMER, NOT `timer`, ON PURPOSE. `timer` (o.setTimer) is driven by
     the restart/throttle arms as `(fn) => fn()` -- fire immediately -- so routing
     this one-shot through it would make the registration check run synchronously
     inside every existing arm and inject an `unregistered` event none of them
     expects. A separate seam keeps the diagnostic isolated; its default is an
     UNREF'd setTimeout so a real 90s timer never holds a test process open and
     never fires inside a suite that finishes in well under the grace. A matching
     clear seam retires a prior start's pending timer on re-arm (a crash loop would
     otherwise pile up one 90s timer per restart). */
  const registrationTimer = typeof o.registrationTimer === 'function' ? o.registrationTimer
    : (fn, ms) => { const t = setTimeout(fn, ms); if (t && typeof t.unref === 'function') t.unref(); return t; };
  const registrationClear = typeof o.registrationClear === 'function' ? o.registrationClear
    : (t) => { try { clearTimeout(t); } catch { /* an injected handle we cannot clear is harmless */ } };
  let pendingRegTimer = null;

  /* Where the agent's working/idle goes (7c-5). The default does nothing, so no
     suite that drives this loop writes state files; `main()` passes the real
     publisher, which is the one production wiring. */
  const stream = o.stream || NO_STREAM;

  let running = true;
  let child = null;
  const heads = [];   // kosmos#9649 half 1: { key, at, head } of each message written, by the stream's key, newest last
  const tells = new Map();   // kosmos#9649 half 1: key -> how many times it was told
  let lastStart = 0;
  const handle = { sessionId: s.resumeSessionId || null };

  /**
   * Follow the session id when it changes under a running agent (#2669).
   *
   * 🛑 A `/clear` ROTATES A STREAMING SESSION'S ID: same pid, new `session_id`.
   * Measured on the box, fresh and `--resume`d alike: `conversation_reset` still
   * carries the old id, then a `system`/`init` carries the new one, then a
   * `result`, all within a tenth of a second. Three
   * holders of the old id must follow it, or the agent drops off the board:
   * ownership (`win32sessions`, which `win32live` joins the live list through),
   * the resume id (`handle.sessionId`, which a crash relaunch `--resume`s), and
   * the 7c-5 state file (`stream.rekey`).
   *
   * Gated on `system`/`init` ONLY: it is the one event that opens every turn and
   * carries the id. Hook events carry it too but depend on configuration, and a
   * looser gate would fire this once per event.
   *
   * 🔑 RECORD THE NEW ID BEFORE FORGETTING THE OLD, so an interruption leaves the
   * agent visible under two ids, never under none. The resume id moves only after
   * the record succeeds, so a failed record never strands it on an unrecorded
   * session.
   */
  function followSessionId(e) {
    if (!e || e.type !== 'system' || e.subtype !== 'init') return;
    const id = e.session_id;
    if (typeof id !== 'string' || !id || id === handle.sessionId) return;
    /* A chain is already retrying this id. A second `init` for it (the turn of a
       message queued behind the /clear) must not start a second chain: that doubled
       the lock traffic and the log, and a late chain could re-run the rekey with the
       new id as the "old" one and forget the agent's live row (review round 5). */
    if (id === pendingRekey) return;
    rekeyTo(id, child, 1);
  }

  /* 🛑 A FAILED RECORD IS RETRIED, because it does not heal on its own: with the
     new id unrecorded the agent has no card, so no message reaches it, so no later
     `init` comes along to try again. Retries stop when this child is replaced or
     the loop stops, when a newer id supersedes this one, or after REKEY_ATTEMPTS.
     `stop()` also clears `child`, so a stopped loop fails both `running` and
     `child === owner`; a test pins that a retry after a stop writes nothing. */
  let pendingRekey = null;
  function rekeyTo(id, owner, attempt) {
    const oldId = handle.sessionId;
    let rec;
    try { rec = sessions.record(id, { name: s.name, runner: s.runner }); }
    catch (err) { rec = { ok: false, because: 'we could not record its new session (' + ((err && err.code) || 'unknown') + ')' }; }
    if (!rec || !rec.ok) {
      const why = (rec && rec.because) || 'we could not record its new session';
      const last = attempt >= REKEY_ATTEMPTS;
      /* Pending while a retry is armed; cleared on giving up, so a later `init` for
         the same id can start trying again. */
      pendingRekey = last ? null : id;
      if (attempt === 1 || last) {
        onEvent({ action: 'rekey-failed', sessionId: id,
          because: 'its session changed from ' + oldId + ' to ' + id + ', but ' + why + (last ? '; we stopped trying' : '; we will keep trying') });
      }
      if (!last) timer(() => { if (running && child === owner && pendingRekey === id) rekeyTo(id, owner, attempt + 1); }, REKEY_RETRY_MS);
      return;
    }
    pendingRekey = null;
    handle.sessionId = id;
    stream.rekey(id);
    forgetAndReport(oldId);
    onEvent({ action: 'rekeyed', sessionId: id, from: oldId, because: 'its session changed from ' + oldId + ' to ' + id });
  }

  /* Forget one session's ownership row, and say so on the task log if that fails:
     a stale row is harmless only while nothing runs under that id, and
     `claude --resume <id>` would join the live list under this agent's name -- the
     duplicate-name case win32live's header warns of. ONE helper for the rekey's old
     id and a fresh start's dead id, so the two cannot drift (review round 2). */
  function forgetAndReport(id) {
    if (!id) return;
    let forgot;
    try { forgot = sessions.forget(id); }
    catch (err) { forgot = { ok: false, because: 'we could not update the ownership record (' + ((err && err.code) || 'unknown') + ')' }; }
    if (!forgot || !forgot.ok) {
      onEvent({ action: 'forget-failed', sessionId: id,
        because: 'its old session ' + id + ' is still recorded under its name: ' + ((forgot && forgot.because) || 'unknown') });
    }
  }

  /* An agent that never had a turn has no saved conversation, so `--resume` can
     never bring it back: measured, it died about a second after every resume, every
     30s, for good (#2726). Its next start is a birth instead -- a new session, a new
     ownership row, a new token -- and the dead id's row goes, since nothing can
     resume it. Only claude's own "no conversation" answer does this; any other
     death still resumes, so a real conversation is never abandoned over some other
     error. */
  function startFreshAfter(deadId) {
    handle.sessionId = null;
    forgetAndReport(deadId);
    onEvent({ action: 'resume-impossible', sessionId: deadId,
      because: 'its session ' + deadId + ' has no saved conversation (it never had a turn), so it starts fresh' });
  }

  function attach(c, runInstance, resumed) {
    child = c;
    let nothingToResume = false;   // this RESUMED child said its session has no conversation
    /* A new child owns no retry its dead predecessor left pending. The old chain
       already stops on `child === owner`, but the flag would stay set and make
       `followSessionId` swallow this child's genuine `init` for the same id
       (review round 6). */
    pendingRekey = null;
    /* 🔑 THE EVENT STREAM IS READ, and that is what gives a Windows card its
       working/idle (7c-5): `claude agents --json` lists no status for a
       streaming session. Reading stdout also retires the old question of what
       happens when nobody drains a full pipe. Only the CURRENT child publishes;
       a late line from a child already replaced says nothing about the new one. */
    const { lineReader, parseEvent, limitAfterEvent } = require('./win32streamstate');
    /* kosmos#8967: the last error this child reported on stdout, kept short, so its
       death can say why. Only an error `result` or a line that is not a stream event
       (stream-json output is all JSON objects, so anything else is the CLI talking):
       never a successful result, whose text is the agent's own reply. A successful
       result also CLEARS it, so an error turn hours before does not ride on an
       unrelated death. The death waits for stdout to end (see `gone`). */
    let stdoutSaid = '';
    let saidIsResult = false;   // an error result outranks any non-event line after it in the same turn
    let saidEvent = null;   // kosmos#8979: that error result itself, for the card's plain reason (null for a non-event line)
    /* kosmos#8979: what this turn's stream showed about the account (a refused rate_limit_event, a refused sign-in),
       read here because a death's last lines arrive after 'exit', when the state publisher no longer hears them. A new
       turn or a good result starts over, so an earlier turn's limit never names a later crash. */
    let turnLimited = false;
    let turnAuthRefused = false;
    let turnReachedModel = false;   // as the publisher's rule: only a turn that reached the model clears the flags
    let saidNoConversation = false;   // a resumed child said it had nothing to resume, whenever the line arrived
    if (c.stdout && typeof c.stdout.on === 'function') {
      const feed = lineReader((line) => {
        const e = parseEvent(line);
        const err = stdoutError(e, line);
        const isEvent = Boolean(e) && typeof e === 'object' && !Array.isArray(e);
        if (isEvent) {
          const apiErr = e.is_api_error_message === true || (e.message && typeof e.message === 'object' && e.message.is_api_error_message === true);
          if (e.type === 'system' && e.subtype === 'init') { turnLimited = false; turnAuthRefused = false; turnReachedModel = false; }
          else if (e.type === 'result' && !err && turnReachedModel) { turnLimited = false; turnAuthRefused = false; }
          else if (e.type === 'assistant' && e.error === 'authentication_failed') turnAuthRefused = true;
          else if (e.type === 'assistant' && !apiErr) turnReachedModel = true;
          else if (e.type === 'rate_limit_event') { const lim = limitAfterEvent(e); if (lim) turnLimited = true; else if (lim === null) turnLimited = false; }
          /* #8967: a child's last lines arrive after 'exit', so this is read here, not behind the current-child check
             below (which feeds the loop's own fresh-start decision, unchanged here). */
          if (resumed && saysNothingToResume(e)) saidNoConversation = true;
        }
        if (err && (isEvent || !saidIsResult)) { stdoutSaid = err; saidIsResult = isEvent; saidEvent = isEvent ? e : null; }
        /* A success, or the start of a new turn, ends the last error's story (an
           error result, or a non-event line, alike): "its last error" means this
           turn's, never one from hours before. */
        else if (endsLastError(e)) { stdoutSaid = ''; saidIsResult = false; saidEvent = null; }
        /* The record above is this child's own, so it is kept even once the child is
           replaced or has exited (its death's line still needs it); what follows
           publishes, and only the CURRENT child may. An exited child is no longer
           current (`gone` clears `child` at 'exit'), so a line read while it drains
           only feeds its reason, as before #8967 when such lines were dropped. */
        if (child !== c) return;
        if (resumed && saysNothingToResume(e)) nothingToResume = true;
        followSessionId(e);   // before the state sink, so a rekey lands before the turn's events
        stream.event(e);
      });
      c.stdout.on('data', feed);
    }
    /* stderr is drained so it can never fill, and its tail is kept so a death can
       say why on the task log rather than dying in silence. */
    let stderrTail = '';
    if (c.stderr && typeof c.stderr.on === 'function') {
      /* Decoded by the stream, so a character split between two chunks stays whole. */
      if (typeof c.stderr.setEncoding === 'function') c.stderr.setEncoding('utf8');
      c.stderr.on('data', (d) => { stderrTail = (stderrTail + String(d)).slice(-STDERR_TAIL_CHARS); });
    }
    /* ⚠️ ONE HANDLER, AND IT MUST NOT FIRE TWICE. 'exit' and 'close' both arrive;
       acting on both would double-count a death and burn the throttle budget. */
    let handled = false;
    const gone = (code, signal) => {
      if (handled) return;
      handled = true;
      /* This run is over whether or not it was already replaced, so its token is
         retired unconditionally -- retire, never revoke, so the agent's other runs
         keep theirs. A clean stop ends the child through this same path. */
      if (runInstance) {
        let retired;
        try { retired = retireRun(s.name, runInstance); }
        catch (e) { retired = { ok: false, because: 'we could not retire its token (' + ((e && e.code) || 'unknown') + ')' }; }
        /* Said, not swallowed: a token left live only waits out the store's cap,
           but the task log should show why it is still there. */
        if (retired && retired.ok === false) onEvent({ action: 'token-not-retired', because: retired.because });
      }
      const wasCurrent = child === c;
      if (wasCurrent) { child = null; stream.stopped(); }
      /* kosmos#8967: 'exit' can come BEFORE the child's last stdout line has been read
         (measured on Windows: a child that prints its error `result` and exits at once
         had the line arrive after 'exit' 40 times in 40; stderr arrived before it 40
         in 40). So the `died` line, and the restart that follows it, wait for stdout
         to end, at most `stdoutDrainMs`: a grandchild holding the pipe open cannot
         hold them up past that. Everything ABOUT the process is settled above, at
         'exit', exactly as before: `child` is already null, so every `child === x`
         check (send, rekey retry, registration check, the stdout publisher) treats it
         as gone during the wait. Only the reason gathering and the line are late. */
      const out = c.stdout;
      if (!out || typeof out.once !== 'function' || out.readableEnded !== false || out.destroyed === true || out.closed === true) {
        finish(code, signal, wasCurrent);
        return;
      }
      /* Not the child's own 'close' event, on purpose: that also waits for stderr and
         stdin, has no bound (a grandchild holding any pipe holds it for good), and
         gives no way to skip a stdout that has already ended or been destroyed. This
         waits on stdout alone, the stream the reason needs, for at most stdoutDrainMs. */
      let done = false;
      let drainTimer = null;
      const once = () => {
        if (done) return;
        done = true;
        if (drainTimer !== null) clearTimeout(drainTimer);   // a stream that ended does not hold the loop the full wait
        out.removeListener('end', once);                     // and nothing is left listening on a dead child's stdout
        out.removeListener('close', once);
        finish(code, signal, wasCurrent);
      };
      out.once('end', once);
      out.once('close', once);
      /* The real clock on purpose, as for the registration timer: the injected
         `timer` is a no-op in the tests, and a death must never wait on it forever.
         Not unref'd: it is bounded, and an unref'd one could let the process leave
         before the line this exists to write. */
      drainTimer = setTimeout(once, stdoutDrainMs);
    };
    const finish = (code, signal, wasCurrent) => {
      const said = stderrTail.replace(/\s+/g, ' ').trim();
      /* kosmos#8967: Claude in stream-json mode reports a fatal error as a `result`
         event on STDOUT, not on stderr, so a death after one used to read as silent. */
      const reasons = [];
      if (said) reasons.push('it said: ' + said);
      if (stdoutSaid) reasons.push('its stdout said: ' + stdoutSaid);
      onEvent({ action: 'died', code: code === undefined ? null : code, signal: signal || null, sessionId: handle.sessionId,
        because: reasons.length ? reasons.join('; ') : undefined });
      /* A stopped loop decides no next start: `stop()` clears `child` before the
         child exits, so a stop during a failed resume leaves its row alone. */
      if (nothingToResume && wasCurrent) startFreshAfter(handle.sessionId);
      /* kosmos#8979: a restart follows (this was the running child, and the loop was not stopped), so the next process's
         card says when and why. A stop clears `child` before the child exits, so a stop is never said as a restart. A
         resume that found no conversation is Kosmos's own restart failing, not why the agent stopped: the earlier reason
         is kept (keepEarlier). */
      if (running && wasCurrent && typeof stream.restarting === 'function') {
        try {
          stream.restarting(nothingToResume || saidNoConversation ? { keepEarlier: true }
            : { code: code === undefined ? null : code, signal: signal || null, errEvent: saidEvent, limited: turnLimited, authRefused: turnAuthRefused });
        } catch { /* the death line above still says it */ }
      }
      if (running) schedule();
    };
    c.on('exit', gone);
    c.on('error', () => gone(null));
  }

  /**
   * May we start one, or is a session we do not hold already answering to this
   * name? Returns a sentence when the answer is no, and null when it is yes.
   *
   * 🛑 WITHOUT THIS, resume-not-replace HAS A HOLE THE SIZE OF adopt-not-replace's
   * (7c-2). `supervise()` above asks `ourLiveSession` before every launch, for the
   * one reason that matters: two agents under one name, editing one folder. This
   * loop had no such check, because until 7c-2 nothing in production started it --
   * and the moment the task and `create.js` both point here, the hole is live:
   *
   *   - `win32job.start()` (the Restore button, and create's own start) runs the
   *     task NOW. If a detached agent from the pre-7c-2 launch path is still
   *     running under that name, an unguarded start would put a second one beside
   *     it -- and the first one is unreachable, so nothing would ever notice.
   *   - a restart whose own session is still listed would `--resume` an id that
   *     already has a process on it, which is two processes on one conversation.
   *
   * ⚠️ AND IT WAITS RATHER THAN KILLING, which is `ourLiveSession`'s own ruling
   * and for its reason: killing would let a stale supervisor take out a live
   * agent. Waiting is self-resolving -- the foreign session ends, or the box
   * reaches a logon where nothing detached survives -- and it is honest on the
   * way, because the sentence reaches the task log every time the state changes.
   *
   * ⚠️ AN UNREADABLE RUNNER IS NOT AN ABSENT AGENT, the most important branch in
   * `ensureRunning` and the same branch here. Starting on a look that failed is
   * how a transient failure becomes the duplicate this guard exists to prevent.
   */
  function blockedBy() {
    const live = readLive();
    if (live === null) return 'we could not ask which agents are running, so we did not start a second one';
    const mine = ourLiveSession(s.name, live);
    if (!mine) return null;
    if (handle.sessionId && mine === handle.sessionId) {
      /* Our own id, still listed. Either the list is a moment stale after a death
         we already saw, or the agent is somehow still up; `--resume` is wrong in
         both readings, and a poll from now it will be right in one of them. */
      return 'its own session is still listed as running, so we did not resume it on top of itself';
    }
    return 'a session we do not hold is already running under this name, so we left it alone';
  }

  /* A fresh start records a new ownership row, and nothing removed the row of the
     session that ended, so every restart left one more behind (#2720). A fresh
     start happens only once `blockedBy` has just found no session recorded under
     this name LISTED as running -- otherwise it waits -- so keep only the one just
     started. "Not listed" is not quite "ended": a new session takes a few seconds
     to appear in the list. What makes that safe is that this agent has one
     supervisor (its task is IgnoreNew), and a previous supervisor's child is on
     its way out (#2714). Said on the task log either way, and never a reason to
     undo the start. */
  function pruneEndedRows(startedId) {
    let r;
    try { r = sessions.pruneName(s.name, [startedId]); }
    catch (err) { r = { ok: false, because: 'we could not prune the ownership record (' + ((err && err.code) || 'unknown') + ')' }; }
    if (!r || !r.ok) {
      onEvent({ action: 'prune-failed', because: 'its ended sessions are still recorded under its name: ' + ((r && r.because) || 'unknown') });
    } else if (r.removed) {
      onEvent({ action: 'pruned', because: 'it forgot ' + r.removed + ' ended session' + (r.removed === 1 ? '' : 's') + ' recorded under its name' });
    }
  }

  /* #2281: the started-but-never-registered diagnostic. Armed once per start, it
     fires at most one `unregistered` event and only while THIS child is still the
     running one, so a restart's timer never speaks for the run that replaced it.
     A null live read (we could not ask) makes NO claim -- crying "stuck" on a
     failed look is the false-zero this whole family refuses.

     🔑 REGISTRATION IS CHECKED ON THE CURRENT IDENTITY, NOT THE STARTED ID
     (review r1, #2669). A `/clear` rotates a live agent's session id under the
     SAME child; `handle.sessionId` follows it (rekeyTo updates it), the captured
     start id does not. Matching the captured id would miss the healthy rotated
     agent and cry "unregistered" over a working session. So the match is against
     handle.sessionId.

     🔑 AND WHETHER NON-REGISTRATION IS A TRUST HANG IS DECIDED BY A POSITIVE
     SIGNAL (review r1). A slow start and a trust-dialog hang look identical from
     the timer, so the strong wording is used only when the folder is explicitly
     NOT recorded trusted in the config the agent reads (trustCheck === false).
     trustWait's lone `.key` only enriches that wording; it is never the
     discriminator. A trusted (or unknowable) folder gets the hedged wording. */
  function armRegistrationCheck(startedChild) {
    if (!startedChild) return;
    const pid = startedChild.pid;
    if (pendingRegTimer !== null) { registrationClear(pendingRegTimer); pendingRegTimer = null; }
    pendingRegTimer = registrationTimer(() => {
      pendingRegTimer = null;
      if (!running || child !== startedChild) return;                       // replaced, stopped, or dead
      const live = readLive();
      if (live === null) return;                                            // could not ask -- no claim
      if (live.some((a) => a && a.sessionId === handle.sessionId)) return;  // registered under its CURRENT id -- healthy
      let trusted = null;
      try { trusted = trustCheck(s.cwd, s.configDir || null); } catch { trusted = null; }
      let waiting = false;
      try { waiting = Number.isInteger(pid) && trustWait(pid, s.configDir || null); } catch { waiting = false; }
      const secs = Math.round(registrationGraceMs / 1000);
      const because = trusted === false
        ? 'it started ' + secs + 's ago and has not registered -- its folder is not recorded as trusted in the config it runs under, so it is most likely waiting at a workspace-trust prompt no one can see'
          + (waiting ? ' (it has written no registration record)' : '')
        : 'it started ' + secs + 's ago and has not registered -- it may be starting slowly, or waiting at a prompt no one can see';
      onEvent({ action: 'unregistered', sessionId: handle.sessionId, because });
    }, registrationGraceMs);
  }

  /* Is this supervisor's task still alive? A throw reads as yes, as it always has. */
  function taskAlive() {
    try { return mayStart() !== false; } catch { return true; }
  }

  function startOnce() {
    if (!running) return;
    const NOT_AGAIN = 'its task was ended, so it is not starting its agent again';
    if (!taskAlive()) { onEvent({ action: 'not-starting', because: NOT_AGAIN }); return; }
    const blocked = blockedBy();
    if (blocked) {
      /* 🔑 THE THROTTLE IS NOT BURNED BY WAITING. `lastStart` is untouched here, so
         a name that frees up after an hour of waiting starts immediately rather
         than serving a crash-loop penalty it never earned. */
      onEvent({ action: 'waiting', because: blocked });
      timer(() => { if (running) startOnce(); }, pollMs);
      return;
    }
    /* 🛑 kosmos#9236: ASKED AGAIN AFTER THE LOOKUP. `blockedBy` runs `claude agents --json`, which can take up to 15 s,
       and a board restart ends this task during it: Homer measured the old supervisor launching `--resume <old id>`
       beside the new one in 2 of 15 restarts on 0.8.29, both alive for about a second. The question asked before the
       lookup is a second stale by the time the launch comes; this one is asked with nothing slow left in between. */
    if (!taskAlive()) { onEvent({ action: 'not-starting', because: NOT_AGAIN }); return; }
    const r = launcher({
      name: s.name, runner: s.runner, cwd: s.cwd, claudeBin: s.claudeBin,
      configDir: s.configDir, model: s.model, platform: s.platform || 'win32',
      /* The agent's own browser: main() sets it, as a function asked per launch. */
      mcpConfig: s.mcpConfig,
      permissionSettings: s.permissionSettings,   // #5406, asked per launch like mcpConfig
      agentChat: s.agentChat,   // kosmos#10589: its chat settings and folder, asked per launch the same way
      /* 🔑 THE RETURN, NOT A BIRTH. Once we know the id, every later start is a
         resume: same conversation, same id, and NOTHING new recorded. A start
         that minted a fresh id each time would file a second ownership row per
         restart -- the duplicate-name hazard, arriving through the routine path. */
      resumeSessionId: handle.sessionId || undefined,
    });
    lastStart = now();
    if (!r.ok) { onEvent({ action: 'refused', because: r.because }); if (running) schedule(); return; }
    handle.sessionId = r.sessionId;
    /* Published BEFORE the handlers attach, so the first line the agent prints
       already has a process to belong to. Idle: measured, a streaming agent says
       nothing until it is told something, fresh or resumed. */
    const lostNow = stream.started(r.child && r.child.pid, r.sessionId);
    attach(r.child, r.instance || null, Boolean(r.resumed));
    /* A run that could not mint a token still runs, but the board refuses every
       report it sends -- so the task log says why, rather than nothing. */
    onEvent(Object.assign({ action: r.resumed ? 'resumed' : 'started', sessionId: r.sessionId },
      r.tokenBecause ? { because: 'it has no reporting token: ' + r.tokenBecause } : {}));
    if (!r.resumed) pruneEndedRows(r.sessionId);   // a resume adds no row, so it has nothing to prune
    /* kosmos#9649 half 1: the process before this one ended with messages it took in and never ran (Homer 12-01: a crash
       one second after a message was placed, then a resume that nobody told). Told as this session's first message, each
       message at most TELLS_PER_MESSAGE times (tellLost). */
    if (lostNow && Array.isArray(lostNow.keys) && lostNow.keys.length) tellLost(lostNow);
    /* #2281: a fresh start AND a resume can both land on an untrusted folder (the
       trust write can be dropped by a live Claude Code save, or revoked while the
       agent was down), so both are checked. */
    armRegistrationCheck(r.child);
  }

  /* The Mac's ThrottleInterval, gating the RESTART. A crash-loop must limp, not
     spin: an agent that dies instantly would otherwise be relaunched as fast as
     the event loop turns. */
  function schedule() {
    const since = now() - lastStart;
    const wait = since >= throttleMs ? 0 : throttleMs - since;
    if (wait > 0) onEvent({ action: 'throttled', waitMs: wait });
    timer(() => { if (running) startOnce(); }, wait);
  }

  /* kosmos#9649 half 1: tell the new session about the messages the stream says never ran, matched BY KEY (review 1:
     by position, a message answered between two lost ones was named and the lost one left out). Each key at most
     TELLS_PER_MESSAGE times. The line is written UNTRACKED: the stream never counts it as a message, so a death on it
     neither grows the report nor is told about (review 1: that looped, one tell per restart), and the card keeps its
     report until a real later message, as before. */
  function tellLost(lost) {
    let line; let keys;
    try {
      keys = lost.keys.filter((k) => (tells.get(k) || 0) < TELLS_PER_MESSAGE);
      if (!keys.length) return;
      const named = [];
      for (const k of keys) {
        const h = heads.find((x) => x.key === k);
        if (h && h.head !== null) named.push({ head: h.head, atIso: new Date(h.at).toISOString() });
      }
      /* Review 3 N2: the retell words only when every message was told before; a batch with a new loss is that loss's. */
      line = lostLine(Object.assign({}, lost, { retell: keys.every((k) => (tells.get(k) || 0) > 0) }), named, keys.length);
    } catch { return; }
    for (const k of keys) tells.set(k, (tells.get(k) || 0) + 1);
    while (tells.size > HEADS_KEPT * 4) tells.delete(tells.keys().next().value);
    const what = keys.length === 1 ? '1 message' : keys.length + ' messages';
    send(line, (res) => onEvent({ action: 'told-lost', count: keys.length, because: res && res.ok
      ? 'the new session was told of ' + what + ' the last one took in and did not run'
      : 'the new session could not be told of ' + what + ' the last one did not run: ' + ((res && res.because) || 'unknown') }), { told: true });
  }

  /**
   * Deliver one message to the agent. The whole point of the design.
   *
   * Returns { ok:true } or { ok:false, because } and never throws -- a throw here
   * would become a 500 where a sentence belongs. `done` gets the same shapes,
   * plus `unsure:true` when the bytes may have reached the agent anyway, which
   * `chat.js` reports as unconfirmed rather than could_not.
   */
  handle.send = function (text, done) { return send(text, done); };
  function send(text, done, how) {
    const answer = (r) => { if (typeof done === 'function') { try { done(r); } catch { /* the caller's problem, not ours */ } } return r; };
    if (!child || !child.stdin || child.stdin.destroyed) {
      return answer({ ok: false, because: 'it is not running just now, so we did not type anything' });
    }
    /* kosmos#9236: a supervisor whose task was ended can still hold the channel for a moment while the next one starts,
       and a message it took would go to an agent on its way out (an /End or a remove ends the task the same way, with no
       new one). Nothing has been written, so this is a definite no. win32codexsup.js's send asks the same question. */
    if (!taskAlive()) {
      return answer({ ok: false, because: 'its task was ended, so we did not type anything' });
    }
    /* 🔑 `done` IS CALLED WHEN THE BYTES HAVE FLUSHED, NOT WHEN THEY WERE HANDED
       TO A STREAM (7c-3). The return value is a PRE-CHECK -- it says the pipe was
       open when we looked -- and that was enough while the only caller was a test.
       The channel answers a person's send with it, so it needs the later truth: an
       agent that died between the check and the write fails the write, and
       reporting that as delivered is exactly the over-claim chat.js's `could_not`
       contract exists to prevent. Callers that want the old, cheaper answer simply
       pass no callback. */
    /* The child this message goes to. Its flush can land after that child has died
       and a restart has replaced it, and "a message reached it" is then news about
       a process that is gone -- the same reason stdout and the exit handler check
       `child === c` (7c-5, found in review). */
    const target = child;
    try {
      child.stdin.write(win32launch.messageLine(text), (err) => {
        /* 🔑 A WRITE THAT FAILS HERE HAD ALREADY BEEN HANDED TO THE PIPE, so part
           of it may be in front of the agent. That is `unsure` -- the Mac's
           UNCONFIRMED -- never a definite no (Baron's bar, 2026-09-10: a write
           that buffered and then errored is not could_not). Only the synchronous
           throw below proves nothing left this process. */
        if (err) answer({ ok: false, unsure: true, because: 'the write to it failed part-way (' + ((err && err.code) || 'unknown') + '), so we cannot tell whether it arrived' });
        else {
          /* kosmos#9649 half 1: a told line is not a message, so the stream never counts it. Every other one is, with who
             it was from kept under the stream's key, for a session told after this process loses it. Never the words. */
          if (child === target && how && how.told === true) {
            if (typeof stream.wroteUntracked === 'function') stream.wroteUntracked();   // its turn credits no message (review 2)
          } else if (child === target) {
            const key = stream.wrote();
            if (Number.isInteger(key)) {
              heads.push({ key, at: now(), head: headerOf(text) });
              if (heads.length > HEADS_KEPT) heads.shift();
            }
          }
          answer({ ok: true });
        }
      });
    } catch (e) { return answer({ ok: false, because: 'we could not reach it (' + ((e && e.code) || 'unknown') + ')' }); }
    return { ok: true };
  };

  handle.stop = function stop() {
    running = false;
    /* Retire any pending registration check so a stop never fires the diagnostic
       (the child-identity guard also covers this, belt and braces). */
    if (pendingRegTimer !== null) { registrationClear(pendingRegTimer); pendingRegTimer = null; }
    /* Close stdin rather than killing: measured, the agent exits ~800ms later of
       its own accord, which lets it finish writing anything in flight. A stop
       that must be immediate is win32stop's job, and that is a different verb. */
    if (child && child.stdin && !child.stdin.destroyed) { try { child.stdin.end(); } catch { /* it is going anyway */ } }
    /* A stop clears the state too. `child` is dropped here, before the agent's
       exit arrives, so the death handler below would never publish it -- and a
       turn cut off by the stop must not stay WORKING on disk. */
    if (child) stream.stopped();
    child = null;
  };

  handle.current = () => child;
  startOnce();
  return handle;
}

module.exports = {
  THROTTLE_MS, POLL_MS, REGISTRATION_GRACE_MS,
  isAlive, ourLiveSession, ensureRunning, supervise, superviseStreaming, specFromArgv, usageDirFor,
  setLiveReader, liveSessions, main, browserFor, endOrphansFor,
  stdoutError, endsLastError, exitWords, taskLogLine,
};
