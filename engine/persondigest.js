'use strict';
/* kosmos#9944: "Your day", a short digest for the person built from task data, so they do not have to read every room
   post to learn what finished and what is waiting on them.

   Two lists, from one projects snapshot:
   - finished: tasks whose close time (tasks.closedAtOf) falls on `date`. A close that is not a completion is left out:
     a task replaced by another (replacedBy) or closed without running (closedUnrun).
   - waiting: open tasks an agent held for the person (`kosmos task hold --for-you`), the same rule as the app icon's
     count (tasks.heldForPersonCount), with the hold's reason and its suggested answer.
   Archived and paused projects are left out of both, as the app icon leaves them out.

   Pure over its inputs: the snapshot, the day, and the day-of function are given, so tests need no store. */

const MAX_EACH = 20;   // items listed per list before "and N more"

function sentenceOf(t) {
  return typeof t.sentence === 'string' && t.sentence.trim() ? t.sentence.trim() : 'task #' + t.number;
}

/**
 * digest({ projects, date, dateKey, tasks }) -> { date, finished: [...], waiting: [...], more: { finished, waiting } }
 * Each item is { project, projectName, number, sentence } and, on waiting, { because, suggest } when set.
 * `tasks` is engine/tasks.js (injectable), `dateKey(iso)` gives an ISO time's local day as YYYY-MM-DD.
 */
function digest(o) {
  const tasks = o.tasks || require('./tasks');
  const dateKey = o.dateKey || require('./feedback').dateKey;
  const date = o.date || require('./feedback').today();
  const finished = [];
  const waiting = [];
  for (const p of Array.isArray(o.projects) ? o.projects : []) {
    if (!p || typeof p.id !== 'string' || p.archived === true || p.paused === true) continue;
    const projectName = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : p.id;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || !Number.isInteger(t.number)) continue;
      const item = { project: p.id, projectName, number: t.number, sentence: sentenceOf(t) };
      if (tasks.progressOf(t).closed) {
        if (Number.isInteger(t.replacedBy) || t.closedUnrun === true) continue;
        const at = tasks.closedAtOf(t);
        let day = null;
        try { day = at ? dateKey(new Date(at)) : null; } catch { day = null; }
        if (day === date) finished.push({ ...item, at });
      } else if (tasks.isOnHold(t) && t.onHoldForPerson === true) {
        waiting.push({
          ...item,
          ...(typeof t.onHoldBecause === 'string' && t.onHoldBecause.trim() ? { because: t.onHoldBecause.trim() } : {}),
          ...(typeof t.onHoldSuggest === 'string' && t.onHoldSuggest.trim() ? { suggest: t.onHoldSuggest.trim() } : {}),
        });
      }
    }
  }
  finished.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.project.localeCompare(b.project) || a.number - b.number);
  waiting.sort((a, b) => a.projectName.localeCompare(b.projectName) || a.number - b.number);
  return {
    date,
    finished: finished.slice(0, MAX_EACH).map(({ at, ...rest }) => rest),
    waiting: waiting.slice(0, MAX_EACH),
    more: { finished: Math.max(0, finished.length - MAX_EACH), waiting: Math.max(0, waiting.length - MAX_EACH) },
  };
}

/* The person's switch, stored in the board's settings as `yourDay`; on unless set to false (as waitingBadge). */
function yourDayOn(stored) {
  return !(stored && typeof stored === 'object' && stored.yourDay === false);
}

module.exports = { digest, yourDayOn, MAX_EACH };
