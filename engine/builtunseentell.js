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
 *  - a task on hold, or in a paused or archived project: parked on purpose;
 *  - a repeating task: its runs go on, whatever its mark says;
 *  - one waiting on a release: what it waits for is not the person's look;
 *  - one the person marked built: they know of it;
 *  - a subtask of an open task: the person looks at the parent, and its holder carries it.
 * Who: the builder (the last marker; one of the other agents the mark names when that one has left the project or is
 * switched off in it). For a mark that says it waits on a review, also each other agent with an open part the mark does
 * not cover: Kosmos stores no reviewer on a task, and that is who else is on it.
 *
 * One line names every task owed to that agent in that project, so the first board to run this, with months of built
 * work on it, sends each agent one line and not thirty. Once: the task stores the mark it told about and whom
 * (builtUnseenTold: { at: <builtAt>, who: [names] }), a restart included. A new mark can be told about again.
 * The delivery loop is duepasttell.sweep's, with this module's items, words and mark.
 */
const UNSEEN_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const NAMED_MAX = 5;

function plain(s, max) { return require('./agentnudge').plainWords(s, max); }
function pasteId(id) { return /^[A-Za-z0-9._-]{1,80}$/.test(id) && /[^.]/.test(id) ? id : '<project-id>'; }
// A webhook's words are outside text (kosmos#1307): its task is named by number only.
const wordsOf = (t) => (t.addedVia === 'webhook' ? '' : t.sentence || '');

/** One item per agent and project owed a line now. `projects` as projects.readAll() gives them; `o.seenAt` for tests. */
function owed(projects, now = Date.now(), o = {}) {
  const tasks = require('./tasks');
  const P = require('./projects');
  const seenAt = typeof o.seenAt === 'function' ? o.seenAt : require('./taskseen').seenAt;
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!p || p.archived === true || P.isPaused(p)) continue;
    const members = Array.isArray(p.agents) ? p.agents.slice() : [];
    const here = (who) => typeof who === 'string' && who !== '' && members.includes(who) && !P.isSwarmOff(p, who);
    const mine = new Map();   // agent -> its tasks in this project
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || typeof t.number !== 'number' || t.repeat || t.builtByPerson === true || t.builtWaitingOn === 'release') continue;
      const at = typeof t.builtAt === 'string' ? Date.parse(t.builtAt) : NaN;
      if (!Number.isFinite(at) || now - at < UNSEEN_DAYS * DAY_MS) continue;
      if (tasks.progressOf(t).closed || tasks.isOnHold(t)) continue;
      const parent = t.parent ? tasks.byNumber(p, t.parent) : null;
      if (parent && !tasks.progressOf(parent).closed) continue;
      const told = t.builtUnseenTold && t.builtUnseenTold.at === t.builtAt && Array.isArray(t.builtUnseenTold.who) ? t.builtUnseenTold.who : [];
      const builder = [t.builtBy].concat(Array.isArray(t.builtWho) ? t.builtWho : []).find(here) || null;
      const open = tasks.partsOf(t).filter((x) => x && !x.closedAt);
      const reviewers = t.builtWaitingOn === 'review'
        ? [...new Set(open.map((x) => x.who))].filter((who) => here(who) && who !== builder && !tasks.builtFor(t, who)) : [];
      const owe = (builder ? [builder] : []).concat(reviewers).filter((who) => !told.includes(who));
      if (!owe.length) continue;
      // The seen record is one small file: read last, so only a task somebody is owed a line about reads it.
      let seen = null;
      try { seen = seenAt(p.id, t.number); } catch { continue; }
      if (seen && Date.parse(seen) >= at) continue;
      for (const who of owe) {
        /* As duepasttell: closing is an agent's call only on a task it alone holds, with nobody else's open work under it. */
        const shared = open.some((x) => x.who !== who) || require('./holdstale').othersBelow(p, t.number, who);
        if (!mine.has(who)) mine.set(who, []);
        mine.get(who).push({ n: t.number, sentence: wordsOf(t), builtAt: t.builtAt, days: Math.floor((now - at) / DAY_MS),
          review: who !== builder, askPerson: shared });
      }
    }
    for (const [who, list] of mine) {
      list.sort((a, b) => b.days - a.days || a.n - b.n);
      out.push({ projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: list[0].n, tasks: list,
        dueDate: who + '@' + list.map((x) => x.n + '/' + x.builtAt).join(','),   // the delivery loop's key for this line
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
      + (x.review ? 'It waits on a review and you are on it: review it, or say on the task who should. '
        : 'If it still needs their look, tell them in one line what to check. ')
      + (x.askPerson ? 'If it is no longer needed, ask them whether to close it: other agents are on it too.'
        : 'If it was delivered and is no longer needed, close it (kosmos task close ' + id + ' ' + x.n + ' --no-longer-needed).')
      + ' Kosmos tells you this once for this mark.';
  }
  const named = list.slice(0, NAMED_MAX).map((x) => '#' + x.n + (x.sentence ? ' "' + plain(x.sentence, 60) + '"' : '') + ' (' + x.days + ' days' + (x.review ? ', waits on a review' : '') + ')');
  const more = list.length - named.length;
  return 'Kosmos: ' + list.length + ' tasks you are on' + where + ' were marked built ' + UNSEEN_DAYS + ' days ago or more, ' + none + 'them since: '
    + named.join(', ') + (more ? ', and ' + more + ' more' : '') + ' (kosmos task list ' + id + ' --mine --built lists yours). '
    + 'Go through them once: tell your person in one message which still need their look and what to check, and review any that wait on you. '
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

/** One telling pass (duepasttell.sweep's options). Never throws. */
function sweep(o) {
  const items = Array.isArray(o.items) ? o.items : owed(o.projects, Number.isFinite(o.now) ? o.now : Date.now());
  return require('./duepasttell').sweep({ ...o, items, textOf: tellText, mark: typeof o.mark === 'function' ? o.mark : markTold });
}

module.exports = { owed, tellText, markTold, sweep, UNSEEN_DAYS };
