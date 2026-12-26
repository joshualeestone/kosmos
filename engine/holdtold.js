'use strict';
/**
 * kosmos#8259: a hold that waits on the person (`kosmos task hold <p> <n> --for-you`, kosmos#7788) said when it was SET,
 * never whether the person was TOLD. An agent that set it and never asked looked the same as one that asked clearly and
 * waited half a day, and when the person answered nothing prompted the agent to take the hold off, so it was walked past.
 *
 * Told: each time, after the for-you mark went on, that a holder of an open part writes about the task where the person
 * reads it. The FIRST tell is `onHoldToldAt` (ISO), the age of the ask; the latest is `onHoldLastToldAt`, with
 * `onHoldToldVia` ('task', 'room' or 'reply', where it last asked) and, when that message has one, `onHoldToldId`.
 * kosmos#8389: `onHoldToldCount` is how many tells, and `onHoldToldIds` the last few counted message ids, so the same
 * message again is not a new ask. Only a room post carries an id (it keeps it across a retried send); a reply or a task
 * message is a new row each time, so it has none to repeat (markTold's own mark is keyed by its message's time instead). About the task means:
 *   - in the task's own conversation (`kosmos task message <p> <n>`): always;
 *   - in the project's room (`kosmos post`): the post names the task (#12, or task 12);
 *   - to the person directly (`kosmos reply`): the reply says "task 12" (a bare #12 there is more often a card number),
 *     and exactly one of that agent's for-you holds, across its projects, has that number (two would be a guess, so
 *     neither is marked);
 *   - kosmos#11853: or the holder marks it itself (`kosmos task told <p> <n>`, markTold): its first direct message since
 *     the question (or the last tell) is the tell, whatever its words.
 *
 * Answered: the person writes in that task's conversation, or (once the task was told there) to the holder directly, or in
 * the room naming the task. The line the holder is typed gets one more sentence (clauseFor): the task is on hold waiting
 * on the person, so if this answers it, take it off hold, else say what it still needs; and the task records
 * `onHoldAnsweredAt` (markAnswered): in the task's conversation whenever the person writes there (it is in the task's
 * record whoever was reached), directly once the line was placed, in the room once every holder it reached was typed it.
 * Directly and in the room that is once per tell: an answer
 * counts while none is newer than the latest tell, so an agent asking again (as the clause tells it to) is prompted again
 * by the next answer. The clause never rides a message kept to be typed later: by then the hold may be gone.
 *
 * All seven fields belong to the for-you hold (kosmos#8389 added `onHoldToldCount` and `onHoldToldIds`): they go when
 * the hold or its mark goes, a new for-you hold is set, or its reason changes (a new question) (tasks.HOLD_TOLD_FIELDS, dropped wherever onHoldForPerson is). Every note is
 * best-effort: a failure to record never breaks the message that triggered it, which is the operation the caller is doing.
 */

const VIAS = new Set(['task', 'room', 'reply']);
const CLAUSE_SHOWN = 3;   // holds a clause names; the rest are counted

/* The task numbers a text names: "#12" or "task 12" (also "task #12"), never the digits inside a longer number or
   word ("#123" is not #12, "v12" names nothing). `wordOnly` takes only "task 12": a direct message between the person
   and an agent cites card and PR numbers as #N, so a bare #N there would mark the wrong hold. */
function namedNumbers(text, wordOnly = false) {
  const out = new Set();
  const s = typeof text === 'string' ? text : '';
  const re = wordOnly ? /(?:^|[^\w#&])task\s+#?(\d{1,7})(?!\d)/gi : /(?:^|[^\w#&])(?:#|task\s+#?)(\d{1,7})(?!\d)/gi;
  let m;
  while ((m = re.exec(s)) !== null) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n > 0) out.add(n);
  }
  return out;
}

function isForYou(t) {
  const tasks = require('./tasks');
  return Boolean(t) && typeof t.number === 'number' && tasks.isOnHold(t) && t.onHoldForPerson === true && !tasks.progressOf(t).closed;
}

/* A hold whose question can be shown to the person: for them, and not their own (the person's own hold asks them
   nothing). One rule for markShown and for the board's list, which sends null (not shown yet) only for these. */
function waitsOnPerson(t) {
  return isForYou(t) && t.onHoldByPerson !== true;
}

function holdsPart(t, who) {
  return require('./tasks').partsOf(t).some((x) => x && x.who === who && !x.closedAt);
}

/* Every open for-you hold `who` holds a part of: [{ p, t }], in project order. */
function forYouHoldsOf(projectList, who) {
  const out = [];
  for (const p of Array.isArray(projectList) ? projectList : []) {
    if (!p || p.archived === true) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) if (isForYou(t) && holdsPart(t, who)) out.push({ p, t });
  }
  return out;
}

/* Write `fields` (an object, or a function of the stored task giving the whole new task) onto task `n` of project
   `projectId` when `ok(t)` still holds inside the write (the task may have moved since it was read). Returns the task as
   written, or null. */
function stamp(projectId, n, ok, fields) {
  const projects = require('./projects');
  let wrote = null;
  projects.mutate(projectId, (p) => {
    const tasks = p && Array.isArray(p.tasks) ? p.tasks : [];
    const t = tasks.find((x) => x && x.number === n);
    if (!t || !ok(t)) return p;
    wrote = typeof fields === 'function' ? fields(t) : { ...t, ...fields };
    return { ...p, tasks: tasks.map((x) => (x === t ? wrote : x)) };
  });
  return wrote;
}

/* Which tasks a message from agent `who` tells the person about. `projectList` as projects.readAll() gives it. */
function toldTargets(projectList, who, { via, projectId, task, text, marked }) {
  const mine = forYouHoldsOf(projectList, who);
  if (via === 'task') return mine.filter((x) => x.p.id === projectId && x.t.number === Number(task));
  // kosmos#11853: the agent named the task itself (markTold), so the message's words are not read for a number.
  if (marked === true) return mine.filter((x) => x.p.id === projectId && x.t.number === Number(task));
  const named = namedNumbers(text, via === 'reply');
  if (!named.size) return [];
  if (via === 'room') return mine.filter((x) => x.p.id === projectId && named.has(x.t.number));
  // 'reply': no project, so a number counts only when exactly one of this agent's for-you holds has it.
  const out = [];
  for (const n of named) {
    const hits = mine.filter((x) => x.t.number === n);
    if (hits.length === 1) out.push(hits[0]);
  }
  return out;
}

/**
 * An agent wrote where the person reads. Marks each for-you hold it holds that the message is about: the first tell sets
 * onHoldToldAt, every tell moves onHoldLastToldAt and onHoldToldVia/Id and adds one to onHoldToldCount (kosmos#8389). `msg`: { via: 'task' | 'room' | 'reply',
 * projectId (task, room), task (task), text, id?, at? }. Returns [{ projectId, n, first }] for the holds it marked.
 * Never throws.
 */
function noteTold(who, msg, o = {}) {
  try {
    if (typeof who !== 'string' || !who || !msg || !VIAS.has(msg.via)) return [];
    const projects = require('./projects');
    const list = Array.isArray(o.projects) ? o.projects : projects.readAll();
    const at = new Date(Number.isFinite(msg.at) ? msg.at : typeof msg.at === 'string' && Number.isFinite(Date.parse(msg.at)) ? Date.parse(msg.at) : Date.now()).toISOString();
    const id = typeof msg.id === 'string' && msg.id ? msg.id.slice(0, 120) : null;
    const out = [];
    for (const { p, t } of toldTargets(list, who, msg)) {
      let first = false;
      /* Review 4: the same message again (a retried send carrying an id already counted, even with other asks between)
         is not a new ask, so it moves nothing: not the count, not the latest tell (which would reopen an answer). */
      const seen = (x) => Boolean(id) && Array.isArray(x.onHoldToldIds) && x.onHoldToldIds.includes(id);
      const wrote = stamp(p.id, t.number, (x) => isForYou(x) && holdsPart(x, who) && !seen(x), (x) => {
        first = !x.onHoldToldAt;
        /* Round 2: a reply drained from the outbox carries its original send time, which can be older than a tell already
           recorded; the latest tell never moves back before an earlier one, so such a reply counts as a tell now. A first
           tell keeps its own time, even one from before the hold (the outbox holds only replies written while Kosmos was
           closed, and the person sees the reply at that time in the thread). */
        const floor = Math.max(Date.parse(x.onHoldLastToldAt) || 0, Date.parse(x.onHoldToldAt) || 0);
        const when = Date.parse(at) < floor ? new Date(Math.max(floor, Date.now())).toISOString() : at;
        const next = { ...x, onHoldLastToldAt: when, onHoldToldVia: msg.via };
        if (first) next.onHoldToldAt = when;
        /* kosmos#8389: how many times it was put to them. Counted from the first tell; a hold told before this was recorded
           has no count, so none is shown rather than a guessed one. */
        if (first) next.onHoldToldCount = 1;
        else if (Number.isInteger(x.onHoldToldCount) && x.onHoldToldCount > 0) next.onHoldToldCount = x.onHoldToldCount + 1;
        // The last few counted ids, kept with the count only (a hold with no count has nothing for them to protect).
        if (id && Number.isInteger(next.onHoldToldCount)) next.onHoldToldIds = [...(Array.isArray(x.onHoldToldIds) ? x.onHoldToldIds : []), id].slice(-20);
        if (id) next.onHoldToldId = id; else delete next.onHoldToldId;
        return next;
      });
      if (!wrote) continue;
      // The history records the first ask only: every message in the task's conversation is a tell, and is there already.
      if (first) { try { require('./taskchat').record(p.id, t.number, { kind: 'hold-told', who, via: msg.via }); } catch { /* the mark stands */ } }
      out.push({ projectId: p.id, n: t.number, first });
    }
    return out;
  } catch {
    return [];
  }
}

/* kosmos#11853: how long before the question was put a direct message may be and still be its tell (an agent often
   asks, then sets the hold, in the same turn). */
const MARK_TOLD_BEFORE_MS = 10 * 60 * 1000;

/**
 * kosmos#11853: `kosmos task told <project> <n>`. The agent told the person about for-you hold `n` in a direct message
 * that did not say "task N", so noteTold could not see it. Marks the hold told by that agent's first message to the
 * person since the question was put or the hold was last marked told, as a reply tell, and only when that message is no older than ten minutes before the question now standing was put (the hold's mark, or a
 * later new reason: tasks.setOnHold's onHoldAskedSince).
 * Returns { ok: true, at, first, said?, already?, answered?, wrote? } or { ok: false, status, because }; said is the message's first words. `o.projects`, `o.events`, `o.messages` replace the
 * reads (tests).
 */
function markTold(who, projectId, n, o = {}) {
  const num = Number(n);
  if (typeof who !== 'string' || !who) return { ok: false, status: 400, because: 'only an agent marks its own hold as told' };
  let list;
  try { list = Array.isArray(o.projects) ? o.projects : require('./projects').readAll(); }
  catch { return { ok: false, status: 500, because: 'we could not read the projects on this computer' }; }
  const p = (list || []).find((x) => x && x.id === projectId);
  if (!p) return { ok: false, status: 404, because: 'there is no project by that name' };
  if (p.archived === true) return { ok: false, status: 409, because: 'that project is archived' };
  const t = (Array.isArray(p.tasks) ? p.tasks : []).find((x) => x && x.number === num);
  if (!t) return { ok: false, status: 404, because: 'there is no task by that number' };
  if (!isForYou(t)) return { ok: false, status: 409, because: 'this task is not on hold waiting on your person' };
  if (!holdsPart(t, who)) return { ok: false, status: 403, because: 'you hold no open part of this task' };
  let events;
  try { events = Array.isArray(o.events) ? o.events : require('./taskchat').read(projectId, num); } catch { events = []; }
  const markedMs = require('./askwait').markedSince(events);
  const askedMs = Date.parse(t.onHoldAskedSince);
  const since = Number.isFinite(askedMs) ? Math.max(askedMs, markedMs === null ? askedMs : markedMs) : markedMs;
  if (since === null) return { ok: false, status: 409, because: 'Kosmos has no record of when this task was put on hold for your person' };
  let messages;
  try {
    const chat = require('./chat');
    messages = Array.isArray(o.messages) ? o.messages : chat.readThread(chat.DIRECT, who).messages;
  } catch { return { ok: false, status: 500, because: 'we could not read your conversation with your person' }; }
  const mine = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.from === who && m.kosmos !== true && Number.isFinite(Date.parse(m.at)));
  /* Never told: the latest message at or before the question was put (ask, then hold) within the look-back, else the
     first one after it (hold, then ask). After a tell: the first message since it, and any newer message is taken as
     asking again (it reopens an answer), which is why the help says to mark again only after asking again. With none
     since the last tell, it is already told and nothing changes. */
  const toldMs = Math.max(Date.parse(t.onHoldLastToldAt) || 0, Date.parse(t.onHoldToldAt) || 0);
  const earliest = (xs) => xs.reduce((a, m) => (!a || Date.parse(m.at) < Date.parse(a.at) ? m : a), null);
  const before = mine.filter((m) => Date.parse(m.at) >= since - MARK_TOLD_BEFORE_MS && Date.parse(m.at) <= since);
  const ask = toldMs > 0 ? earliest(mine.filter((m) => Date.parse(m.at) > toldMs))
    : before.reduce((a, m) => (!a || Date.parse(m.at) > Date.parse(a.at) ? m : a), null) || earliest(mine.filter((m) => Date.parse(m.at) > since));
  if (!ask && toldMs > 0) return { ok: true, at: new Date(toldMs).toISOString(), first: false, already: true };
  if (!ask) {
    return { ok: false, status: 409, because: 'you have sent your person no message since this question was put to them on hold, so tell them first (kosmos reply)' };
  }
  const at = new Date(Date.parse(ask.at)).toISOString();
  // The message's time is its id: running this again for the same message is not a second ask (noteTold's seen ids).
  const marked = noteTold(who, { via: 'reply', marked: true, projectId, task: num, at, id: 'reply@' + at }, { projects: list });
  if (!marked.length) {
    const now = (Array.isArray(o.projects) ? o.projects : require('./projects').readAll()).find((x) => x && x.id === projectId);
    const again = now && (now.tasks || []).find((x) => x && x.number === num);
    if (again && Array.isArray(again.onHoldToldIds) && again.onHoldToldIds.includes('reply@' + at)) return { ok: true, at, first: false, already: true };
    return { ok: false, status: 500, because: 'we could not mark this task as told just now' };
  }
  /* The person may have written after the ask and before this mark; nothing recorded it then (an answer by direct message
     counts only once the hold was told there). Only a line newer than every message of the agent's is recorded as the
     answer: one between the ask and a later message of the agent's may answer that later message instead, and recording
     it would hide the question. Either way the agent is told they wrote (wrote), so it reads them and decides. */
  const theirs = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && !m.from && m.kosmos !== true && m.automatic !== true && !(typeof m.wire === 'string' && m.wire)
      && m.delivery && m.delivery.state === require('./chat').DELIVERY.PLACED && Date.parse(m.at) > Math.max(Date.parse(at), since));
  // Told they wrote: any delivered line after the ask, even one before the hold was put (it may answer the ask).
  const wrote = (Array.isArray(messages) ? messages : []).some((m) => m && !m.from && m.kosmos !== true && m.automatic !== true
    && !(typeof m.wire === 'string' && m.wire) && m.delivery && m.delivery.state === require('./chat').DELIVERY.PLACED
    && Date.parse(m.at) > Date.parse(at));
  const newestMine = mine.reduce((a, m) => Math.max(a, Date.parse(m.at)), 0);
  const answer = theirs.filter((m) => Date.parse(m.at) > newestMine).reduce((a, m) => (!a || Date.parse(m.at) >= Date.parse(a.at) ? m : a), null);
  if (answer) markAnswered([{ projectId, n: num, holders: [who] }], Date.parse(answer.at));
  const words = Array.from(String(ask.text || '').replace(/\s+/g, ' ').trim());   // by character, never half an emoji
  const said = words.length > 60 ? words.slice(0, 57).join('') + '...' : words.join('');
  return { ok: true, at, first: marked[0].first === true, ...(said ? { said } : {}), ...(answer ? { answered: true } : {}),
    ...(wrote ? { wrote: true } : {}) };
}

/* Whether an answer would be new: none recorded, or the agent asked again after the last one (onHoldLastToldAt; a hold
   told before that field existed has only onHoldToldAt). */
function answeredOpen(t) {
  const answered = Date.parse(t && t.onHoldAnsweredAt);
  if (!Number.isFinite(answered)) return true;
  const told = Date.parse(t.onHoldLastToldAt || t.onHoldToldAt);
  return Number.isFinite(told) && told > answered;
}

/* Which for-you holds a message from the person answers, with the holders it is typed to. */
function answeredTargets(projectList, { via, projectId, task, text, to }) {
  const out = [];
  if (via === 'task') {
    const p = (projectList || []).find((x) => x && x.id === projectId);
    const t = p && (p.tasks || []).find((x) => x && x.number === Number(task));
    if (p && isForYou(t)) out.push({ p, t, named: true });
    return out;
  }
  const named = namedNumbers(text, via === 'reply');
  if (via === 'room') {
    const p = (projectList || []).find((x) => x && x.id === projectId);
    for (const t of p && Array.isArray(p.tasks) ? p.tasks : []) {
      if (isForYou(t) && (named.has(t.number) || t.onHoldToldVia === 'room')) out.push({ p, t, named: named.has(t.number) });
    }
    return out;
  }
  // 'reply': the person writing to one agent directly answers that agent's holds it told there, or one it names.
  if (typeof to !== 'string' || !to) return out;
  for (const x of forYouHoldsOf(projectList, to)) {
    if (x.t.onHoldToldVia === 'reply' || named.has(x.t.number)) out.push({ ...x, named: named.has(x.t.number) });
  }
  return out;
}

/**
 * The person wrote. Returns the for-you holds it answers as [{ projectId, project, n, holders }], so the caller can add
 * clauseFor to the line it types each holder, and then mark them (markAnswered) once the line went. In the task's own
 * conversation every message of the person's answers (it is the item itself), and so does any message that names the task
 * (round 3: the person saying "#12: yes" is answering #12 whatever came before). Otherwise, directly or in the room, only
 * the first message after the latest tell does (answeredOpen), as the standing-question note of #5943 is said once per
 * ask: a person chatting about other things is not asked again and again, and an agent that asks again is. In the room, only holders
 * the post reaches (`to`, when given). `msg`: { via, projectId, task, text, to? }. Never throws.
 */
function noteAnswered(msg, o = {}) {
  try {
    if (!msg || !VIAS.has(msg.via)) return [];
    const projects = require('./projects');
    const tasks = require('./tasks');
    const list = Array.isArray(o.projects) ? o.projects : projects.readAll();
    const reach = Array.isArray(msg.to) ? new Set(msg.to) : null;
    const out = [];
    for (const { p, t, named } of answeredTargets(list, msg)) {
      if (!named && !answeredOpen(t)) continue;
      let holders = [...new Set(tasks.partsOf(t).filter((x) => x && x.who && !x.closedAt).map((x) => x.who))];
      if (msg.via === 'reply') holders = holders.filter((h) => h === msg.to);
      if (msg.via === 'room' && reach) holders = holders.filter((h) => reach.has(h));
      if (!holders.length) continue;
      out.push({ projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, holders });
    }
    return out;
  } catch {
    return [];
  }
}

/* Record `onHoldAnsweredAt` on each hold noteAnswered returned, once the person's message was typed. `reached`, when
   given, says which holders it was typed to: a hold is marked only when EVERY holder noteAnswered named was reached (round
   2: with two holders, one held back, marking it would leave that one never prompted); until then its answer stays open
   and the next message carries the clause again, to whoever it reaches. Never throws. */
function markAnswered(answered, at = Date.now(), reached) {
  const iso = new Date(Number.isFinite(at) ? at : Date.parse(at) || Date.now()).toISOString();
  const got = typeof reached === 'function' ? reached : () => true;
  for (const x of Array.isArray(answered) ? answered : []) {
    if (!x || !Array.isArray(x.holders) || !x.holders.length || !x.holders.every(got)) continue;
    try { stamp(x.projectId, x.n, isForYou, { onHoldAnsweredAt: iso }); } catch { /* the message stands */ }
  }
}

/* kosmos#11611: record the FIRST time the person's page showed a for-you hold's question (`onHoldShownAt`, ISO), so its
   holder can tell "not shown to them yet" from "shown, not answered". Shown, never read: the page says only that the
   question was drawn on a visible tab (web/index.html, holdShownSweep). Set once: a later showing changes nothing, and the
   mark goes with the hold's other marks (tasks.HOLD_TOLD_FIELDS), so a new question starts unshown.
   `question` is the question the page drew (its onHoldBecause then, '' for none): it must still be the hold's question,
   or the page showed an earlier one and nothing is recorded. Returns { shownAt, recorded } (recorded false: it was
   already shown, at shownAt), { changed: true } when the question is no longer the one drawn, or null when the task is
   not on a for-you hold. A failure to read or write throws: the caller (the route) says so.
   It reads before it writes: projects.mutate rewrites the registry and moves the project's updatedAt even when nothing
   changes, and the page may ask again for a question already shown (another tab, a reload). */
function markShown(projectId, n, question, at = Date.now()) {
  const iso = new Date(Number.isFinite(at) ? at : Date.parse(at) || Date.now()).toISOString();
  const shownOf = (x) => (x && typeof x.onHoldShownAt === 'string' && x.onHoldShownAt ? x.onHoldShownAt : null);
  const p0 = (require('./projects').readAll() || []).find((x) => x && x.id === projectId);
  const t0 = p0 && Array.isArray(p0.tasks) ? p0.tasks.find((x) => x && x.number === Number(n)) : null;
  const asked = (x) => (typeof x.onHoldBecause === 'string' ? x.onHoldBecause : '') === String(question);
  if (!waitsOnPerson(t0)) return null;
  if (!asked(t0)) return { changed: true };
  if (shownOf(t0)) return { shownAt: shownOf(t0), recorded: false };
  let before = null;
  let moved = false;
  const wrote = stamp(projectId, Number(n), (x) => {
    before = null;
    moved = false;
    if (!waitsOnPerson(x)) return false;
    if (!asked(x)) { moved = true; return false; }
    if (typeof x.onHoldShownAt === 'string' && x.onHoldShownAt) { before = x.onHoldShownAt; return false; }
    return true;
  }, { onHoldShownAt: iso });
  if (wrote) return { shownAt: iso, recorded: true };
  if (moved) return { changed: true };
  return before ? { shownAt: before, recorded: false } : null;
}

/* The sentence added to the line typed into `who` for the holds `answered` names (noteAnswered's answer), or ''. */
function clauseFor(answered, who) {
  const mine = (Array.isArray(answered) ? answered : []).filter((x) => x && Array.isArray(x.holders) && x.holders.includes(who));
  if (!mine.length) return '';
  const idOf = (x) => (typeof x.projectId === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(x.projectId) && /[^.]/.test(x.projectId) ? x.projectId : '<project-id>');
  const plain = (s) => require('./agentnudge').plainWords(String(s == null ? '' : s).replace(/[\u202a-\u202e\u2066-\u2069]/g, ' '), 80);   // and the bidi marks a pane refuses (chat DM_PANE_UNSAFE)
  const one = (x) => 'task #' + x.n + ' in ' + plain(x.project);
  const off = (x) => 'kosmos task unhold ' + idOf(x) + ' ' + x.n;
  if (mine.length === 1) {
    const x = mine[0];
    return ' [kosmos] you have ' + one(x) + ' on hold waiting on this person. If this message answers it, act on the answer and take it off hold: '
      + off(x) + '. If it does not, tell them what you still need, and say task ' + x.n + ' when you do.';
  }
  /* Round 2: typed after the length checks (a DM's or room post's trailer), so bounded: SHOWN holds by name, the rest
     counted and pointed at the list. */
  const shown = mine.slice(0, CLAUSE_SHOWN);
  const more = mine.length - shown.length;
  return ' [kosmos] you have ' + shown.map(one).join(', ') + (more ? ' and ' + more + ' more' : '') + ' on hold waiting on this person. For each this message answers, act on the answer and take it off hold ('
    + shown.map(off).join(', ') + (more ? '; the rest: kosmos task list' : '') + '). For the rest, tell them what you still need, naming the task.';
}

module.exports = { CLAUSE_SHOWN, answeredOpen, namedNumbers, forYouHoldsOf, toldTargets, noteTold, markTold, MARK_TOLD_BEFORE_MS, answeredTargets, noteAnswered, markAnswered, markShown, waitsOnPerson, clauseFor };
