'use strict';

/**
 * Click-to-connect: install Claude Code and sign it in, from the app.
 *
 * The installer deliberately installs no provider (its own comment block says
 * so): choosing a provider inside the app is what installs it, and the same
 * click signs you in. This module is that click.
 *
 * ⚠️ THE RULE, inherited from the rest of this codebase and load-bearing here
 * more than anywhere: THREE ANSWERS, NOT TWO. This module drives a terminal
 * program it does not control, over a network it does not control. A screen it
 * does not recognise is `stuck` -- carried with `because` and the tail of what
 * the terminal actually shows -- never a guess, never silently retried past,
 * and never rendered as success. `stuck` is not `failed`: the manual path
 * (open Terminal, run claude) always remains, and the UI says so.
 *
 * What this module verified before it was written (2026-08-12, claude
 * v2.1.229, this machine -- the fixture texts in connect.test.js are captures
 * from those runs, per the fixture-discipline rule):
 *
 *   - The official install is three HTTPS GETs: `<base>/latest` (a version
 *     string), `<base>/<version>/manifest.json` (a SHA256 per platform), and
 *     `<base>/<version>/<platform>/claude` (a self-contained binary). Then
 *     `<binary> install` sets up the launcher at ~/.local/bin/claude. No sudo,
 *     no Homebrew.
 *   - A fresh `claude` asks for a theme, then a login method (option 1 is the
 *     subscription login), then OPENS THE BROWSER ITSELF, prints the OAuth URL
 *     as a fallback, and waits at "Paste code here if prompted >". The one
 *     thing the person must do is paste one code, which `send-keys` delivers.
 *
 * ⚠️ WHAT "CONNECTED" MEANS IS NOT THIS MODULE'S OPINION. The finish line is
 * `subscription.check()` flipping to `connected` -- the same reader the rest
 * of the product trusts -- not any sentence scraped off the terminal. The TUI
 * text is used to know what to press, never to declare victory.
 */

/* 📌 THE RESOLUTION RULE, STATED ONCE BECAUSE IT WAS STATED FOUR TIMES.
   Every site that needs both a PATH and its PRESENCE resolves `runners.resolveBin`
   ONCE and reads both off the one answer. Two resolutions can disagree across an
   await.
   ⚠️ NOT YET, AND NOT #1592. This used to say "that disagreement is what #1592 is about".
   #1592 is the DIRECTORY defect; the resolution rule is a derived concern this branch
   introduced. And the disagreement is BEHAVIOUR-NEUTRAL TODAY at all four sites: nothing
   but comments separates the paired reads, so the two spellings cannot disagree yet.
   ⇒ What makes this a rule is a future await landing between them. The guard file carries
   that qualification; the version a maintainer meets FIRST carried neither.
   ⚠️ Four comments used to name the membership of this set BY HAND, and all four
   disagreed: "the neighbouring site", "willInstall and claudeHatchAvailable",
   "willInstall, claudeHatchAvailable and start()", "willInstall above". Adding or
   removing a resolution site silently staled three of them. That is the
   two-copies-of-one-fact defect this branch exists to remove, reproduced in prose.
   ⇒ The sites now point HERE instead of enumerating each other.
   📌 The one deliberate EXCLUSION is `binaryOnDisk` in `start()`. It is not computed at
   all on the common path, being inside the CONNECTED arm, and where it IS computed the
   disk can change before this pair reads. The full reason is at that site.
     ⚠️ "and it is behind an await" was removed from the exclusion sentence, here and at
     the site. It was false by the site's own control-flow reading, where the await count
     is at most one and often zero, and the load-bearing half is CONDITIONAL.
     📌 An earlier version of this note was written for the SITE and left standing HERE,
     so it told the reader the head-of-file summary already said something, while BEING
     that summary, and pointed at a reading "two paragraphs down" that lives 1000 lines
     away in a different block. Positional pointers are rejected elsewhere in this file
     for exactly that reason.
   ⚠️ This summary used to say "conditional and behind an await", which kept the await-count
   evidence THE SITE ITSELF WITHDRAWS as "the wrong KIND of argument". Two copies of one
   rationale, diverged, in the comment written to stop exactly that. */

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const store = require('./store');
const platformGate = require('./platform');
const subscription = require('./subscription');
const loginexpiry = require('./loginexpiry');

/* #3326: PROOF THAT A FORCED LOGIN LANDED, for a credential that was still working.
   Sign-up always forces a fresh `claude auth login` (Josh, 2026-09-24 14:38: "force a fresh
   login everytime"). When the old credential still works, the live check reads CONNECTED
   off it from the first tick, so CONNECTED proves nothing, and if the brief "Login
   successful" screen falls between ticks the flow could only becomeStuck: the 0.6.84
   strand #3367 worked around by not forcing. The proof used instead: a real login moves the
   credential's refreshTokenExpiresAt forward (~1 month), read through loginexpiry, which
   returns only that timestamp and never a token, from the SAME keychain entry the launch
   writes (serviceNameFor keys on CLAUDE_CONFIG_DIR set-vs-unset, the #2129 class). */
let refreshExpiryReader = null;
/** Tests only: inject the refreshTokenExpiresAt reader (ccd -> number|null). */
function setRefreshExpiryReader(fn) { refreshExpiryReader = typeof fn === 'function' ? fn : null; }
/* ASYNC on purpose: loginexpiry's own reader is a synchronous `security` call (5 s bound),
   fine for its cached advisory but not for a sign-up, where a keychain consent prompt would
   stall the single-threaded board. The body goes straight into loginexpiry.refreshExpiryFor,
   which parses it and returns only the timestamp, so the service name, parsing and secret
   handling stay in one place. */
/* The shared async read (loginexpiry.readCredAsync, #3997): one definition of the command. Guarded by
   readRefreshExpiry's NODE_TEST_CONTEXT check, and by loginexpiry's KOSMOS_BC_LOGIN_UNTIL_MS: a harness run under plain
   node with neither, that drives a reauth, would query the real keychain (a sandboxed, suffixed entry). */
const readCredAsync = (service) => loginexpiry.readCredAsync(service);
async function readRefreshExpiry(ccd) {
  if (refreshExpiryReader) return refreshExpiryReader(ccd);
  // The keychain is macOS-only, and `node --test` never reads the real one.
  if (process.platform !== 'darwin' || process.env.NODE_TEST_CONTEXT) return null;
  const body = await readCredAsync(loginexpiry.serviceNameFor(ccd));
  return loginexpiry.refreshExpiryFor(ccd, { readCred: () => body });
}
/* The expiry proof, used ONLY at the pane-death gate: `claude auth login` exits on success and
   that closes its pane, so the strand (a landed login whose "Login successful" frame was missed)
   happens there, after the CLI's writes are done. A live pane may still be mid-login, so no
   other gate uses it. The (asynchronous) keychain read runs at most once per pane death, and only
   after checkLive has already read CONNECTED.
   FAILS CLOSED: it arms only when the baseline read before the launch returned a real number.
   A null baseline can mean "no entry" or "the read failed" (timeout, locked keychain), and a
   failed read followed by a good one would make the OLD credential look new, so null disables
   the proof for the flow and the gate falls back to its pre-#3326 behaviour (stuck, never a
   false connected). The gate also requires the live check to read CONNECTED, so a concurrent
   login elsewhere on the same entry can at worst finish on a credential that works. */
async function expiryMoved(owner) {
  const w = owner.renewalWatch;
  if (!w || typeof w.baseline !== 'number') return false;
  const latest = await readRefreshExpiry(w.ccd);
  return typeof latest === 'number' && latest > w.baseline;
}


const PHASE = {
  IDLE: 'idle',
  DOWNLOADING: 'downloading',
  INSTALLING: 'installing',
  SIGNIN_LAUNCHING: 'signin-launching',
  SIGNIN_BROWSER_OPEN: 'signin-browser-open',
  SIGNIN_AWAITING_CODE: 'signin-awaiting-code',
  SIGNIN_COMPLETING: 'signin-completing',
  CONNECTED: 'connected',
  STUCK: 'stuck',
  INTERRUPTED: 'interrupted',
};

/**
 * Everything with a side effect is overridable, same convention as `create`
 * and `subscription`: tests and the sandboxed live-verify never touch the
 * operator's real machine.
 */
function downloadBase() {
  return process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE
    || 'https://downloads.claude.ai/claude-code-releases';
}

/**
 * Where Claude Code lives. ONE definition, in engine/runners.js.
 *
 * ⚠️ THIS USED TO BE A THIRD COPY. `engine/runners.js`, `engine/connect.js`
 * and `engine/subscription.js` each spelled out
 * `AGENT_WORKFORCE_CLAUDE_BIN || ~/.local/bin/claude`, and when #979 gave
 * the resolver an AGENT_WORKFORCE_HOME rung the copies silently disagreed
 * with it about exactly that rung -- the drift pair the resolver exists to
 * end, one file over.
 *
 * 📌 Required lazily as a HABIT, not a necessity: `engine/runners.js` imports
 * only node builtins, so there is no cycle here for a top-level require to
 * create. An earlier version of this line said the lazy require was what kept
 * the graph acyclic, which credited it with work it is not doing. It stays
 * because it costs nothing and survives runners.js gaining an engine import.
 */
function claudeBinPath() {
  return require('./runners').resolveBin('claude').bin;
}

/* #5419: Kosmos runs Claude's sign-in, and every agent, in tmux. On Linux with no tmux to be found, a
   download would fetch 200MB and then fail at sign-in with a bare ENOENT. runFlow asks first (tmuxMissingForSignin),
   and download() asks again as the second line of defence. */
function tmuxMissingOnLinux(env = process.env, runnable = (f) => require('./runners').isRunnable(f)) {
  const t = tmuxBinPath('linux', env, runnable);
  return t === 'tmux' || !runnable(t);
}
/* a seam, so the guard as wired into download() is tested on any platform (not only on a real Linux host). */
let tmuxCheckOverride = null;
/* #5419: one answer for "is there no tmux to sign Claude in with". runFlow asks first, before any download, so the
   headline says it; download() asks again before any bytes move (defence in depth: its one caller is reached after
   runFlow's check); launchSignin asks once more
   before the tmux host runs, for a tmux that went away during a long download. Only on a real Linux host, or through
   the seam. */
const LINUX_NO_TMUX = 'Kosmos needs tmux on this computer to sign Claude in, and none was found';
/* Review 23: the search covers PATH and the usual system folders, so a tmux kept elsewhere (Nix, ~/.local/bin) under a
   minimal service PATH reads as missing; the hint says that case too, rather than only "install it". */
const LINUX_TMUX_HINT = 'Install tmux with your system\'s package manager (for example sudo apt install tmux, sudo dnf install tmux, or apk add tmux) and try again. If tmux is already installed, Kosmos could not find it on its PATH or in the usual places (/usr/local/bin, /usr/bin, /bin, /snap/bin, Linuxbrew): link it into /usr/local/bin (this needs administrator rights) and try again';
function tmuxMissingForSignin(platform) {
  if (platform !== 'linux') return false;
  return tmuxCheckOverride ? Boolean(tmuxCheckOverride()) : (process.platform === 'linux' && tmuxMissingOnLinux());
}
let linuxTmuxMemo = null;
function setTmuxCheckForTests(fn) { tmuxCheckOverride = typeof fn === 'function' ? fn : null; }
function tmuxBinPath(platform = process.platform, env = process.env, runnable) {
  /* #5419: the launcher (install/kosmos) exports its tmux pick. on Linux that pick is not reliable:
     with tmux installed but no tmux server running yet, the launcher falls back to the bundle path, which a Linux box
     may not have. So for sign-in on Linux the pick is used only when it is runnable, and otherwise create's
     linuxTmuxBin decides. (Review 8: agents still take create.binPaths' own pick, which trusts the launcher's; making
     that pick runnable-checked on Linux is piece D's, #4920.) */
  if (env.AGENT_WORKFORCE_TMUX_BIN) {
    const can = runnable || ((f) => require('./runners').isRunnable(f));
    if (platform !== 'linux' || can(env.AGENT_WORKFORCE_TMUX_BIN)) return env.AGENT_WORKFORCE_TMUX_BIN;
  }
  if (platform !== 'linux') return '/opt/homebrew/bin/tmux';   // the Mac and Windows defaults exactly as before
  // create's Linux picker (#4917: PATH plus /usr/local/bin, /usr/bin, ...), one derivation, so a board under a
  // minimal PATH still finds /usr/bin/tmux. Required at call time: create requires this module.
  /* #5419: the sign-in driver asks on every tick (700 ms), so the real pick (default env and runnable check) is held
     for 30 s, keyed on the launcher's value, rather than walking PATH every tick. Only callers that pass no runnable
     (the driver's tmuxBinPath()) use it; the once-per-flow checks pass one and always search. */
  const real = env === process.env && !runnable;
  // A held pick is re-checked on every hit (one stat), so a tmux removed within the 30 s is not handed back.
  if (real && linuxTmuxMemo && linuxTmuxMemo.key === (env.AGENT_WORKFORCE_TMUX_BIN || '') && Date.now() - linuxTmuxMemo.at < 30000
    && require('./runners').isRunnable(linuxTmuxMemo.val)) return linuxTmuxMemo.val;
  const val = require('./create').linuxTmuxBin('linux', env, runnable) || 'tmux';
  // A found tmux only: the bare fallback is not held, so a tmux installed after a refusal is found on the next try.
  if (real && val !== 'tmux') linuxTmuxMemo = { key: env.AGENT_WORKFORCE_TMUX_BIN || '', val, at: Date.now() };
  return val;
}

const STATE_FILE = () => path.join(store.ROOT, 'connect.json');

/**
 * The tmux session the sign-in runs in. Ours, disposable, and RESERVED at
 * both ends by this one exported constant: create.js refuses the exact name
 * to agents, and status.parsePanes excludes the exact session from the
 * roster (#603 -- the first wording here claimed the roster "can never
 * mistake it for an agent" while nothing enforced that, and Josh met the
 * mystery card live).
 */
const SESSION = 'kosmos-connect';
/**
 * ⚠️ EVERY `-t` USES THE `=` EXACT-MATCH PREFIX, the same rule remove.js and
 * the README already treat as mandatory. Without it, tmux resolves a target by
 * PREFIX when no exact session exists -- so after our session dies, a
 * kill/capture/send aimed at `kosmos-connect` could land on an agent somebody
 * named `kosmos-connect2`, typing Enter into a Claude running with permissions
 * bypassed. `create.js` also refuses the name outright, but the exact-match
 * pin must not depend on that gate holding forever.
 *
 * ⚠️ TWO SPELLINGS, MEASURED ON tmux 3.6a, because they are not
 * interchangeable: session-targeted commands (kill-session) take `=name`,
 * but PANE-targeted commands (capture-pane, send-keys) REFUSE the bare form
 * with "can't find pane: =name" -- the exact-match pin needs the trailing
 * colon (`=name:`, the session's active window) to resolve. The bare form
 * shipped on the pane commands for one iteration and the LIVE check caught
 * it: every capture failed and the driver reported the window closed while
 * Claude sat there running.
 */
const TARGET = '=' + SESSION;          // session-targeted commands
const PANE_TARGET = '=' + SESSION + ':'; // pane-targeted commands

/* ── the runner seam ─────────────────────────────────────────────────────── */

/**
 * ⚠️ THE SAME BIDIRECTIONAL INTERLOCK AS `engine/create.js`, for the same
 * reason: `setDryRun(false)` refuses unless a runner is installed, and
 * `setRunner(null)` re-arms dry-run, so no ordering of test teardowns leaves a
 * suite able to spawn a real tmux session or execute a real binary.
 */
let DRY_RUN = process.env.AGENT_WORKFORCE_DRY_RUN === '1';
let runner = null;

/* ⚠️ DECLARED HERE, BESIDE THE SEAMS THAT WRITE THEM, NOT BESIDE THE FUNCTION THAT
   READS THEM. `setRunner` and `setDryRun` are a few lines below and both clear this
   cache. They used to be declared down beside `willInstall`, the function that READS
   them, which put a few hundred lines between the writers and the declarations: a
   future module-level call to either seam would then hit a TDZ ReferenceError rather
   than a readable failure. The comments explaining WHY each exists stay with
   `willInstall`; only the declarations moved.

   📌 No line number here on purpose. An earlier draft said "230 lines further down"
   and the real distance was 272, and it would have drifted again on the next edit.
   Cite the FUNCTION, not the line. */
let probeCache = null;
let probeInFlight = null;
let probeGeneration = 0;

function setRunner(fn) {
  runner = fn || null;
  if (!runner) DRY_RUN = true;
  /* Changing what a probe RETURNS must not leave the previous answer cached. */
  probeGeneration += 1;
  probeCache = null;
  probeInFlight = null;
}
/* kosmos#9604: the program call itself, below the runner seam, so a test can see the argv run() really hands it. */
let execImpl = execFile;
// Taking the seam away re-arms dry-run, as setRunner(null) does, so the interlock above holds in any teardown order.
function setExecForTests(fn) {
  execImpl = fn || execFile;
  if (!fn) { DRY_RUN = true; probeGeneration += 1; probeCache = null; probeInFlight = null; }
}
function setDryRun(on) {
  if (!on && !runner && execImpl === execFile) {
    throw new Error('refusing to leave dry-run with no injected runner: this would run real programs');
  }
  DRY_RUN = Boolean(on);
  /* Same reason as setRunner: dry-run changes the verdict, so the cache is void. */
  probeGeneration += 1;
  probeCache = null;
  probeInFlight = null;
}

/* kosmos#9604: a tmux call made for the sign-in names its own socket (-L) and reads no config (-f /dev/null), as the
   Antigravity and Muse sign-ins start theirs: the server is new for each sign-in, so a person's config (and any plugin
   that restores saved sessions when a server starts) would otherwise run again in it, hidden. It travels as
   opts.tmuxSocket and is put in front here, at the last step, so every test seam still sees the subcommand first. */
function tmuxArgv(args, opts) {
  return opts && opts.tmuxSocket ? ['-f', '/dev/null', '-L', opts.tmuxSocket].concat(args) : args;
}

/** async execFile, promisified by hand so the seam stays one function. */
function run(file, args, opts) {
  if (runner) return Promise.resolve(runner(file, args, opts));
  if (DRY_RUN) return Promise.resolve({ ok: true, stdout: '', dryRun: true });
  return new Promise((resolve) => {
    const child = execImpl(file, tmuxArgv(args, opts), {
      encoding: 'utf8',
      timeout: (opts && opts.timeout) || 20000,
      env: { ...process.env, ...(opts && opts.env) },
      maxBuffer: 4 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (activeChild === child) activeChild = null;
      if (err) resolve({ ok: false, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err });
      else resolve({ ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
    // ⚠️ Held so cancel can KILL it. Without this, cancelling during
    // `claude install` had no handle: the install finished in the background
    // and put a launcher on the machine of somebody who had said stop.
    if (opts && opts.cancellable) activeChild = child;
  });
}

let activeChild = null;

/* ── persisted state ─────────────────────────────────────────────────────── */

/**
 * One JSON file under app data, written atomically like every other record
 * here. It exists for exactly two readers: the UI polling mid-flight, and a
 * server that restarted mid-flight and needs to say "this was interrupted"
 * instead of resuming a driver it no longer has.
 */
let mem = { phase: PHASE.IDLE };

/**
 * Which account directory the CURRENT flow is for (#248/#324), null for
 * the global one. Module-level like the driver singleton and for the same
 * reason: one flow at a time by design, and every record that flow writes
 * must say which account it is about, so an interrupted record and the
 * terminal CONNECTED/STUCK verdicts carry their account with them.
 */
let flowDir = null;

function writeState(next) {
  /* ⚠️ THE OWNING DRIVER OUTRANKS THE MODULE VARIABLE. Two rapid starts
     both assign flowDir before either claims the driver, and the loser's
     assignment survives the probe await; every write from a claimed flow
     therefore reads the driver's OWN dir, identity-safe like every other
     arm, and flowDir only speaks for the pre-claim and teardown writes
     (their setters re-aim it at the owning flow's dir first). */
  const dirNow = driver ? (driver.configDir || null) : flowDir;
  mem = { ...next, configDir: dirNow, pid: process.pid, updatedAt: new Date().toISOString() };
  // kosmos#8728: every write of a remote-started flow says so, so the page shows the sign-in link (no browser opens).
  // Set from the owning flow on every write, never carried in by a caller's spread of an earlier state (review 4).
  if (driver && driver.noOpener === true) mem.noOpener = true; else delete mem.noOpener;
  /* #5018: a sign-in that completes moves the login's date; the login-expiry notice and the Settings date are
     read again on the next poll instead of after their caches run out (which looked stuck until a restart).
     Every write of connected counts, the already-signed-in answer to a start included (a terminal sign-in, then
     Sign in again in Kosmos); both writers are a person's action, never a poll. */
  if (next && next.phase === PHASE.CONNECTED) { try { loginexpiry.loginChanged(); } catch { /* never breaks the flow */ } }
  /* kosmos#10943: a sign-in a person finished on the DEFAULT folder (no configDir: the default is signed in with no
     override) ends a removal of the default account, even when it is the same account: signing in again is how they
     ask for it back. A Claude session writing its old sign-in back never comes through here. */
  if (next && next.phase === PHASE.CONNECTED) {
    try { const acc = require('./accounts'); if (!dirNow || acc.isDefaultDir(dirNow)) acc.clearRemovedDefault(); } catch { /* never breaks the flow */ }
  }
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    require('./store').saveFlushed(STATE_FILE(), JSON.stringify(mem, null, 2));   // #5434 slice 21: flushed before the rename (a unique temp, removed on failure; the folder after on POSIX)
  } catch { /* the in-memory copy still answers; persistence is for restarts */ }
  return mem;
}

function readPersisted() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')); }
  catch { return null; }
}

// ⚠️ Hand-copied into web/index.html frConnActive (the page ships as one file
// with no import mechanism). A phase added here must be added there too.
const ACTIVE_PHASES = [
  PHASE.DOWNLOADING, PHASE.INSTALLING, PHASE.SIGNIN_LAUNCHING,
  PHASE.SIGNIN_BROWSER_OPEN, PHASE.SIGNIN_AWAITING_CODE, PHASE.SIGNIN_COMPLETING,
];

/**
 * What the UI should paint. Never throws; not knowing is an answer.
 *
 * ⚠️ A persisted mid-flight phase from ANOTHER pid is `interrupted`, not the
 * phase itself: the driver that owned it died with its process, so reporting
 * `downloading` would be a progress bar nobody is moving -- a screen asserting
 * a state nobody is producing, the exact shape this codebase is built against.
 */
/**
 * Is this persisted record a LIVE flow belonging to another process?
 *
 * ⚠️ Two rules, both earned. "Another pid" is not "a dead pid": a second
 * server sharing this data dir writes live, progressing records, and
 * declaring its flow interrupted from pid inequality alone asserts a death
 * nobody checked -- signal 0 asks the kernel (EPERM = exists, not ours =
 * alive). And a live pid is not proof of a live FLOW: pids get recycled, so
 * "alive" only counts while the record is also FRESH. Freshness is safe to
 * demand because the owning driver heartbeats its record (see tickBody), so
 * even a person dawdling at the paste prompt keeps their record stamped.
 * One helper, because `state()` (reporting) and `cancel()`/`start()`
 * (refusing to destroy) must agree about whose flow it is.
 */
/**
 * The freshness policy, injectable so tests can drive it instead of reading
 * comments about it. The bound is three missed heartbeats: the owning driver
 * stamps its record every HEARTBEAT_MS while alive (including a person
 * dawdling at the paste prompt), so a record older than FRESH_BOUND_MS
 * belongs to a flow whose driver stopped -- whatever its recycled pid says.
 */
/**
 * ⚠️ ONE NUMBER, NOT TWO COINCIDENTALLY EQUAL ONES. `FRESH_BOUND_MS` below
 * and `ABANDONED_SIGNIN_MS` further down answer different questions (is the
 * owning process still alive vs. has the browser leg been abandoned), but
 * both are this codebase's definition of "dead" for a parked flow -- shared
 * from one constant so that stays true in code, not just in a comment two
 * hundred lines apart. Each still has its own setter, so a test (or a future
 * tuning pass) can move one without moving the other.
 */
const DEAD_BOUND_MS = 15 * 60 * 1000;
let HEARTBEAT_MS = 5 * 60 * 1000;
let FRESH_BOUND_MS = DEAD_BOUND_MS;
function setFreshnessForTests(boundMs, heartbeatMs) {
  FRESH_BOUND_MS = boundMs || DEAD_BOUND_MS;
  HEARTBEAT_MS = heartbeatMs || 5 * 60 * 1000;
}

function foreignLiveFlow(disk) {
  if (!disk || !ACTIVE_PHASES.includes(disk.phase) || disk.pid === process.pid) return false;
  // A hand-edited record carrying pid 0 or a negative pid would probe the
  // whole process GROUP and answer "alive"; only a real positive pid counts.
  if (!Number.isInteger(disk.pid) || disk.pid <= 0) return false;
  let alive = false;
  try { process.kill(disk.pid, 0); alive = true; }
  catch (err) { alive = Boolean(err && err.code === 'EPERM'); }
  // ⚠️ Said explicitly, not through coercion: no timestamp means NOT fresh.
  // The first version leaned on Date.parse(0) happening to read as ancient;
  // an unparseable stamp would have failed OPEN into "live forever".
  if (!disk.updatedAt) return false;
  const ageMs = Date.now() - Date.parse(disk.updatedAt);
  if (!Number.isFinite(ageMs)) return false;
  return alive && ageMs <= FRESH_BOUND_MS;
}

function state() {
  /**
   * A terminal local verdict (STUCK/CONNECTED in mem) outranks the disk on
   * purpose -- it is this server's own answer -- which also means a foreign
   * flow is only surfaced while WE are idle. Accepted asymmetry: the next
   * start() click consults the disk and repaints reality either way.
   */
  if (mem.phase !== PHASE.IDLE) return publicView(mem);
  /**
   * ⚠️ The disk check runs whenever WE are idle, including after a local
   * flow came and went (`startedOnce`): short-circuiting on that flag hid a
   * foreign live flow behind our stale idle -- the board said idle over a
   * sign-in that exists.
   */
  const disk = readPersisted();
  if (disk && ACTIVE_PHASES.includes(disk.phase) && disk.pid !== process.pid) {
    if (foreignLiveFlow(disk)) return publicView(disk);
    return publicView({ ...disk, phase: PHASE.INTERRUPTED, before: disk.phase });
  }
  if (mem.startedOnce) return publicView(mem);
  if (disk && disk.pid !== process.pid
    && (disk.phase === PHASE.CONNECTED || disk.phase === PHASE.STUCK)) {
    return publicView(disk);
  }
  return publicView(mem);
}

let PROBE_TTL_MS = 60000;
/** Tests only: make the probe cache's expiry assertable. Without a seam a typo
    turning 60000 into 600000 is invisible to the suite, because every arm either
    hits a warm cache or resets it, and nothing ever waits for an entry to age out. */
function setProbeTtlForTests(ms) { PROBE_TTL_MS = Number.isFinite(ms) && ms > 0 ? ms : 60000; }

/**
 * Would connecting Claude have to DOWNLOAD it first? (#1556)
 *
 * 🛑 THE CLIENT ALREADY ASKS THIS AND THE SERVER NEVER ANSWERED.
 * `web/index.html`'s `frClaudeInstallNeeded()` reads `FR.connect.willInstall` and,
 * finding nothing, FAILS OPEN and assumes an install is needed. So the download
 * prompt was shown to everybody, including people who already have a working Claude
 * Code. The consumer was correct all along; this field is what was unbuilt.
 *
 * ⚠️ READ THAT PATH PRECISELY, BECAUSE I DID NOT. It is `FR.connect.willInstall`,
 * and `FR` is assigned WHOLESALE from `/api/first-run`. I first served this field
 * on `/api/connect`, verified it answered correctly on three boards, and shipped a
 * screen that did not change by one character. The producer is `firstrun.state()`;
 * this function only computes the value.
 *
 * ⭐ THE SAME TWO-STEP `start()` ALREADY USES, and it was here before either #1560
 * or this card: a cheap runnability check decides whether the expensive probe is worth
 * running. A truncated or half-written launcher passes `X_OK` forever, so "a file is
 * there" is not "it runs", and only `--version` can tell them apart.
 *
 * 🛑 THE CACHE IS DELIBERATELY ONE-SIDED, BECAUSE THE TWO ERRORS ARE NOT EQUAL:
 *
 *   we say willInstall TRUE  and it was false  -> one needless confirm dialog
 *   we say willInstall FALSE and it was true   -> AN UNANNOUNCED 281MB DOWNLOAD
 *
 * The second is the harm this card exists to prevent, and Josh asked for the confirm
 * step by name. So the cheap check runs EVERY time: if the binary has GONE, that is
 * known instantly and no probe runs. Only the expensive PROBE result is cached.
 *
 * ⚠️ AND HERE IS THE WINDOW THAT LEAVES, STATED RATHER THAN GLOSSED. The check
 * catches REMOVAL, not corruption in place. A launcher that was present and working,
 * cached `ok: true`, and is then overwritten with something broken AT THE SAME PATH
 * reads as installed for up to the TTL. That is the harmful direction, and no cheap
 * check can see it: telling a good binary from a broken one is exactly what costs a
 * subprocess. The TTL is the bound on it.
 *
 * 📌 AND THE TTL BOUNDS THE SERVER, NOT THE SCREEN. The client holds this answer in
 * its `FR` snapshot, which is refreshed only at page boot and on Check again, so on
 * a board left open the stale window is however long that page has been sitting
 * there. Benign in the same way and for the same reason, and named for the same
 * reason: the bound people will assume from "60s" is not the one they get.
 *
 * 📌 An earlier draft of this block said the cheap check "can only ever move the
 * answer toward yes" and offered the newly-INSTALLED case as the stale one. Both
 * were wrong: the install case never reaches the cache at all (the missing-binary
 * path returns before it), and the real stale window is the one above, which points
 * the other way. Corrected rather than dropped.
 *
 * ⚠️ AND IT NEVER THROWS. A failure here must leave the caller free to fall back to
 * today's behaviour, because the whole defect was a missing answer being read as a
 * definite one.
 */
/* ⚠️ BUMPED BY EVERY RESET AND EVERY SEAM CHANGE, and a probe writes the cache only
   if the generation it started in is still current. Without it two holes stay open,
   both in the harmful direction:

     resetForTests() while a probe is in flight -> that probe still lands afterwards
     setRunner()/setDryRun() -> the PREVIOUS runner's verdict is served to the next arm

   The comment on the reset seam argues a partial reset is worse than none, because
   the stale verdict it carries can be the harmful `false`. That argument applies to
   these two windows exactly, so it should not be left as an argument.

   📌 A THIRD, NARROWER WINDOW IS LEFT OPEN ON PURPOSE, named here so the "two holes"
   above is not read as "all of them": a caller that JOINED an in-flight probe before
   a seam change still receives the pre-change verdict. It asked before the change, so
   answering it with the answer in flight at the time is defensible, and closing it
   would mean either rejecting that caller or re-probing on its behalf. It is also
   unreachable in production, since setRunner and setDryRun are test-only. */
/* ⚠️ COALESCED, BECAUSE A CACHE WRITTEN AFTER AN AWAIT IS NOT A CACHE YET.
   Every caller arriving while the first probe is still running would miss
   `probeCache` and start its own `claude --version`. That mattered acutely when this
   field was served on `/api/connect`, which IS on a 1000ms timer. It is now served on
   `/api/first-run`, which is not, so the pile-of-subprocesses case is gone with that
   design and the timeout is 5s rather than 15s.

   ⇒ The coalescing still earns its place: page boot and "Check again" can genuinely
   overlap, and a cache written after an await is not a cache yet. Only the original
   justification was overtaken. Sharing the in-flight promise makes N callers
   cost exactly one probe, and changes no verdict. */

async function willInstall() {
  /* 🛑 DO NOT HOIST THIS `require('./runners')` TO MODULE SCOPE. The same shape was
     JUST HOISTED in devicedoor.js and githubdevice.js, and doing it here would be a
     regression, because the two cases are opposites and the difference is whether
     the enclosing code CATCHES.
       devicedoor/githubdevice: the lambda runs inside a Promise executor whose
         contract says it never rejects, so a call-time require failure BROKE that
         contract. Hoisting made it fail loudly at import instead.
       here: the try/catch turns any failure into a DEFINED answer. Measured, both
         arms: with the require throwing, `willInstall()` RESOLVES to true (install
         needed); control, module whole, resolves false. Hoisting would move the
         failure OUTSIDE the guard and make this function throw.
     ⇒ A sweep that hoists every lazy require on this branch would break exactly
     this site. The rule is not "requires belong at module scope", it is "a failure
     must reach a defined answer".

     ⚠️ THE RESOLUTION IS INSIDE THE GUARD, and it was not. `resolveBin('claude')`
     can throw (it derives a home directory and joins paths before it ever asks about
     the file), and the doc block above promises this function never does. A resolver
     failure is an unknown like any other here, so it resolves the same way: an
     install is needed.

     📌 THIS NAMED `claudeBinPath()`, which was true until this function stopped
     calling it, in the same commit that removed the double resolution below. That is
     the identical staleness already corrected in `claudeHatchAvailable`'s docblock,
     one function over, left standing here by the commit that fixed the sibling.
     Named by MECHANISM now rather than by wrapper, so dropping a wrapper cannot
     stale it a third time. */
  let bin;
  try {
    /* The cheap half, every time. It cannot produce the harmful answer on its own:
       a missing or non-executable file means an install IS needed, full stop.

       📌 ONE RESOLUTION, NOT TWO, PER THE RESOLUTION RULE AT THE HEAD OF THIS FILE. This
       read `bin = claudeBinPath(); if (!isRunnable(bin))`, and claudeBinPath()
       already calls resolveBin('claude'), which computes `present` with
       isRunnable internally. So the path was stat'd twice and the file asked the
       same question in TWO spellings: isRunnable here, resolveBin().present at
       the post-install gate below. Measured equal in both arms (a DIRECTORY gives
       present=false and isRunnable=false; a real executable gives true and true).
       Asking it once, the way the neighbour asks it, is the "one definition" this
       branch is named for. */
    const resolved = require('./runners').resolveBin('claude');
    bin = resolved.bin;
    /* #1592: `present` is computed with runners.isRunnable, because the raw X_OK
       check SUCCEEDS ON A DIRECTORY, so a folder at the bin path read as
       installed. */
    if (!resolved.present) return true;
  } catch { return true; }
  if (probeCache && probeCache.bin === bin && Date.now() - probeCache.at < PROBE_TTL_MS) {
    return !probeCache.ok;
  }
  /* Keyed on `bin` so a changed path starts a fresh probe rather than joining a
     probe of the old one. */
  if (probeInFlight && probeInFlight.bin === bin) return !(await probeInFlight.promise);
  const startedIn = probeGeneration;
  const probing = (async () => {
    let ok = false;
    try {
      /* ⚠️ 5s, NOT the 15s `start()` uses. That number is right there because a
         person just clicked Install and is watching; this probe runs on a PAGE
         LOAD, on the route that decides whether the onboarding overlay opens. A
         `--version` that has not answered in five seconds is not going to, and a
         HANGING launcher is precisely the broken-binary class this card exists to
         catch, so it is the case that would pay the 15s. Timing out gives
         `ok: false`, which resolves to "an install is needed": the safe direction. */
      const probe = await run(bin, ['--version'], { timeout: 5000 });
      /* 🛑 A DRY-RUN RESULT IS NOT A PASS, AND MY UNIT TESTS COULD NOT SEE THIS.
         `run()` returns `{ ok: true, dryRun: true }` WITHOUT EXECUTING ANYTHING when
         dry-run is on (this file, in `run` itself), so a probe that never ran reported
         success and a broken launcher came back "installed" through the real route.

         📌 I first wrote `create.js:240` here. WRONG FILE: connect.js has its own
         `run`, its own DRY_RUN and its own setDryRun, and never requires create.js.
         The behaviour was measured; the cause I named for it was not. Corrected
         rather than quietly dropped, because a wrong citation reads as checked.

         ⇒ MEASURED, both arms, same broken binary: dry-run OFF gives willInstall
         true, dry-run ON gave FALSE. That is the unannounced-download answer,
         produced by the safety mechanism meant to make things safe.

         ⭐ `dryRun` MEANS "WE DID NOT CHECK", WHICH IS UNKNOWN, NOT YES. Every other
         unknown in this function resolves toward "an install is needed", because that
         costs a confirm dialog and the other direction costs 281MB nobody asked for.
         This one now does too.

         📌 Found by querying the real route on three boards, not by the six unit
         tests, which never set dry-run. The units and the route disagreed and the
         route was right. */
      ok = !!(probe && probe.ok && !probe.dryRun);
    } catch { ok = false; }
    /* Stamped at COMPLETION, not at start, so a slow probe does not hand back a
       result that is already most of the way through its own TTL. */
    if (startedIn === probeGeneration) probeCache = { bin, ok, at: Date.now() };
    return ok;
  })();
  probeInFlight = { bin, promise: probing };
  try {
    return !(await probing);
  } finally {
    /* Only clear if it is still OURS: a probe for a different bin may have
       replaced it while this one was running. */
    if (probeInFlight && probeInFlight.promise === probing) probeInFlight = null;
  }
}

/* `platform` is a PARAMETER (default process.platform), the same seam
   `platformGate.describe`, `download` and `runners.install` already carry: the
   win32 arm of the two fields below cannot be asserted from a Mac otherwise,
   and a Mac is where this suite mostly runs. */
function publicView(s, platform = process.platform) {
  return {
    configDir: s.configDir || null,
    phase: s.phase,
    before: s.before || null,
    /* kosmos#11253: which interruption this is, so the page moves to it once and not again. The dead flow's last write. */
    interruptedAt: s.phase === PHASE.INTERRUPTED ? (s.updatedAt || null) : null,
    progress: s.progress || null,
    url: s.url || null,
    /* kosmos#8728: a remote-started sign-in opens no browser on this computer, so the page shows the link Claude
       printed and words the step as "open the sign-in page", as it does on a cloud machine. */
    noOpener: s.noOpener === true,
    plan: s.plan || null,
    because: s.because || null,
    tail: stuckTail(s.tail),
    /* #1595: the STUCK screen's one way out ("open Terminal, type claude, follow
       its sign-in") is gated on this flag in web/index.html. becomeStuck computes
       and writes it, but it was never in this serving contract, so the page read
       `undefined` and the hatch never rendered. It is only meaningful on the STUCK
       phase (the only writer and the only reader); false everywhere else is
       correct. Same class as `tail` (#1585) and the #1556 missing-field bug. */
    canRunClaude: s.canRunClaude || false,
    /* win32-signin-web-copy: the finished PowerShell line the Windows stuck card shows, recorded
       beside canRunClaude when the flow went stuck (windowsClaudeSigninCommand). Passed through,
       never built here; a Mac record never carries one, so it serves null there. */
    claudeSigninCommand: s.claudeSigninCommand || null,
    /* 🛑 #570: THE STUCK SCREEN COULD SAY WHY, AND HAD NOTHING TO SAY NEXT.
     * `download()` refuses on any platform Kosmos publishes no runner build for,
     * and the refusal sentence reaches the card verbatim -- so a Windows user is
     * told, correctly, that the binary is a macOS build. What the product then
     * offered was "Try again" (the same doomed download) and "Continue anyway"
     * (a board that cannot make a working agent). Nowhere in the engine, the web
     * assets, the README or docs was anybody told HOW to get Claude Code.
     * `engine/platform.js`'s own note assumes "a Windows user installs Claude
     * Code themselves"; this pair is what lets a screen say so.
     *
     * ⚠️ TWO FIELDS, TWO QUESTIONS, which is this codebase's own rule (see the
     * three-gates block in engine/platform.js). `canInstallClaude` decides
     * WHETHER the screen has to hand the job to the person at all; `platform`
     * decides WHICH instruction is true when it does, because "install it
     * yourself" has a different answer on every OS. Keying the copy on the
     * platform alone would go on naming a Windows command the day Kosmos starts
     * publishing a Windows runner build; keying it on the gate alone cannot name
     * a command at all.
     *
     * 📌 MACHINE FACTS, NO COPY, the same split `platform.js` keeps: the
     * sentence a person reads lives with the screen that shows it
     * (web/index.html), exactly as `download()`'s refusal sentence lives here
     * rather than in the gate.
     *
     * 📌 DERIVED, NEVER READ OFF `s`. Unlike `canRunClaude` -- a disk fact one
     * writer records at one moment -- this is true of the machine for as long as
     * the process lives, so there is nothing to record and no stale record to
     * serve. That also means it is right on every phase, not just STUCK. */
    platform,
    /* #5419: the gate's answer only. Hiding the offer on a Linux box with no tmux (tried, then reverted) left a screen
       with no button and no reason, and walked the filesystem on every poll; download() instead refuses before any
       bytes move, in a sentence the screen shows. */
    canInstallClaude: platformGate.canDownloadClaude(platform),
  };
}

/* ── the download ────────────────────────────────────────────────────────── */

/**
 * Would following this redirect drop from https to http? Pure, so the rule is
 * testable without standing up a TLS server. The manifest these fetches carry
 * holds the checksum everything else is verified against; a downgrade would
 * make "checksum-verified" mean "verified against an attacker-writable value".
 */
function redirectDowngrades(fromUrl, location) {
  try {
    return fromUrl.startsWith('https:') && new URL(location, fromUrl).protocol === 'http:';
  } catch {
    return true; // an unparseable redirect target is not one we follow
  }
}

/** GET a small text/json body, following redirects. */
function fetchText(url, redirects, track) {
  const left = redirects === undefined ? 5 : redirects;
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('http:') ? http : https;
    const req = lib.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left > 0) {
        res.resume();
        if (redirectDowngrades(url, res.headers.location)) {
          reject(new Error('the download service redirected to an insecure address, so we stopped'));
          return;
        }
        resolve(fetchText(new URL(res.headers.location, url).toString(), left - 1, track));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`the download service answered ${res.statusCode}`));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 1024 * 1024) { req.destroy(); reject(new Error('the download service sent an answer we did not expect')); } });
      res.on('end', () => resolve(body));
      res.on('error', reject);
    });
    req.setTimeout(30000, () => { req.destroy(new Error('the download service did not answer in time')); });
    req.on('error', reject);
    // ⚠️ Tracked like the big fetch: a cancel that lands during the /latest or
    // manifest GET must abort it, or download() runs on to fetch 281MB for a
    // flow nobody wants any more. `track` additionally hands the handle to
    // the OWNING FLOW, whose identity the module global cannot carry.
    activeRequest = req;
    if (track) track(req);
  });
}

/* The absolute ceiling on a Claude Code download, ~5x the real ~214MB binary.
   It bounds BOTH paths so a misbehaving or compromised service cannot fill the
   disk before the sha256 verdict runs: the single stream aborts when it streams
   past this, and the parallel path is only taken when the advertised size is at
   or under it (a larger advertised size falls to the single stream, which then
   applies the same abort). #3229 unified this from a single-stream-only inline. */
const MAX_DOWNLOAD_BYTES = 1024 * 1024 * 1024;

/* #3229 resumable/parallel-range tuning. Concurrency defaults to 4 and is clamped
   to [1, 8]; a file smaller than MIN_SPLITTABLE_BYTES is fetched as one segment
   (parallelism buys nothing there and just adds requests). Overridable per the
   AGENT_WORKFORCE_CLAUDE_DOWNLOAD_CONCURRENCY env. */
const DEFAULT_DOWNLOAD_CONCURRENCY = 4;
const MAX_DOWNLOAD_CONCURRENCY = 8;
const MIN_SPLITTABLE_BYTES = 8 * 1024 * 1024;

/** Stream a large file to disk, hashing as it lands, reporting progress.
 * #3229: with forceSingle, the accept-ranges detection below is skipped and the
 * whole file is streamed in one request -- download()'s fallback for a service
 * (or proxy) that advertised ranges then did not honour one on a segment. */
function fetchFile(url, dest, onProgress, redirects, track, forceSingle) {
  const left = redirects === undefined ? 5 : redirects;
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('http:') ? http : https;
    let responded = false;
    const req = lib.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left > 0) {
        res.resume();
        if (redirectDowngrades(url, res.headers.location)) {
          reject(new Error('the download service redirected to an insecure address, so we stopped'));
          return;
        }
        resolve(fetchFile(new URL(res.headers.location, url).toString(), dest, onProgress, left - 1, track, forceSingle));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`the download service answered ${res.statusCode}`));
        return;
      }
      /**
       * #3229: if the service advertises byte-range support with a known size,
       * abort this single stream and fetch RESUMABLE + PARALLEL ranges instead
       * -- downloads.claude.ai (GCS) honours accept-ranges, so an interrupted
       * ~214MB fetch continues its `.part.<i>` segments rather than restarting
       * from zero. A service that does NOT advertise ranges -- and every test
       * stub, none of which send accept-ranges -- falls straight through to the
       * single stream below, byte-for-byte the pre-#3229 behaviour (one GET, the
       * `.part` open queued at the same moment). The sha over the assembled file
       * is the single correctness gate for either path, so a corrupt resume
       * fails it and (download() discarding `part` + its segments) restarts
       * clean. `responded` is set first so the tracked req's teardown here never
       * races the delayed-reject path onto an already-resolved promise.
       */
      // The advertised <= MAX_DOWNLOAD_BYTES gate is the parallel path's absolute
      // disk-fill ceiling: a larger advertised size takes the single stream
      // below instead, which aborts at the same bound. Without it the parallel
      // path would write up to `advertised` (each segment capped only at its own
      // share) before the sha verdict, dropping the single stream's guarantee.
      const advertised = Number(res.headers['content-length']);
      const rangeOk = !forceSingle
        && String(res.headers['accept-ranges'] || '').toLowerCase().includes('bytes')
        && Number.isFinite(advertised) && advertised > 0 && advertised <= MAX_DOWNLOAD_BYTES;
      if (rangeOk) {
        responded = true;
        res.on('error', () => { /* aborting this stream on purpose; ignore its teardown noise */ });
        res.resume();
        try { req.destroy(); } catch { /* already ending */ }
        resolve(fetchResumableParallel(url, dest, advertised, onProgress, track));
        return;
      }
      const total = Number(res.headers['content-length']) || null;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(dest);
      responded = true;
      let settled = false;
      /**
       * ⚠️ A FAILED FETCH DOES NOT REJECT UNTIL THE WRITE STREAM HAS CLOSED,
       * because until then "did a file land on disk" HAS NO ANSWER. The
       * stream's open is an fs-thread-pool operation: under full-suite load
       * it can still be QUEUED while data is already arriving (progress
       * counts network bytes, not written ones) -- and a cancel in that
       * window swept an empty directory, after which the open landed and
       * created the .part POSTHUMOUSLY, with every cleanup already run
       * (#458; the mechanism was reproduced with a saturated thread pool
       * before this was written). Waiting for 'close' also closes the
       * older leak this comment used to record: the rejection path once
       * left the fd open entirely. 'close' fires whether or not the open
       * ever completed, so this cannot hang the rejection.
       */
      const rejectAfterClose = (e) => {
        if (settled) return;
        settled = true;
        try { out.destroy(); } catch { /* already closed */ }
        if (out.closed) { reject(e); return; }
        out.on('close', () => reject(e));
      };
      req.on('error', rejectAfterClose);
      let got = 0;
      res.on('data', (c) => {
        got += c.length;
        // The metadata fetch caps at 1MB; the binary gets a bound too. The
        // checksum already stops execution; this stops a misbehaving service
        // from filling the disk before the verdict ever runs.
        if (got > MAX_DOWNLOAD_BYTES) {
          req.destroy(new Error('the download grew past any plausible size, so we stopped'));
          return;
        }
        hash.update(c);
        if (onProgress) onProgress(got, total);
      });
      res.pipe(out);
      out.on('finish', () => {
        if (settled) return;
        settled = true;
        resolve({ sha256: hash.digest('hex'), bytes: got });
      });
      res.on('error', rejectAfterClose);
      out.on('error', rejectAfterClose);
    });
    req.setTimeout(600000, () => { req.destroy(new Error('the download stalled')); });
    // Before the response arrives no write stream exists and no file can
    // have been created, so a connection failure may reject immediately.
    // After it, the delayed path above owns rejection.
    req.on('error', (e) => { if (!responded) reject(e); });
    activeRequest = req;
    if (track) track(req);
  });
}

let activeRequest = null;

/**
 * #3229: parallel range fetches register their live request handles here so a
 * cancel aborts EVERY in-flight segment, not just the single-stream
 * activeRequest. Each request adds itself on start and removes itself on close.
 */
const activeRequests = new Set();
function trackReq(req) { activeRequests.add(req); req.once('close', () => activeRequests.delete(req)); }
function abortAllRequests() {
  // #3229: abort the single stream AND every parallel segment.
  if (activeRequest) { try { activeRequest.destroy(); } catch { /* already ended */ } activeRequest = null; }
  for (const r of activeRequests) { try { r.destroy(); } catch { /* already ended */ } }
  activeRequests.clear();
}

/**
 * #3229: fetch one inclusive byte range [start,end] to `segPath`, APPENDING, so
 * a resumed segment continues from what already landed instead of restarting.
 * The caller asks only for the missing tail. Expects 206; anything else --
 * including a 200 where a service that advertised accept-ranges then ignored the
 * Range -- rejects BEFORE any write, so a mid-download switch to range-ignoring
 * surfaces as a clean download failure (there is no per-segment fallback; the
 * whole download() rejects and the next attempt starts over) rather than
 * appending an oversized whole body onto one segment. downloads.claude.ai answers
 * 206 in practice; this is the safety net for a service that does not. Redirects
 * carry the Range header. onChunk(n) reports bytes for the shared total.
 */
function fetchSegment(url, segPath, start, end, onChunk, track, redirects) {
  const left = redirects === undefined ? 5 : redirects;
  return new Promise((resolve, reject) => {
    let u, lib;
    try { u = new URL(url); lib = u.protocol === 'http:' ? http : https; }
    catch (e) { reject(e); return; }
    // `responded` gates the outer req 'error': once the write stream is open a
    // request error must reject only AFTER that stream has closed (so "did a
    // partial segment land" has an answer and no fd leaks), exactly as fetchFile
    // does. Before the stream opens, no file exists and the outer handler rejects
    // immediately.
    let responded = false;
    const req = lib.get(u, { headers: { Range: `bytes=${start}-${end}` } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left > 0) {
        res.resume();
        if (redirectDowngrades(url, res.headers.location)) { reject(new Error('the download service redirected to an insecure address, so we stopped')); return; }
        resolve(fetchSegment(new URL(res.headers.location, url).toString(), segPath, start, end, onChunk, track, left - 1));
        return;
      }
      if (res.statusCode !== 206) {
        res.resume();
        // `noRanges` is what makes download() fetch the file in one piece instead.
        reject(Object.assign(new Error(`the download service would not send the file in parts (it answered ${res.statusCode})`), { noRanges: true }));
        return;
      }
      const out = fs.createWriteStream(segPath, { flags: 'a' });
      responded = true;
      let settled = false;
      const fail = (e) => {
        if (settled) return; settled = true;
        try { out.destroy(); } catch { /* already closed */ }
        if (out.closed) reject(e); else out.on('close', () => reject(e));
      };
      // #3229: cap this segment at its requested range length. A 206 that then
      // streams past it (a broken or hostile service) is aborted here rather
      // than overrunning its slice. This is ONE LAYER of the disk-fill defence,
      // not the whole of it: summed across segments this bounds the write to the
      // advertised size, and the ABSOLUTE ceiling is the advertised <=
      // MAX_DOWNLOAD_BYTES gate in fetchFile that decides whether to take the
      // parallel path at all. The Content-Range header itself is not validated
      // against start-end: a mismatched-but-
      // bounded range still has to survive the whole-file sha256 gate, which is
      // the single correctness authority, so bounding SIZE is all this needs.
      const capBytes = end - start + 1;
      let seen = 0;
      res.on('data', (c) => {
        seen += c.length;
        if (seen > capBytes) { req.destroy(new Error('the download service sent more than we asked for, so we stopped')); return; }
        if (onChunk) onChunk(c.length);
      });
      req.on('error', fail);
      res.on('error', fail);
      out.on('error', fail);
      res.pipe(out);
      out.on('finish', () => { if (settled) return; settled = true; resolve(); });
    });
    req.setTimeout(600000, () => { req.destroy(new Error('the download stalled')); });
    req.on('error', (e) => { if (!responded) reject(e); });
    trackReq(req);
    if (track) track(req);
  });
}

/**
 * #3229: resumable + parallel-range download of `url` into `part`, using the
 * total fetchFile read from the response's content-length. The file is split
 * into up to N contiguous segments,
 * each its own APPEND-ONLY `.part.<i>` (so a drop resumes per-segment with no
 * holes); segments run with bounded concurrency, then concatenate in order into
 * `part`. The caller verifies sha256 over `part` -- the single correctness gate
 * -- so a corrupt resume fails there and (the caller discarding `part`) restarts
 * clean. Concurrency defaults to 4, overridable via
 * AGENT_WORKFORCE_CLAUDE_DOWNLOAD_CONCURRENCY, and a small file is never split.
 */
async function fetchResumableParallel(url, part, total, onProgress, track) {
  // Math.trunc so a non-integer override (e.g. "2.5") clamps to a whole segment
  // count rather than feeding a fraction into the loop bound and segLen.
  const envC = Math.trunc(Number(process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_CONCURRENCY));
  const C = Math.max(1, Math.min(Number.isFinite(envC) && envC > 0 ? envC : DEFAULT_DOWNLOAD_CONCURRENCY, MAX_DOWNLOAD_CONCURRENCY));
  const segCount = total < MIN_SPLITTABLE_BYTES ? 1 : C;   // do not split a small file
  const segLen = Math.ceil(total / segCount);
  const segs = [];
  for (let i = 0; i < segCount; i++) {
    const start = i * segLen;
    if (start >= total) break;
    const end = Math.min(start + segLen, total) - 1;   // inclusive
    segs.push({ i, start, end, len: end - start + 1, file: `${part}.${i}` });
  }
  // Seed progress from bytes already on disk. An OVERSIZED leftover segment
  // (its file is bigger than this run's segLen, reachable when the concurrency
  // override changed between attempts) contributes 0 here, because runOne
  // truncates and re-fetches it in full and its bump() then counts the whole
  // segment -- seeding min(size,len) as well would double-count and overshoot.
  let got = 0;
  for (const s of segs) {
    try { const sz = fs.statSync(s.file).size; got += sz > s.len ? 0 : sz; } catch { /* none yet */ }
  }
  const bump = (n) => { got += n; if (onProgress) { try { onProgress(got, total); } catch { /* best-effort */ } } };
  if (onProgress) { try { onProgress(got, total); } catch { /* best-effort */ } }

  const runOne = async (s) => {
    let have = 0;
    try { have = fs.statSync(s.file).size; } catch { /* none yet */ }
    if (have > s.len) { try { fs.truncateSync(s.file, 0); } catch { try { fs.unlinkSync(s.file); } catch { /* gone */ } } have = 0; }
    if (have >= s.len) return;   // this segment already complete
    await fetchSegment(url, s.file, s.start + have, s.end, bump, track);
    const after = (() => { try { return fs.statSync(s.file).size; } catch { return 0; } })();
    if (after !== s.len) throw new Error('a download segment did not arrive complete');
  };

  const queue = segs.slice();
  const width = Math.min(C, queue.length);
  let failed = null;
  const workers = [];
  for (let w = 0; w < width; w++) {
    workers.push((async () => {
      while (queue.length && !failed) {
        const s = queue.shift();
        try { await runOne(s); } catch (e) { failed = failed || e; }
      }
    })());
  }
  await Promise.all(workers);
  if (failed) throw failed;

  // Concatenate the segments in order into `part` (truncating any prior `part`).
  const outAll = fs.createWriteStream(part);
  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      let currentRs = null;
      // ONE persistent error handler for the whole assembly. A write error
      // (ENOSPC/EIO while writing ~214MB) must REJECT here, never surface as an
      // unhandled 'error' on outAll -- which, with no listener attached during
      // the per-segment pipe loop, would crash the whole board process. Mirrors
      // fetchFile/fetchSegment's destroy-and-settle-once discipline.
      const fail = (e) => {
        if (settled) return; settled = true;
        if (currentRs) { try { currentRs.destroy(); } catch { /* already closed */ } }
        reject(e);
      };
      outAll.on('error', fail);
      (async () => {
        for (const s of segs) {
          if (settled) return;
          await new Promise((res, rej) => {
            const rs = fs.createReadStream(s.file);   // autoClose closes rs's own fd
            currentRs = rs;
            rs.on('error', rej);
            rs.on('end', res);
            // 'close' also settles this promise, so if fail() destroys rs on the
            // outAll-error path (which emits 'close', not 'end'/'error') the await
            // does not hang forever; the settled guard above then ends the loop.
            rs.on('close', res);
            rs.pipe(outAll, { end: false });
          });
        }
        if (!settled) outAll.end(() => { if (!settled) { settled = true; resolve(); } });
      })().catch(fail);
    });
  } finally { try { outAll.destroy(); } catch { /* already closed */ } }
}

/* #3229: remove a download's segment files (`<part>.0`, `<part>.1`, ...). */
function cleanupSegments(part) {
  try {
    const d = path.dirname(part);
    const prefix = path.basename(part) + '.';
    for (const f of fs.readdirSync(d)) if (f.startsWith(prefix)) fs.unlinkSync(path.join(d, f));
  } catch { /* nothing to clean */ }
}

/* #5419: on Linux the build also depends on the C library: Anthropic publishes linux-<arch> (glibc) and
   linux-<arch>-musl (Alpine and the like). Pure, so every branch is testable. The rule: a report naming glibc is
   glibc; a readable report naming no glibc (the running Node is a musl build) is musl when musl's own loader file is
   present; with no readable report at all, musl only when musl's loader is present and no glibc loader is. */
function detectMusl({ platform, report, exists }) {
  if (platform !== 'linux') return false;
  let r = null;
  try { r = typeof report === 'function' ? report() : report; } catch { r = null; }
  const any = (files) => files.some((f) => { try { return exists(f); } catch { return false; } });
  const muslLoader = () => any(['/lib/ld-musl-x86_64.so.1', '/lib/ld-musl-aarch64.so.1']);
  // Review 28: Debian's musl package puts musl's loader on a glibc system, so with NO report to read, glibc's own
  // loader present means glibc. Review 29: only then. A readable report without glibc is the running Node saying it is
  // musl, and Alpine with gcompat has a glibc-named loader too; vetoing there picked the glibc build on Alpine.
  const glibcLoader = () => any(['/lib64/ld-linux-x86-64.so.2', '/lib/ld-linux-aarch64.so.1', '/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2', '/lib/aarch64-linux-gnu/ld-linux-aarch64.so.1']);
  if (r && r.header && r.header.glibcVersionRuntime) return false;
  // no glibc in the report is musl only when musl's own loader is there too (an unusual or static Node build
  // can omit the field); without either, glibc, the common case. A wrong guess is NOT caught by the checksum,
  // which proves the file is intact, not that it fits this machine: it surfaces as a failed `claude install`. Only the
  // x86_64 and aarch64 loaders are looked for because those are the only two arches Anthropic builds for Linux.
  const readable = Boolean(r && r.header);
  return readable ? muslLoader() : (muslLoader() && !glibcLoader());
}
/* without excludeNetwork a report walks every network handle (reverse DNS included), synchronously, inside
   the board mid-download. The C library is all this reads. */
function readReportQuietly() {
  if (!process.report) return null;
  const prev = process.report.excludeNetwork;
  try { process.report.excludeNetwork = true; return process.report.getReport(); } finally { process.report.excludeNetwork = prev; }
}
let muslCache = null;   // a report is tens of milliseconds and the C library never changes under a process
const DEFAULT_IS_MUSL = () => {
  if (process.platform !== 'linux') return false;   // never caches a non-Linux host's answer
  if (muslCache === null) {
    muslCache = detectMusl({ platform: process.platform, report: readReportQuietly, exists: fs.existsSync });
  }
  return muslCache;
};
let isMuslFn = DEFAULT_IS_MUSL;
function setMuslDetectForTests(fn) { isMuslFn = typeof fn === 'function' ? fn : DEFAULT_IS_MUSL; muslCache = null; }

/* #5419 review 24: Claude Code's musl build loads libstdc++ and libgcc_s; without them the 200MB download verifies and
   then fails at `claude install` with a loader error shown only as a log tail. Asked before any bytes move, only on a
   real musl Linux host (a test drives it through the seam). ⚠️ Review 27: a musl Node (Alpine's nodejs, Node's musl
   build) loads the same two libraries from the same folders, so on a running board this nearly always passes; it is
   a defence for a statically linked or bundled Node, not the cover for Alpine. What Alpine can still lack is ripgrep,
   which nothing here checks; that stays open with piece D's installer (#4920). */
const MUSL_LIBS_MISSING = 'This computer uses musl (Alpine, for example), and Claude Code needs libstdc++ and libgcc there, which Kosmos could not find in /usr/lib, /lib or /usr/local/lib';
const MUSL_LIBS_HINT = 'Install them (for example apk add libstdc++ libgcc) and try again';
function muslLibsPresent(exists = fs.existsSync) {
  const has = (name) => ['/usr/lib', '/lib', '/usr/local/lib'].some((d) => exists(path.join(d, name)));
  return has('libstdc++.so.6') && has('libgcc_s.so.1');
}
let muslLibsOverride = null;   // a seam: tests answer "missing" or "present" from any host
function setMuslLibsCheckForTests(fn) { muslLibsOverride = typeof fn === 'function' ? fn : null; }
function muslLibsMissing(platform) {
  if (platform !== 'linux') return false;
  if (muslLibsOverride) return Boolean(muslLibsOverride());
  return process.platform === 'linux' && isMuslFn() && !muslLibsPresent();
}

/* The manifest/URL key for the Claude Code build to fetch, matching downloads.claude.ai's manifest.platforms keys:
   darwin-x64/arm64, win32-x64/arm64, and (#5419) linux-x64/arm64 plus their -musl builds. Takes the platform (and,
   for tests, the arch) as parameters so another OS's download is testable on a Mac. Only reached for a platform
   canDownloadClaude() allows (darwin, win32, linux); any other platform falls through to darwin, but the gate never lets
   it through.
   ONE derivation of this key.
   On Linux an arch Anthropic does not build (arm, riscv64, ppc64, s390x, ia32) keeps its own name, a key no
   manifest carries, so download refuses with "no build for this kind of computer" rather than placing an x64 binary
   that fails with "exec format error" (#5419). */
function platformKey(platform = process.platform, rawArch = os.arch()) {
  /* musl: the libraries that build loads are checked before download (muslLibsMissing, review 24). */
  if (platform === 'linux') return `linux-${rawArch}${isMuslFn() ? '-musl' : ''}`;
  const arch = rawArch === 'arm64' ? 'arm64' : 'x64';
  return `${platform === 'win32' ? 'win32' : 'darwin'}-${arch}`;
}

/* The child environment for `claude install`. `claude install` places its launcher
   under the user's HOME on the Mac; on Windows the same launcher lands under
   USERPROFILE (Windows' home var), so we set BOTH to installHome (`runners.homeDir()`
   -- the exact value resolveBin later reads). In production installHome IS the real
   home, so this is a no-op-but-correct; under an AGENT_WORKFORCE_HOME sandbox it keeps
   a live-verify inside its sandbox rather than writing the real profile. Pure and takes
   the platform as a seam (default process.platform), like platformKey, so the win32 arm
   is testable on a Mac -- the only production line that differs between the platforms. */
function installEnvFor(installHome, platform = process.platform) {
  const env = { TERM: 'dumb', HOME: installHome };
  if (platform === 'win32') env.USERPROFILE = installHome;
  return env;
}

/* Streaming sha256 of a file on disk, so verifying a ~281MB reuse candidate
   does not load the whole file into memory (#875). */
function sha256File(p) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(p, 'r');
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

/**
 * Fetch, verify, and return the path of a runnable Claude Code binary.
 *
 * ⚠️ NOTHING DOWNLOADED IS EXECUTED BEFORE ITS CHECKSUM MATCHES THE MANIFEST.
 * The partial lands beside its final name and is renamed only after the hash
 * agrees; a mismatch deletes it and reports, because "we ran a binary we could
 * not verify" is not a state this product is allowed to reach.
 *
 * #3229: a leftover same-version partial (a `.part` and its `.part.<i>` byte-range
 * segments) from an interrupted attempt is RESUMED, not restarted, when the
 * service honours byte ranges (downloads.claude.ai does): each segment continues
 * from what already landed and only the missing tail is fetched. The sha256 over
 * the finally-assembled file is still the one gate, so a corrupt resume fails it
 * and is discarded whole, and the next attempt restarts clean. A service that
 * ignores ranges streams once from the start, exactly as before.
 *
 * #875: a COMPLETED, verified binary for the target version, on the other hand,
 * is REUSED, not re-fetched. A prior attempt whose download finished but whose
 * install step failed keeps the binary (see installClaudeCode), so a retry that
 * reaches here finds it and skips the ~376MB download Josh reported starting
 * over. It is hash-verified before reuse, so a truncated or tampered file
 * re-downloads rather than installs -- the same guarantee as the post-fetch
 * checksum below, applied to a file that has been sitting on disk.
 */
async function download(onProgress, track, platform = process.platform) {
  /* #3159: `canDownloadClaude`, NOT `canDownloadRunner`. This function fetches
     CLAUDE Code specifically, which now publishes a `win32-${arch}` build with its
     own manifest sha256 (see platformKey + engine/platform.js CLAUDE_DOWNLOADS), so
     win32 (and, #5419, linux) is a real, checksum-verifiable download here (codex has its own list,
     canDownloadCodex, in engine/platform.js). The artifact fetched IS the
     platform's own build (darwin-* on a Mac, win32-* on Windows, linux-* on Linux), so this is no
     longer the "download a macOS binary onto the wrong OS" hazard the darwin-only
     gate guarded; the checksum is verified BEFORE the binary is ever executed
     (below). `platform` is a parameter (default process.platform) so a win32
     download is testable on a Mac. A platform on neither list still refuses here
     before any bytes move. */
  if (!platformGate.canDownloadClaude(platform)) {
    throw new Error('this platform (' + platform + ') has no published Claude Code build, so it was not downloaded');
  }
  // only on a real Linux host (a test drives platform 'linux' from a Mac); asked before any bytes move.
  if (tmuxMissingForSignin(platform)) {
    // sign-in only (the agent path's tmux pick on Linux is piece D's); the hint names no single package manager.
    throw new Error(`${LINUX_NO_TMUX}, so Claude was not downloaded. ${LINUX_TMUX_HINT}`);
  }
  if (muslLibsMissing(platform)) throw new Error(`${MUSL_LIBS_MISSING}, so Claude was not downloaded. ${MUSL_LIBS_HINT}`);
  const base = downloadBase();
  const version = (await fetchText(`${base}/latest`, undefined, track)).trim();
  activeRequest = null; // finished; "set" must keep meaning "in flight"
  /**
   * ⚠️ FULLY ANCHORED, because this string is interpolated into URLs and into
   * the ON-DISK FILENAME. Prefix-only matching would accept
   * `1.2.3/../../anywhere` and steer the write path (of a file that ends up
   * chmod 755) wherever the answer pointed. The service is trusted for the
   * bytes it serves, never for where we put them.
   */
  if (!/^\d+\.\d+\.\d+[A-Za-z0-9.-]*$/.test(version)) {
    throw new Error('the download service did not answer with a version');
  }
  let manifest;
  try { manifest = JSON.parse(await fetchText(`${base}/${version}/manifest.json`, undefined, track)); }
  catch { throw new Error('the download service answered with something we could not read'); }
  activeRequest = null;
  const plat = platformKey(platform);
  const isWin = platform === 'win32';
  // Case-normalised: SHA256 hex is hex whichever case the service prints it
  // in, and rejecting uppercase would blame the build ("no build for this
  // kind") for what is really a formatting difference.
  const want = String((manifest && manifest.platforms && manifest.platforms[plat]
    && manifest.platforms[plat].checksum) || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(want)) {
    throw new Error(`the download service has no build for this kind of computer (${plat})`);
  }

  const dir = path.join(store.ROOT, 'downloads');
  fs.mkdirSync(dir, { recursive: true });
  /* ⚠️ The `.exe` on win32 is load-bearing, not cosmetic: Windows CreateProcess/
     execFile will not run an extensionless file, so the installer step (and the
     vendor's own install.ps1) name it `...-win32-${arch}.exe`. On darwin the binary
     has no extension. The dir-sweep and reuse-if-verified below key on
     path.basename(dest)/`claude-` and so handle either name unchanged. */
  const dest = path.join(dir, `claude-${version}-${plat}${isWin ? '.exe' : ''}`);
  const part = `${dest}.part`;
  // #3229: DO NOT discard a same-version partial here any more -- a `.part` (and
  // its `.part.<i>` segments) is exactly what the resumable path continues from.
  // The sweep below still removes every OTHER version's leftovers; the
  // single-stream fallback discards the partial itself when it cannot resume,
  // and the final sha gate discards a corrupt resume so the next attempt is clean.
  /**
   * ⚠️ And every OTHER version's leftovers. A server death between a
   * download's rename and its install strands a verified binary that only a
   * same-version retry or a cancel would clean -- a version bump before the
   * retry stranded ~281MB permanently. Every fresh download owns the dir.
   */
  const keepDuringSweep = new Set([path.basename(dest), path.basename(part)]);
  const partSegPrefix = path.basename(part) + '.';   // `.part.<i>` segment files
  try {
    for (const f of fs.readdirSync(dir)) {
      if (keepDuringSweep.has(f) || f.startsWith(partSegPrefix)) continue;
      if (f.startsWith('claude-') || f.endsWith('.part')) {
        fs.unlinkSync(path.join(dir, f));
      }
    }
  } catch { /* nothing stale to clean */ }

  /**
   * #875: reuse a verified binary already on disk for this version instead of
   * re-downloading it. The dir sweep above keeps only this version's `dest`, so
   * a binary left by a prior attempt whose install failed is exactly what lands
   * here. Hash-verify it first: a partial or tampered file falls through to a
   * fresh download rather than being installed. Report it as instantly complete
   * so the progress bar finishes rather than hanging on a skipped fetch.
   */
  try {
    if (fs.existsSync(dest) && sha256File(dest) === want) {
      if (typeof onProgress === 'function') {
        const n = fs.statSync(dest).size;
        try { onProgress(n, n); } catch { /* progress is best-effort */ }
      }
      return { path: dest, version };
    }
  } catch { /* any read/hash trouble: fall through to a fresh download */ }

  const url = `${base}/${version}/${plat}/${isWin ? 'claude.exe' : 'claude'}`;
  // #3229: fetchFile self-selects on the response headers. A service that
  // advertises byte ranges (downloads.claude.ai / GCS) downloads RESUMABLE +
  // PARALLEL, continuing any `.part.<i>` segments an interrupted attempt left;
  // a service that ignores ranges (and every test stub) streams once from the
  // start, exactly as before -- its createWriteStream(part) truncates any stale
  // partial. Both assemble into `part`, and the sha below is the single
  // correctness gate for either.
  try {
    await fetchFile(url, part, onProgress, undefined, track);
  } catch (err) {
    // #3229: a service (or an intermediary proxy) can advertise accept-ranges on
    // the plain GET and then ignore the Range on a segment (a non-206). Rather
    // than fail permanently -- which pre-#3229 single-stream downloads did not --
    // discard the partial and its segments and retry as ONE stream from the
    // start. Only this specific range-not-honoured error falls back; a genuine
    // network failure still propagates so installClaudeCode's retry/resume owns it.
    if (err && err.noRanges === true) {
      try { fs.unlinkSync(part); } catch { /* no partial to discard */ }
      cleanupSegments(part);
      await fetchFile(url, part, onProgress, undefined, track, true);
    } else {
      throw err;
    }
  }
  activeRequest = null;
  if (sha256File(part) !== want) {
    // A resumed or parallel-assembled file that does not verify is discarded
    // WHOLE -- with its segments -- so the next attempt restarts clean rather
    // than resuming a corrupt tail.
    try { fs.unlinkSync(part); } catch { /* already gone */ }
    cleanupSegments(part);
    throw new Error('the downloaded file did not match its checksum, so it was not kept');
  }
  // chmod is a POSIX no-op on Windows (an .exe is runnable by extension); guard it
  // off there so the code says what it means. On darwin and Linux the launcher must be +x.
  if (!isWin) fs.chmodSync(part, 0o755);
  fs.renameSync(part, dest);
  cleanupSegments(part);   // #3229: the assembled binary is placed; drop segments
  return { path: dest, version };
}

/* ── the sign-in driver ──────────────────────────────────────────────────── */

/**
 * What screen is the terminal showing? Pure text in, one verdict out, so the
 * whole recogniser set is testable against captured pane text.
 *
 * ⚠️ ORDER MATTERS AND IS DELIBERATE. The pane ACCUMULATES: by the time the
 * paste prompt is up, the login-method text has scrolled but "Opening browser"
 * and the URL may share the screen with it. Later screens are checked first,
 * so the verdict is the furthest state the terminal has reached, not the first
 * sentence that ever matched.
 */
function classifyPane(text) {
  const t = String(text || '');
  // The REPL outranks everything, including "Login successful": it IS the
  // furthest state, and when both share a mid-clear capture, classifying as
  // repl routes the unreadable-subscription case to its fast honest exit
  // (8s) instead of the 60s catch-up wait.
  if (/\? for shortcuts/.test(t)) return { kind: 'repl' };
  if (/Login successful|Logged in as/i.test(t)) return { kind: 'login-done' };
  if (/Paste code here/i.test(t)) {
    const url = usableOauthUrl(t);
    return { kind: 'awaiting-code', url };
  }
  if (/Opening browser to sign in|Use the url below to sign in/i.test(t)) {
    return { kind: 'browser-open', url: usableOauthUrl(t) };
  }
  // press-enter outranks the choosing screens: it is the later state when
  // both share an accumulated pane, and its arm runs the subscription check
  // the choosing arms deliberately skip.
  if (/Press Enter to continue/i.test(t)) return { kind: 'press-enter' };
  if (/Select login method/i.test(t)) return { kind: 'login-method' };
  if (/Choose the text style/i.test(t)) return { kind: 'theme' };
  if (!t.trim()) return { kind: 'blank' };
  return { kind: 'unknown', tail: tailOf(t) };
}

/**
 * The pane wraps long lines even with `-J` when the URL exceeds the pane
 * width, so the URL is reassembled from the line that starts it plus any
 * continuation lines that look like more URL and not like prose.
 */
function extractOauthUrl(text) {
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/https:\/\/\S*oauth\S*/i);
    if (!m) continue;
    let url = m[0];
    for (let j = i + 1; j < lines.length; j++) {
      const cont = lines[j].trim();
      if (/^[A-Za-z0-9%&=_.~+#?/-]+$/.test(cont) && cont.length > 0 && !/^Paste/i.test(cont)) {
        url += cont;
      } else break;
    }
    return url;
  }
  return null;
}

/**
 * The OAuth URL on screen, unless redaction has been through it. The Windows sign-in
 * host redacts anything matching a code it sent, and a person who pastes a wrong
 * thing that happens to equal part of the URL (its `state`) gets that part of the URL
 * redacted on the next screen. A redacted URL is not a link anybody can open, so it
 * counts as no URL, and every writer keeps the good one it already stored (`mem.url`).
 */
function usableOauthUrl(text) {
  const url = extractOauthUrl(text);
  return url && !url.includes(require('./win32signin').REDACTION_MARKER) ? url : null;
}

function tailOf(text) {
  const lines = String(text || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  return lines.slice(-12).join('\n');
}

/* The sign-in's own tmux server (kosmos#9604), as the Antigravity and Muse sign-ins have theirs. The board runs
   as launchd Interactive, and a process keeps its launchd class however far it detaches: measured, a tmux-style
   double-forked child of an Interactive job ran at priority 31, its Standard twin at 20. So a tmux server the
   board starts must never be the one the agents' sessions join, or their builds would run Interactive too.
   A named socket (-L, in tmux's own private folder), named after the home as tmuxsignin.homeSocket names the other
   sign-ins' sockets. AGENT_WORKFORCE_CONNECT_SIGNIN_SOCKET overrides the name; nothing sets it today. */
function signinSocket() {
  return require('./tmuxsignin').homeSocket('kosmos-signin-', 'AGENT_WORKFORCE_CONNECT_SIGNIN_SOCKET');
}

/* tmux, through the seam, on the sign-in's own server */
async function tmux(args, opts) {
  return run(tmuxBinPath(), args, { ...opts, tmuxSocket: signinSocket() });
}

/* ── the sign-in host seam ───────────────────────────────────────────────── */

/**
 * WHERE THE SIGN-IN PROGRAM RUNS, as the five things the driver asks of it:
 *
 *   open({ claudeBin, launchDir, needsLogin, noOpener }) -> { ok, stdout, stderr, because? }
 *     (noOpener, kosmos#8728/#8741: a remote-started sign-in. The tmux host gives claude an opener that does
 *     nothing; the Windows host skips opening the page itself)
 *   capture()                                  -> { ok, stdout, stderr }
 *   sendCode(code)                             -> { ok, stderr }
 *   sendEnter()                                -> { ok, stderr }
 *   kill()                                     -> nothing
 *
 * Everything else (phases, classifyPane, the success rules, the capture-failure
 * rescue) stays in the driver and is the same on every platform.
 *
 * 🔑 THE MAC HOST IS THE TMUX CALLS THIS DRIVER ALWAYS MADE, MOVED AND NOT CHANGED:
 * the same argv, through the same `run()` seam, in the same order. `because` is
 * optional and the tmux host never sets it, so the Mac's failure sentence is the
 * one it always was.
 */
/* The pieces of every code typed into this sign-in's pane, longest first, so stuckTail can clean them out of the lines
   kept for the board. In memory only; emptied when a sign-in window is opened. */
let tmuxSentPieces = [];
/* The last lines of a sign-in kept for the board, on every platform: cleaned by the function the Windows host cleans
   its own screen with (Anthropic credentials, and each piece of a code typed here), so the two cannot drift. Used
   where the lines are stored and again where they are answered. */
function stuckTail(tail) {
  return typeof tail === 'string' && tail ? require('./win32signin').cleanCaptured(tail, tmuxSentPieces) : null;
}
/* One line in the board's log for a stuck sign-in (#11159): typed codes and credentials cleaned out as the tail is, and
   a web address's query (a sign-in link carries its state there) and its user and password (a proxy's), a bearer token
   and any e-mail address too. Control characters go, so a progress bar cannot rewrite the line. */
function logStuck(because, tech) {
  try {
    /* Bounded first: the address pattern is slow on one very long unbroken run (6 s at 100,000 characters). The line the
       cut went through is dropped whole (on one long line, two words), so neither half a key nor a token without the
       word before it that marks it can slip past the cleaning. */
    let raw = String(tech);
    if (raw.length > 4000) raw = raw.slice(-4000).replace(/^.*\n|^\S*\s+(?:\S+\s+)?|^\S*$/, '').trim() || 'one very long line, left out';
    // eslint-disable-next-line no-control-regex
    raw = raw.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ');
    const line = stuckTail(raw).replace(/:\/\/[^/\s@]+@/g, '://[cut]@').replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [cut]')
      .replace(/\b(state|code|token|access_token|refresh_token|id_token|code_challenge|code_verifier|client_secret|password)=[^\s&]+/gi, '$1=[cut]').replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1?[cut]').replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
      .replace(/\s*\n\s*/g, ' / ');
    console.error('claude sign-in: stuck: ' + because + ' | ' + line);
  } catch { /* nothing to log to */ }
}
/* What a program that failed said, for the log: its last lines, and how it ended. A missing program or a timeout says
   nothing itself, so the code, the signal and "timed out" are the only trace. Never error.message: node repeats the
   whole command line there, a typed code included. */
function techOf(res) {
  const e = (res && res.error) || {};
  const how = [e.code !== undefined && e.code !== null ? 'code ' + e.code : '', e.killed ? 'timed out or stopped' : '', e.signal ? 'signal ' + e.signal : ''].filter(Boolean).join(', ');
  return [tailOf(`${(res && res.stdout) || ''}\n${(res && res.stderr) || ''}`), how ? '(' + how + ')' : ''].filter(Boolean).join('\n') || 'it said nothing';
}
/* What went wrong with a download and what to do, for the person. It goes in the sentence both sign-in screens show:
   Settings draws nothing else. A system error is told apart by its code. Our own errors carry no code and are already
   sentences, so they are shown, with "Try again" unless the sentence says what to do or trying again cannot help. */
function downloadErrorWords(err) {
  const code = err && typeof err.code === 'string' ? err.code : null;
  if (code === null) {
    if (!err || err.name !== 'Error') return 'Try again';   // a fault in our own code (a TypeError), not a sentence
    const own = String((err && err.message) || err).replace(/\.$/, '');
    const settled = /has no (?:published )?(?:Claude Code )?build|so Claude was not downloaded/.test(own);
    return own.charAt(0).toUpperCase() + own.slice(1) + (settled ? '' : '. Try again in a few minutes');
  }
  if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'EPIPE'].includes(code)) {
    return 'Check that this computer is online, then try again';
  }
  if (code === 'ENOSPC' || code === 'EDQUOT') return NO_SPACE_WORDS;
  if (['EACCES', 'EPERM', 'EROFS'].includes(code)) return 'This computer did not let Kosmos save the file. Try again, and if it keeps happening, check that you can save files in your home folder';
  if (/CERT|SIGNATURE|^ERR_TLS/.test(code)) return 'This network did not let Kosmos check the download was safe. Try again on another network';
  return 'Try again';
}
const NO_SPACE_WORDS = 'This computer is out of space. Free some up, then try again';
const tmuxSigninHost = {
  async open(launch) {
    tmuxSentPieces = [];
    return tmux(['new-session', '-d', '-s', SESSION, '-x', '220', '-y', '50', ...tmuxLaunchCommand(launch)]);
  },
  async capture() {
    // Answered as it is: the driver reads the link out of this text across wrapped lines, and a replacement in the
    // middle of it would cut the link short. What is KEPT of it for the board is cleaned in stuckTail.
    return tmux(['capture-pane', '-p', '-J', '-t', PANE_TARGET]);
  },
  async sendCode(code) {
    // ⚠️ `--` ends option parsing: the allowed charset includes `-`, and a
    // code starting with one would otherwise be read by tmux as flags.
    // Remembered BEFORE it is typed, so a screen read racing the keys is cleaned too.
    for (const piece of require('./win32signin').sentFragmentsOf(code)) if (!tmuxSentPieces.includes(piece)) tmuxSentPieces.push(piece);
    tmuxSentPieces.sort((a, b) => b.length - a.length);
    const typed = await tmux(['send-keys', '-t', PANE_TARGET, '-l', '--', code]);
    const entered = typed.ok ? await tmux(['send-keys', '-t', PANE_TARGET, 'Enter']) : typed;
    return { ok: Boolean(typed.ok && entered.ok), stderr: `${typed.stderr || ''}\n${entered.stderr || ''}`, error: entered.error };
  },
  async sendEnter() {
    return tmux(['send-keys', '-t', PANE_TARGET, 'Enter']);
  },
  async kill() {
    await tmux(['kill-session', '-t', TARGET]);
  },
};

/**
 * 🛑 THE WINDOWS SIGN-IN HOST IS ON (#3288), AND ONLY A COMMIT SWITCHES IT.
 *
 * `engine/win32signin.js` runs `claude auth login --claudeai` over pipes. Its
 * contract was first read out of the `claude.exe` 2.1.270 binary; the live check L-1
 * (slice 3 of `kosmos-scripts/win32-claude-signin-design.md`) then ran it on Windows 11
 * with `claude.exe` 2.1.277 against a sandbox CLAUDE_CONFIG_DIR, through this host,
 * started both from a shell and from a task shaped like the board's logon task
 * (`conhost --headless`, interactive logon): the browser opened, the callback listened
 * on 127.0.0.1 only (no firewall prompt, and Edge's `localhost` reaches it), a sign-in
 * finished both through the localhost callback and through a pasted code, and this
 * driver took one to CONNECTED from that task with no test seams. Its texts are the
 * fixtures in engine/connect.win32signin.test.js. Kosmos opens the sign-in page itself
 * and gives claude an opener that opens nothing (see win32signin.js; since kosmos#9481 it hands the link to Kosmos): claude's opener
 * showed nothing from that task when the browser had no window open, and a browser it
 * did start would have been killed with it.
 *
 * ⚠️ A CODE CONSTANT, NOT AN ENVIRONMENT VARIABLE. Anything running as this user,
 * an agent session included, can set an environment variable; switching this takes
 * a reviewed commit. Setting it back to `false` is the kill switch: a Windows sign-in
 * then goes stuck with WINDOWS_SIGNIN_UNAVAILABLE_BECAUSE and the card's PowerShell
 * line, which the test suite keeps covered by forcing the host off.
 */
const WINDOWS_SIGNIN_HOST_ENABLED = true;

/** What a Windows sign-in says while the host above is switched off. */
const WINDOWS_SIGNIN_UNAVAILABLE_BECAUSE = 'Kosmos cannot run the Claude sign-in on Windows yet';

/* Test seams, the setRunner shape. A suite runs in its own process, so it pins these
   once for the whole file; resetForTests leaves them alone and forgets only the host
   instance (and the program it started). */
let signinPlatformForTests = null;
let windowsSigninHostOverrideForTests = null;
let windowsSigninHost = null;

/** Tests only: choose the host as if on `platform` (null means process.platform). */
function setSigninPlatformForTests(platform) {
  signinPlatformForTests = platform || null;
}

/**
 * Tests only: force the Windows host on (true) or off (false), or follow
 * WINDOWS_SIGNIN_HOST_ENABLED (null). Off keeps the kill-switch path tested now that
 * the constant ships on.
 * ⚠️ REFUSED OUTSIDE A `node --test` PROCESS, so the constant stays the only way a
 * running board's host is chosen.
 */
function setWindowsSigninHostForTests(on) {
  if (on !== null && on !== undefined && !require('./live-execution').inTestProcess()) {
    throw new Error('refusing to switch the Windows sign-in host outside a test: WINDOWS_SIGNIN_HOST_ENABLED is the only production switch');
  }
  windowsSigninHostOverrideForTests = on === null || on === undefined ? null : Boolean(on);
}

/** The platform the sign-in runs for: the test pin, or this process. */
function signinPlatform() {
  return signinPlatformForTests || process.platform;
}

/** The host for this platform, or null when there is none to run the sign-in with. */
function signinHost() {
  if (signinPlatform() !== 'win32') return tmuxSigninHost;
  const on = windowsSigninHostOverrideForTests === null ? WINDOWS_SIGNIN_HOST_ENABLED : windowsSigninHostOverrideForTests;
  if (!on) return null;
  if (!windowsSigninHost) windowsSigninHost = require('./win32signin').createSigninHost();
  return windowsSigninHost;
}

/* A flow tears down the host it launched with; with no flow, the platform's host.
   No host means nothing was ever started, so there is nothing to kill. */
async function killSession(owner) {
  const host = (owner && owner.signinHost) || signinHost();
  if (host) await host.kill();
}

/**
 * The in-process driver. One at a time; `start` while one is alive reports
 * the live state rather than starting a second.
 */
let driver = null;   // { timer, pendingCode, lastActed, unknownTicks, ... }
let TICK_MS = 700;
let UNKNOWN_GRACE_MS = 10000;
/**
 * ⚠️ #727 item 4: the paste prompt and the browser-wait screen legitimately
 * sit unchanged for as long as a person dawdles -- but an abandoned browser
 * leg (Josh, 2026-08-24: switched Claude account inside the OAuth tab,
 * landed on claude.ai, "I've refreshed several times but I can't get out of
 * this") shows the exact same pane text a genuinely slow person also shows.
 * Only elapsed time can tell them apart. Shares `DEAD_BOUND_MS` (see
 * `FRESH_BOUND_MS` above) -- already this codebase's definition of "dead"
 * for a parked flow -- instead of a second, coincidentally-equal number.
 */
let ABANDONED_SIGNIN_MS = DEAD_BOUND_MS;
function setTickInterval(ms) { TICK_MS = ms; }
function setUnknownGrace(ms) { UNKNOWN_GRACE_MS = ms; }
function setAbandonedSigninMs(ms) { ABANDONED_SIGNIN_MS = ms || DEAD_BOUND_MS; }

/**
 * ⚠️ Codes are typed into a terminal by us on the user's behalf, so they are
 * validated like the untrusted input they are: one token, no whitespace, no
 * control characters. `send-keys -l` sends the text literally (no key-name
 * interpretation), and the charset check is belt on top of that brace.
 */
function validCode(code) {
  return typeof code === 'string' && /^[A-Za-z0-9#_.~/+=-]{6,512}$/.test(code);
}

async function start(opts) {
  const configDir = opts && typeof opts.configDir === 'string' && opts.configDir ? opts.configDir : null;
  /* #1937: an EXPLICIT re-auth ("Sign in again" on a specific account) means the
     person is deliberately repairing a login the file may still call good. The
     CONNECTED short-circuit below runs `checkLive`, which reports that a login
     EXISTS, never that it WORKS (#874/#1916) -- so on a dead-but-present
     credential it would refuse to re-auth the very account the button targets.
     This flag skips that one early exit; every other guard on the flow (install
     confirm, binary probe, the launch itself) is unchanged, and a non-reauth
     start still refuses exactly what it refused before. */
  /* kosmos#10943 review 4: the default account was removed (and a Claude session may have written it back, now or
     during the flow). A press of Connect there asks for a FRESH sign-in, possibly to another account, so it runs as a re-auth: the
     already-signed-in shortcut is skipped (it would restore the removed account with no sign-in at all), and the flow
     finishes only on a login it saw complete, never on the old credential that is still live (the #1922 guard). */
  let removedHere = null;
  try {
    const acc = require('./accounts');
    const cd = opts && opts.configDir;
    /* Review 7: the record, not only a written-back sign-in. With the folder empty a Claude session can still write the
       removed account back mid-flow, and a non-re-auth flow would then finish on that file with no login seen. */
    removedHere = (!cd || acc.isDefaultDir(cd) === true) ? acc.removedDefault() : null;
  } catch { removedHere = null; }
  const reauth = !!removedHere || (opts != null && opts.reauth === true);   // not opening with '(': #1592's audit names enclosing functions by `name = (`
  /* kosmos#8728: a sign-in started from a remote session (Kosmos+) must not open a browser on THIS computer's screen,
     where nobody is looking and where a press of Authorize would sign in whichever claude.ai account that browser
     holds (claude's self-opened link carries a localhost callback). The person uses the link the page shows and pastes
     the code. Measured on 11-19 with Claude Code 2.1.328 on macOS, for both launches this file makes (`auth login
     --claudeai` and a bare first-run claude): claude calls the program named in BROWSER, and `open` only when BROWSER
     is unset; with an opener that exits 0 it still prints the link and reaches "Paste code here if prompted". */
  /* kosmos#8741: every host. The Windows host opens the sign-in page ITSELF (win32signin.js, openSigninPageOnce,
     with a localhost callback); given launch.noOpener it skips that, and claude's own opener there is the no-op,
     so nothing opens. The link the page shows is the one claude printed, the manual one, which shows a code
     the person pastes back (sendCode). Measured on the Windows box 11-19 with a real `auth login`. */
  const remoteStarted = opts != null && opts.remoteStarted === true;
  /* A relative path here is a caller bug, and quietly resolving it against
     an unknowable cwd would sign somebody in to a directory nobody can
     name. Loud, before any state moves. */
  if (configDir && !path.isAbsolute(configDir)) {
    throw new Error('configDir must be an absolute path');
  }
  if (driver) return state();

  /**
   * ⚠️ THE SAME FOREIGN-FLOW REFUSAL AS `cancel()`, because start is a write
   * path too: without it, a start POSTed to the non-owning server clobbered
   * the owner's live record with IDLE and then killed the shared-named
   * session out from under the owning flow. All three of state/cancel/start
   * now agree about whose flow it is, through one helper.
   */
  const disk = readPersisted();
  if (foreignLiveFlow(disk)) return publicView(disk);
  /* Adopted only after the foreign guard: a refused start must not
     re-label a record that belongs to a flow somebody else is living. */
  flowDir = configDir;
  // (Residual, accepted like cancel's: this is check-then-act, so two
  // servers starting in the SAME instant both pass and one flow's session
  // kill costs the other an honest "the sign-in window closed" -- a failure
  // that names itself, never corruption.)

  /**
   * ⚠️ No "already connected" memo here: the subscription check below IS the
   * guard, and it reads reality. A memoed CONNECTED would refuse to reconnect
   * somebody whose connection broke after the first success -- a long-lived
   * server remembering a state the machine has left.
   */
  writeState({ phase: PHASE.IDLE, startedOnce: true });

  /**
   * Already connected? Then the click's whole job is telling them so. This is
   * also what makes `start` safely idempotent across interruptions: every
   * resume walks the same checks and skips what is already true.
   */
  /* The flow's OWN account decides, never the global one: with the main
     account connected and a fresh directory requested, an unscoped check
     would early-exit every add-another-account attempt as already done. */
  const sub = subscription.check(configDir ? { configDir } : undefined);
  /* #2645: set true when the local file claims CONNECTED but the LIVE check says NONE
     (a credential that is PRESENT but DEAD -- an expired/invalid session, however it got
     that way). The launch below must then run a real login rather than a bare `claude`,
     which drops into the "Not logged in" REPL against a dead credential and never opens
     the browser (the #1937 hazard, previously fixed only for an explicit reauth). Carried
     into `owner.needsLogin` so the launch + completion take the reauth-style path. */
  let deadCredential = false;
  if (sub.state === subscription.STATE.CONNECTED && !reauth) {
    /**
     * 🛑 THE FILE SAYING CONNECTED IS NOT ENOUGH TO REFUSE TO CONNECT (#1560).
     * `check()` reads `oauthAccount.organizationType` out of a local file and
     * returns CONNECTED whenever it names a paid plan. A LOGGED-OUT person
     * still has that field, so this early exit told them they were already
     * connected and never ran the flow -- while every screen that asks the
     * world disagreed. There is no way out of that from the UI: the one button
     * that would fix it is the one this branch declines to honour.
     *
     * ⚠️ THIS IS #874 ONE FILE OVER, AND THAT IS THE PART WORTH NOTICING.
     * `firstrun.state()`'s `checkLive()` call already made exactly this swap, for
     * exactly this reason, and wrote down why. (Named rather than line-numbered: this
     * read `engine/firstrun.js:140` until #1556 inserted lines above that call, after
     * which the number silently pointed at an unrelated comment.) `engine/accounts.js` already called the live
     * check. Connect was the remaining path still trusting the file alone, so
     * the product had two answers and the louder one was the unverified one.
     *
     * 📌 COST, WEIGHED RATHER THAN WAVED PAST. This adds one `claude auth
     * status` and ONLY on the arm where the file already claims connected --
     * the branch that is about to skip all the work anyway. A logged-out or
     * never-connected person pays nothing, because `check()` short-circuits
     * first. It is deliberately NOT applied to the three in-flow call sites:
     * those run on a 700ms tick (`TICK_MS`), where a per-tick subprocess would
     * be pathological, and they answer "did the login just land" rather than
     * "may I refuse to start", which is the question that locks somebody out.
     */
    /**
     * 🛑 SIGNED IN IS NOT THE SAME AS READY, AND THIS BRANCH USED TO CONFLATE
     * THEM (#1580). The CONNECTED short-circuit below returns five lines before
     * `haveBinary` is computed, so a machine with valid auth and NO Claude Code
     * binary was told it was connected and never offered the install. Plausible
     * after a machine migration or a partial uninstall, and it fails in the
     * reassuring direction: nothing to click, no error, and the failure surfaces
     * later as an agent that will not start, by which time this screen has
     * already said everything is fine.
     *
     * ⚠️ THE CHEAP HALF ONLY, DELIBERATELY. `haveBinary` below refines this with
     * an AWAITED `--version` probe carrying a 15 second timeout, and putting
     * that in front of the fast path would make every already-connected start()
     * pay for it. A SYNCHRONOUS presence check is what the fast path needs, and
     * `resolveBin().present` is exactly that.
     * ⚠️ THIS SAID "`accessSync` is synchronous and answers the question this
     * branch actually needs". IT DOES NOT ANSWER IT: the raw execute-permission
     * check succeeds on a DIRECTORY, which the refutation block further down spells
     * out in full (and this sentence deliberately avoids spelling the call, because
     * the #1592 sweep pins every line that does, and it caught this edit). The
     * branch rewrote this same phrasing at three other sites and left this one
     * standing, above its own refutation. (Named by position, not distance: a sibling file records a draft that said "thirty lines below" when the real distance had become 180.)
     *
     * 🛑 A BINARY THAT EXISTS AND DOES NOT RUN STILL REPORTS CONNECTED HERE, AND
     * NOTHING CORRECTS IT. This branch's verdict is TERMINAL: `start()` returns
     * before the `--version` probe, so that probe never sees this arm. An
     * earlier version of this comment claimed the probe corrected it, which was
     * false and is deleted rather than annotated, because a wrong sentence left
     * above its own retraction is read first.
     *
     * ⇒ `resolveBin().present` narrows it to what is checkable synchronously: a
     * regular file this process can execute. A file that runs and misbehaves is
     * out of reach here and is not this card's subject.
     */
    /**
     * 🛑 `resolveBin().present`, NOT A BARE accessSync, AND THE DIFFERENCE IS A
     * DIRECTORY. `fs.accessSync(path, X_OK)` SUCCEEDS ON A DIRECTORY, so a
     * folder sitting at the binary path passed the first version of this check
     * and this branch reported CONNECTED. That is precisely the machine this
     * card is about: nothing on it can run an agent.
     *
     * ⚠️ AND THE FIRST VERSION OF THIS BRANCH CLAIMED A FALLBACK THAT DOES NOT
     * EXIST, saying a broken binary "is corrected by the probe further down".
     * It is not: `start()` returns before `runFlow`'s `--version` probe is ever
     * reached, so this verdict is terminal. A wrong rationale reads as checked.
     *
     * ✅ `runners.isRunnable` already asks the right question, adding
     * `statSync().isFile()` for exactly this reason.
     *
     * 📌 NAMED, NOT LINE-NUMBERED, AND THAT IS DELIBERATE. An earlier version of
     * this block cited five line numbers; a later commit in the same branch
     * moved four of them and DELETED one outright, so the comment pointed a
     * reader at an unfixed weak site exactly where the fix had already landed.
     * This file records the identical hazard elsewhere ("this read
     * engine/firstrun.js:140 until #1556 inserted lines above that call").
     *
     * There are NO bare-`accessSync` sites left in this file. `willInstall`'s
     * presence check and `canRunClaude` were the last two, and both now ask
     * `resolveBin('claude').present`, which computes `present` WITH
     * `runners.isRunnable` and so answers false for a directory. Stated
     * transitively because that is what the code does; saying they "ask
     * isRunnable" is the conflation `firstrun.js` corrects at length.
     *
     * ⚠️ THIS PARAGRAPH USED TO NAME THOSE TWO AS STILL WEAK, AND IT WAS LEFT
     * STANDING BY THE COMMIT THAT FIXED THEM. That is precisely the hazard the
     * paragraph above warns about, committed two paragraphs below the warning.
     *
     * ✅ THE CURRENT TRUTH, FIRST, BECAUSE IT IS THE ONLY PART NEEDED TO WORK HERE:
     * since #1595 `publicView` carries `canRunClaude` in its returned object, and
     * `engine.publicview-canrun-1595.test.js` on main pins it. The field IS served,
     * so repointing `becomeStuck` is a LIVE user-visible change: a directory at the
     * bin path now correctly hides the "open Terminal, type claude" hatch instead
     * of offering it.
     *
     * ------------------------------------------------------------------
     * 📌 HISTORY MOVED, NOT TRIMMED. Three superseded readings of this paragraph,
     * each wrong in a different and instructive direction, were moved to the #1592
     * plan and the PR that carried it. Two independent reviewers flagged 25 lines of
     * non-operative archaeology in a hot path; the rule this branch wrote for itself
     * is MOVE, THEN TRIM, NEVER TRIM FIRST, so it was moved.
     * ⚠️ POINTING AT THE CARD, NOT AT A FILENAME. This cited
     * `.claude/plans/runnable-dir-1592-20260830.md` directly, and a plan file is a
     * branch artifact with a DATE in its name. ⚠️ THE REASON FIRST GIVEN HERE WAS
     * FALSE: it said such a file "can be pruned or renamed". MEASURED, `.claude/plans`
     * is TRACKED on main, so it is a durable home. (No file count here on purpose: the
     * first version said "587 committed plan files" and it was 593 within the hour. A count
     * in shipped source ages; the property does not.)
     * The conclusion stands on a different footing: a card is where the DISCUSSION is,
     * and a plan file can still be RENAMED even though it is never pruned, after which
     * shipped source would then point at nothing with no signal to the reader.
     * A card number survives both.
     */

    const binaryOnDisk = require('./runners').resolveBin('claude').present;

    /* With nothing on disk to run we fall through regardless, so do not spawn
       `claude auth status` against a path that does not exist. */
    const live = binaryOnDisk
      ? await subscription.checkLive(configDir ? { configDir } : undefined)
      : { state: subscription.STATE.UNKNOWN };
    /* 📌 #1922 CONSIDERED AND REJECTED BYPASSING THIS GATE FOR AN EXPLICIT
       RE-AUTH. Kept short deliberately, per the MOVE-THEN-TRIM rule this file
       states above: the retraction history lives on #1922 and #1937, not here.

       `checkLive` reports that a login EXISTS, never that it WORKS (#874), so a
       person repairing a dead credential is refused by a check that cannot see
       it is dead. Opening the gate looks like the fix. It is not, on its own:
       `launchSignin` launches a bare `claude` with no login argument, and the
       repl arm re-reads the same config that already said CONNECTED, so the
       press ends where it started. That is #1937, and the gate and the launch
       have to change together.

       🔑 THE PREMISE THIS TURNS ON IS NOW MEASURED, AND IT CAME BACK THE WAY
       THAT KEEPS THE GATE SHUT. A cold bare `claude` against an already-dead
       credential DROPS INTO THE REPL ("Not logged in - Run /login"): no
       auto-prompt, no walkable chooser, so the pane does not classify as
       login-method and the driver has nothing to walk. Measured cold on a
       fabricated account, #1937. (Consistent with the RUNNING-session case:
       AUTH_FRIENDLY_MESSAGE in `engine/status.js` (#1884). It is NOT exported,
       so the NAME greps to zero in the test; the strings are pinned
       behaviourally: `grep -n 'the evidence must name the remedy' engine/status.test.js`.)

       ⇒ **Opening this gate alone buys NOTHING** -- the tick re-reads the
       still-CONNECTED file and finishes connected. The gate and the launch have
       to change together, which is #1937, and `/login` from that REPL does yield
       the chooser and the browser-open OAuth this driver already walks. */
    if (!binaryOnDisk || live.state === subscription.STATE.NONE) {
      // #2645: a PRESENT-but-DEAD credential (the file claimed CONNECTED but the live
      // check says NONE) needs a REAL login -- a bare `claude` drops into the REPL against
      // it and never opens the browser. Carried to the launch + completion via
      // owner.needsLogin. (A missing binary alone -- live UNKNOWN -- is not this case.)
      if (live.state === subscription.STATE.NONE) deadCredential = true;
      /**
       * ⚠️ TWO REASONS REACH HERE NOW, AND NEITHER IS AN ERROR TO SHOW SOMEBODY.
       * Either there is nothing on disk to run (#1580) or the file and the world
       * disagree about the sign-in (#1560). In both cases the honest response is
       * to run the flow the person asked for, which installs what is missing and
       * signs in if that is what is missing.
       *
       * ⚠️ FALL THROUGH ON DISAGREEMENT, DO NOT REPORT A FAILURE. The file and
       * the world disagreeing is not an error to show somebody: it is the
       * ordinary state of a person whose session expired, and the correct
       * response is to run the sign-in they asked for. Everything below this
       * block is that flow.
       *
       * 🛑 `NONE`, NOT `!== CONNECTED`, AND THE DIFFERENCE IS A THIRD STATE.
       * `checkLive` answers UNKNOWN when it cannot reach Claude Code at all,
       * which is a statement about our instrument rather than about the person.
       * Treating that as "not signed in" would push a genuinely connected
       * customer into a sign-in flow every time the probe was flaky, which is
       * the same harm this card is about, arriving from the other side. So the
       * old behaviour is kept for UNKNOWN: change what we do only where there
       * is POSITIVE evidence the file is wrong.
       */
    } else {
    /**
     * ⚠️ KILL ANY LEFTOVER SIGN-IN SESSION FIRST. A mid-sign-in server death
     * followed by the person finishing the login in their browser lands
     * exactly here on "Start again" -- and without this kill, "connected" is
     * reported while the dead flow's Claude keeps running as an unvouched
     * card forever, making the interrupted panel's "starting again closes
     * it" a false sentence on this one path. Safe: the name is reserved and
     * the target exact-pinned, and the foreign-flow guard above already
     * established no live flow owns it.
     */
    await killSession();
    /* ⚠️ BOTH HALVES OF THE RACE, mirroring finishConnected: a concurrent
       start may have CLAIMED THE DRIVER during the kill (writeState would
       then stamp this verdict with that flow's dir and clobber its live
       record), or may merely have re-aimed flowDir pre-claim. A claimed
       driver wins outright: this call reports the live flow instead of
       writing anything. The driverless half is answered by re-asserting
       flowDir, because this verdict is about THIS call's account. */
    if (driver) return state();
    flowDir = configDir;
    /* ⚠️ THE PLAN NAME STILL COMES FROM THE FILE, and only on the arm the live
       check just confirmed. `checkLive()` returns `plan: null` on purpose,
       because `claude auth status` says "max" where `check()` says "claude_max"
       and that module declined to assert the two vocabularies map 1:1. Taking
       the live answer alone would downgrade every paying customer's plan name
       to nothing. Same split as firstrun.js: WHETHER you are signed in is a
       claim about the world and is verified; WHICH plan the file names is a
       description, shown only where the world already said yes. */
    return publicView(writeState({ phase: PHASE.CONNECTED, plan: sub.plan, startedOnce: true }));
    }
  }

  /* ONE RESOLUTION FOR THE TWO READS AROUND THE PROBE, per the resolution rule at the
     head of this file.

     🛑 `binaryOnDisk` NEAR THE TOP OF THIS FUNCTION IS DELIBERATELY EXCLUDED AND
     MUST NOT BE FOLDED IN. It is CONDITIONAL, so it is not a value this pair can reuse:
     it is computed only inside
     `if (sub.state === subscription.STATE.CONNECTED)`, so on the common path it is
     never computed at all, and where it IS computed the disk can change before this
     pair reads. Collapsing it would be a real bug, not a tidy-up.

     🛑 THE REASON ORIGINALLY GIVEN HERE WAS FALSE, and it is corrected rather than
     deleted because it was the wrong KIND of argument. It said "two awaits sit
     between it and this pair (`checkLive` and `killSession`)". Verified against
     control flow: `killSession()` lives in a branch that ALWAYS RETURNS (two returns,
     ending `return publicView(...)`), so execution reaching here never passed it; and
     `checkLive` is itself conditional on `binaryOnDisk`. So the count is AT MOST ONE
     and often zero.
     ⭐ It carried "Measured, with a control", which made a TEXTUAL await count read as
     a behavioural measurement. Counting awaits between two lines ignores control flow,
     and that is the same use-versus-mention defect this branch is named for, one level
     up. The conclusion was right and its stated evidence was not.
     ⚠️ Its other half stands: this comment used to say only "ONE RESOLUTION, matching
     willInstall and claudeHatchAvailable", which reads as a file-wide rule and gave the
     next person no signal that the third site is excluded on purpose.

     This read
     `const bin = claudeBinPath()` here and `resolveBin('claude').present` twenty
     lines below, with only comments between them, so the same resolver ran twice
     for one path.
     🛑 THIS IS THE SITE BOTH OF THOSE COMMENTS CALL "the neighbouring site". They
     claimed one resolution and matched a site that still did two, which made the
     claim true of the sites that changed and false of the one they point at. */
  const claudeResolved = require('./runners').resolveBin('claude');
  const bin = claudeResolved.bin;
  /**
   * 🛑 THE SAME RESOLVER AS THE SHORT-CIRCUIT ABOVE, SO THE TWO CANNOT ANSWER
   * DIFFERENTLY. With this left as a bare `accessSync`, a DIRECTORY at the
   * binary path made `binaryOnDisk` false and `haveBinary` TRUE, which is a
   * contradiction inside one function about one path.
   *
   * ⚠️ AND MY FIRST JUSTIFICATION FOR IT MEASURED MY OWN TEST HARNESS. I wrote
   * that the disagreement made `runFlow` skip the install and land on a sign-in
   * "for a machine with nothing to run". In PRODUCTION it does not: spawning a
   * directory returns EACCES (measured; control, spawning /bin/echo, returns 0),
   * so the `--version` probe below already flips `haveBinary` to false. My stub
   * runner answered ok to everything, which is the only reason the harm
   * appeared. That is the same defect this branch was already caught on: a
   * rationale whose measurement is aimed at a case the mechanism cannot reach.
   *
   * ⇒ THE HONEST REASON THIS CHANGE STAYS: consistency, not a live harm. Two
   * checks in one function disagreeing about one path is a trap for the next
   * edit, and the probe that currently rescues it is an implementation detail
   * of a different concern.
   */
  let haveBinary = claudeResolved.present;
  /**
   * ⚠️ EXECUTABLE IS NOT WORKING. A cancel or crash mid-`claude install` can
   * leave a truncated launcher that passes X_OK forever -- and trusting it
   * skipped the re-download, so every Try again dead-ended on the same
   * broken binary, and the offered manual path (Terminal, claude) was the
   * SAME broken binary. One --version probe turns "a file is there" into
   * "the thing runs"; a probe failure re-downloads.
   */
  if (haveBinary) {
    const probe = await run(bin, ['--version'], { timeout: 15000 });
    /* 🛑 A DRY-RUN PROBE SCORES A BINARY IT NEVER INVOKED (#1568/#1571). Under
       AGENT_WORKFORCE_DRY_RUN=1 with no injected runner, run() returns
       { ok: true, dryRun: true } WITHOUT executing, so this would trust a
       launcher that may not run and skip the re-download the comment above
       exists for. The sandbox guard (engine/sandbox.js) NAMES that flag as a
       remedy for a live tmux, so a person testing a board the way the product
       instructs got the harmful answer from a path that looked exercised.
       An injected runner is a deliberate test control and its result IS
       trusted (run() returns runner() before it ever consults DRY_RUN); only
       the un-executed dry-run fake is refused. Mirrors willInstall's guard. */
    if (!probe.ok || probe.dryRun) haveBinary = false;
  }

  /* #1922 (RE-AUTH of a DEAD credential): start()'s deadCredential detection above is gated
     `!reauth` (a reauth must never early-finish as connected, so that whole block is skipped for
     it), which leaves `deadCredential` false for every reauth. But a reauth of a credential that
     is DEAD at flow start is the SAME dead->live proof case as a present-but-dead first-run: if the
     login lands and `claude auth login` then exits and closes the pane before the brief "Login
     successful" screen is captured, the #1922 capture-fail rescue needs `deadCredential` to know a
     later checkLive CONNECTED is a real NEW login and not the OLD credential. Compute it here for
     the reauth path. A reauth of a STILL-LIVE credential leaves this false (checkLive CONNECTED at
     start), so checkLive cannot prove the new login landed vs. reading the old live one (the iter-7
     BLOCKER guard); for that case the pane-death gate uses expiryMoved (#3326) instead, and
     without it (not macOS, or no readable baseline) the case still falls to becomeStuck. This site handles the reauth arm where the
     binary is usable at start; the arm with no usable binary at start (checkLive is UNKNOWN here --
     nothing on disk, or a launcher that later fails the --version probe) is handled AFTER the
     install, by the `!haveBinary && owner.needsLogin` block in runFlow. Between the two, every
     reauth-of-a-dead-credential path WHERE THE LIVE CHECK REACHED A VERDICT sets deadCredential. If
     checkLive returns UNKNOWN at both points (a timeout or non-JSON chatter with the binary present
     the whole time), deadCredential stays false on purpose -- UNKNOWN is not proof of a dead
     credential, so we do not claim a dead->live transition we cannot support; the cost is that such
     a reauth, if its login-done screen is also missed on a pane-death, falls to becomeStuck (a
     recoverable false-stick with an actionable message, never a false success). Before
     the driver claim below, so a concurrent start that claims during this await is caught by the
     `if (driver) return state()` guard (deadCredential is a local, unused until the owner literal). */
  if (reauth && haveBinary) {
    const liveAtStart = await subscription.checkLive(configDir ? { configDir } : undefined);
    if (liveAtStart.state === subscription.STATE.NONE) deadCredential = true;
  }

  /**
   * 🛑 #1574: THE CONFIRM IS DECIDED HERE, IN THE SAME CALL THAT WOULD START THE
   * DOWNLOAD, BECAUSE ANYWHERE ELSE IS A RACE.
   *
   * The screen used to decide from `FR.connect.willInstall`, a snapshot taken at
   * page boot and refreshed only on "Check again". On a board left open whose
   * launcher is removed or broken AFTER boot, that snapshot still says no install
   * is needed, the confirm is skipped, and ~281MB begins unannounced. The
   * server-side TTL does not bound it: it bounds how long the SERVER serves a
   * stale verdict, while the page holds its own copy for as long as it has been
   * sitting there.
   *
   * ⚠️ RE-READING `/api/first-run` BEFORE THE PRESS ONLY NARROWS IT. The same race
   * exists between that read and the download starting. The window closes only
   * when the check and the act are the SAME decision, which is here: `haveBinary`
   * above is a live probe, and the line below is what hands it to `runFlow`.
   *
   * 🛑 FAIL-CLOSED FOR THE CALLER THAT ASKS FOR IT, AND THE DIRECTION IS THE POINT:
   *     we refuse and an install was not needed  -> one needless confirm click
   *     we proceed and an install WAS needed     -> 281MB nobody agreed to
   * Within a run that opted in, an absent or non-true `installConfirmed` REFUSES.
   * Silence is not consent.
   *
   * ⚠️ WHY THIS IS OPT-IN RATHER THAN THE DEFAULT, STATED SO IT CAN BE OVERTURNED.
   * I built the default-refuse version first. It is the stronger contract and it
   * broke ELEVEN tests across four files, every one of them a test that
   * deliberately drives the install path and would have had to declare it. That is
   * churn in files this card does not own, to protect against a caller that does
   * not exist: `/api/connect/start` is the only route that reaches here, and it
   * opts in everywhere except a Kosmos+ Cloud computer (server.js, kosmos#11098
   * item 3: there the person's press of Connect is the agreement), so the browser -
   * the one place a person can be surprised by a download - is covered either way.
   * ⇒ WHAT WOULD CHANGE MY MIND: a SECOND caller that can reach the install path
   * without going through that route. At that point the default should flip and the
   * eleven tests should declare their intent, which is honest work rather than
   * accommodation.
   *
   * 📌 THE ATOMICITY IS THE PART THAT MATTERS AND IT IS NOT OPTIONAL. Whatever the
   * default, the decision happens HERE, in the same call that would start the
   * download, using the live `haveBinary` probe above. A caller that asked the
   * server "will you install?" and then pressed Start has a race between the two;
   * this has none, which is why the fix could not live in the page.
   *
   * 📌 IT REFUSES BEFORE CLAIMING A DRIVER, so a refusal leaves no flow to cancel
   * and the record stays IDLE. The caller re-presses with `installConfirmed: true`
   * and walks the same checks again, which is the idempotence `start` already has.
   */
  if (!haveBinary && opts && opts.requireInstallConfirm === true && opts.installConfirmed !== true) {
    return { ...state(), needsInstallConfirm: true };
  }

  // ⚠️ The probe was an AWAIT between the top guard and the claim below: two
  // rapid starts could both pass the guard and race the same .part path.
  // Re-check before claiming; the second caller adopts the first's flow.
  if (driver) return state();

  /**
   * ⚠️ EVERY ASYNC ARM OF A FLOW CARRIES ITS OWNING DRIVER, and teardown
   * compares IDENTITY, not existence. The defect this closes: work parked on
   * an await belonged to a flow that was cancelled, a fresh `start` installed
   * a NEW driver during the cancel's own awaits, and the stale work's failure
   * then saw "a driver exists" and tore down the healthy new flow. `!driver`
   * cannot distinguish "cancelled" from "replaced"; `driver !== owner` can.
   */
  flowDir = configDir;
  /* #2645: needsLogin -- run a real login (auth login --claudeai) AND require login-success
     evidence -- for an explicit reauth OR a present-but-dead credential. Without it, a
     first-run Connect against a dead credential launches a bare `claude` that wedges in the
     "Not logged in" REPL and never opens the browser (the #1937 hazard, previously fixed only
     for reauth). The launch already scopes CLAUDE_CONFIG_DIR to configDir, so the token lands
     in the account's own dir, where the check reads it. */
  /* #2645: `needsLogin` (reauth OR a present-but-dead credential) is the single signal
     every gate reads; `owner.reauth` itself is no longer read anywhere, so it is not
     stored -- the local `reauth` const still feeds needsLogin here. */
  const owner = { removedDefault: !!removedHere /* kosmos#10943 review 5 */, pendingCode: null, lastActed: null, acted: null, unknownTicks: 0, configDir, deadCredential, needsLogin: reauth || deadCredential, noOpener: remoteStarted };
  driver = owner;

  runFlow(owner, haveBinary).catch((err) => {
    becomeStuck(owner, 'something went wrong that we did not plan for. Try again, and if it keeps happening, restart Kosmos',
      null, String((err && err.message) || err));
  });
  return state();
}

/**
 * Download, verify and install Claude Code. ONE FUNCTION, callable by anybody.
 *
 * 🛑 EXTRACTED VERBATIM FROM `runFlow`, BEHAVIOUR-NEUTRAL BY CONSTRUCTION (#997).
 * The sequence was correct and was not a function: it was woven through the
 * sign-in state machine with ownership checks between every step, throttled
 * progress writes, and `becomeStuck` on each failure. There was nothing a
 * second caller could call.
 *
 * 📌 HISTORY, NOT A CLAIM ABOUT THIS TREE: the motivation recorded on #997 is
 * that a separate runner-install path assembled an equivalent sequence and
 * reintroduced three defects this code had already fixed. Nothing in this repo
 * shows that today (`installClaudeCode` has exactly one caller), so read it as
 * the reason the card exists rather than as something you can go and find.
 *
 * ⚠️ EVERY WOVEN CONCERN IS NOW AN INJECTED HOOK, and the comments below are
 * the originals. They record what each guard is for, and several of them are
 * load-bearing for reasons that are not obvious:
 *   cancelled()            was `driver !== owner`
 *   maySweepDownloads()    was `driver === owner || driver === null`, and the
 *                          `null` arm is load-bearing (#458) -- see the comment
 *                          at the sweep. A caller that collapses these two into
 *                          one predicate reintroduces that bug.
 *   wantsProgress()        was `mem.phase === PHASE.DOWNLOADING`, the guard on
 *                          the progress callback.
 *   onPhase / onProgress   were writeState calls; the 250ms throttle moved to
 *                          the caller because it is about the STATE FILE, not
 *                          about installing.
 *
 * 📌 The per-flow request handle is NOT a hook. It is internal (`myReq`/`track`
 * below) and deliberately so: making it module-global again reintroduces the
 * successor-flow abort the comment inside describes.
 *
 * 🛑 THERE ARE THREE RETURN SHAPES, NOT TWO, AND THE THIRD IS THE DANGEROUS ONE:
 *   { ok: true }                                   installed
 *   { ok: false, message, detail }                 failed, caller reports it
 *   { ok: false, cancelled: true, message: ... }   THE PERSON STOPPED IT
 *
 * 🛑 AND THERE IS A FOURTH OUTCOME THE LIST ABOVE DOES NOT NAME, WHICH IS THE
 * ONE A REAL PERSON USUALLY PRODUCES. A cancel landing MID-DOWNLOAD does not
 * reach the post-download check at all: the abort rejects the download, the
 * catch block runs, and the result is the ORDINARY FAILURE SHAPE --
 * `{ ok: false, message: 'we could not download Claude', detail: 'cancelled' }`
 * with NO `cancelled` flag. The flagged shape only fires in the narrow window
 * after the bytes have landed, so for a 281MB download the unflagged path is
 * the common one.
 *
 * ⚠️ SO "CHECK `cancelled` FIRST" IS NECESSARY AND NOT SUFFICIENT, and a second
 * caller following it verbatim will render "we could not download Claude" to
 * somebody who pressed cancel. The current caller is accidentally safe because
 * becomeStuck no-ops on `driver !== owner`, which is exactly the condition
 * `cancelled()` reports. A second caller has no such accident.
 *
 * 📌 LEFT AS IS RATHER THAN FIXED HERE, DELIBERATELY. Making the catch return
 * the cancelled shape would be a behaviour change, and this card's whole claim
 * is that it is behaviour-neutral. Documented now, carded separately.
 *
 * ⚠️ A caller that reads only `ok` and writes the obvious
 * `if (!res.ok) becomeStuck(owner, res.message, res.detail, res.tech)` puts a failure
 * message on a flow somebody deliberately cancelled. CHECK `cancelled` FIRST.
 *
 * 📌 NOT A LIVE BUG TODAY, SO DO NOT GO HUNTING ONE: the single current caller
 * is safe twice over, because it checks `cancelled` first AND because
 * `becomeStuck` returns early on `driver !== owner`, which is exactly what
 * `cancelled()` means here. This is a warning for the SECOND caller, which is
 * the whole reason the function was extracted.
 * The cancelled shape carries a `message` anyway, so a caller that ignores the
 * flag still cannot render `undefined` as a stuck reason.
 *
 * It never calls becomeStuck itself.
 *
 * ⚠️ ONE TRUE EXCEPTION TO "BEHAVIOUR-NEUTRAL BY CONSTRUCTION", NAMED RATHER
 * THAN GLOSSED. Every early return here is now separated from the caller's
 * reaction by an AWAIT MICROTASK HOP that did not exist when this was inline:
 * the sweep and unlink used to run in the same synchronous block as
 * `becomeStuck`, and now the unlink happens in the callee and `becomeStuck` a
 * microtask later. Only another microtask can interleave there, since a request
 * handler is a macrotask, and the one interleaving that could matter is a
 * `cancel()` -- which makes `becomeStuck` no-op, which is what cancel wants
 * anyway. So it is harmless, and it is still a real difference from "identical
 * by construction".
 *
 * 🛑 SINGLE-FLIGHT PER PROCESS. This is not re-entrant and must not run
 * concurrently with itself. Two in-flight calls share the module-global
 * `activeRequest` and the single `store.ROOT/downloads` directory, whose
 * pre-download sweep unlinks every `claude-*` file that is not the current
 * version's target -- so a second call on a different version deletes the
 * first's in-flight `.part`. The existing caller is serialised by the driver
 * claim; a second caller has to serialise itself.
 */
async function installClaudeCode(hooks) {
  /**
   * 🛑 CHECKED HERE, LOUDLY, BECAUSE THE ALTERNATIVE IS A SILENT PROCESS DEATH.
   * `cancelled()` and `wantsProgress()` are called from inside a `res.on('data')`
   * listener, and this file's own comment below says what an exception there
   * does: it does NOT reject the promise, it kills the process. So a caller who
   * misspells one hook would take the whole board down mid-download, with no
   * stack pointing here. Failing at entry turns that into an immediate,
   * attributable error before any state is written.
   */
  for (const name of ['cancelled', 'maySweepDownloads', 'wantsProgress', 'onPhase', 'onProgress']) {
    if (typeof (hooks && hooks[name]) !== 'function') {
      throw new TypeError(`installClaudeCode: hooks.${name} must be a function`);
    }
  }
  /* `detail` is for the person; `tech` (a program's output, a path, a system error) is for the board's log (#11159). */
  const fail = (message, detail, tech) => ({ ok: false, message, detail: detail || null, ...(tech ? { tech } : {}) });
  hooks.onPhase(PHASE.DOWNLOADING);
  let downloaded;
  try {
    /**
     * ⚠️ THE FLOW HOLDS ITS OWN REQUEST HANDLES. The module-global
     * `activeRequest` carries no identity, and a first version of the
     * orphan-abort below destroyed "the active request" -- which, after a
     * cancel-then-restart, was the SUCCESSOR flow's request. Each flow
     * tracks its own handles (the parallel path opens several at once) and only
     * ever destroys those.
     */
    const myReqs = new Set();
    const track = (req) => { myReqs.add(req); req.once('close', () => myReqs.delete(req)); };
    downloaded = await download((got, total) => {
      /**
       * ⚠️ A CANCELLED FLOW'S DOWNLOAD ABORTS ITSELF AT THE NEXT CHUNK.
       * Cancel can land in the momentary gaps where no request handle is
       * registered globally; without this, the orphaned download ran to
       * completion and its path-based renames could collide with a
       * successor flow's in-progress file. Destroying from inside the
       * progress callback (never throwing -- an exception in a 'data'
       * listener does not reject the promise, it kills the process)
       * closes the window at chunk granularity, and destroying OUR OWN
       * handles can never hit anybody else's. Residual, documented as
       * accepted: the chunkless milliseconds between the metadata GETs.
       *
       * #3229: the parallel path registers EVERY in-flight segment of this
       * flow (myReqs is a Set, not one handle), so an orphaned flow aborts all
       * of its own segments here, not just whichever one was tracked last. This
       * is the driver-reassignment orphan path; an explicit cancel() goes
       * through abortAllRequests(), which tears the module-global set down too.
       */
      if (hooks.cancelled()) {
        for (const r of myReqs) { try { r.destroy(new Error('cancelled')); } catch { /* ending anyway */ } }
        return;
      }
      if (!hooks.wantsProgress()) return;
      /**
       * ⚠️ NOT THROTTLED HERE, AND A CALLER MUST NOT ASSUME IT IS. This fires
       * once per network chunk. The 250ms throttle that used to sit on this
       * line moved to the CALLER with the extraction, because it is a policy
       * about the STATE FILE rather than about installing: an unthrottled
       * writeState is thousands of synchronous write+renames for one 281MB
       * file, to persist a number the UI polls once a second.
       *
       * 🔑 A SECOND CALLER THAT WRITES TO DISK IN onProgress NEEDS ITS OWN
       * THROTTLE. This comment previously opened "Throttled:" and travelled
       * here verbatim with the code, so it told exactly the reader this
       * function exists for that the throttling was already handled.
       */
      hooks.onProgress(got, total);
    }, track);
  } catch (err) {
    // A death mid-stream leaves a .part behind, and a retry only sweeps the
    // SAME version's partial -- a version bump between attempts would
    // strand up to ~281MB that nothing else ever cleans. Sweep them all.
    // ⚠️ ONLY IF NO SUCCESSOR OWNS THE DIR: a stale flow's late network
    // rejection must not delete the .part a successor flow is mid-writing
    // -- the same guard cancel's own sweep carries, for the same reason.
    // (This sweep shipped one iteration without the guard: the fix for the
    // stranded-partial NIT introduced the race, found on the next pass.)
    // ⚠️ `driver === null` sweeps too, and it is load-bearing (#458): a
    // CANCELLED flow's rejection arrives here after cancel's own sweep
    // already ran, and since fetchFile rejects only once its write stream
    // has closed, this is the first point where a .part created by a
    // thread-pool-delayed open is guaranteed observable. With driver null
    // there is no successor to protect, and the read of `driver` and the
    // unlinks share one synchronous block, so none can appear mid-sweep.
    if (hooks.maySweepDownloads()) {
      try {
        const dir = path.join(store.ROOT, 'downloads');
        for (const f of fs.readdirSync(dir)) {
          // #3229: this sweeps the single-stream `.part` but DELIBERATELY leaves
          // the resumable path's `.part.<i>` segments in place -- they are exactly
          // what a same-version retry resumes from instead of re-fetching ~214MB.
          // Their cross-version and every-fresh-download cleanup is download()'s
          // own top-of-dir sweep on the next attempt (which keeps only THIS
          // version's segments); a truly abandoned partial is the bounded cost the
          // resume feature accepts, the same tradeoff any resumable download makes.
          if (f.endsWith('.part')) fs.unlinkSync(path.join(dir, f));
        }
      } catch { /* nothing partial to clean */ }
    }
    return fail('we could not download Claude. ' + downloadErrorWords(err), null, String((err && err.message) || err));
  }
  if (hooks.cancelled()) {
    // Cancelled (or replaced), but the download had already finished: a
    // verified 281MB binary is on disk for a flow nobody wants. Cancel's
    // contract is "own nothing half-claimed", and this is the window its
    // cleanup cannot see. (Residual, documented as accepted like cancel's
    // killSession: this unlinks BY PATH, and a successor downloading the
    // same version renames to the identical path -- a stale unlink landing
    // after that rename costs the successor an honest re-download, never
    // silent corruption. #875 widens the set of successors this can touch: a
    // successor that REUSES the same-version binary (download's reuse path)
    // rather than re-downloading it exposes the same identical `dest`, so the
    // same by-path unlink can cost it the same honest re-download -- the
    // consequence is unchanged, still never corruption.)
    try { fs.unlinkSync(downloaded.path); } catch { /* already gone */ }
    return { ok: false, cancelled: true, message: 'the sign-in was stopped' };
  }

  hooks.onPhase(PHASE.INSTALLING);
  /**
   * ⚠️ HOME IS PASSED, and it is not cosmetic. The post-install gate
   * resolves through `runners.resolveBin('claude')`, which honours the
   * AGENT_WORKFORCE_HOME sandbox seam. Without passing the same home to
   * the child, WHERE WE LOOK and WHERE THE VENDOR WRITES key on different
   * variables: under a sandbox the install would land in the operator's
   * real home and the presence check below would then report a SUCCESSFUL
   * install as a failure, through the `fail()` at the end of this function.
   * ⚠️ THIS NAMED `claudeBinPath()`, A WRAPPER THIS FUNCTION NO LONGER CALLS. Measured:
   * that name appears in this function's body ONLY IN COMMENTS, never as a call, and the
   * resolution arm's own assertion confirms zero calls after stripping. The conclusion
   * survives because the gate calls resolveBin('claude') directly, honouring the same seam.
   * 📌 The identical staleness was corrected at willInstall, at claudeHatchAvailable and in
   * two firstrun test files, and left standing here. Fixed one site, left its siblings.
   * 🛑 #1570: THIS COMMENT DELIBERATELY QUOTES NO PART OF THAT SENTENCE, and the
   * reason is worth the two lines. It used to PARAPHRASE the message inside
   * quotation marks. The product never emitted that wording, so the paraphrase was
   * the ONLY match it had ever had, and a mutation anchored on it landed here -
   * two hundred lines from the code it meant - and reported that the assertion
   * being built was impossible.
   * ⚠️ Quoting the sentence EXACTLY is not the fix either: it makes the real
   * message ambiguous between this prose and the emit, which is the same defect
   * pointing the other way. I wrote that version first and measured it: one phrase,
   * two hits. A comment about a message should name WHERE the message is emitted
   * and quote NONE of it. Production is
   * unchanged, and the REASON is checkable rather than remembered: there
   * was no `HOME` constant at this call site. The old call passed only
   * `{ TERM: 'dumb' }`, and `run()` merges `{ ...process.env, ...opts.env }`,
   * so the child inherited `process.env.HOME` -- which the board's launchd
   * plist sets (install/setup.sh), and which `os.homedir()` prefers. With
   * AGENT_WORKFORCE_HOME unset, `homeDir()` returns that same value. An
   * earlier version of this comment said "exactly as the old bare HOME
   * constant did", which described code that was not there.
   */
  /* 🛑 DEFENCE IN DEPTH, NOT A REACHABLE FIX, AND AN EARLIER VERSION OF THIS COMMENT
     CLAIMED OTHERWISE. It said a throw here stranded a verified ~281MB download. It
     cannot: `store.ROOT` evaluates `os.homedir()` as an eager argument and `download()`
     needs `store.ROOT`, so the download dies first and there is never a file to strand.
     ⇒ Resolving the home here is correct and costs nothing, and it is NOT reachable
     today. That is its honest status.
     📌 The full retraction, both wrong reasons I gave, and why the arm for it proved
     nothing, are in .claude/plans/runnable-dir-1592-20260830.md (in .claude/plans, which is tracked on main; kosmos#1592 for the card). Thirty lines of that
     history lived here and became the thing every reviewer flagged.
     📌 Path AND card, deliberately: the card does not contain the 281MB retraction (measured,
     zero hits with live controls), so the card alone is an empty pointer today. */
  let installHome;
  try { installHome = require('./runners').homeDir(); }
  catch {
    try { fs.unlinkSync(downloaded.path); } catch { /* already gone */ }
    return fail(
      'Claude Code downloaded, but we have nowhere to install it',
      'This account has no home directory we can resolve. It usually means HOME is unset '
        + 'and the account has no passwd entry, which a service or container account can hit.'
    );
  }
  /* `claude.exe install` (no args) is the same subcommand the Mac runs -- it sets up
     the launcher + shell integration and places the launcher under the user's home.
     ⚠️ The vendor's own install.ps1 passes at most a VERSION as `install <target>`
     (validated `^(stable|latest|\d+\.\d+\.\d+...)$`), NEVER a directory, so we do NOT
     pass a target dir -- doing so would hand a path where a version is expected. The
     child env (installEnvFor) steers placement; see that helper for the win32 rule. */
  const inst = await run(downloaded.path, ['install'], {
    timeout: 180000,
    env: installEnvFor(installHome),
    cancellable: true,
  });
  if (hooks.cancelled()) {
    try { fs.unlinkSync(downloaded.path); } catch { /* already gone */ }
    return { ok: false, cancelled: true, message: 'the sign-in was stopped' };
  }
  if (!inst.ok) {
    // #875: KEEP the verified binary. It downloaded and passed its checksum;
    // only the install step failed, often transiently. Deleting it forced the
    // whole ~376MB download to start over on the next Connect (Josh, 2026-08-25:
    // "it downloaded the whole 376MB, then i hit connect and it started the
    // whole download over"), and made the download screen's own promise ("This
    // is the one big download") false. A retry now reuses this binary via the
    // reuse-if-verified path in download(). Stranding is still bounded: every
    // fresh download sweeps all OTHER versions from the dir (see download's
    // "every fresh download owns the dir"), so at most this one version sits
    // until the next Connect, exactly as the success-path cleanup guarantees.
    const full = /ENOSPC|EDQUOT|no space left|not enough space|quota exceeded/i.test(`${inst.stdout || ''}\n${inst.stderr || ''}\n${(inst.error && inst.error.code) || ''}`);
    return fail('Claude downloaded but did not finish setting itself up. ' + (full ? NO_SPACE_WORDS : 'Try again'), null, techOf(inst));
  }
  /**
   * 🛑 THE SAME RESOLVER AS THE PRESENCE CHECKS, OR THIS GATE UNDOES THEM. This
   * is the post-install verification, and a bare `accessSync` PASSES A
   * DIRECTORY. So with a folder sitting at the binary path the install was
   * declared `{ok:true}`, the post-install block then reported CONNECTED, and
   * the #1580 fix altered the ROUTE without altering the OUTCOME: settled, the
   * branch answered `connected` exactly as before the change.
   *
   * ⚠️ That is the harm #1580 exists to stop, arriving one step later in the
   * same flow. It cannot distinguish "the installer produced a binary" from "a
   * directory is still sitting there", and no fixture can make it.
   */
  /* 🛑 THE PATH IS CAPTURED BEFORE THE GUARD, NOT REBUILT INSIDE THE HANDLER.
     The catch used to interpolate `claudeBinPath()`, which is
     `resolveBin('claude').bin`. If the try entered the catch BECAUSE `resolveBin`
     threw, that call threw again from inside the handler and
     escaped `installClaudeCode` entirely: no `fail()` returned.
     ⚠️ A SECOND CLAUSE HERE ("and the downloaded file never unlinked") WAS FALSE AND IS
     WITHDRAWN. Measured on origin/main; the full retraction is written once, in
     connect.install-997.test.js beside the arm. Not restated here: I wrote it into BOTH
     files an hour after deduping two other verbatim comment pairs in this same branch.
     Same rule this file applies at `willInstall` and
     `claudeHatchAvailable`, not applied at the one site whose own comment above is
     written about it. `expectedAt` is resolved defensively so the message survives
     a resolver that is failing. */
  /* null, NOT a placeholder sentence. The two failures below are different and the
     operator needs different things from them, so the value has to be able to say
     "never resolved" rather than carrying prose that reads like an answer. */
  let expectedAt = null;
  try {
    /* ONE RESOLUTION, per the resolution rule at the head of this file. The
       defensive capture and the presence check were two separate resolveBin calls,
       which is the exact double resolution this branch removed at the other three
       sites under comments calling it "the one definition this branch is named
       for". Same defensive behaviour: a throw leaves `expectedAt` on its fallback
       and lands in the catch below. */
    const r = require('./runners').resolveBin('claude');
    expectedAt = r.bin;
    if (!r.present) throw new Error('not runnable');
  }
  catch {
    try { fs.unlinkSync(downloaded.path); } catch { /* already gone */ }
    /* 🛑 TWO DIFFERENT FAILURES, AND ONE COPY BLAMED THE WRONG COMPONENT FOR BOTH.
       If resolveBin THREW, expectedAt is still null: the RESOLVER failed and that is
       no evidence the install did. Saying "Claude said it set itself up, but we
       cannot find anything runnable" sends the operator to reinstall a thing that
       may be fine, and the old detail was a bare parenthetical with no action in it. */
    /* 🛑 THE FIRST VERSION OF THIS BRANCH NAMED THE WRONG VARIABLE, and the mistake is
       worth keeping because it is subtle: it told the operator to check
       AGENT_WORKFORCE_CLAUDE_BIN. MEASURED, that variable makes this branch UNREACHABLE.
       With it set, resolveBin returns on the env rung BEFORE any homeDir()/path.join and
       cannot throw; set to a DIRECTORY it returns {present:false, overridden:true}, so
       expectedAt IS set and control goes to the OTHER branch below. Control, unset: it
       resolves normally. ⇒ expectedAt stays null only when the variable is UNSET and the
       HOME derivation fails, so the home derivation is what the advice must name.
       ⭐ A branch whose whole point is not blaming the wrong component was handing out an
       action aimed at a condition that could not have produced it.

       🛑 AND THE FIRST CORRECTION MADE THE IDENTICAL MISTAKE ONE VARIABLE OVER, which is
       why this copy now names NO VARIABLE AT ALL. It said "Check AGENT_WORKFORCE_HOME if
       it is set". MEASURED, three arms with a working control, os.homedir() stubbed to
       throw and CLAUDE_BIN unset:
           AGENT_WORKFORCE_HOME **SET**   -> NO THROW (homeDir returns it, path.join
                                             cannot throw) => branch UNREACHABLE
           AGENT_WORKFORCE_HOME **UNSET** -> THREW
           control, homedir working       -> NO THROW
       ⇒ Setting that variable GUARANTEES you are not reading this message, so advising
       the operator to check it is the same defect in a new costume.
       ⭐ THE LESSON THAT SURVIVES BOTH: when a branch is reached by a FAILURE TO DERIVE
       something, no environment variable can be the advice, because any variable that
       supplies the value also prevents the branch. Name the CONDITION, not a knob. */
    /* 🛑 DEFENSIVE ONLY, AND CURRENTLY UNREACHABLE IN PRODUCTION. Stated plainly so the
       next reader does not assume otherwise. `installClaudeCode` has ONE caller, inside
       `runFlow`, which `start()` reaches only AFTER an unguarded
           const claudeResolved = require('./runners').resolveBin('claude');
       MEASURED: that line sits at try-depth ZERO inside `start()`, so a resolver throw
       rejects `start()` there and `runFlow` is never entered. The only arm covering this
       branch swaps `resolveBin` AFTER that point, so it drives a state production cannot
       currently produce.
       📌 Kept rather than deleted, for the reason firstrun.js keeps its dead `.catch`: the
       guard is correct and the unreachability is a property of a CALLER that may change.
       ⇒ The honest status is "written, tested, waiting for a caller that can reach it",
       which is NOT the same as "protecting users today". Two iterations were spent
       correcting this message's wording before anyone asked whether it is ever printed. */
    if (expectedAt === null) {
      return fail(
        'Claude Code installed, but we could not work out where to look for it',
        'This account has no home directory we can resolve, so we had nowhere to look. '
          + 'It does not mean the install failed. It usually means HOME is unset and the '
          + 'account has no passwd entry, which a service or container account can hit.'
      );
    }
    return fail('Claude said it set itself up, but we cannot find anything runnable where it should be. Try again', null,
      `expected a program we can run at ${expectedAt}`);
  }
  // The verified download did its job; the installed launcher is what runs
  // from here. The official install script deletes its download too, and
  // keeping ours means ~281MB per version quietly accumulating in app data.
  try { fs.unlinkSync(downloaded.path); } catch { /* disk hygiene, not correctness */ }

  return { ok: true };
}

async function runFlow(owner, haveBinary) {
  /* #5419: no tmux on Linux is said in the headline, before any download, whether or not Claude is installed (inside
     the download it would surface only as the log tail under "we could not download Claude"). */
  if (tmuxMissingForSignin(signinPlatform())) {
    becomeStuck(owner, `${LINUX_NO_TMUX}. ${LINUX_TMUX_HINT}`, null);
    return;
  }
  // Only when Claude has to be downloaded: the libraries are the download's problem, said in the headline.
  if (!haveBinary && muslLibsMissing(signinPlatform())) {
    becomeStuck(owner, `${MUSL_LIBS_MISSING}. ${MUSL_LIBS_HINT}`, null);
    return;
  }
  if (!haveBinary) {
    let lastProgressWrite = 0;
    const res = await installClaudeCode({
      cancelled: () => driver !== owner,
      // ⚠️ NOT the same predicate as cancelled(). The `driver === null` arm is
      // load-bearing (#458) and collapsing the two reintroduces that bug.
      maySweepDownloads: () => driver === owner || driver === null,
      wantsProgress: () => mem.phase === PHASE.DOWNLOADING,
      /**
       * Receives DOWNLOADING, then INSTALLING, once each -- ON THE PATH THAT
       * GETS THAT FAR. A download failure or a post-download cancel emits
       * DOWNLOADING alone and never INSTALLING, which is the whole point of the
       * cancel assertions in the contract tests. DOWNLOADING carries a zeroed progress
       * because `writeState` REPLACES rather than merges, so omitting it would
       * leave a previous flow's numbers on screen under a fresh download.
       */
      onPhase: (phase) => {
        if (phase === PHASE.DOWNLOADING) writeState({ phase, progress: { got: 0, total: null }, startedOnce: true });
        else writeState({ phase, startedOnce: true });
      },
      // The 250ms throttle lives here because it is about the STATE FILE, not
      // about installing: writeState is a synchronous write+rename and this
      // fires per network chunk.
      onProgress: (got, total) => {
        const now = Date.now();
        if (now - lastProgressWrite < 250) { mem.progress = { got, total }; return; }
        lastProgressWrite = now;
        writeState({ ...mem, progress: { got, total } });
      },
    });
    // 🛑 CANCELLED IS NOT FAILED. Both are `ok: false`, and reporting a
    // cancellation through becomeStuck would put a scary message on a flow the
    // person deliberately stopped. The original expressed this by returning
    // from runFlow at two points; extracting the sequence turned those two
    // bare `return`s into a result the caller has to read, and MY FIRST
    // EXTRACTION SILENTLY DROPPED BOTH -- a cancelled flow would have carried
    // on installing. Found by reading the extracted control flow, not by a test.
    /**
     * 📌 DEFENSIVE, AND UNOBSERVABLE FROM OUTSIDE TODAY. Measured: deleting this
     * line leaves every test in the repo green, and no test COULD catch it,
     * because the next line's `becomeStuck` already returns early on
     * `driver !== owner` -- which is exactly what `cancelled()` means here. So
     * a test asserting "a cancelled flow does not land in STUCK" would pass
     * with or without it, which makes it a guard that cannot fail rather than
     * a guard.
     *
     * ⚠️ IT STAYS ANYWAY, AND NOT OUT OF CAUTION. It is load-bearing for the
     * SECOND CALLER this function was extracted for, whose failure reporting
     * has no such coincidental guard: without this line the obvious
     * `if (!res.ok) report(res.message)` puts a failure message on a flow the
     * person deliberately stopped. Recorded so nobody deletes it as dead code
     * on the strength of a green suite.
     */
    if (res.cancelled) return;
    if (!res.ok) { becomeStuck(owner, res.message, res.detail, res.tech); return; }
  }
  if (driver !== owner) return;
  /**
   * 🛑 IF THE ONLY THING MISSING WAS THE BINARY, INSTALLING IT FINISHED THE JOB
   * (#1580). A signed-in person whose Claude Code was gone now falls through to
   * this flow to get the install; without this check they would then be walked
   * through a sign-in they do not need, which trades one wrong screen for
   * another.
   *
   * ⚠️ ASKED AGAIN RATHER THAN REMEMBERED. `start()` read the subscription
   * BEFORE the install ran; this reads it after, because installing is exactly
   * the kind of thing that can change the answer. It is the same reader the
   * flow already trusts at its own connected-detection sites.
   *
   * 🛑 MY FIRST JUSTIFICATION FOR THIS WAS FACTUALLY WRONG AND ITS MEASUREMENT
   * COULD NOT HAVE PRODUCED THE OTHER ANSWER. I wrote that the pane-based
   * detection "cannot cover this: it fires only once a pane classifies as
   * browser-open or awaiting-code". There are THREE pane-driven finishConnected
   * sites, not one, and `launchSignin` runs bare `claude`, which for a
   * signed-in person shows a REPL and classifies as `repl` -- which finishes.
   * My "measured" evidence used a capture-pane fixture returning '', which
   * classifies as `blank`, a shape NO finish path acts on. I aimed the
   * measurement at a case the mechanism cannot reach.
   *
   * ✅ THE REAL ARGUMENT, WHICH IS NARROWER AND SURVIVES: without this, the
   * person is shown a sign-in screen and then taken off it once a pane
   * classifies, so it removes a screen they never needed rather than being
   * their only route out. And it is STRICTER than the `repl` site, which reads
   * the FILE alone and is exactly the #1560 over-claim; this asks the world.
   *
   * 🛑 TWO GUARDS, AND I ADDED BOTH ONLY AFTER MY FIRST VERSION REINTRODUCED
   * #1560. Written without them, this read the FILE and ran for EVERY flow, so
   * a signed-out person with a stale paid-plan file was declared connected right
   * here at the end of runFlow: the exact lockout #1560 exists to prevent,
   * re-entering through the back door of its own fix.
   *   `!haveBinary`  this is only about the case where installing was the
   *                  missing step. A flow that skipped the install has nothing
   *                  new to learn and must not re-decide.
   *   `checkLive`    the file over-claims by design (#1560); the same standard
   *                  start() applies must apply here, or the guard is decorative.
   * Caught by the #1562 matrix cells, not by the suite, which stayed green.
   */
  /* #1922 (a login is needed and no usable binary was present at start): compute deadCredential
     post-install for the needsLogin arm that start()'s two checkLive sites could not. TWO flows
     reach here with `!haveBinary && owner.needsLogin`, and it would be wrong to call it reauth-only:
       - a RE-AUTH on a box with no binary (the arm this block exists for): start()'s reauth
         detection is gated `haveBinary`, so with nothing on disk its checkLive was UNKNOWN and
         deadCredential stayed false -- this block is the ONLY site that sets it for that arm;
       - a present-but-dead FIRST-RUN whose binary was present enough for start()'s #1560 checkLive
         to return NONE (so deadCredential is ALREADY true and needsLogin already true) but then
         FAILED the `--version` probe, flipping haveBinary false. Here this block is a harmless
         idempotent re-confirm, not the setter of record.
     (A present-but-dead first-run whose binary was truly ABSENT at start leaves needsLogin false
     until here -- checkLive was UNKNOWN, not NONE -- so it is caught by the finish-capable
     `!owner.needsLogin` block just below instead, not by this one.)
     Either way, now that the install has run checkLive is authoritative: if the credential is dead,
     a later CONNECTED after a pane-death is the dead->live proof the #1922 capture-fail rescue
     reads, so set deadCredential. Without it the reauth arm would false-stick a landed login (the
     reauth-completes-but-not-seen symptom, on the no-binary arm). This ONLY sets the flag -- a
     needsLogin flow must still run the login and never finish here (that is why it is separate from
     the finish-capable block below, not a relaxation of its guard). Safe after the await:
     launchSignin re-guards with `if (driver !== owner) return`. */
  if (!haveBinary && owner.needsLogin) {
    const live = await subscription.checkLive(owner.configDir ? { configDir: owner.configDir } : undefined);
    if (driver !== owner) return;
    if (live.state === subscription.STATE.NONE) owner.deadCredential = true;
  }
  /* #1937/#2645: `!owner.needsLogin` is the FOURTH stale-file finish this card gates,
     the one on the binary-just-installed path. A flow that needs a login -- a re-auth
     OR a present-but-dead credential (#2645) -- must run the login it was asked for,
     and `checkLive` here is the same expiry-blind `claude auth status` (#874/#1916),
     so on a dead-but-present credential this gate would otherwise finish connected and
     never launch the login, the exact symptom on the missing-binary path. The plan
     flagged this site; #2645 aligned it from `!owner.reauth` to `needsLogin` so all
     five sites (this, the launch, and the three in-flow completion gates) move together
     on one signal. Mirror the start() bypass: a needsLogin flow always falls through to
     launchSignin; a flow with no login to run is byte-identical. */
  if (!haveBinary && !owner.needsLogin) {
    const already = subscription.check(owner.configDir ? { configDir: owner.configDir } : undefined);
    if (already.state === subscription.STATE.CONNECTED) {
      const live = await subscription.checkLive(owner.configDir ? { configDir: owner.configDir } : undefined);
      /**
       * 🛑 CONNECTED, NOT "NOT NONE", AND THE ASYMMETRY WITH start() IS
       * DELIBERATE. `start()` treats UNKNOWN as "keep the old behaviour",
       * because refusing there would push a genuinely connected customer into a
       * sign-in every time the probe was flaky. That reasoning does not survive
       * to this point: the person has ALREADY clicked Connect and already waited
       * for a 281MB download, so a sign-in screen is not an imposition, it is
       * the thing they asked for.
       *
       * ⚠️ AND THE PROBE IS AT ITS LEAST RELIABLE EXACTLY HERE. It runs against
       * a binary that has never executed, seconds after install, and `checkLive`
       * answers UNKNOWN on timeout, on ENOENT, or on any stdout that is not pure
       * JSON -- one line of first-run chatter is enough. Reading UNKNOWN as
       * connected would declare a SIGNED-OUT person connected off a stale file,
       * which is #1560 again.
       */
      if (live.state === subscription.STATE.CONNECTED) {
        await finishConnected(owner, already);
        return;
      }
      /* #2645: a present-but-dead credential detected HERE (the file said CONNECTED,
         the live check says NONE) needs a real login too. start() left needsLogin
         false because its live check was UNKNOWN (no binary yet); the binary now
         exists and this live check is authoritative, so set it, or launchSignin below
         runs a bare `claude` that wedges in the "Not logged in" REPL. Safe after the
         await: launchSignin, the next call, opens with `if (driver !== owner) return`,
         so a cancel/takeover during the checkLive above cannot act on this mutation.
         🛑 BOTH FLAGS, NOT JUST needsLogin. `deadCredential` must be set here too, and
         for the SAME reason start()'s site sets it (connect.js #1560 fall-through): it is
         the proof the #1922 capture-fail rescue reads. This credential is provably dead at
         this point (live NONE over a CONNECTED file), so a later checkLive CONNECTED after
         the pane dies is a dead->live transition only a real login makes. Setting needsLogin
         alone would launch the login correctly but then, if the "Login successful" screen
         fell between ticks and the pane closed, the rescue's
         (!needsLogin || sawLoginDone || deadCredential) would be (false||false||false) and
         report "the sign-in window closed" over a login that landed -- the exact symptom the
         PR exists to kill, on the no-binary-at-start path. */
      if (live.state === subscription.STATE.NONE) { owner.needsLogin = true; owner.deadCredential = true; }
    }
  }
  await launchSignin(owner);
}

/* kosmos#8728: what claude runs instead of a browser for a remote-started sign-in: exits 0, opens nothing. The tmux
   host serves every platform but Windows; macOS has /usr/bin/true, and a Linux without a merged /usr may have only
   /bin/true, so the one that exists is used (review 2). Measured on macOS only; Linux is reasoned from claude
   honouring BROWSER there the same way. */
const TMUX_NO_OP_OPENER = ['/usr/bin/true', '/bin/true'].find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || '/usr/bin/true';
/**
 * The command the tmux host runs in its new session, for one launch
 * (`{ claudeBin, launchDir, needsLogin, noOpener }`, built by `launchSignin`).
 */
function tmuxLaunchCommand(launch) {
  /**
   * ⚠️ DELIBERATELY UNQUOTED, and that is a measurement, not an oversight.
   * A review pass argued these needed shell-quoting ("tmux joins with spaces
   * and runs through a shell"); quoting was tried, and the LIVE check caught
   * it killing the launch outright -- with MULTIPLE arguments this tmux
   * (3.6a) executes them as argv, so added quotes become literal characters
   * in the filename, while a space inside a value already survives unquoted
   * (measured: an env value containing "dir with space" launched fine, the
   * quoted form died instantly). Single-argument commands are the form that
   * goes through a shell; keep this multi-arg and keep it bare.
   */
  /**
   * ⚠️ ALWAYS MULTI-ARG: tmux runs a SINGLE argument through a shell but
   * executes MULTIPLE arguments as argv (both halves measured on 3.6a) --
   * and without the unconditional `env` prefix, production (no sandbox env)
   * was the single-arg shell form while only the multi-arg argv form had
   * ever been live-verified. `env` with no assignments is a plain exec of
   * what follows, so every launch now takes the one measured form, and a
   * claude path containing a space survives on both.
   */
  const cmd = ['env'];
  const launchDir = launch.launchDir;
  if (launchDir) {
    cmd.push(`CLAUDE_CONFIG_DIR=${launchDir}`);
  } else {
    /* 🛑 #1922: UNSET IT, DO NOT MERELY DECLINE TO SET IT. No launch dir means
       "the true default account", NOT "whatever CLAUDE_CONFIG_DIR the pane
       happens to inherit", and an omitted assignment is NOT an unset variable.

       ⚠️ THE LEAK HAS TWO SOURCES AND THE WITNESS ONLY MEASURES ONE.
       **WARM SERVER (measured):** #586, `tools/witness-pane-env.sh`, tmux 3.6a.
       tmux does NOT hand a client's environment to a session made on an
       ALREADY-RUNNING server, so the pane inherits whichever account STARTED the
       server -- a value this process cannot inspect. The witness seeds a server
       before measuring, so this is the only case it can answer.
       **COLD SERVER (the usual case since kosmos#9604: the sign-in runs its own server,
       which tmux ends with its last session, and each sign-in ends its own):** when it is not running
       `new-session` STARTS one, and a fresh server inherits its launching
       client's environment -- meaning the leaked value is THIS process's own and
       IS inspectable.
       ⇒ An earlier version asserted only the first and called the value
       uninspectable full stop. **The evidence was scoped to a warm server and
       the sentence was not.** ⚠️ That witness runs on a PRIVATE socket with
       `-f /dev/null`, deliberately, so no config can mask the mechanism; this
       launch now starts its server the same way (kosmos#9604), but applying the witness here is
       still an inference from the mechanism, not a second measurement. It does not change the fix:
       `env -u` strips the variable inside the pane whatever leaked it.

       `subscription.checkLive` already defends the READ side of exactly this
       and states the rule: it builds its env and `delete env.CLAUDE_CONFIG_DIR`
       "rather than trusting it to be unset". This is the WRITE side of the same
       guarantee, which had been left to trust.

       📌 ONE KEY, DELIBERATELY -- THIS IS NOT PANE SANITISATION. `-u` strips
       `CLAUDE_CONFIG_DIR` and nothing else, mirroring the single `delete` on the
       read side. Other inherited variables that steer the CLI (`ANTHROPIC_*`,
       for instance) still reach the pane. Matching the reader's scope is the
       right scope for #1922; a general scrub is a different card and would need
       its own evidence about what each variable does. */
    cmd.push('-u', 'CLAUDE_CONFIG_DIR');
  }
  // kosmos#8728: claude's own opener does nothing for a remote-started sign-in (start(), remoteStarted).
  if (launch.noOpener === true) cmd.push(`BROWSER=${TMUX_NO_OP_OPENER}`);
  cmd.push(launch.claudeBin);

  /* #1937: an EXPLICIT re-auth must run a REAL login, not a bare `claude`. A cold
     bare `claude` against a dead-but-present credential drops into the REPL
     ("Not logged in - Run /login"): no walkable chooser, the tick re-reads the
     same config that already said CONNECTED, and the press ends where it started.
     `auth login --claudeai` is a login the CLI cannot ignore.

     ⚠️ MULTI-ARG AND BARE, like every argument this function pushes: this tmux
     (3.6a) runs multiple arguments as argv, so `'auth', 'login', '--claudeai'`
     are three separate elements -- NOT a single quoted string, which the LIVE
     check upstream measured killing the launch outright.

     ✅ The driver's `classifyPane` already walks the whole flow this produces:
     measured in a throwaway pane (#1937 Measurement B), `claude auth login
     --claudeai` prints "Opening browser to sign in..." (-> browser-open) then
     "Paste code here if prompted >" (-> awaiting-code), both existing recognizers;
     `--claudeai` skips the login-method chooser, which is harmless. No recognizer
     widening was needed.

     📌 #2645 BROADENED THIS FROM `owner.reauth` TO `owner.needsLogin` (reauth OR a
     present-but-dead credential -- the file said CONNECTED but the live check said NONE,
     set at the #1560 fall-through above). A genuinely FRESH machine (no credential) still
     gets a byte-identical bare `claude` and its own onboarding, because `check()` returns
     NONE there, so the CONNECTED-file block that sets `deadCredential` is never entered
     and `needsLogin` stays false -- it is that gate, not the live-check verdict, that keeps
     a fresh machine on the bare path.
     What changed is the one path the bare launch could not repair: a first-run/reauth
     Connect against a dead credential now runs the real login instead of wedging in the
     "Not logged in" REPL. The launch scopes CLAUDE_CONFIG_DIR to configDir (below), so the
     refreshed token lands in the account's own dir, which is where the check reads it. */
  if (launch.needsLogin) {
    cmd.push('auth', 'login', '--claudeai');
  }

  /* 📌 The `-u` pushed above sits AFTER `env` in the tmux argv, so it is part of
     the shell-command tmux runs and not an option tmux itself consumes. That
     holds because the `getopt` tmux is built against does not permute: the first
     operand (`env`) ends option parsing. ⚠️ **PERMUTATION IS A libc PROPERTY, NOT
     A tmux ONE** -- glibc's `getopt` permutes by default, BSD's does not -- so
     this is a claim about the platform this ships on (macOS), which is where the
     standing evidence below was taken. On a permuting libc the reasoning would
     need re-checking.

     ✅ THE EVIDENCE IS STANDING AND IN THIS REPO, not an unrepeatable manual
     run. `bin/agent-supervisor.sh` launches every codex pane with TWO `-c`
     flags around the operand -- tmux's own before it, the runner's after it:

       tmux new-session -d -s <s> -c "$WORKDIR" ... "$CLAUDE" ... -c "$NOTIFY_CFG"

     `-c` IS a real `tmux new-session` flag (`[-c start-directory]`). If tmux
     permuted, the second would be swallowed and the notify config would never
     reach the child. It reaches it, in production, on every codex agent.

     ⚠️ NOTHING EXERCISES THE `-u` ARM AGAINST A REAL TMUX. The suite replays
     argv and cannot see tmux's parser, and `docs/browser-checks/live-connect.js`
     -- the only real-tmux real-CLI exerciser -- sets
     `AGENT_WORKFORCE_CLAUDE_CONFIG_DIR`, so it takes the ASSIGNMENT branch every
     time. (That seam is set nowhere outside tests and `docs/browser-checks`.
     Both arms ARE production-reachable; only the coverage is one-sided.) Stated
     because a reader cannot otherwise tell a guarded property from an unguarded
     one. */

  return cmd;
}

async function launchSignin(owner) {
  if (driver !== owner) return; // cancelled before the sign-in ever launched

  /* 🛑 NO HOST, NO LAUNCH, AND NOTHING TOUCHED (slice 1). On Windows with the Windows
     sign-in host switched off there is nothing to run the sign-in in. tmux does not
     exist there, and asking it anyway failed with ENOENT and a sentence about a window
     that never existed. Say the true thing before any program is asked to do anything.
     becomeStuck still records canRunClaude, so a person who has Claude Code installed
     is still offered their own way in. */
  const host = signinHost();
  if (!host) {
    becomeStuck(owner, WINDOWS_SIGNIN_UNAVAILABLE_BECAUSE, null);
    return;
  }
  /* The flow keeps the host it launched with, so every tick and the teardown reach
     the same program. */
  /* #5419: runFlow already asked before the download; asked again here because a tmux can go away while a large
     download runs, and the same sentence beats a bare ENOENT from tmux. */
  if (host === tmuxSigninHost && tmuxMissingForSignin(signinPlatform())) {
    becomeStuck(owner, `${LINUX_NO_TMUX}. ${LINUX_TMUX_HINT}`, null);
    return;
  }
  owner.signinHost = host;
  writeState({ phase: PHASE.SIGNIN_LAUNCHING, startedOnce: true });

  // A leftover session from an interrupted attempt would be showing a stale
  // screen; start clean instead of guessing where it was.
  await killSession(owner);

  // ⚠️ The two sandbox seams travel together or not at all: a run with the
  // CONFIG override set but the DIR unset drives the CLI at the REAL config
  // while subscription reads the override, so a successful login would end
  // in "we cannot see the connection yet". Loud, because it is silent.
  if (!owner.configDir && process.env.AGENT_WORKFORCE_CLAUDE_CONFIG && !process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR) {
    console.warn('connect: AGENT_WORKFORCE_CLAUDE_CONFIG is set without AGENT_WORKFORCE_CLAUDE_CONFIG_DIR; '
      + 'the sign-in will write a config the checker is not reading');
  }
  /* The flow's own dir outranks the env seam (#248/#324): the env pair is
     the whole-process sandbox, the flow dir is THIS sign-in's account, and
     the CLI must write where the flow's checker reads or a successful
     login ends in "we cannot see the connection yet". */
  const launchDir = owner.configDir || process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR;
  /* #3326: the baseline for expiryMoved, read from the entry this launch will write
     (CLAUDE_CONFIG_DIR is set to launchDir below, or unset when there is none). */
  if (owner.needsLogin && !owner.deadCredential) {
    owner.renewalWatch = { ccd: launchDir || undefined, baseline: await readRefreshExpiry(launchDir || undefined) };
    if (driver !== owner) return;
  }
  const made = await host.open({ claudeBin: claudeBinPath(), launchDir: launchDir || null, needsLogin: owner.needsLogin, noOpener: owner.noOpener === true });
  if (!made.ok) {
    /* `because` is the Windows host's sentence for a program that did not start; the
       tmux host never sets it, so the Mac keeps its own. */
    becomeStuck(owner, made.because || 'we could not open the window Claude signs in through. Try again', null, techOf(made));
    return;
  }
  if (driver !== owner) { await killSession(owner); return; }
  owner.timer = setInterval(() => {
    tick(owner).catch((err) => {
      /**
       * ⚠️ BOUNDED, like every other silent-failure path. Nothing in
       * tickBody throws today (the seams resolve, writeState catches), so
       * this is purely defensive -- but a future deterministic throw would
       * otherwise loop silently forever with the current phase frozen on
       * screen, the one hang shape the blank/unknown/stalled bounds do not
       * cover.
       */
      owner.tickErrors = (owner.tickErrors || 0) + 1;
      if (owner.tickErrors > 20) {
        becomeStuck(owner, 'something kept going wrong while watching the sign-in. Try again',
          null, String((err && err.message) || err));
      }
    });
  }, TICK_MS);
}

/**
 * One look at the pane, one decision. The guard on `lastActed` means a screen
 * is acted on ONCE: a second Enter on the theme screen would land on the next
 * screen and pick whatever was under the cursor.
 */
async function tick(owner) {
  if (driver !== owner) return;
  // ⚠️ ONE tick in flight at a time. The interval fires on schedule whether
  // or not the previous capture came back; a slow tmux otherwise stacks
  // concurrent capture children until their 20s timeouts drain.
  if (owner.ticking) return;
  owner.ticking = true;
  try {
    await tickBody(owner);
    owner.tickErrors = 0;
  } finally {
    owner.ticking = false;
  }
}

async function tickBody(owner) {
  /**
   * ⚠️ HEARTBEAT. State is otherwise written only on phase changes, so a
   * flow legitimately parked at the paste prompt for over an hour would go
   * stale under the freshness bound -- and a second server would then treat
   * the LIVE flow as interrupted and cancel could kill it. The owning driver
   * proves it is alive by touching the record every few minutes.
   */
  if (mem.pid === process.pid && ACTIVE_PHASES.includes(mem.phase)) {
    // Explicit like foreignLiveFlow, not through coercion: a record missing
    // its stamp gets one now, and an unparseable stamp is treated as due.
    const age = mem.updatedAt ? Date.now() - Date.parse(mem.updatedAt) : Infinity;
    if (!Number.isFinite(age) || age > HEARTBEAT_MS) writeState({ ...mem });
  }
  const cap = await owner.signinHost.capture();
  if (driver !== owner) return; // cancelled or replaced while we were looking
  if (!cap.ok) {
    /**
     * ⚠️ ONE FAILED CAPTURE IS NOT A CLOSED WINDOW. `!ok` also covers a
     * spawn failure on a loaded machine and the exec timeout, and declaring
     * "the sign-in window closed" off a single transient error is a settled
     * sentence about a state nobody verified. A session that is truly gone
     * keeps failing, so a short run of failures earns the sentence honestly.
     */
    owner.captureFails = (owner.captureFails || 0) + 1;
    if (owner.captureFails > Math.max(3, Math.ceil(3000 / TICK_MS))) {
      /* #1922: A SESSION THAT CLOSED AFTER THE LOGIN LANDED IS A SUCCESS, NOT A
         FAILURE. `claude auth login` writes the credential and THEN EXITS, which
         closes the pane -- so if the brief "Login successful" screen fell between
         ticks, the on-screen evidence is gone while the login is real, and this
         path used to report "the sign-in window closed" over a login that
         actually completed (Josh's reauth-completes-but-not-seen symptom). Before
         declaring the window closed, confirm LIVE (the authoritative "did Anthropic
         accept it"). This mirrors the "config outranks the screen" check on the
         unknown-screen path below, but keyed on the LIVE check, not the file: a
         stale present-but-dead credential (checkLive NONE) is never mistaken for
         success, so this only finishes on a login the live check actually confirms
         landed. (Why an in-app login is seen here where a hand-run Terminal one may
         not be is in the commit and plan, not asserted here -- the code only calls
         checkLive and cannot enforce it.) */
      const live = await subscription.checkLive(owner.configDir ? { configDir: owner.configDir } : undefined);
      if (driver !== owner) return;
      /* #1922 + #1937: finish here ONLY if the login PROVABLY landed. `checkLive`
         CONNECTED alone is not proof for a needsLogin flow whose credential was already
         live: a re-auth of a WORKING account reads CONNECTED off the OLD credential from
         the first tick, so finishing on a pane-death before the new login completed would
         report a success the login never earned (the #1937 class). Proof is sawLoginDone
         (we saw "Login successful"), OR deadCredential (the credential was DEAD at start,
         so a now-CONNECTED live check is a dead->live transition only a real login makes
         -- exactly the present-but-dead case #1922 exists for, where the login-done screen
         was missed between ticks and the pane then closed), OR expiryMoved (#3326: the
         credential's refreshTokenExpiresAt moved past the pre-launch baseline, which a
         re-auth of a still-live credential can show). With none of the three it falls
         through to becomeStuck rather than finishing off the old credential. A non-needsLogin flow (fresh first-run) has no stale
         credential to mistake, so checkLive CONNECTED is enough. */
      const proven = live.state === subscription.STATE.CONNECTED
          && (!owner.needsLogin || owner.sawLoginDone
            /* kosmos#10943 reviews 5 and 7: on a removed default a Claude session may write the account back, or renew
               its token, while this flow runs, so neither a live sign-in after a dead start nor a moved expiry proves
               a login here. Finishing would clear the removal with nobody signing in: only the seen login counts. */
            || (!owner.removedDefault && (owner.deadCredential || await expiryMoved(owner))));
      if (driver !== owner) return;
      if (proven) {
        await finishConnected(owner, subscription.check(owner.configDir ? { configDir: owner.configDir } : undefined));
        return;
      }
      /* kosmos#10943 review 7: on a removed default the window can close after a real login whose success screen was
         missed. Claude then reads as signed in but the account stays hidden, so say where the way back is. */
      if (owner.removedDefault && live.state === subscription.STATE.CONNECTED) {
        becomeStuck(owner, 'Claude is signed in on this computer, but we did not see the sign-in finish, so the account '
          + 'you removed stays hidden. If you just signed in to it, press Show it at the bottom of your accounts.',
          null, techOf(cap));
        return;
      }
      /* The Windows host's program says "Login failed: <a program's reason>" on its way out. That it failed is for the
         person; the reason is for the log (#11159 review 1). */
      becomeStuck(owner, /\bLogin failed\b/.test(cap.stderr || '')
        ? 'Claude said the sign-in failed. Try again to start a new one'
        : 'the sign-in closed before Claude finished. Try again to start a new one', null, techOf(cap));
    }
    return;
  }
  owner.captureFails = 0;
  const seen = classifyPane(cap.stdout);

  if (seen.kind === 'unknown') {
    owner.unknownTicks += 1;
    // ⚠️ A grace period, not tolerance: the TUI redraws between screens and a
    // capture can land mid-paint. ~10s of never recognising anything is a
    // different fact, and it is reported rather than waited out forever.
    if (owner.unknownTicks > Math.max(3, Math.ceil(UNKNOWN_GRACE_MS / TICK_MS))) {
      /**
       * ⚠️ THE CONFIG OUTRANKS THE SCREEN IN BOTH DIRECTIONS. A future CLI
       * whose post-login wording drifts from our recognisers classifies as
       * unknown -- and without this check, a login that actually LANDED was
       * reported "we could not finish" while the settings already said
       * connected. Never a false connected (the config decides, as always);
       * this only prevents the false failure.
       */
      const sub = subscription.check(owner.configDir ? { configDir: owner.configDir } : undefined);
      /* #1937/#2645: a needsLogin flow -- a re-auth OR a present-but-dead credential
         -- may finish off the file only once login-done has proven the login landed;
         the file was stale-connected from the start, so an unrecognised screen with
         no completion evidence is a genuine "we could not confirm", not a silent
         success on the old credential. A flow with no login to run (a fresh machine,
         add-another) is unchanged: `!owner.needsLogin` short-circuits the guard true. */
      if ((!owner.needsLogin || owner.sawLoginDone) && sub.state === subscription.STATE.CONNECTED) {
        finishConnected(owner, sub);
        return;
      }
      becomeStuck(owner, 'Claude showed a screen we do not recognise', seen.tail);
    }
    return;
  }
  owner.unknownTicks = 0;
  // ⚠️ NOT reset on blank itself -- the first version of this line ran for
  // every classification including 'blank', so the counter it exists to feed
  // was zeroed on the very tick that incremented it and the escalation could
  // never fire. Caught by the test timing out, not by reading the diff.
  if (seen.kind !== 'blank') {
    owner.blankTicks = 0;
    if (seen.kind !== 'unknown') owner.everSaw = true;
  }
  /* #1937: remember the CLI's own "Login successful" evidence. For an explicit
     re-auth the config file was ALREADY connected at flow start (the stale,
     expiry-blind read this card exists to defeat), so the file-outranks-screen
     arms below cannot treat "the file says connected" as proof the NEW login
     landed -- doing so finishes instantly off the stale file and kills the login
     mid-flow. login-done is the CLI reporting the login actually completed; a
     re-auth is only allowed to finish off the file once it has been seen. */
  if (seen.kind === 'login-done') owner.sawLoginDone = true;
  /**
   * ⚠️ ACTIONS PER CONTINUOUS SCREEN-KIND ARE BOUNDED. The act-once guard is
   * keyed on the pane TEXT, so an animated screen (a spinner frame in the
   * tail) mints a fresh signature every tick and the Enter arms re-fire
   * forever -- typing Enter into the pane every 700ms with no exit. Twenty
   * keypresses without the KIND changing is not progress, whatever the
   * pixels are doing.
   */
  if (seen.kind !== owner.lastKind) { owner.lastKind = seen.kind; owner.kindActions = 0; }
  // The rejection grace resets whenever the paste prompt is NOT on screen: a
  // mid-clear tick between two prompt sightings otherwise resumed the count
  // from its stale value and shortened the grace.
  if (seen.kind !== 'awaiting-code') owner.rejectTicks = 0;

  /**
   * ⚠️ ACT ONCE PER SCREEN, where "screen" is the kind plus the text itself.
   * A guard keyed on kind alone acted once per KIND: the second of two
   * consecutive "Press Enter to continue" screens never got its Enter and the
   * flow sat there. The screens this driver presses keys on are static (no
   * spinner frames), so their text is a stable identity.
   */
  const sig = `${seen.kind}:${crypto.createHash('sha1').update(tailOf(cap.stdout)).digest('hex').slice(0, 12)}`;

  /**
   * ⚠️ A RECOGNISED SCREEN THAT NEVER MOVES IS A THIRD KIND OF HANG. Unknown
   * screens get 10s and blank panes 45s, but a theme screen that we pressed
   * Enter on and that keeps sitting there had NO bound at all -- "Getting
   * the sign-in ready" forever over a wedged CLI. The screens we PRESS KEYS
   * on count (theme, login-method, and press-enter -- a pre-login
   * announcement wedged after its Enter had no other exit); the paste prompt
   * and the browser wait legitimately sit unchanged for as long as a person
   * dawdles.
   */
  if (seen.kind === 'theme' || seen.kind === 'login-method' || seen.kind === 'press-enter') {
    if (sig === owner.lastSig) {
      owner.sameTicks = (owner.sameTicks || 0) + 1;
      if (owner.acted === sig && owner.sameTicks > Math.max(5, Math.ceil((UNKNOWN_GRACE_MS * 6) / TICK_MS))) {
        becomeStuck(owner, 'Claude is not moving past its first screens', tailOf(cap.stdout));
        return;
      }
    } else {
      owner.sameTicks = 0;
    }
  } else {
    owner.sameTicks = 0;
  }
  owner.lastSig = sig;

  /**
   * ⚠️ #727 item 4 / #897: THE CONFIG OUTRANKS THE SCREEN HERE TOO, not just
   * in the unknown-escalation arm above. A completed sign-in whose pane
   * never redraws to a recognised 'login-done'/'repl' screen within this
   * driver's own window (Josh, #897: "the page kept showing 'Enter the code
   * from your email'"... though the account had in fact been added in the
   * background) was invisible to every tick that landed here, because
   * browser-open and awaiting-code were the two screens this outranking
   * check was never wired into. Checked first, on every tick, before
   * anything the switch below does with the pane text and before the
   * abandoned-leg expiry just below it -- so within any ONE tick, a landed
   * sign-in is always seen before its own expiry clock could fire on that
   * same tick. Residual, accepted, and inherent to a poll-based driver: a
   * sign-in that completes in the ~TICK_MS gap between one negative check
   * and the next is not yet visible when the NEXT tick runs its check, the
   * same granularity every other becomeStuck() trigger in this file already
   * accepts. At a 15-minute bound that window is a small fraction of a
   * percent of the whole wait, not eliminated but not worth adding
   * cross-tick bookkeeping to shrink further.
   */
  if (seen.kind === 'browser-open' || seen.kind === 'awaiting-code') {
    /* #1937/#2645: these screens appear BEFORE a login completes, so for a needsLogin
       flow (a re-auth OR a present-but-dead credential) the only "connected" the file
       can report here is the STALE one from flow start -- finishing on it kills the
       still-running `claude auth login` and reports success with no credential
       repaired. Require login-done first whenever needsLogin; a flow with no login to
       run (a fresh machine, file starts signed-out) is unchanged. */
    if (!owner.needsLogin || owner.sawLoginDone) {
      const sub = subscription.check(owner.configDir ? { configDir: owner.configDir } : undefined);
      if (sub.state === subscription.STATE.CONNECTED) {
        await finishConnected(owner, sub);
        return;
      }
    }
    /**
     * ⚠️ #727 item 4: AN ABANDONED BROWSER LEG shows the exact same pane
     * text a genuinely slow person also shows, so only elapsed time can
     * tell them apart (see ABANDONED_SIGNIN_MS above). Set the first tick
     * this stage is seen, reset on every code actually submitted
     * (submitCode() clears it) so someone genuinely retrying wrong codes is
     * never punished for staying engaged, and cleared entirely once the
     * flow moves on (the `else` branch below).
     *
     * ⚠️ ONE CLOCK FOR BOTH SCREENS, DELIBERATELY -- this `if` covers
     * browser-open AND awaiting-code together, so the budget is 15 minutes
     * for the WHOLE wait on the browser, not 15 minutes at each stage
     * separately. A fresh review named this directly: someone who spends 10
     * minutes on a slow OAuth/2FA leg has only 5 left once they reach the
     * paste-code screen. Accepted as-is -- the alternative (two independent
     * clocks) would let a person legitimately sit for up to 30 minutes
     * total, and 15 already matches this codebase's own definition of dead
     * for a parked flow (DEAD_BOUND_MS). If that combined budget turns out
     * too tight in practice, ABANDONED_SIGNIN_MS is the one number to raise.
     */
    if (!owner.browserWaitSince) owner.browserWaitSince = Date.now();
    if (Date.now() - owner.browserWaitSince > ABANDONED_SIGNIN_MS) {
      /* ⚠️ TRUE OF THIS WINDOW, NOT OVERCLAIMED ACROSS THE WHOLE FLOW: every
         submitted code resets browserWaitSince (see above), so reaching
         here always means nothing was submitted in the final window -- but
         `owner.codeTyped` (set once a code is ever accepted for typing,
         used identically by the rejection-message logic below) still
         remembers whether an EARLIER code was tried and rejected before the
         person gave up. "No code was entered" would overstate a flow that
         had some real engagement earlier. */
      becomeStuck(owner,
        seen.kind === 'awaiting-code'
          ? (owner.codeTyped
            ? 'the code entered did not work, and no other code was entered before this sign-in expired'
            : 'no code was entered for this sign-in, so it expired')
          : 'this sign-in was not finished in the browser, so it expired',
        tailOf(cap.stdout));
      return;
    }
    /* ⚠️ NOT reset on 'blank' -- a blank capture is a legitimate transient
       between screens (this file's own existing rule for blankTicks just
       below), and browser-open is itself an ANIMATED screen (a spinner
       frame), so a mid-repaint/mid-animation capture landing blank while
       genuinely still parked here must not wipe the clock. 'unknown' never
       reaches this line at all (it returns earlier, above), so only a
       screen that is GENUINELY something else -- real forward progress --
       clears the timer. */
  } else if (seen.kind !== 'blank') {
    owner.browserWaitSince = null;
  }

  switch (seen.kind) {
    case 'blank':
      /**
       * ⚠️ A PERMANENTLY BLANK PANE IS AN ANSWER TOO. Blanks are legitimate
       * between screens, so the grace is generous -- but a Claude that clears
       * the screen and hangs must not leave "Getting the sign-in ready" on
       * screen forever, which is progress nobody is producing.
       */
      owner.blankTicks = (owner.blankTicks || 0) + 1;
      // 4.5x the unknown grace (45s in production): blanks are legitimate
      // between screens, so the bound is generous -- but it exists.
      if (owner.blankTicks > Math.max(5, Math.ceil((UNKNOWN_GRACE_MS * 4.5) / TICK_MS))) {
        // The sentence claims only what THIS flow observed: "never drew" is
        // false once any screen was recognised earlier in the flow.
        becomeStuck(owner, owner.everSaw
          ? 'the sign-in window went blank and stayed blank'
          : 'Claude never drew its sign-in screen', 'the window stayed blank');
      }
      return;
    case 'theme':
      if (owner.acted !== sig) {
        if ((owner.kindActions || 0) >= 20) {
          becomeStuck(owner, 'Claude keeps asking to continue and never moves on', tailOf(cap.stdout));
          return;
        }
        owner.kindActions = (owner.kindActions || 0) + 1;
        owner.acted = sig;
        await owner.signinHost.sendEnter();
      }
      return;
    case 'login-method':
      if (owner.acted !== sig) {
        if ((owner.kindActions || 0) >= 20) {
          becomeStuck(owner, 'Claude keeps asking to continue and never moves on', tailOf(cap.stdout));
          return;
        }
        owner.kindActions = (owner.kindActions || 0) + 1;
        owner.acted = sig;
        // Option 1, "Claude account with subscription", is already selected.
        await owner.signinHost.sendEnter();
      }
      return;
    case 'browser-open':
      /**
       * ⚠️ NEVER BACKWARDS. The paste screen contains the "Use the url
       * below" line too, so a mid-repaint capture missing only the prompt
       * line classifies as browser-open -- and an unconditional write here
       * regressed the phase from awaiting-code (rebuilding the panel under
       * the person's typing) and from completing (bypassing the one arm that
       * resets the typed-code guard, leaving a later code accepted but never
       * typed: a livelock only Cancel escaped). Forward from launching only;
       * anything else keeps its phase and at most gains the URL.
       */
      if (mem.phase === PHASE.SIGNIN_LAUNCHING) {
        writeState({ phase: PHASE.SIGNIN_BROWSER_OPEN, url: seen.url || null, startedOnce: true });
      } else if (seen.url && !mem.url) {
        writeState({ ...mem, url: seen.url });
      }
      /**
       * ⚠️ COMPLETING IS A PROMISE WITH A DEADLINE whatever the pane shows.
       * The 60s config wait only ticked in the login-text branch, so a CLI
       * wedged on this frame after a code was typed left "Finishing the
       * sign-in" painted forever. Same counter, same honest exit.
       */
      if (mem.phase === PHASE.SIGNIN_COMPLETING) {
        owner.waitTicks = (owner.waitTicks || 0) + 1;
        if (owner.waitTicks > Math.ceil(60000 / TICK_MS)) {
          becomeStuck(owner, 'Claude says it signed in, but we cannot see the connection yet',
            'the settings file has not caught up; Check again in a moment, or try once more');
        }
      }
      return;
    case 'awaiting-code': {
      /**
       * ⚠️ A PASTE PROMPT AFTER A CODE WAS TYPED MEANS THE CODE DID NOT TAKE.
       * Without this arm the phase sat at `signin-completing` forever while
       * the terminal literally asked for another code and `submitCode`
       * refused to accept one -- "Finishing the sign-in…" on a screen nobody
       * was finishing, the exact shape this codebase bans. The grace covers
       * the CLI's processing time (the prompt stays up briefly after Enter).
       */
      if (mem.phase === PHASE.SIGNIN_COMPLETING) {
        owner.rejectTicks = (owner.rejectTicks || 0) + 1;
        if (owner.rejectTicks > Math.max(3, Math.ceil(6000 / TICK_MS))) {
          owner.rejectTicks = 0;
          owner.lastActed = null;   // a new code may be typed
          // ⚠️ The completing-wait counters too: without these, the 60s
          // config wait and the 8s REPL bound were budgets per FLOW, not per
          // attempt, and a retried sign-in could be declared stuck early.
          owner.waitTicks = 0;
          owner.replTicks = 0;
          owner.rejectCount = (owner.rejectCount || 0) + 1;
          writeState({
            phase: PHASE.SIGNIN_AWAITING_CODE,
            url: seen.url || mem.url || null,
            /**
             * ⚠️ Two ways to arrive here, two different true sentences --
             * and a SECOND rejection gets a THIRD, because the page repaints
             * (and a screen reader re-announces) only when the sentence
             * changes: an identical retry failure would otherwise show and
             * say nothing at all.
             */
            because: !owner.codeTyped
              ? 'the sign-in did not finish on its own, so paste the code from your browser here'
              : (owner.rejectCount > 1
                ? 'that code still did not work; make sure you are copying the newest one'
                : 'that code did not work, so check it and paste it again'),
            startedOnce: true,
          });
        }
        return;
      }
      owner.rejectTicks = 0;
      if (mem.phase !== PHASE.SIGNIN_AWAITING_CODE) {
        // Entering the paste prompt fresh: any stale typed-code guard from a
        // path that bypassed the rejection arm must not eat the next code.
        owner.lastActed = null;
        writeState({ phase: PHASE.SIGNIN_AWAITING_CODE, url: seen.url || mem.url || null, startedOnce: true });
      } else if (seen.url && !mem.url) {
        // The URL can render a capture-tick later than the prompt; without
        // this the fallback link never surfaces for the whole phase.
        writeState({ ...mem, url: seen.url });
      }
      if (owner.pendingCode && owner.lastActed !== 'code') {
        owner.lastActed = 'code';
        owner.codeTyped = true;
        const code = owner.pendingCode;
        owner.pendingCode = null;
        const sent = await owner.signinHost.sendCode(code);
        // ⚠️ The one post-await write in this module that shipped WITHOUT the
        // owner re-check: a cancel landing between the sends and this line
        // overwrote the person's IDLE with a driverless "completing" record
        // that nothing would ever advance.
        if (driver !== owner) return;
        if (!sent.ok) {
          becomeStuck(owner, 'we could not type the code into the sign-in. Try again to start a new sign-in',
            null, techOf(sent));
          return;
        }
        writeState({ phase: PHASE.SIGNIN_COMPLETING, url: mem.url || null, startedOnce: true });
      }
      return;
    }
    case 'login-done':
    case 'press-enter':
    case 'repl': {
      /**
       * ⚠️ THE FINISH LINE IS THE CONFIG, NOT THE TEXT. `check()` fresh, not a
       * cached variant: the cache (the status tick reads `checkMachine()`, #2130;
       * `checkCached()` is its single-account sibling) exists for the 5-second
       * poll, and here a stale `none` would hold the screen at "completing" after
       * the login already landed.
       */
      const sub = subscription.check(owner.configDir ? { configDir: owner.configDir } : undefined);
      /**
       * ⚠️ "ASKS FOR ENTER" IS A PROPERTY OF THE TEXT, NOT OF THE VERDICT.
       * The real post-login screen says BOTH "Login successful" and "Press
       * Enter to continue", and classifies as login-done (the further state)
       * -- so a guard keyed on kind === 'press-enter' never fired on the very
       * screen that asks, and the walk-forward this comment promises never
       * happened.
       */
      const asksEnter = /Press Enter to continue/i.test(cap.stdout);
      if (sub.state === subscription.STATE.CONNECTED) {
        // Claude may still be mid-onboarding in the pane (security notes and
        // the like). Walk it forward so the NEXT run of claude -- an agent's
        // first start -- does not begin at a screen nobody is watching.
        if (asksEnter && owner.acted !== sig) {
          if ((owner.kindActions || 0) >= 20) {
            becomeStuck(owner, 'Claude keeps asking to continue and never moves on', tailOf(cap.stdout));
            return;
          }
          owner.kindActions = (owner.kindActions || 0) + 1;
          owner.acted = sig;
          await owner.signinHost.sendEnter();
          return;
        }
        // ⚠️ Its OWN counter: sharing it with the config-catch-up wait meant
        // a late-flipping config finished on the next tick and killed the
        // session mid-onboarding, skipping the walk-forward this comment
        // promises.
        /* #1937/#2645: the THIRD file-outranks-screen finish, and the same stale-file
           hazard as the two arms above -- and BOTH its disjuncts must require login
           evidence for a needsLogin flow, not just the settleTicks one.
           - `repl`: for a flow with NO login to run (a fresh sign-in that landed, or a
             signed-in person who only needed the install and runs a BARE `claude`), a
             "? for shortcuts" REPL is a live, logged-in session and finishing is right.
             But for a needsLogin flow (a re-auth OR a present-but-dead credential, #2645)
             the launch is `claude auth login --claudeai`, which EXITS on success (the pane
             then closes and the #1922 capture-fail rescue -- keyed on a live check -- is
             what finishes it). So a REPL appearing in a needsLogin flow is NOT a completed
             login: it is auth-login failing/erroring back to a bare "Not logged in" REPL
             (the #1937 measured shape) while the config is still stale-CONNECTED from flow
             start. Finishing off that stale file would be the exact dead-credential false
             success this PR exists to kill -- connected reported over a credential that is
             still dead, and the agent then will not start.
           - `settleTicks` also fires on `press-enter`, which this file's own note (below,
             on the second `press-enter` handler) says is NOT login evidence: a pre-login
             notice screen carries no login.
           So gate the WHOLE finish on `(!owner.needsLogin || owner.sawLoginDone)`.
           owner.sawLoginDone is set whenever a real "Login successful" (login-done) screen
           appears. A flow with no login to run is unchanged (the guard is vacuously true);
           a needsLogin flow with no login evidence does not finish here and falls to the
           never-moves becomeStuck / the abandoned-signin timeout rather than false-finishing. */
        if ((seen.kind === 'repl' || (owner.settleTicks || 0) > 4)
          && (!owner.needsLogin || owner.sawLoginDone)) {
          await finishConnected(owner, sub);
          return;
        }
        owner.settleTicks = (owner.settleTicks || 0) + 1;
        return;
      }
      if (asksEnter && owner.acted !== sig) {
        if ((owner.kindActions || 0) >= 20) {
          becomeStuck(owner, 'Claude keeps asking to continue and never moves on', tailOf(cap.stdout));
          return;
        }
        owner.kindActions = (owner.kindActions || 0) + 1;
        owner.acted = sig;
        await owner.signinHost.sendEnter();
        return;
      }
      /**
       * ⚠️ LOGIN EVIDENCE CAN ARRIVE FROM ANY SIGN-IN PHASE, not just after a
       * pasted code -- the browser flow can complete on its own. Without
       * this, "Login successful" seen while the phase was still
       * `signin-browser-open` fell into no arm at all and the driver looped
       * forever at "will notice when it is done", noticing nothing.
       *
       * ⚠️ AND "Press Enter to continue" ALONE IS NOT LOGIN EVIDENCE: a
       * pre-login announcement screen carries no login at all, and advancing
       * on it painted "Finishing the sign-in" before sign-in began. Only the
       * screens that SAY logged-in (login-done, or a live REPL) advance.
       */
      if ((seen.kind === 'login-done' || seen.kind === 'repl')
        && (mem.phase === PHASE.SIGNIN_BROWSER_OPEN || mem.phase === PHASE.SIGNIN_AWAITING_CODE
          || mem.phase === PHASE.SIGNIN_LAUNCHING)) {
        // A code accepted moments before the browser finished on its own
        // must not be typed unprompted if the prompt ever comes back.
        owner.pendingCode = null;
        writeState({ phase: PHASE.SIGNIN_COMPLETING, url: mem.url || null, startedOnce: true });
        return;
      }
      if (mem.phase === PHASE.SIGNIN_COMPLETING) {
        /**
         * ⚠️ A REPL WITHOUT A READABLE SUBSCRIPTION IS AN ANSWER, not a wait
         * state: Claude is running and signed in as far as it is concerned,
         * and our reader cannot confirm the plan. Waiting the full minute is
         * for the settings file catching up after a login; a live REPL means
         * it already wrote what it was going to write.
         */
        if (seen.kind === 'repl') {
          owner.replTicks = (owner.replTicks || 0) + 1;
          if (owner.replTicks > Math.max(3, Math.ceil(8000 / TICK_MS))) {
            /**
             * ⚠️ TWO DIFFERENT TRUE SENTENCES. `none` here is POSITIVE
             * knowledge -- a signed-in free plan, likely the most common
             * way a machine with a config reaches this flow at all -- and
             * for that person "we could not confirm" misstates what is
             * known, and the Terminal way out cannot help (the CLI is
             * already signed in). `unknown` is the genuine cannot-confirm.
             * 📌 #1570: the Terminal remedy is DESCRIBED rather than quoted,
             * because no code emits that sentence - the quoted version was a
             * paraphrase, and its only hit in the tree was this comment. The
             * neighbouring "we could not confirm" keeps its quote marks because
             * it IS emitted verbatim. Quote exactly, or do not use quote marks.
             */
            if (sub.state === subscription.STATE.NONE) {
              becomeStuck(owner, 'this computer is signed in to Claude, but on a plan without a subscription',
                'agents need a subscription to think with; upgrade at claude.ai, then press Try again');
            } else {
              becomeStuck(owner, 'Claude looks signed in here, but we could not confirm a subscription',
                sub.because || 'the settings on this computer do not say which plan it is on');
            }
            return;
          }
        }
        // Text says logged in but the config has not flipped yet; give it a
        // bounded wait rather than forever. Its OWN counter, distinct from
        // the post-connected settle above.
        owner.waitTicks = (owner.waitTicks || 0) + 1;
        if (owner.waitTicks > Math.ceil(60000 / TICK_MS)) {
          becomeStuck(owner, 'Claude says it signed in, but we cannot see the connection yet',
            'the settings file has not caught up; Check again in a moment, or try once more');
        }
      }
      return;
    }
    default:
  }
}

async function finishConnected(owner, sub) {
  if (driver !== owner) return;
  const d = driver;
  driver = null;
  /* Same ownership rule as becomeStuck: the verdict names the owner's
     account, whatever the module variable says by now. */
  flowDir = owner.configDir || null;
  if (d && d.timer) clearInterval(d.timer);
  const memBefore = mem;
  // #5018: the login landed whatever happens to the record below, so the login dates are read again either way.
  try { loginexpiry.loginChanged(); } catch { /* never breaks the flow */ }
  await killSession(owner);
  // ⚠️ The one write that crossed an await unguarded: a fresh START owns the
  // record now (driver set), and a CANCEL that landed inside the kill above
  // wrote its own record (mem replaced -- writeState swaps the object, so
  // identity detects it where a null driver cannot). Either way the stale
  // CONNECTED stays unwritten; the reader answers connected on the next ask.
  if (driver || mem !== memBefore) return;
  writeState({ phase: PHASE.CONNECTED, plan: sub.plan || null, startedOnce: true });
}

/**
 * Whether the stuck screen's one way out is actually available: is there a
 * Claude binary on this Mac that we could run.
 *
 * 🛑 THIS IS A FUNCTION BECAUSE A REGION CANNOT BE GUARDED, AND THAT COST SIX
 * ATTEMPTS TO ESTABLISH (#1592). It was four lines inline in `becomeStuck`, and
 * the test guarding it had to bound a region of a mutable function. A region has
 * two edges and each one was independently wrong:
 *
 * 📌 THE THREE-ROW TABLE OF FAILED REGION BOUNDS THAT USED TO SIT HERE NOW LIVES IN
 * ONE PLACE ONLY: engine.runnable-not-directory.test.js, beside the arm it justifies.
 * ⚠️ It was in BOTH files and THE TWO COPIES HAD ALREADY DIVERGED IN WORDING ("however
 * the region was bounded" against "at any boundary"). That is the same
 * two-copies-of-one-fact defect as the resolution rule above, in the same file, found
 * by a later reviewer after that one was fixed.
 *
 * ⇒ Every fix moved one edge and exposed the other. As one expression in one
 * function there is nothing to bound: the test asserts this call site exactly,
 * and asserts the BEHAVIOUR of this function against a real directory. A
 * behavioural arm is the only kind that has reliably survived review here.
 *
 * ⚠️ THE TRY IS LOAD-BEARING AND MUST STAY. `resolveBin('claude')` can throw
 * (it derives a home directory and joins paths before it ever asks about the
 * file), and this used to say `claudeBinPath()` calls the resolver, which was
 * true until this function stopped calling claudeBinPath in the same commit that
 * removed the double resolution. The substance held and the named mechanism did
 * not, in the docblock a maintainer reads BEFORE touching the try.
 *
 * Separately, and this is the load-bearing half: `becomeStuck`'s docblock promises
 * any error answers FALSE. Hoisting the resolution out of the try lets the throw escape
 * becomeStuck entirely, so `writeState` never runs and the person is left on no
 * screen at all. Mona Lisa found that; two blind reviewers hit it on her branch.
 *
 * 📌 Asked through `runnableCandidate` (the same loop `isRunnable` answers with), never through
 * a raw execute-permission check, which SUCCEEDS ON A DIRECTORY and is the whole of #1592.
 *
 * win32-signin-web-copy: the resolution and its try live in claudeRunnableFile, so becomeStuck
 * resolves ONCE and hands the one file to both this and windowsClaudeSigninCommand. Called with
 * no argument, this still resolves for itself.
 */
function claudeHatchAvailable(claudeFile = claudeRunnableFile()) {
  return Boolean(claudeFile);
}

/**
 * The Claude Code file this PC would run, or null on any error (the try is load-bearing, see
 * claudeHatchAvailable above).
 */
function claudeRunnableFile() {
  try {
    /* ONE RESOLUTION, per the resolution rule at the head of this file: the presence the stuck
       screen is gated on and the file the Windows line names both come off this answer.
       `resolveBin` is still looked up late, so the throw-escapes arm is unaffected. */
    const runners = require('./runners');
    return runners.runnableCandidate(runners.resolveBin('claude').bin);
  } catch {
    return null;
  }
}

/**
 * win32-signin-web-copy: the PowerShell line the Windows stuck card offers for `claudeFile` (the
 * one resolution becomeStuck made), or null: not Windows, no file, a script-only install, or any
 * error. The page shows the hatch only when this line and canRunClaude are both there.
 *
 * ⚠️ NOT PATH. `claude` typed into PowerShell resolves through PATH, and resolveBin looks at a
 * file, so the line names the file.
 */
function windowsClaudeSigninCommand(claudeFile) {
  if (signinPlatform() !== 'win32' || !claudeFile) return null;
  try {
    return require('./win32signin').signinLineForClaudeFile(claudeFile);
  } catch {
    return null;
  }
}

/**
 * `because` and `tail` are shown to the person: `tail` only ever holds Claude's own screen or a sentence of ours.
 * `tech` is what a program said to us (tmux, the installer, the system). It is never stored or served: it goes to the
 * board's log, cleaned like the tail, so a person stuck at sign-in never reads "no server running on ..." (#11159).
 */
function becomeStuck(owner, because, tail, tech) {
  /**
   * ⚠️ ONLY THE OWNING FLOW MAY DECLARE ITSELF STUCK. Every path that lands
   * here crossed an `await`, and during it the flow may have been CANCELLED
   * (driver null) or REPLACED by a fresh start (driver is somebody else). A
   * person who deliberately cancelled must not later find a STUCK record
   * written by the very request their cancel aborted, and a stale flow's
   * failure must never tear down the healthy flow that superseded it --
   * existence checks cannot tell those apart; identity can.
   */
  if (!driver || driver !== owner) return;
  const d = driver;
  driver = null;
  /* The STUCK verdict below is about the OWNER's account; the module
     variable may have been re-aimed by a raced start while this flow was
     parked on the await that brought it here. */
  flowDir = owner.configDir || null;
  if (d && d.timer) clearInterval(d.timer);
  abortAllRequests();   // #3229: aborts the single stream AND every parallel segment
  if (activeChild) { try { activeChild.kill(); } catch { /* already exited */ } activeChild = null; }
  killSession(owner); // fire-and-forget: neither host's kill ever rejects
  /**
   * 🛑 WHETHER THERE IS ANYTHING TO RUN, ASKED OF THE DISK, RECORDED HERE.
   *
   * The stuck screen offers one way out: *"open Terminal, type `claude`, and
   * follow its sign-in"*. **Three of the five ways to get stuck mean that
   * program was never installed** — the download failed, the binary is not where
   * it should be, or the install step (which IS the PATH step) did not finish.
   * So the screen where somebody is most stuck tells them to run something that
   * answers `command not found` (#205).
   *
   * ⚠️ ASKED OF THE DISK, NEVER INFERRED FROM WHICH CAUSE FIRED. Keying on the
   * branch infers the binary's existence from the code path we happened to take,
   * which is a second derivation of a fact the filesystem already holds — and it
   * would be wrong for the case where a download succeeded and something else
   * broke afterwards.
   *
   * 📌 The failure direction is chosen: any error answering FALSE, so an
   * unreadable machine withholds the suggestion rather than offering one that
   * cannot work. A missing way out is a smaller harm than a way out that fails
   * in front of somebody already stuck.
   */
  if (tech) logStuck(because, tech);
  const claudeFile = claudeRunnableFile();
  tail = stuckTail(tail);   // cleaned before it is stored; its own statement, the line below is pinned whole by a test
  writeState({ phase: PHASE.STUCK, because, tail: tail || null, startedOnce: true, canRunClaude: claudeHatchAvailable(claudeFile), claudeSigninCommand: windowsClaudeSigninCommand(claudeFile) });
}

/**
 * The user pasted a code. Accepted only while the terminal is actually
 * waiting for one; anything else is refused with the reason, because typing
 * into a screen that is not asking is how a driver corrupts a flow.
 */
function submitCode(code) {
  // `kind` lets the route pick the right refusal status: 'state' conflicts
  // are 409s (right code, wrong moment); 'format' is a 400 (bad input).
  if (!driver) {
    /**
     * ⚠️ THE FOREIGN-FLOW SENTENCE MUST BE TRUE. state() on this server
     * reports the other server's live paste prompt, so the UI renders a
     * paste box -- and "the sign-in is not running" is then false. Say what
     * is actually happening and where the code has to go.
     */
    if (foreignLiveFlow(readPersisted())) {
      return {
        ok: false,
        kind: 'state',
        because: 'this sign-in is running under another Kosmos window on this computer, so paste the code there',
      };
    }
    return { ok: false, kind: 'state', because: 'the sign-in is not running, so there is nowhere to put that code' };
  }
  if (mem.phase !== PHASE.SIGNIN_AWAITING_CODE) {
    return { ok: false, kind: 'state', because: 'Claude is not asking for a code right now' };
  }
  if (!validCode(code)) {
    return { ok: false, kind: 'format', because: 'that does not look like a sign-in code' };
  }
  driver.pendingCode = code;
  // #727 item 4: a code actually submitted is evidence the person is still
  // there, so the abandoned-leg clock (see ABANDONED_SIGNIN_MS) re-arms
  // fresh from this moment rather than counting a retry against them.
  driver.browserWaitSince = null;
  return { ok: true };
}

/** Stop everything, clean up everything we made, own nothing half-claimed. */
async function cancel() {
  /**
   * ⚠️ NOT OURS TO CANCEL. `state()` deliberately reports a second server's
   * live flow as it stands; a cancel POSTed to THIS server must then refuse
   * to kill that flow's session, sweep its downloads, and write IDLE over
   * its record -- otherwise the reporting side supports a scenario the
   * destructive side corrupts. With no local driver, a fresh mid-flight
   * record from a live foreign pid stays that flow's property. (A dead or
   * stale record still gets cleaned: that is the orphan case cancel exists
   * for.)
   */
  if (!driver) {
    // Read ONCE: the owning process can replace the file between two reads,
    // and a second read coming back null would throw inside publicView.
    const disk = readPersisted();
    if (foreignLiveFlow(disk)) return publicView(disk);
  }
  const d = driver;
  driver = null;
  /* The idle record cancel writes below is nobody's flow; a lingering
     account name on it would be a label with no referent. (A successor
     start parked pre-claim during the kill below can re-aim flowDir
     before that write lands; the stamp is then transient and the
     successor's own first write corrects it, while a successor that has
     CLAIMED the driver stops the write entirely via the guard below.) */
  flowDir = null;
  if (d && d.timer) clearInterval(d.timer);
  abortAllRequests();   // #3229: aborts the single stream AND every parallel segment
  if (activeChild) { try { activeChild.kill(); } catch { /* already exited */ } activeChild = null; }
  await killSession(d);
  /**
   * ⚠️ A FRESH FLOW MAY HAVE STARTED DURING THE AWAIT ABOVE. Everything past
   * this line belongs to whoever owns `driver` NOW: sweeping the downloads
   * dir would delete the new flow's in-flight .part, and writing IDLE would
   * clobber its live record. The new flow owns the state; this cancel is
   * done. (Residual, documented: the killSession above may have killed a
   * session the new flow just made -- its driver then reports "the sign-in
   * window closed", an honest failure, never silent corruption.)
   */
  if (driver) return state();
  try {
    /**
     * ⚠️ Partials AND finished downloads. A verified binary is only useful to
     * the flow that fetched it; after a cancel it is 281MB of somebody's disk
     * spent on a thing they said no to.
     */
    const dir = path.join(store.ROOT, 'downloads');
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith('.part') || f.startsWith('claude-')) fs.unlinkSync(path.join(dir, f));
    }
  } catch { /* nothing to clean */ }
  // publicView like every other exit: the raw record carries pid/updatedAt/
  // startedOnce, which no HTTP answer elsewhere leaks.
  return publicView(writeState({ phase: PHASE.IDLE, startedOnce: true }));
}

/** Tests only: forget everything without touching disk records. */
function resetForTests() {
  execImpl = execFile;   // kosmos#9604: a test's fake program call never leaks into the next (dry-run is left as it
                         // was: suites that run their own stand-in binaries rely on a reset not turning it on)
  linuxTmuxMemo = null;   // #5419: the Linux tmux pick is held 30 s; a reset clears it like every other piece of state
  refreshExpiryReader = null; // #3326: a test's fake keychain reader never leaks into the next
  if (driver && driver.timer) clearInterval(driver.timer);
  driver = null;
  activeRequest = null;
  activeChild = null; // a stale handle must not be killable by the next test's flow
  /* The Windows host's program belongs to the flow just forgotten. The platform and
     force pins are left alone: a suite sets them once for its whole file. */
  if (windowsSigninHost) { windowsSigninHost.kill(); windowsSigninHost = null; }
  mem = { phase: PHASE.IDLE };
  /* ⚠️ The probe cache belongs to the ONE documented reset seam, not to a second
     one beside it. A partial reset is worse than none: the stale verdict it would
     carry into the next arm can be the harmful `false`, and the arm would pass.
     The generation bump is what stops an IN-FLIGHT probe landing after this. */
  probeGeneration += 1;
  probeCache = null;
  probeInFlight = null;
}

module.exports = {
  setMuslDetectForTests,
  detectMusl,   // #5419: pure, so each branch is tested
  readReportQuietly, tmuxBinPath, tmuxArgv, runForTests: run, setExecForTests, tmuxMissingOnLinux, tmuxMissingForSignin, setTmuxCheckForTests,   // #5419: tested directly
  muslLibsPresent, muslLibsMissing, setMuslLibsCheckForTests,   // #5419 review 24
  setRefreshExpiryReader, // #3326 test seam
  PHASE, SESSION, ACTIVE_PHASES,
  state, publicView, start, submitCode, cancel,
  classifyPane, extractOauthUrl, tailOf, validCode, redirectDowngrades,
  tmuxSigninHost, stuckTail /* for their test */,
  download, platformKey, installEnvFor, installClaudeCode,
  setRunner, setDryRun, setTickInterval, setUnknownGrace, setAbandonedSigninMs, setFreshnessForTests, resetForTests,
  STATE_FILE,
  willInstall, setProbeTtlForTests, claudeHatchAvailable,
  setSigninPlatformForTests, setWindowsSigninHostForTests, WINDOWS_SIGNIN_HOST_ENABLED, WINDOWS_SIGNIN_UNAVAILABLE_BECAUSE,
};
