'use strict';
/**
 * #3939 slice 2: one Muse Code turn, engine side only. Not wired into agent creation yet (a later
 * slice); nothing on any page calls it.
 *
 * What the research on card #3939 measured (Homer's Windows captures, Angel's Mac run):
 *   - `muse exec --json` streams JSONL on stdout, one event per line. The answer arrives as
 *     `run.output.delta` events (payload.text) and a final `run.terminal.completed` (payload.text,
 *     payload.terminal). Every event carries the session in `stream.id` when `stream.kind` is
 *     "session"; `run.model.configured` names the model (payload.model_id).
 *   - A session is pinned to its workspace: a turn without `--workspace` refuses to resume. So every
 *     turn passes `--workspace`.
 *   - Muse refused a data folder whose path ran through a symlink (/tmp on macOS is one); the
 *     workspace is resolved to its real path first as a precaution (only the data folder was measured).
 *   - Two turns on one session at once: the second exits 1 ("already in use"). Different sessions
 *     run side by side.
 *   - `muse exec` writes a session register in the REAL ~/Library/Application Support/Muse whatever
 *     HOME says, so this module never overrides HOME (it passes the environment through unchanged).
 *
 * Every run goes through the live-execution gate (CLAUDE.md convention 3), is stopped with SIGKILL at
 * its timeout, and has a hard-cap timer of its own, so runTurn() never hangs and never rejects.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const musestatus = require('./musestatus');

/* A coding turn can take minutes (Homer's measured turns: 25 to 47 s). Past this, Kosmos stops it. */
const TURN_TIMEOUT_MS = 10 * 60 * 1000;
/* Our own backstop past the timeout, in case the child outlives even the SIGKILL wait. */
const TURN_HARD_CAP_MS = TURN_TIMEOUT_MS + 30 * 1000;
/* Homer's 80-event turn was well under a megabyte; a turn far past this is not one Kosmos reads whole. */
const TURN_MAX_BUFFER = 16 * 1024 * 1024;
/* The approval modes Muse takes (`--approval-mode`); anything else is refused before a run. */
const APPROVAL_MODES = Object.freeze(['untrusted', 'on-request', 'never']);
const DEFAULT_APPROVAL_MODE = 'on-request';   // Muse's own default: it asks before acting
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COULD_NOT_RUN = 'Kosmos could not run Muse Code just now';
const TIMED_OUT = 'Muse Code did not finish the turn in time';
const NOT_WIRED_UP = 'Muse Code is not wired up on this computer yet';
const STOPPED = 'Stopped before Muse Code finished';
/* A turn Meta refused for want of a sign-in. kosmos#5953: engine/win32muse.js reads this exact answer to say so on Windows.
   Muse Code 1.4.25 (Homer, 12-01) words it "missing meta credentials: run `muse login` or set META_API_KEY, ...", which the
   match below still reads by its first words. */
const NOT_SIGNED_IN = 'Muse Code is not signed in on this computer';
/* The session is still held by a turn that is ending (#4569: the front retries a stop note on this). */
const BUSY = 'Muse Code is still working on this agent\'s last turn';
/* kosmos#7615 item 4 (Josh's 0.7.75 report): Meta's "429 Subscription quota exhausted", with its reset time, reached the
   person only as COULD_NOT_RUN. Said as a quota, with Meta's words for the refusal and its reset time.
   Review 7 changed the principle again, after six rounds each found new wordings on both sides (a rate limit read as a
   quota; a key, path or e-mail address quoted beside the sentence). A missed quota leaves today's "could not run"; a
   quota claimed wrongly sends the person to billing, and a line quoted whole can carry anything. So:
   - a refusal names Meta's subscription or usage quota and the refusal word together, or is insufficient_quota;
   - any sign of a rate limit, a notice, a fallback or a tool's limit on the line refuses it (NOT_A_REFUSAL);
   - only the refusal's own words and a reset time are quoted, each a match of a pattern that admits letters, digits and
     a few separators, so nothing else on the line can reach the person, however it is written.
   Weakest premise: no capture of Muse's quota output exists, so Meta's real wording may be missed. That fails safe. */
/* Review 4: "stopped", true whether the turn ran partway (its text is written before this) or not at all. */
const QUOTA_HEAD = 'Meta\'s usage quota for Muse Code is used up, so Muse Code stopped';
const QUOTA_REFUSED = new RegExp([
  /(?<![a-z])(?:subscription|usage)(?:\s+|_)quota(?:\s+|_)(?:(?:is|has\s+been|was)\s+)?(?:exhausted|exceeded)(?![a-z_])/.source,
  /(?<![a-z])(?:exhausted|exceeded)\s+(?:your|the)\s+(?:(?:current|monthly|daily)\s+)?(?:subscription|usage)\s+quota(?![a-z_])/.source,
  /(?<![a-z])insufficient_quota(?![a-z_])/.source,
].join('|'), 'i');
/* Not a refusal, whatever else the line says (reviews 2 to 6): a negation; a false flag ("quota_exceeded": false); a
   share below 100% or a threshold; a rate, a burst, a window or a concurrency limit; a fallback Muse moved past; a
   tool's limit; or a quota on this computer (a disk or storage quota, EDQUOT). "0%" and "100%" are not notices, and a
   URL's "%3A" is not a share. */
const NOT_A_REFUSAL = new RegExp([
  /\b(?:not|never)\s+(?:yet\s+)?(?:exhausted|exceeded)\b|n't\s+(?:yet\s+)?(?:exhausted|exceeded)\b/.source,
  /\b(?:if|whether|when|unless|once)\b[^.;]{0,40}\b(?:exhausted|exceeded)\b/.source,   // review 8: help text, not a refusal
  /(?:exhausted|exceeded)["']?\s*[:=]\s*["']?(?:false|0|no|null)\b(?!\s*%)/.source,
  /\b[1-9]\d?(?:\.\d+)?\s*%(?![0-9A-Fa-f]{2})|\bpercent\b|\bthreshold\b/.source,
  /\b(?:rate|burst|concurren\w*|parallel|throttl\w*|rpm|tpm|rps|qps)\b|\bper[\s-](?:second|minute|hour|request|key)\b/.source,
  /\brate[\s_-]?limit|\/\s*(?:s|sec|second|min|minute|h|hr|hour)\b|\bcurrent\s+(?:second|minute|hour)\b/.source,   // review 8
  /\b(?:requests?|tokens?|calls?)[\s-]per\b|\b(?:fall(?:ing)?\s*back|fallback|switching|continuing)\b|\btools?\b/.source,
  /\b(?:disk|storage|file|inode|user|group)\b[^.;]{0,20}\bquota\b|\bEDQUOT\b/.source,
].join('|'), 'i');
/* Review 1 and 2: a stderr line that says Muse is retrying is one it may have recovered from (review 3: "retried" too). */
const RETRYING = /\bretr(?:ied|ying)\b/i;
/* A wait of under an hour is a rate limit's, not a quota's reset (review 6): "try again in 2s", "retry-after: 30".
   Review 8: "after" and "resets in" too, and a wait with no number ("in a few seconds", "shortly"). A number followed by
   "-" or ":" is a date or a clock time, never a wait. */
const SHORT_WAIT = /\b(?:(?:try\s+again|retry|wait|resets?)(?:\s+(?:in|after))?|retry[-_]after\s*[:=]?)\s*(\d+(?:\.\d+)?)(?![\d.:-])\s*(ms|s|sec|secs|seconds?|m|mins?|minutes?|h|hrs?|hours?)?(?![a-z])/gi;
const VAGUE_WAIT = /\b(?:in|after)\s+(?:a\s+(?:few\s+)?(?:seconds?|moments?|minutes?|bit|while)|moments?|seconds)\b|\bshortly\b/i;
function shortWait(line) {
  if (VAGUE_WAIT.test(line)) return true;
  for (const m of line.matchAll(SHORT_WAIT)) {
    const n = Number(m[1]); const u = (m[2] || 's').toLowerCase();
    const secs = u === 'ms' ? n / 1000 : u[0] === 'm' ? n * 60 : u[0] === 'h' ? n * 3600 : n;
    if (secs < 3600) return true;
  }
  return false;
}
/* The reset time, when the line gives one after the refusal: a date, a date and time, or a clock time, with Z or UTC. */
const RESET_AT = /\b(?:resets?|reset\s+at|until|retry\s+(?:after|at)|try\s+again\s+(?:after|at))\b[:\s]+(?:(?:at|on)\s+)?(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?(?:\s?(?:Z|UTC))?|\d{1,2}:\d{2}(?:\s?(?:Z|UTC))?)/i;
/* What is quoted: the refusal's own words, spaces made single, then the reset time in brackets. Nothing else. */
// Review 8: a zone or offset the pattern does not keep ("+05:30", "PST") would make the quoted time wrong, so none is.
const OTHER_ZONE = /^\s*(?:[+-]\d{2}:?\d{2}\b|[A-Z]{2,5}\b)/;
function quoted(line) {
  const m = QUOTA_REFUSED.exec(line);
  const words = m[0].replace(/\s+/g, ' ');
  const tail = line.slice(m.index + m[0].length);
  const at = RESET_AT.exec(tail);
  // Review 8: only right after the refusal, or as the next sentence's start ("... exhausted. Resets at ..."), never a
  // later clause's "until" ("Session valid until ...").
  const between = at ? tail.slice(0, at.index).replace(/\([^)]*\)/g, '') : '';
  const own = at && /^[\s,.;:-]*$/.test(between) && !OTHER_ZONE.test(tail.slice(at.index + at[0].length));
  return own ? words + ' (resets ' + at[1].replace(/\s+/g, ' ') + ')' : words;
}
/* What Meta said, for the LAST line of `text` that says the quota refused the run (review 1: an earlier one may be a
   refusal Muse recovered from before failing for another reason); null when none does. `skipRetrying` for stderr only
   (review 2: a failure event is the run's end, never a retry in progress). */
function quotaLine(text, skipRetrying = false) {
  let found = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (QUOTA_REFUSED.test(line) && !NOT_A_REFUSAL.test(line) && !shortWait(line)
      && !(skipRetrying && RETRYING.test(line))) found = line;
  }
  return found === null ? null : quoted(found);
}
const quotaBecause = (words) => QUOTA_HEAD + '. Meta said: ' + words;
/* The words the RUN's failure says, and only those (review 1: an allowlist). A run failure is a terminal event that did
   not complete, or an event of exactly type run.failed or run.error: never a tool's event (review 2: run.tool.failed
   carries a command's output). Its words are the strings `error`, `error.message`, `message` and `reason`, no deeper
   (review 2: deeper fields carry request headers). Never the event's JSON. */
const RUN_FAILURE_TYPES = ['run.failed', 'run.error'];
function failureWords(jsonl) {
  const out = [];
  for (const l of String(jsonl || '').split('\n')) {
    let ev; try { ev = JSON.parse(l); } catch { continue; }
    if (!ev || typeof ev !== 'object' || typeof ev.payload_type !== 'string') continue;
    const p = ev.payload && typeof ev.payload === 'object' ? ev.payload : {};
    const failed = (ev.payload_type === 'run.terminal.completed' && p.terminal !== 'completed')
      || RUN_FAILURE_TYPES.includes(ev.payload_type);
    if (!failed) continue;
    const e = p.error;
    for (const v of [e, e && typeof e === 'object' ? e.message : null, p.message, p.reason]) {
      if (typeof v === 'string' && v.trim()) out.push(v);
    }
  }
  return out.join('\n');
}
/* Which sentence says the quota refused this turn. A run failure with words of its own is the run's own account of why it
   ended, so only those are read; stderr is read only when there is none (review 2: an earlier stderr warning must not
   override a failure that names another cause). */
// Review 3: a failure whose words are only a generic code ("provider_error") names no cause, so stderr is still read.
// Review 8: only a generic one; "context_length_exceeded" or "rate_limit_exceeded" names its cause, and stderr loses.
const GENERIC_CODE = /^(?:provider_error|error|errored|unknown|unknown_error|failed|failure|internal_error|internal_server_error|server_error|\d{3})$/i;
const CODES_ONLY = (said) => said.split('\n').every((l) => GENERIC_CODE.test(l.trim()));
function quotaRefusal(stderr, stdout) {
  const said = failureWords(stdout);
  if (!said) return quotaLine(stderr, true);
  return quotaLine(said) || (CODES_ONLY(said) ? quotaLine(stderr, true) : null);
}

/* kosmos#9817 (Josh's board, 12-03): after a new Muse sign-in Meta refused every turn of an agent's existing conversation
   with "API error 400: reasoning encrypted_content was not issued to this caller", and the person saw only COULD_NOT_RUN
   for five hours. A Muse conversation sends its past sealed reasoning back with every turn, and Meta takes it only from
   the sign-in that received it, so this conversation can never go on; a new one can. Said as that, with Meta's own words.
   Built like the quota refusal above: only a match of these patterns is quoted (Meta's sentence, its status, and a
   request id of letters, digits, _ and -), so nothing else on the line can reach the person.
   Weakest premise: the wording is known only from the line quoted in that report; no capture of the failing turn's raw
   output exists here (no conversation on this computer predates its Muse sign-in). A wording this misses leaves
   COULD_NOT_RUN, as before. */
const SEALED_HEAD = 'Meta would not continue this conversation: its saved reasoning belongs to a different Muse sign-in, so Muse Code stopped';
/* Review 3: the field's real name has a dot (`reasoning.encrypted_content`), and it may come in backticks. */
const SEALED_REFUSED = /(?:\bAPI\s+error\s+\d{3}\s*:\s*)?`?\breasoning[\s._]+encrypted[_ .]?content\b`?\s+was\s+not\s+issued\s+to\s+this\s+caller\b/i;
const REQUEST_ID = /\brequest[ _-]?id\b["']?\s*[:=]\s*["']?([A-Za-z0-9][A-Za-z0-9_-]{5,63})(?![A-Za-z0-9_-])/i;
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;   // colour and cursor codes, which a terminal tool writes inside a sentence
/* Meta's words for the LAST line of `text` that carries the refusal, with the request id when that line names one;
   null when none does. Colour codes are taken out first, and a sentence a tool wrapped over two lines is found in the
   two ADJACENT lines read as one (review 4: never the whole text flattened, which stitched unrelated lines and took
   a request id from anywhere).
   `fromStderr` (review 4, undoing my round-3 widening): stderr is not the run's own verdict. It can hold a retry that
   recovered, an echoed prompt or a debug line, so there a retry notice does not count and the sentence must come with
   Meta's status in front ("API error 400: ..."), the one form the report shows. */
/* Review 5: read against the LINE, not the match: the status must open the line, after at most two short log words
   ("ERROR ", "muse: error:"), so a line that only quotes the whole sentence (an echoed prompt) is not Meta's answer. */
const STATUS_PREFIX = /^(?:\S{1,12}\s+){0,2}API\s+error\s+\d{3}\s*:/i;
function sealedLine(text, fromStderr = false) {
  const lines = String(text || '').replace(ANSI, '').split('\n').map((l) => l.trim());
  const counts = (line) => {
    if (fromStderr && RETRYING.test(line)) return false;
    const m = SEALED_REFUSED.exec(line);
    return !!m && (!fromStderr || (STATUS_PREFIX.test(line) && line.indexOf(m[0]) <= 26));
  };
  let found = null;
  for (const line of lines) if (counts(line)) found = line;
  if (found === null) {
    for (let i = 0; i + 1 < lines.length; i++) {
      if (!lines[i] || !lines[i + 1]) continue;
      if (fromStderr && (RETRYING.test(lines[i]) || RETRYING.test(lines[i + 1]))) continue;
      const pair = lines[i] + ' ' + lines[i + 1];
      if (counts(pair)) found = pair;
    }
  }
  if (found === null) return null;
  const words = SEALED_REFUSED.exec(found)[0].replace(/[\s`]+/g, ' ').trim();
  const id = REQUEST_ID.exec(found);
  return id ? words + ' (request ' + id[1] + ')' : words;
}
/* Read from the same places, in the same order, as quotaRefusal: the run's own failure words, else stderr; and stderr
   also when those words are only a status. Review 4: "API error 400" and "Bad Request" name no other cause, so they
   count as generic here; a run that names another cause (a context length, a panic) is never overridden by stderr. */
const STATUS_ONLY_LINE = /^(?:API\s+error\s+\d{3}(?:\s*:\s*Bad\s+Request)?|(?:\d{3}\s+)?Bad\s+Request|HTTP\s+\d{3}|invalid_request_error|Request\s+failed)[.:]?$/i;
const STATUS_ONLY = (said) => said.split('\n').every((l) => GENERIC_CODE.test(l.trim()) || STATUS_ONLY_LINE.test(l.trim()));
function sealedRefusal(stderr, stdout) {
  const said = failureWords(stdout);
  if (!said) return sealedLine(stderr, true);
  return sealedLine(said) || (STATUS_ONLY(said) ? sealedLine(stderr, true) : null);
}
const sealedBecause = (words) => SEALED_HEAD + '. Meta said: ' + words;
/* Why a turn that did not complete failed, when Meta's refusal says so: { because, refused } or null. `refused` is the
   kind, for the front (kosmos#9817: it counts these, and offers a new conversation). The quota is read first, as before. */
function refusalOf(stderr, stdout) {
  const q = quotaRefusal(stderr, stdout);
  if (q) return { because: quotaBecause(q), refused: 'quota' };
  const s = sealedRefusal(stderr, stdout);
  return s ? { because: sealedBecause(s), refused: 'sealed' } : null;
}

/**
 * The arguments for one turn, or { error } when an input is not one Kosmos will hand Muse.
 * `--trust-workspace`: the agent's folder is Kosmos's own, and Muse reads its AGENTS.md project rules
 * only in a trusted workspace. `--no-foreign-personal-context`: keeps other tools' personal rules out
 * (weakest premise: not yet observed what it excludes; the signed-in Mac run should confirm).
 * `--user-input-auto-resolve`: headless, so a question to the user is cancelled rather than waited on.
 * `--disable-sandbox` (#4569, Josh's first real Muse agent): Muse runs every shell command in its own sandbox,
 * on by default with network "proxy-only", which blocked the CLI's direct connection to the board on 127.0.0.1
 * (whether it is loopback alone or every direct connection is not measured), so the agent's `kosmos reply` never
 * reached the board and it answered only in its own terminal. The CLI also writes its auth headers to a temp
 * file before every call (install/kosmos kosmos_curl), which a filesystem sandbox may refuse. `--approval-mode never` does not turn that sandbox off.
 * Chosen over `--sandbox-network enabled` because this flag is named verbatim in `muse exec --help` (1.4.1) and
 * takes no value, while the network mode's accepted values are not listed there, and a value Muse refuses would
 * fail every turn. Codex agents run the same way (--dangerously-bypass-approvals-and-sandbox).
 */
function turnArgs({ workspace, sessionId, prompt, approvalMode } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) return { error: 'there is nothing to send' };
  if (!UUID_RE.test(String(sessionId || ''))) return { error: 'the session id is not one Muse takes' };
  const mode = approvalMode || DEFAULT_APPROVAL_MODE;
  if (!APPROVAL_MODES.includes(mode)) return { error: 'that approval mode is not one Muse takes' };
  // Absolute only (round 1): a relative path would resolve against the board's own folder.
  if (typeof workspace !== 'string' || !path.isAbsolute(workspace)) return { error: 'the agent\'s folder is not there' };
  let real;
  try { real = fs.realpathSync(workspace); } catch { return { error: 'the agent\'s folder is not there' }; }
  try { if (!fs.statSync(real).isDirectory()) return { error: 'the agent\'s folder is not a folder' }; } catch { return { error: 'the agent\'s folder is not there' }; }
  return {
    args: ['exec', '--json', '--workspace', real, '--session-id', String(sessionId), '--approval-mode', mode,
      '--disable-sandbox', '--trust-workspace', '--no-foreign-personal-context', '--user-input-auto-resolve', '--', prompt],
    workspace: real,
  };
}

/**
 * What a turn's JSONL says: { sessionId, model, text, done, terminal, events, unreadable }.
 * `text` is the final answer when the turn completed, else the deltas joined; a line that is not JSON
 * is counted, never guessed at.
 */
function parseEvents(jsonl) {
  const out = { sessionId: null, model: null, text: '', done: false, terminal: null, events: 0, unreadable: 0 };
  let deltas = '';
  for (const line of String(jsonl || '').split('\n')) {
    if (!line.trim()) continue;
    let ev;
    try { ev = JSON.parse(line); } catch { out.unreadable += 1; continue; }
    if (!ev || typeof ev !== 'object') { out.unreadable += 1; continue; }
    out.events += 1;
    if (!out.sessionId && ev.stream && ev.stream.kind === 'session' && typeof ev.stream.id === 'string') out.sessionId = ev.stream.id;
    const p = ev.payload && typeof ev.payload === 'object' ? ev.payload : {};
    if (ev.payload_type === 'run.model.configured' && typeof p.model_id === 'string') out.model = p.model_id;
    else if (ev.payload_type === 'run.output.delta' && typeof p.text === 'string') deltas += p.text;
    else if (ev.payload_type === 'run.terminal.completed') {
      if (p.terminal !== undefined) out.terminal = p.terminal;
      // Finished only when Muse says the run COMPLETED (round 1): another terminal state is not done.
      out.done = p.terminal === 'completed';
      if (out.done && typeof p.text === 'string') out.text = p.text;
    }
  }
  if (!out.text) out.text = deltas;
  return out;
}

/* #4603 (10-05 user diagnostic R7): the model as soon as the stream names it, not when the turn ends. The front forgets
   the model when it starts, so a model kept only at a turn's end left the first turn of every life with none, and an
   agent that runs `kosmos whoami` in that turn could not name its model. Fed raw stdout chunks; calls onModel(id) for
   each `run.model.configured` line, whole lines only. A line still unfinished past LINE_MAX is dropped. */
const LINE_MAX = 64 * 1024;
/* kosmos#7535: which file Muse just changed, read from the same stream. MEASURED on Muse Code 1.4.25, two real headless
   turns (the fixtures beside the tests): its own file tools (`edit_file`, `write_file`) answer with a `tool.result`
   whose payload carries `edit_facts: { tool_name, path, added, removed }`, the path relative to the workspace, about
   50 ms after the write; a file outside the workspace is named by its absolute path (a third turn, run with
   `--approval-mode never` as the front runs it, and still not asked). NOTHING before the write names the file (`task.lifecycle.side_effect_intent` carries only
   `operation: "tool:edit_file"`), and no approval is asked for an edit in its own workspace. So this is an
   after-the-write record: good for "changed by", useless for an undo copy. A write made through the shell (`tool:bash`)
   has no edit_facts and is not seen, as with every other provider. Returns the path as Muse gave it, or null. */
function editOf(ev) {
  const p = ev && ev.payload && typeof ev.payload === 'object' ? ev.payload : null;
  if (!ev || ev.payload_type !== 'tool.result' || !p) return null;
  const f = p.edit_facts && typeof p.edit_facts === 'object' ? p.edit_facts : null;
  if (!f || typeof f.path !== 'string' || !f.path || /[\x00-\x1f\x7f]/.test(f.path)) return null;
  // A tool that failed changed nothing. An outcome Muse did not state is taken as done (the facts are there).
  const c = p.correlation_facts && typeof p.correlation_facts === 'object' ? p.correlation_facts : null;
  if (c && typeof c.outcome === 'string' && c.outcome !== 'success') return null;
  return f.path;
}
/* kosmos#7535 review 1 (W2): edit_file's result carries the whole diff on the same line, before edit_facts, so a large
   rewrite was past LINE_MAX and named nobody (measured: 60,000 characters named, 70,000 not). With an edit callback a
   line may be this long; the turn's whole output is bounded already (TURN_MAX_BUFFER). A longer one is still dropped. */
const EDIT_LINE_MAX = 4 * 1024 * 1024;
function modelWatcher(onModel, onEdit) {
  const lineMax = typeof onEdit === 'function' ? EDIT_LINE_MAX : LINE_MAX;
  const dec = new StringDecoder('utf8');
  let pending = ''; let dropping = false;
  const line = (l) => {
    if (typeof onEdit === 'function' && l.indexOf('edit_facts') !== -1) {
      let e; try { e = JSON.parse(l); } catch { e = null; }
      const file = editOf(e);
      // Review 1 (N1): only a line that named an edit ends here; any other still names its model below.
      if (file) { try { onEdit(file); } catch { /* the caller's trouble never ends the turn */ } return; }
    }
    if (l.indexOf('run.model.configured') === -1) return;
    let ev; try { ev = JSON.parse(l); } catch { return; }
    const p = ev && ev.payload && typeof ev.payload === 'object' ? ev.payload : null;
    if (ev && ev.payload_type === 'run.model.configured' && p && typeof p.model_id === 'string') {
      try { onModel(p.model_id); } catch { /* the caller's trouble never ends the turn */ }
    }
  };
  return (buf) => {
    try {
      const parts = (pending + dec.write(buf)).split('\n');
      pending = parts.pop();
      for (const l of parts) { if (dropping) { dropping = false; continue; } if (l.length <= lineMax) line(l); }
      if (pending.length > lineMax) { pending = ''; dropping = true; }
    } catch { /* never throws */ }
  };
}

let runMuse = (bin, args, opts, done) => {
  const gate = require('./live-execution');
  // The prompt is the person's words: never in a log line (round 1).
  if (!gate.liveExecutionAllowed()) { gate.refuseOrWarn('muserun', bin, args.slice(0, -1).concat('<prompt>')); done(new Error('live execution is off')); return () => {}; }
  /* Round 1: its own process group (detached), so a timeout stops the launcher AND anything it started
     (a launcher that does not exec its binary would otherwise leave Muse editing the folder); input
     closed, as in every research run; output capped. The environment passes through untouched. */
  /* kosmos#5953 (Homer's 10-12 build): Windows has no process groups to signal. There the turn is an ordinary child with
     its window hidden, run in the environment the Windows supervisor built (opts.env: the agent's token, its `kosmos` on
     PATH, Muse's config folder and credential store), and a stop ends its whole TREE through taskkill (Muse runs
     PowerShell children), as an Antigravity turn's does (engine/win32agy.killTree). The Mac is unchanged. */
  const windows = platform === 'win32';
  let child;
  try {
    child = windows
      ? spawn(bin, args, { cwd: opts.cwd, env: opts.env || process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn(bin, args, { cwd: opts.cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  catch (e) { done(e); return () => {}; }
  const outChunks = []; const errChunks = []; let bytes = 0; let over = false; let killed = false; let finished = false; let exited = false;
  /* Round 3: once the launcher has exited, its group number is no longer ours to signal. A helper that
     left the group can still hold the output open, and by then the number may have been reused by
     some other process on this shared Mac. So after the exit, stopping means dropping the output
     (which ends the turn), never a signal to -pid. (POSIX; on Windows the stop is a tree kill instead, kosmos#5953.) */
  child.on('exit', () => { exited = true; });
  const killGroup = () => {
    killed = true;
    if (exited) { try { child.stdout.destroy(); child.stderr.destroy(); } catch { /* gone */ } return; }
    if (windows) { try { treeKill(child); } catch { /* gone */ } return; }
    try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
  };
  const timer = setTimeout(killGroup, turnTimeoutMs);
  // Raw bytes, not string length (round 2): the cap is what the comment says it is.
  const take = (which) => (buf) => {
    if (over) return;
    bytes += buf.length;
    (which === 'out' ? outChunks : errChunks).push(buf);
    if (which === 'out' && opts.onOut) { try { opts.onOut(buf); } catch { /* ignored */ } }
    if (bytes > maxBytes) { over = true; killGroup(); }
  };
  child.stdout.on('data', take('out')); child.stderr.on('data', take('err'));
  /* Round 2: an unlistened 'error' on a stream crashes the whole board (engine/fedseats.js guards the same). */
  child.stdout.on('error', () => {}); child.stderr.on('error', () => {});
  const text = (chunks) => Buffer.concat(chunks).toString('utf8');
  const end = (e) => { if (finished) return; finished = true; clearTimeout(timer); done(e, text(outChunks), text(errChunks)); };
  child.on('error', (e) => end(e));
  child.on('close', (code, signal) => {
    if (code === 0 && !killed) { end(null); return; }
    const e = new Error('muse exited ' + (code === null ? 'on ' + signal : code));
    e.code = code; e.signal = signal; e.killed = killed; e.overflow = over;
    end(e);
  });
  // Round 2: the caller's hard cap can stop the group too, rather than leave it running behind an answer.
  return () => { if (!finished) killGroup(); };
};

/**
 * Run one turn. Promise of { ok, exitCode, sessionId, model, text, done, because }: never rejects.
 * `ok` means Muse exited 0 AND the turn completed; anything else says why, in words.
 */
function runTurn(input) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (r) => { if (settled) return; settled = true; clearTimeout(cap); resolve(r); };
    /* #4603: a turn stopped or timed out still says the model its stream named, so the front keeps it. */
    let seenModel = null;
    const fail = (because) => finish({ ok: false, exitCode: null, sessionId: null, model: seenModel, text: '', done: false, because });
    const onModel = (m) => {
      if (settled || m === seenModel) return;   // a stopped turn's late output, or the same model named again
      seenModel = m;
      if (input && typeof input.onModel === 'function') { try { input.onModel(m); } catch { /* never ends the turn */ } }
    };
    /* kosmos#7535: each file Muse's own tools changed, as its result is read; a stopped turn's late output names none. */
    const onEdit = input && typeof input.onEdit === 'function'
      ? (file) => { if (settled) return; try { input.onEdit(file); } catch { /* never ends the turn */ } }
      : null;
    let stop = null;
    const cap = setTimeout(() => { if (stop) { try { stop(); } catch { /* best effort */ } } fail(TIMED_OUT); }, hardCapMs);
    if (cap.unref) cap.unref();
    /* #3939 3c-3a: the caller (engine/musefront.js) can end the turn: the Stop button, or its pane closing.
       It gets a function that stops the Muse group and answers STOPPED. */
    if (input && typeof input.onStop === 'function') {
      try { input.onStop(() => { if (settled) return; if (stop) { try { stop(); } catch { /* best effort */ } } fail(STOPPED); }); }
      catch { /* a caller that throws here does not get to stop the turn */ }
    }
    try {
      // Round 3: the AGENT_WORKFORCE_MUSE_BIN override is honoured on any platform; the stop is POSIX on a Mac.
      // kosmos#5953: and Windows, whose stop is a tree kill (runMuse). Nothing reaches a Windows turn until a Muse agent
      // can be made there (musestatus.enabled('win32'), which needs the Windows switch; off by default).
      if (platform !== 'darwin' && platform !== 'win32') { fail(NOT_WIRED_UP); return; }
      const inst = musestatus.installed();
      if (!inst.installed) { fail(inst.because); return; }
      const t = turnArgs(input);
      if (t.error) { fail(t.error); return; }
      // #3939 3c-1: when this turn began, so a refusal does not undo a sign-in made while it ran.
      const startedAt = Date.now();
      const atStart = musestatus.fileAtStart();   // the credential this turn begins with (round 5)
      /* kosmos#5953: `env` is the Windows supervisor's turn environment (engine/win32muse.js); the Mac front passes none,
         and there the environment passes through untouched, as before. */
      const env = input && input.env && typeof input.env === 'object' ? input.env : undefined;
      stop = runMuse(inst.bin, t.args, { cwd: t.workspace, env, onOut: modelWatcher(onModel, onEdit) }, (err, stdout, stderr) => {
        const parsed = parseEvents(stdout);
        const exitCode = err ? (typeof err.code === 'number' ? err.code : null) : 0;
        let because = null;
        let refused = null;   // kosmos#9817: 'quota' or 'sealed' when Meta's refusal is what ended the turn
        // Kosmos's own stop first (round 3): stderr from a turn Kosmos stopped does not say why it ended.
        if (err && err.overflow) because = 'Muse Code said more than Kosmos reads in one turn';
        else if (err && err.killed) because = TIMED_OUT;
        else if (err && /already in use/.test(String(stderr || ''))) because = BUSY;
        // Singular and plural both appear in the captures (round 1).
        else if (err && /missing meta credential/.test(String(stderr || ''))) {
          because = NOT_SIGNED_IN;
          // #3939 slice 3c-1: from now on GET /api/muse says so too, until a sign-in or a completed
          // turn after this. It never throws, and the turn's answer does not depend on it.
          musestatus.markSignedOut(startedAt, atStart, Date.now());
        }
        // Timed out only when Kosmos stopped it (round 1): another signal is a crash, not a timeout.
        // Review 4: never for a turn Muse says it completed.
        else if (err) { const q = parsed.done ? null : refusalOf(stderr, stdout); because = q ? q.because : COULD_NOT_RUN; refused = q ? q.refused : null; }
        else if (!parsed.done) {
          const q = refusalOf(stderr, stdout);
          because = q ? q.because : 'Muse Code stopped before finishing the turn';
          refused = q ? q.refused : null;
        }
        // #3939 3c-1: a completed turn proves the sign-in (a terminal `muse login` is seen only this way).
        if (!err && parsed.done) musestatus.markTurnSignedIn(startedAt);
        finish({ ok: !err && parsed.done, exitCode, sessionId: parsed.sessionId, model: parsed.model, text: parsed.text, done: parsed.done, because, refused });
      });
    } catch {
      fail(COULD_NOT_RUN);
    }
  });
}

let turnTimeoutMs = TURN_TIMEOUT_MS;
let hardCapMs = TURN_HARD_CAP_MS;
let maxBytes = TURN_MAX_BUFFER;
let platform = process.platform;
/* kosmos#5953: how a Windows turn's tree is ended (runMuse); a seam so a test sees the kill without killing anything. */
const REAL_TREE_KILL = (child) => require('./win32agy').killTree(child);
let treeKill = REAL_TREE_KILL;
const REAL = { runMuse };
function setForTests(o) {
  if (o && o.runMuse) runMuse = o.runMuse;
  if (o && o.turnTimeoutMs) turnTimeoutMs = o.turnTimeoutMs;
  if (o && o.hardCapMs) hardCapMs = o.hardCapMs;
  if (o && o.maxBytes) maxBytes = o.maxBytes;
  if (o && o.platform) platform = o.platform;
  if (o && o.treeKill) treeKill = o.treeKill;
}
function resetForTests() { runMuse = REAL.runMuse; turnTimeoutMs = TURN_TIMEOUT_MS; hardCapMs = TURN_HARD_CAP_MS; maxBytes = TURN_MAX_BUFFER; platform = process.platform; treeKill = REAL_TREE_KILL; }

module.exports = { turnArgs, parseEvents, modelWatcher, editOf, EDIT_LINE_MAX, runTurn, quotaLine, failureWords, quotaRefusal, QUOTA_HEAD, sealedLine, sealedRefusal, SEALED_HEAD, APPROVAL_MODES, TURN_TIMEOUT_MS, TURN_HARD_CAP_MS, TIMED_OUT, COULD_NOT_RUN, NOT_WIRED_UP, NOT_SIGNED_IN, STOPPED, BUSY, setForTests, resetForTests };
