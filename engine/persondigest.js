'use strict';
/* kosmos#9944: "Your day", a short digest for the person built from task data, so they do not have to read every room
   post to learn what finished today.

   finished: tasks whose close time (tasks.closedAtOf) falls on `date`. A close that is not a completion is left out by
   the engine's own rule (tasks.closedUnrunOf: closed without running, or replaced unless its record says it ran, so a
   task replaced after it ran still counts, #8736). A parent and its parts each count when each closed. Archived and paused projects are
   left out, as the app icon leaves them out.

   What waits on the person is NOT here on purpose (design review, card comment): the Tasks screen's Needs Your Decision
   tile already counts it by one rule (tasks.taskState 'decision' plus tasks.askingWithoutTask), and the band beside that
   tile must give the same answer, so the page builds that list from the same rows the tile counts.

   Pure over its inputs: the snapshot, the day, and the day-of function are given, so tests need no store. */

const MAX_EACH = 20;   // items listed per list before "and N more"

function sentenceOf(t) {
  return typeof t.sentence === 'string' && t.sentence.trim() ? t.sentence.trim() : 'task #' + t.number;
}

/**
 * digest({ projects, date, dateKey, tasks }) -> { date, finished: [...], more: { finished } }
 * Each item is { project, projectName, number, sentence }.
 * `tasks` is engine/tasks.js (injectable), `dateKey(iso)` gives an ISO time's local day as YYYY-MM-DD.
 */
function digest(o) {
  const tasks = o.tasks || require('./tasks');
  const dateKey = o.dateKey || require('./feedback').dateKey;
  const date = o.date || require('./feedback').today();
  const finished = [];
  for (const p of Array.isArray(o.projects) ? o.projects : []) {
    if (!p || typeof p.id !== 'string' || p.archived === true || p.paused === true) continue;
    const projectName = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : p.id;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || !Number.isInteger(t.number)) continue;
      if (!tasks.progressOf(t).closed || tasks.closedUnrunOf(t)) continue;
      const item = { project: p.id, projectName, number: t.number, sentence: sentenceOf(t) };
      const at = tasks.closedAtOf(t);
      let day = null;
      try { day = at ? dateKey(new Date(at)) : null; } catch { day = null; }
      if (day === date) finished.push({ ...item, at });
    }
  }
  finished.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.project.localeCompare(b.project) || a.number - b.number);
  return {
    date,
    finished: finished.slice(0, MAX_EACH).map(({ at, ...rest }) => rest),
    more: { finished: Math.max(0, finished.length - MAX_EACH) },
  };
}

/* kosmos#9944 review round 5: the person's own day when they set a timezone in Settings (#1668), so "today" is theirs,
   not the board computer's. A day-of function for digest(); null when the zone is unset or not one Intl knows (the
   caller then keeps the board's local day). */
function dayKeyIn(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone) return null;
  let fmt;
  try { fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch { return null; }
  return (d) => {
    const parts = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
    return parts.year + '-' + parts.month + '-' + parts.day;
  };
}

/* The person's switch, stored in the board's settings as `yourDay`; on unless set to false (as waitingBadge). */
function yourDayOn(stored) {
  return !(stored && typeof stored === 'object' && stored.yourDay === false);
}

module.exports = { digest, yourDayOn, dayKeyIn, MAX_EACH };
