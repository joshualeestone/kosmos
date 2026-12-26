'use strict';
/* kosmos#11009 (feedback 12-13: an agent had to keep its own notes to know how long a question to its person had
   waited): `kosmos asks`, the agent's own open questions to its person, oldest first, each with how long it has waited.
   A list the agent pulls when it wants it, never pushed: its items rarely change, so pushing it would spend a turn
   re-listing the same waits (the turn cost #10642's digest removes).

   Three kinds, each from the record Kosmos already keeps, and each dated only from that record:
   - its standing needs_you report, as the board reads it (selfreport.read: ended by any later report of its own, a
     person's clear, a restart or a session end), dated from read()'s askedAt (#5943), so asking the same question again
     does not reset its age. A blocked report is not listed: it waits on whoever it names, not necessarily the person;
   - each open task it holds an open part of, on hold for the person (`kosmos task hold ... --for-you`), read as
     engine/holdtold.js reads it (heldForPerson): dated from when Kosmos first saw the agent tell them. One never told
     is listed apart as not asked yet, with no waiting age, and one they answered after the latest ask is listed apart
     too, as not waiting on them;
   - the direct messages it sent the person after the person last wrote: a count and the oldest one's age. Kosmos cannot
     tell which of them are questions, so they are called messages, never questions (the mirror of `kosmos inbox
     --unanswered`, server.js unansweredOf, which counts the other way). An option the person picked (a row with
     `wire`) is the person answering, so it counts as them writing.

   How long a not-asked-yet hold has been marked comes from the task's history (markedSince): a `hold-cleared` whose
   record failed (taskchat.record is best-effort) leaves it counted from the earlier hold, so it can be too long, the
   residual holdstale.js also carries.

   Pure but for the task histories it reads (`read`, taskchat.read by default). An item with no date is listed last as
   "date unknown", never given an age it does not have. */

const WORDS_CAP = 160;
const TITLE_CAP = 100;

function plain(s, cap) { return require('./agentnudge').plainWords(s, cap); }

function ageWords(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return m + (m === 1 ? ' minute' : ' minutes');
  const h = Math.floor(m / 60);
  if (h < 48) return h + (h === 1 ? ' hour' : ' hours');
  return Math.floor(h / 24) + ' days';
}

/* The agent's standing needs_you report, from selfreport.read (the board's own reading, so the two never disagree):
   { atMs, words }, or null. Only its own question (by:'agent'): an automatic needs_you is a permission prompt. Its date
   is read()'s askedAt (#5943: the first of the trailing run of the same words about the same project); a restart or a
   session end makes the latest report a started or stopped one, so the question is no longer listed, as on the board.
   askedAt is null when the run reaches the front of a cut tail: then the date is unknown, never a guess. */
function standingQuestion(reading) {
  const r = reading;
  if (!r || r.found !== true || r.state !== 'needs_you' || r.by !== 'agent') return null;
  const at = typeof r.askedAt === 'string' ? Date.parse(r.askedAt) : NaN;
  return { atMs: Number.isFinite(at) ? at : null, words: typeof r.because === 'string' ? r.because : '', held: r.held === true };
}

/* When a task was marked for the person, from its history events (oldest first or not): the first hold-set with
   forPerson since the mark or the hold last came off, as ms, or null. */
function markedSince(events) {
  const evs = (Array.isArray(events) ? events : []).filter((e) => e && Number.isFinite(Date.parse(e.at)))
    .map((e, i) => ({ e, i, at: Date.parse(e.at) })).sort((a, b) => (a.at - b.at) || (a.i - b.i));
  let since = null;
  for (const { e, at } of evs) {
    if (e.kind === 'hold-cleared' || e.forPersonCleared === true) { since = null; continue; }
    if (e.kind !== 'hold-set') continue;
    if (e.forPerson === true) { if (since === null) since = at; continue; }
    // A re-hold that is not for the person (or the person taking the hold over) ends the wait on them.
    if (e.markOnly !== true) since = null;
  }
  return since;
}

/* The open tasks the agent holds an open part of that are on hold for the person: [{ projectId, number, title, because,
   atMs, markedMs, answeredMs }]. Read as the person's Tasks row and `kosmos task show` read them (engine/holdtold.js):
   atMs is when the agent first told them (onHoldToldAt, the age of the ask; it goes when the reason changes, a new
   question), or, once they answered and the agent asked again, the latest ask (onHoldLastToldAt): the wait on them
   began again then, and the first tell would count the round they already answered. That can understate a wait
   asked several times since the answer, never overstate it. Null when Kosmos has not seen it asked; markedMs is when
   the hold was marked for them, from the task's history; answeredMs is set when they answered after the latest ask
   (holdtold.answeredOpen false), so it is not waiting on them, and only for a hold Kosmos saw asked: one they wrote
   about before any ask is listed as not asked yet. `projects` as projects.readAll() gives them, `isMine(holderName)` says whether a part's holder is
   this agent. */
function heldForPerson(projects, isMine, read) {
  const tasks = require('./tasks');
  const readEvents = typeof read === 'function' ? read : require('./taskchat').read;
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!p || p.archived === true || typeof p.id !== 'string') continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || typeof t.number !== 'number' || t.onHoldForPerson !== true || !tasks.isOnHold(t) || tasks.progressOf(t).closed) continue;
      if (!tasks.partsOf(t).some((x) => x && x.who && !x.closedAt && isMine(x.who))) continue;
      let events = [];
      try { events = readEvents(p.id, t.number) || []; } catch { events = []; }
      const told = Date.parse(t.onHoldToldAt);
      const open = require('./holdtold').answeredOpen(t);
      const answered = typeof t.onHoldAnsweredAt === 'string' && !open && Number.isFinite(told) ? Date.parse(t.onHoldAnsweredAt) : NaN;
      const askedAgain = open && Number.isFinite(Date.parse(t.onHoldAnsweredAt)) ? Date.parse(t.onHoldLastToldAt) : NaN;
      out.push({ projectId: p.id, number: t.number, title: t.sentence || t.title || '', because: t.onHoldBecause || '', repeats: !!t.repeat,
        atMs: Number.isFinite(askedAgain) ? askedAgain : Number.isFinite(told) ? told : null, askedAgain: Number.isFinite(askedAgain), markedMs: markedSince(events), answeredMs: Number.isFinite(answered) ? answered : null });
    }
  }
  return out;
}

/* The direct messages the agent sent after the person last wrote: { count, oldestMs, theyWrote }. Rows as the inbox
   reads them, oldest first (Kosmos's own notices already left out); the person's rows have no `from` and are not
   automatic (a picked option, with `wire`, is theirs too). A message counts only when it comes after their latest row
   by position AND by date, so a row of theirs with no readable date still ends the count. theyWrote is false when they
   never wrote, and the line then says so instead of "since they last wrote". */
function sentSinceTheyWrote(messages, me) {
  const rows = Array.isArray(messages) ? messages : [];
  const timeOf = (m) => (m && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)) ? Date.parse(m.at) : null);
  let lastThem = null;
  let lastThemAt = -1;
  rows.forEach((m, i) => {
    if (!m || (typeof m.from === 'string' && m.from) || m.automatic === true) return;
    lastThemAt = i;
    const t = timeOf(m);
    if (t !== null && (lastThem === null || t > lastThem)) lastThem = t;
  });
  let count = 0;
  let oldestMs = null;
  rows.forEach((m, i) => {
    if (!m || m.from !== me || i < lastThemAt) return;
    const t = timeOf(m);
    if (t === null || (lastThem !== null && t <= lastThem)) return;
    count += 1;
    if (oldestMs === null || t < oldestMs) oldestMs = t;
  });
  return { count, oldestMs, theyWrote: lastThemAt >= 0 };
}

/* All three as one list, oldest first, undated last, then the holds never told (kind 'unasked') and the holds they
   answered (kind 'answered'), neither waiting on them: [{ kind: 'question'|'hold'|'messages'|'unasked'|'answered', ... }]. */
function collect({ reading, projects, isMine, read, messages, me }) {
  const items = [];
  const q = standingQuestion(reading);
  if (q) items.push({ kind: 'question', atMs: q.atMs, words: q.words, held: q.held });
  const unasked = [];
  const answered = [];
  for (const h of heldForPerson(projects, isMine, read)) {
    if (h.answeredMs !== null) answered.push({ kind: 'answered', ...h });
    else if (h.atMs === null) unasked.push({ kind: 'unasked', ...h });
    else items.push({ kind: 'hold', ...h });
  }
  const m = sentSinceTheyWrote(messages, me);
  if (m.count > 0) items.push({ kind: 'messages', atMs: m.oldestMs, count: m.count, theyWrote: m.theyWrote !== false });
  const dated = (x) => Number.isFinite(x.atMs);
  return items.filter(dated).sort((a, b) => a.atMs - b.atMs).concat(items.filter((x) => !dated(x)), unasked, answered);
}

function itemLine(x, now) {
  const age = Number.isFinite(x.atMs) ? 'waiting ' + ageWords(now - x.atMs) : 'date unknown';
  if (x.kind === 'question') {
    const words = plain(x.words, WORDS_CAP);
    return '- ' + age + ': your needs_you report' + (words ? ', "' + words + '"' : '') + ' (' + (x.held ? 'held until they are back; ' : '') + 'a later report of yours, or a restart, ends it)';
  }
  if (x.kind === 'hold' || x.kind === 'answered' || x.kind === 'unasked') {
    const why = plain(x.because, WORDS_CAP);
    // The command only for an id both CLIs accept typed back whole, as agentnudge's: a plain token of at most 80
    // characters that is not only dots. A cut or refused id would give a command that does not work.
    const id = typeof x.projectId === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(x.projectId) && /[^.]/.test(x.projectId) ? x.projectId : null;
    const what = 'task ' + x.number + ' of ' + (id || plain(x.projectId, 80)) + ', on hold for them: "' + plain(x.title, TITLE_CAP) + '"'
      + (why ? ', because "' + why + '"' : '') + (id ? ' (kosmos task show ' + id + ' ' + x.number + ')' : '');
    if (x.kind === 'answered') return '- answered ' + ageWords(now - x.answeredMs) + ' ago: ' + what;
    // "up to": markedSince can date from an earlier hold when a hold-cleared record failed to write, never later.
    // kosmos#11859: never asked, and told marks the hold (a repeating task's told records its reading instead).
    if (x.kind === 'unasked') return '- marked ' + (Number.isFinite(x.markedMs) ? 'up to ' + ageWords(now - x.markedMs) + ' ago' : 'at a time not recorded') + ': ' + what
      + (id && x.repeats !== true ? '; if you already asked them directly without naming it: kosmos task told ' + id + ' ' + x.number : '');
    // Asked again after their answer: dated from the latest ask, which can be later than the wait began, so "at least".
    return '- ' + (x.askedAgain === true && Number.isFinite(x.atMs) ? 'waiting at least ' + ageWords(now - x.atMs) : age) + ': ' + what;
  }
  return '- ' + age + ': ' + x.count + ' direct message' + (x.count === 1 ? '' : 's') + (x.theyWrote === false ? ' you sent them, with no message from them in what Kosmos keeps of the conversation' : ' you sent them since they last wrote')
    + ' (kosmos inbox shows them; Kosmos cannot tell which are questions)';
}

/* What was read, so a part that was not is said, never read as none (opts, each defaulting to read):
   questionRead false: its self-report could not be read; messagesRead false: its conversation with the person could not
   be read; tasks: 'read', 'notoken' (no agent token of the caller's own, so they were not looked at) or 'unreadable'
   (its own token, but the projects could not be read just now). */
function text(items, now = Date.now(), opts = {}) {
  const list = Array.isArray(items) ? items : [];
  const o = opts && typeof opts === 'object' ? opts : {};
  const questionRead = o.questionRead !== false;
  const messagesRead = o.messagesRead !== false;
  const tasks = o.tasks === 'notoken' || o.tasks === 'unreadable' ? o.tasks : 'read';
  const notes = [];
  if (!questionRead) notes.push('Your own reports could not be read just now, so a needs_you question of yours may be missing.');
  if (!messagesRead) notes.push('Your conversation with them could not be read just now, so messages of yours may be missing.');
  if (tasks === 'notoken') notes.push('Tasks you hold on hold for them are listed only when you run this with your own agent token, so none were looked at.');
  if (tasks === 'unreadable') notes.push('Your projects could not be read just now, so tasks you hold on hold for them may be missing.');
  const tail = notes.length ? notes.join('\n') + '\n' : '';
  const waiting = list.filter((x) => x.kind !== 'answered' && x.kind !== 'unasked');
  const unasked = list.filter((x) => x.kind === 'unasked');
  const answered = list.filter((x) => x.kind === 'answered');
  // Not told: the wait on them has not begun as far as Kosmos can see, so no waiting age is claimed.
  const ask = unasked.length
    ? 'On hold for them, but Kosmos has not seen you ask them (ask in the task, or name the task number when you ask):\n'
      + unasked.map((x) => itemLine(x, now)).join('\n') + '\n'
    : '';
  const done = ask + (answered.length
    ? 'They answered these after you last asked, and they are still on hold (if an answer settles one, take it off hold):\n'
      + answered.map((x) => itemLine(x, now)).join('\n') + '\n'
    : '');
  if (waiting.length) return 'Waiting on your person, oldest first (' + waiting.length + '):\n' + waiting.map((x) => itemLine(x, now)).join('\n') + '\n' + done + tail;
  // Nothing waiting: say none only of what was read.
  const none = [];
  if (questionRead) none.push('no needs_you report of yours stands');
  if (tasks === 'read') none.push('no open task of yours on hold for them is waiting on them');
  if (messagesRead) none.push('no direct message of yours is waiting on an answer');
  if (!notes.length) return 'Nothing of yours is waiting on your person: ' + none.join(', ').replace(/, (?=[^,]*$)/, ', and ') + '.\n' + done;
  return (none.length ? 'Nothing found of what could be read: ' + none.join('; ') + '.\n' : 'Nothing could be read.\n') + done + tail;
}

module.exports = { collect, text, standingQuestion, markedSince, heldForPerson, sentSinceTheyWrote, ageWords };
