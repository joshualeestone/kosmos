'use strict';

/*
 * #2808 class-1 (c): the INVISIBLE auto-handle for a technical permission/trust
 * prompt (Josh's LOCKED ruling 2026-09-14 16:49: "auto-handler #1 invisibly. i
 * want all auto-clear stuff cleared.").
 *
 * WHAT IT AUTOMATES. When an agent is parked on Claude Code's own folder-trust prompt
 * (the "Quick safety check:" dialog; the Bypass Permissions dialog is not scraped as
 * trust evidence, so it is not covered), the board's screen scrape reads it as needs_you with the trust
 * dialog as its evidence (#4169: the hook's by:'auto' PermissionRequest report is a
 * TOOL prompt and is no longer treated as this case). Today a person resolves it by clicking the /trust-and-restart
 * button (server.js:5147), which does NOT keystroke the live dialog - it writes the
 * folder-trust key through the SAME writer the create/relaunch path uses
 * (create.trustAgentFolder) and then restarts the agent, so the relaunch reads the
 * key and never shows the dialog. This module turns that one manual click into an
 * automatic decision, so the end user never sees the junk (class-1 prevention:
 * #3087; this is the live-handle fallback for when a prompt surfaces anyway - a
 * relaunch that happened before #3087 shipped, a create-before-shim race, or a
 * #2173 config-divergence where the shim's write lands where the agent does not read).
 *
 * WHY write-key-and-restart, NOT send-keys. A mis-fired keystroke into a real
 * conversation is the whole hazard of this feature. Reusing trustAgentFolder +
 * restart (the tested manual path) sidesteps it entirely: no keys are ever sent
 * into a pane, and trustFolder's own #2173 config-dir logic writes where the agent
 * actually reads.
 *
 * SAFE BY CONSTRUCTION.
 *  - Fires ONLY on the stable class-1 seam: a standing report with
 *    found && state === 'needs_you' && by === 'auto' - via selfreport's own
 *    exported `isAutoPermissionWait` (the same predicate record()'s clobber-guard
 *    uses). In the ARMED sweep that `by: 'auto'` comes only from the trust-dialog
 *    scrape (standingFromAgent, #4169); a raw by:'auto' tool-permission report maps to
 *    a value that is not class-1. It NEVER fires on
 *    by:'agent' (class 2, the agent's OWN substantive question, which must be kept
 *    and surfaced, never auto-cleared - Josh: "do NOT silently drop these"),
 *    by:'operator', or a by:null legacy line (absence is not agent-typed and is
 *    not auto-typed either; #1453/#2575). Angel's class-2 by/permissionAsk is a
 *    REFINEMENT of this same split - see WIRE-UP below; it is a one-line change to
 *    the predicate, not a new mechanism.
 *  - Loop-guarded. A handle that does not clear the state (a persistent #2173
 *    divergence would re-park the agent on the same dialog after the restart) must
 *    ESCALATE, never infinite-restart. After `maxAttempts` handles inside
 *    `windowMs`, planClass1Handle returns act:'escalate' so the caller surfaces it
 *    to a person instead of looping an agent forever.
 *  - The decision (planClass1Handle) is a PURE function and the executor
 *    (runClass1Handle) is dependency-injected, so both are tested with red-capable
 *    controls and neither touches a real agent in a test.
 *
 * WIRE-UP (the "one wire-up from class-2", #2808 (c) goal). Two seams, both marked
 * below with WIRE-UP comments:
 *   1. `isClass1` is the predicate. When Angel's class-2 build lands its richer
 *      by/permissionAsk classification, tighten this ONE predicate to it; the plan
 *      and executor do not change.
 *   2. Nothing in this module runs it automatically. A supervisor sweep or a status
 *      tick calls sweepClass1(...) to get the plans, then - only once the operator/
 *      class-2 arms it - calls runClass1Handle on the 'trust-and-restart' plans.
 *      Until then callers run it in dry-run (plan only, no action), which is why the
 *      planner and the executor are separate functions.
 */

const selfreport = require('./selfreport');

// No CLASS1_STATE / CLASS1_BY literals live here: the class-1 line ('needs_you' +
// by:'auto') is defined once, in selfreport.isAutoPermissionWait, and this module
// delegates to it. Re-stating the literals here (even exported for reference) would
// be the latent second derivation convention #5 exists to prevent.

// Defaults for the loop-guard. Two handles inside ten minutes is enough to clear a
// transient race; a third inside the window means the restart is not fixing it (a
// real divergence), so escalate rather than loop.
const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_WINDOW_MS = 10 * 60 * 1000;

/*
 * Is this standing report a class-1 technical permission/trust wait that we may
 * auto-handle? The class-1-vs-class-2 line (found + needs_you + by==='auto') is NOT
 * re-derived here: this delegates to selfreport.isAutoPermissionWait, the ONE
 * definition record()'s #2456 clobber-guard also uses, so the auto-handle's class-1
 * line and the store's class-1 line cannot silently diverge (the two-derivations
 * defect this codebase names as its most-shipped). class1-autohandle.test.js pins the
 * two equal across shared fixtures.
 *
 * 🔑 #4169: the ARMED sweep narrows this line on purpose, in its adapter, not here.
 * standingFromAgent maps only the folder-trust screen scrape to by:'auto' and a raw
 * by:'auto' self-report (any tool prompt) to 'auto-tool-permission', so for the board's
 * restarts class-1 means "the trust dialog is on screen". The predicate itself is left
 * shared because record()'s clobber-guard is right to treat a tool prompt as clearable.
 * Change what the board restarts in standingFromAgent, not here.
 *
 * WIRE-UP #1: Angel's class-2 by/permissionAsk refines the class-1-vs-class-2 line.
 * When it lands, tighten selfreport.isAutoPermissionWait (its single home for the
 * store and the dry-run); the armed sweep's narrowing above still applies on top.
 */
function isClass1(standing) {
  return selfreport.isAutoPermissionWait(standing);
}

/*
 * PURE decision. Given an agent's standing report, its prior handle timestamps
 * (ms since epoch, most recent last), and the current time, decide what to do.
 *
 * @param {object} standing  the result of selfreport.read(name), or standingFromAgent(card), which adds
 *   `runner` (#4006: a non-Claude runner, or null for unknown, plans 'none'), and `arm` / `prompt` (#4169: the
 *   trigger that decided, and the screen line or report text behind it, for the log; the plan does not read them).
 * @param {number[]} attempts  ms timestamps of prior auto-handles for THIS agent.
 * @param {number} now  ms.
 * @param {{maxAttempts?:number, windowMs?:number}} [opts]
 * @returns {{act:'none'|'trust-and-restart'|'escalate', because:string,
 *            recentAttempts?:number}}
 *   - 'none': not a class-1 wait; leave it alone (class 2 / operator / legacy /
 *     any non-needs_you state). This is the SAFE default and the fail-closed one.
 *   - 'trust-and-restart': a class-1 wait under the attempt cap; the caller may run
 *     the handle.
 *   - 'escalate': a class-1 wait that has already been handled maxAttempts times in
 *     the window without clearing; surface to a person, do NOT restart again.
 */
function planClass1Handle(standing, attempts, now, opts) {
  // Require maxAttempts to be a finite INTEGER >= 1. A 0 (or negative) would make
  // recentAttempts >= maxAttempts true on the very first wait (escalate before ever
  // trying a single trust-and-restart), and "0" reads ambiguously as "unlimited" to a
  // future caller. A FRACTIONAL value (2.5) silently permits one extra restart
  // (recentAttempts >= 2.5 needs 3) - the dangerous direction. Anything not a finite
  // integer >= 1 falls back to the default rather than becoming a footgun.
  const maxAttempts = (opts && Number.isInteger(opts.maxAttempts) && opts.maxAttempts >= 1)
    ? opts.maxAttempts : DEFAULT_MAX_ATTEMPTS;
  // windowMs must be finite and > 0. A 0/negative window would make (now - t) < windowMs
  // false for every past attempt, so the loop-guard would never engage and always
  // restart - again the dangerous direction. Fall back to the default otherwise.
  const windowMs = (opts && Number.isFinite(opts.windowMs) && opts.windowMs > 0)
    ? opts.windowMs : DEFAULT_WINDOW_MS;

  if (!isClass1(standing)) {
    // Fail closed: anything we are not certain is class-1 technical junk is left
    // exactly as it is. A class-2 real question reaching here and being handled
    // would silently drop a blocking request and stall the fleet.
    return { act: 'none', because: 'not a class-1 wait (on the board, only Claude Code\'s folder-trust dialog on screen is one)' };
  }
  /* #4006: the handle clears CLAUDE CODE's folder-trust / bypass prompt. Another runner has no
     such prompt (create.trustAgentFolder is already a no-op for grok), so its by:auto needs_you is
     something else, and restarting it only throws away its conversation: on 2026-09-26 a grok
     agent's ordinary "Waiting for your next prompt" was restarted, and the restart did not come
     back. Only a Claude agent (no runner, or 'claude') is ever eligible. */
  const runner = standing ? standing.runner : undefined;
  /* null is a card that could not say what it runs (a paneless win32/remote row): fail closed, since a
     restart on the wrong runner cannot be undone. undefined (a standing built without a card) keeps the
     pre-#4006 behaviour for existing callers. */
  if (runner === null) {
    return { act: 'none', because: 'the agent\'s runner is not known, so it is not restarted for a Claude Code trust prompt' };
  }
  if (typeof runner === 'string' && runner && runner !== 'claude') {
    return { act: 'none', because: `a ${runner} agent has no Claude Code trust prompt to clear, so it is never restarted for one` };
  }

  // Resolve the attempt history, biasing EVERY corrupt shape toward escalate (never
  // toward another restart), consistent across the container, the entries, and `now`:
  //  - null/undefined attempts = "no history supplied", the legitimate first-wait case
  //    (count 0 -> trust-and-restart);
  //  - a non-array attempts (a persistent store returning garbage - a number, an object -
  //    instead of throwing, which sweepClass1's try/catch would NOT catch) is CORRUPT, so
  //    treat it as fully recent -> escalate, rather than silently coercing it to [] and
  //    restarting;
  //  - a non-finite `now` (a corrupt clock) makes `(now - t) < windowMs` false for every
  //    finite t, which would bias to restart; treat it as "count everything recent";
  //  - a non-finite / future per-entry timestamp counts as recent rather than being
  //    dropped.
  const nowBad = !Number.isFinite(now);
  let recentAttempts;
  if (attempts === null || attempts === undefined) {
    recentAttempts = 0; // no history: the normal first-wait case
  } else if (!Array.isArray(attempts)) {
    recentAttempts = maxAttempts; // corrupt container -> escalate, not restart
  } else {
    recentAttempts = attempts.filter((t) => nowBad || !Number.isFinite(t) || (now - t) < windowMs).length;
  }

  if (recentAttempts >= maxAttempts) {
    return {
      act: 'escalate',
      recentAttempts,
      because: `already auto-handled ${recentAttempts} time(s) within ${windowMs}ms and the class-1 wait is still standing - a restart is not clearing it (likely a #2173 config divergence), so escalate rather than loop`,
    };
  }

  return {
    act: 'trust-and-restart',
    recentAttempts,
    because: 'a standing class-1 wait (on the board: Claude Code\'s folder-trust dialog on screen); write the folder-trust key and restart so the relaunch clears it, invisibly',
  };
}

/*
 * THIN executor. Perform the trust-and-restart handle for one agent, reusing the
 * exact functions the manual /trust-and-restart route uses. Dependency-injected so
 * a test never touches a real agent.
 *
 * @param {string} name
 * @param {{trustAgentFolder:function, restart:function, RESTARTED:string}} deps
 *   - trustAgentFolder(name) -> { wrote:boolean, because?:string } (create.trustAgentFolder)
 *   - restart(name, cause) -> { outcome:string, because?:string } (remove.restart)
 *   - RESTARTED: the outcome token that means the restart succeeded (remove.OUTCOME.RESTARTED)
 * @returns {{handled:boolean, trusted:object, restarted:object, because:string}}
 *   handled is keyed on the RESTART outcome, not the trust write: the restart is
 *   what clears the dialog, and it re-runs the #3087 launch shim (which re-writes
 *   trust+bypass) on the way up, so a soft-failed trust write here is not fatal as
 *   long as the restart lands. A refused/partial restart is `handled:false`, and
 *   the loop-guard will escalate if the state persists.
 */
function runClass1Handle(name, deps) {
  const { trustAgentFolder, restart, RESTARTED } = deps || {};
  if (typeof trustAgentFolder !== 'function' || typeof restart !== 'function' || typeof RESTARTED !== 'string') {
    return { handled: false, trusted: null, restarted: null, because: 'runClass1Handle needs trustAgentFolder, restart, and RESTARTED injected' };
  }

  // Best-effort trust write first (as the manual route does), so a fresh-user
  // config that never had the key gets it before the relaunch reads it. Its own
  // failure is not fatal - the restart re-runs the launch shim - so we record it
  // but do not abort on it.
  let trusted;
  try { trusted = trustAgentFolder(name); }
  catch (err) { trusted = { wrote: false, because: String((err && err.message) || err) }; }

  let restarted;
  try { restarted = restart(name, 'restart'); }
  catch (err) { restarted = { outcome: 'error', because: String((err && err.message) || err) }; }

  const handled = !!restarted && restarted.outcome === RESTARTED;
  return {
    handled,
    trusted,
    restarted,
    because: handled
      /* kosmos#9419: say the write only when there was one (a Codex agent off Windows, a gemini or grok agent: none). */
      ? (trusted && trusted.wrote ? 'wrote the folder-trust key and restarted the agent' : 'restarted the agent')
        + '; the relaunch clears the prompt invisibly'
      : `the restart did not complete (${(restarted && (restarted.because || restarted.outcome)) || 'unknown'}), so the prompt was not cleared`,
  };
}

/*
 * Map a set of agent names to their class-1 plans, WITHOUT acting. This is the
 * dry-run surface: a supervisor sweep or a status tick calls this to see what would
 * be handled, and only an armed caller then runs runClass1Handle on the
 * 'trust-and-restart' entries.
 *
 * @param {string[]} names
 * @param {{read:function, attemptsFor?:function}} deps
 *   - read(name) -> standing report (selfreport.read)
 *   - attemptsFor(name) -> number[] of prior handle ms (optional; [] if absent)
 * @param {number} now  ms
 * @param {object} [opts]  forwarded to planClass1Handle
 * @returns {Array<{name:string, plan:object}>}
 */
function sweepClass1(names, deps, now, opts) {
  const read = deps && deps.read;
  const attemptsFor = (deps && deps.attemptsFor) || (() => []);
  if (typeof read !== 'function') throw new Error('sweepClass1 needs a read(name) function');
  const list = Array.isArray(names) ? names : [];
  return list.map((name) => {
    let standing;
    try { standing = read(name); }
    catch (err) { standing = { found: false, because: String((err && err.message) || err) }; }
    // attemptsFor is the WIRE-UP #2 persistent store's reader (I/O-backed), so it can
    // throw; degrade THIS agent to no-history rather than crashing the whole sweep and
    // returning no plan for any agent - symmetric with read()'s guard above. No history
    // means planClass1Handle sees recentAttempts 0, so a genuine class-1 wait still
    // plans trust-and-restart (the loop-guard just loses its memory for this one tick).
    let attempts;
    try { attempts = attemptsFor(name); }
    catch { attempts = []; }
    const plan = planClass1Handle(standing, attempts, now, opts);
    return { name, plan };
  });
}

/*
 * #2808 class-1 (c) ARMED: adapt a board snapshot/roster agent card to the `standing`
 * shape planClass1Handle wants. The armed sweep reads the RECONCILED roster: the board passes
 * the sweeps' shared reading (sweepRosterWait, kosmos#9486) and re-checks with safeRoster()
 * through sweepOnce's fresh() before it acts.
 *
 * WHAT COUNTS AS CLASS-1 HERE (#4169: ONE signal, the trust-dialog scrape):
 *  1. `stateReportedBy === 'auto'` - a prompt the lifecycle hook SELF-REPORTED (a tool-permission
 *     PermissionRequest). NO LONGER class-1 (#4169): it fires for ANY tool prompt (a `kill`, a
 *     `find /`), a restart cannot answer one, and treating it as class-1 restarted working agents
 *     53 times in one night on Mortals (2026-09-27), wiping their context. It keeps its needs_you.
 *  2. `isTrustDialogEvidence(stateEvidence)` - the live screen shows Claude Code's
 *     FOLDER-TRUST dialog ("Quick safety check:"). This is REQUIRED, not optional: the
 *     folder-trust dialog (the #2129/#2808 root, the case Josh sees "constantly") is NOT
 *     a PermissionRequest, so the hook never fires for it and there is NO by:'auto'
 *     self-report. The board detects it only by scraping the screen, and reconcileReport
 *     leads with that scrape (status.js ~5825: reported:false, no `by` -> stateReportedBy
 *     null). Keying on by:'auto' ALONE would therefore miss every on-box folder-trust
 *     dialog - the whole point of the feature. This scrape is a SAFE trigger: the trust
 *     dialog is a fixed, specific screen shape and is never a class-2 question, so it can
 *     only ever mean "restart to clear the trust dialog", which is exactly what the manual
 *     /trust-and-restart button does.
 * A live trust-dialog scrape is mapped to by:'auto' so the shared class-1 predicate + the
 * loop-guard in planClass1Handle treat it as the technical prompt it is. (Here `by` means
 * "this is a class-1 technical prompt", not raw self-report provenance - it is an internal
 * adapter value, never persisted.)
 *
 * NEVER class-1: a by:'agent' question (class 2, de-alarmed by #3092 and kept VISIBLE -
 * auto-clearing it would drop a real request), operator/legacy reports, and a non-trust
 * SCRAPED needs_you (a scraped question that is NOT the trust dialog - stays red).
 *
 * STALENESS (#4169 closed the old limit): a stale by:'auto' report used to be handled, because
 * reconcileReport does not decay a reported needs_you (rule 6). A by:'auto' report alone is no
 * longer class-1, so a stale one is left alone. The trust-DIALOG scrape that remains comes from
 * the sweeps' shared reading (up to 20 s old, or a remembered screen; kosmos#9486), so it CAN
 * be stale: sweepOnce's fresh() plans the agent again from a live read before anything is done.
 * Do not drop the board's `fresh:` line on the belief that the scrape is always live.
 */
function standingFromAgent(agent, isTrustDialogEvidence) {
  const rawBy = (agent && agent.stateReportedBy) || null;
  const trustDialogScrape = typeof isTrustDialogEvidence === 'function'
    && isTrustDialogEvidence(agent && agent.stateEvidence);
  // A trust-dialog scrape promotes to 'auto'. When the live screen shows the folder-trust
  // dialog, reconcileReport (status.js:5837) leads with the screen and DROPS `by`, so the
  // card that reaches here always carries rawBy null - the `!rawBy` clause is therefore
  // always satisfied on a real trust scrape, and is DEFENSE-IN-DEPTH: if status.js ever did
  // surface a self-reported by:'agent'/'operator' alongside trust evidence, we still refuse
  // to launder a self-reported question into an auto-restart.
  //
  // 🔑 WHY restarting is correct even when a STANDING by:'agent' question exists upstream:
  // the folder-trust dialog only appears at LAUNCH, so a live trust-dialog scrape means the
  // agent is at startup, and any prior by:'agent' question is from a now-ended session -
  // already orphaned, and un-answerable while the agent is stuck at the dialog. Restarting
  // (write trust key + relaunch) is the ONLY recovery; it does not drop a LIVE question,
  // only clears the startup wedge. class1-autohandle-sweep-2808.test.js exercises exactly
  // this reachable sequence (a by:'agent' report, then a trust-dialog screen on the same
  // session -> card by:null + evidence -> handled), which the earlier defense-in-depth test
  // (a by:'agent' + evidence card, a shape status.js cannot produce) did not.
  //
  // 🛑 #4169: ONLY the trust-dialog scrape is class-1 now. A by:'auto' self-report is the lifecycle hook's
  // PermissionRequest, which fires for ANY tool-permission prompt (a `kill`, a `find /`), not only the folder-trust
  // dialog; mapped to 'auto' it planned trust-and-restart for every one of them, and a restart cannot answer a tool
  // prompt: it throws the agent's context away and the relaunched agent meets the prompt again. Measured on Mortals,
  // 2026-09-27: 18 of the 19 restarts matched in the agents' self-report logs followed an "asking permission to use
  // Bash: ..." report. The folder-trust dialog never raises a PermissionRequest (see above), so the scrape alone still
  // catches every case this handle exists for. A tool-permission prompt keeps its needs_you card for a person.
  const promoted = trustDialogScrape && (!rawBy || rawBy === 'auto');
  /* `arm` names the trigger that DECIDED (null when neither did: a by:'agent' card showing trust evidence stays its own). */
  const waiting = agent && agent.state === 'needs_you';
  const arm = promoted ? 'trust-dialog' : (rawBy === 'auto' && waiting ? 'tool-permission' : null);
  const by = promoted ? 'auto'
    : (rawBy === 'auto' ? 'auto-tool-permission' : rawBy);   // internal adapter value: not class-1
  /* The card's runner as the card says it: a string, or null for a row that could not say (see planClass1Handle). */
  const runner = agent && typeof agent.runner === 'string' ? agent.runner : (agent && agent.runner === null ? null : '');
  /* What the log names (#4169: which arm fired, and the prompt behind it). Only a trust-dialog plan is ever logged
     today; the tool-permission prompt is filled too, for a caller that wants to say what it left alone. */
  /* A tool prompt's report carries the whole command line, which can hold a secret (a token in a curl header), so only
     the part before the command ("asking permission to use Bash") is kept; the trust dialog's line is a fixed screen.
     The format is the hook's: "asking permission to use <tool>[: <cmd>]" (install/kosmos-report-hook.sh and
     engine/kosmos-report-hook.js reportFor); if it changes, change this split with it. */
  const said = arm === 'trust-dialog' ? agent.stateEvidence : String((agent && agent.because) || '').replace(/:[\s\S]*$/, '');
  const prompt = String(said || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return { found: true, state: agent && agent.state, by, runner, arm, prompt };
}

/*
 * Record one auto-handle attempt for an agent into the attempts Map (a Map<sessionName,
 * number[]> the caller carries across ticks, heartbeat-style), pruning entries older than
 * the window. Called after EVERY trust-and-restart attempt (whether the restart succeeded
 * or not), so the loop-guard advances toward escalate when a restart is not clearing the
 * prompt. Returns the same Map for chaining.
 */
function recordAttempt(attempts, name, now, opts) {
  const windowMs = (opts && Number.isFinite(opts.windowMs) && opts.windowMs > 0) ? opts.windowMs : DEFAULT_WINDOW_MS;
  const book = attempts instanceof Map ? attempts : new Map();
  if (!name) return book;
  // STORAGE prunes non-finite entries (Number.isFinite(t) && ...), which is deliberately
  // NOT planClass1Handle's rule (which COUNTS non-finite as recent, biasing to escalate).
  // The two differ because their jobs differ: storage must not persist a garbage timestamp,
  // while the DECISION errs toward escalate on any corrupt input. This module only ever
  // writes a finite `now` here, so the Map never actually holds a non-finite entry; the
  // divergence is harmless and intentional.
  const prior = (book.get(name) || []).filter((t) => Number.isFinite(t) && (now - t) < windowMs);
  prior.push(now);
  book.set(name, prior);
  return book;
}

/*
 * Drop entries whose (pruned) attempt list is empty, so an agent that left the roster does
 * not keep an entry forever. Called once per tick over the CURRENT set of names so the Map
 * cannot grow with the count of distinct names ever seen. now/opts give the same window.
 */
function pruneAttempts(attempts, now, opts) {
  const windowMs = (opts && Number.isFinite(opts.windowMs) && opts.windowMs > 0) ? opts.windowMs : DEFAULT_WINDOW_MS;
  const book = attempts instanceof Map ? attempts : new Map();
  for (const [name, ts] of book) {
    const kept = (Array.isArray(ts) ? ts : []).filter((t) => Number.isFinite(t) && (now - t) < windowMs);
    if (kept.length === 0) book.delete(name);
    else book.set(name, kept);
  }
  return book;
}

/* #10056 review 1: the newest attempt time in a session's attempt list (null for none or a corrupt list), and the
   per-book map of escalations already confirmed on a fresh read. */
function lastAttemptOf(list) {
  if (!Array.isArray(list)) return null;
  let last = null;
  for (const t of list) if (Number.isFinite(t) && (last === null || t > last)) last = t;
  return last;
}
const CONFIRMED_ESCALATIONS = new WeakMap();
function confirmedOf(book) {
  let m = CONFIRMED_ESCALATIONS.get(book);
  if (!m) { m = new Map(); CONFIRMED_ESCALATIONS.set(book, m); }
  return m;
}

/*
 * One armed sweep tick over the reconciled roster. For each agent that is class-1
 * (standingFromAgent -> planClass1Handle), the trust-and-restart ones run runClass1Handle
 * (write folder-trust key + restart, via injected create.trustAgentFolder / remove.restart)
 * and every attempt is recorded so the loop-guard escalates rather than loops. `none` and
 * `escalate` take NO action - an escalate is left standing (red), Angel's #3092 safety net
 * and the divergence signal a person should see. Best-effort per agent; never throws out.
 * Dependency-injected so a test drives it with no real restart.
 *
 * 🔑 THE EXECUTOR IS KEYED ON sessionName, NOT the display name. A roster card's `name` is
 * the DISPLAY name (identity.displayName), but create.trustAgentFolder / remove.restart
 * resolve an agent by its SESSION key (remove.js matches p.sessionName). For the named fleet
 * (session `angel` -> display `Angel`, `claudebot` -> `Splinter`) passing the display name
 * would find no session (REFUSED, the handle silently never fires then escalates) or, worse,
 * collide with another agent's session key and restart the WRONG agent. So `sessionName` is
 * the key for the executor AND the loop-guard Map; the display `name` is for logging only.
 *
 * @param {object} o
 *   - roster: reconciled agent cards (the board passes the sweeps' shared reading, kosmos#9486); each needs `sessionName`, `state`,
 *     `stateReportedBy`, `stateEvidence` (and `name` for logs).
 *   - fresh(): optional; the cards read NOW, SYNCHRONOUSLY (kosmos#9486 slice 4; a promise holds every handle). When given, an agent is handled only if its fresh
 *     card still plans trust-and-restart, and escalated only if it still plans the escalation (#10056); read at most
 *     once a sweep, and only when an agent would be handled, or for an escalation not yet confirmed this episode.
 *   - attempts: Map<sessionName, number[]> carried across ticks.
 *   - now, opts: forwarded to the planner / recordAttempt / pruneAttempts.
 *   - trustAgentFolder(sessionName), restart(sessionName, cause), RESTARTED: executor deps.
 *   - isTrustDialogEvidence(evidence): status.isTrustDialogEvidence, for the trust-dialog
 *     scrape trigger, the ONLY class-1 trigger (#4169). Absent -> nothing is handled.
 *   - log(record): optional, called once per NON-none agent with {name, session, act, handled, because, arm, prompt}
 *     (#4169: `arm` is which trigger fired, 'trust-dialog' today; `prompt` is the screen line or report behind it).
 * @returns {{results: Array, attempts: Map}}
 */
function sweepOnce(o) {
  const opts = o && o.opts;
  const now = o && Number.isFinite(o.now) ? o.now : Date.now();
  const book = (o && o.attempts instanceof Map) ? o.attempts : new Map();
  const roster = (o && Array.isArray(o.roster)) ? o.roster : [];
  const isTrustDialogEvidence = o && o.isTrustDialogEvidence;
  const deps = { trustAgentFolder: o && o.trustAgentFolder, restart: o && o.restart, RESTARTED: o && o.RESTARTED };
  const log = (o && typeof o.log === 'function') ? o.log : null;
  const heldByMove = o && o.heldByMove;   // #6173: remove.heldByMove
  /* kosmos#9486 slice 4: the board decides on the sweeps' shared reading, which can be up to its TTL old. Before an
     agent is handled, fresh() reads the cards NOW (at most once a sweep, only when something would be handled, or an
     escalation is new, #10056) and the agent is planned again from its fresh card: handled only if that plan is still
     trust-and-restart. A fresh read that fails holds a restart (no attempt counted). Absent, the roster is acted on as
     before. */
  const freshOf = (o && typeof o.fresh === 'function') ? o.fresh : null;
  let freshRows;   // undefined: not read yet this sweep
  /* kosmos#9486 (#10056): the agent planned again from its card read NOW, read at most once a sweep. Null when the
     fresh read failed, answered a promise, or no longer has the agent; `why` says which, for the wait line. */
  const freshPlan = (session) => {
    if (freshRows === undefined) {
      try { freshRows = freshOf(); } catch { freshRows = null; }
      // Review 3: this sweep is synchronous; a promise here would hold every handle without a word, so it is named.
      if (freshRows && typeof freshRows.then === 'function') freshRows = 'promise';
    }
    const card = Array.isArray(freshRows) ? freshRows.find((c) => c && c.sessionName === session) : null;
    let plan = null;
    let standing = null;
    let threw = false;   // review 3: a fresh card that cannot be planned is no reading, so it never holds an escalation
    try { if (card) { standing = standingFromAgent(card, isTrustDialogEvidence); plan = planClass1Handle(standing, book.get(session) || [], now, opts); } } catch { plan = null; threw = true; }
    const why = Array.isArray(freshRows) ? 'a fresh read no longer shows the dialog' : freshRows === 'promise' ? 'fresh() answered a promise; it must answer the cards themselves' : 'the cards could not be read again before acting';
    return { plan, standing, why: threw ? 'its fresh card could not be planned' : why, read: Array.isArray(freshRows) && !threw };
  };
  /* #10056 review 1: the escalations already confirmed, per session, keyed to the attempt that began the episode (an
     escalation records no attempt, so the same episode keeps the same last attempt). A confirmed one is logged again
     each tick from the shared reading, as before, without a blocking fresh read every minute while it stands. Kept
     beside the attempts book the board carries across ticks, so it lives exactly as long as that book. */
  const confirmed = confirmedOf(book);
  const results = [];
  for (const agent of roster) {
    const session = agent && agent.sessionName;   // the KEY the executor + loop-guard use
    const display = (agent && agent.name) || session; // for logs only
    if (!session) continue;
    let plan;
    let standing = null;
    try { standing = standingFromAgent(agent, isTrustDialogEvidence); plan = planClass1Handle(standing, book.get(session) || [], now, opts); }
    catch (err) { results.push({ session, name: display, act: 'none', because: 'plan threw: ' + String((err && err.message) || err) }); continue; }
    /* kosmos#9486 (#10056): an escalation is a red line a person reads, decided on a reading up to its TTL old. With
       fresh(), a NEW escalation stands only if the agent's fresh card plans the same escalation; when the fresh read
       has the agent and plans anything else (the dialog was answered, or the agent left it), it waits, logs nothing
       and counts nothing (an escalate never counts an attempt). Review 1: a fresh read that FAILED never hides it: it
       is logged as before, marked not confirmed, so a broken read cannot keep a stuck agent from a person.
       The trade (review 3): once confirmed, later ticks of the same episode log from the shared reading without a
       fresh read, as main does, so a dialog answered after confirmation can still be logged for up to one reading's
       age. Reading every tick instead would block the board for each minute an agent stays escalated. */
    if (plan.act === 'escalate' && freshOf) {
      const episode = lastAttemptOf(book.get(session));
      if (confirmed.get(session) !== episode) {
        const f = freshPlan(session);
        if (!f.read) {
          // Review 2: not cached, so the next tick reads again and its line stays marked until a read confirms it.
          plan = { ...plan, because: plan.because + ' (not confirmed: ' + f.why + ')' };
        } else if (!f.plan || f.plan.act !== 'escalate') {
          results.push({ session, name: display, act: 'wait', because: f.plan ? 'a fresh read no longer plans an escalation' : f.why });
          continue;
        } else {
          plan = f.plan;
          standing = f.standing;
          confirmed.set(session, episode);
        }
      }
    }
    if (plan.act !== 'trust-and-restart') {
      results.push({ session, name: display, act: plan.act, because: plan.because });
      // escalate is logged too: it is the "a person should look" divergence signal.
      if (plan.act === 'escalate' && log) { try { log({ name: display, session, act: 'escalate', handled: false, because: plan.because, arm: standing && standing.arm, prompt: standing && standing.prompt }); } catch { /* logging never breaks a sweep */ } }
      continue;
    }
    /* #6173 review 2: an agent an account move holds is restarted by the move itself (which clears the dialog), and a
       restart here would be refused. Counting that refusal as an attempt escalated a dialog the move was about to
       clear, so it waits: no attempt, no trust write. */
    if (typeof heldByMove === 'function' && heldByMove(session)) {
      results.push({ session, name: display, act: 'wait', because: 'an account move will restart it' });
      continue;
    }
    if (freshOf) {
      const f = freshPlan(session);
      if (!f.plan || f.plan.act !== 'trust-and-restart') {
        results.push({ session, name: display, act: 'wait', because: f.why });
        continue;
      }
      standing = f.standing;   // #10056 review 1: the log names the card that was acted on, as the escalation's does
    }
    // Record the attempt regardless of the outcome: a restart that throws or refuses still
    // counts toward the loop-guard, so a persistently-stuck agent escalates instead of being
    // restarted every tick forever.
    recordAttempt(book, session, now, opts);
    let res;
    try { res = runClass1Handle(session, deps); }
    catch (err) { res = { handled: false, because: 'runClass1Handle threw: ' + String((err && err.message) || err) }; }
    results.push({ session, name: display, act: 'trust-and-restart', handled: !!res.handled, because: res.because });
    if (log) { try { log({ name: display, session, act: 'trust-and-restart', handled: !!res.handled, because: res.because, arm: standing && standing.arm, prompt: standing && standing.prompt }); } catch { /* logging never breaks a sweep */ } }
  }
  pruneAttempts(book, now, opts); // drop entries for agents that left the roster / aged out
  for (const k of confirmed.keys()) if (!book.has(k)) confirmed.delete(k);   // review 3: bounded by the book
  return { results, attempts: book };
}

/* #4169: the board.log line for one sweep record, exported so the text people read (and count restarts by) is tested,
   not only the fields behind it. */
function formatLogLine(r) {
  const what = r.act === 'escalate' ? 'ESCALATED (restart not clearing it, left red)' : (r.handled ? 'handled (trust+restart)' : 'attempted');
  return `class1-autohandle: ${r.name} (${r.session}) ${what} - ${r.because} [arm=${r.arm || 'unknown'}; prompt=${JSON.stringify(r.prompt || '')}]\n`;
}

module.exports = {
  formatLogLine,
  isClass1,
  planClass1Handle,
  runClass1Handle,
  sweepClass1,
  standingFromAgent,
  recordAttempt,
  pruneAttempts,
  sweepOnce,
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_WINDOW_MS,
};
