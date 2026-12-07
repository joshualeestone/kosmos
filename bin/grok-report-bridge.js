#!/usr/bin/env node
'use strict';

/**
 * The Grok side of self-reporting (#3391), the analog of
 * bin/gemini-report-bridge.js and bin/codex-report-bridge.js. Grok Build has its
 * OWN hook system (configured in the agent's grok hooks dir, exactly like Claude
 * Code's and gemini's reporthook path, NOT codex's launch-time `notify` flag). On
 * each lifecycle event it runs this script from INSIDE the agent's tmux pane,
 * passing the event payload as JSON on STDIN (the gemini/claude shape, not codex's
 * argv). This child inherits TMUX_PANE, which is the identity /api/report resolves
 * -- the same evidence property as `kosmos report`, the codex bridge, and the
 * gemini bridge.
 *
 * ⚠️ A PANE ID IS ITSELF A CLAIM (same caveat as the sibling bridges): ids are
 * enumerable and the board has no auth, so a local process can pass another
 * agent's pane. The launch token below is the stronger identity when present.
 *
 * 🔑 GROK REPORTS EVERY STATE EXCEPT needs_you (#4006). Grok's hook events map cleanly to the
 * report vocabulary (measured against the installed grok 1.0.41 on 2026-09-23):
 *   SessionStart {source}                        -> started, except source `load` (a reopened
 *       session: no report, #9048)
 *   UserPromptSubmit {prompt}                     -> working   (a turn started)
 *   Notification {message,notification_type}      -> NOT MAPPED (#4006). Under
 *       --always-approve/bypassPermissions it is not a permission prompt: measured on a
 *       real agent 2026-09-26, it fires about a minute after a turn ends with message
 *       "Waiting for your next prompt". Mapping it to needs_you painted a healthy idle
 *       agent red and got it auto-restarted.
 *   Stop {reason:"end_turn",lastAssistantMessage} -> idle      (turn complete on a
 *       GENUINE completion; lastAssistantMessage is the last words, so the card can
 *       say what it finished with -- the analog of gemini's prompt_response)
 *   StopCancelled {reason:"user_interrupt"}       -> idle      (MEASURED: this fires
 *       INSTEAD of Stop when a turn is interrupted / a permission declined /
 *       --max-turns / a no-progress bail. It MUST map, or an interrupted agent shows
 *       "working" forever -- the #249 "looks fine but is stuck" failure)
 *   StopFailure {error,errorDetails}              -> blocked on "provider api (api_error)",
 *       owner provider, with grok's short code for the failure (kosmos#9880; it was idle,
 *       so a provider refusing every turn read as an agent at rest). The next turn that
 *       completes clears it. MEASURED on grok 1.0.77, 2026-12-04, one headless turn
 *       (`grok -p`) in a scratch GROK_HOME with a made-up API key: the event fired with
 *       error "invalid_request" and errorDetails "API error (status 400 Bad Request):
 *       invalid-argument: Incorrect API key provided. ...", and NO `reason` field (the
 *       user-guide hooks doc names one; the first version of this mapping read only
 *       that and would have printed no reason). NOT measured: an interactive pane, a
 *       signed-in account that is refused, and whether a `Stop` follows the failure
 *       there. Headless, a Stop with reason "shutdown" came after SessionEnd as the
 *       process exited, and that idle CLEARS this block: so where every turn is its own
 *       headless process (Windows, win32keyed), the card most likely ends Idle as it did
 *       before this mapping. Not changed here: whether a good headless turn sends any
 *       other Stop is unmeasured, and dropping the only one would leave "working" up.
 *   SessionEnd {reason}                           -> stopped
 * An unknown hook_event_name is ignored, not guessed at -- the same "observe, don't
 * invent" rule as the sibling bridges.
 *
 * 🔑 Grok emits BOTH camelCase and snake_case keys in the payload; this reads the
 * snake_case `hook_event_name` (present, matching the sibling bridges) and, for the
 * idle last-words, `lastAssistantMessage` (camelCase-only in the measured Stop
 * payload) with a snake_case fallback.
 *
 * ⚠️ THIS MUST NEVER BREAK THE AGENT. Every failure is swallowed; the exit code
 * is always 0; the POST has a short timeout. A board that is down costs a
 * report, never a turn.
 */

const TIMEOUT_MS = 5000;
/* The stdin read and the POST run SEQUENTIALLY (await readStdin, then await fetch),
   so their timeouts ADD -- same shape as the gemini bridge. The stdin fallback is a
   SHORTER, separate bound: a normal hook closes stdin the instant it finishes
   writing, so `end` resolves us immediately and this timer never fires; it exists
   only for the pathological "attached but never closed" case, where 2s is ample and
   caps the total worst-case stall at ~7s (2s stdin + 5s POST). The hook runs inside
   grok's turn, so a tight bound matters (the file's cardinal rule: never stall the
   agent). */
const STDIN_TIMEOUT_MS = 2000;

/* The grok hook_event_name -> (report state) map. `auto: true` on ALL of them
   because the MACHINE is writing this, not the agent: the route's #900/#1949/#2456
   guards keep an automatic idle/working/needs_you from erasing a DELIBERATE
   blocked/needs_you the agent filed during the turn. Without `auto`, a turn ending
   (Stop -> idle) seconds after the agent filed `blocked` would erase it -- exactly
   the bug the codex bridge's #1456 comment documents. */
const STATE_FOR_EVENT = Object.freeze({
  SessionStart: 'started',
  UserPromptSubmit: 'working',
  /* #4006: NO Notification. Kosmos always launches grok with --always-approve /
     bypassPermissions, so there is no permission dialog for a Notification to be about.
     Measured on Josh's Mac 2026-09-26: grok fires it about a minute after a turn ends,
     message "Waiting for your next prompt". Mapped to needs_you it painted a healthy idle
     agent red AND tripped the class-1 auto-handler, which restarted it (losing its
     conversation) every time it went quiet. Stop / StopCancelled / StopFailure already
     report the turn's end. */
  Stop: 'idle',
  /* A turn that ends without a genuine completion fires StopCancelled (interrupt /
     declined permission / --max-turns / no-progress) or StopFailure (API error)
     INSTEAD of Stop. Both mean the turn is over; reporting them at all is what keeps
     an interrupted agent from showing "working" forever. An interrupt is an idle;
     auto:true means it cannot erase a deliberate blocked the agent filed. */
  StopCancelled: 'idle',
  /* kosmos#9880: a turn that ended on an API error is not a turn that finished. It read Idle, so an agent whose
     provider refused every turn looked at rest and nobody was told. It is now the same automatic provider block
     Claude Code's StopFailure hook writes (reportFor): the next turn that completes clears it (selfreport #6209). */
  StopFailure: 'blocked',
  /* SessionEnd -> stopped. The board's #900/#1949/#2456 auto-guard shields a
     deliberate blocked/needs_you from an auto idle/working, but NOT from an auto
     stopped -- so this can overwrite a blocked the agent filed. That is intended:
     the session has actually ended, so `stopped` is the true state and a `blocked`
     on a gone agent is stale. */
  SessionEnd: 'stopped',
});

/* kosmos#9880: what a failed turn is blocked on. `api_error` is one of the kinds a later completed turn clears
   (selfreport TRANSIENT_PROVIDER_BLOCK); grok's own reason goes in the words, never in this field, so an unknown
   reason cannot make a block nothing clears. */
const FAILED_TURN_ON = 'provider api (api_error)';
const FAILED_TURN_OWNER = 'provider';
/* What the card says the failure was: grok's SHORT CODE only (`error`, measured on 1.0.77 as "invalid_request"; `reason`
   is what the hooks doc names, kept as a second place to look). Never `errorDetails`, the provider's sentence: nothing
   on the board masks a report's words, and a provider's sentence can carry an account id, a URL or part of a key
   (review 2). Claude's own failed-turn hook prints only a kind of this shape too (engine/kosmos-report-hook.js). A
   value that is not a plain lower-case code is not printed at all. */
const FAILED_CODE = /^[a-z][a-z0-9_]{0,39}$/;
const FAILED_WORDS = 'Its last turn failed, so it is not answering';
/* grok's own last words for a turn the provider refused (measured: "Turn failed: API error (status 400 ...)"). */
const FAILED_LINE = /^\s*Turn failed:/;
function failedReason(event) {
  for (const k of ['error', 'reason']) {
    const x = event && event[k];
    if (typeof x === 'string' && FAILED_CODE.test(x)) return x;
  }
  return '';
}

/* Set by the Windows per-turn supervisor (win32keyed.turnEnv); see reportFor. */
const PER_TURN_ENV = 'KOSMOS_PER_TURN';
const CONTINUATION_SOURCES = new Set(['load']);   // #9048: see reportFor

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    let done = false;
    /* #5812: stdin is let go once read (or on the bound). A stdin left open would otherwise keep this process alive
       after its call is sent, and grok's edit waits for the hook to end (the Codex hook's review 1). */
    const finish = () => {
      if (done) return;
      done = true;
      try { process.stdin.destroy(); } catch { /* already gone */ }
      resolve(data);
    };
    try {
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => { data += chunk; });
      process.stdin.on('end', finish);
      process.stdin.on('error', finish);
      /* A hook invoked with no stdin attached (or one never closed) must not hang
         the child and stall grok's turn. Resolve on the SHORT stdin bound if no
         `end` arrives; the partial (usually empty) body is then parsed and, if it is
         not valid JSON, ignored. See STDIN_TIMEOUT_MS on why this is separate from
         and shorter than the POST timeout. */
      setTimeout(finish, STDIN_TIMEOUT_MS).unref?.();
    } catch { finish(); }
  });
}

/* The pure event -> report translation, exported for tests (`env`: the environment the hook
   runs in, read only for PER_TURN_ENV). Returns { state, text } (and `on` and `owner` for a block, `turn` at a turn's
   two edges) or null for an event we do not map. Kept side-effect-free so the mapping (the
   thing most likely to drift) is testable without a live board. */
function reportFor(event, env) {
  if (!event || typeof event !== 'object') return null;
  const state = STATE_FOR_EVENT[event.hook_event_name];
  if (!state) return null; // an unobserved event is ignored, never guessed at
  /* #4012: a PER-TURN agent (Windows: one headless grok run per message, win32keyed.js)
     opens and closes a whole session on EVERY turn, so SessionStart/SessionEnd are turn
     edges there, not the agent's life. Measured on Windows: each turn ended on `stopped`,
     which the board reads as "it reported stopping, but it is still running" and drops the
     report, the turn's last words with it. The supervisor that runs the turns owns the
     agent's life, so those two are not reported; the turn events still are. */
  if ((state === 'started' || state === 'stopped') && env && env[PER_TURN_ENV] === '1') return null;
  /* #9048: a REOPENED session is a continuation, not a new run, so it must not report `started`, which would land over
     the agent's own needs_you or blocked and retire it though the same conversation goes on (the Claude hook's #1058
     rule). Grok names the start source `new` (a fresh session, including one from /new or /clear) or `load` (a saved
     session reopened with --resume, --continue or the /resume picker): read in grok 1.0.77's own hooks doc, not in a
     captured payload, since no Grok account is signed in on the Mac that measured it. Only `load` is skipped. `new`, a
     missing source (an older grok) and any value not yet seen still report `started`, as before: a new run must clear
     a stale state, and Claude's `startup` is not a value grok sends, so keying on it would drop every fresh start. */
  if (state === 'started' && CONTINUATION_SOURCES.has(event.source)) return null;
  /* The last words for the card (idle). The needs_you arm below has no event mapped to it
     since #4006; it keeps its non-empty fallback (the route refuses a needs_you with no
     reason) so remapping an event later cannot send an empty one. */
  let text = '';
  if (state === 'idle') {
    /* Grok's Stop payload carries the last assistant message as `lastAssistantMessage`
       (camelCase in the measured payload); accept a snake_case spelling too in case a
       future grok build adds it. StopCancelled carries no last words, so the card
       simply shows an empty idle for it, which is correct (StopFailure is not an idle:
       see the blocked arm below). */
    const camel = event.lastAssistantMessage;
    const last = (typeof camel === 'string' && camel) ? camel : event.last_assistant_message;
    text = typeof last === 'string' ? last : (typeof camel === 'string' ? camel : '');
    /* kosmos#9880 review 3: a Stop whose last words are grok's own failure line ("Turn failed: " and then the
       provider's sentence, measured on 1.0.77) is not a turn that completed. As an idle it would print the very
       sentence the blocked arm keeps off the card, and clear the block a moment after it was set (headless, a Stop
       follows the failure as the process exits). It is the same failed turn, so it is the same report, with no
       code: this event's `reason` is why the process stopped ("shutdown"), not why the turn failed. The board
       keeps the newest automatic block, so where this follows a StopFailure the card loses the short code and
       keeps the state (review 4: chosen over dropping the event, which would leave a failure line that arrives
       with no StopFailure before it reading as Working). */
    if (FAILED_LINE.test(text)) return { state: 'blocked', text: FAILED_WORDS, on: FAILED_TURN_ON, owner: FAILED_TURN_OWNER };
  } else if (state === 'needs_you') {
    text = (typeof event.message === 'string' && event.message.trim())
      ? event.message
      : 'the agent is waiting for a person';
  }
  /* kosmos#9880: StopFailure. The words say what happened; `on` and `owner` make it the automatic provider block. */
  if (state === 'blocked') {
    const why = failedReason(event);
    return { state, text: FAILED_WORDS + (why ? ': ' + why : ''), on: FAILED_TURN_ON, owner: FAILED_TURN_OWNER };
  }
  /* kosmos#9496: UserPromptSubmit and Stop are a turn's two edges, and the board is told so (`turn`), because it
     cannot read that from the words: the idle carries the agent's last words and the working none, where the Claude
     hook sends two fixed sentences. With the mark, `kosmos msg --status` and `kosmos agent check` can say a Grok
     agent took a message in and finished its turn.
     An end is marked only for a Stop whose reason is "end_turn" (the measured payload of a turn that completed). Not
     for StopCancelled (the turn was interrupted: it is over, and it is no answer), not for the failure line above
     (that returned a block), and not for a Stop with any other reason: headless, one with "shutdown" follows
     SessionEnd as the process exits, and a reason nobody has seen is not guessed to be a finished turn. So a grok
     that renames the reason reads as "has not finished its turn", never as a false answer.
     Not for a per-turn agent (Windows): its supervisor marks the turn's end itself, and that is left as it was. */
  if (env && env[PER_TURN_ENV] === '1') return { state, text };
  if (event.hook_event_name === 'UserPromptSubmit') return { state, text, turn: 'start' };
  /* Review 2: and only with words. Every measured end of a good turn carried its last words; what grok sends when
     its "Empty response, retrying" runs out is not measured, and an end with nothing said is not taken as an answer. */
  if (event.hook_event_name === 'Stop' && event.reason === 'end_turn' && text.trim()) return { state, text, turn: 'end' };
  return { state, text };
}

/* The /api/report body, exported so the ONE field the whole correctness argument
   rests on -- `auto: true` -- is unit-testable. It silently regressed on the codex
   bridge (#1456: an auto report without this flag lets a turn ending erase a
   deliberate blocked), and dropping it here would pass green with no coverage, so it
   is asserted directly. `env` is injectable for the test; production passes
   process.env. */
function buildBody(state, text, env, on, owner, turn) {
  const e = env || process.env;
  return {
    state,
    // The engine caps this; the words stay on this Mac (selfreport.js's note).
    text,
    on: typeof on === 'string' ? on : '',         // kosmos#9880: set for a failed turn only
    owner: typeof owner === 'string' ? owner : '',
    until: '',
    auto: true,
    from_pane: e.TMUX_PANE || '',
    ...(turn === 'start' || turn === 'end' ? { turn } : {}),   // kosmos#9496: see reportFor
  };
}

/* #4012: where the engine is, for the board token and the world header below. In a checkout
   and in the bundle this file sits in bin/ with engine/ beside it. The copy every agent actually
   RUNS is the one installSupervisor puts in <supportDir>/bin, which has no engine/ beside it, so
   `require('../engine/...')` always failed there and the two headers this file promises were
   never sent. That folder does carry the `engine-path` pointer installSupervisor writes (#1139,
   the same file agent-supervisor.sh reads), so fall back to it. Null when neither resolves: the
   report then goes without those headers, exactly as before. `here` is a seam for the test. */
function engineDir(here) {
  const fs = require('node:fs');
  const path = require('node:path');
  const h = here || __dirname;
  const beside = path.join(h, '..', 'engine');
  if (fs.existsSync(path.join(beside, 'boardauth.js'))) return beside;
  try {
    const ptr = String(fs.readFileSync(path.join(h, 'engine-path'), 'utf8')).split(/\r?\n/)[0].trim();
    if (ptr && fs.existsSync(path.join(ptr, 'boardauth.js'))) return ptr;
  } catch { /* no pointer: no engine */ }
  return null;
}

/* #5812 item 3: just before grok edits (search_replace) or writes (write) a file, the board is asked to keep a copy
   (#5153, only while the person's undo switch is on) and to note which agent is about to write it, as the Claude,
   Gemini and Codex hooks do. MEASURED on grok 1.0.41 (card comment 6222103286), against the real CLI and a local fake
   model: PreToolUse carries Claude-style snake_case fields beside grok's camelCase ones; tool_name, tool_input.file_path
   (search_replace: relative to the workspace or absolute; write: absolute), cwd and session_id. The board resolves the
   path against ITS OWN folder, so a relative one is made absolute here against cwd. Null (nothing sent) for any other
   event or tool, no path, a relative path with no folder, a control character (it would name a different file), and
   on win32 a UNC or device path or folder: the board resolves the path synchronously, and a slow or vanished share
   would stall it (#6033 refuses the same). `platform` is a seam. */
const KEEP_TOOLS = new Set(['search_replace', 'write']);
const KEEP_TIMEOUT_MS = 3000;   // the keep's own bound, after the 2 s stdin bound: about 5 s in all, near grok's own 5 s hook cutoff (grok lets the edit through on a timeout)
function keepRequestFor(event, platform) {
  if (!event || typeof event !== 'object' || event.hook_event_name !== 'PreToolUse') return null;
  if (!KEEP_TOOLS.has(event.tool_name)) return null;
  const input = event.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
  const file = typeof input.file_path === 'string' ? input.file_path : '';
  const cwd = typeof event.cwd === 'string' ? event.cwd : '';
  if (!file || /[\u0000-\u001f\u007f]/.test(file + cwd)) return null;
  const win = (platform || process.platform) === 'win32';
  const P = win ? require('node:path').win32 : require('node:path').posix;
  if (win && (/^[\\/]{2}/.test(file) || /^[\\/]{2}/.test(cwd))) return null;
  if (win && /^[\\/]/.test(file)) return null;   // review 1: rooted with no drive, the board would read it on its own drive
  if (!P.isAbsolute(file) && !P.isAbsolute(cwd)) return null;
  return { path: P.isAbsolute(file) ? file : P.resolve(cwd, file), cwd, session: typeof event.session_id === 'string' ? event.session_id : '' };
}

/* The headers every POST to the board carries: the report and (#5812) the keep call. */
function headersFor(env, readBoardToken) {
  /* Present the launch token when we have one (the supervisor mints it per launch
     and puts it in the pane env). Same hex shape-test as the sibling bridges: a
     partial write or a stray warning on stdout must not turn a working report into
     a silent refusal on an enforcing board. Silence is the safe default -- an
     agent launched before the mint has no token here and is identified by its pane
     exactly as before. */
  const headers = { 'content-type': 'application/json' };
  const token = String(env.KOSMOS_AGENT_TOKEN || '').trim();
  if (/^[0-9a-f]+$/.test(token)) headers['x-kosmos-agent-token'] = token;

  /* Also present the board token (the same-account credential an enforcing board
     accepts instead of a bare pane). Read via boardauth, the ONE source of truth
     for the path. Guarded to this file's cardinal rule: a token we cannot read
     must never break the agent. */
  const engine = engineDir();
  /* #4491 slice 8: with KOSMOS_AGENT_TOKEN_ONLY exactly '1' and the agent's own token above, the report goes with that
     token alone and the board token is not read (POST /api/report takes the agent's token; the same switch slice 7 gives the two CLIs, on its own branch until it merges). */
  if (!(headers['x-kosmos-agent-token'] && env.KOSMOS_AGENT_TOKEN_ONLY === '1')) try {
    const boardTok = readBoardToken ? readBoardToken() : require(require('node:path').join(engine, 'boardauth')).readToken();
    if (typeof boardTok === 'string' && boardTok) headers['x-kosmos-board-token'] = boardTok;
  } catch { /* a missed board token must never become a failed turn */ }

  /* Name this agent's Kosmos, so a board serving ANOTHER Kosmos answers 421
     rather than refusing the report as a stranger's. Same guard as above. */
  try {
    const launchidentity = require(require('node:path').join(engine, 'launchidentity'));
    headers[launchidentity.WORLD_HEADER] = launchidentity.worldHeaderValue(env);
  } catch { /* a missed world header must never become a failed turn */ }
  return headers;
}

/* #1765: a token goes only to a listener that proves it already holds it (engine/boardproof.js). Another account can
   listen on this port while the board is down. Proven through the same fetch the send uses. An engine without that
   module (older than this file), or none found at all, or one that fails to load,
   cannot check, and the send goes ahead as before. `timeoutMs` bounds the proof. */
async function mayCarry(port, headers, fetchImpl, timeoutMs) {
  let bp;
  try { bp = require(require('node:path').join(engineDir(), 'boardproof')); } catch { return true; }
  return bp.mayCarryTokensTo(`http://127.0.0.1:${port}`, headers, { fetchImpl: fetchImpl || fetch, timeoutMs });
}

/* POST one body to the board, bounded, the answer read under the same timer (a board that sent its headers and
   stalled its body would otherwise hold the hook: the Codex hook's review 3); never throws. */
async function post(port, route, headers, body, timeoutMs, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  // #1765: one deadline for the proof and the send, so the proof never adds to the hook's bound. The proof gets at
  // most half of it (as the CLI's does); the send gets what is left, and nothing is sent when nothing is left.
  const deadline = Date.now() + timeoutMs;
  if (!(await mayCarry(port, headers, doFetch, Math.max(1, Math.floor(timeoutMs / 2))))) return;
  const left = deadline - Date.now();
  if (left <= 0) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), left);
  await Promise.resolve()
    .then(() => doFetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', headers, body, signal: controller.signal, redirect: 'manual' }))
    .then((res) => (res && typeof res.text === 'function' ? res.text() : null))
    .catch(() => { /* a missed call must never become a failed turn */ })
    .finally(() => clearTimeout(timer));
}

async function main(io) {
  const o = io || {};
  const env = o.env || process.env;
  const raw = o.input !== undefined ? o.input : await readStdin();
  let event;
  try { event = JSON.parse(raw || ''); } catch { return; }
  const port = Number(env.KOSMOS_PORT) || 16180;

  /* #5812: a file about to be written. Nothing is printed: grok runs the tool when the hook answers nothing. */
  const keep = keepRequestFor(event, o.platform);
  if (keep) {
    await post(port, '/api/undo/keep', headersFor(env, o.readBoardToken), JSON.stringify(keep), o.keepTimeoutMs || KEEP_TIMEOUT_MS, o.fetchImpl);
    return;
  }

  const mapped = reportFor(event, env);
  if (!mapped) return;
  const { state, text } = mapped;
  const body = JSON.stringify(buildBody(state, text, env, mapped.on, mapped.owner, mapped.turn));
  await post(port, '/api/report', headersFor(env, o.readBoardToken), body, TIMEOUT_MS, o.fetchImpl);
}

/* Run only when invoked directly (as grok's hook does); when required as a module
   (the unit test) expose the pure mapping without firing a POST. */
if (require.main === module) {
  main().catch(() => { /* same rule as the top: never break the agent */ });
}

module.exports = { STATE_FOR_EVENT, PER_TURN_ENV, FAILED_TURN_ON, reportFor, buildBody, engineDir, keepRequestFor, headersFor, main, KEEP_TIMEOUT_MS };
