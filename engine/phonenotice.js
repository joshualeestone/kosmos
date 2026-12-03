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
  if (kind !== 'report' && kind !== 'reply') return null;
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
  if (!p) return { got: null, why: ['report', 'reply', 'post'].includes(idKind(id)) ? 'malformed-id' : 'unaskable' };
  let raw;
  if (p.kind === 'post') {
    const w = postWords(p.postId, deps);
    if (!w) return { got: null, why: 'no-post' };
    p.session = w.session;   // the post's own author, never anything the id says
    p.project = w.project;
    raw = w.text;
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

/** kosmos#9745 (Josh 12-02: "I got a push notification but I didn't get the [badge]"): the number for the app icon, rides
 *  each notice answer so the phone's extension sets it while the app is closed. It is the Dock's number (counts.waiting,
 *  engine/status.js waitingTotal), as this computer's last /api/status read worked it out: the Mac app reads that every
 *  10 seconds for its own Dock badge. `memo` is { n, at } (n null when the person turned the count off: 0, the icon
 *  clears). null, so the phone leaves its icon as it is, when there is no reading or it is older than BADGE_MAX_AGE_MS:
 *  a number nobody has read lately could be wrong, and a wrong number is worse than an old one. */
const BADGE_MAX_AGE_MS = 60 * 1000;
function badgeFrom(memo, now) {
  if (!memo || typeof memo !== 'object' || !Number.isFinite(memo.at) || !Number.isFinite(now)) return null;
  if (now - memo.at > BADGE_MAX_AGE_MS || now < memo.at) return null;
  if (memo.n === null) return 0;
  return Number.isInteger(memo.n) && memo.n >= 0 ? memo.n : null;
}

module.exports = { BADGE_MAX_AGE_MS, badgeFrom, TEXT_MAX, REPORT_TAIL_BYTES, parseId, idKind, logName, idRef, shorten, reportNote, replyText, postWords, explain, wordsFor };
