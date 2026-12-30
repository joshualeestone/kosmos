'use strict';

/**
 * kosmos#8961: what happened to a direct message one agent sent another (`kosmos msg --status <id>`).
 *
 * A colleague who answers in its own window, as plain text, never reaches the sender: the sender sees silence and
 * cannot tell "it read my message and chose not to answer" from "it never got to it". The board already holds both
 * halves of the answer, so this reads them and says which, without typing anything into anyone's pane and without
 * relaying the recipient's words:
 *
 *   - the message record (engine/messages.js): the row, its delivery state, and any message the recipient sent back
 *     to the sender after it;
 *   - the recipient's report history (engine/selfreport.history): the report hook writes `working` "answering a
 *     prompt" when a prompt starts a turn and `idle` "finished responding" when the turn ends (both by:'auto').
 *     kosmos#9496: the Gemini, Grok and Antigravity bridges mark the same two moments on their own reports (`turn`), which the
 *     history reads beside those two sentences.
 *
 * Derived on read, never written: a status is a view of two records that already exist, so it cannot drift from them.
 *
 * ⚠️ The weakest premise, stated on the card: a turn that ENDS after delivery is not proof the message was read. A
 * message typed while the agent is mid-turn may be handled in the turn that is running or in the next one. So only a
 * turn that STARTED after delivery counts as "read". A turn already running that ended later is reported as exactly
 * that ("may have read it"), never rounded up to read.
 *
 * ⚠️ A residual, not handled: the row's time is taken when the send BEGINS (engine/messages.js sendWithDelivery), and
 * typing into the pane can take a moment after it. A turn the recipient started for another reason inside that
 * moment counts as one that started after the message arrived. No later delivery time is recorded to narrow it. A
 * held message is the other way round: its held-delivered row is written just AFTER typing, so a turn started in that
 * moment reads as already running, which leans toward "may have read it". A reply is dated the same way: one that was
 * queued behind the sender's running turn (state placed, queued) counts from when its send began, not from when the
 * sender's window took it in.
 *
 * Pure apart from the two readers, which the caller passes in (the route passes the real ones, the tests stubs).
 */

const { cutUnits } = require('./textcut');
const secretmask = require('./secretmask');

const STATUS = Object.freeze({
  ANSWERED: 'answered',            // the recipient sent a message back to the sender after this one
  READ_NO_ANSWER: 'read_no_answer', // a turn started after delivery and ended, and nothing came back by command
  READING: 'reading',              // a turn started after delivery and has not ended
  MAYBE_READ: 'maybe_read',        // a turn already running at delivery ended after it, and nothing came back
  IN_TURN: 'in_turn',              // a turn already running at delivery has not ended yet
  NOT_YET: 'not_yet',              // the agent was between turns at delivery and none has started since
  SESSION_ENDED: 'session_ended',  // its session stopped or restarted after delivery, before any turn answered it
  NOT_DELIVERED: 'not_delivered',  // the row is held (kept for later) or was never typed
  UNKNOWN: 'unknown',              // the recipient's report history cannot say (none, unreadable, or cut too short)
});

const ID_RE = /^m[1-9][0-9]{0,15}$/;
// kosmos#9637: the send id the CLI makes (engine/messages.js sendIdOk), 32 lowercase hex characters.
const SEND_ID_RE = /^[0-9a-f]{32}$/;

/* The report rows that mark a turn, from the report hook only: an agent's own `kosmos report idle` mid-turn is not a
   turn end, and a person's clear is not anything the agent did. */
function turnMark(row) {
  if (!row || row.by !== 'auto') return null;
  if (row.state === 'working' && row.turn === 'start') return 'start';
  if (row.state === 'idle' && row.turn === 'end') return 'end';
  /* kosmos#11983: a launch report's start (turn 'launch') is no mark, as the launch idle it replaces was not: with no
     turn marks after it, a runner that marks none still reads "cannot tell", never "not read yet". */
  if (row.state === 'started' && row.turn === 'launch') return null;
  if (row.state === 'stopped' || row.state === 'started') return 'session';
  return null;
}

function iso(ms) { return new Date(ms).toISOString(); }

/* kosmos#11533: the wait standing for a colleague, for the sender: a question or a block, since when, whether it still
   stands, and for a block its short label (`on`: what the agent gave kosmos report blocked --on, or what the report hook
   wrote for a provider stop). Never the words of a question, nor a block's explanation: those are written to the person,
   and an agent does not read another agent's (clilists.js has the same rule for agent list). kosmos agent check prints
   this too, to whoever ran it. The label is another agent's text inside Kosmos's sentence, so it is masked for secrets,
   put on one line, cut short, kept inside square brackets it cannot close, and holds no quote or backslash (the bash
   CLI lifts the sentence with sed). */
const ON_MAX = 80;
function waitOn(row) {
  if (!row || row.state !== 'blocked' || typeof row.on !== 'string') return '';
  const clean = secretmask.mask(row.on).text.toWellFormed().replace(/\p{Cf}/gu, '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .replace(/["\\]/g, "'").replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ').trim();
  return clean.length > ON_MAX ? cutUnits(clean, ON_MAX - 3).trimEnd() + '...' : clean;
}
/* One wait said again, or a new one? A block is the same only from the same writer on the same label, so a label is never
   given another block's time (selfreport.latestOf, kosmos#11383); an automatic one that changes kind is one outage, as
   there. A question's words are not told, so any question said straight after another keeps the first one's time. */
function sameWait(was, row) {
  if (!was || was.state !== row.state) return false;
  if (row.state === 'needs_you') return true;
  return was.by === row.by && (row.by === 'auto' || was.on === row.on);
}
function waitWords(name, w) {
  const what = w.kind === 'question' ? 'a question of its own for its person'
    : (w.auto ? 'a block Kosmos recorded for it' : 'a block of its own') + (w.on ? ' [' + w.on + ']' : '');
  return name + (w.standing ? ' has ' : ' had ') + what + (w.standing ? ' standing since ' : ' standing from ') + w.since + (w.orEarlier ? ' or earlier' : '')
    + (w.standing ? '' : ' until ' + w.until) + ', and while one stands its turn reports are not recorded';
}

/**
 * status(id, { rows, history, sessionOf }) -> { found, ... }
 *   rows:      the message log rows (messages.readLog()), oldest first
 *   history:   (sessionName, sentAt ms) -> selfreport.history rows (with `turn` marks) or null
 *   sessionOf: (name) -> the recipient's session name (the roster's card), or the name itself
 *   asker:     when given, only the sender may read the status. Optional only for the pure tests:
 *              the route always passes it, and any new caller serving an agent must too.
 * kosmos#10591: a group message's id (or its send id) answers { found, group: true, id, sendId?, from, at, to, copies,
 * noCopy }: `copies` holds status(copyId) for each copy, and `noCopy` the names with no copy row.
 */
function status(id, o) {
  let key = String(id == null ? '' : id).trim();
  const rows = Array.isArray(o && o.rows) ? o.rows : [];
  /* kosmos#9637 slice 2: a send id (SEND_ID_RE) the sender's CLI printed when it could not tell whether a message
     arrived. A send id is the sender's own (the board keeps one copy per sender and id), so it is looked up only for an
     asker, among the rows it sent; the newest such row is the message (a repeat is kept once, unless the board
     restarted mid-send). None means the board never recorded it: not arrived, or still being sent. */
  let sendId = null;
  if (SEND_ID_RE.test(key)) {
    if (!(o && typeof o.asker === 'string')) return { found: false, because: 'a send id can only be checked by the agent that sent it' };
    let hit = null;
    // kosmos#10591 slice 2: a group's send id is on its group row (its copies carry ids derived from it, never printed).
    for (const r of rows) if (r && (r.kind === 'message' || r.kind === 'group') && r.from === o.asker && r.send_id === key && typeof r.id === 'string') hit = r;
    if (!hit) return { found: false, sendId: key, because: 'Kosmos has no message from you with send id ' + key + ', so it has not arrived (or is still being sent). Sending it again is safe' };
    sendId = key;
    key = hit.id;
  }
  if (!ID_RE.test(key)) return { found: false, because: 'that is not a message id; ids look like m12, or a send id of 32 letters and digits' };
  /* Names compare as the roster resolves them: a message row's `to` is the name as the sender typed it (only
     trimmed), while `from` is the sender's session name, and delivery matches case-insensitively (#989). */
  const canon = (name) => {
    let n = name;
    try { n = (o && typeof o.sessionOf === 'function' && o.sessionOf(name)) || name; } catch { n = name; }
    return String(n == null ? '' : n).trim().toLowerCase();
  };
  const asked = o && typeof o.asker === 'string';
  /* kosmos#10591 slice 2: a group message is one `kind:'group'` row and one ordinary copy per agent, tagged with the
     group's id. It is answered copy by copy, each read exactly as a direct message on its own, and, like one, only for
     its sender, with the same refusal as a missing id. */
  // A copy is read as a direct message only: never the group branch again, whatever the log holds.
  const grp = !(o && o.copyOnly === true) && rows.find((r) => r && r.kind === 'group' && r.id === key);
  if (grp) {
    if (asked && o.asker !== grp.from) return { found: false, because: 'there is no direct message ' + key + ' sent by you' };
    const copies = rows.filter((r) => r && r.kind === 'message' && r.group === key && typeof r.id === 'string' && typeof r.to === 'string');
    /* Each copy is sent `to` one of the group row's names exactly (engine/messages.js sendGroupAsync), and its row is
       written only once that copy's send ends, so a name with no copy row was refused, or is still being sent. */
    const names = Array.isArray(grp.to) ? grp.to.filter((n) => typeof n === 'string') : [];
    // As the router resolves them: a name that resolved only when its copy was sent is written on the copy resolved.
    const sentTo = new Set(copies.map((c) => canon(c.to)));
    return { found: true, group: true, id: key, ...(sendId ? { sendId } : {}), from: grp.from, at: grp.at, to: names,
      copies: copies.map((c) => status(c.id, { ...o, rows, copyOnly: true })), noCopy: names.filter((n) => !sentTo.has(canon(n))) };
  }
  // Otherwise a direct message only: a room post has many readers and its own answered/unanswered tracking (#4612).
  const msg = rows.find((r) => r && r.kind === 'message' && r.id === key && typeof r.to === 'string');
  /* With an asker, only the sender is answered (every sentence is written to the sender), and with one refusal for
     "no such message" and "not yours", so an agent cannot tell another message's id from a missing one. */
  // Exactly: the asker is the caller's own session name, as a row's `from` is, so two names differing in case stay apart.
  if (asked && (!msg || o.asker !== msg.from)) {
    return { found: false, because: 'there is no direct message ' + key + ' sent by you' };
  }
  if (!msg) return { found: false, because: 'there is no direct message ' + key + ' on this board' };
  const name = String(msg.to).replace(/["\\]/g, '');   // for the because sentences: never a quote or backslash
  const base = { found: true, id: key, ...(sendId ? { sendId } : {}), from: msg.from, to: msg.to, at: msg.at,
    ...(msg.replyExpected === false ? { replyExpected: false } : {}),
    ...(msg.unsubmitted === true ? { unsubmitted: true } : {}) };
  let sentAt = Date.parse(msg.at || '');
  if (!Number.isFinite(sentAt)) return { ...base, status: STATUS.UNKNOWN, because: 'the message has no time on its record' };
  if (msg.state === 'held') {
    /* A held message is typed or dropped later by the minute sweep, which records it in its own row
       (engine/messages.js held-delivered / held-dropped, `of` the message id). Typed, it counts from then. */
    const later = rows.filter((r) => r && r.of === key && (r.kind === 'held-delivered' || r.kind === 'held-dropped'));
    const dropped = later.find((r) => r.kind === 'held-dropped');
    const typed = later.find((r) => r.kind === 'held-delivered' && (r.state === 'placed' || r.state === 'unconfirmed'));
    if (typed && Number.isFinite(Date.parse(typed.at || ''))) {
      sentAt = Date.parse(typed.at);
      base.typedAt = typed.at;
    } else if (dropped) {
      return { ...base, status: STATUS.NOT_DELIVERED, delivery: 'dropped', droppedAt: dropped.at || null };
    } else {
      return { ...base, status: STATUS.NOT_DELIVERED, delivery: 'held' };
    }
  } else if (msg.state !== 'placed' && msg.state !== 'unconfirmed') {
    return { ...base, status: STATUS.NOT_DELIVERED, delivery: msg.state || null };
  }

  /* An answer by command: a direct message from the recipient to the sender, after this one. One that cites this
     message (--in-reply-to) is preferred; otherwise the first one after it, which may be about something else, and
     says so (`cites: false`). */
  const to = canon(msg.to);
  const from = canon(msg.from);
  // A held reply counts only once the sweep typed it (its held-delivered row), and from then: kept, it had not reached the sender.
  const typedAt = new Map();
  for (const x of rows) {
    if (x && x.kind === 'held-delivered' && (x.state === 'placed' || x.state === 'unconfirmed') && !typedAt.has(x.of)) typedAt.set(x.of, x.at);
  }
  const replyAt = (r) => Date.parse((r.state === 'held' ? typedAt.get(r.id) : r.at) || '');
  const back = rows.filter((r) => r && r.kind === 'message' && typeof r.to === 'string' && r.id !== key
    && canon(r.from) === to && canon(r.to) === from
    && (r.state === 'placed' || r.state === 'unconfirmed' || r.state === 'held')
    // One that cites another message is about that one; one from before a held message was typed cannot be about it.
    && (!r.in_reply_to || r.in_reply_to === key)
    && Number.isFinite(replyAt(r)) && replyAt(r) >= sentAt);
  const cited = back.find((r) => r.in_reply_to === key);
  const answer = cited || back[0];
  if (answer) return { ...base, status: STATUS.ANSWERED, answer: answer.id, answeredAt: iso(replyAt(answer)), cites: Boolean(cited) };

  let session = msg.to;
  try { session = (o && typeof o.sessionOf === 'function' && o.sessionOf(msg.to)) || msg.to; } catch { session = msg.to; }
  let hist = null;
  // The send time goes with it, so a reader can start with a short tail and widen only when it does not reach back.
  try { hist = o && typeof o.history === 'function' ? o.history(session, sentAt) : null; } catch { hist = null; }
  if (!Array.isArray(hist)) return { ...base, status: STATUS.UNKNOWN, because: 'there is no report history for ' + name };
  // A history cut after the send cannot say what happened between the send and its first row.
  if (hist.truncated === true && (!hist.length || hist[0].at > sentAt)) {
    return { ...base, status: STATUS.UNKNOWN, because: 'the report history kept for ' + name + ' does not reach back to this message' };
  }

  /* A start counts only when the agent was between turns (the mark before it is an end, a session mark, or none in
     a history that is not cut). Kosmos itself writes an automatic working row that carries the current sentence when
     a working agent posts to a room (server.js, the room post's project stamp), so a second "answering a prompt" with
     no end between is the same turn, not a new one. A turn cancelled with Esc (a start, then another start) is read
     as one turn by this: that errs toward "may have read it", never toward "read". In a cut history the mark before
     the first one kept is not known, so it is read as possibly mid-turn ('cut'), never as between turns.

     A deliberate needs_you or blocked (the agent's own, not the hook's) makes selfreport.record refuse the hook's
     automatic working and idle rows while it stands (#900), so turns then leave no marks. Any time one stood after
     the message arrived, only a turn seen whole counts; anything less is unknown, never "not read yet". */
  let started = null;
  let last = hist.truncated === true ? 'cut' : null;
  let before = last;   // the last mark before the message arrived
  let waitStood = false;
  let waiting = false;
  let wait = null;   // kosmos#11533: the wait standing, or the last one that stood after the message arrived
  let sawMark = false;
  let maybeEnd = null;
  for (const row of hist) {
    if (!row) continue;
    const was = waiting;
    if (row.at >= sentAt && waiting) waitStood = true;   // standing when this row came, so possibly at the send
    /* An automatic blocked (a provider stop) is a wait too: selfreport.record refuses the hook's working rows over it,
       as over the agent's own. The hook's permission ask (an automatic needs_you) is not: its rows still land. */
    if (row.state === 'needs_you' || row.state === 'blocked') waiting = row.by !== 'auto' || row.state === 'blocked';
    /* Anything else ends it: the agent's or a person's other report, a session's start or stop, and any automatic
       working or idle that was recorded at all, since the guard refuses those while a wait stands (the hook's
       turn-end idle is what clears a provider block, #6209). */
    else waiting = false;
    /* One that ended before the message arrived is never named: waitStood is then false unless a later one stood. One
       already standing at the first row of a cut history may have begun before it. */
    if (waiting) wait = { state: row.state, by: row.by, on: row.on, ...(was && sameWait(wait, row) ? { since: wait.since, orEarlier: wait.orEarlier } : { since: row.at, orEarlier: hist.truncated === true && row === hist[0] }) };
    else if (was && wait) wait.until = row.at;
    if (row.at >= sentAt && waiting) waitStood = true;
    const mark = turnMark(row);
    if (!mark) continue;
    sawMark = true;
    const prev = last;
    last = mark;
    if (!(row.at >= sentAt)) { before = mark; continue; }
    // A session's stop or restart ends the answer; a turn that had started after the message arrived is named with it.
    if (mark === 'session') return { ...base, status: STATUS.SESSION_ENDED, sessionAt: iso(row.at), ...(started !== null ? { turnStartedAt: iso(started) } : {}) };
    if (mark === 'start') { if (started === null && (prev === null || prev === 'end' || prev === 'session')) started = row.at; continue; }
    if (mark === 'end') {
      if (started !== null) return { ...base, status: STATUS.READ_NO_ANSWER, turnStartedAt: iso(started), turnEndedAt: iso(row.at) };
      // A turn already running at delivery ended: keep looking, since a whole turn after it is a firmer answer.
      if (maybeEnd === null) maybeEnd = row.at;
    }
  }
  if (waiting || waitStood) {
    // waitStanding (kosmos#9496): this unknown is about a wait Kosmos DOES hold for the agent, for a reader that groups unknowns.
    const on = waitOn(wait);
    const told = { kind: wait.state === 'needs_you' ? 'question' : 'block', ...(wait.by === 'auto' ? { auto: true } : {}), since: iso(wait.since), ...(wait.orEarlier ? { orEarlier: true } : {}),
      standing: waiting, ...(waiting ? {} : { until: iso(wait.until) }), ...(on ? { on } : {}) };
    /* kosmos#11533, the weaker fact: its turns leave no marks, but the message record still shows what it sent. Only a
       time is told, never what or to whom. A row kept in the outbox (engine/outbox.js) is dated when it was
       delivered, not when the agent sent it, so it says nothing here. The time is read first: canon reads the roster. */
    const lastSent = rows.reduce((t, r) => (r && (r.kind === 'message' || r.kind === 'post' || r.kind === 'group') && r.fromOutbox !== true
      && Date.parse(r.at || '') > Math.max(t, sentAt) && typeof r.from === 'string' && canon(r.from) === to ? Date.parse(r.at) : t), 0);
    return { ...base, status: STATUS.UNKNOWN, waitStanding: true, wait: told, ...(lastSent ? { sentSince: iso(lastSent) } : {}), because: waitWords(name, told) };
  }
  if (started !== null) return { ...base, status: STATUS.READING, turnStartedAt: iso(started) };
  if (maybeEnd !== null) return { ...base, status: STATUS.MAYBE_READ, turnEndedAt: iso(maybeEnd) };
  if (before === 'start') return { ...base, status: STATUS.IN_TURN };
  /* No turn mark anywhere in what is kept: the hook sends none (a provider whose bridge marks no turn, or no hook
     installed), so "between turns" was never seen and "not read yet" would be a guess. */
  if (!sawMark) return { ...base, status: STATUS.UNKNOWN, because: 'no turn reports from the report hook of ' + name + ' are recorded' };
  if (before === 'cut') return { ...base, status: STATUS.UNKNOWN, because: 'the report history kept for ' + name + ' does not show whether it was in a turn when your message arrived' };
  return { ...base, status: STATUS.NOT_YET };
}

/* The sentence both CLIs print. Plain words, no quote or backslash (the bash CLI lifts it with sed). Times are left
   as the board's ISO stamps; the CLI prints them as given. */
function sentence(s) {
  if (!s || s.found !== true) return (s && s.because) || 'we could not read that message';
  // kosmos#9637: asked by send id, the answer first says which message that is, so the agent can use its id after.
  const said = s.group === true ? groupSentence(s) : sentenceOf(s);
  if (s.sendId) return 'Send id ' + s.sendId + ' is message ' + s.id + '. ' + said;
  return said;
}
/* kosmos#10591 slice 2: one line per copy, after a first line. The lines are joined with a line break, which both CLIs
   print as separate lines (the bash CLI splits the JSON's \n). */
function groupSentence(s) {
  const copies = Array.isArray(s.copies) ? s.copies : [];
  const noCopy = Array.isArray(s.noCopy) ? s.noCopy : [];
  if (!copies.length && !noCopy.length) return 'Message ' + s.id + ' was sent to several agents, but Kosmos has no copy of it recorded for any of them.';
  const lead = copies.length ? ', one copy each with its own id:' : ', and no copy of it is recorded yet:';
  const lines = copies.map((c) => (c && c.found === true ? c.id + ': ' + sentenceOf(c) : 'one copy could not be read: ' + ((c && c.because) || 'no reason was given')))
    // Not a final verdict: a copy's row is written when its send ends.
    .concat(noCopy.map((n) => String(n).replace(/["\\\u0000-\u001f]/g, '').slice(0, 64) + ': no copy of it is recorded; it was refused when sent, or is still being sent.'));
  return 'Message ' + s.id + ' was sent to several agents' + lead + '\n' + lines.join('\n');
}
function sentenceOf(s) {
  const who = String(s.to).replace(/["\\]/g, '');   // the name as typed: never a quote or backslash in the sentence
  const fyi = (s.replyExpected === false ? ' It was sent with --no-reply, so no answer was asked for.' : '')
    + (s.unsubmitted === true ? ' When it was typed, Kosmos saw it left unsent in its input box.' : '');
  switch (s.status) {
    case STATUS.ANSWERED:
      return who + ' answered by command: message ' + s.answer + ' at ' + s.answeredAt
        + (s.cites ? '.' : ' (it does not cite ' + s.id + ', so it may be about something else).');
    case STATUS.READ_NO_ANSWER:
      return who + ' started a turn after your message arrived (' + s.turnStartedAt + ') and finished it at ' + s.turnEndedAt
        + ' without sending you anything by command. If it answered, it answered in its own window, where you cannot see it.' + fyi;
    case STATUS.READING:
      return who + ' started a turn after your message arrived (' + s.turnStartedAt + ') and is still in it.' + fyi;
    case STATUS.MAYBE_READ:
      return who + ' was already in a turn when your message arrived; that turn ended at ' + s.turnEndedAt
        + ' without sending you anything by command. It may have read your message in that turn, or it may read it in its next one.' + fyi;
    case STATUS.IN_TURN:
      return who + ' was already in a turn when your message arrived, and that turn has not ended. It may be reading your message now, or it may read it in its next turn.' + fyi;
    case STATUS.NOT_YET:
      return who + ' has not started or finished a turn since your message arrived, so it has not read it yet.' + fyi;
    case STATUS.SESSION_ENDED:
      if (s.turnStartedAt) return who + ' started a turn after your message arrived (' + s.turnStartedAt + '), then its session stopped or restarted at ' + s.sessionAt + ' before it sent you anything by command.';
      return 'The session of ' + who + ' stopped or restarted at ' + s.sessionAt + ' before it answered; your message may not have been read.';
    case STATUS.NOT_DELIVERED:
      if (s.delivery === 'dropped') return 'Message ' + s.id + ' was never typed to ' + who + ': Kosmos kept it, then dropped it' + (s.droppedAt ? ' at ' + s.droppedAt : '') + ', and told you then.';
      return 'Message ' + s.id + ' has not been typed to ' + who + ' (its record reads ' + (s.delivery || 'unknown') + ').';
    default:
      return 'Kosmos cannot tell whether ' + who + ' read message ' + s.id + ': ' + (s.because || 'its report history cannot say') + '.'
        + (s.sentSince ? ' It sent another message or post at ' + s.sentSince + ', after yours arrived, so it was working then.' : '');
  }
}

module.exports = { status, sentence, STATUS, turnMark, ID_RE, SEND_ID_RE };
