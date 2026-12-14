'use strict';
/**
 * kosmos#6487 (Josh, 2026-10-22 13:28: "use the agent avatar and put the actual text, like discord does"): the words
 * behind a phone notification, asked of THIS computer by the phone itself when the notification arrives.
 *
 * A phone notification carries only who and what happened (engine/phonenotify.js; the coordinator's push.rs words
 * it), never what was said: the words would otherwise pass through the coordinator and Apple. So the phone's
 * Notification Service Extension asks the computer, through Kosmos+ remote and its own sign-in, for the words of the
 * event it was told about, and shows them as a message from the agent. When the computer does not answer, the phone
 * shows the plain notification as before.
 *
 * The event id names its source (server.js, where phonenotify.happened is called):
 *   report:<at>:<session>   an agent's needs_you report, kept by engine/selfreport.js with `at` (its words: `because`)
 *   reply:<at>:<session>    an agent's direct reply, kept in its direct thread (chat.DIRECT) with `at` and `from`
 *   post:<post id>          kosmos#7032: an agent's post in a project room, kept in the room log by its id (m<digits>);
 *                           the agent is the post's own `from`, never the person's own post
 *   signin:<ends>:<session> kosmos#10251: an agent's Claude sign-in ends at <ends>; its words are made from that date alone
 *                           (engine/signinnotice.js words), so nothing is looked up and nothing is stored
 * Nothing new is stored: the words are found where they already are, by that exact time and agent, or that post.
 */
const fs = require('node:fs');

const TEXT_MAX = 400;   // a lock screen shows about four lines; the app shows the whole message when opened

/** `kind:<at>:<session>` -> { kind, at, session }, or null. The time holds colons, so the session is after the LAST
 *  one and the time is everything between the first and the last. */
function parseId(id) {
  if (typeof id !== 'string' || id.length > 300) return null;
  // kosmos#7032: a room post's id names the post alone (server.js phonenotify 'posted': 'post:' + delivery.id).
  const post = /^post:(m\d{1,15})$/.exec(id);
  if (post) return { kind: 'post', postId: post[1] };
  const first = id.indexOf(':');
  const last = id.lastIndexOf(':');
  if (first <= 0 || last <= first) return null;
  const kind = id.slice(0, first);
  const at = id.slice(first + 1, last);
  const session = id.slice(last + 1);
  if (kind !== 'report' && kind !== 'reply' && kind !== 'signin') return null;
  if (!session || !at || Number.isNaN(Date.parse(at))) return null;
  return { kind, at, session };
}

/** Words for a lock screen: trimmed, runs of blank lines folded, cut at a word near TEXT_MAX with an ellipsis. */
function shorten(text, max = TEXT_MAX) {
  const t = String(text == null ? '' : text).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (t.length <= max) return t;
  // A hard cut can land between the two halves of an emoji; a lone half makes JSON a strict phone decoder refuses.
  const cut = t.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '');
  const sp = cut.search(/\s\S*$/);
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:!?-]+$/, '') + '…';
}

/** How far back from the end of an agent's report file to look. The hooks add a row on every tool call, so a busy
 *  agent's file runs to megabytes, while the row asked for is minutes old when the phone asks. The board's own
 *  longest look back (selfreport.HISTORY_MAX_BYTES) bounds it; an older report answers null (the plain notification). */
const REPORT_TAIL_BYTES = 4 * 1024 * 1024;

/** The reason (`because`, what `kosmos report needs_you "..."` says) of the needs_you report an agent recorded at
 *  exactly `at`, or null. Reads only the end of the agent's report file, from the last row back. */
function reportNote(session, at, { selfreport = require('./selfreport'), tailBytes = REPORT_TAIL_BYTES } = {}) {
  let text;
  let fd = null;
  try {
    fd = fs.openSync(selfreport.fileFor(session), 'r');
    const size = fs.fstatSync(fd).size;
    // One byte before the window is read too: it says whether the window starts on a whole row or partway into one.
    const start = Math.max(0, size - tailBytes - 1);
    const buf = Buffer.alloc(size - start);
    const got = fs.readSync(fd, buf, 0, buf.length, start);
    text = buf.subarray(0, got).toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);   // drop the partial first row (or the byte before a whole one)
  } catch { return null; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* closed */ } } }
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    let row;
    try { row = JSON.parse(lines[i]); } catch { continue; }
    if (row && row.at === at && row.state === 'needs_you') return reportWords(row);
  }
  return null;
}

/** kosmos#6487: a needs_you report may carry no reason when it was made with only `--on` (what it waits on) or only
 *  `--owner` (who must act); an older row may carry nothing (before the #2001 rule). With no words the phone shows the
 *  bare push, so a recorded report answers something true: its reason, else what it waits on, else who must act, else
 *  that it waits for an answer. (A permission hook's report always carries a reason, so it is not this case.) */
function reportWords(row) {
  const said = (v) => typeof v === 'string' && v.trim() ? v.trim().replace(/[.\s]+$/, '') : '';
  if (typeof row.because === 'string' && row.because.trim()) return row.because;
  const end = (v) => 'Waiting on ' + v + (/[?!]$/.test(v) ? '' : '.');   // no full stop after a question (review 2)
  if (said(row.on)) return end(said(row.on));
  if (said(row.owner)) return end(said(row.owner));
  return 'Waiting for your answer.';
}

/** The text of the direct reply an agent sent at exactly `at`, or null. Only the agent's own message counts. */
function replyText(session, at, { chat = require('./chat') } = {}) {
  let thread;
  try { thread = chat.readThread(chat.DIRECT, session); } catch { return null; }
  const m = (thread && Array.isArray(thread.messages) ? thread.messages : []).find((x) => x && x.at === at && x.from === session);
  return m && typeof m.text === 'string' && m.text.trim() ? m.text : null;
}

/** kosmos#7032: an agent's room post by its id: { session, text, project }, or null. Only an agent's post (`from`, not
 *  the person's own, `operator`), with words. Post ids are one sequence across the whole log, so the id alone finds it.
 *  `project` is the room it was posted in (null when the row has none): the phone's push does not carry it, so the
 *  phone learns from this answer which room a tap opens. */
function postWords(postId, { messages = require('./messages') } = {}) {
  let rows;
  try { rows = messages.record().rows; } catch { return null; }
  const m = (Array.isArray(rows) ? rows : []).find((x) => x && x.kind === 'post' && x.id === postId);
  if (!m || m.operator === true || typeof m.from !== 'string' || !m.from) return null;
  if (typeof m.text !== 'string' || !m.text.trim()) return null;
  return { session: m.from, text: m.text, project: typeof m.project === 'string' && m.project ? m.project : null };
}

/** The kind an event id names (`report`, `reply`, `post`, or a kind the phone cannot ask about, such as `crashloop`),
 *  for the board's log: lowercase letters only, never the rest of the id. */
function idKind(id) {
  const m = typeof id === 'string' ? /^([a-z]{1,20}):/.exec(id) : null;
  return m ? m[1] : 'unknown';
}

/** An agent's session name for one board-log line: C0 and C1 controls and the line and paragraph separators blanked
 *  (a terminal tailing the log acts on them), and the zero-width and direction marks (they reorder a shown line), at
 *  most 80 characters. */
function logName(v) {
  const clean = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ');
  return Array.from(clean).slice(0, 80).join('');   // by character, so a cut never leaves half an emoji
}

/** Six hex characters of the id's hash, so a board-log "asked" line pairs with its "sent" line without logging the id
 *  (which holds the time and the session). */
function idRef(id) {
  return require('node:crypto').createHash('sha256').update(String(id == null ? '' : id)).digest('hex').slice(0, 6);
}

/** kosmos#6487: wordsFor, and why it answered nothing: { got, why }. `why` is null when there are words, else
 *  'unaskable' (a kind this board never answers, such as crashloop:), 'malformed-id' (a report:, reply: or post: id
 *  that does not parse, such as one cut short), 'no-report-words' (no needs_you report with words
 *  at that time), 'no-reply', 'no-post', or 'mask-failed'. The board logs `why` so a plain notice explains itself. */
function explain(id, deps = {}) {
  const p = parseId(id);
  if (!p) return { got: null, why: ['report', 'reply', 'post', 'signin'].includes(idKind(id)) ? 'malformed-id' : 'unaskable' };
  let raw;
  if (p.kind === 'post') {
    const w = postWords(p.postId, deps);
    if (!w) return { got: null, why: 'no-post' };
    p.session = w.session;   // the post's own author, never anything the id says
    p.project = w.project;
    raw = w.text;
  } else if (p.kind === 'signin') {
    raw = require('./signinnotice').words(p.at);   // kosmos#10251: the date in the id is the whole message
    if (raw === null) return { got: null, why: 'malformed-id' };
  } else {
    raw = p.kind === 'report' ? reportNote(p.session, p.at, deps) : replyText(p.session, p.at, deps);
  }
  if (raw === null) return { got: null, why: p.kind === 'report' ? 'no-report-words' : 'no-reply' };
  if (typeof deps.mask === 'function') {
    try { raw = deps.mask(p.session, raw); } catch { return { got: null, why: 'mask-failed' }; }   // a mask that fails must not serve the words unmasked
    if (typeof raw !== 'string') return { got: null, why: 'mask-failed' };
  }
  const out = { kind: p.kind, session: p.session, text: shorten(raw) };
  if (p.project) out.project = p.project;
  return { got: out, why: null };
}

/** What the phone shows for an event: { kind, session, text } with the words shortened (and, for a room post, the
 *  `project` it was posted in), or null when the id is not
 *  one of ours or its words are not (or no longer) here. `deps.mask(session, text)` runs on the whole words BEFORE
 *  they are shortened (server.js passes the setup guide's secret mask: a cut first could leave half a key the mask no
 *  longer recognises). Never throws. */
function wordsFor(id, deps = {}) {
  return explain(id, deps).got;
}

/** kosmos#9745 (Josh 12-02: "I got a push notification but I didn't get the [badge]"): the number for the app icon, which
 *  rides each notice answer so the phone's extension sets it while the app is closed. It is the Dock's number
 *  (counts.waiting, engine/status.js waitingTotal), worked out by server.js when the phone asks. null in counts.waiting
 *  means the person turned the count off: 0, and the icon clears. Anything that is not a whole number at 0 or more: null,
 *  no number, and the phone leaves its icon as it is. BADGE_WAIT_MS is how long the answer waits for the count. */
const BADGE_WAIT_MS = 3000;
function badgeOf(waiting) {
  if (waiting === null) return 0;
  return Number.isInteger(waiting) && waiting >= 0 ? waiting : null;
}

/** kosmos#9745 reviews 3 and 4: one count at a time for the notice route, so a burst of notices on a slow board never
 *  stacks status builds, and every notice still gets a number that counts its own event. `count(eventAt, build)`:
 *  - joins the count running now when it began at or after the notice's event (eventAt, ms), or after this call (a
 *    room post's id carries no time, and a count begun after the phone asked is after its event either way). The count
 *    itself asks for a pane capture begun after it started (server.js buildStatusBody({ after: true })), so joining a
 *    count never means joining a capture from before the event;
 *  - otherwise waits for the running count to settle, then asks again (so it joins, or starts, a fresh one); but never
 *    past `deadline` (wall-clock ms, the caller's own cap): a notice already answered starts no count nobody reads;
 *  - starts `build()` when none runs, or when the one running began more than STUCK_MS ago (a stuck build is replaced,
 *    never waited on for good).
 *  A rejected build rejects its joiners; nothing is left unhandled. Review 7: STUCK_MS is above a healthy slow count:
 *  an `after` capture can wait out a running gather and then run its own, each up to engine/status.js
 *  AFTER_GATHER_CEILING_MS (15 s), so 30 s, plus room for the body. */
const STUCK_MS = 35 * 1000;
function makeCounter(clock = Date.now, mono = () => performance.now()) {
  let running = null;   // { started (wall clock, compared with event times), at (monotonic, for STUCK_MS), promise }
  function count(eventAt, build, deadline = Infinity, askedAt = clock()) {
    const now = clock();
    if (running && mono() - running.at <= STUCK_MS) {
      const after = Number.isFinite(eventAt) ? Math.min(eventAt, askedAt) : askedAt;
      if (running.started >= after) return running.promise;
      if (now >= deadline) return Promise.resolve(null);
      const settled = running.promise.then(() => {}, () => {});
      // Waits no longer than the caller's deadline; past it, no fresh count (the caller has answered without one).
      const atMost = new Promise((r) => {
        const t = setTimeout(r, Math.max(0, Math.min(deadline - now, STUCK_MS + 1)));
        if (t.unref) t.unref();
        settled.then(() => clearTimeout(t));
      });
      return Promise.race([settled, atMost]).then(() => (clock() >= deadline ? null : count(eventAt, build, deadline, askedAt)));
    }
    const mine = { started: now, at: mono(), promise: null };
    mine.promise = Promise.resolve().then(build).finally(() => { if (running === mine) running = null; });
    mine.promise.catch(() => {});
    running = mine;
    return mine.promise;
  }
  return { count, running: () => running };
}

/** kosmos#11088 (Josh 12-14: "They should show the actual message."): which try of the phone's this ask is. The
 *  extension asks again when a try gets no answer at all (ios/KosmosNotice NoticeLogic.swift nextTry), and says so as
 *  `try=<n>`. 2 to 9, or null: the first try sends nothing, and anything else is not a try number. */
function tryNumber(raw) {
  const m = /^[2-9]$/.exec(typeof raw === 'string' ? raw : '');
  return m ? Number(m[0]) : null;
}

/** kosmos#11088: the reasons a phone may give for a push it could not ask about (NoticeLogic.swift Missed). */
const MISSED_WHY = new Set(['no-session', 'other-computer', 'no-answer', 'out-of-time', 'too-big', 'status', 'unreadable']);
const MISSED_MAX = 5;
const MISSED_RAW_MAX = 4096;

/** kosmos#11088: the pushes a phone could not ask about, as its next ask to this board reports them (`missed=`, a JSON
 *  array of { id, why, code? }): at most MISSED_MAX entries of [{ ref, kind, why, code }], for the board's log. Never
 *  the id itself (idRef, as the "asked" line does), never a reason outside MISSED_WHY, a code only as a whole number
 *  of at most five digits; anything else is dropped, and anything unreadable is []. */
function missedReport(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > MISSED_RAW_MAX) return [];
  let list;
  try { list = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const m of list.slice(-MISSED_MAX)) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id || m.id.length > 300) continue;
    if (typeof m.why !== 'string' || !MISSED_WHY.has(m.why)) continue;
    const code = Number.isInteger(m.code) && Math.abs(m.code) <= 99999 ? m.code : null;
    out.push({ ref: idRef(m.id), kind: idKind(m.id), why: m.why, code });
  }
  return out;
}

/** kosmos#11088: how many entries of `missed` the board read (the last MISSED_MAX of a JSON array), whether or not
 *  each could be logged. The answer says it, and the phone removes what it carried only when it matches: a record the
 *  board could not read at all (too long, not JSON) stays, while one entry it refuses never pins the rest. */
function missedRead(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > MISSED_RAW_MAX) return 0;
  let list;
  try { list = JSON.parse(raw); } catch { return 0; }
  return Array.isArray(list) ? Math.min(list.length, MISSED_MAX) : 0;
}

/** kosmos#11088: one board-log line for one entry of missedReport, beside the "asked" lines it explains. */
function missedLine(m) {
  return 'phonenotice: the phone could not ask for the words of a notice (' + m.kind + ') ref ' + m.ref + ': ' + m.why +
    (m.code === null ? '' : ' ' + m.code) + '\n';
}

module.exports = { STUCK_MS, makeCounter, BADGE_WAIT_MS, badgeOf, TEXT_MAX, REPORT_TAIL_BYTES, parseId, idKind, logName, idRef, shorten, reportNote, replyText, postWords, explain, wordsFor, tryNumber, MISSED_WHY, MISSED_MAX, missedReport, missedRead, missedLine };
