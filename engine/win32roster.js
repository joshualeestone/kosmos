'use strict';
/**
 * The win32 roster provider: the Windows source for `status.setPaneSource` (#570).
 *
 * On a Mac the roster comes from `tmux list-panes` formatted as PANE_COLUMNS.
 * Windows has no tmux. `claude agents --json` is the server-invokable
 * replacement (windows-orchestrator proved it on the box, and it needs no
 * running agent): it lists the machine's Claude sessions with
 * { pid, cwd, kind, startedAt, sessionId, name, status }. This module turns that
 * JSON into the exact PANE_COLUMNS tab-separated text `status.parsePanes`
 * already reads, so the entire engine ownership + classification path is reused
 * UNCHANGED behind the source seam ("replaces where the TEXT comes from, never
 * what is done with it").
 *
 * 🛑 TWO FAIL-CLOSED PROPERTIES, because `claude agents --json` lists EVERY
 * Claude session including the operator's own, and the board must manage only
 * Kosmos's:
 *   1. EMIT ONLY RECORDED SESSIONS. A row is produced only for a live session
 *      whose sessionId is in `win32sessions` (the Kosmos-created record). An
 *      unrecorded session -- the operator's own -- is never emitted, so no code
 *      path on the board ever touches it.
 *   2. command = "claude.exe", NOT a version string. `status.isClaudeCommand`
 *      accepts "claude.exe" so an emitted row classifies as a real agent
 *      (typeable / restartable), but `status.isNativeClaude` matches ONLY a
 *      three-segment version (e.g. 2.1.212), so the ownership PROCESS arm
 *      (`isNativeClaude(command)`) does NOT fire on a synthesized row.
 *
 * 🛑 PROPERTY 1 IS THE LOAD-BEARING ONE; PROPERTY 2 IS NOT AN INDEPENDENT
 * BACKSTOP. It is tempting to say "even if an unrecorded row were emitted, the
 * process arm could not claim it, so property 2 alone is a safety net." That is
 * FALSE, and stating it would invite someone to lean on property 2. `isNamedOurs`
 * has a legacy arm that matches a session NAME ending in `-discord`, entirely
 * independent of the claim column and of the command -- so an unrecorded row
 * named `*-discord` with an empty claim WOULD read as ours despite property 2.
 * Property 2 defeats only the isNativeClaude PROCESS arm; it does not neutralize
 * the `-discord$` NAME arm. What actually closes the hole is property 1: an
 * unrecorded session is never emitted at all, so no such row exists to be claimed
 * by any arm. Operator `claude agents --json` sessions are named like `example-d2`,
 * not `*-discord`, so this is not reachable today -- but the guarantee is
 * property 1, and property 2 is a defense-in-depth that narrows, not closes.
 *
 * ⚠️ A read failure returns NULL, never "". `listPanes` treats null as "we could
 * not see what is running" and refuses honestly, exactly as a failed
 * `tmux list-panes` does. Returning "" would report an empty machine off a look
 * that never happened -- the false-zero this whole module family exists to stop.
 */
const { execFileSync } = require('node:child_process');
const win32sessions = require('./win32sessions');
const win32codexlive = require('./win32codexlive');

/* The synthesized command. See the header: classifies as a Claude agent via
   isClaudeCommand, but is NOT a version string, so the ownership process arm
   (isNativeClaude) stays off and the claim is the sole ownership evidence. */
const WIN32_COMMAND = 'claude.exe';

/**
 * Is this a pane this roster emitted? The ONE test for the mark above, owned by
 * the module that stamps it, so `status.classify`'s win32 arm and the card's
 * `reachedByChannel` (#570 7c-4) cannot come to disagree about which agents are
 * Windows agents.
 */
function isWin32Pane(pane) {
  return Boolean(pane) && pane.command === WIN32_COMMAND;
}

/* A tab or newline in a field would break the PANE_COLUMNS framing (tab-separated,
   one row per line). Agent names from `claude agents --json` do not contain them,
   but a field is caller-external text, so flatten defensively rather than smuggle
   a row break. */
function flat(v) {
  return String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ');
}

/* #5949: WHY a read failed, in words for an agent's log, so a card that falls to "Can't tell" can be looked up
   afterwards. Each answer carries its own cause ({ value, why } inside this module, a second callback argument from
   the async reader); there is no shared "last problem", so no read can carry another read's why. The public
   readers still answer only the array or null, so every caller's contract is unchanged. */
const READ_TIMEOUT_MS = 15000;
/* The error shapes, measured with this runtime's node on Windows (2026-10-12): a sync timeout is code ETIMEDOUT with
   signal SIGTERM, but a sync buffer overflow is ALSO signal SIGTERM (code ENOBUFS), so the signal alone does not mean
   a timeout; async, a timeout is killed:true with code null and an overflow is ERR_CHILD_PROCESS_STDIO_MAXBUFFER. An
   exit is status N (sync) or code N (async). So the buffer arm comes first and the timeout arm names its own shapes. */
function problemOf(err) {
  if (!err) return null;
  if (err.code === 'ENOBUFS' || err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'the status read answered with more text than it can hold';
  if (err.code === 'ENOENT') return 'Claude Code could not be started to ask (ENOENT)';
  if (err.code === 'ETIMEDOUT' || err.killed === true) return 'the status read timed out after ' + Math.round(READ_TIMEOUT_MS / 1000) + ' s';
  if (Number.isInteger(err.status)) return 'the status read failed (claude exited with code ' + err.status + ')';
  if (Number.isInteger(err.code)) return 'the status read failed (claude exited with code ' + err.code + ')';
  return 'the status read failed (' + String((err && err.code) || 'unknown') + ')';
}
/** `out` parsed: { value: the array, why: null }, or { value: null, why } (#5949). */
function parseAnswer(out) {
  let parsed;
  try { parsed = JSON.parse(out); } catch { return { value: null, why: 'the status read answered with something that is not JSON' }; }
  if (!Array.isArray(parsed)) return { value: null, why: 'the status read answered with something other than a list' };
  return { value: parsed, why: null };
}
const NOT_FOUND = 'Claude Code could not be found to ask';

/**
 * Default exec: run `claude agents --json` and parse it. Returns the array, or
 * null on ANY failure (claude missing, non-zero exit, unparseable) so the caller
 * refuses honestly. Never throws.
 */
function defaultRun() { return readList().value; }

/** #5949: `defaultRun` with its cause: { value, why }, `why` null exactly when `value` is the array. Never throws. */
function readList() {
  let out;
  try {
    // Resolve `claude` through the codebase's ONE runner-resolution seam
    // (engine/runners.resolveBin) so the AGENT_WORKFORCE_CLAUDE_BIN sandbox
    // override is honoured, exactly like every other claude invocation
    // (connect/create/machine/subscription) rather than a second bare `claude`.
    let bin;
    try { bin = require('./runners').resolveBin('claude').bin; } catch { return { value: null, why: NOT_FOUND }; }
    // ⚠️ maxBuffer RAISED to 16 MiB for the SAME reason machine.js:43-50 did:
    // a busy machine with many concurrent sessions makes `claude agents --json`
    // large (long cwd/name fields), and Node's 1 MiB default would make
    // execFileSync throw -> null -> the whole roster blanks on a healthy box.
    out = execFileSync(bin, ['agents', '--json'], { encoding: 'utf8', timeout: READ_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 });
  } catch (err) {
    return { value: null, why: problemOf(err) };
  }
  return parseAnswer(out);
}

/* The same read as `defaultRun`, without blocking: the child runs while the board
   goes on answering. Calls back with the array, or null on any failure, exactly
   the shapes `defaultRun` returns, and (#5949) why as a second argument (null after a
   good read). Never throws. */
function defaultRunAsync(cb) {
  let bin;
  try { bin = require('./runners').resolveBin('claude').bin; } catch { cb(null, NOT_FOUND); return; }
  try {
    require('node:child_process').execFile(bin, ['agents', '--json'],
      { encoding: 'utf8', timeout: READ_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (err, out) => {
        if (err) { cb(null, problemOf(err)); return; }
        const r = parseAnswer(out);
        cb(r.value, r.why);
      });
  } catch (err) { cb(null, problemOf(err)); }
}

/* How long an answer is served as it stands, and how long past that it is still
   served while a fresh one is fetched in the background. */
const FRESH_MS = 2000;
const STALE_MS = 30000;
/* kosmos#9998: how long, and how often, cachedRun.warm reads the list in the background after the board starts.
   WARM_EVERY_MS + READ_TIMEOUT_MS < STALE_MS, so a warmed list is never too old to serve (pinned by its test). */
const WARM_MS = 120000;
const WARM_EVERY_MS = 10000;

/**
 * `claude agents --json`, read ONCE for everybody and kept for a moment.
 *
 * 🛑 THIS READ WAS THE BOARD'S WHOLE WAIT ON WINDOWS. Measured on the fleet box:
 * the call costs ~230ms, and a DM send made THREE of them back to back (the name
 * gate's `paneRoster`, the snapshot's `listPanes`, and the capture's live read),
 * a thread GET three more, and every status poll two, all synchronous on the one
 * thread that answers the page. On a weaker laptop each call is seconds, the
 * polls queue behind each other, and a person's message sat unanswered for over a
 * minute while the machine looked idle (one core busy).
 *
 * So: an answer younger than `freshMs` is served as it is. One younger than
 * `staleMs` is served too, and a fresh read starts in the BACKGROUND (one at a
 * time), so the next request gets it. Only a cold cache (the first read, or a
 * board nobody has asked for `staleMs`) reads synchronously, as before.
 *
 * ⚠️ WHAT IT COSTS: a card can trail the machine by up to one poll plus one read
 * (an agent that has just stopped still shows for a few seconds). Nothing is
 * decided off it that the next step does not check again: a send to an agent that
 * has gone is refused by its own channel, and the loops that must see a process
 * leave or arrive (`win32stop`, `win32create`) read through `win32live` with the
 * uncached `defaultRun`, not this.
 *
 * ⚠️ A FAILED READ IS KEPT AS null, never as the last good list, so "we could not
 * look" still reaches every caller as itself.
 */
function makeCachedRun(opts) {
  const o = opts || {};
  const runAsync = typeof o.runAsync === 'function' ? o.runAsync : defaultRunAsync;
  const now = typeof o.now === 'function' ? o.now : Date.now;
  const freshMs = Number.isFinite(o.freshMs) ? o.freshMs : FRESH_MS;
  const staleMs = Number.isFinite(o.staleMs) ? o.staleMs : STALE_MS;
  /* #5949: each answer keeps its own why. The default readers give it with the answer; a caller's own reader gives
     none unless the caller passes `problem` (asked right after that reader answers null), so it never borrows one. */
  const problem = typeof o.problem === 'function' ? o.problem : () => null;
  const asked = () => { try { return problem() || null; } catch { return null; } };
  const readSync = typeof o.run === 'function'
    ? () => { const value = o.run(); return { value, why: Array.isArray(value) ? null : asked() }; }
    : readList;
  const entry = (value, why) => (Array.isArray(value) ? { value, why: null }
    : { value: null, why: typeof why === 'string' && why ? why : asked() });
  let cache = null;       // { at, value, why }
  let inFlight = false;
  let waiters = [];       // kosmos#8652: refreshAsync callers waiting for the read in flight
  const release = () => { const w = waiters; waiters = []; for (const fn of w) { try { fn(); } catch { /* a waiter's own fault */ } } };
  function kick() {
    if (inFlight) return;
    inFlight = true;
    const started = now();
    try {
      runAsync((value, why) => {
        inFlight = false;
        // A synchronous read that landed while this one ran is newer; keep it.
        if (!cache || cache.at <= started) cache = { at: now(), ...entry(value, why) };
        release();
      });
    } catch { inFlight = false; release(); }
  }
  function cachedRun() {
    const t = now();
    const age = cache ? t - cache.at : Infinity;
    if (cache && age < freshMs) return cache.value;
    if (cache && age < staleMs) {
      kick();
      return cache.value;
    }
    const r = readSync();
    cache = { at: now(), ...entry(r && r.value, r && r.why) };
    return cache.value;
  }
  cachedRun.forget = () => { cache = null; };
  /* kosmos#9998: keep the list warm for the board's first minutes. Measured on the Windows box after an update's swap
     (0.8.47's real press): the boot read was older than staleMs by the first snapshot, so that snapshot took the cold,
     synchronous path and held the board's only thread for the whole READ_TIMEOUT_MS (15 s) on a slow, just-swapped
     machine. A background read (kick: one at a time, never a second reader) now starts at once and every `everyMs`
     until `forMs` has passed. everyMs plus a read that takes all of READ_TIMEOUT_MS stays under staleMs, so in that
     window a snapshot always finds a list it may serve. After it, the cache works as before (a page that polls keeps
     it fresh). The timer never keeps the process alive. `setTimer`/`clearTimer` are seams. */
  cachedRun.warm = ({ forMs = WARM_MS, everyMs = WARM_EVERY_MS, setTimer = setInterval, clearTimer = clearInterval } = {}) => {
    const started = now();
    kick();
    const timer = setTimer(() => {
      if (now() - started >= forMs) { clearTimer(timer); return; }
      kick();
    }, everyMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return timer;
  };
  /* kosmos#8652: a fresh read WITHOUT blocking the board's thread, for a caller that must see a session that has
     only just started (the first message to a new or restored agent). Resolves once a background read has landed
     (joining one already in flight); the next cachedRun() serves it. Never rejects. */
  cachedRun.refreshAsync = () => new Promise((resolve) => { waiters.push(resolve); kick(); });
  /** #5949: why the answer being served is null, or null when it is a list (or nothing was read yet). */
  cachedRun.problem = () => (cache && cache.value === null ? cache.why : null);
  return cachedRun;
}

/* The one shared reader the board's roster and live-state sources use, so a
   request that asks both pays for one read, not two. */
const cachedRun = makeCachedRun();

/* #5949: how long after its last good read the roster keeps showing the Claude agents it saw
   then, when a read fails. See `make`. */
const HOLD_MS = 15000;

/**
 * Build the paneSource function to hand to `status.setPaneSource` on win32.
 *
 * @param {object} [opts]
 * @param {() => (Array|null)} [opts.run] the `claude agents --json` reader,
 *   injectable for tests; returns the parsed array or null on failure. The
 *   default is the shared `cachedRun`, not a fresh read per call.
 * @param {{ read: () => object }} [opts.record] the ownership record (default
 *   the real win32sessions), injectable for tests.
 * @returns {() => (string|null)} a paneSource: PANE_COLUMNS text, or null on a
 *   failed look.
 */
function make(opts) {
  const run = opts && typeof opts.run === 'function' ? opts.run : cachedRun;
  const record = opts && opts.record ? opts.record : win32sessions;
  /* #3380: the codex live source, injectable for tests. */
  const codexLive = opts && typeof opts.codexLive === 'function' ? opts.codexLive : win32codexlive.liveSessions;
  const now = opts && typeof opts.now === 'function' ? opts.now : Date.now;
  const holdMs = opts && Number.isFinite(opts.holdMs) ? opts.holdMs : HOLD_MS;
  /* 🛑 #5949: ONE FAILED READ USED TO TAKE EVERY CLAUDE CARD OFF THE BOARD AT ONCE. A null
     here makes `listPanes` refuse, so the whole board said "we cannot read the agents" for a
     read that fails now and then while every agent is fine (and with a codex agent up, every
     Claude card vanished instead). So the Claude list from the last GOOD read is kept for a
     short while and used when a read fails. Each card's state is held, marked as remembered,
     by the capture (win32capture), so nothing on the board claims a fresh look.
     ⚠️ THE KIND OF STALENESS THE BOARD ALREADY ACCEPTS, A LITTLE LONGER: the shared cachedRun
     serves a list up to STALE_MS (30 s) old while it refreshes, and nothing acts on this list
     without checking again (see makeCachedRun). `lastGood.at` is when the roster LOOKED, not
     when that list was read, so the hold can stretch a stale-served list by up to `holdMs` more.
     Past `holdMs` without one good read, the null goes through exactly as before: a failure that
     lasts is said as one. */
  let lastGood = null;   // { at, agents }
  function readClaude() {
    const got = run();
    let t;
    try { t = now(); } catch { t = NaN; }
    if (Array.isArray(got)) { if (Number.isFinite(t)) lastGood = { at: t, agents: got }; return got; }
    if (lastGood && Number.isFinite(t) && t - lastGood.at >= 0 && t - lastGood.at < holdMs) return lastGood.agents;
    return got;
  }
  return function win32PaneSource() {
    const agents = readClaude();
    /* #3380: the codex live source is INDEPENDENT of `claude agents --json` -- it
       reads the ownership record and the codex supervisors' presence, never claude
       -- so it is asked whether or not the claude read succeeded. */
    let codexRows = [];
    try { codexRows = codexLive() || []; } catch { codexRows = []; }
    const claudeOk = Array.isArray(agents);
    /* 🛑 #3380 THE null IS NOW CLAUDE-ONLY, and this closes the gap the prior comment
       NAMED but left open. `null` is the load-bearing "we could not look" that makes
       the roster refuse rather than read an empty machine off a failed look -- but a
       failed CLAUDE read says nothing about CODEX, whose liveness is local and
       deterministic (win32codexlive: the record + each supervisor's presence file +
       a live pid). Refusing the WHOLE roster on a claude read failure made a running
       codex agent vanish -- no card ("Can't tell"), and undeliverable, because
       chat.deliver gates on a roster card. So we refuse ONLY when the claude read
       failed AND there is no codex agent to show; a codex agent still draws its card
       through a claude blip. The claude answer is byte-identical whenever the claude
       read SUCCEEDS (the happy path): `agents` is used exactly as before and codex is
       unioned exactly as before. */
    if (!claudeOk && codexRows.length === 0) return null;
    const claudeAgents = claudeOk ? agents : [];
    const owned = record.read();
    const lines = [];
    const COLUMNS = require('./status').PANE_COLUMNS;   // #5333: lazily, once per call (status requires this module)
    for (const a of claudeAgents.concat(codexRows)) {
      if (!a || typeof a !== 'object') continue;
      const id = a.sessionId;
      // Re-validate the live id against the SAME gate record() writes under, so the
      // record store is the sole trust root EXPLICITLY, not merely by construction.
      // Without this the loop would trust that owned's keys are all well-formed; that
      // holds today (record() enforces validId), but a hand-corrupted store plus a
      // matching live id is the one path it does not close -- e.g. JSON.parse of
      // `{"__proto__":...}` yields an OWN "__proto__" key, which validId rejects here.
      if (!win32sessions.validId(id)) continue;
      // FAIL CLOSED: emit ONLY sessions Kosmos created. An unrecorded session
      // (the operator's own) is never put on the board.
      if (!Object.prototype.hasOwnProperty.call(owned, id)) continue;
      const rec = owned[id] || {};
      // The claim must MATCH the pane's name (status.isNamedOurs), so the emitted
      // name and claim are the SAME value. Prefer the recorded name (what Kosmos
      // filed it under) and fall back to the live name.
      const name = flat(rec.name || a.name || '');
      // Re-check the name against the SAME visible-char gate record() writes under,
      // for the SAME reason validId is re-checked above: a hand-corrupted store could
      // hold a whitespace/zero-width name that a bare truthiness test (and status.js's
      // own .trim(), which does not strip U+200B) would pass, emitting a degenerate
      // invisible row that reads as ours. One definition (win32sessions.validName),
      // two call sites -- symmetric with the id gate, not a duplicated regex.
      if (!win32sessions.validName(name)) continue;
      const runner = flat(rec.runner || '');
      // pane "0.0" (one synthetic pane per session); inMode "0" (never copy-mode
      // -> typeable); command WIN32_COMMAND (agent, not process-arm-ours); claim
      // = name (ownership); title = name (state comes from the capture seam, not
      // the roster); tokenInstance empty (#5333: a Windows run's token is not stamped on a session).
      // #5333: built BY KEY from PANE_COLUMNS, not hand-typed in order: a column added before `title` (tokenInstance)
      // shifted every Windows row, putting the name in the new column and dropping the title. A column this does not
      // know is left empty (win32roster.test.js asserts every column is known here).
      lines.push(rowLine(name, runner, COLUMNS));
    }
    // Trailing newline so the last row parses like every other (matches tmux's
    // own output shape); an empty roster is a valid, readable answer (no agents),
    // which is what unblocks create's "couldn't check which agents are running".
    return lines.length ? lines.join('\n') + '\n' : '';
  };
}

/* #5333: one Windows row's fields by column key; its keys are exported (WIN32_ROW_KEYS) from the same object, so the
   test that every PANE_COLUMNS column is known reads what the row really fills. */
function win32RowValue(name, runner) {
  return { session: name, pane: '0.0', command: WIN32_COMMAND, inMode: '0', claim: name, runner, tokenInstance: '', title: name };
}
const WIN32_ROW_KEYS = Object.keys(win32RowValue('', ''));
/* kosmos#9087: one Windows row as the roster line it is emitted as (make above), so a card built for one agent while
   the roster cannot be read (status.channelCardFor) parses the same bytes a good read would have given. */
function rowLine(name, runner, columns) {
  const COLUMNS = columns || require('./status').PANE_COLUMNS;   // at call time: status requires this module
  const value = win32RowValue(name, runner);
  return COLUMNS.map((c) => (Object.prototype.hasOwnProperty.call(value, c.key) ? value[c.key] : '')).join('\t');
}

module.exports = { WARM_MS, WARM_EVERY_MS, READ_TIMEOUT_MS, WIN32_ROW_KEYS, rowLine, make, defaultRun, defaultRunAsync, makeCachedRun, cachedRun, FRESH_MS, STALE_MS, HOLD_MS, WIN32_COMMAND, isWin32Pane, flat, problemOf };
