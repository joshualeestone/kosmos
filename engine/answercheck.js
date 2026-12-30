'use strict';

/**
 * kosmos#9496: `kosmos agent check`: does every running agent answer? For after a crash or a reboot.
 *
 * An agent asks; the board sends each other running agent one short message (an FYI, engine/messages.js, so the
 * ordinary send's refusals and limits all apply, except that it is never kept to be typed later) and then reads what happened to it (engine/msgstatus.js), which
 * needs no reply typed back: an agent answered when it FINISHED a turn after the message arrived. So a
 * check costs each agent one short turn, and the asker's own session gets nothing.
 *
 * What counts as an answer: a turn that ended after the message, whether it started after it or was already running (a
 * hung turn never ends). A turn not finished is not one. Nor is a message sent back: one kept earlier can be typed now,
 * so the caller passes only the ping's own row.
 *
 * Checks are kept in memory only, for CHECK_KEEP_MS: a board restart forgets them, and the asker runs it again.
 * START_GAP_MS between starts on a board, STARTS_AN_HOUR an hour, and never while one is still being sent: each one costs
 * every agent a turn.
 */

const CHECK_KEEP_MS = 30 * 60 * 1000;
const START_GAP_MS = 60 * 1000;   // soon enough to ask again once the last agents of a restart are up
const STARTS_AN_HOUR = 8;          // so a pair's hourly message limit (20 by default) is not spent on checks
const HOUR_MS = 60 * 60 * 1000;
const SEND_AT_ONCE = 4;
const SEND_MAX_MS = 60 * 1000;   // a send that never settles must not keep every later check out
// Under Claude Code's own 120 s limit on a command, with the start and the last read inside it.
const WAIT_DEFAULT_S = 90;
const WAIT_MIN_S = 10;
const WAIT_MAX_S = 600;
/* Random, never a count: a count starts again when the board does, and the same words inside a few minutes are folded
   into the first message (engine/messages.js), so a check run just after a restart would read the OLD message's answer. */
const ID_RE = /^c[0-9a-f]{8}$/;

const checks = new Map();   // id -> { id, asker, at, rows, sending }
let starts = [];   // when checks were started, the last hour's

const oneLine = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();

/* kosmos#9496, the Gemini and Grok slice: the message asks for ONE WORD, said in the agent's own window. It used to
   say there was nothing to reply. A model that took that at its word sent back nothing at all, and two of the
   programs treat an empty reply as a fault: gemini-cli 0.61.0 raises it as an error and asks the model again (read in
   its installed code), and grok 1.0.77 showed "Empty response | Retrying (attempt 4)" for 28 s and more on that
   wording (seen once, 2026-12-06). So the wording itself could keep a healthy agent from ending its turn. A word
   costs nothing and gives every program a reply to end the turn on. "Send no message back" stays: an answer by
   command would land in the asker's own session. */
function pingText(id, askerName) {
  return 'Answer check ' + id + ', asked for by ' + oneLine(askerName) + ' with kosmos agent check, to see that every agent answers. '
    + 'There is nothing to do: say the one word ok here in your own window, send no message back, and end your turn.';
}

/**
 * start({ asker, askerName, targets: [{ session, name }], send, now }) -> { ok, id } or { ok:false, status, because }
 * `send(target, text)` resolves to a delivery receipt; it is never awaited here, so the request answers at once.
 */
function start(o) {
  const now = o.now || Date.now();
  for (const [id, c] of checks) if (now - c.at > CHECK_KEEP_MS) checks.delete(id);
  const running = [...checks.values()].find((c) => c.sending);
  if (running) return { ok: false, status: 409, because: 'another answer check is still being sent; try again in a moment' };
  starts = starts.filter((t) => t <= now && now - t < HOUR_MS);   // a clock set back forgets them
  if (starts.length && now - starts[starts.length - 1] < START_GAP_MS) {
    return { ok: false, status: 429, because: 'an answer check was started less than a minute ago, and each one costs every agent a turn; try again in a minute' };
  }
  if (starts.length >= STARTS_AN_HOUR) {
    return { ok: false, status: 429, because: STARTS_AN_HOUR + ' answer checks were started in the last hour, and each one costs every agent a turn; try again later' };
  }
  if (!o.targets.length) return { ok: false, status: 400, because: 'there is no other running agent to check' };
  starts.push(now);
  const c = { id: 'c' + require('node:crypto').randomBytes(4).toString('hex'), asker: o.asker, at: now, sending: true, stopped: (o.stopped || []).map(oneLine),
    rows: o.targets.map((t) => ({ session: t.session, name: oneLine(t.name || t.session), turnReports: t.turnReports !== false, msg: null, refused: null })) };
  checks.set(c.id, c);
  const text = pingText(c.id, o.askerName || o.asker);
  const queue = c.rows.slice();
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      let d = null;
      let late = null;
      try {
        d = await Promise.race([o.send(row.session, text), new Promise((r) => { late = setTimeout(() => r({ because: 'the send did not finish in a minute' }), SEND_MAX_MS); late.unref(); })]);
      } catch { d = null; } finally { clearTimeout(late); }
      if (d && d.id && d.state !== 'could_not' && d.duplicate !== true) row.msg = d.id;
      else row.refused = oneLine(d && d.because) || 'Kosmos could not send to it';
    }
  };
  c.done = Promise.all(Array.from({ length: SEND_AT_ONCE }, worker)).then(() => { c.sending = false; }, () => { c.sending = false; });
  return { ok: true, id: c.id, asked: c.rows.length };
}

const secs = (from, to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));

const NOT_REPORTED = 'cannot tell: its turns are not reported to Kosmos';
/* kosmos#9496, the next slice: for an agent whose turn ends are not reported, the caller may be able to read its own
   session file (`sessionAnswer(session, needle, since)`, `since` being when the check began; today a Codex agent's: engine/codexsession.js answerTo). Measured on
   five real Codex agents (12-05): the file holds the check's message as the agent received it and a turn-complete
   entry when that turn ends. So: both there, answered; the message there and no turn end after it, a missing answer
   (a hung turn writes none); the file read and the message not in it, a missing answer too (a message left unsent in
   the input box moved nothing in it for 50 s). No file to read: as before, not known.
   Review 1: the file only adds to what the message's own record says, and never overrules it. An answer the record
   shows stays one; so do a message seen left unsent, one never typed, a session that ended, and a question or block
   standing for the agent (a bridge reports a failed turn as a block). #11825: so a question in a window seen running stays
   alive and asking, and its file is not read. And an answer read from the file is kept on
   the row: a later read that no longer finds it (the file grew past what is read, a new session began) changes nothing,
   and nor does a block the record learns of afterwards (review 2: it did answer). */
function fromSession(s, a) {
  if (!a || a.found !== true) return null;
  const sent = s && s.found === true && Number.isFinite(Date.parse(s.at)) ? s.at : a.receivedAt;
  if (a.receivedAt && a.completeAt) return { kind: 'answered', secs: secs(sent, a.completeAt), words: 'answered' };
  if (a.receivedAt && a.failedAt) return { kind: 'waiting', words: 'no answer: its turn ended with an error' };   // review 3: it did finish, by failing
  if (a.receivedAt && a.quietAt) return { kind: 'waiting', words: 'no answer: its turn ended with nothing back from its model' };   // review 4 and 6: it ended, with no words and no count of any
  if (a.receivedAt && a.abortedAt) return { kind: 'waiting', words: 'no answer: its turn was interrupted' };   // review 5: it ended, and the agent may be idle
  if (a.receivedAt) return { kind: 'waiting', words: 'has the message and has not finished its turn' };
  return { kind: 'waiting', words: 'no answer: the message has not reached its session' };
}
/* In this order: an answer already read from the session file (kept), what the message's own record says, then the file. */
function outcome(row, s, runsNow, sessionAnswer, id, since, seenRunning) {
  if (row.answered) return row.answered;
  const old = fromRecord(row, s, runsNow, seenRunning);
  if (old.kind === 'answered' || row.turnReports !== false || !row.msg || row.refused || typeof sessionAnswer !== 'function') return old;
  if (s && s.found === true && (s.unsubmitted === true || s.waitStanding === true || s.status === 'not_delivered' || s.status === 'session_ended')) return old;
  let a = null;
  try { a = sessionAnswer(row.session, 'Answer check ' + id + ',', since); } catch { a = null; }
  const read = fromSession(s, a);
  if (!read) return old;
  if (read.kind === 'answered') { row.answered = read; return read; }
  // A window that is no longer a running agent is a missing answer whatever its file holds, unless it had answered.
  if (typeof runsNow === 'function' && runsNow(row.session) === false) return old;
  return read;
}
/* One agent's outcome, from its message's status. `kind`: answered | asking (alive, with a question of its own standing: kosmos#11825) | waiting (more waiting can change it: a history that
   cannot say yet often can after the next turn ends) | no (nothing was typed to it, so it cannot answer).
   `unsure: true` on a waiting row, and only there: the status reader cannot say (or says only that it saw no turn
   start, or a turn start with no end), AND the agent's turn ends are not reported (`row.turnReports === false`, set by the caller from the roster:
   turnReportsOf, today a Codex or Muse agent on a Mac or Linux, and an Antigravity one whose newest turn end on record was not marked: marksEndsNow). The check reads an answer from a turn's end, so for such an agent it has nothing to read either way.
   kosmos#9496: five healthy Codex agents read as "No answer". Such a row is neither an answer nor a missing one, and
   lines() says so. The same "cannot tell" for an agent whose runner does report turns (its history is cut, missing or
   unreadable, or a wait stood) stays a missing answer, as before: a hung or stopped agent can be behind it. Decided
   by the runner, not by the shape of the history: a history says nothing by being long, cut, or absent. */
function fromRecord(row, s, runsNow, seenRunning) {
  const blind = row.turnReports === false;   // nothing reports this agent's turn ends
  /* For such an agent: unknown, unless Kosmos can see that its window is no longer a running agent (some runners report
     no session end either), which is a missing answer. */
  const notKnown = (words) => (typeof runsNow === 'function' && runsNow(row.session) === false
    ? { kind: 'waiting', words: 'no answer: it is no longer a running agent' }
    : { kind: 'waiting', unsure: true, words });
  if (row.refused) return { kind: 'no', words: 'not reached: ' + row.refused };
  if (!row.msg) return { kind: 'waiting', words: 'being sent' };
  if (!s || s.found !== true) return { kind: 'waiting', words: 'cannot tell: ' + (oneLine(s && s.because) || 'the message record could not be read') };
  // Seen left in its input box when it was typed: a turn that ended since may have been for something else.
  if (s.unsubmitted === true) return { kind: 'waiting', words: 'no answer: the message was left unsent in its input box' };
  switch (s.status) {
    case 'read_no_answer': return { kind: 'answered', secs: secs(s.at, s.turnEndedAt), words: 'answered' };
    case 'reading': case 'in_turn':
      // A turn mark from before its runner changed (a start with no end after it): not this runner's, so not known.
      if (blind) return notKnown(NOT_REPORTED);
      return s.status === 'in_turn' ? { kind: 'waiting', words: 'was already in a turn, and has not finished it' } : { kind: 'waiting', words: 'started its turn after ' + secs(s.at, s.turnStartedAt) + ' s and has not finished it' };
    case 'maybe_read': return { kind: 'answered', secs: secs(s.at, s.turnEndedAt), words: 'finished the turn it was in' };
    case 'not_yet':
      // No turn seen to start: for a runner that reports no turn ends that is every healthy agent (a bridge's session
      // mark alone makes the reader say this), so it is not known, and "has not started a turn" would be false.
      if (blind) return notKnown(NOT_REPORTED);
      return { kind: 'waiting', words: 'no answer: it has not started a turn' };
    case 'session_ended': return { kind: 'waiting', words: 'its session stopped or restarted before it answered' };
    case 'not_delivered': return { kind: 'no', words: 'not reached: Kosmos could not type the message' };
    default:
      /* kosmos#11825: a question of the agent's own standing for its person. Kosmos records none of its turn marks while
         it stands, so the record cannot show this check answered, and a post-restart check never read complete. When the
         roster just read lists its window as a running agent (`seenRunning`, positive evidence only: never runsNow, which
         takes a session missing from a partial read as running), it is alive and asking. */
      if (s.waitStanding === true && s.wait && s.wait.kind === 'question' && s.wait.standing === true
        && typeof seenRunning === 'function' && seenRunning(row.session) === true) {
        return { kind: 'asking', words: 'its own question for its person has stood since ' + oneLine(s.wait.since) + (s.wait.orEarlier ? ' or earlier' : '') };
      }
      /* Unknown only where nothing else is known either: Kosmos does know of a question or a block standing for it (a
         bridge reports a failed turn as a block), which is an agent to look at, so a missing answer, unless it is a
         question in a window seen running (above). */
      if (blind && s.waitStanding !== true) return notKnown('cannot tell: ' + (oneLine(s.because) || 'its report history cannot say'));
      return { kind: 'waiting', words: 'cannot tell: ' + (oneLine(s.because) || 'its report history cannot say') };
  }
}

/**
 * view(id, asker, statusOf, runsNow, sessionAnswer, seenRunning) -> { ok, id, done, agents: [{ name, session, kind, unsure, secs, words }] } or { ok:false, status, because }
 * Only the agent that started a check reads it. `done`: nothing more can change by waiting, an alive-and-asking row counted
 * as settled (its person may yet answer, and the check does not wait for that). `runsNow(session)`, when
 * given, says whether that agent is a running agent window right now (false: it is not).
 * `sessionAnswer(session, needle, since)`, when given, reads that agent's own session file for the check's message (fromSession).
 * `seenRunning(session)`, when given, is true only when the roster just read lists that session as a running agent (kosmos#11825).
 */
function view(id, asker, statusOf, runsNow, sessionAnswer, seenRunning) {
  const c = ID_RE.test(String(id || '')) ? checks.get(id) : null;
  if (!c || c.asker !== asker) return { ok: false, status: 404, because: 'there is no answer check ' + (ID_RE.test(String(id || '')) ? id + ' ' : '') + 'started by you (a restart of the board forgets them)' };
  const agents = c.rows.map((row) => {
    let s = null;
    if (row.msg) { try { s = statusOf(row.msg); } catch { s = null; } }
    return { name: row.name, session: row.session, ...outcome(row, s, runsNow, sessionAnswer, c.id, c.at, seenRunning) };
  });
  return { ok: true, id: c.id, done: !c.sending && agents.every((a) => a.kind !== 'waiting'), agents, stopped: c.stopped };
}

/* What both CLIs print, and the exit code: 0 only when every running agent answered or is alive and asking, and at least one answered (#11825); 1 when one did not, or none was asked; 4 when none is
   known not to have answered but Kosmos cannot tell for one or more, or when every one is alive and asking and so none
   was seen to answer (#11825) (2 is a usage error and 3 a start that may have
   happened, in both CLIs). A row Kosmos
   cannot tell about goes under its own heading, out of "No answer" and named in the count (kosmos#9496). Agents that
   are not running are named (a crash can have ended one) and do not count: many are stopped on purpose. */
function lines(agents, waitS, stopped) {
  const rows = (Array.isArray(agents) ? agents : []).filter((a) => a && typeof a.name === 'string');
  const yes = rows.filter((a) => a.kind === 'answered').sort((a, b) => (a.secs || 0) - (b.secs || 0));
  const isUnsure = (a) => a.kind === 'waiting' && a.unsure === true;   // never a row nothing could be typed to
  const unsure = rows.filter(isUnsure);
  const asking = rows.filter((a) => a.kind === 'asking');   // kosmos#11825
  const not = rows.filter((a) => a.kind !== 'answered' && a.kind !== 'asking' && !isUnsure(a));
  const label = (a) => oneLine(a.name) + (a.session && a.session !== a.name ? ' (' + oneLine(a.session) + ')' : '');
  const out = [];
  if (yes.length) out.push('Answered:', ...yes.map((a) => '  ' + label(a) + '  ' + (a.secs || 0) + ' s' + (a.words && a.words !== 'answered' ? ' (' + oneLine(a.words) + ')' : '')));
  if (asking.length) out.push('Alive and asking (a question of its own stands, so Kosmos cannot see its turns while it does):', ...asking.map((a) => '  ' + label(a) + '  ' + oneLine(a.words)));
  if (not.length) out.push('No answer' + (waitS ? ' within ' + waitS + ' s' : '') + ':', ...not.map((a) => '  ' + label(a) + '  ' + oneLine(a.words)));
  if (unsure.length) out.push('Cannot tell (nothing Kosmos has says whether these answered):', ...unsure.map((a) => '  ' + label(a) + '  ' + (oneLine(a.words).replace(/^cannot tell: /, '') || 'its turns are not reported to Kosmos')));
  out.push(yes.length + ' of ' + rows.length + ' running agents answered.'
    + (asking.length ? ' Of the rest, ' + asking.length + ' ' + (asking.length === 1 ? 'is' : 'are') + ' alive and asking.' : '')
    + (unsure.length ? ' Kosmos cannot tell for ' + unsure.length + ' of them.' : ''));
  const off = (Array.isArray(stopped) ? stopped : []).map(oneLine).filter(Boolean);
  if (off.length) out.push('Not asked (stopped, still starting, or its window is scrolled back): ' + off.join(', ') + '.');
  /* #11825: an asking agent's answer is not seen, only that it is alive. With no answer seen at all the check cannot say the
     agents answer, so 4, not 0. */
  return { lines: out, code: !rows.length || not.length ? 1 : (unsure.length || (asking.length && !yes.length) ? 4 : 0) };
}

/* Whether a roster card's turn ends are reported, which is what an answer is read from (kosmos#9496). Claude Code's
   report hook marks them. On Windows (`reachedByChannel`) the per-turn supervisor sends the same mark for the other
   runners at a turn's ordinary end, though not at every one, so those agents are read as reporting: the side on which
   a hung one stays a missing answer. On a Mac or Linux the Gemini and Grok bridges mark a turn's start and its end
   (bin/gemini-report-bridge.js BeforeAgent and AfterAgent, bin/grok-report-bridge.js UserPromptSubmit and Stop), so
   those two are read from their marks, as a Claude agent is from its hook's two sentences. Two differences, both on
   the side of a missing answer. A turn that was refused or interrupted leaves a start with no end (Gemini has no
   report of a failed turn; Grok's is a block), so such an agent reads "started its turn and has not finished it"
   though the turn is over, and its next good turn reads "finished the turn it was in". And this is decided by the
   runner, not by whether marks arrive: an agent whose hooks do not reach the board, or whose bridge copy was not
   refreshed when the board started (create.installSupervisor; a failure there is not fatal), is listed as a missing
   answer (exit 1: "it has not started a turn", or "cannot tell" when not even its session's start is on record), where
   it used to be set apart as "cannot tell" (exit 4). The bridges of the rest (Codex, Muse) mark none.
   Antigravity's bridge marks them too (a PreInvocation with invocationNum 0, and a Stop that ended on the model's
   reply: bin/agy-report-bridge.js turnOf), but that is measured on agy 1.5.25 only, and Kosmos runs older ones whose
   payloads were not seen to carry those fields. So an Antigravity agent is read from its marks only while its
   record shows its tool marking turn ENDS now (`hasMarked(card) === true`, the caller's read of its history through
   marksEndsNow below): otherwise it stays "cannot tell" (exit 4), as before. This is evidence about the agent's
   tool, not about the message, so it does not break "decided by the runner": an agent whose last finished turn was
   marked and which then hangs is still a missing answer. It is read when the check starts and kept for that check.
   The cost, all on the side of "cannot tell": an agent that hangs in its first turn after a launch, or in the turn
   after one whose end was not marked (a turn that used tools was not measured), reads "cannot tell", with the words
   "its turns are not reported to Kosmos" even if a start mark has just arrived. One of its turns that ends with an
   error leaves a start with no end: the check that was running reads "has not finished it", like a refused Gemini
   turn, and a check started after it reads "cannot tell" until the next marked end (the failed Stop is itself an
   unmarked idle; review 4). */
const MARKS_TURNS = Object.freeze(['gemini', 'grok']);
const MARKS_TURNS_WHILE_ENDS_MARKED = Object.freeze(['antigravity']);
/* Whether a record shows its agent's tool marking turn ends now: its newest automatic idle row is an end mark.
   A turn's end writes an automatic idle, marked or not (unless a question or block of the agent's own stands,
   which refuses it), and so does a launch when the supervisor sends its launch report (unmarked; it is sent only
   with the hooks in place, the folder trusted and the sign-in known), and a person answering an automatic
   question from the page. So this is false for an agy that sends no end mark (an older one, or a changed payload
   that still sends starts: review 2), and false from a reported launch until the first marked end after it, which
   keeps another runner's old marks from counting after a switch of provider (the name and its record are kept;
   review 2). An agent's own `kosmos report idle` (by 'agent') and a person's clear are not turn ends and are
   passed over.
   Not covered (review 3): a switch whose launch report was not sent, was refused over a standing wait, or was
   lost. The old runner's last end is then the newest automatic idle, and for ONE check a healthy agent on an agy
   that marks no ends reads "it has not started a turn"; the ping's own turn writes an unmarked idle, so the next
   check reads "cannot tell". */
function marksEndsNow(rows) {
  if (!Array.isArray(rows)) return false;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r && r.by === 'auto' && r.state === 'idle') return r.turn === 'end';
    // kosmos#11983: a launch report is a start now (turn 'launch'), read as the unmarked launch idle it replaces.
    if (r && r.by === 'auto' && r.state === 'started' && r.turn === 'launch') return false;
  }
  return false;
}
function turnReportsOf(card, isNonClaudeRunner, hasMarked) {
  const runner = card && card.runner;
  if (!isNonClaudeRunner(runner) || MARKS_TURNS.includes(runner) || Boolean(card && card.reachedByChannel === true)) return true;
  if (!MARKS_TURNS_WHILE_ENDS_MARKED.includes(runner) || typeof hasMarked !== 'function') return false;
  try { return hasMarked(card) === true; } catch { return false; }
}

/* `--wait <seconds>`: a whole number in range, or null. */
function waitSeconds(v) {
  if (v === undefined || v === null || v === '') return WAIT_DEFAULT_S;
  if (!/^[0-9]{1,4}$/.test(String(v))) return null;
  const n = Number(v);
  return n >= WAIT_MIN_S && n <= WAIT_MAX_S ? n : null;
}

/* kosmos#11825: seenRunning for view(), from the roster just read: true only for a session IN it as a running agent. Never
   runsNow's reading, which takes a session missing from a partial read as running: that is no sign of life. Nor is a card
   the roster itself reads as unable to go on (out of usage, signed out, its connection lost, stopped, restarting,
   blocked), nor one whose link to Kosmos is lost (linkLost, #5333: everything it sends Kosmos is refused): its process
   is there, and it is not alive to its person in the sense the check means. Only as the card reads:
   for its first minutes a fresh question of the agent's own outranks a limit seen on its screen (status.js
   reconcileReport), so such a card reads needs_you and is let through until the question ages. A card in state
   unknown (its screen not read) is let through on purpose: the window's process is the evidence, as for any other. */
const NOT_ALIVE_STATES = new Set(['rate_limited', 'auth_failed', 'connection_lost', 'stopped', 'restarting', 'blocked']);
function seenIn(roster) {
  const list = Array.isArray(roster) ? roster : [];
  return (session) => list.some((c) => c && c.sessionName === session && c.isAgentSession === true && !NOT_ALIVE_STATES.has(c.state)
    && c.linkLost !== true);
}

function resetForTests() { checks.clear(); starts = []; }

module.exports = { start, view, lines, seenIn, waitSeconds, pingText, turnReportsOf, marksEndsNow, resetForTests };
