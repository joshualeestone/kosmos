'use strict';

/**
 * The agent's own account of what it is doing (#188's third verb; the
 * vocabulary and honesty rules are the 2026-08-24 comment on #253).
 *
 * Josh's 08-19 ruling said store every word and have the agent MARK it
 * rather than us parsing the pane. `kosmos msg` and `kosmos post` deliver,
 * `kosmos reply` records into a thread; this is the record for STATE:
 * `kosmos report <state>` appends one line here and delivers nothing.
 *
 * 🔑 SIX WORDS, A CLOSED LIST: started, working, idle, needs_you, blocked,
 * stopped. Four are already the board's words (status.js STATE), so a report
 * teaches the board the same fact with no translation layer. An unknown word is
 * a writer's typo and is skipped with one line to stderr on read. (#2623: this
 * used to be shared with engine/notify.js's KINDS, the phone-home seam; that
 * module was deleted, so the board's STATE is now the only shared vocabulary.)
 *
 * ⚠️ THIS MODULE RECORDS AND READS; IT NEVER DECIDES STATE. What a fresh
 * report outranks, what a stale one decays to, and what the pane reader is
 * still trusted for are state decisions, and they live where state
 * decisions live: `status.reconcileReport`, beside STATE and CONFIDENCE.
 * Requiring status from here would also be a cycle, since status consults
 * this record.
 *
 * ⚠️ APPEND-ONLY, ONE FILE PER AGENT, keyed by the board name the sender
 * resolved to (store.safeKey'd: names come from tmux session names and are
 * untrusted in paths). The record is the fact; the reader reads a bounded
 * TAIL of it (a working agent heartbeats, so the file grows and the truth
 * is at the end -- and codexsession.js already paid for the lesson that
 * reading the wrong end of a log costs a bug).
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const { cutUnits } = require('./textcut');
const sendertoken = require('./sendertoken');   // kosmos#8782: whether the run behind a provider block still holds a token

const STATES = Object.freeze(['started', 'working', 'idle', 'needs_you', 'blocked', 'stopped']);

/* #900: the two words that mean A PERSON IS THE BLOCKER. They are the states
   `status.reconcileReport` already declines to decay, and they are the only
   ones an automatic writer may not erase. */
const WAITING_ON_A_PERSON = Object.freeze(['blocked', 'needs_you']);
/* #5959: a waiting report older than this is pointed out to the agent (kosmos report show). It is aged from when the
   waiting run began (askedAt below), or from the latest line when that is not known, which can only be shorter. */
const STALE_WAIT_MS = 24 * 3600 * 1000;

/* kosmos#6683: a waiting report's `until` (the agent's own "until when"), as one rule for everything that calls a
   report stale (stalereport-nudge.plan, and `kosmos report show`), so the two never disagree.
   untilTimeOf: the time `until` names, or null. Only exact forms (as status.quotaResetOf): an ISO time with its Z, or a
   date, counted to the end of that day (UTC). Date.parse alone reads stray words and bare numbers as dates.
   untilDefers: whether `until` holds the report back from being stale at `now`:
   - a time it reads: until that time has passed;
   - plain words with no digit ("the owner says", "the release"): always, since the agent named its own end and the
     person sees it on the card;
   - anything with a digit it cannot read ("2026-10-20 09:30", "10/20", an ISO time with an offset): never, so a
     deadline written in a form it does not know falls back to the age rule rather than switching the reminder off
     (review 1). */
function untilTimeOf(until) {
  if (typeof until !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(until)) {
    const at = Date.parse(until);
    return Number.isFinite(at) ? at : null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    const at = Date.parse(until + 'T00:00:00Z');
    return Number.isFinite(at) ? at + 24 * 3600 * 1000 : null;
  }
  return null;
}
function untilDefers(rep, now) {
  /* #7915: a question held until the person is back waits on purpose, so it is never stale. */
  if (rep && rep.held === true && rep.state === 'needs_you') return true;
  const until = rep && typeof rep.until === 'string' ? rep.until.trim() : '';
  if (!until) return false;
  const when = untilTimeOf(until);
  if (when !== null) return now < when;
  return !/\d/.test(until);
}

const DIR = path.join(store.ROOT, 'selfreports');

/* The reader's window. 64KB holds hundreds of transitions; anything older
   is history the CURRENT state cannot depend on, because a `started` line
   resets the run and a run that big has heartbeats filling the tail. */
const TAIL_BYTES = 64 * 1024;

/* Field caps, so one runaway caller cannot turn the record into a dump.
   `because` is a sentence, not a transcript: the words live on this Mac,
   but a report is still a claim about state, not a place to store output. */
const CAPS = { because: 1000, on: 200, owner: 200, until: 100, project: 120, instance: 40 };

const NO_READING = {
  NEVER_REPORTED: 'it has never reported',
  UNREADABLE: 'could not read its self-report',
};

function fileFor(sessionName) {
  return path.join(DIR, store.safeKey(sessionName) + '.jsonl');
}

function capped(value, cap) {
  if (value === null || value === undefined) return null;
  const s = String(value).replace(/[\n\t\r]/g, ' ').trim();
  return s ? cutUnits(s, cap) : null;   // #7108: never half an emoji
}

/* #1996 (K-13 residual): `because` is a SENTENCE and may carry paragraph breaks;
   the single-value fields above (on/owner/until/project/instance) are not and must
   not carry newlines. `capped` flattens ALL whitespace, which is right for those
   fields but was silently collapsing multi-line `because` to one line in the stored
   record (`bravo\nsecond line` came back as `bravo second line`) - #1927's goal of
   carrying paragraph breaks was undone at the store. This keeps internal newlines:
   normalise CRLF/CR to LF and tabs to a space (a stored sentence is not tab-aligned
   layout), then trim only the OUTER whitespace so leading/trailing blank lines do
   not survive while the internal breaks do. JSONL storage is unaffected -
   JSON.stringify escapes the `\n`, so one record still occupies one physical line.
   ⚠️ ALL line-terminators are normalised, not just `\r\n`: U+2028/U+2029 (LINE and
   PARAGRAPH SEPARATOR) also become `\n`, and the remaining control whitespace
   (`\t`, `\v`, `\f`) becomes a space. Otherwise one of those exotic terminators
   would survive raw inside the stored sentence, since `.trim()` only strips the
   outer edges - the newline we keep is `\n` and nothing else. */
function cappedSentence(value, cap) {
  if (value === null || value === undefined) return null;
  const s = String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(/[\t\v\f]/g, ' ')
    .trim();
  return s ? cutUnits(s, cap) : null;   // #7108: never half an emoji
}

/**
 * Append one transition. Returns { recorded, at } or { recorded:false,
 * because } in a sentence, the same contract every engine write keeps.
 *
 * The sessionName is the RESOLVED sender, never a claim from a body: the
 * route derives it from the pane (messages.resolveSender), so an agent can
 * only ever report as itself. That property is what makes this record
 * evidence rather than something anyone on the machine can forge.
 */
/* 🛑 SECURITY BOUNDARY (#2575). `entry.by === 'operator'` is honored by this
   function for ANY caller that passes it -- record() cannot know who is calling,
   so it does not police the field. The invariant "only a board-token caller, via
   one of the two server writers, may set operator provenance" is therefore enforced
   ONE LAYER UP, at the HTTP boundary. There are two writers: the operator-only
   clear route (#2575), and server.js clearLeftovers (#5034), which clears the
   question an agent raised about a project when it leaves the project or the
   project is removed. Both routes sit behind the board token and neither takes
   `by` from the request. Every route builds `entry` field by field and never
   spreads an untrusted `req.body` into it. In particular /api/report (server.js)
   copies state/project/because/on/owner/until/instance/auto and deliberately NOT
   `by` (nor #5034's `left`, red-guarded in server.leave-leftovers-5034.test.js), so an agent cannot stamp its own report `operator` and
   bypass the #900 auto-guard. That boundary is red-guarded by the FORGERY GUARD
   test in server.clear-selfreport-2575.test.js (a /api/report with body
   by:'operator' must still store by:'agent'). ⚠️ Any NEW caller of record() must
   keep building entry explicitly -- spreading a request body here silently
   reopens the operator-provenance forgery. */
/* #2808 class-1: the ONE definition of "this standing report is an AUTO permission/
   trust wait" (a lifecycle-hook-written needs_you). record()'s #2456 clobber-guard
   below and engine/class1-autohandle.js's auto-handle BOTH key the class-1-vs-class-2
   line on it (#4169: the board's armed sweep narrows it further in standingFromAgent, where
   only the folder-trust dialog on screen is restarted; a by:auto report alone is a tool prompt
   and is left for a person), so it lives here once and is exported rather than inlined in two places
   (the two-derivations-of-one-fact defect this codebase names as its most-shipped).
   A DELIBERATE needs_you (by:'agent'/'operator') is NOT this; nor is a legacy by:null
   line (provenance unknown); nor any non-needs_you state. */
function isAutoPermissionWait(standing) {
  return !!standing
    && standing.found === true
    && standing.state === 'needs_you'
    && standing.by === 'auto';
}

/* #6209 reviews 10 and 11: the StopFailure kinds that pass on their own (the hook's text, any case). Claude Code's
   documented kinds are rate_limit, authentication_failed, billing_error, invalid_request, server_error,
   max_output_tokens and unknown, so server_error is the one that matches today; the others here are defensive, for a
   version that names an overload or a timeout. `unknown` and the hook's fallback ("an api error") are not on the list:
   they may need someone to act, so they keep their block (a stated residual). */
/* kosmos#9817: turns_failing and conversation_refused are the Muse front's (bin/agy-report-bridge.js): two turns in a row
   failed, or Meta refused the conversation for good. Its idle is sent after a turn that completed, or by a front that
   has just started and kept no refusal for its session (review 1: so a plain restart reads Idle until turns fail again). */
const TRANSIENT_PROVIDER_BLOCK = /^provider api \((server_error|overloaded_error|overloaded|timeout|api_error|network_error|connection_error|turns_failing|conversation_refused)\)$/i;

/* #6209: an AUTOMATIC provider block (Claude Code's StopFailure hook: blocked on "provider api (...)", by auto). A turn
   that then ends normally (the Stop hook's automatic idle) proves the provider answered again, so that idle clears it;
   the mid-turn working heartbeat does not (the turn could still fail). A deliberate blocked is never this. */
function isAutoProviderBlock(standing) {
  return !!standing
    && standing.found === true
    && standing.state === 'blocked'
    && standing.by === 'auto'
    /* Reviews 7 and 10: only the kinds a later successful turn really ends (a server error, an overload, a timeout, a
       network failure). Everything else (a usage limit, or another runner's sign-in, held by #5805 and #5948; billing; a bad request)
       needs someone to act, and whether a turn ending on it fires Stop is not measured, so it keeps its block. A Claude
       agent's sign-in is measured: isClaudeSignInBlock. */
    && TRANSIENT_PROVIDER_BLOCK.test(String(standing.on || ''));
}

/* kosmos#11433: the sign-in block of a Claude agent. Measured on Claude Code 2.1.351: a turn refused for the sign-in (a 401,
   or signed out) ends in StopFailure and never in Stop, so a Stop's idle after it means the account answered again. Only
   when the caller names the runner 'claude': another runner's idle can follow a turn that was refused. */
const SIGN_IN_BLOCK = /^provider api \(authentication_failed\)$/i;
const RATE_LIMIT_BLOCK = /^provider api \(rate_limit\)$/i;   // kosmos#12121: the usage-limit kind, under a sign-in block
function isClaudeSignInBlock(standing, runner) {
  return runner === 'claude' && !!standing && standing.found === true && standing.state === 'blocked' && standing.by === 'auto'
    && SIGN_IN_BLOCK.test(String(standing.on || ''));
}

/* kosmos#9817: one of the Muse front's own two kinds (see TRANSIENT_PROVIDER_BLOCK). */
function isMuseFrontBlock(standing) {
  return !!standing && standing.found === true && standing.state === 'blocked' && standing.by === 'auto'
    && /^provider api \((turns_failing|conversation_refused)\)$/i.test(String(standing.on || ''));
}

/* kosmos#8782: the `on` of any automatic provider block, whatever its kind (the StopFailure hook's "provider api (...)"). */
const PROVIDER_BLOCK_ON = /^provider api \(/i;
function isAnyAutoProviderBlockRow(r) {
  return !!r && r.state === 'blocked' && r.by === 'auto' && PROVIDER_BLOCK_ON.test(String(r.on || ''));
}

/* kosmos#8782: an automatic provider block of ANY kind whose run's token is gone from the token store
   (sendertoken.instanceState 'gone'), while a different run reports. Both instances must be known and differ. 'held'
   (two live runs can overlap, #570) or 'unknown' keeps the block. */
function isAutoProviderBlockFromAGoneRun(sessionName, standing, entry) {
  if (!(standing && standing.found === true && isAnyAutoProviderBlockRow(standing))) return false;
  if (typeof standing.instance !== 'string' || standing.instance === '') return false;
  if (!entry || typeof entry.instance !== 'string' || entry.instance === '' || entry.instance === standing.instance) return false;
  return sendertoken.instanceState(sessionName, standing.instance) === 'gone';
}

/* #6209 review 1: true when a line under a standing automatic provider block is a wait on a person that an automatic
   idle may not clear: any blocked/needs_you (deliberate, unmarked, or another automatic blocked) but an automatic
   permission prompt. */
function hidesWait(w) {
  if (!w || !w.found || !WAITING_ON_A_PERSON.includes(w.state)) return false;
  return !(w.state === 'needs_you' && w.by === 'auto');
}

/* #6209: what the trailing run of automatic provider blocks covered, read exactly as read() would have read the record
   just before the run (reviews 1 and 5: one window and one set of rules, so project carry, the cut-tail rule, until
   and askedAt agree): { wait } (read()'s reading, found or not), or { unknown: true } when the record cannot be read
   or the run reaches the front of a cut tail. */
function lineUnderProviderBlock(sessionName, goneRuns, runner) {
  const tail = readTail(sessionName);
  if (!tail.rows) return { unknown: true };
  const rows = tail.rows;
  /* kosmos#8782: the rows stepped over are #6209's transient blocks, and with goneRuns also automatic provider blocks of
     any kind from runs whose token is gone (another non-transient block stops the walk). One token-store answer per
     instance. */
  const asked = new Map();
  const gone = (inst) => {
    if (typeof inst !== 'string' || inst === '') return false;
    if (!asked.has(inst)) asked.set(inst, sendertoken.instanceState(sessionName, inst) === 'gone');
    return asked.get(inst);
  };
  const transient = (r) => isAutoProviderBlock({ found: true, ...r }) || isClaudeSignInBlock({ found: true, ...r }, runner);
  const inRun = goneRuns ? (r) => transient(r) || (isAnyAutoProviderBlockRow(r) && gone(r.instance)) : transient;
  let i = rows.length - 1;
  while (i >= 0 && inRun(rows[i])) i -= 1;
  if (i < 0) return tail.cut ? { unknown: true } : { wait: { found: false } };
  return { wait: latestOf(rows.slice(0, i + 1), tail.cut) };
}

/* kosmos#9539: a lost report's time, kept only on a working report flagged automatic (the hook sends it; the flag is not
   proof of that), as an ISO time no later than a minute after this report and no older than a week. Anything else is
   dropped: the field says only when, never why. */
const MISSED_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
/* kosmos#9496: a turn's start or end, as a bridge says it from its hooks (the Gemini, Grok and Antigravity
   bridges: their working and idle carry the agent's own words or none, so the two sentences history() knows a Claude
   turn by are not there to read). Kept only on an automatic working ('start') or an automatic idle ('end'); anything
   else is dropped, so a report the agent chose to make (`kosmos report`) never carries one. Not a wall against an
   agent that posts an automatic report itself: it could already post the Claude hook's two sentences that way, and a
   mark gains it nothing more (its own "read" or "answered", which says nothing about anyone else). */
function turnOf(state, turn, auto) {
  if (auto !== true) return undefined;
  if (state === 'working' && turn === 'start') return 'start';
  if (state === 'idle' && turn === 'end') return 'end';
  /* kosmos#11983: a launch report's idle (the Antigravity supervisor's, a Muse front's new conversation): the session began, and no
     turn. A reader of turn marks reads it as no mark (msgstatus.turnMark, answercheck.marksEndsNow); a reader of session
     starts reads it as one (instructionreread.startedSince, server.js /api/report). */
  if (state === 'idle' && turn === 'launch') return 'launch';
  return undefined;
}
function missedOf(state, missed, auto, nowMs) {
  if (state !== 'working' || auto !== true || typeof missed !== 'string' || missed.length > 40) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/.test(missed)) return undefined;
  const t = Date.parse(missed);
  if (!Number.isFinite(t) || t > nowMs + 60 * 1000 || t < nowMs - MISSED_MAX_AGE_MS) return undefined;
  return new Date(t).toISOString();
}
/* kosmos#9539: reports this agent's hook lost in the last LOST_WINDOW_MS, from the last LOST_TAIL_BYTES of its record:
   { count, last } (last an ISO time), or null when there are fewer than LOST_SHOWN (one lost report is a blip, a board
   restart for instance, and says nothing on the card). Counted by the reports that carried a lost mark, since the hook
   keeps only its latest, so the count is a floor. The record is read again only when its size or time changed; the
   window is applied to the kept times on every call. */
const LOST_WINDOW_MS = 24 * 3600 * 1000;
const LOST_SHOWN = 2;
const LOST_TAIL_BYTES = 512 * 1024;
const LOST_TIMES = new Map();
function lostTimesOf(sessionName) {
  let st;
  try { st = fs.statSync(fileFor(sessionName)); } catch { LOST_TIMES.delete(sessionName); return null; }
  const hit = LOST_TIMES.get(sessionName);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.times;
  const rows = history(sessionName, LOST_TAIL_BYTES);
  if (!rows) return null;
  const seen = new Set();   // one lost report sent twice is still one
  for (const row of rows) {
    const t = typeof row.missed === 'string' ? Date.parse(row.missed) : NaN;
    if (Number.isFinite(t)) seen.add(t);
  }
  const times = [...seen];
  LOST_TIMES.set(sessionName, { size: st.size, mtimeMs: st.mtimeMs, times });
  return times;
}
function lostReportsOf(sessionName, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  let times;
  try { times = lostTimesOf(sessionName); } catch { return null; }
  if (!times) return null;
  let count = 0, last = null;
  for (const t of times) {
    if (t < now - LOST_WINDOW_MS || t > now + 60 * 1000) continue;
    count += 1;
    if (last === null || t > last) last = t;
  }
  return count >= LOST_SHOWN ? { count, last: new Date(last).toISOString() } : null;
}

/* #4569 fix 4: { n, yours } when the value is a sane queue count on a working report, else undefined (not written). */
function waitingOf(state, w) {
  if (state !== 'working' || !w || typeof w !== 'object') return undefined;
  const n = w.n; const yours = w.yours;
  if (!Number.isSafeInteger(n) || n < 1 || n > 100000) return undefined;
  if (!Number.isSafeInteger(yours) || yours < 0 || yours > n) return undefined;
  return { n, yours };
}

/* #4612: a turn answer's text with control characters (but newline and tab) removed, as finalOf stores it.
   Exported so a caller that masks the text (#4733, the setup guide's answer) masks what will be stored:
   masking first would miss a secret split by one of these characters, which this then joins back. */
function finalTextClean(text) {
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
}

/* #4612: { text, startedAt } on an idle or working report, text 1..4000 characters (control characters but newline
   and tab removed), startedAt a time that parses; else undefined (not written). */
function finalOf(state, f) {
  if ((state !== 'idle' && state !== 'working') || !f || typeof f !== 'object' || typeof f.text !== 'string' || typeof f.startedAt !== 'string') return undefined;
  if (!Number.isFinite(Date.parse(f.startedAt))) return undefined;
  const text = Array.from(finalTextClean(f.text).trim()).slice(0, 4000).join('');   // characters, not UTF-16 units
  return text ? { text, startedAt: f.startedAt } : undefined;
}

function record(sessionName, entry) {
  let file;
  try { file = fileFor(sessionName); } catch {
    return { recorded: false, because: 'that agent name is not one we can keep a record under' };
  }
  const state = entry && entry.state;
  if (!STATES.includes(state)) {
    return { recorded: false, because: 'that is not a state we know. The states are: ' + STATES.join(', ') };
  }
  /* #1996 + #2001: the two "a person is the blocker" states MUST carry ACTIONABLE
     CONTENT. Until now a needs_you or blocked with an empty note recorded SUCCESS,
     so the agent believed it had explained itself while the reason was silently
     dropped (measured: `report needs_you` with an emptied text stored `because:
     null` and returned recorded:true) - a reasonless RED / attention state on the
     board, the same empty-input defect post/reply already REFUSE, only here it
     failed OPEN instead of closed.
     🔑 THIS MIRRORS #2001's CLI-SIDE RULE, WITH THE SAME SET (a note, --on, or
     --owner), deliberately. #2001 refuses an empty summons BEFORE the network; this
     is the SERVER-side half, so a summons arriving by any OTHER path - the SDK
     runner, a direct loopback API call, a CLI predating #2001 - is refused too
     rather than recorded as a reasonless red. A server rule STRICTER than #2001
     (e.g. requiring the note specifically) would reject a report the CLI just
     approved, like `report blocked --on some-task` with no note, so the sets must
     match. The other four states (started/working/idle/stopped) stay informational
     and free-form: a bare `report working` heartbeat carries nothing and that is
     fine. Scoped to WAITING_ON_A_PERSON so the rule lives on one existing list. */
  const because = cappedSentence(entry.because, CAPS.because);
  const on = capped(entry.on, CAPS.on);
  const owner = capped(entry.owner, CAPS.owner);
  if (WAITING_ON_A_PERSON.includes(state) && !because && !on && !owner) {
    return {
      recorded: false,
      because: 'a ' + state + ' report needs at least one of a reason, --on, or --owner - say what you need, what you are blocked on, or who must act, so the board and the person can see what the red is for',
    };
  }
  /* 🛑 #900/#1949: AN AUTOMATIC `idle` OR `working` MAY NOT ERASE A DELIBERATE
     `blocked` OR `needs_you`. (#2456 extends this rule below: an auto `needs_you`
     may not erase a deliberate wait either, and an AUTO wait that is itself a
     `needs_you` -- a permission prompt -- is NOT protected. Read to the #2456
     paragraph for the current, full gate before relying on this heading.)
     The Stop hook fires at the end of EVERY turn and
     writes idle, and the report hook fires working on EVERY PreToolUse, so a
     waiting state an agent filed mid-turn survived only until its own next
     command, seconds later. Latest-report-wins then rendered an agent waiting
     on a person as at-rest and finished. Two throwaway walk agents found the
     idle half about themselves on 0.5.34 and traced it correctly; #1949 added
     the working half (see below).

     ⚠️ THE DISCRIMINATOR IS `auto`, NOT THE WORD. A person or an agent
     deliberately saying `idle` still clears a waiting state, which is how a
     block gets cleared at all; only the machine writing on its behalf is
     refused. Marking the writer is the only way to tell those apart, because
     the two produce an identical line.

     ⚠️ IT REFUSES AUTOMATIC `idle` AND `working` (#1949). The hook fires
     `working` on EVERY PreToolUse -- it is CONTINUOUS, not "the agent did
     something deliberate" -- so while automatic `working` was allowed to land,
     a standing needs_you erased itself within seconds of the agent running any
     command (Splinter2 measured 16s; ~74 of 82 log rows are automatic). That is
     the worst case because the doctrine tells every agent to raise needs_you AND
     KEEP WORKING: obeying it destroyed the signal. `stopped` (session end) and
     `started` (a new run) still land -- they are one-time transitions, not
     continuous -- and CRUCIALLY an AGENT-WRITTEN report of ANY state still lands,
     because the guard tests `entry.auto`, not the word. A rule that refused
     every automatic write would strand the agent blocked forever; instead the
     agent that genuinely resumes clears its own block by reporting it itself.

     🔑 #2456: THE WAIT THIS PROTECTS IS A *DELIBERATE* ONE, which is what the
     heading above always said and the code did not check. A standing wait can
     itself be AUTOMATIC: the PermissionRequest hook writes a `needs_you`
     ("asking permission to use <tool>: ...", by:'auto'), and two things went
     wrong because this guard treated it like a deliberate summons.
       (1) NO-CLEAR: the auto working/idle that follows once the prompt resolves
           (the next PreToolUse, or the turn-end Stop -> idle) was refused over
           it, so the permission `needs_you` stuck on the board indefinitely
           though nobody had anything to act on (measured: it stayed red across a
           dozen further commands).
       (2) CLOBBER: an auto `needs_you` overwrote an agent's DELIBERATE
           `needs_you`, replacing the real question in `because` with the text of
           a shell command -- the board's one red state then named something no
           person needed to act on, and the real ask was gone.
     The fix is NARROW, keyed on WHO wrote the standing wait and on its STATE
     (`standing.by` + `standing.state`, both already stored). The ONE wait made
     clearable/overwritable is a standing AUTO `needs_you` -- the permission
     prompt, and the only thing #2456 measured. EVERYTHING ELSE stays protected
     exactly as #900/#1949 left it:
       - a DELIBERATE `needs_you`/`blocked` (by agent/operator): the agent's own
         summons, protected from auto idle/working AND now from an auto
         `needs_you` clobber;
       - a legacy line with no mark (by:null), whose provenance is unknown and so
         stays protected as before;
       - an AUTO `blocked` (a StopFailure provider outage): machine-written, and
         an auto WORKING must not clear it. Keying only on `by` would have dropped
         this protection silently -- the outage would vanish on the next PreToolUse
         heartbeat while still unresolved (caught in review; #2456 measured
         needs_you, never blocked). #6209: an auto IDLE does clear it (the Stop of a
         turn that ended normally proves the provider answered), unless the block
         had replaced a wait on a person, which keeps the block (review 7);
         only for the transient kinds (TRANSIENT_PROVIDER_BLOCK) and a Claude
         agent's sign-in (kosmos#11433), except
         (kosmos#8782) an idle from a different run when the blocking run's
         token is gone from the token store, for a provider block of any kind.
     An AGENT re-reporting its own `needs_you` is by:'agent' (entry.auto is
     falsey), so it still lands and can always update its own question; a
     permission prompt fired when nothing is waiting still shows, because there is
     no standing wait to protect. An INCOMING auto `blocked` is left unguarded, as
     today -- a provider outage should surface even over a standing wait. */
  if (entry.auto === true && (state === 'idle' || state === 'working' || state === 'needs_you')) {
    const standing = read(sessionName);
    /* #6209: a turn that ended normally after a provider failure. The provider answered again, so its automatic block
       is over and an automatic idle clears it, unless the block had replaced a wait on a person (anything but an
       automatic permission prompt) or what it replaced is unknown (an unreadable record, a run of blocks past the tail
       read): then the block stays, as before #6209. */
    const endsHere = isAutoProviderBlock(standing) || isClaudeSignInBlock(standing, entry.runner);   // kosmos#11433
    const fromGoneRun = state === 'idle' && !isAutoProviderBlock(standing)
      && isAutoProviderBlockFromAGoneRun(sessionName, standing, entry);   // kosmos#8782: no token read for a transient kind; a sign-in block (kosmos#11433) still needs its wider walk
    const providerBlockEnds = state === 'idle' && (endsHere || fromGoneRun);
    if (providerBlockEnds) {
      /* kosmos#8782: the gone run's walk only for a kind #6209 keeps; a transient block keeps #6209's walk, so a gone
         run never makes a block harder to clear than main does. */
      /* kosmos#9817 review 1: the Muse front's two kinds end at its idle whatever lay under them. That idle is sent only
         by a front that has just started (a new conversation, after "Start a new conversation") or after a turn that
         completed, and a block kept over an earlier wait left the card blocked, and the button up, over a conversation
         that works. The wait it covered is not put back (the #6209 review 7 residual, unchanged). */
      const under = isMuseFrontBlock(standing) ? { unknown: false, wait: null } : lineUnderProviderBlock(sessionName, fromGoneRun, entry.runner);
      if (under.unknown) {
        return { recorded: false, skipped: 'waiting', because: 'it is blocked on the provider and Kosmos could not tell what that block replaced, so an automatic idle did not overwrite it' };
      }
      /* kosmos#12121: a Claude agent's own usage-limit block under its sign-in block does not keep it. Claude Code ends a
         refused turn in StopFailure, not Stop (measured for the sign-in in kosmos#11433; a usage-limit refusal is how the
         lower block was written), so this idle, from a turn that ended normally after both, means the account answers.
         Measured on a Windows board: that pair kept a card blocked for three days after the sign-in came back, and every
         reminder to the agent was held. A limit still on is read from its own evidence (status.js), not from this line.
         Any other line under it (billing, a bad request, the agent's own question) still keeps the block, as before. */
      const limitUnderSignIn = isClaudeSignInBlock(standing, entry.runner) && !!under.wait && under.wait.found === true
        && under.wait.state === 'blocked' && under.wait.by === 'auto' && RATE_LIMIT_BLOCK.test(String(under.wait.on || ''));
      if (!limitUnderSignIn && hidesWait(under.wait)) {
        /* Review 7: re-showing the covered wait drew a defect every round (re-dating, project carry, a left project),
           so it was removed: the block stays, as before #6209, and the wait under it is the stated residual. */
        return { recorded: false, skipped: 'waiting', because: 'it is blocked on the provider over another wait, so an automatic idle did not overwrite it' };
      }
    }
    const standingIsAutoPermissionWait = isAutoPermissionWait(standing);
    const standingIsProtectedWait = standing.found === true
      && WAITING_ON_A_PERSON.includes(standing.state)
      && !standingIsAutoPermissionWait
      && !providerBlockEnds;   // #6209, kosmos#8782: handled above (cleared, or the block kept)
    if (standingIsProtectedWait) {
      return {
        recorded: false,
        skipped: 'waiting',
        because: 'it is waiting on a person (' + standing.state + '), so an automatic ' + state + ' did not overwrite that',
      };
    }
  }
  /* kosmos#9320: a card holds one state, so an agent's own report of anything but needs_you replaces an open question
     it asked the person, and that question leaves the board. It still lands (the agent decides what it reports), but
     the answer says which question went, so the agent can ask it again if it still stands. Not for `clear`, which is
     the agent saying its wait is answered, nor for an automatic write (refused over a deliberate wait above), nor over
     an automatic permission prompt, which nobody asked. */
  let replacedQuestion;
  if (entry.auto !== true && entry.by !== 'operator' && state !== 'needs_you' && entry.clear !== true) {   // an operator clear means it
    const standing = read(sessionName);
    if (standing.found === true && standing.state === 'needs_you' && !isAutoPermissionWait(standing)) {
      replacedQuestion = typeof standing.because === 'string' ? standing.because : '';
    }
  }
  const at = new Date().toISOString();
  const line = {
    v: 1,
    state,
    /* #1996: because/on/owner precomputed above (because keeps paragraph breaks;
       on/owner reused from the WAITING_ON_A_PERSON content check). */
    because,
    on,
    owner,
    until: capped(entry.until, CAPS.until),
    /* #7915: a question held until the person returns (`kosmos report needs_you --held`). Kept only on a needs_you
       and only when true, and never on an automatic write (a hook cannot hold a question), so every other line is
       unchanged; read() exposes it. While it stands the phone does not
       buzz, the Recommender does not convene, the card says it is held, and the next direct message from the person
       carries a note saying they are back. */
    held: state === 'needs_you' && entry.held === true && entry.auto !== true ? true : undefined,
    /* kosmos#9011: `kosmos report clear` (a working report the agent sent to say its wait is answered or withdrawn),
       kept so the card can tell a question the agent closed from one it dropped by reporting something else. Only on
       the agent's own working report; every other line is unchanged. */
    cleared: state === 'working' && entry.clear === true && entry.auto !== true ? true : undefined,
    /* #763: the project this report is about (a project id), when the agent
       says. A needs_you that names one lights that project alone; one that
       names none lights no project and is read on the Agents page. */
    project: capped(entry.project, CAPS.project),
    /* #5034 review 3: the project this line says the agent LEFT. read() stops carrying that project forward from here,
       so a later report naming none (an automatic permission wait) is not tied to a project the agent is no longer
       on. Written only by server.js clearLeftovers; null on every other line. */
    left: capped(entry.left, CAPS.project),
    /* #4569 fix 4: a busy Muse agent's queue, { n, yours } (whole numbers, yours <= n), on a working report only.
       The Muse front sends it; any agent's own report could too, but it is checked here, the page builds its line
       from these two numbers and fixed words only (no agent text reaches it), and it shows on the reporter's own
       card alone, so a false one is no worse than a false "working". */
    waiting: waitingOf(state, entry.waiting),
    /* kosmos#9539: when this agent's hook last lost a turn-end report to the board, carried by the next prompt's automatic
       working report (the hook's .reportlost mark). Only on that report; see missedOf and lostReportsOf. */
    missed: missedOf(state, entry.missed, entry.auto, Date.parse(at)),
    /* kosmos#9496: this report is a turn's start or its end, said by the hook that sent it (turnOf). */
    turn: turnOf(state, entry.turn, entry.auto),
    /* #4612: a turn's answer, { text, startedAt }, on an idle or working report. The Muse front sends it; any agent's
       own report could too, but it shows only under that agent's own DM, escaped, and only when the person's latest
       message there is unanswered and startedAt is not before it (server.js), so a false one says nothing the agent
       could not already post there itself. */
    final: finalOf(state, entry.final),
    /* #570: WHICH RUN of this agent said it. Two live runs of one agent used to
       interleave into this file with nothing marking two actors, so a pair of
       them disagreeing read as one agent changing its mind. The route fills
       this from the launch token it resolved; a pane-derived sender has no
       instance and leaves it null, which is the honest answer rather than a
       manufactured one. */
    instance: capped(entry.instance, CAPS.instance),
    /* kosmos#11984: Kosmos's own copy of the standing working row when a working agent posts to a room (server.js, the
       room post's project stamp): it repeats the row's sentence, so history never reads it as a turn's start. */
    carried: entry.carried === true && entry.auto === true && state === 'working' ? true : undefined,
    /* #1453: WHO WROTE THIS LINE. The comment on #900's rule above says the
       necessary thing -- marking the writer is the only way to tell an
       automatic report from a deliberate one, BECAUSE THE TWO PRODUCE AN
       IDENTICAL LINE -- and until now the mark was used at write time and
       dropped before the write. So anything auditing whether that rule worked
       had to reconstruct by string-matching the hook's own sentence what this
       function already knew and threw away.

       It is the SAME predicate the rule above branches on, deliberately: this
       field records what the rule SAW, never a re-derivation of it, so the two
       cannot drift.

       ⚠️ THREE WRITTEN VALUES, NOT A BOOLEAN, and that is the whole reason it
       is not `auto: true`. 'auto' (a lifecycle hook; kosmos#8036: or a press on its permission prompt), 'agent' (the agent chose
       to say it), and 'operator' (a person cleared a stale self-report on the
       agent's behalf, via the operator-only clear route -- #2575 -- or Kosmos
       cleared it when the agent left the project it was about -- #5034). A line
       written before this field existed carries no `by` and reads as null --
       unknown provenance, which is the honest answer rather than a manufactured
       one, and the same posture `instance` takes two fields up. An omitted
       boolean would collapse "the agent typed it" into "we do not know", which
       is the ambiguity this exists to remove.

       🔑 #2575: 'operator' is the ONE value a caller may assert on the entry
       (`entry.by === 'operator'`), and only the operator-only clear route and
       server.js clearLeftovers (#5034) set it. An operator clear has `auto` falsey, so the #900 guard above does NOT
       refuse it -- it lands and supersedes a standing needs_you. It is safe
       because the cleared state RE-DERIVES on the next poll (a scraped working
       outranks a reported idle, #1995; a genuine on-screen prompt re-raises
       needs_you; the agent's own next report re-raises), so an operator-clear
       removes the STICKY reported red, it does not permanently silence a real
       need. That re-derivation is why letting a person report AS the agent here
       does not break the evidence model the rest of this file keeps.

       Append-only, so no migration and no rewrite of history. `v` stays 1:
       read() picks fields by name and no reader asserts a key set, so a bump
       would make every reader handle two shapes for a change none of them has
       to handle. */
    by: entry.by === 'operator' ? 'operator' : (entry.auto === true ? 'auto' : 'agent'),
    at,
  };
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.appendFileSync(file, JSON.stringify(line) + '\n');
  } catch {
    return { recorded: false, because: 'we could not save that report' };
  }
  return replacedQuestion === undefined ? { recorded: true, at } : { recorded: true, at, replacedQuestion };
}

/* #6209 review 5: the record's tail as rows, shared by read() and lineUnderProviderBlock so both see one window.
   { rows, cut } or { found: false, because }. */
function readTail(sessionName) {
  let file;
  try { file = fileFor(sessionName); } catch { return { found: false, because: NO_READING.NEVER_REPORTED }; }
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (err) {
    if (err && err.code === 'ENOENT') return { found: false, because: NO_READING.NEVER_REPORTED };
    return { found: false, because: NO_READING.UNREADABLE };
  }
  let text;
  let cut = false;   // #5943: the tail began after the file's start, so lines before it are not seen
  try {
    const st = fs.fstatSync(fd);
    /* kosmos#8378: only a regular file is a report. On Windows a folder in the file's place opens and answers size 0,
       so it read as never reported (and the agent could be retired); on a Mac the read itself fails. */
    if (!st.isFile()) return { found: false, because: NO_READING.UNREADABLE };
    const size = st.size;
    const start = Math.max(0, size - TAIL_BYTES);
    cut = start > 0;
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    text = buf.toString('utf8');
    /* A tail that starts mid-file starts mid-line; the partial first line
       is not a report and JSON.parse would reject it anyway. Dropping it
       explicitly keeps "skipped a corrupt line" meaning corrupt. */
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
  } catch {
    return { found: false, because: NO_READING.UNREADABLE };
  } finally {
    try { fs.closeSync(fd); } catch { /* already gone */ }
  }
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; } // one bad line must not eat the record
    if (!row || typeof row !== 'object') continue;
    if (!STATES.includes(row.state)) {
      process.stderr.write('selfreport: unknown state ' + JSON.stringify(row.state) + ', line skipped\n');
      continue;
    }
    rows.push(row);
  }
  return { rows, cut };
}

/* kosmos#10422: true when the record's tail holds a row from run `instance` recorded at or after `sinceMs`, else false
   (no record, no such row, or the row is older than what the tail holds). Read only; never throws. */
function reportedByRunSince(sessionName, instance, sinceMs) {
  if (typeof instance !== 'string' || !instance || !Number.isFinite(sinceMs)) return false;
  let tail;
  try { tail = readTail(sessionName); } catch { return false; }
  if (!tail || !Array.isArray(tail.rows)) return false;
  return tail.rows.some((row) => row.instance === instance && typeof row.at === 'string' && Date.parse(row.at) >= sinceMs);
}

/* #6209 review 5: what read() reports for these rows (the tail, or a prefix of it), pure. */
function wellFormed(s) { return typeof s === 'string' && s ? s.toWellFormed() : null; }
function latestOf(rows, cut) {
  let latest = null;
  /* #763: the project carried forward. A report that names a project sets the
     agent's current one; later reports that name none inherit it (the
     permission hook reports needs_you with no project of its own); a stopped
     report clears it, since nothing from a previous run may leak into this
     one. */
  let project = null;
  /* #4612 review round 3: the latest turn answer THIS RUN, carried across the reports after it (a room turn that ran
     next must not make the DM forget what the agent answered), within the TAIL_BYTES this read looks at. A started
     or stopped report forgets it, like the project. */
  let final = null;
  /* #5943: when the standing question was first asked. The `at` of the FIRST line of the trailing run of identical
     reports (same state, same words, same project), so re-reporting the same question does not re-date it, and a
     different one (or the same words about another project) does. */
  let runKey = null;
  let runAt = null;
  let parsed = 0;
  let runFromFirst = false;   // the run began at the first line read: when the tail is cut, its start is unknown
  let runLines = 0;   // kosmos#11722: lines read in the trailing run, so a refreshed block can say when it was last confirmed
  /* kosmos#9011: the wait the agent raised itself (needs_you or blocked, by:'agent'), and once a later line has ended
     it, what ended it, so the card can say so instead of the wait vanishing. The hook's automatic idle, working and
     needs_you are refused over such a wait (record()), so they never appear after it; an automatic `blocked` (a
     provider outage) is not an end, #6209 handles it. Kinds: 'agent' (its own `kosmos report clear`), 'replaced' (its own report of
     anything else), 'person' (a
     person's clear, by:'operator'), 'left' (it left the project, clearLeftovers), 'restart' (a new run's `started`,
     which retires the old wait by Josh's #5943 ruling), 'ended' (its session ended). A line with no author ends
     nothing said here (legacy provenance is not known). */
  let waitStanding = null;
  let waitCleared = null;
  for (const row of rows) {
    if (WAITING_ON_A_PERSON.includes(row.state) && row.by === 'agent') {
      waitStanding = row; waitCleared = null;
    } else if (waitStanding && typeof row.at === 'string') {
      /* 'agent' only for its `kosmos report clear`; any other report of its own drops the question as a side effect
         ('replaced'): the instructions say to raise needs_you and carry on, and a later plain report replaces it. */
      const kind = row.by === 'agent' ? (row.cleared === true ? 'agent' : 'replaced')
        : row.by === 'operator' ? (typeof row.left === 'string' && row.left ? 'left' : 'person')
          : row.by === 'auto' && row.state === 'started' ? 'restart'
            : row.by === 'auto' && row.state === 'stopped' ? 'ended' : null;
      if (kind) {
        waitCleared = { at: row.at, by: kind, state: waitStanding.state, held: waitStanding.state === 'needs_you' && waitStanding.held === true };
        waitStanding = null;
      }
    }
    /* Later lines simply replace earlier ones; a `started` needs no reset
       logic for "latest", but it matters that it REPLACES rather than
       merges: nothing from the previous run may leak into this one. */
    latest = row;
    /* stopped ends a run; started begins one (a crash leaves no stopped row, so
       a new run must not inherit the old run's project and light it on the
       first question). The cost: a new session (and, for gemini and grok, a
       /clear) reports started, so after each the questions go unattributed
       until the agent names a project again; a compaction or resume reports
       nothing (#1058, and #9048 for the gemini and grok bridges). A missed light,
       never a wrong one (the direction ruled 2026-08-24 23:05). */
    if (row.state === 'stopped' || row.state === 'started') { project = null; final = null; }
    { const f = finalOf(row.state, row.final); if (f) final = f; }
    // read AFTER the clear, so `started --project X` starts the run on X.
    /* #5034: a line saying the agent left the carried project ends the carry (before this line's own project). Only
       clearLeftovers writes one, and only over a waiting report that named the project: a leave over a working or
       idle report writes nothing, so that carry survives (re-writing the state to end it would refresh its `at`,
       the lie the decay rule exists to catch), and a re-join does not bring an ended carry back until the agent
       names the project again. Both are accepted residuals, in the #5034 plan. */
    if (typeof row.left === 'string' && row.left && row.left === project) project = null;
    if (typeof row.project === 'string' && row.project) project = row.project;
    /* #5943 (with #5942, Mona Lisa): a run is the same state, the same words AND the same project (as carried), so one
       generic sentence filed about project A and later about project B is two asks, not one 10 days old. */
    {
      /* #7915: and whether it is held, so asking a held question for real starts a new ask, dated now. */
      /* kosmos#11383: a `blocked` also by what it is blocked on (`--on`), so a block re-set on something else is a new
         block, dated now, and is not reminded as a day old. A question keeps its key (its words are the ask; its date
         places it in the chat, #5943), and the same block reported again stays the same run, as before. Not a block
         Kosmos wrote (by 'auto', the report hook's `--on "provider api (<kind>)"`): one outage that changes kind is
         still one wait (review 1). */
      const key = row.state + '\u0000' + (typeof row.because === 'string' ? row.because : '') + '\u0000' + (project || '')
        + '\u0000' + (row.state === 'needs_you' && row.held === true ? 'held' : '')
        + '\u0000' + (row.state === 'blocked' && row.by !== 'auto' && typeof row.on === 'string' ? row.on : '');
      if (key !== runKey) { runKey = key; runAt = typeof row.at === 'string' ? row.at : null; runFromFirst = parsed === 0; runLines = 0; }
      runLines += 1;
      parsed += 1;
    }
  }
  if (!latest) return { found: false, because: NO_READING.NEVER_REPORTED };
  return {
    found: true,
    state: latest.state,
    waiting: waitingOf(latest.state, latest.waiting) || null,   // #4569 fix 4
    final,   // #4612: the run's latest turn answer (see the loop above)
    // #7108 review 2: a report stored before the code-point cut can end in half an emoji; made well-formed on read, so
    // it never reaches /api/projects or /api/status as a lone escape the phone refuses.
    because: wellFormed(latest.because),
    on: wellFormed(latest.on),
    owner: wellFormed(latest.owner),
    until: latest.until || null,
    held: latest.state === 'needs_you' && latest.held === true,   // #7915
    // kosmos#9011: { at, by, state, held } when the agent's own last wait was ended by a later line (see the loop), else null.
    // `held` is carried for a reader that names a held question; the card's sentence does not use it today.
    waitCleared,
    at: latest.at || null,
    // #5943: null unless the latest report waits on a person (see the loop above).
    // Not known (null) rather than too recent: a run that begins at the first line of a CUT tail began earlier (Mona Lisa).
    askedAt: WAITING_ON_A_PERSON.includes(latest.state) && runAt && Number.isFinite(Date.parse(runAt))
      && !(cut && runFromFirst) ? runAt : null,
    /* kosmos#11722: when the agent last re-reported the same block, as a task hold's "last confirmed": the latest line's
       time once the run holds two lines or more (the agent's own `blocked` only; Kosmos's automatic block is not a
       check anyone made). Null for a block reported once, so a wait nobody re-checked shows no confirmation. It never
       moves askedAt: the over-a-day reminder still counts from the run's start (#11383). */
    confirmedAt: latest.state === 'blocked' && latest.by === 'agent' && runLines >= 2 && typeof latest.at === 'string'
      && Number.isFinite(Date.parse(latest.at)) ? latest.at : null,
    /* Null for a pane-derived report, which is most of them: the pane arm has
       no notion of a run. Null means "not known", never "only one run". */
    instance: latest.instance || null,
    /* #1453 + #2575: 'auto' (a lifecycle hook wrote it), 'agent' (the agent
       chose to say it), 'operator' (a person cleared a stale self-report on the
       agent's behalf), or null for a line written before the field existed.
       Null is "not known", never "an agent typed it" -- a caller that treats
       absence as agent-typed reintroduces exactly the miscount this field
       removes. */
    by: latest.by || null,
    project,
    /* Whether the project came from the latest report itself (stated) or from
       an earlier one (inferred: no report attributed THIS reading to it). A tile lit by an inference must
       be tellable from one lit by a statement, or the first wrong carry-forward
       is unexplainable (Splinter, 2026-08-24 23:05). */
    projectInferred: project !== null && !(typeof latest.project === 'string' && latest.project),
  };
}

/**
 * The latest run's latest report, raw. `found:false` means the agent has
 * never reported (or the record is unreadable, with its own sentence), and
 * the caller falls back to whatever it does today -- an agent that never
 * adopted the verb renders exactly as before, which is the no-regression
 * rule the #253 comment promises.
 *
 * A `started` line begins a run; only the latest run speaks for the current
 * state, so yesterday's `stopped` never shadows today's work. Within the
 * window, file order is report order: one server process appends
 * serially, which is the ordering guarantee, and a seq field would be a
 * second copy of the same fact.
 *
 * ⚠️ Every field is null when unknown, never a default (codexsession's
 * rule): a defaulted `at` would give a stale report a fresh timestamp,
 * which is exactly the lie the decay rule exists to catch.
 */
function read(sessionName) {
  const tail = readTail(sessionName);
  if (!tail.rows) return tail;
  return latestOf(tail.rows, tail.cut);
}

/* kosmos#11392: a deleted agent's reports go with it (engine/delete-leftover.js), so a new agent made later under the
   name does not start out reading the old one's last report. Measured on Windows: an old agent's automatic "blocked,
   not signed in" line made a new Grok agent of the same name read Sign-in Issue from birth, and every message to it
   was held on that card state, so no turn could ever run to replace the line. Delete calls this, and create calls it
   again before a new agent takes the name (for a file a Delete before this fix left); a removal keeps the file for a
   Restore. True when the file is gone (or was never there); false when it would not go, or the name has no key
   (store.safeKey throws on a name with no letters or digits left). */
function forget(sessionName) {
  let file;
  try { file = fileFor(sessionName); } catch { return false; }
  /* Keyed by the name as given, as lostTimesOf keys it; another spelling with the same safeKey keeps its entry, which is
     harmless: lostTimesOf stats the file first and drops the entry when it is gone. */
  LOST_TIMES.delete(sessionName);
  try { fs.rmSync(file, { force: true }); return true; } catch { return false; }
}

/* #6209: `tailBytes` lets one reader look further back than TAIL_BYTES (the summary-overdue sweep, whose question is
   about hours of work, which a busy agent's 64 KB does not hold). Clamped to [TAIL_BYTES, HISTORY_MAX_BYTES]. */
const HISTORY_MAX_BYTES = 4 * 1024 * 1024;
/* kosmos#8961: the sentences the report hooks send at a turn's start and end (install/kosmos-report-hook.sh, and
   engine/kosmos-report-hook.js reportFor); the start one is toolloop.js PROMPT_TEXT. */
const TURN_START_TEXT = 'answering a prompt';
const TURN_END_TEXT = 'finished responding';
/* kosmos#5297 (#5296): the states and times in the same bounded tail read() looks at, oldest first, for a caller that
   asks WHEN an agent was busy rather than what it is doing now (communityturn: has it worked since its last post).
   Same skips as read(): an unknown state or a bad line is left out. null when there is no record or it cannot be read,
   so "never reported" is never mistaken for "reported idle". `truncated` on the array is true when older rows exist
   beyond the tail. */
/* kosmos#9219: opts.fields keeps a row's own words and fields (because, on, owner, until, project), so `kosmos report
   <state> --again` can bring back an agent's own wait exactly as it said it. Off by default: every other reader is unchanged. */
function history(sessionName, tailBytes, opts) {
  const withFields = !!(opts && opts.fields === true);
  let text;
  let cut = false;
  const tail = Number.isInteger(tailBytes) && tailBytes > TAIL_BYTES ? Math.min(tailBytes, HISTORY_MAX_BYTES) : TAIL_BYTES;
  try {
    const file = fileFor(sessionName);
    const st = fs.statSync(file);
    if (!st.isFile()) return null;   // kosmos#8378: as readTail: a folder (size 0 on Windows) or a device is not a report
    const size = st.size;
    const start = Math.max(0, size - tail);
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      text = buf.toString('utf8');
    } finally { try { fs.closeSync(fd); } catch { /* already gone */ } }
    if (start > 0) { cut = true; text = text.slice(text.indexOf('\n') + 1); }
  } catch { return null; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (!row || typeof row !== 'object' || !STATES.includes(row.state)) continue;
    const at = Date.parse(row.at || '');
    // #5635 F2: an operator's clear is marked, so a reader can tell it from the agent stopping (projectview.workExcused).
    // kosmos#8634: the hook's and the agent's own are marked too, so a reader can tell the agent's own wait from an automatic one.
    const by = row.by === 'operator' || row.by === 'auto' || row.by === 'agent' ? row.by : null;
    // kosmos#8634: and a held question (#7915), so a reminder to ask it again says it comes back held and buzzes nobody (kosmos#9219's --again).
    const held = row.state === 'needs_you' && row.held === true;
    /* kosmos#8961: the report hook's turn marks, by the same rule toolloop.endsTurn reads them (its prompt sentence
       starts a turn, its idle ends one), so engine/msgstatus.js can tell a turn's start and end from other reports. */
    /* kosmos#9496: or the mark the hook itself put on the row (turnOf: a Gemini, Grok or Antigravity bridge's, whose words differ). */
    // kosmos#11984: never a carried copy (see record's `carried`), whose sentence is the standing row's, not a new prompt's.
    const turn = by !== 'auto' ? null : (row.state === 'working' && row.carried !== true && (row.because === TURN_START_TEXT || row.turn === 'start') ? 'start'
      : row.state === 'idle' && (row.because === TURN_END_TEXT || row.turn === 'end') ? 'end'
      : row.state === 'idle' && row.turn === 'launch' ? 'launch' : null);   // kosmos#11983
    const fields = !withFields ? {} : Object.fromEntries(['because', 'on', 'owner', 'until', 'project']
      .filter((k) => typeof row[k] === 'string' && row[k] !== '').map((k) => [k, row[k]]));
    // kosmos#9539: a lost report's time, as the record kept it (missedOf), for lostReportsOf.
    const missed = typeof row.missed === 'string' && row.missed ? row.missed : null;
    if (Number.isFinite(at)) out.push({ state: row.state, at, ...(by ? { by } : {}), ...(held ? { held: true } : {}), ...(turn ? { turn } : {}), ...(missed ? { missed } : {}), ...fields });
  }
  out.truncated = cut;   // the record is longer than the tail: rows older than out[0] exist and are not here
  return out;
}


/* #7786: has this agent ever taken a turn? true, false, or null when the record cannot say. False ONLY when its record
   exists and every row in it is a start or a stop that the hook wrote: it launched (its hook is wired, or there would
   be no `started`) and nothing it did since was a turn. Any working, idle, needs_you or blocked row is a turn (the hook
   writes one on every prompt and every finished answer, and an agent's own report comes from a turn); a person's clear
   (`by: 'operator'`) is not, since it only acts on a report already there. No record is null, not false: a provider
   whose hook never writes, or a hook that was never wired, leaves none (engine/register.js hasRun says the same).
   A record longer than the tail with no turn row in the tail is null too: older rows exist that this read did not
   see. A true is kept per name, so the status poll does not read the record again for an agent that has worked. */
const TURN_STATES = Object.freeze(['working', 'idle', 'needs_you', 'blocked']);
const TURNED = new Set();
function turnTakenOf(sessionName) {
  if (TURNED.has(sessionName)) return true;
  const rows = history(sessionName);
  if (!rows) return null;
  let started = false;
  for (const row of rows) {
    if (row.by === 'operator') continue;
    if (TURN_STATES.includes(row.state)) { TURNED.add(sessionName); return true; }
    if (row.state === 'started') started = true;
  }
  if (rows.truncated) return null;
  return started ? false : null;
}

/* kosmos#9398 slice 4: when this agent last LAUNCHED, by its own record: the time (ms) of its newest `started` row, or
   null when the record has none in the tail read, or cannot be read. For a caller that must know a message went
   after the launch (chat.withFirstLineRow); a null is doubt, never "long ago". */
function launchedAtOf(sessionName) {
  let rows;
  try { rows = history(sessionName); } catch { return null; }
  if (!rows) return null;
  let at = null;
  for (const row of rows) if (row.by !== 'operator' && row.state === 'started' && Number.isFinite(row.at)) at = at === null ? row.at : Math.max(at, row.at);
  return at;
}

/* #5318: blocked and needs_you are not two tones of one state. blocked is a wait nobody chases (heartbeat.js leaves it
   alone, recommender.js acts only on needs_you), so a person put in --owner sends person-blocked work where it goes
   inert (0.7.22, a real install: --owner "Josh"). The report is still RECORDED as sent; this only returns a note the
   CLIs print under "Recorded." A person here is: the About-you name (whole, or its first word), a word that names a
   person (person, human, user, operator, boss, founder, me, you; optionally after the, my, our or your), or an email
   address. A name that is also an agent on this board is that agent, never a person. Anything else (a deploy, a
   review, a provider, an outside company) gets no note: a missed person costs the old behaviour, a false one only a
   line of advice. The note names no owner and holds no double quote or backslash, so the macOS CLI can lift it with
   sed; its question is in single quotes, as the nudge's is (unquoted, a ? stops zsh). */
const PERSON_WORDS = /^(?:(?:the|my|our|your) )?(?:person|human|user|operator|boss|founder|me|you)$/;
/* #5943 (Josh: questions an agent could settle itself should not reach a non-technical person): said back by the board
   at the moment of asking, as the report's `note`, which both CLIs print (install/kosmos and tools/windows/kosmos-cli.js).
   No quote or backslash: the bash CLI reads `note` with a sed that stops at the first quote. */
const NEEDS_YOU_ASK_NOTE = 'Before a person has to answer this: can you undo it yourself? Can you undo it before anyone acts on it? '
  + 'If both are yes, decide it, tell them what you decided, and run: kosmos report clear. '
  + 'When they answer, wherever they answer, run: kosmos report clear.';
/* #7915: said back on `kosmos report needs_you --held`. Same rule as above: no quote or backslash. */
const NEEDS_YOU_HELD_NOTE = 'Held: the board shows this question as held until the person is back, and nothing buzzes or chases it. '
  + 'When they next message you directly, you are told; ask it then by running kosmos report needs_you again without --held, '
  + 'or keep holding it if they say so. When it is settled, run: kosmos report clear.';
/* kosmos#9320: said when a report replaced an open question to the person. The CLI reads `note` up to its first double
   quote (install/kosmos), so the question is quoted with single quotes and cleaned of quotes, backslashes and line
   breaks, and cut short. */
function replacedQuestionNote(question) {
  /* Control characters go first: JSON would escape them as backslash-u sequences, which the macOS CLI would print. The cut
     keeps whole characters (#7108, cutUnits): a split emoji would be escaped the same way. */
  const q = String(question || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/["\\]/g, "'").replace(/\s+/g, ' ').trim();
  const shown = q.length > 120 ? cutUnits(q, 117).trimEnd() + '...' : q;
  return 'This also took your open question to the person off the board' + (shown ? " ('" + shown + "')" : '')
    + '. If it still stands, ask it again with kosmos report needs_you.';
}
const BLOCKED_PERSON_NOTE = 'Note: that owner looks like a person, and blocked is never followed up or escalated. '
  + 'If a person must decide or act, report it this way instead, and Kosmos follows it up: kosmos report needs_you \'<your question>\'';
function blockedOwnerNote(state, owner, opts) {
  if (state !== 'blocked') return '';
  const norm = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase();
  const o = norm(owner);
  if (!o) return '';
  const agents = (opts && Array.isArray(opts.agentNames)) ? opts.agentNames.map(norm) : [];
  if (agents.includes(o)) return '';
  const person = norm(opts && opts.personName);
  const first = person.split(' ')[0];
  const isPerson = PERSON_WORDS.test(o) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o)
    || (person !== '' && (o === person || (first.length >= 2 && o === first)));
  return isPerson ? BLOCKED_PERSON_NOTE : '';
}

/* #7756: the lasting record of a question taken back with a reason, for the agent's chat with the person: clearing the
   card alone left the question simply gone. No reason, no line: a bare clear says nothing to record. */
function withdrawnLine(question, why) {
  const reason = typeof why === 'string' ? why.trim() : '';
  if (!reason) return null;
  const asked = typeof question === 'string' ? question.trim() : '';
  return (asked ? 'No longer asking: ' + asked : 'No longer asking my last question.') + '\nWhy: ' + reason;
}

module.exports = { forget /* kosmos#11392 */, reportedByRunSince /* kosmos#10422 */, isMuseFrontBlock /* kosmos#9820 */, lostReportsOf /* kosmos#9539 */, missedOf, TURN_START_TEXT, TURN_END_TEXT /* kosmos#8961 */, withdrawnLine, turnTakenOf, launchedAtOf /* kosmos#9398 */, TURN_STATES /* #7786 */, STATES, WAITING_ON_A_PERSON, STALE_WAIT_MS, untilTimeOf, untilDefers /* kosmos#6683 */, DIR, NO_READING, TAIL_BYTES, HISTORY_MAX_BYTES, record, read, history, fileFor, isAutoPermissionWait, finalTextClean, finalOf,
  blockedOwnerNote, BLOCKED_PERSON_NOTE, NEEDS_YOU_ASK_NOTE, NEEDS_YOU_HELD_NOTE /* #7915 */, replacedQuestionNote /* kosmos#9320 */ };
