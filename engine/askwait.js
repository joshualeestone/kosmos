'use strict';
/* kosmos#11009 (feedback 12-13: an agent had to keep its own notes to know how long a question to its person had
   waited): `kosmos asks`, the agent's own open questions to its person, oldest first, each with how long it has waited.
   A list the agent pulls when it wants it, never pushed: its items rarely change, so pushing it would spend a turn
   re-listing the same waits (the turn cost #10642's digest removes).

   Three kinds, each from the record Kosmos already keeps, and each dated only from that record:
   - its standing needs_you report: awaydigest.lastWaitRow's rule (automatic reports neither make a wait nor end one;
     any other report of its own, or a person's clear, ends it), dated from the first of the trailing run of the same
     question (selfreport's askedAt rule, #5943), so asking the same question again does not reset its age. Not limited
     to awaydigest's 7-day window: an old question is the one this exists to show. A blocked report is not listed: it
     waits on whoever it names, not necessarily the person;
   - each open task it holds an open part of, on hold for the person (`kosmos task hold ... --for-you`): dated from the
     task's own history, the first hold-set event that marked it for the person since the mark or the hold last came off
     (tasks.setOnHold records forPerson, forPersonCleared and hold-cleared). No such event: the date is unknown;
   - the direct messages it sent the person after the person last wrote: a count and the oldest one's age. Kosmos cannot
     tell which of them are questions, so they are called messages, never questions (the mirror of `kosmos inbox
     --unanswered`, server.js unansweredOf, which counts the other way).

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

/* The agent's standing needs_you report from its history (selfreport.history with fields), or null: { atMs, words }. */
function standingQuestion(history) {
  const rows = Array.isArray(history) ? history : [];
  let i = rows.length - 1;
  for (; i >= 0; i -= 1) {
    const r = rows[i];
    if (!r || !Number.isFinite(r.at) || r.by === 'auto') continue;
    break;
  }
  if (i < 0) return null;
  const last = rows[i];
  if (last.by !== 'agent' || last.state !== 'needs_you') return null;
  const words = typeof last.because === 'string' ? last.because : '';
  let first = last;
  for (let j = i - 1; j >= 0; j -= 1) {
    const r = rows[j];
    if (!r || !Number.isFinite(r.at) || r.by === 'auto') continue;
    if (r.by !== 'agent' || r.state !== 'needs_you' || (typeof r.because === 'string' ? r.because : '') !== words) break;
    first = r;
  }
  return { atMs: first.at, words };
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
   atMs }]. `projects` as projects.readAll() gives them, `isMine(holderName)` says whether a part's holder is this agent. */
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
      out.push({ projectId: p.id, number: t.number, title: t.sentence || t.title || '', because: t.onHoldBecause || '', atMs: markedSince(events) });
    }
  }
  return out;
}

/* The direct messages the agent sent after the person last wrote: { count, oldestMs }. Rows as the inbox reads them
   (Kosmos's own notices already left out); the person's rows are unansweredOf's (no `from`, no `wire`, not automatic). */
function sentSinceTheyWrote(messages, me) {
  const rows = Array.isArray(messages) ? messages : [];
  const timeOf = (m) => (m && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)) ? Date.parse(m.at) : null);
  let lastThem = null;
  for (const m of rows) {
    if (!m || (typeof m.from === 'string' && m.from) || (typeof m.wire === 'string' && m.wire) || m.automatic === true) continue;
    const t = timeOf(m);
    if (t !== null && (lastThem === null || t > lastThem)) lastThem = t;
  }
  let count = 0;
  let oldestMs = null;
  for (const m of rows) {
    if (!m || m.from !== me) continue;
    const t = timeOf(m);
    if (t === null || (lastThem !== null && t <= lastThem)) continue;
    count += 1;
    if (oldestMs === null || t < oldestMs) oldestMs = t;
  }
  return { count, oldestMs };
}

/* All three as one list, oldest first, undated last: [{ kind: 'question'|'hold'|'messages', atMs, ... }]. */
function collect({ history, projects, isMine, read, messages, me }) {
  const items = [];
  const q = standingQuestion(history);
  if (q) items.push({ kind: 'question', atMs: q.atMs, words: q.words });
  for (const h of heldForPerson(projects, isMine, read)) items.push({ kind: 'hold', ...h });
  const m = sentSinceTheyWrote(messages, me);
  if (m.count > 0) items.push({ kind: 'messages', atMs: m.oldestMs, count: m.count });
  const dated = (x) => Number.isFinite(x.atMs);
  return items.filter(dated).sort((a, b) => a.atMs - b.atMs).concat(items.filter((x) => !dated(x)));
}

function itemLine(x, now) {
  const age = Number.isFinite(x.atMs) ? 'waiting ' + ageWords(now - x.atMs) : 'date unknown';
  if (x.kind === 'question') {
    return '- ' + age + ': your needs_you report, "' + plain(x.words, WORDS_CAP) + '" (a later report of your own ends it)';
  }
  if (x.kind === 'hold') {
    const why = plain(x.because, WORDS_CAP);
    return '- ' + age + ': task ' + x.number + ' of ' + plain(x.projectId, 80) + ', on hold for them: "' + plain(x.title, TITLE_CAP) + '"'
      + (why ? ', because "' + why + '"' : '') + ' (kosmos task show ' + plain(x.projectId, 80) + ' ' + x.number + ')';
  }
  return '- ' + age + ': ' + x.count + ' direct message' + (x.count === 1 ? '' : 's') + ' you sent them since they last wrote'
    + ' (kosmos inbox shows them; Kosmos cannot tell which are questions)';
}

/* opts.tasksRead false: the tasks were not looked at (no agent token of the caller's own), which is said, never read as none. */
function text(items, now = Date.now(), opts = {}) {
  const list = Array.isArray(items) ? items : [];
  const tasksRead = !(opts && opts.tasksRead === false);
  const noTasks = tasksRead ? '' : 'Tasks you hold on hold for them are listed only when you run this with your own agent token, so none were looked at.\n';
  if (!list.length) {
    return (tasksRead
      ? 'Nothing of yours is waiting on your person: no needs_you report of yours stands, you hold no open task on hold for them, '
        + 'and they have written since your last direct message to them.\n'
      : 'No needs_you report of yours stands, and they have written since your last direct message to them.\n') + noTasks;
  }
  return 'Waiting on your person, oldest first (' + list.length + '):\n' + list.map((x) => itemLine(x, now)).join('\n') + '\n' + noTasks;
}

module.exports = { collect, text, standingQuestion, markedSince, heldForPerson, sentSinceTheyWrote, ageWords };
