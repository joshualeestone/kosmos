'use strict';
/**
 * kosmos#11825 item 1: what a person checks after a restart, in one read (`kosmos after-restart`, GET
 * /api/board/after-restart). Windows fleet feedback: after a restart the person checked five things by hand. This
 * gathers the four a board can answer by itself; the fifth, whether every agent answers, costs each agent a turn, so
 * the CLIs run `kosmos agent check` only when asked (--check).
 *
 *   version        the version this board runs (the route answering is the "board answers" check)
 *   tasks          Windows only: the board's sign-in task and its watchdog. On a Mac or Linux there are none.
 *   agents         which agents start on their own (a job that is there and switched on), which have a job the person
 *                  switched off, register.survey()'s own list of the ones that will not come back after a restart
 *                  (`missing`: the agents Settings names, so one that never ran, a leftover, or one the person hid is
 *                  not called wrong here either), and the ones whose job could not be read, on every system
 *   store          this start's check of Kosmos's own files (engine/storecheck.js report(), as `kosmos start-check`)
 *   delivered      the newest message from one agent to another (`kosmos msg`) that Kosmos typed and saw land
 *                  (`placed`, or a kept message typed later), without its text, with the names as their cards show
 *                  them and the time on this computer's clock. Room posts and the person's own threads are not read.
 *   lastRun        kosmos#12055: when Kosmos was last alive before this start (its own once-a-minute beat), when it started
 *                  again and who started it, and the computer's boot time, so a crash time can be told without logs.
 *
 * Nothing here registers, starts or stops anything (survey may prune its own list of hidden notices, as every survey
 * does). Every part fails on its own: a part that could not be read says so (known: false) and the others are still
 * answered. Never throws.
 */

/* The newest delivery in the message log. A kept message is typed later, and its own
   `held-delivered` row carries that later time, so the row's own `at` is what orders it. `unconfirmed` may or may not
   have landed, so it is not called delivered. */
function lastDelivered(rows) {
  let best = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== 'object' || r.state !== 'placed' || typeof r.at !== 'string') continue;
    if (r.kind !== 'message' && r.kind !== 'held-delivered') continue;
    const t = Date.parse(r.at);
    if (!Number.isFinite(t)) continue;
    if (!best || t >= best.t) best = { t, row: r };
  }
  if (!best) return null;
  const r = best.row;
  const id = r.kind === 'held-delivered' ? r.of : r.id;   // a kept message's row points back at the message it typed
  return {
    id: typeof id === 'string' ? id : null,
    from: typeof r.from === 'string' ? r.from : null,
    to: typeof r.to === 'string' ? r.to : null,
    at: r.at,
    kept: r.kind === 'held-delivered',
  };
}

/* The Task Scheduler reads of this answer share one budget (as setStartAtSignIn's): the two task reads here and the
   agents' switch reads (kosmos#11927). Once it is spent, no new read starts. It does not bound the whole route: a read
   already running keeps its own SCHTASKS_TIMEOUT_MS, and survey's folder listing (register) is outside it, so the worst
   case on a hung schtasks is about two or three budgets, which the CLI's 45 s can miss. Windows only; gather() sets it. */
function taskBudget(d) {
  let wb;
  try { wb = d.win32board(); } catch { wb = null; }
  return wb && Number.isFinite(wb.SCHTASKS_TIMEOUT_MS) ? wb.SCHTASKS_TIMEOUT_MS : 20000;
}
function tasks(platform, d) {
  if (platform !== 'win32') return { windows: false };
  let wb;
  try { wb = d.win32board(); } catch { wb = null; }
  const deadline = d.deadline;
  let board;
  try { board = wb.status(); } catch { board = { known: false, because: 'we could not look' }; }
  let watchdog;
  try { watchdog = wb.watchdogPresence({ deadline }); } catch { watchdog = { known: false, because: 'we could not look' }; }
  return { windows: true, board, watchdog };
}

const NO_AGENTS = { known: false, on: [], off: [], missing: [], noFolder: [], unknown: [], notRead: 0, hiddenNotRead: 0, switchesUnread: false, switchesPartial: false, switchNotRead: [] };

function agents(platform, d) {
  let s;
  try { s = d.register().survey(); } catch { return NO_AGENTS; }
  if (!s || s.ok === false || !Array.isArray(s.agents)) return NO_AGENTS;
  const rows = s.agents.filter((a) => a && typeof a.name === 'string' && a.profile === true && a.removed !== true);
  const shown = (name) => { const a = rows.find((r) => r.name === name); return a && typeof a.shownAs === 'string' && a.shownAs ? a.shownAs : name; };
  const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string').map(shown) : []);
  /* `unknown` is survey's own list (a Mac's: it leaves out an agent that never ran, one the person hid, and a plist only
     waiting its turn, which survey says is not for a person). Off a Mac survey lists none, so an agent that has run here
     and whose job could not be read is added with survey's own filters. `notRead` counts the rest whose job was not read,
     so no answer says "none starts on its own" about jobs nobody read. Compared by machine name, spoken as shown. */
  const unknownNames = Array.isArray(s.unknown) ? s.unknown.filter((n) => typeof n === 'string') : [];
  if (platform !== 'darwin') {
    for (const a of rows) if (a.job === null && a.folder === true && a.ran === true && !unknownNames.includes(a.name)) unknownNames.push(a.name);
  }
  const unknown = unknownNames.map(shown);
  const hidden = Array.isArray(s.hidden) ? s.hidden : [];   // survey's own: the ones the person asked not to be told about
  const unread = rows.filter((a) => a.job === null && !unknownNames.includes(a.name));
  const notRead = unread.filter((a) => !hidden.includes(a.name)).length;
  const hiddenNotRead = unread.length - notRead;   // not named or counted, but no answer then says "no agent" outright
  /* A job that is there can still be switched off (launchd, systemd, Task Scheduler: kosmos#8417's reader). */
  let dis;
  /* kosmos#11927: the switch of every agent this answer names is read now, not taken from the poll's memory. The board's
     poll reads four Windows task definitions per call, in folder order, so with old tasks in the folder a person's runs
     after a restart said "has not read yet" and exited 4 for about 30 runs. Only these names: a folder of old tasks is not
     read. Within this answer's one Task Scheduler budget (taskBudget): one that runs out leaves the rest unread, said so. */
  const withJobNames = rows.filter((a) => a.job === true && a.folder !== false).map((a) => a.name);   // as withJob below
  const sw = platform === 'win32' ? { all: true, names: withJobNames, deadline: d.deadline } : undefined;
  try { dis = d.create().disabledJobsResult(undefined, platform, sw); } catch { dis = { ok: false }; }
  const offSet = dis && dis.ok === true && dis.jobs instanceof Set ? dis.jobs : null;
  /* A job whose folder is gone starts nothing: survey's own note says it fails every time it runs. Said apart, as wrong. */
  const noFolder = rows.filter((a) => a.job === true && a.folder === false);
  const withJob = rows.filter((a) => a.job === true && a.folder !== false);
  /* kosmos#11928: a job whose switch the Windows reader could not read is also named in switchNotRead. It stays in `on`, as
     before, so a words module from an older install still names it; the words take it out of `on` when this list is sent. */
  const unreadSet = offSet && dis.unread instanceof Set ? dis.unread : null;
  const switchNotRead = unreadSet ? withJob.filter((a) => !offSet.has(a.name) && unreadSet.has(a.name)) : [];
  return {
    known: true,
    on: withJob.filter((a) => !(offSet && offSet.has(a.name))).map((a) => shown(a.name)),
    off: offSet ? withJob.filter((a) => offSet.has(a.name)).map((a) => shown(a.name)) : [],
    missing: names(s.missing),
    noFolder: noFolder.map((a) => shown(a.name)),
    unknown,
    notRead,
    hiddenNotRead,
    switchesUnread: !offSet && withJob.length > 0,
    switchesPartial: switchNotRead.length > 0,
    switchNotRead: switchNotRead.map((a) => shown(a.name)),
  };
}

function store(d) {
  try { return d.storecheck().report(); } catch { return { ran: false, checked: false, files: [] }; }
}

/* "2026-12-24 10:00" on this computer's clock, which is the person's: the board runs on their computer. */
function localStamp(at) {
  const dl = require('./dailylog');   // the daily log's own local day and time, so the two never differ
  const day = dl.localDayOf(at);
  return day === null ? null : day + ' ' + dl.localTimeOf(at);
}

function delivered(d) {
  let last;
  try {
    const rec = d.messages().record();   // readLog() is record().rows, which reads an unreadable log as empty
    if (!rec || rec.ok === false || !Array.isArray(rec.rows)) return { known: false, last: null };
    last = lastDelivered(rec.rows);
  } catch { return { known: false, last: null }; }
  if (!last) return { known: true, last: null };
  const shown = (n) => { if (!n) return n; try { return d.register().shownName(n); } catch { return n; } };
  let atLocal = null;
  try { atLocal = localStamp(last.at); } catch { /* the words print `at` itself */ }
  return { known: true, last: Object.assign({}, last, { fromShown: shown(last.from), toShown: shown(last.to), atLocal }) };
}

/* kosmos#12055: when Kosmos was last alive before this start, from its own once-a-minute beat (engine/restartnote.js keeps
   it in this start's entry, read before this run overwrote it), beside the computer's boot time and who started the
   board. A Windows box's own reboot record was about 20 minutes stale after a crash; this beat is at most a minute old.
   A time that is not a real ISO time is null. A last-alive time after this start (a clock moved) is dropped and flagged,
   never presented as a crash time. */
function lastRun(d) {
  let s;
  try { s = d.restartnote().thisStart(); } catch { return { known: false }; }
  const iso = (x) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null);
  if (!s || typeof s !== 'object' || !iso(s.at)) return { known: false };
  const stamp = (x) => { if (!x) return null; try { return localStamp(x); } catch { return null; } };
  let lastAliveAt = iso(s.lastAliveAt);
  const unusable = lastAliveAt !== null && Date.parse(lastAliveAt) > Date.parse(s.at);
  if (unusable) lastAliveAt = null;
  const bootAt = iso(s.bootAt);
  return {
    known: true,
    startedAt: s.at,
    startedLocal: stamp(s.at),
    startedBy: s.startedBy === 'person' || s.startedBy === 'supervisor' ? s.startedBy : 'unknown',
    lastAliveAt,
    lastAliveLocal: stamp(lastAliveAt),
    lastAliveUnusable: unusable,
    bootAt,
    bootLocal: stamp(bootAt),
    aliveBeforeBoot: lastAliveAt && bootAt ? Date.parse(lastAliveAt) < Date.parse(bootAt) : null,
  };
}

/* deps: modules are injected for the tests; the board passes none and gets the real ones. */
function gather(opts) {
  const o = opts || {};
  const d = {
    win32board: o.win32board ? () => o.win32board : () => require('./win32board'),
    register: o.register ? () => o.register : () => require('./register'),
    storecheck: o.storecheck ? () => o.storecheck : () => require('./storecheck'),
    messages: o.messages ? () => o.messages : () => require('./messages'),
    create: o.create ? () => o.create : () => require('./create'),
    restartnote: o.restartnote ? () => o.restartnote : () => require('./restartnote'),
  };
  const platform = o.platform || process.platform;
  if (platform === 'win32') d.deadline = Date.now() + taskBudget(d);   // one budget for every Task Scheduler read below
  return {
    version: typeof o.version === 'string' ? o.version : null,
    tasks: tasks(platform, d),
    agents: agents(platform, d),
    store: store(d),
    delivered: delivered(d),
    lastRun: lastRun(d),
  };
}

module.exports = { gather, lastDelivered, localStamp, lastRun };
