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
 * What replaced it is read when the line is sent: the last task of the chain, whether it is open, and whether this holder
 * has an open part of it. A holder told that nothing replaced it is told once more if something is named later.
 *
 * Once: the task stores who it told and of which replacement (repeatEnded.told, [{ who, by }]), a board restart included.
 * A holder off the project is not spent: it is told if it is back within the three days.
 * Words the holder was never given stay out of the line: a replacement it has no open part of, and any webhook's task
 * (kosmos#1307), are named by number.
 * The delivery loop is duepasttell.sweep's, with this module's items, words and mark.
 */
const RECENT_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

function plain(s, max) { return require('./agentnudge').plainWords(s, max); }
/* What replaced `t`, at the end of the chain (tasks.setClosed refuses a loop), or null. */
function replacedLast(p, t) {
  const tasks = require('./tasks');
  let last = null;
  for (let at = t, seen = 0; at && Number.isInteger(at.replacedBy) && seen < 10000; seen += 1) { at = tasks.byNumber(p, at.replacedBy); if (at) last = at; }
  return last;
}
const wordsOf = (t) => (t.addedVia === 'webhook' ? '' : t.sentence || '');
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
      const by = replacedLast(p, t);
      const toldOf = (who) => told.filter((x) => x && x.who === who);
      for (const who of e.holders) {
        if (typeof who !== 'string' || !who || who === e.by || P.isSwarmOff(p, who)) continue;
        // Told already: again only when that line could name nothing and something is named now.
        const before = toldOf(who);
        if (before.length && (who === e.namedBy || !(by && before.every((x) => x.by === null)))) continue;
        out.push({
          projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, sentence: wordsOf(t), again: before.length > 0,
          dueDate: e.at + '@' + who + '@' + (by ? by.number : ''),   // the delivery loop's key for this line
          endedAt: e.at, words: typeof e.words === 'string' ? e.words : '', by: typeof e.by === 'string' ? e.by : null,
          replacedBy: by ? (() => { const mine = tasks.partsOf(by).some((x) => x && x.who === who && !x.closedAt); return { n: by.number, sentence: mine ? wordsOf(by) : '', mine, closed: tasks.progressOf(by).closed }; })() : null,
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
  const quoted = (s) => (s ? ', "' + plain(s, 160) + '"' : '');
  return 'Kosmos: your repeating task #' + item.n + ' in ' + plain(item.project, 80) + quoted(item.sentence)
    + (item.words ? ' (' + plain(item.words, 80) + ')' : '') + ', was closed' + (item.by ? ' by ' + plain(item.by, 80) : '') + ', so it no longer repeats. '
    + (item.again ? 'Something is named as replacing it now: ' : '')
    + (r ? (item.again ? 'task #' : 'Task #') + r.n + quoted(r.sentence) + (r.sentence ? ', replaced it' : ' replaced it')
        + (r.closed ? ', and that one is closed too, so your watch has ended.' : r.mine ? ', and you are on it: go on there.' : ', and you are not on it: what you watched is that task\'s now.')
      : 'Nothing is recorded as having replaced it, so your watch has ended.')
    + ' If what it watched still needs you, say so: kosmos task message ' + id + ' ' + (r && !r.closed ? r.n : item.n) + ' "<why>".' + (r ? ' Kosmos tells you this once.' : '');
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
      if (!e || e.at !== item.endedAt) throw NONE;
      return { ...p, tasks: p.tasks.map((t) => (t === x ? { ...x, repeatEnded: { ...e, told: [...(Array.isArray(e.told) ? e.told : []), { who, by: item.replacedBy ? item.replacedBy.n : null }] } } : t)) };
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
