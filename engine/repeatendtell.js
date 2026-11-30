'use strict';
/**
 * kosmos#9514: a repeating task somebody else closed is told to its holder, ONCE: what replaced it, or that the watch
 * has ended.
 *
 * Why: feedback 2026-11-30. An agent held a repeating task; it was closed, the job it watched went on running every week
 * and asking for a second look, and the agent found out only by going to look.
 *
 * Which: a task whose close dropped a repeat rule (tasks.markRepeatEnded stores repeatEnded: when, the rule's words, who
 * held an open part, and who closed it when that was named). Closed in the last RECENT_DAYS days and still closed, in a
 * live project. A stop of the rule on an open task is not this: the task stays in its holder's list and says so.
 * Who: each of those holders, each once, except the one who closed it and any switched off in the project.
 * What replaced it is read when the line is sent, not when the task closed.
 *
 * Once: the task stores who it told (repeatEnded.told), a board restart included. A holder off the project is not spent.
 * The delivery loop is duepasttell.sweep's, with this module's items, words and mark.
 */
const RECENT_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

function plain(s, max) { return require('./agentnudge').plainWords(s, max); }
function pasteId(id) { return /^[A-Za-z0-9._-]{1,80}$/.test(id) && /[^.]/.test(id) ? id : '<project-id>'; }

/** One item per holder owed a line now. Pure: `projects` as projects.readAll() gives them. */
function owed(projects, now = Date.now()) {
  const tasks = require('./tasks');
  const P = require('./projects');
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!p || p.archived === true || P.isPaused(p)) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      const e = t && t.repeatEnded;
      if (!e || !Array.isArray(e.holders) || t.repeat || !tasks.progressOf(t).closed) continue;
      const at = Date.parse(e.at || '');
      if (!Number.isFinite(at) || now - at > RECENT_DAYS * DAY_MS) continue;
      const told = Array.isArray(e.told) ? e.told : [];
      const by = Number.isInteger(t.replacedBy) ? tasks.byNumber(p, t.replacedBy) : null;
      for (const who of e.holders) {
        if (typeof who !== 'string' || !who || who === e.by || told.includes(who) || P.isSwarmOff(p, who)) continue;
        out.push({
          projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, sentence: t.sentence || '',
          dueDate: e.at + '@' + who,   // the delivery loop's key for this line
          endedAt: e.at, words: typeof e.words === 'string' ? e.words : '', by: typeof e.by === 'string' ? e.by : null,
          replacedBy: by ? { n: by.number, sentence: by.sentence || '', mine: tasks.whoOf(by).includes(who), closed: tasks.progressOf(by).closed } : null,
          holders: [who], members: Array.isArray(p.agents) ? p.agents.slice() : [],
        });
      }
    }
  }
  return out;
}

/** The line a holder is sent. */
function tellText(item) {
  const id = pasteId(item.projectId);
  const r = item.replacedBy;
  return 'Kosmos: your repeating task #' + item.n + ' in ' + plain(item.project, 80) + ', "' + plain(item.sentence, 160) + '"'
    + (item.words ? ' (' + plain(item.words, 80) + ')' : '') + ', was closed' + (item.by ? ' by ' + plain(item.by, 80) : '') + ', so it no longer repeats. '
    + (r ? 'Task #' + r.n + ', "' + plain(r.sentence, 160) + '", replaced it'
        + (r.closed ? ', and that one is closed too.' : r.mine ? ', and you are on it: go on there.' : ', and you are not on it: what you watched is that task\'s now.')
      : 'Nothing is recorded as having replaced it, so your watch has ended.')
    + ' If what it watched still needs you, say so: kosmos task message ' + id + ' ' + (r && !r.closed ? r.n : item.n) + ' "<why>". Kosmos tells you this once.';
}

/** Store that this holder was told (or could not be). Only for the close it was about. */
function markTold(item) {
  const projects = require('./projects');
  const NONE = Symbol('no write');
  const who = item.holders[0];
  try {
    projects.mutate(item.projectId, (p) => {
      const x = (p.tasks || []).find((t) => t && t.number === item.n);
      const e = x && x.repeatEnded;
      if (!e || e.at !== item.endedAt || (Array.isArray(e.told) && e.told.includes(who))) throw NONE;
      return { ...p, tasks: p.tasks.map((t) => (t === x ? { ...x, repeatEnded: { ...e, told: [...(Array.isArray(e.told) ? e.told : []), who] } } : t)) };
    });
  } catch (err) {
    if (err !== NONE) throw err;
  }
}

/** One telling pass (duepasttell.sweep's options). Never throws. */
function sweep(o) {
  const items = Array.isArray(o.items) ? o.items : owed(o.projects, Number.isFinite(o.now) ? o.now : Date.now());
  return require('./duepasttell').sweep({ ...o, items, textOf: tellText, mark: typeof o.mark === 'function' ? o.mark : markTold });
}

module.exports = { owed, tellText, markTold, sweep };
