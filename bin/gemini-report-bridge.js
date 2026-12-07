#!/usr/bin/env node
'use strict';

/**
 * The Gemini side of self-reporting (#3296), the analog of
 * bin/codex-report-bridge.js. Gemini-cli has its OWN hook system (configured in
 * the agent's gemini settings.json, exactly like Claude Code's reporthook path,
 * NOT codex's launch-time `notify` flag). On each lifecycle event it runs this
 * script from INSIDE the agent's tmux pane, passing the event payload as JSON on
 * STDIN (not argv, which is codex's shape). This child inherits TMUX_PANE, which
 * is the identity /api/report resolves -- the same evidence property as
 * `kosmos report` and the codex bridge.
 *
 * ⚠️ A PANE ID IS ITSELF A CLAIM (same caveat as the codex bridge): ids are
 * enumerable and the board has no auth, so a local process can pass another
 * agent's pane. The launch token below is the stronger identity when present.
 *
 * 🔑 GEMINI CAN REPORT ITS FULL LIFECYCLE, richer than codex's single event,
 * because gemini's hook events map cleanly to the report vocabulary (measured
 * against the installed bundle, 2026-09-23):
 *   SessionStart {source}                       -> started, except source `resume` (no report,
 *       #9048)
 *   BeforeAgent  {prompt}                        -> working   (a turn started)
 *   Notification {notification_type,message}     -> needs_you (a tool needs the
 *       person; under `--approval-mode yolo` benign confirmations are
 *       auto-approved and never fire this, so a Notification that DOES fire is a
 *       genuine "yolo could not auto-handle" attention signal -- message carries
 *       the reason the route requires for needs_you)
 *   AfterAgent   {prompt,prompt_response}        -> idle      (turn complete;
 *       prompt_response is the last words, so the card can say what it finished
 *       with -- the analog of codex's last-assistant-message)
 *       ... UNLESS the session file's newest message is an error record: then blocked on
 *       "provider api (api_error)", owner provider (kosmos#9880, see FAILED_TURN_ON below)
 *   SessionEnd   {reason}                        -> stopped
 * The one hook this script is wired for but does NOT map is any event outside
 * that list: an unknown hook_event_name is ignored, not guessed at -- the same
 * "observe, don't invent" rule as the codex bridge.
 *
 * ⚠️ THIS MUST NEVER BREAK THE AGENT. Every failure is swallowed; the exit code
 * is always 0; the POST has a short timeout. A board that is down costs a
 * report, never a turn.
 */

const TIMEOUT_MS = 5000;
/* The stdin read and the POST run SEQUENTIALLY (await readStdin, then await fetch),
   so their timeouts ADD: codex's bridge takes its event on argv and bounds at
   TIMEOUT_MS alone, but this one can compound. The stdin fallback is therefore a
   SHORTER, separate bound -- a normal hook closes stdin the instant it finishes
   writing, so `end` resolves us immediately and this timer never fires; it exists
   only for the pathological "attached but never closed" case, where 2s is ample and
   caps the total worst-case stall at ~7s (2s stdin + 5s POST) rather than ~10s. The
   hook runs inside gemini's turn, so a tight bound matters (the file's cardinal rule:
   never stall the agent). */
const STDIN_TIMEOUT_MS = 2000;

/* The gemini hook_event_name -> (report state) map. `auto: true` on ALL of them
   because the MACHINE is writing this, not the agent: the route's #900/#1949/#2456
   guards keep an automatic idle/working/needs_you from erasing a DELIBERATE
   blocked/needs_you the agent filed during the turn. Without `auto`, a turn
   ending (AfterAgent -> idle) seconds after the agent filed `blocked` would erase
   it -- exactly the bug the codex bridge's #1456 comment documents. */
const STATE_FOR_EVENT = Object.freeze({
  SessionStart: 'started',
  BeforeAgent: 'working',
  Notification: 'needs_you',
  AfterAgent: 'idle',
  /* SessionEnd -> stopped. The board's #900/#1949/#2456 auto-guard shields a
     deliberate blocked/needs_you from an auto idle/working, but NOT from an auto
     stopped -- so this can overwrite a blocked the agent filed. That is intended:
     the session has actually ended, so `stopped` is the true state and a `blocked`
     on a gone agent is stale. */
  SessionEnd: 'stopped',
});

/* Set by the Windows per-turn supervisor (win32keyed.turnEnv); see reportFor. */
const PER_TURN_ENV = 'KOSMOS_PER_TURN';
const CONTINUATION_SOURCES = new Set(['resume']);   // #9048: see reportFor

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(data); } };
    try {
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => { data += chunk; });
      process.stdin.on('end', finish);
      process.stdin.on('error', finish);
      /* A hook that is invoked with no stdin attached (or one never closed) must not
         hang the child and stall gemini's turn. Resolve on the SHORT stdin bound if
         no `end` arrives; the partial (usually empty) body is then parsed and, if it
         is not valid JSON, ignored. See STDIN_TIMEOUT_MS on why this is separate from
         and shorter than the POST timeout. */
      setTimeout(finish, STDIN_TIMEOUT_MS).unref?.();
    } catch { finish(); }
  });
}

/* kosmos#9880: a turn the provider REFUSED. Measured on gemini-cli 0.72.0 in a pane (2026-12-06; the tool updated
   itself from 0.61.0 that afternoon, and the headless reading below is from 0.61.0, a made-up key, so the
   API answered 400): the turn still ends with AfterAgent, its prompt_response "[no response text]", so the card read
   idle, as if the agent had answered, and nothing said the provider refused. No hook event carries the error. The
   session file the hook is handed (transcript_path, one JSON record a line) does: a record of type "error" holding
   the API's words, written 36 ms BEFORE AfterAgent fired, then one of type "info" ("This request failed..."). So when
   a turn ends, the end of that file is read; an error record after the person's message makes the report the same
   automatic provider block the Claude and Grok bridges file, not idle.
   Review 1, read in the 0.72.0 bundle: the tool writes EVERY error its screen shows to that file as an "error" record
   (an unknown slash command, a failed extension, a shell-mode error), so only a record whose text starts "[API Error:"
   (the measured shape) is taken as the provider's. The record is appended before the turn returns and AfterAgent fires
   after it, so the order is the tool's structure, not timing.
   A stated residual, the same one the Claude and Grok bridges carry (#6209 review 7): this automatic block can replace
   a wait the agent filed on purpose in the same turn.
   NOT driven against the API: a refused conversation, a rate limit or a 5xx. What the tool writes for them was READ
   in the 0.72.0 bundle (the two tables below). Not covered: any other version, a turn that THROWS inside the tool
   (no AfterAgent), the tool's experimental agent-session screen (off by default; it records other words), and a
   HEADLESS run (Windows per-turn agents), where a refused turn fires no AfterAgent at all, so nothing here runs.
   `on` is one of the kinds a later completed turn clears (selfreport TRANSIENT_PROVIDER_BLOCK). */
const FAILED_TURN_ON = 'provider api (api_error)';
const FAILED_TURN_OWNER = 'provider';
const FAILED_WORDS = 'Its last turn failed, so it is not answering';
const TRANSCRIPT_TAIL_BYTES = 256 * 1024;   // the end of the file only: a long conversation is never read whole
const TRANSCRIPT_MAX_RECORDS = 40;          // records looked at, newest first, before giving up
/* What the card says the failure was: the HTTP status number and Google's upper-case status code only (measured:
   "400 INVALID_ARGUMENT"). Never the API's sentence: nothing on the board masks a report's words, and a provider's
   sentence can carry an account id, a URL or part of a key (the Grok bridge's rule). The record nests the API's own
   JSON as text, so its quotes arrive with backslashes; both spellings are read. */
const GOOGLE_STATUS = new Set(['CANCELLED', 'UNKNOWN', 'INVALID_ARGUMENT', 'DEADLINE_EXCEEDED', 'NOT_FOUND', 'ALREADY_EXISTS', 'PERMISSION_DENIED',
  'RESOURCE_EXHAUSTED', 'FAILED_PRECONDITION', 'ABORTED', 'OUT_OF_RANGE', 'UNIMPLEMENTED', 'INTERNAL', 'UNAVAILABLE', 'DATA_LOSS', 'UNAUTHENTICATED']);
function failedTurnCode(content) {
  if (typeof content !== 'string') return '';
  const s = content.slice(0, 4000);
  const num = /"code\\*"\s*:\s*([1-5]\d\d)(?!\d)/.exec(s);          // the key whole: "zipcode" is not a code
  const word = /"status\\*"\s*:\s*\\*"([A-Z][A-Z_]{0,39})\\*"/.exec(s);
  /* Review 2: the word must be one of Google's own status names. The API's sentence can quote request text, and a
     "status" key inside it would otherwise put a word of the person's on the card. */
  /* Review 3 and 4: the tool's other API error shape has no JSON, only "(Status: UNAVAILABLE)]", and on a 429 a
     hint follows the "]". Read in 0.72.0: that shape is built only where a turn throws, which fires no AfterAgent,
     so this covers nothing today. The "]" must end the text or be followed by a line break. */
  const tail = /\(Status: ([A-Z][A-Z_]{0,39})\)\](?=\s*$|\s*\n)/.exec(s);
  const name = (word && word[1]) || (tail && tail[1]);
  return [num && num[1], name && GOOGLE_STATUS.has(name) && name].filter(Boolean).join(' ');
}
const API_ERROR_RECORD = /^\s*\[API Error:/;   // how the tool's own text for a provider failure starts (measured)
/* Review 2, READ in the 0.72.0 bundle and NOT driven: when the model's answer is blocked, empty or cut, the tool writes
   an "error" record holding one of its own fixed sentences (handleInvalidStreamEvent), and the turn still ends with
   AfterAgent. Each is a turn that did not answer, so each blocks the card, with a short code of OURS (the sentence is
   never printed). A later version that rewords one reads idle again, as before this change. */
const TOOL_REFUSALS = [
  ['The model response was blocked due to safety settings', 'blocked_safety'],
  ['The model response was blocked due to recitation', 'blocked_recitation'],
  ['The model response was blocked due to other policy settings', 'blocked_policy'],
  ['The model returned an empty response with no text or thoughts', 'empty_response'],
  /* Review 3: the three endings round 2 missed. The tool records the stream error's own sentence for them. */
  ['Model stream ended without a finish reason', 'no_finish_reason'],
  ['Model stream ended with malformed function call', 'malformed_tool_call'],
  ['Model stream ended with unexpected tool call', 'unexpected_tool_call'],
  /* Two rows below are in the 0.72.0 bundle and written by nothing there (review 3 measured it): "The model returned
     an empty text response" is defined and unused, and "Invalid stream received from model" is the fallback for a
     stream error with no sentence, and every one has a sentence. Kept because they are the tool's own words for a
     turn that did not answer; they cover nothing today. */
  ['The model returned an empty text response', 'empty_response'],
  ['The model returned reasoning thoughts but no final response text', 'no_final_text'],
  ['Model response was truncated because it exceeded the token limit', 'token_limit'],
  ['Invalid stream received from model', 'invalid_stream'],
];
/* The short code for an error record's text, '' for a provider failure with nothing printable, null when the record
   is not a failed turn at all (the tool writes every error its screen shows as an "error" record). */
function failureOf(content) {
  if (typeof content !== 'string') return null;
  if (API_ERROR_RECORD.test(content)) return failedTurnCode(content);
  const text = content.trim();
  for (const [starts, code] of TOOL_REFUSALS) if (text.startsWith(starts)) return code;
  return null;
}
/* The last turn's error, read from the end of the session file: { code } when the newest record that is a message
   is an API error, null when it is anything else (the person's message, the model's answer), when the file cannot be
   read, or when nothing decides within the tail. Records that are not messages are stepped over: the file's own
   bookkeeping lines (their keys start with "$") and "info" and "warning" lines (the tool's hint printed after an
   error, and its notices; review 2: the tool records three kinds of screen line, info, warning and error). Never
   throws: a missed read must never become a failed turn. `fsImpl` is a seam for the test. */
function turnError(transcriptPath, fsImpl) {
  const fs = fsImpl || require('node:fs');
  if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
  let text = '';
  let fd = null;
  try {
    /* Review 1, measured: opening a FIFO never returns, and gemini waits for this hook. Only a regular file is opened.
       Review 2 opened without waiting instead (an open flag that differs by platform), and the full suite's Windows
       audit (#1732) refused that flag. So the check comes first again. Known and left: between the check and the open
       the path could be swapped for a FIFO, by someone who can already write in the agent's own session folder. */
    if (!fs.statSync(transcriptPath).isFile()) return null;
    fd = fs.openSync(transcriptPath, 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TRANSCRIPT_TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    const got = fs.readSync(fd, buf, 0, buf.length, start);
    text = buf.toString('utf8', 0, got);   // a first line cut by the tail does not parse and is stepped over below
  } catch { return null; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* nothing to do */ } } }
  const lines = text.split('\n');
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < TRANSCRIPT_MAX_RECORDS; i--) {
    if (!lines[i].trim()) continue;
    seen += 1;
    let rec;
    try { rec = JSON.parse(lines[i]); } catch { continue; }
    if (!rec || typeof rec !== 'object' || typeof rec.type !== 'string' || rec.type === 'info' || rec.type === 'warning') continue;
    const code = rec.type === 'error' ? failureOf(rec.content) : null;
    return code === null ? null : { code };
  }
  return null;
}

/* The event -> report translation, exported for tests (`env`: the environment the hook
   runs in, read only for PER_TURN_ENV). Returns { state, text } (kosmos#9496: and `turn` at a turn's two edges)
   or null for an event we do not map. It writes nothing and sends nothing, so the mapping (the
   thing most likely to drift) is testable without a live board; its one read is the agent's own session file, for
   an AfterAgent that carries no words (cameBack; `seams`: { fs, now } for the test), and for a turn that ended
   in an error (kosmos#9880, turnError; `seams.turnError` for the test). */
function reportFor(event, env, seams) {
  if (!event || typeof event !== 'object') return null;
  const state = STATE_FOR_EVENT[event.hook_event_name];
  if (!state) return null; // an unobserved event is ignored, never guessed at
  /* #4012: a PER-TURN agent (Windows: one headless gemini run per message, win32keyed.js)
     opens and closes a whole session on EVERY turn, so SessionStart/SessionEnd are turn
     edges there, not the agent's life. Measured on Windows: each turn ended on `stopped`,
     which the board reads as "it reported stopping, but it is still running" and drops the
     report, the turn's last words with it. The supervisor that runs the turns owns the
     agent's life, so those two are not reported; the turn events still are. */
  if ((state === 'started' || state === 'stopped') && env && env[PER_TURN_ENV] === '1') return null;
  /* #9048: a RESUMED session is a continuation, not a new run, so it must not report `started`, which would land over
     the agent's own needs_you or blocked and retire it though the same conversation goes on (the Claude hook's #1058
     rule). Gemini's SessionStart `source` is `startup`, `resume` or `clear` (its SessionStartSource, read in the
     installed 0.61.0 bundle: `resume` when it starts with resumed session data). Only `resume` is skipped.
     `clear` still reports `started`, unlike the Claude hook: gemini's /clear fires SessionEnd (-> stopped, which
     already replaces a deliberate wait) just before it, so skipping `started` would protect no wait and leave a live
     agent showing stopped. A missing source and any value not yet seen report `started`, as before. */
  if (state === 'started' && CONTINUATION_SOURCES.has(event.source)) return null;
  /* The last words for the card (idle), or the reason a needs_you requires. For
     needs_you the route REFUSES an empty note (selfreport.js: a needs_you/blocked
     must carry a reason/on/owner), so a Notification with no message would be
     dropped -- fall back to a plain, honest sentence so the red still lands. */
  let text = '';
  if (state === 'idle') {
    /* kosmos#9880: a turn that ended in an error is not a turn that completed (see FAILED_TURN_ON above). */
    const failed = ((seams && seams.turnError) || turnError)(event.transcript_path);
    if (failed) return { state: 'blocked', text: FAILED_WORDS + (failed.code ? ': ' + failed.code : ''), on: FAILED_TURN_ON, owner: FAILED_TURN_OWNER };
    text = typeof event.prompt_response === 'string' ? event.prompt_response : '';
  } else if (state === 'needs_you') {
    text = (typeof event.message === 'string' && event.message.trim())
      ? event.message
      : 'the agent is waiting for a person';
  }
  /* kosmos#9496: BeforeAgent and AfterAgent are a turn's two edges, and the board is told so (`turn`), because it
     cannot read that from the words: the idle carries the agent's last words and the working none, where the Claude
     hook sends two fixed sentences. With the mark, `kosmos msg --status` and `kosmos agent check` can say a Gemini
     agent took a message in and finished its turn. Not for a per-turn agent (Windows): its supervisor marks the turn's
     end itself, and that is left as it was.
     An end is marked only when the model came back in this turn (cameBack, below): AfterAgent also fires when the
     provider refused the turn, and that is no finished turn. */
  if (env && env[PER_TURN_ENV] === '1') return { state, text };
  if (state === 'working') return { state, text, turn: 'start' };
  if (state === 'idle' && cameBack(event, seams)) return { state, text, turn: 'end' };
  return { state, text };
}

/* kosmos#9496: did the model answer in the turn this AfterAgent ends? MEASURED on gemini-cli 0.61.0 (2026-12-06, an
   interactive session with a made-up key, so every turn was refused with a 400): BeforeAgent and AfterAgent both fire
   as for any turn, AfterAgent's prompt_response is exactly "[no response text]", and no session file is written.
   So: words in prompt_response, the model came back. With none (that placeholder, or nothing), the agent's own
   session file (transcript_path, in the payload) is asked: a model reply is a row of type "gemini" there (read in
   the 20 real session files of 0.61.0 on one Mac), and the turn counts only when the file's last message row is
   one, written within RECENT_REPLY_MS of now.
   READ IN THE INSTALLED 0.61.0 CODE, not measured on a live turn (review 1):
   - A reply with no text at all to a person's prompt is an error to gemini-cli (it asks the model again) and is not
     written to the file. So a turn that ends in plain silence carries NO mark, and the agent reads as not having
     finished: the reason the answer check now asks for one word (engine/answercheck.js pingText). The file branch
     marks the one silent end that is written: a reply with no text after a tool's result.
   - prompt_response is every word the model said since the prompt, not the last reply. A turn whose LATER model call
     was refused, or that was interrupted after the model had said something, still carries words, and so an end
     mark. Known and left: the bridge cannot tell that turn from a finished one, and the check's own message is one
     call with no tool, where only a failure in the middle of the reply fits.
   - AfterAgent also fires for a turn that returns before any model call (the context is full, the session's turn
     limit, a loop caught), with nothing written, and whether a refused turn's prompt is written to a file that
     already exists is not measured. So the reply row must also answer THIS prompt, and must not be one that calls
     a tool (below). A way left to a mark not earned: the same words sent twice inside RECENT_REPLY_MS, the second
     one refused.
   Only the file's last TRANSCRIPT_TAIL bytes are read, once; only a regular file is opened (a pipe there would hold
   the hook, and the hook runs inside the agent's turn); any failure reads as "did not come back". */
const NO_RESPONSE_TEXT = '[no response text]';
const RECENT_REPLY_MS = 15 * 1000;
const CLOCK_SKEW_MS = 5 * 1000;   // a reply row dated a little after now is still this turn's; one dated well after is not believed
const TRANSCRIPT_TAIL = 256 * 1024;
function cameBack(event, seams) {
  const said = typeof event.prompt_response === 'string' ? event.prompt_response.trim() : '';
  if (said && said !== NO_RESPONSE_TEXT) return true;
  const file = typeof event.transcript_path === 'string' ? event.transcript_path : '';
  if (!file) return false;
  const fs = (seams && seams.fs) || require('node:fs');
  const now = seams && Number.isFinite(seams.now) ? seams.now : Date.now();
  let text;
  let fd = null;
  try {
    if (!fs.statSync(file).isFile()) return false;   // review 1: never open a pipe or a device
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const from = Math.max(0, size - TRANSCRIPT_TAIL);
    const buf = Buffer.alloc(size - from);
    const n = fs.readSync(fd, buf, 0, buf.length, from);
    text = buf.slice(0, n).toString('utf8');
  } catch { return false; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* already closed */ } } }
  /* Review 2: the reply must be THIS turn's. Walking back from the end: the last message row must be a model reply,
     written just now, and the person's words before it (the nearest row of theirs that carries text, past any
     tool results) must be the prompt this AfterAgent names. So the reply of the turn before, still the last row
     when this turn was refused or never reached the model, earns nothing. A last line that does not parse is
     something newer being written, and is "did not come back", not a reason to believe the row before it. */
  const asked = typeof event.prompt === 'string' ? event.prompt.trim() : '';
  const lines = text.split('\n').filter((l) => l.trim());
  let replied = false;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    let row;
    try { row = JSON.parse(lines[i]); } catch { return false; }   // a torn last line, or the piece of a line the tail began inside
    if (!row || typeof row !== 'object' || typeof row.type !== 'string') continue;   // a "$set" row, or the file's head
    if (!replied) {
      if (row.type !== 'gemini') return false;   // the last message is the person's, a tool's result, or a notice
      const at = Date.parse(row.timestamp || '');
      if (!(Number.isFinite(at) && at <= now + CLOCK_SKEW_MS && now - at <= RECENT_REPLY_MS)) return false;
      /* A reply that calls a tool is not the turn's last word: its result comes back and the model is asked again.
         If that next call never went out (the context is full, the turn limit, a loop caught), this row is still
         the last one, and the turn did not finish. (The real files write such a reply twice under one id, first
         without its calls: 33 pairs in the 20 files. This reads the second; the first as a file's LAST row would
         pass, and gemini-cli fires no AfterAgent while calls are pending, read in its code, not measured.) */
      if (Array.isArray(row.toolCalls) && row.toolCalls.length) return false;
      replied = true;
      continue;
    }
    if (row.type !== 'user') continue;   // an earlier reply of the same turn (one that called a tool)
    const words = userWords(row);
    if (words === null) continue;   // a tool's result, handed back in the person's name
    return words === asked;   // an AfterAgent that names no prompt matches nothing: userWords never returns ''
  }
  return false;
}
// The text of a person's row in a gemini session file (content: [{ text }]); null for a row with none (a tool result).
function userWords(row) {
  const c = row.content;
  if (typeof c === 'string') return c.trim() || null;
  if (!Array.isArray(c)) return null;
  const parts = c.filter((x) => x && typeof x.text === 'string').map((x) => x.text);
  return (parts.length && parts.join('').trim()) || null;
}

/* #5812: just before gemini writes (write_file) or edits (replace) a file, the board is asked to keep a copy (#5153,
   only while the person's undo switch is on) and to note which agent is about to write it, as Claude Code's hook does.
   Measured on gemini-cli 0.61.0: BeforeTool's stdin carries tool_name, tool_input.file_path RELATIVE to cwd, cwd and
   session_id. The board resolves the path against ITS OWN folder, so it is made absolute here against the agent's
   cwd. Null (nothing sent) for any other event or tool, no path, a relative path with no folder, a control character
   (it would name a different file), and on win32 a UNC or device path or folder: the board resolves the path
   synchronously, and a slow or vanished share would stall it (#6033 refuses the same). `platform` is a seam. */
const KEEP_TOOLS = new Set(['write_file', 'replace']);
const KEEP_TIMEOUT_MS = 3000;   // the bash CLI's `-m 3`: never hold the edit longer
function keepRequestFor(event, platform) {
  if (!event || typeof event !== 'object' || event.hook_event_name !== 'BeforeTool') return null;
  if (!KEEP_TOOLS.has(event.tool_name)) return null;
  const input = event.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
  const file = typeof input.file_path === 'string' ? input.file_path : '';
  const cwd = typeof event.cwd === 'string' ? event.cwd : '';
  if (!file || /[\u0000-\u001f\u007f]/.test(file + cwd)) return null;
  const win = (platform || process.platform) === 'win32';
  const P = win ? require('node:path').win32 : require('node:path').posix;
  if (win && (/^[\\/]{2}/.test(file) || /^[\\/]{2}/.test(cwd))) return null;
  if (!P.isAbsolute(file) && !cwd) return null;
  return { path: P.isAbsolute(file) ? file : P.resolve(cwd, file), cwd, session: typeof event.session_id === 'string' ? event.session_id : '' };
}

/* The /api/report body, exported so the ONE field the whole correctness argument
   rests on -- `auto: true` -- is unit-testable. It silently regressed on the codex
   bridge (#1456: an auto report without this flag lets a turn ending erase a
   deliberate blocked), and dropping it here would pass green with no coverage, so it
   is asserted directly. `env` is injectable for the test; production passes
   process.env. */
function buildBody(state, text, env, turn, on, owner) {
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

/* The headers every POST to the board carries (the report and, #5812, the keep call). */
function headersFor(env, readBoardToken) {

  /* Present the launch token when we have one (the supervisor mints it per launch
     and puts it in the pane env). Same hex shape-test as the codex bridge: a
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

/* POST one body to the board, bounded; never throws (a missed call must never become a failed turn). */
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
  await Promise.resolve().then(() => doFetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', headers, body, signal: controller.signal, redirect: 'manual' }))
    .catch(() => { /* never break the agent */ })
    .finally(() => clearTimeout(timer));
}

async function main(io) {
  const o = io || {};
  const env = o.env || process.env;
  const raw = o.input !== undefined ? o.input : await readStdin();
  let event;
  try { event = JSON.parse(raw || ''); } catch { return; }
  const port = Number(env.KOSMOS_PORT) || 16180;

  /* #5812: a file about to be written. Nothing is printed: gemini runs the tool when the hook answers nothing. */
  const keep = keepRequestFor(event, o.platform);
  if (keep) {
    await post(port, '/api/undo/keep', headersFor(env, o.readBoardToken), JSON.stringify(keep), o.keepTimeoutMs || KEEP_TIMEOUT_MS, o.fetchImpl);
    return;
  }

  const mapped = reportFor(event, env, o.readTurnError ? { turnError: o.readTurnError } : undefined);
  if (!mapped) return;
  const { state, text } = mapped;
  const body = JSON.stringify(buildBody(state, text, env, mapped.turn, mapped.on, mapped.owner));
  await post(port, '/api/report', headersFor(env, o.readBoardToken), body, TIMEOUT_MS, o.fetchImpl);
}


/* Run only when invoked directly (as gemini's hook does); when required as a
   module (the unit test) expose the pure mapping without firing a POST. */
if (require.main === module) {
  main().catch(() => { /* same rule as the top: never break the agent */ });
}

module.exports = { STATE_FOR_EVENT, PER_TURN_ENV, FAILED_TURN_ON, FAILED_TURN_OWNER, FAILED_WORDS, failedTurnCode, failureOf, turnError, reportFor, buildBody, engineDir, keepRequestFor, headersFor, main, KEEP_TIMEOUT_MS };
