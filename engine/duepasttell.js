'use strict';
/**
 * kosmos#9436 item 2 slice 2: an open task whose due date has passed is told to its holder, ONCE per date.
 *
 * Why: feedback 2026-11-29. An agent held a task, waiting on the person, scoped to a date window that closed that day,
 * and nothing told it: the board went on showing a live held item. Slice 1 makes the passed date visible wherever the
 * task is read (the Tasks row, the task page, `kosmos task show`, `--all` rows); this tells the holder in its session,
 * the way a met hold's condition is told to its owner (engine/holdstale.js).
 *
 * Why this is not an "unprompted line" (holdstale's review 5): the date is on the task because somebody asked for the
 * work by then. Its passing is a fact about the task the holder is asked to act on, once.
 *
 * Which tasks: open (not closed), in a live project (not archived, not paused), with a due date that has passed on this
 * computer's calendar (engine/localstamp.js dayPassed, the rule slice 1 shows). A held task is told too: the reported
 * case was a held one, and a hold stops Kosmos handing work out, not its owner learning a fact about it.
 * Who: the holders of an open part, never one switched off in the project. A task nobody holds is not told to anyone;
 * the person sees the passed date on the page.
 *
 * Once: the task stores the date it told about (duePassedTold: { date, at, who, reached }). A date moved (a new
 * due date) can be told again once it too has passed; the same date is never told twice, a board restart included.
 * A holder off the project is not spent: it is told once it is back, as a wake is (taskwake.js).
 *
 * The delivery loop is taskwake.sweep's, gate for gate (idle and settled, one line per agent per minute, the Agent
 * Communication limit, a busy or held delivery spends no try, a throw counts as reached). It is copied, as taskwake
 * copies repeatdue and repeatdue copies missedtell, because each loop's tuning belongs to its own case. One difference
 * since: taskwake also tells a card blocked by its agent's own report at its prompt (taskwake.tellableCard); this loop
 * asks for idle only.
 */
const { dayPassed, localStamp } = require('./localstamp');

const MAX_TRIES = 3;
const SETTLED_MS = 50 * 1000;
const SEEN_GAP_MS = 90 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
/* Review 1: only a date that passed in the last RECENT_DAYS days is told. On the first board to run this, old open tasks
   whose dates went by weeks ago would otherwise each send their holder a line, one a minute, about a date long gone,
   and spend Agent Communication's hourly limit the other lines share. An older date is never told: slice 1 still shows
   it as passed wherever the task is read. Three days covers a weekend the board was off. */
const RECENT_DAYS = 3;

/* The oldest date still told: RECENT_DAYS calendar days before today on this computer's calendar (a Date built from
   the local day, so a daylight-saving day does not shift it). */
function oldestTold(now) {
  const d = new Date(now);
  if (!Number.isFinite(d.getTime())) return null;
  const s = localStamp(new Date(d.getFullYear(), d.getMonth(), d.getDate() - RECENT_DAYS, 12).getTime());
  return s ? s.slice(0, 10) : null;
}

function plain(s, max) { return require('./agentnudge').plainWords(s, max); }

/** The tasks whose holder is owed a line now. Pure but for the clock: `projects` as projects.readAll() gives them. */
function owed(projects, now = Date.now()) {
  const tasks = require('./tasks');
  const P = require('./projects');
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!p || p.archived === true || P.isPaused(p)) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || typeof t.number !== 'number' || tasks.progressOf(t).closed) continue;
      if (!dayPassed(t.dueDate, now)) continue;
      const oldest = oldestTold(now);
      if (!oldest || t.dueDate < oldest) continue;
      /* Review 1: not a repeating task. A repeat's runs are told by repeatdue.js, and a repeat the person set up refuses
         an agent's close (server.js), so the line would ask for what the board refuses. */
      if (t.repeat) continue;
      if (t.duePassedTold && t.duePassedTold.date === t.dueDate) continue;
      const open = tasks.partsOf(t).filter((x) => x && !x.closedAt);
      const openHolders = [...new Set(open.map((x) => x.who).filter((who) => typeof who === 'string' && who))];
      /* Review 2 and 3: not a holder whose own work is handed over (marked built: nothing is left for it to do). A built
         mark covers only the agents it names (tasks.builtFor, kosmos#9177), so a holder another agent's mark does not
         cover is still told. Slice 1 still shows the passed date to whoever reviews it. */
      const holders = openHolders.filter((who) => !P.isSwarmOff(p, who) && !tasks.builtFor(t, who));
      if (!holders.length) continue;
      /* Review 3, as holdstale.js's closeText (kosmos#8140): closing is the holder's call only on a task it alone holds
         and the person did not hold. Another agent's open part, an open part nobody holds, open work another agent holds
         under it, or the person's own hold: the line asks the holder to ask the person instead of naming the close. */
      const shared = openHolders.length > 1 || open.some((x) => !x.who)
        || holders.some((who) => require('./holdstale').othersBelow(p, t.number, who));
      const askPerson = shared || (tasks.isOnHold(t) && t.onHoldByPerson === true);
      out.push({
        projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, sentence: t.sentence || '',
        dueDate: t.dueDate, held: tasks.isOnHold(t), forPerson: tasks.isOnHold(t) && t.onHoldForPerson === true,
        ...(askPerson ? { askPerson: true } : {}),
        holders, members: Array.isArray(p.agents) ? p.agents.slice() : [],
      });
    }
  }
  return out;
}

/** The line a holder is sent: the task, the date, and what to do about it. */
function tellText(item) {
  const id = /^[A-Za-z0-9._-]{1,80}$/.test(item.projectId) && /[^.]/.test(item.projectId) ? item.projectId : '<project-id>';
  const state = item.forPerson ? 'on hold, waiting on your person' : item.held ? 'on hold' : 'open';
  return 'Kosmos: your task #' + item.n + ' in ' + plain(item.project, 80) + ', "' + plain(item.sentence, 160) + '", was due '
    + item.dueDate + ', and that date has passed while it is still ' + state + '.'
    + (item.forPerson ? ' Tell your person the date has passed, and ask whether it is still wanted.' : '')
    /* Review 3: the --not-run hint is its own sentence, so the command stays pasteable (holdstale.js, kosmos#8301). */
    + (item.askPerson ? ' If it is no longer wanted, ask your person whether to close it: other work on it, or their hold, makes that their call.'
      : ' If it is no longer wanted, close it: kosmos task close ' + id + ' ' + item.n + '. Add --not-run if it never ran.')
    + ' If it still is, say so with kosmos task message ' + id + ' ' + item.n + ' "<why>"; there is no kosmos command to move the date, your person moves it on the task page.'
    + ' Kosmos tells you this once for this date.';
}

/* Store that the holder was told (or could not be), and record it in the task's history. Only for the date it was
   about: a date moved since is left alone, so the new one is told when it passes. */
function markTold(item, who, outcome, now = Date.now()) {
  const projects = require('./projects');
  const taskchat = require('./taskchat');
  const NONE = Symbol('no write');
  try {
    projects.mutate(item.projectId, (p) => {
      const x = (p.tasks || []).find((t) => t && t.number === item.n);
      if (!x || x.dueDate !== item.dueDate || (x.duePassedTold && x.duePassedTold.date === item.dueDate)) throw NONE;
      return { ...p, tasks: p.tasks.map((t) => (t === x ? { ...x, duePassedTold: { date: item.dueDate, at: new Date(now).toISOString(), who, reached: outcome === 'reached' } } : t)) };
    });
  } catch (err) {
    if (err === NONE) return;
    throw err;
  }
  taskchat.record(item.projectId, item.n, { kind: 'due-passed-told', dueDate: item.dueDate, told: who, reached: outcome === 'reached' });
}

/**
 * One telling pass, taskwake.sweep's delivery loop gate for gate, idle cards only (not taskwake.tellableCard).
 * `o`: { projects, roster, now, allowed, limit, sent, book, idleSeen, idleSince, deliver, DELIVERY, log, mark, items,
 * recentTyped, textOf (engine/repeatendtell.js's line) }. Never throws.
 */
function sweep(o) {
  const results = [];
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const mark = typeof o.mark === 'function' ? o.mark : markTold;
    const textOf = typeof o.textOf === 'function' ? o.textOf : tellText;   // kosmos#9514: engine/repeatendtell.js sends its own line through this loop
    const book = o.book instanceof Map ? o.book : new Map();
    const sent = Array.isArray(o.sent) ? o.sent : [];
    while (sent.length && now - sent[0] >= HOUR_MS) sent.shift();
    const cap = o.limit && o.limit.on === true && Number.isInteger(o.limit.perHour) ? o.limit.perHour : Infinity;
    const cards = new Map((Array.isArray(o.roster) ? o.roster : []).filter((a) => a && a.sessionName).map((a) => [a.sessionName, a]));
    const seen = o.idleSeen instanceof Map ? o.idleSeen : new Map();
    const nudgeable = require('./agentnudge').nudgeableCard;
    for (const [sn, c] of cards) {
      if (!nudgeable(c)) { seen.delete(sn); continue; }
      const e = seen.get(sn);
      seen.set(sn, e && now - e.at <= SEEN_GAP_MS ? { since: e.since, at: now } : { since: now, at: now });
    }
    const items = Array.isArray(o.items) ? o.items : owed(o.projects, now);
    const live = new Set(items.map((x) => x.projectId + '#' + x.n + '@' + x.dueDate));
    for (const k of [...book.keys()]) if (!live.has(k)) book.delete(k);
    const typedTo = new Set();
    const recent = o.recentTyped instanceof Map ? o.recentTyped : new Map();
    const say = (r) => { if (typeof o.log === 'function') { try { o.log(r); } catch { /* never breaks a pass */ } } };
    for (const item of items) {
      try {
        const key = item.projectId + '#' + item.n + '@' + item.dueDate;
        if (book.get(key) === 'told') { results.push({ ...item, act: 'held', because: 'already told; its mark could not be saved' }); continue; }
        const onProject = item.holders.filter((h) => item.members.includes(h));
        // Not spent: a holder put back on the project is still told.
        if (!onProject.length) { results.push({ ...item, act: 'held', because: 'no holder is on the project' }); continue; }
        if (o.allowed !== true) { results.push({ ...item, act: 'held', because: 'Kosmos does not type into agents yet' }); continue; }
        let picked = null;
        let because = 'no holder is running';
        for (const h of onProject) {
          const card = cards.get(h);
          if (!card) continue;
          if (!nudgeable(card)) { because = 'the holder is not idle, or cannot be typed into'; continue; }
          if (typedTo.has(h) || now - (Number(recent.get(h)) || -Infinity) < MINUTE_MS) { because = 'one line to an agent per minute'; continue; }
          let since = null;
          if (typeof o.idleSince === 'function') { try { since = o.idleSince(h); } catch { since = null; } }
          if (!Number.isFinite(since)) { const idle = seen.get(h); since = idle ? idle.since : null; }
          if (!Number.isFinite(since) || now - since < SETTLED_MS) { because = 'the holder has only just gone idle'; continue; }
          picked = h; break;
        }
        if (!picked) { results.push({ ...item, act: 'held', because }); continue; }
        if (sent.length >= cap) { results.push({ ...item, act: 'held', because: 'Agent Communication\'s limit of ' + cap + ' an hour is reached' }); continue; }
        typedTo.add(picked);
        recent.set(picked, now);
        seen.delete(picked);
        let state = null;
        let wait = false;
        try { const r = o.deliver(picked, textOf(item), o.roster); state = r && r.state; wait = Boolean(r && (r.held === true || r.busy === true)); }
        catch { state = (o.DELIVERY && o.DELIVERY.UNCONFIRMED) || 'unconfirmed'; }
        if (wait) { results.push({ ...item, act: 'held', because: 'the holder cannot take a line just now', delivery: state }); continue; }
        const D = o.DELIVERY || {};
        const reached = (D.PLACED != null && state === D.PLACED) || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
        const tries = (Number(book.get(key)) || 0) + 1;
        if (reached) { sent.push(now); book.set(key, 'told'); mark(item, picked, 'reached', now); }
        else if (tries >= MAX_TRIES) { book.set(key, 'told'); mark(item, picked, 'not reached', now); }
        else book.set(key, tries);
        results.push({ ...item, act: 'tell', to: picked, reached, delivery: state, tries });
        say({ holder: picked, task: item.n, project: item.projectId, reached, delivery: state, tries });
      } catch (err) {
        results.push({ ...item, act: 'error', because: String((err && err.message) || err) });
      }
    }
  } catch { /* never throws: a pass is best-effort */ }
  return { results };
}

module.exports = { owed, tellText, markTold, sweep, MAX_TRIES, RECENT_DAYS };
