#!/usr/bin/env node
'use strict';

/**
 * #4043: the Antigravity (agy) side of self-reporting, the sibling of bin/grok-report-bridge.js and
 * bin/gemini-report-bridge.js. agy runs a hook command from the agent's `.agents/hooks.json` at
 * each lifecycle event, with the event's payload as JSON on stdin. It is EXPECTED to run inside the
 * agent's tmux pane and so inherit TMUX_PANE, the identity /api/report resolves; that is not yet
 * measured under the supervisor (release check #1), which is why throttleKey has fallbacks.
 *
 * 📌 MEASURED on a build Mac 2026-09-26 (agy 1.2.x, a real print-mode turn with capture hooks):
 *   PreInvocation -> PostInvocation -> Stop, in that order; every payload carries conversationId,
 *   workspacePaths, transcriptPath and modelName; Stop adds fullyIdle, terminationReason and error.
 * agy's payload does NOT name its own event, so the hook passes the event name as argv[2]
 * (`agy-report-bridge.js Stop`); engine/agyhooks.js writes the hooks that way.
 *
 * The map (report states), and what is deliberately NOT mapped:
 *   PreInvocation -> working   (a model call is starting; it fires before EVERY model call,
 *                               which follows every tool, so it is also the heartbeat)
 *   Stop          -> idle      (the loop ended; fullyIdle false or an error still ends the turn,
 *                               and the agent is alive at its prompt, so idle, never stuck working)
 *   PreToolUse    -> needs_you, ONLY for agy's `ask_question` tool (hooked with that matcher
 *                    alone; the payload's toolCall.name is checked again here): agy is stopped,
 *                    waiting for the person to answer (Gemini-Sub's spec, #4043). Its answer is
 *                    `{"decision":"allow"}`: agy's PreToolUse contract REQUIRES a decision, and
 *                    MEASURED LIVE on agy 1.2.11 (2026-09-27, the served 0.7.01 bytes) both `{}` and
 *                    `{"decision":""}` DENY the tool ("tool call denied by pre-tool hook"), so the
 *                    person was never asked. `allow` is what agy does with no hook at all here: the
 *                    supervisor launches agy with --dangerously-skip-permissions, and the matcher
 *                    lets only ask_question reach this answer. The question is agy's own tool
 *                    schema: args.questions[].question.
 *   PostToolUse   -> working, ONLY for `ask_question`: the person answered, the turn goes on.
 *   (#5812: on agy 1.2.17+, PreToolUse also runs before write_to_file and replace_file_content, for the keep; the
 *   answer for them is ASK, as below.) Everything else in PreToolUse/PostToolUse is NOT hooked: PreToolUse is agy's permission gate,
 *                    and a hook per tool is a node start inside agy's blocking loop.
 *   needs_you     -> only from a real ask_question; never from an idle loop (#4006).
 *
 * ⚠️ THIS MUST NEVER BREAK THE AGENT OR SLOW IT MUCH. agy expects JSON on stdout: `{}` (no change)
 * is printed FIRST, before anything else can fail. Every failure is swallowed and the exit code is
 * 0, and the process exits explicitly (an open stdin must not keep it alive). A repeated `working`
 * within THROTTLE_MS on the same pane is not sent at all (no requires, no POST): the same per-pane
 * 60s heartbeat as install/kosmos-report-hook.sh; a change of state always sends. The marker is
 * recorded BEFORE the POST: a working lost to a restarting board holds the next heartbeat back for
 * up to 60s, inside the board's ~5 min decay, so it is accepted rather than waiting on the answer.
 * ⚠️ UNMEASURED (release check #5): whether a subagent's or background loop's Stop fires this hook
 * while the parent waits on ask_question. If it does, its auto idle clears the needs_you. A board that is
 * down costs at most STDIN_TIMEOUT_MS + TIMEOUT_MS + the 500ms stdout flush on a call that does send.
 */

const TIMEOUT_MS = 1500;
const STDIN_TIMEOUT_MS = 1000;
/* The working heartbeat, per pane: the Claude hook's figure. */
const THROTTLE_MS = 60 * 1000;

const STATE_FOR_EVENT = Object.freeze({
  PreInvocation: 'working',
  Stop: 'idle',
  PreToolUse: 'needs_you', // ask_question only; see reportFor
  PostToolUse: 'working', // ask_question only
});
/* #4417: NOT an agy hook. The supervisor runs this bridge once with this event right after it starts an agy pane,
   because Kosmos hooks no session start for agy (1.5.25 was seen to fire SessionStart, #9496; older ones are not
   known to, and none is hooked or mapped here): its only reports come at a turn's start and end, so an agent restarted and
   not yet spoken to read "Can't tell" until its first message (Josh read that as a broken status, #4414). Kept out of
   STATE_FOR_EVENT on purpose: that map is what agy's hooks fire, and agy never fires this. kosmos#11983: it reports
   `started`, the row Claude Code's hook writes at a real startup, not `idle`: the card still reads idle (as "started"),
   and the board then knows a session began, so the agent's instructions copy is taken and an owed re-read notice ends
   (instructionreread.startedSince), and the launch is not read as a turn. It carries turn 'launch' so the readers
   that place messages by turn marks (msgstatus, answercheck) read it exactly as they read the launch idle before. The Muse front sends this event at its start
   too (engine/musefront.js). */
const LAUNCH_EVENT = 'KosmosLaunch';

/* kosmos#9817: NOT an agy hook either. The Muse front (engine/musefront.js) runs this bridge with this event when two
   turns in a row have failed (Meta refusing a conversation whose sealed reasoning belongs to another sign-in read Idle
   for five hours on Josh's board). It reports an automatic provider block, the shape Claude Code's StopFailure hook
   reports, of a kind a later turn that ends normally clears (engine/selfreport.js TRANSIENT_PROVIDER_BLOCK). */
const TURNS_FAILING_EVENT = 'KosmosTurnsFailing';
const TURNS_FAILING_ON = 'provider api (turns_failing)';
/* Meta refused the agent's conversation for good (muserun's refused: 'sealed'); the page offers a new conversation on it. */
const CONVERSATION_REFUSED_ON = 'provider api (conversation_refused)';
/* The reason a failed turn gave, as the Muse front passes it (`kosmosFailed`): one line, bounded, or ''. */
function failedWords(payload) {
  const v = payload && typeof payload === 'object' ? payload.kosmosFailed : null;
  return typeof v === 'string' ? Array.from(v.replace(/\s+/g, ' ').trim()).slice(0, 600).join('') : '';
}

/* agy's tool that asks the person something and waits (Gemini-Sub's spec, #4043). */
const ASK_TOOL = 'ask_question';

/* What agy reads on stdout. agy's PreToolUse contract REQUIRES a decision: on agy 1.2.11 `{}` and
   `{"decision":""}` were MEASURED to deny the tool (#4043's 0.7.01 regression: an agy agent could not ask its
   person anything). So PreToolUse answers from the payload, never from the event name alone:
     - ask_question: `{"decision":"allow"}`, measured to show the question and wait for the person; the
       supervisor launches agy with --dangerously-skip-permissions, so it is what agy does with no hook;
     - anything else, or a payload that did not arrive or parse: `{"decision":"ask"}`, agy's own permission
       prompt (review 1). The matcher should keep every other tool away, but that is measured for PostToolUse
       only, and the hooks file is read by ANY agy started in that folder (a person's own, run by hand, without
       the flag). An answer keyed on the event name alone would auto-allow every tool there: fail OPEN.
   Every other event answers `{}`, which its contract expects. Pinned against agy's measured contract in
   agyhooks.test.js. */
const ALLOW = '{"decision":"allow"}';
const ASK = '{"decision":"ask"}';
function answerFor(eventName, payload) {
  if (eventName !== 'PreToolUse') return '{}';
  const name = payload && payload.toolCall && payload.toolCall.name;
  return name === ASK_TOOL ? ALLOW : ASK;
}

/* #5812 item 4: just before agy writes (write_to_file) or edits (replace_file_content) a file, the board is asked to
   keep a copy (#5153, only while the person's undo switch is on) and to note which agent is about to write it (the
   board finds the agent by the folder, workspacePaths[0]; agy's conversationId never matches the Claude transcript ids
   it also looks at, so the session is carried but not what decides).
   Written only for agy 1.2.17 or newer (engine/agyhooks.js MIN_FILE_TOOL_HOOKS). MEASURED on agy 1.2.17 (card comment 6225769167): PreToolUse carries
   toolCall.name, toolCall.args.TargetFile (absolute), conversationId and workspacePaths (the agent's folder; there is
   no cwd field). The keep body is { path, cwd: workspacePaths[0], session: conversationId }. Null (nothing sent) for
   any other event or tool, a relative or missing path, a control character, and on win32 a UNC path or folder (the
   board resolves the path synchronously). `platform` is a seam. */
const KEEP_TOOLS = new Set(['write_to_file', 'replace_file_content']);
const KEEP_TIMEOUT_MS = 3000;   // the other hooks' bound; agy's handler timeout is HANDLER_TIMEOUT_S (5 s)
function keepRequestFor(eventName, payload, platform) {
  if (eventName !== 'PreToolUse' || !payload || typeof payload !== 'object') return null;
  const call = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : {};
  if (!KEEP_TOOLS.has(call.name)) return null;
  const args = call.args && typeof call.args === 'object' ? call.args : {};
  const file = typeof args.TargetFile === 'string' ? args.TargetFile : '';
  const cwd = Array.isArray(payload.workspacePaths) && typeof payload.workspacePaths[0] === 'string' ? payload.workspacePaths[0] : '';
  if (!file || /[\u0000-\u001f\u007f]/.test(file + cwd)) return null;
  const win = (platform || process.platform) === 'win32';
  const P = win ? require('node:path').win32 : require('node:path').posix;
  if (win && (/^[\\/]{2}/.test(file) || /^[\\/]{2}/.test(cwd))) return null;
  if (!P.isAbsolute(file) || (win && /^[\\/]/.test(file))) return null;
  return { path: file, cwd, session: typeof payload.conversationId === 'string' ? payload.conversationId : '' };
}

/* kosmos#7535: the Muse front's own event, not an agy hook. Muse names an edited file only AFTER it wrote it (its
   `tool.result` carries `edit_facts.path`; nothing before the write names the file, measured on Muse Code 1.4.25), so
   the front sends this once the result is read. The body is the keep body plus `after: true`, which tells the board
   to record the writer and keep NO copy (a copy taken now would hold the new text). The path must be absolute; the
   same refusals as keepRequestFor. */
const FILE_CHANGED_EVENT = 'KosmosFileChanged';
function changedRequestFor(eventName, payload, platform) {
  if (eventName !== FILE_CHANGED_EVENT || !payload || typeof payload !== 'object') return null;
  const c = payload.kosmosChanged && typeof payload.kosmosChanged === 'object' ? payload.kosmosChanged : {};
  const file = typeof c.path === 'string' ? c.path : '';
  const cwd = typeof c.cwd === 'string' ? c.cwd : '';
  if (!file || /[\u0000-\u001f\u007f]/.test(file + cwd)) return null;
  const win = (platform || process.platform) === 'win32';
  const P = win ? require('node:path').win32 : require('node:path').posix;
  if (win && (/^[\\/]{2}/.test(file) || /^[\\/]{2}/.test(cwd))) return null;
  if (!P.isAbsolute(file) || (win && /^[\\/]/.test(file))) return null;
  return { path: file, cwd, session: typeof c.session === 'string' ? c.session : '', after: true };
}

/* Whose throttle this is: the pane, else the agent's launch token (hashed), else the process that
   ran the hook (agy itself, one per agent), and 'nopane' only when none is known. A shared key
   would let one agent's heartbeat hold another's back (engine/kosmos-report-hook.js throttleKey,
   the same chain). */
function throttleKey(env, ppid) {
  const e = env || process.env;
  /* A pane id (%3) is unique only inside one tmux server, and two Kosmos worlds can run as one user,
     so the pane key carries the world's board port too: world B's %3 never reads world A's marker. */
  if (e.TMUX_PANE) return 'pane-' + String(Number(e.KOSMOS_PORT) || 16180) + '-' + String(e.TMUX_PANE);
  const token = String(e.KOSMOS_AGENT_TOKEN || '').trim();
  if (token) return 'tok-' + require('node:crypto').createHash('sha256').update(token).digest('hex').slice(0, 16);
  const parent = ppid === undefined ? process.ppid : ppid;
  if (parent && parent > 1) return 'ppid-' + parent;
  return 'nopane';
}

/* The per-agent marker: "<state> <epoch ms>" of the last report sent. */
function markerFile(env, ppid) {
  const os = require('node:os');
  const path = require('node:path');
  // A folder of ours only; otherwise a path under this file, which fails everywhere, and every repeat is sent, as when a write fails.
  const dir = ownedDir(path.join(os.tmpdir(), 'kosmos-agy-throttle')) || path.join(__filename, 'kosmos-agy-throttle');
  return path.join(dir, throttleKey(env, ppid).replace(/[^A-Za-z0-9_-]/g, '_'));
}

/* engine/privatedir.js's ownedDir, kept here because this bridge runs without the engine; engine/privatedir.test.js holds
   the two to the same answers. Made 0700, used only when a real folder (never a link) of this user's, tightened to 0700
   if looser; anything else is refused (null), never removed or replaced. */
function ownedDir(dir) {
  const fs = require('node:fs');
  if (typeof dir !== 'string' || !dir) return null;
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch (e) { if (!e || e.code !== 'EEXIST') return null; }
  let st;
  try { st = fs.lstatSync(dir); } catch { return null; }
  if (st.isSymbolicLink() || !st.isDirectory()) return null;
  if (process.platform === 'win32') return dir;
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return null;
  if ((st.mode & 0o777) !== 0o700) {
    try { fs.chmodSync(dir, 0o700); st = fs.lstatSync(dir); } catch { return null; }
    if (st.isSymbolicLink() || !st.isDirectory() || (st.mode & 0o777) !== 0o700) return null;
  }
  return dir;
}

/* Whether this report should be sent: always for a change of state, and for a repeated `working`
   only once THROTTLE_MS has passed. Records what it lets through. Never throws; on any doubt, send. */
function shouldSend(state, nowMs, env, key) {
  const fs = require('node:fs');
  const path = require('node:path');
  const file = markerFile(env);
  let last = null;
  try {
    const raw = fs.readFileSync(file, 'utf8').trim();
    const [s, t] = raw.split(' ');
    // #4569 fix 4: what follows the time (the waiting count), so a new count is not held back as a repeat (older markers have none).
    last = { state: s, at: Number(t), key: raw.split(' ').slice(2).join(' ') };
  } catch { /* no marker yet */ }
  const said = String(key || '').replace(/\s+/g, ' ').trim();
  if (last && state === 'working' && last.state === 'working' && last.key === said && Number.isFinite(last.at) && nowMs - last.at < THROTTLE_MS) return false;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, state + ' ' + nowMs + (said ? ' ' + said : ''));
  } catch { /* a marker we cannot write only costs a duplicate report */ }
  return true;
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      /* Let go of stdin without closing it (#5576, defensive): on the Linux lane fd 0 was free by the time the report
         went and the report's socket took it (libuv aborts closing a handle on fd 0 to 2). What freed it is not
         measured; destroy() was the only stdin call in between, so it is no longer made. holdStdioFds below is the
         guard either way. An agy that left stdin open cannot keep this process alive: main always ends in
         process.exit. */
      try { process.stdin.pause(); process.stdin.unref?.(); } catch { /* already closed */ }
      resolve(data);
    };
    try {
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => { data += chunk; });
      process.stdin.on('end', finish);
      process.stdin.on('error', finish);
      setTimeout(finish, STDIN_TIMEOUT_MS).unref?.();
    } catch { finish(); }
  });
}

/* #4588: Google's per-account quota, which every agy agent signed in to one account shares. Measured text (a user's
   0.7.07 board, agy on Google AI Ultra):
     API error: RESOURCE_EXHAUSTED (code 429): Individual quota reached. ... Resets in 24m54s.
   quotaResetMs returns the wait in ms when the error is that quota AND names a reset, else null. Hours, minutes and
   seconds are each optional, but at least one must be present. */
function quotaResetMs(error) {
  const e = typeof error === 'string' ? error : '';
  // The account's quota, not any RESOURCE_EXHAUSTED: Google's per-minute limit also says "Quota exceeded for metric
  // ... per minute", so the guard is the measured phrase "quota reached" (reviews 4 and 5).
  if (!/RESOURCE_EXHAUSTED/.test(e) || !/quota reached/i.test(e)) return null;
  // `m(?!s)`: the minutes of "Resets in 5m", never the m of a "500ms" (review 1). Days are read too (review 5): the
  // weekly window may print as "3d4h" (unmeasured; the measured form is "24m54s").
  const m = /Resets in\s*(?:(\d+)\s*d)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?!s))?\s*(?:(\d+)\s*s)?/i.exec(e);
  if (!m || (m[1] === undefined && m[2] === undefined && m[3] === undefined && m[4] === undefined)) return null;
  const ms = ((Number(m[1]) || 0) * 86400 + (Number(m[2]) || 0) * 3600 + (Number(m[3]) || 0) * 60 + (Number(m[4]) || 0)) * 1000;
  return ms > 0 ? ms : null;
}

/* The pure event -> report translation, exported for tests. `eventName` is argv[2]; `payload` the
   parsed stdin (may be null: the event name alone is enough). Returns { state, text } or null, with `waiting`
   (#4569) and `final` (#4612) when the Muse front's payload carries them; a quota stop (#4588) adds `until`, the
   reset as an ISO time counted from `nowMs`. */
function reportFor(eventName, payload, nowMs) {
  if (eventName === LAUNCH_EVENT) return { state: 'started', text: '', turn: 'launch' };   // #4417: up, no turn started (kosmos#11983)
  if (eventName === TURNS_FAILING_EVENT) {
    const why = failedWords(payload);
    const sealed = !!payload && typeof payload === 'object' && payload.kosmosFailedKind === 'sealed';
    const f = payload && typeof payload === 'object' ? payload.kosmosFinal : null;
    const final = f && typeof f === 'object' && typeof f.text === 'string' && f.text.trim() && typeof f.startedAt === 'string'
      ? { text: Array.from(f.text).slice(0, 4000).join(''), startedAt: f.startedAt } : undefined;
    return {
      state: 'blocked', on: sealed ? CONVERSATION_REFUSED_ON : TURNS_FAILING_ON, owner: 'provider',
      text: (sealed ? 'It cannot go on with this conversation, so it is not answering' : 'Its last turns failed, so it is not answering') + (why ? ': ' + why : ''),
      ...(final ? { final } : {}),
    };
  }
  const state = STATE_FOR_EVENT[eventName];
  if (!state) return null; // an event we did not hook is ignored, never guessed at
  if (eventName === 'PreToolUse' || eventName === 'PostToolUse') {
    /* Only ask_question, whatever the matcher let through. A PostToolUse payload carries no tool
       name in agy's docs, so it is trusted to the matcher; a PreToolUse one is checked. */
    const name = payload && payload.toolCall && payload.toolCall.name;
    if (eventName === 'PreToolUse' && name !== ASK_TOOL) return null;
    if (eventName === 'PreToolUse') {
      /* agy's schema (1.2.11 binary): args = { questions: [{ question, options, is_multi_select }] }. */
      const args = (payload.toolCall && payload.toolCall.args) || {};
      const qs = (Array.isArray(args.questions) ? args.questions : [])
        .map((q) => (q && typeof q.question === 'string' ? q.question.trim() : ''))
        .filter(Boolean);
      return { state, text: qs.length ? qs.join(' / ') : 'Antigravity is asking you a question' };
    }
    return { state, text: '' };
  }
  let text = '';
  /* #4569 fix 4: the Muse front (engine/musefront.js) runs this bridge too, and puts its queue in `kosmosWaiting`
     ({ n, yours }) on a working report. agy's own payloads never carry it. The board checks it (selfreport). */
  const w = payload && typeof payload === 'object' ? payload.kosmosWaiting : null;
  /* #4612: the Muse front's answer to the person's DM ({ text, startedAt }): on the Stop that ends the DM's turn, or
     on the working reports of the turns queued behind it, so it does not wait for the queue to drain. agy's own
     payloads never carry it. */
  const f = payload && typeof payload === 'object' ? payload.kosmosFinal : null;
  const final = (state === 'idle' || state === 'working') && f && typeof f === 'object' && typeof f.text === 'string' && f.text.trim() && typeof f.startedAt === 'string'
    ? { text: Array.from(f.text).slice(0, 4000).join(''), startedAt: f.startedAt } : undefined;   // characters
  if (state === 'working' && w && typeof w === 'object' && Number.isSafeInteger(w.n) && Number.isSafeInteger(w.yours)) {
    return final ? { state, text, waiting: { n: w.n, yours: w.yours }, final } : { state, text, waiting: { n: w.n, yours: w.yours } };
  }
  if (state === 'idle' && payload && typeof payload === 'object') {
    /* A Stop with an error is still the end of the turn; say so on the card rather than hide it. */
    if (typeof payload.error === 'string' && payload.error.trim()) text = 'The turn ended with an error: ' + payload.error.trim();
    /* kosmos#9817: the Muse front's reason for a turn that failed, so the card says it and not only its window. */
    else if (failedWords(payload)) text = 'Its last turn failed: ' + failedWords(payload);
    /* #4588: still idle (the loop has ended, and an automatic blocked would outlive the resume, #2456), but the reset
       travels in `until` so the board can show the pause and resume the agent after it. */
    const wait = quotaResetMs(payload.error);
    if (wait !== null) {
      const now = Number.isFinite(nowMs) ? nowMs : Date.now();
      return {
        state,
        /* Google's own words are kept for whoever reads the record; the board says its own sentence instead
           (status.js quotaPauseUntil's branch), and promises nothing about a resume that may be switched off. */
        // The first sentence is status.js QUOTA_REPORT_PREFIX, which the board keys on: keep them identical.
        text: "Paused: this Google account's shared Antigravity quota ran out. Google said: " + payload.error.trim(),
        until: new Date(now + wait).toISOString(),
        /* #4612: a Muse answer on the same Stop still reaches the DM; the quota does not swallow it. */
        ...(final ? { final } : {}),
      };
    }
  }
  const turn = turnOf(eventName, payload);
  if (turn) return final ? { state, text, final, turn } : { state, text, turn };
  return final ? { state, text, final } : { state, text };
}

/* kosmos#9496: a turn's two edges, so `kosmos msg --status` and `kosmos agent check` can say an Antigravity agent took
   a message in and finished its turn (the board cannot read that from the words: this bridge sends none on either).
   MEASURED on agy 1.5.25, one signed-in turn through a closed launcher (card comment 7459923261): the hooks that
   fire are SessionStart, PreInvocation, PostInvocation and Stop. UserPromptSubmit and PostResponse, though named in
   agy's program, did not fire. PreInvocation carries invocationNum, 0 for the turn's first model call; Stop carries
   fullyIdle true, error "" and terminationReason "NO_TOOL_CALL" for a turn that ended on the model's reply.
   - start: a PreInvocation whose invocationNum is exactly 0. NOT MEASURED (the one measured turn made one model
     call): that a turn's later calls count up, and that the next turn starts at 0 again. If the count never goes
     back to 0, only an agent's first turn sends a start, and its later turns read "finished the turn it was in"
     (still an answer). If every call carries 0, every call that gets past the throttle is a start, and the reader
     counts only the first start after an end (engine/msgstatus.js). Neither reading makes a false answer.
   - end: a Stop with exactly the measured shape: fullyIdle true, error "", continuationActive false and
     terminationReason "NO_TOOL_CALL". Not for a Stop with an error (the text above already says the turn ended
     with one; it is no answer), not for one still running a continuation or not fully idle, and not for a field
     that is missing or a reason nobody has seen: a changed payload reads as "has not finished its turn", never
     as a false answer. Not measured: the Stop of a turn that used tools before its reply, and whether a
     subagent's or a background loop's Stop fires this hook, with this shape, while the parent is still in its
     turn (the header above): if it does, the parent's turn would read as ended.
   An agy whose payloads differ (an older one: 1.2.x was not seen to carry invocationNum) may send neither mark, or
   a start and no end (the two are decided apart), so the check reads an Antigravity agent's turns only while its
   newest turn end on record was marked (answercheck.marksEndsNow). The check's own ping asks for one word and no
   tool, so the turn that answers it is the measured kind.
   This bridge runs for agy's own hooks on a Mac or Linux only (engine/agyrefresh.js); wired for a per-turn Windows
   agent it would have to stand down for KOSMOS_PER_TURN=1 as the Gemini and Grok bridges do.
   The Muse front (engine/musefront.js) sends its own PreInvocation and Stop through this bridge with neither field,
   so a Muse agent gets no mark and stays "cannot tell", as before. No payload carries the reply's words, so unlike
   Grok an end does not need them; that a NO_TOOL_CALL with no error is a reply is the measured premise. */
function turnOf(eventName, payload) {
  if (!payload || typeof payload !== 'object') return undefined;
  if (eventName === 'PreInvocation' && payload.invocationNum === 0) return 'start';
  if (eventName === 'Stop' && payload.fullyIdle === true && payload.terminationReason === 'NO_TOOL_CALL'
    && payload.error === '' && payload.continuationActive === false && !failedWords(payload)) return 'end';
  return undefined;
}

/* The throttle's key for a mapped report (shouldSend): a working with the same key within THROTTLE_MS is not sent.
   #4612: a working report that newly carries an answer is not a repeat, so the answer is part of the key.
   kosmos#9496: a turn's start has no key of its own. Every Stop is an idle, and a working after an idle is a change
   of state, which is always sent; so a start is held back only when no Stop came since the last working, and there
   the reader would not count it (a start that follows a start, engine/msgstatus.js). A key of its own would let a
   run of starts switch the throttle off inside agy's blocking loop (review 1). */
function sendKeyFor(mapped) {
  return (mapped.waiting ? mapped.waiting.n + '/' + mapped.waiting.yours : '') + (mapped.final ? ' answer ' + mapped.final.startedAt : '');
}

/* The /api/report body. `auto: true` is the field the correctness argument rests on (a turn ending
   must not erase a blocked the agent filed deliberately, #1456); asserted by the test.
   `final` (#4612) is the 5th argument and `until` (#4588, a quota reset) the 6th. */
function buildBody(state, text, env, waiting, final, until, on, owner, turn) {
  const e = env || process.env;
  const body = { state, text, on: on || '', owner: owner || '', until: until || '', auto: true, from_pane: e.TMUX_PANE || '' };   // on, owner: kosmos#9817
  if (waiting) body.waiting = waiting;   // #4569 fix 4
  if (final) body.final = final;         // #4612
  if (turn === 'start' || turn === 'end' || turn === 'launch') body.turn = turn;   // kosmos#9496: see turnOf; launch: kosmos#11983
  return body;
}

/* Where the engine is, for the board token and the world header: beside this file in a checkout
   or bundle, else through the engine-path pointer installSupervisor writes (the grok bridge's
   #4012 note). Null when neither resolves; the report then goes without those headers. */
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

let answered = false;
/* One answer, marked written only once the write did not throw, so the exit-path fallback still answers if the
   real one failed (review 2). */
function answer(text) {
  if (answered) return;
  try { process.stdout.write(text + '\n'); answered = true; } catch { /* the exit path tries again */ }
}
/* Resolves once everything written to stdout has been handed to the pipe: process.exit right after a write does
   not guarantee a pipe is flushed (review 2), and a truncated answer is a deny to agy. Bounded, so a stuck pipe
   cannot hold agy's hook past its timeout. */
function flushed() {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 500);
    t.unref?.();
    try { process.stdout.write('', () => { clearTimeout(t); resolve(); }); } catch { clearTimeout(t); resolve(); }
  });
}

/* #5576: before any socket opens, put the null device on whichever of fds 0 to 2 is free, lowest first, so it gets
   that number and no socket can. libuv aborts when it closes a handle whose fd is 0 to 2. Whoever freed the fd, this
   holds it, if it closed it before this runs. Returns the fds it filled; never throws. On Windows the fds are the C
   runtime's and sockets never use them, so it is harmless there (it may open NUL on a free one) and protects nothing. */
function holdStdioFds(fsMod = require('node:fs'), devNull = require('node:os').devNull) {
  const filled = [];
  for (const fd of [0, 1, 2]) {
    let free = false;
    try { fsMod.fstatSync(fd); } catch (e) { free = Boolean(e && e.code === 'EBADF'); }
    if (!free) continue;
    try {
      const got = fsMod.openSync(devNull, fd === 0 ? 'r' : 'w');
      if (got === fd) filled.push(fd);
      else fsMod.closeSync(got);   // a lower number was taken meanwhile: do not leave a stray fd behind
    } catch { /* best effort: the report still goes */ }
  }
  return filled;
}

/* The headers a call to the board carries: the agent's token, the board token unless token-only, the world header.
   #4491 slice 8: with KOSMOS_AGENT_TOKEN_ONLY exactly '1' and the agent's own token, the board token is not read: POST
   /api/report and POST /api/undo/keep both take the agent's token (undo/keep narrows it to the agent's own sessions). */
function boardHeaders(env) {
  const headers = { 'content-type': 'application/json' };
  const token = String(env.KOSMOS_AGENT_TOKEN || '').trim();
  if (/^[0-9a-f]+$/.test(token)) headers['x-kosmos-agent-token'] = token;
  const engine = engineDir();
  if (!(headers['x-kosmos-agent-token'] && env.KOSMOS_AGENT_TOKEN_ONLY === '1')) try {
    const boardTok = require(require('node:path').join(engine, 'boardauth')).readToken();
    if (typeof boardTok === 'string' && boardTok) headers['x-kosmos-board-token'] = boardTok;
  } catch { /* a missed board token must never become a failed turn */ }
  try {
    const launchidentity = require(require('node:path').join(engine, 'launchidentity'));
    headers[launchidentity.WORLD_HEADER] = launchidentity.worldHeaderValue(env);
  } catch { /* a missed world header must never become a failed turn */ }
  return headers;
}
/* #1765: a token goes only to a listener that proves it already holds it (engine/boardproof.js). Another account can
   listen on this port while the board is down. Proven through the same fetch the send uses. An engine without that
   module (older than this file), or none found at all, or one that fails to load,
   cannot check, and the send goes ahead as before. `timeoutMs` bounds the proof; each
   caller gives it at most half its own bound and sends in what is left, so the proof never adds to that bound. */
async function mayCarry(port, headers, fetchImpl, timeoutMs) {
  let bp;
  try { bp = require(require('node:path').join(engineDir(), 'boardproof')); } catch { return true; }
  return bp.mayCarryTokensTo(`http://127.0.0.1:${port}`, headers, { fetchImpl: fetchImpl || fetch, timeoutMs });
}

/* #5812: one keep call, bounded at KEEP_TIMEOUT_MS; never throws. `fetchImpl` is a seam. The answer's body is not
   read: this bridge ends with process.exit (the finally below main), so a board that sends its headers and stalls
   its body cannot hold agy's hook, unlike the Codex and Grok bridges, which must read it under their timer. */
async function postKeep(body, env, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const port = Number(env.KOSMOS_PORT) || 16180;
  const headers = boardHeaders(env);   // #1765: built once, so the token sent is the token proven
  // #1765: one deadline for the proof and the keep (see mayCarry).
  const deadline = Date.now() + KEEP_TIMEOUT_MS;
  if (!(await mayCarry(port, headers, doFetch, Math.floor(KEEP_TIMEOUT_MS / 2)))) return;
  const left = deadline - Date.now();
  if (left <= 0) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), left);
  await Promise.resolve()
    .then(() => doFetch(`http://127.0.0.1:${port}/api/undo/keep`, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal, redirect: 'manual' }))
    .catch(() => { /* a missed keep must never stop the edit */ })
    .finally(() => clearTimeout(timer));
}
async function main() {
  /* agy reads our stdout as the hook's answer. Every event but PreToolUse: first, always. PreToolUse's answer
     depends on the tool, so it waits for the payload (readStdin gives up after STDIN_TIMEOUT_MS, inside agy's
     HANDLER_TIMEOUT_S), and if anything fails before it is written, the exit path answers ASK. */
  const eventName = process.argv[2] || '';
  if (eventName !== 'PreToolUse') answer(answerFor(eventName));
  // kosmos#9817 review 1: the Muse front's failing event is not an agy hook either, and was dropped here, so nothing of it
  // reached the board (bridges.board-proof-1765.test.js runs it as a child now).
  if (!STATE_FOR_EVENT[eventName] && eventName !== LAUNCH_EVENT && eventName !== TURNS_FAILING_EVENT && eventName !== FILE_CHANGED_EVENT) return;
  const raw = await readStdin();
  let payload = null;
  try { payload = JSON.parse(raw || ''); } catch { /* the event name alone still reports */ }
  if (eventName === 'PreToolUse') answer(answerFor(eventName, payload));
  /* #5812 item 4: a file about to be written. The answer above (ASK) is already out; agy waits for this process to
     exit before it runs the tool, so the keep still lands before the write. Bounded (postKeep), and no report follows
     (reportFor maps no tool but ask_question). */
  const keep = keepRequestFor(eventName, payload) || changedRequestFor(eventName, payload);   // kosmos#7535
  if (eventName === FILE_CHANGED_EVENT && !keep) return;   // nothing readable to record, and never a state report
  if (keep) {
    await new Promise((resolve) => setImmediate(resolve));
    holdStdioFds();
    await postKeep(keep, process.env);
    return;
  }
  const mapped = reportFor(eventName, payload, Date.now());
  if (!mapped) return;
  const now = Date.now();
  if (!shouldSend(mapped.state, now, process.env, sendKeyFor(mapped))) return;

  const port = Number(process.env.KOSMOS_PORT) || 16180;
  const headers = boardHeaders(process.env);   // review 3: one header builder for the report and the keep
  /* #5576: hold a free fd 0 to 2 so the request's socket cannot take one. One turn of the loop first, so a close of
     fd 0 left pending by the stdin handling (a handle close lands a phase later) is done before the guard looks
     (review 2). PREMISE: whatever frees fd 0 has done so by then (the Linux trace showed it free already at fetch
     begin); a close that lands while the request is opening is not covered. */
  await new Promise((resolve) => setImmediate(resolve));
  holdStdioFds();
  // #1765: one deadline for the proof and the report (see mayCarry).
  const deadline = Date.now() + TIMEOUT_MS;
  if (!(await mayCarry(port, headers, undefined, Math.floor(TIMEOUT_MS / 2)))) return;
  const left = deadline - Date.now();
  if (left <= 0) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), left);
  await fetch(`http://127.0.0.1:${port}/api/report`, {
    method: 'POST', headers, body: JSON.stringify(buildBody(mapped.state, mapped.text, process.env, mapped.waiting, mapped.final, mapped.until, mapped.on, mapped.owner, mapped.turn)), signal: controller.signal,
    redirect: 'manual',   // kosmos#6464: the board never redirects; never carry the tokens elsewhere
  }).catch(() => { /* a missed report must never become a failed turn */ })
    .finally(() => clearTimeout(timer));
}

if (require.main === module) {
  main().catch(() => { /* never break the agent */ })
    .finally(async () => {
      if ((process.argv[2] || '') === 'PreToolUse') answer(ASK);
      await flushed();
      process.exit(0);
    });
}

module.exports = { turnOf, sendKeyFor, FILE_CHANGED_EVENT, changedRequestFor, TURNS_FAILING_EVENT, TURNS_FAILING_ON, CONVERSATION_REFUSED_ON, keepRequestFor, postKeep, KEEP_TOOLS, KEEP_TIMEOUT_MS, STATE_FOR_EVENT, LAUNCH_EVENT, ASK_TOOL, ALLOW, ASK, answerFor, throttleKey, TIMEOUT_MS, STDIN_TIMEOUT_MS, THROTTLE_MS, markerFile, ownedDir, shouldSend, quotaResetMs, reportFor, buildBody, engineDir, holdStdioFds };
