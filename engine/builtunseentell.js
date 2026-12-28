'use strict';
/**
 * kosmos#11206 item 1: built work the person has not opened for two weeks is told, ONCE, to the agent that built it, and
 * to the agents it waits on for a review.
 *
 * Why: feedback 2026-12-15. An agent's finished work sat marked built for about two months, not seen by the person, and
 * nothing prompted anybody; the agent had twice said "built and waiting" without looking at the date.
 *
 * Which: an open task marked built UNSEEN_DAYS days ago or more, with no record of the person opening it since that mark
 * (engine/taskseen.js: the board's own page; a look anywhere else is not recorded, so the line says "no record"). Not:
 *  - a task on hold, or in a paused or archived project: parked on purpose; or in a test project, whose agents do only
 *    what they are asked (review 1);
 *  - a repeating task: its runs go on, whatever its mark says;
 *  - one waiting on a release: what it waits for is not the person's look;
 *  - one the person marked built: they know of it;
 *  - a subtask of an open task: the person looks at the parent, and its holder carries it;
 *  - for a builder that set one, a timed wake still to come (kosmos#11559): it said the work is in use until that day
 *    (wakeLater).
 * Who: the builder (the last marker; one of the other agents the mark names when that one has left the project or is
 * switched off in it). For a mark that says it waits on a review, also each other agent with an open part the mark does
 * not cover: Kosmos stores no reviewer on a task, and that is who else is on it.
 *
 * One line names every task owed to that agent in that project, so the first board to run this, with months of built
 * work on it, sends each agent one line and not thirty. Once: the task stores the mark it told about and whom
 * (builtUnseenTold: { at: <builtAt>, who: [names] }), a restart included. A new mark can be told about again.
 * The delivery loop is duepasttell.sweep's, with this module's items, words and mark.
 *
 * kosmos#11918 (feedback on 0.8.78): where another agent gathers what the person needs to see into one list, the builder
 * wanted a fourth answer that sends the person nothing: say the mark waits on the person. The line names the wait-only
 * form (`kosmos task built <id> <n> --waiting person`, no note): from the agent whose mark it is, tasks.setBuilt keeps the
 * note and the mark's time and reads it as a change of the wait alone, so the board sends no `ready` notice to the person
 * and tells nobody again (review 1: a mark with a new note is new work, and buzzes the person's phone). Offered only to
 * the agent whose mark it is (a mark from anyone else is a new one), never while the mark waits on a review (replacing
 * that wait would end the review unreviewed, review 1) or already on the person, and worded for that setup alone, so it
 * does not read as a way to park work quietly.
 */
const UNSEEN_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const NAMED_MAX = 5;

function plain(s, max) { return require('./agentnudge').plainWords(s, max); }
/* Review 1: an agent with no tmux pane is marked under its key (store.safeKey, "maravoss") where the project and the parts
   can hold its display spelling ("Mara Voss"), so names are matched exactly first and then by that key, when one member
   alone has it. */
function keyOf(n) { try { return require('./store').safeKey(n); } catch { return null; } }
function memberNamed(members, name) {
  if (typeof name !== 'string' || !name) return null;
  if (members.includes(name)) return name;
  const k = keyOf(name);
  const same = k ? members.filter((m) => keyOf(m) === k) : [];
  return same.length === 1 ? same[0] : null;
}
function pasteId(id) { return /^[A-Za-z0-9._-]{1,80}$/.test(id) && /[^.]/.test(id) ? id : '<project-id>'; }
// A webhook's words are outside text (kosmos#1307): its task is named by number only.
const wordsOf = (t) => (t.addedVia === 'webhook' ? '' : t.sentence || '');

/* kosmos#11559: a timed wake still to come (kosmos task wake --at, #8669) is how this line asks an agent to answer "in use until that day":
   the wake reminds a holder of the task on that day, so this line does not ask before it. A wake on a pull request, branch or file
   names no day, and is not that answer. Only a builder that set one is held back (a reviewer's line asks for a review,
   which a date does not answer). A wake the person set holds nobody's line. */
function wakeLater(t, now) {
  const w = t && t.wake;
  return !!(w && w.kind === 'at' && !t.wakeMet && Number.isFinite(w.at) && w.at > now);
}

/** One item per agent and project owed a line now. `projects` as projects.readAll() gives them. `o`: { told (a Set, the
 * lines sent whose mark could not be saved: toldKey), seenAt (tests) }. */
function owed(projects, now = Date.now(), o = {}) {
  const tasks = require('./tasks');
  const P = require('./projects');
  const seenAt = typeof o.seenAt === 'function' ? o.seenAt : require('./taskseen').seenAt;
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!p || p.archived === true || P.isPaused(p) || P.isTestOnly(p)) continue;
    const members = Array.isArray(p.agents) ? p.agents.slice() : [];
    const here = (name) => { const m = memberNamed(members, name); return m && !P.isSwarmOff(p, m) ? m : null; };
    const parents = new Set((Array.isArray(p.tasks) ? p.tasks : []).map((t) => t && t.parent).filter(Boolean));   // othersBelow builds a tree: only for a task with something under it
    const mine = new Map();   // agent -> its tasks in this project
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || typeof t.number !== 'number' || t.repeat || t.builtByPerson === true || t.builtWaitingOn === 'release') continue;
      const at = typeof t.builtAt === 'string' ? Date.parse(t.builtAt) : NaN;
      if (!Number.isFinite(at) || now - at < UNSEEN_DAYS * DAY_MS) continue;
      if (tasks.progressOf(t).closed || tasks.isOnHold(t)) continue;
      const parent = t.parent ? tasks.byNumber(p, t.parent) : null;
      if (parent && !tasks.progressOf(parent).closed) continue;
      const told = t.builtUnseenTold && t.builtUnseenTold.at === t.builtAt && Array.isArray(t.builtUnseenTold.who) ? t.builtUnseenTold.who : [];
      const builder = [t.builtBy].concat(Array.isArray(t.builtWho) ? t.builtWho : []).map(here).find(Boolean) || null;
      /* kosmos#11671: the reviewer line names whose mark it is only when that is certain: the last marker (builtBy) is
         the builder and no other member has marked it since the mark was set. */
      const markedBy = builder && here(t.builtBy) === builder
        && (Array.isArray(t.builtWho) ? t.builtWho : []).map(here).filter(Boolean).every((n) => n === builder) ? builder : null;
      const open = tasks.partsOf(t).filter((x) => x && !x.closedAt);
      const reviewers = t.builtWaitingOn === 'review'
        ? [...new Set(open.map((x) => here(x.who)).filter(Boolean))].filter((who) => who !== builder && !tasks.builtFor(t, (n) => memberNamed(members, n) === who)) : [];
      const gaveDate = wakeLater(t, now) && t.wake.setBy ? here(t.wake.setBy) : null;   // held back only as the builder (below)
      const owe = (builder && builder !== gaveDate ? [builder] : []).concat(reviewers).filter((who) => !told.includes(who) && !(o.told instanceof Set && o.told.has(toldKey(p.id, t.number, t.builtAt, who))));
      if (!owe.length) continue;
      // The seen record is one small file: read last, so only a task somebody is owed a line about reads it.
      let seen = null;
      try { seen = seenAt(p.id, t.number); } catch { continue; }
      if (seen && Date.parse(seen) >= at) continue;
      for (const who of owe) {
        /* As duepasttell: closing is an agent's call only on a task it alone holds, with nobody else's open work under it. */
        const shared = open.some((x) => memberNamed(members, x.who) !== who) || (parents.has(t.number) && require('./holdstale').othersBelow(p, t.number, who));
        if (!mine.has(who)) mine.set(who, []);
        mine.get(who).push({ n: t.number, sentence: wordsOf(t), builtAt: t.builtAt, days: Math.floor((now - at) / DAY_MS),
          review: who !== builder, askPerson: shared, ...(who !== builder && markedBy ? { markedBy } : {}),
          waits: !!(t.wake && (!t.wakeMet || t.wake.byPerson === true)),   // a task holds one wake: a date would replace what it already waits for (or the person's)
          // kosmos#11918: the wait-only mark is offered to the agent whose mark it is (compared exactly, as setBuilt's
          // sameButWaits does, review 3), when it waits on nothing named yet.
          waitOnPerson: who === builder && t.builtBy === who && !['person', 'review'].includes(t.builtWaitingOn) });
      }
    }
    for (const [who, list] of mine) {
      list.sort((a, b) => b.days - a.days || a.n - b.n);
      out.push({ projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: list[0].n, tasks: list,
        /* With the project and n, the delivery loop's key: the oldest task's mark, so it stays the same while tries are
           counted though the list grows, and a new mark on a task told before (review 3) is a new line. */
        dueDate: who + '@' + list[0].builtAt,
        holders: [who], members });
    }
  }
  return out;
}

/** The line an agent is sent. */
function tellText(item) {
  const id = pasteId(item.projectId);
  const list = item.tasks;
  const quoted = (s, max) => (s ? ', "' + plain(s, max) + '"' : '');
  const where = ' in ' + plain(item.project, 80);
  const none = 'and Kosmos has no record of your person opening ';
  if (list.length === 1) {
    const x = list[0];
    return 'Kosmos: task #' + x.n + where + quoted(x.sentence, 160) + ', was marked built ' + x.days + ' days ago, ' + none + 'it since. '
      /* kosmos#11671: a reviewer is told whose mark it is and that it does not cover the reviewer's own part. */
      + (x.review ? (x.markedBy ? 'That mark is ' + plain(x.markedBy, 80) + '\'s and does not cover your own part. ' : '')
        + 'It waits on a review and you are on it: review it, or say on the task who should. '
        : 'If it still needs their look, tell them in one line what to check. '
          + (x.waits ? '' : 'If it is in use until a known date within a year, give it that date (kosmos task wake ' + id + ' ' + x.n + ' --at "YYYY-MM-DD HH:MM"): on that day Kosmos reminds whoever holds it. ')
          + (x.waitOnPerson ? 'If another agent gathers what your person needs to see, mark it as waiting on them instead of messaging them (kosmos task built ' + id + ' ' + x.n + ' --waiting person changes only what it waits on and messages nobody), and make sure that agent has it. ' : ''))
      + (x.askPerson ? 'If it is no longer needed, ask them whether to close it.'
        : 'If it was delivered and is no longer needed, close it (kosmos task close ' + id + ' ' + x.n + ' --no-longer-needed).')
      + ' Kosmos tells you this once for this mark.';
  }
  const named = list.slice(0, NAMED_MAX).map((x) => '#' + x.n + (x.sentence ? ' "' + plain(x.sentence, 60) + '"' : '') + ' (' + x.days + ' days'
    + (x.review ? ', waits on a review' + (x.markedBy ? ' of ' + plain(x.markedBy, 80) + '\'s mark, which does not cover your part' : '') : '') + ')');   // kosmos#11671
  const more = list.length - named.length;
  return 'Kosmos: ' + list.length + ' tasks you are on' + where + ' were marked built ' + UNSEEN_DAYS + ' days ago or more, ' + none + 'them since: '
    + named.join(', ') + (more ? ', and ' + more + ' more' : '') + ' (kosmos task list ' + id + (list.some((x) => x.review) ? ' lists them all). ' : ' --mine --built lists yours). ')   // review 3: --built leaves out a task whose mark does not cover the reader, which is what a reviewer is told about
    + 'Go through them once: tell your person in one message which still need their look and what to check, and review any that wait on you. '
    + (list.some((x) => !x.review && !x.waits) ? 'One of yours in use until a known date within a year can be given that date (kosmos task wake ' + id + ' <task-number> --at "YYYY-MM-DD HH:MM"), and on that day Kosmos reminds whoever holds it. ' : '')
    /* Review 2: only the tasks it fits are named (a review wait, or a mark that is not the reader's, would end the review
       or notify the person). */
    + (() => {
      // Review 3: only the fit tasks this line shows are named; the rest are counted.
      const fitAll = list.filter((x) => x.waitOnPerson);
      if (!fitAll.length) return '';
      const shown = list.slice(0, NAMED_MAX).filter((x) => x.waitOnPerson).map((x) => '#' + x.n);
      const rest = fitAll.length - shown.length;
      // Round 4: a single fit task past the shown ones is named, since the command carries its number anyway.
      const parts = !rest ? shown : fitAll.length === 1 ? ['#' + fitAll[0].n] : shown.concat([rest + (shown.length ? ' more' : '') + ' of yours']);
      const which = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
      return 'Or, if another agent gathers what your person needs to see, ' + which + ' can be marked as waiting on them instead of putting it in your message'
        + ' (kosmos task built ' + id + ' ' + (fitAll.length === 1 ? fitAll[0].n : '<task-number>') + ' --waiting person changes only what it waits on and messages nobody); make sure that agent has '
        + (fitAll.length === 1 ? 'it' : 'them') + '. ';
    })()
    + 'One that was delivered and is no longer needed can be closed (kosmos task close ' + id + ' <task-number> --no-longer-needed); '
    + 'ask your person first if other agents are on it. Kosmos tells you this once for each mark.';
}

/* Store, on every task the line named, that this agent was told (or could not be), and record it in each one's history.
   Only for the mark it was about: a task marked again since is left alone. */
function markTold(item, who, outcome) {
  const projects = require('./projects');
  const taskchat = require('./taskchat');
  const NONE = Symbol('no write');
  const at = new Map(item.tasks.map((x) => [x.n, x.builtAt]));
  let wrote = [];
  try {
    projects.mutate(item.projectId, (p) => {
      wrote = [];
      const next = (p.tasks || []).map((t) => {
        if (!t || !at.has(t.number) || t.builtAt !== at.get(t.number)) return t;
        const before = t.builtUnseenTold && t.builtUnseenTold.at === t.builtAt && Array.isArray(t.builtUnseenTold.who) ? t.builtUnseenTold.who : [];
        if (before.includes(who)) return t;
        wrote.push(t.number);
        return { ...t, builtUnseenTold: { at: t.builtAt, who: before.concat([who]) } };
      });
      if (!wrote.length) throw NONE;
      return { ...p, tasks: next };
    });
  } catch (err) {
    if (err === NONE) return;
    throw err;
  }
  for (const n of wrote) taskchat.record(item.projectId, n, { kind: 'built-unseen-told', built: at.get(n), told: who, reached: outcome === 'reached' });
}

/* Review 1: which line this was, by task, mark and agent. The loop's own guard against an unsaved mark is kept per line,
   and a line here is a list that can change, so it would be sent again for the same task. */
function toldKey(projectId, n, builtAt, who) { return [projectId, n, builtAt, who].join('\u0000'); }

/** One telling pass (duepasttell.sweep's options, and `told`, a Set the caller keeps between passes). Never throws. */
function sweep(o) {
  const items = Array.isArray(o.items) ? o.items : owed(o.projects, Number.isFinite(o.now) ? o.now : Date.now(), { told: o.told });
  const mark = typeof o.mark === 'function' ? o.mark : markTold;
  return require('./duepasttell').sweep({ ...o, items, textOf: tellText, mark: (item, who, outcome, now) => {
    if (o.told instanceof Set) for (const x of item.tasks) o.told.add(toldKey(item.projectId, x.n, x.builtAt, who));
    mark(item, who, outcome, now);
  } });
}

module.exports = { owed, tellText, markTold, sweep, UNSEEN_DAYS };
