'use strict';
/**
 * kosmos#4787 slice 3: a repeating task's named reviewer is told when a run is missed, ONCE per missed slot.
 *
 * Who is told: the reviewer the task names (tasks.setReviewer), never the owner (slice 1's agent nudge already asks the
 * owner to do open work). An AGENT reviewer gets one line typed into its session through the board's own typing path
 * (chat.deliverAutomatic, as engine/agentnudge.js does), counted against Agent Communication's limit. The PERSON as
 * reviewer is told by the task itself: while a run is missed it is in Needs Your Decision (personReviewMissed, read by
 * the Tasks route), and the history says so. Either way the task's history records the miss and who was told.
 *
 * kosmos#8586: a reviewer that cannot be reached (off the project, or switched off in it) is recorded once per
 * stall, not once per missed slot (markTold's stall mark, missQuiet).
 *
 * Once: the task stores the slot it last told about (missToldAt). A slot is told only when it is newer than that, and
 * never a slot that passed before the reviewer was named. Nothing in a paused project or on a held task is told about
 * (#4771: Kosmos neither nudges nor hands those out). A delivery that reached nothing is tried again on later sweeps,
 * up to MAX_TRIES for one slot, then recorded as not reached so it never repeats for ever.
 */
const taskrepeat = require('./taskrepeat');

const MAX_TRIES = 3;
/* Review 10: a reviewer is typed into only after it has been seen idle for a minute (two passes in a row), as the nudge and
   the reply nudge wait for an idle that has lasted, so a line never lands the instant it finishes answering the person. */
const SETTLED_MS = 50 * 1000;
const SEEN_GAP_MS = 90 * 1000;   // a sighting older than this is not "the previous pass": the reviewer may have worked since
const HOUR_MS = 60 * 60 * 1000;

/* One line of plain words, as the nudge writes them (agentnudge.plainWords: control characters and quotes out, so the
   board's typing path never refuses the line, review 9). */
function plain(s, max) { return require('./agentnudge').plainWords(s, max); }

/* The tasks whose reviewer is owed a line now: open, repeating, reviewed, with a missed slot newer than the last one
   told and not before the reviewer was named. Pure: `projects` as projects.readAll() gives them. */
function owed(projects, now = Date.now(), rows = undefined) {
  const tasks = require('./tasks');
  const out = [];
  /* kosmos#10696 part 1: the room's posts, read once and only when a miss is owed (`rows` given by a test). */
  /* Review 4: one project's posts, from the page's cache (taskrepeat.roomPostsOf: grouped once per change of the log). */
  const roomOf = (projectId) => (Array.isArray(rows) ? rows : taskrepeat.roomPostsOf(projectId));
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!p || p.archived === true || require('./projects').isPaused(p)) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || !t.repeat || (!t.repeatReviewer && t.repeatReviewerPerson !== true)) continue;
      if (tasks.isOnHold(t) || tasks.progressOf(t).closed) continue;
      const missed = taskrepeat.missedRuns(t, now);
      if (!missed) continue;
      const told = Date.parse(t.missToldAt || '');
      if (Number.isFinite(told) && missed.lastAt <= told) continue;
      /* kosmos#6893 review 1: a task every few minutes misses a slot every few minutes while it is stalled, so while the
         SAME stall goes on (no run since the miss last told) its reviewer is told again only for a miss an hour or more
         past that one: about hourly (every 90 minutes for a 45-minute task). Review 3: a run since then ends that stall,
         so a new one is told at its first miss. */
      const ranSince = Date.parse(t.lastRunAt || '') > told;
      if (t.repeat.every === 'minutes' && Number.isFinite(told) && !ranSince && missed.lastAt - told < HOUR_MS) continue;
      const named = Date.parse(t.repeatReviewerSetAt || '');
      if (Number.isFinite(named) && missed.lastAt < named) continue;
      out.push({
        projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, sentence: t.sentence || '',
        slot: missed.lastAt, count: missed.count, more: missed.more, words: taskrepeat.whenWords(missed.lastAt, now),
        reviewer: t.repeatReviewerPerson === true ? null : t.repeatReviewer, person: t.repeatReviewerPerson === true,
        /* Review 4: who RUNS it now: holders of an open part (as the nudge's openParts), never one whose part is done. */
        // Review 8: a reviewer whose swarm is switched off in THIS project is held, as the nudge and the reply nudge do.
        swarmOff: t.repeatReviewer ? require('./projects').isSwarmOff(p, t.repeatReviewer) : false,
        owners: [...new Set(tasks.partsOf(t).filter((x) => x && x.who && !x.closedAt).map((x) => x.who))], members: Array.isArray(p.agents) ? p.agents.slice() : [],
        quiet: t.missQuiet || null, lastRunAt: t.lastRunAt || null, repeatSetAt: t.repeatSetAt || null, repeatReviewerSetAt: t.repeatReviewerSetAt || null,
        ...(() => {   // kosmos#10696 part 1; review 3: and when a run must be recorded by to answer this slot
          const post = taskrepeat.runPostFor(t, p.id, missed.lastAt, roomOf(p.id), now);
          const by = post ? taskrepeat.recordBy(t.repeat, missed.lastAt, now) : null;
          return post ? { post, byWords: by !== null ? taskrepeat.whenWords(by, now) : '' } : {};
        })(),
      });
    }
  }
  return out;
}

/* The line an agent reviewer is sent. Names the task, the run, and its owner, so the reviewer can act without a lookup. */
function tellText(item, nameOf = (s) => s, now = Date.now()) {
  const self = (item.owners || []).includes(item.reviewer);   // review 5: the reviewer may run it too
  const owners = (item.owners || []).filter((s) => s !== item.reviewer).map((s) => plain(nameOf(s), 60)).filter(Boolean);
  const runs = item.count > 1 || item.more ? (item.more ? 'more than ' + item.count : item.count) + ' runs, the latest due ' + item.words : 'its run due ' + item.words;
  /* kosmos#10696 review 3: beside the question it says no run is recorded, never that the run was missed. */
  // Review 4: "for the one due X", as the holder's line and the page say it.
  const notRecorded = item.count > 1 || item.more ? runs : 'the one due ' + item.words;
  return 'Kosmos: task #' + item.n + ' in ' + plain(item.project, 80) + ', "' + plain(item.sentence, 160) + '", ' + (item.post ? 'has no run recorded for ' + notRecorded : 'missed ' + runs) + '. '
    + (self ? 'You run it and review its results' : 'You review its results') + (owners.length ? '; ' + owners.join(' and ') + (owners.length > 1 ? ' run it' : ' runs it') + (self ? ' too' : '') : '') + '. '
    /* kosmos#10696 part 1: a holder's post inside the run's window may have been the run: ask, do not assert. */
    /* Review 1: the reviewer who posted it records it; anyone else asks the poster, with the whole command. */
    + (item.post ? ((w) => (w.startsWith('you ') ? 'Y' + w.slice(1) : w))(taskrepeat.runPostWords(item.post, now, (s) => nameOf(s), item.reviewer))   // review 6: only "you" is capitalised; a name stays as the roster has it
      /* kosmos#12130 review 3: with no record-by time left, a record made now answers the next slot: no command. */
      + (!item.byWords ? ' It can no longer be recorded as that run: a run recorded now counts for the next one. ' : '')
      // Review 7: a reviewer who runs it too records it; only a reviewer who does not run it asks the holder.
      + (!item.byWords ? '' : (item.post.from === item.reviewer || self ? ' If it was, record it' : ' If it was, ask them to record it')
      /* Review 3: a run recorded after this time answers the next slot instead (answeredSlot), so the time is given;
         review 4: before the command, so the command ends its sentence. */
      + ' before ' + plain(item.byWords, 60)
      + ' with kosmos task ran ' + (/^[A-Za-z0-9._-]{1,80}$/.test(item.projectId) && /[^.]/.test(item.projectId) ? item.projectId : '<project-id>') + ' ' + item.n
      // Review 5: the reviewer's own record names the post too, as the holder's line has it.
      + (item.post.from === item.reviewer ? ' --note "the run was ' + item.post.id + '"' : '') + '. If not, ') : '')
    + (item.post && item.byWords ? 'check whether it ran and tell the person if something is wrong.' : 'Check whether it ran and tell the person if something is wrong.');
}

/* Is a run missed on a task whose reviewer is the person? Then it waits on the person (Needs Your Decision). Review 1:
   never a held task or one in a paused project (owed() tells nobody about those either: parking it means "not now"). */
function personReviewMissed(t, now = Date.now()) {
  if (!t || t.repeatReviewerPerson !== true || !t.repeat || t.projectPaused === true) return false;
  if (require('./tasks').isOnHold(t)) return false;
  const missed = taskrepeat.missedRuns(t, now);
  if (!missed) return false;
  /* Review 8: as owed(), a miss from before the person asked to be told is not put on them. */
  const named = Date.parse(t.repeatReviewerSetAt || '');
  return !(Number.isFinite(named) && missed.lastAt < named);
}

const LONG_DOWN_MS = 60 * 60 * 1000;   // kosmos#10146 review 2: the shortest down time that puts a missed run on the person
const WAKE_WINDOW_MS = 60 * 60 * 1000;   // kosmos#10146 review 3: the owner's time to run it after Kosmos came back

/* kosmos#10146 review 4: down times a brief wake split (a dark wake, a timed wake) joined back into one, so a long sleep
   is measured whole: two are one stop when the board was up between them for no more than a gap plus one beat, the
   most boardup lets pass without keeping a new down time. */
function joinedDowns(downs) {
  const { GAP_MS, BEAT_MS } = require('./boardup');
  const list = (Array.isArray(downs) ? downs : []).filter((d) => d && Number.isFinite(d.from) && Number.isFinite(d.to) && d.to > d.from)
    .map((d) => ({ from: d.from, to: d.to })).sort((a, b) => a.from - b.from);
  const out = [];
  for (const d of list) {
    const last = out[out.length - 1];
    if (last && d.from - last.to <= GAP_MS + BEAT_MS) last.to = Math.max(last.to, d.to);
    else out.push(d);
  }
  return out;
}

/* kosmos#10146: a repeating task with NO reviewer named (neither an agent nor the person) whose run was missed while
   Kosmos itself was not running (the computer asleep or off; `downs` as engine/boardup.js downs()). No agent nudge could
   cover that run while it was due; the owner is told when Kosmos comes back (repeatdue), and if it has still not run an
   hour after that (review 3: WAKE_WINDOW_MS, so a night asleep does not flash every morning's tasks red), it waits on the person, in Needs Your Decision, until it
   runs again: one item per task however many runs a long sleep missed. One miss while Kosmos was running is left to the
   owner's nudge (two or more are kosmos#11034's unreviewedMissedRepeat). Never a held task or one in a paused or archived project, as personReviewMissed. Review 1:
   never a task that repeats every few minutes: a short sleep (boardup keeps any gap over three minutes) misses one of
   its runs, which the owner's nudge has run again within minutes, so the person would only see a flash of red. */
/* kosmos#11974 review 2: a task nobody is on is run by a schedule outside Kosmos (#5456), and many such jobs never report a
   run at all. One that has never reported cannot be shown to have stopped, so it waits on nobody; once it has reported a
   run, the missed-run rules below apply to it as to an owned task. */
function neverReportedNobodyOn(t) {
  return require('./tasks').whoOf(t).length === 0 && !Number.isFinite(Date.parse(t.lastRunAt || ''));
}
function unreviewedMissedDown(t, now = Date.now(), downs = []) {
  if (!t || !t.repeat || t.repeat.every === 'minutes' || t.repeatReviewer || t.repeatReviewerPerson === true) return false;
  if (neverReportedNobodyOn(t)) return false;
  if (t.projectPaused === true || t.projectArchived === true || require('./tasks').isOnHold(t)) return false;
  /* Review 2: only a down time of an hour or more. boardup keeps any gap over three minutes, so a short nap would put
     an hourly task (or two daily runs close together) on the person for a run its owner's nudge restarts within minutes;
     a night asleep or a computer off for the afternoon still counts, measured whole across a brief wake (joinedDowns). */
  const long = joinedDowns(downs).filter((d) => d.to - d.from >= LONG_DOWN_MS && now - d.to >= WAKE_WINDOW_MS);
  // Review 1 (cost): no such down time answers at once; a slot inside one is checked before the full missed-run walk.
  if (long.length === 0) return false;
  /* Review 7: the LATEST missed run decides, the one the row's words name ("the latest due today at 9am. Kosmos was not
     running then"). An earlier run missed in a sleep with later ones missed while Kosmos ran is the owner's to answer,
     as any miss while Kosmos ran is; and the reason never outlives the sleep that caused it. A closed task is left to
     the callers, which both skip it first. */
  const missed = taskrepeat.missedRuns(t, now);
  const last = missed && missed.lastAt;
  return Number.isFinite(last) && long.some((d) => last >= d.from && last <= d.to);
}

/* kosmos#11034 (feedback: a weekly task missed two runs and nothing the person looks at said so): a repeating task with
   NO reviewer named with MISSED_IN_A_ROW or more of its scheduled runs missed and none run since. The owner's nudge is
   the first answer to one miss (repeatdue, agentnudge); a second means that answer did not come, so the task waits on
   the person, in Needs Your Decision, with one phone notification (missedPushOwed) and the app icon's count, until it
   runs or the person leaves the missed runs (leaveMissed). Down times are read as unreviewedMissedDown reads them: a
   run due, or inside its grace, during a down time of LONG_DOWN_MS or more is not counted until WAKE_WINDOW_MS after
   Kosmos came back, so the owner is nudged first; a shorter gap is Kosmos running. A run is counted only WAKE_WINDOW_MS
   after its grace, the owner's hour to answer the nudge, so a run its agent is doing now is not counted against it. Never a task whose runs are less than
   an hour apart (taskrepeat.gapOf), a held task, or one in a paused or archived project. */
const MISSED_IN_A_ROW = 2;
const ROW_MIN_GAP_MS = 60 * 60 * 1000;
function unreviewedMissedRepeat(t, now = Date.now(), downs = []) {
  if (!t || !t.repeat || t.repeatReviewer || t.repeatReviewerPerson === true) return false;
  if (neverReportedNobodyOn(t)) return false;   // kosmos#11974 review 2
  if (!(taskrepeat.gapOf(t.repeat) >= ROW_MIN_GAP_MS)) return false;
  if (t.projectPaused === true || t.projectArchived === true || require('./tasks').isOnHold(t)) return false;
  const slots = taskrepeat.missedSlots(t, now);
  if (slots.length < MISSED_IN_A_ROW) return false;
  const grace = taskrepeat.missGraceFor(t.repeat);
  const fresh = joinedDowns(downs).filter((d) => d.to - d.from >= LONG_DOWN_MS && now - d.to < WAKE_WINDOW_MS);
  let n = 0;
  for (const s of slots) {
    if (s + grace + WAKE_WINDOW_MS <= now && !fresh.some((d) => s <= d.to && s + grace >= d.from)) n += 1;
    if (n >= MISSED_IN_A_ROW) return true;
  }
  return false;
}

/* kosmos#11034: either reason a task with no reviewer waits on the person for missed runs. Every reader of the wait
   (the Tasks route, the icon's count, the phone notification, Leave it) asks this, so the four never disagree. */
function unreviewedMissed(t, now = Date.now(), downs = []) {
  return unreviewedMissedDown(t, now, downs) || unreviewedMissedRepeat(t, now, downs);
}

/* kosmos#10153 (Mona Lisa's "Leave it", 12-05): the person leaves the runs missed so far for the next run. Records the
   latest missed run as left (repeatMissedLeftAt), so the row, the project's pill and the icon let it go; it comes back when
   its reason does again (one later miss during a down time, or two more in a row for kosmos#11034's). Only a task on the person for this reason (unreviewedMissedDown, or kosmos#11034's runs missed in a row:
   unreviewedMissed), so no other wait is cleared by it.
   Returns { ok, error }. */
function leaveMissed(projectId, n, now = Date.now(), downs = []) {
  const projects = require('./projects');
  const tasks = require('./tasks');
  /* Review 2: every check reads first, so a refused leave writes nothing (mutate always writes the store). Reading and
     writing are synchronous, so nothing lands between them. */
  let p;
  try { p = projects.readAll().find((x) => x && x.id === projectId) || null; } catch { return { ok: false, error: 'we could not save that' }; }
  if (!p) return { ok: false, error: 'there is no project by that name' };
  const t = (Array.isArray(p.tasks) ? p.tasks : []).find((x) => x && Number(x.number) === Number(n));
  if (!t) return { ok: false, error: 'there is no task by that number' };
  if (tasks.progressOf(t).closed) return { ok: false, error: 'that task is closed' };
  if (!unreviewedMissed({ ...t, projectPaused: p.paused === true, projectArchived: p.archived === true }, now, downs)) {
    return { ok: false, error: 'that task is not waiting on you for a missed run' };
  }
  const missed = taskrepeat.missedRuns(t, now);
  const leftAt = new Date(missed.lastAt).toISOString();
  try {
    projects.mutate(projectId, (x) => ({ ...x, tasks: x.tasks.map((y) => (y && Number(y.number) === Number(n) ? { ...y, repeatMissedLeftAt: leftAt } : y)) }));
  } catch { return { ok: false, error: 'we could not save that' }; }
  // Review 3: the person's choice is in the task's history, as a hold they set is.
  try { require('./taskchat').record(projectId, Number(n), { kind: 'missed-left', slot: leftAt, count: missed.count, ...(missed.more ? { more: true } : {}), via: 'screen' }); } catch { /* the leave stands */ }
  return { ok: true, leftAt };
}

/* kosmos#10146: how many open tasks wait on the person for a missed run (personReviewMissed, or unreviewedMissed),
   for the app icon's count (status.waitingTotal), with the Tasks route's own rules. `projectList` as the status route
   reads it (projects.readAll()): its tasks carry no projectPaused, so a paused or archived project is skipped here.
   kosmos#11974: a task nobody is on counts too. It is run by a schedule outside Kosmos (#5456), and when that schedule
   stops the person is the only one who can notice; tasks.taskState reads it `decision` like an owned one, so its row is
   in Needs Your Decision (an earlier review left it out as having no row to find). And, as heldForPersonCount, not a task
   whose open holder the needs-you count already carries (`asking`: session name -> the project its question is about,
   or '*'). */
function missedForPersonCount(projectList, now = Date.now(), downs = [], asking = new Map()) {
  const projects = require('./projects');
  const tasks = require('./tasks');
  const counted = asking instanceof Map ? asking : new Map();
  let n = 0;
  for (const p of Array.isArray(projectList) ? projectList : []) {
    if (!p || p.archived === true || projects.isPaused(p)) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || !t.repeat || tasks.progressOf(t).closed) continue;   // kosmos#11974: a task nobody is on counts too
      if (tasks.partsOf(t).some((x) => x && x.who && !x.closedAt && (counted.get(x.who) === '*' || counted.get(x.who) === p.id))) continue;
      if (personReviewMissed(t, now) || unreviewedMissed(t, now, downs)) n += 1;
    }
  }
  return n;
}

/* kosmos#10152: a phone notification when a repeating task starts waiting on the person for a missed run (the rule
   missedForPersonCount counts: personReviewMissed, or unreviewedMissed), so it reaches someone who is away. ONCE per
   stall: the task keeps the push's id (missedPushId) while it waits, and nothing more is sent until it stops waiting
   (it ran, Leave it, held, closed, paused), so a task that repeats every few minutes does not buzz at every missed slot.
   It goes as needs_you, the kind the coordinator already words ("<Agent> needs you in <Project>"): no coordinator change.
   The coordinator emails a needs_you nobody deals with within 30 minutes, so once the task stops waiting a push that went
   out (missedPushSent) is acked, which calls that email off. Pure: returns what to send and what to ack, and
   missedPushSweep acts. `projectList` as projects.readAll() gives it. A holder already asking the person something is
   not skipped (missedForPersonCount does skip it, for the count): that question is about other work, and the push keeps its own cooldown. */
const MAX_ACK_TRIES = 10;   // an ack the board cannot hand over (no token, Kosmos+ off) is tried each minute, then let go
const MISSED_PUSH_EVERY_MS = 60 * 60 * 1000;   // at most one missed-run push an hour per task
const sentInMemory = new Map();   // "<projectId>#<n>" -> a send the store could not record, held to the hourly limit

function missedPushOwed(projectList, now = Date.now(), downs = []) {
  const projects = require('./projects');
  const tasks = require('./tasks');
  const send = [];
  const ack = [];
  const seen = new Set();
  for (const p of Array.isArray(projectList) ? projectList : []) {
    // projects.mutate writes the first record with an id, so a later record with the same id is left alone: its marks
    // could never be stored, and it would be sent every sweep.
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    const off = p.archived === true || projects.isPaused(p);
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t) continue;
      const waiting = !off && !!t.repeat && !tasks.progressOf(t).closed   // kosmos#11974: nobody on it too
        && (personReviewMissed(t, now) || unreviewedMissed(t, now, downs));
      const held = typeof t.missedPushId === 'string' && t.missedPushId ? t.missedPushId : null;
      if (!waiting) {
        if (held) ack.push({ projectId: p.id, n: t.number, id: held, sent: t.missedPushSent === true, tries: Number(t.missedPushAckTries) || 0 });
        continue;
      }
      // An ack still being retried for an earlier stall is finished first; the new stall is sent once it is.
      if (held && Number(t.missedPushAckTries) > 0) { ack.push({ projectId: p.id, n: t.number, id: held, sent: t.missedPushSent === true, tries: Number(t.missedPushAckTries) || 0 }); continue; }
      if (held) continue;
      // A task that runs late now and then starts a new stall each time: one push an hour at most, as owed() (#6893).
      // A stall inside the hour is recorded unsent (quiet), as one the cooldown drops, so it is never sent late.
      const lastSent = Math.max(Date.parse(t.missedPushSentAt || '') || 0, sentInMemory.get(p.id + '#' + t.number) || 0) || NaN;
      const quiet = Number.isFinite(lastSent) && lastSent <= now && now - lastSent < MISSED_PUSH_EVERY_MS;   // a time from the future holds nothing
      const missed = taskrepeat.missedRuns(t, now);
      if (!missed || !Number.isFinite(missed.lastAt)) continue;
      send.push({ quiet, projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number,
        who: tasks.claimWho(t) || tasks.whoOf(t)[0], id: 'missedrun:' + new Date(missed.lastAt).toISOString() + ':' + Math.floor(now / 60000).toString(36) + ':' + t.number + ':' + p.id });
    }
  }
  return { send, ack };
}


/* kosmos#10152: acts on missedPushOwed. `happened` is phonenotify.happened, `acked` phonenotify.acked, `nameOf` an agent's
   shown name. `seed` true (the board's first sweep after this shipped) records what is already waiting without sending,
   so an update does not buzz for stalls that began before it. A stall is recorded whether or not a phone was reached
   (notices off, no phone, the cooldown), so it is never sent late. Returns { sent, acked }. */
function missedPushSweep({ projects: projectList, now = Date.now(), downs = [], happened, acked, nameOf = (s) => s, mutate = null, seed = false } = {}) {
  const projects = require('./projects');
  const write = typeof mutate === 'function' ? mutate : (id, fn) => projects.mutate(id, fn);
  const { send, ack } = missedPushOwed(projectList, now, downs);
  const setOn = (item, fields) => write(item.projectId, (x) => ({ ...x, tasks: x.tasks.map((y) => {
    if (!y || Number(y.number) !== Number(item.n)) return y;
    const out = { ...y, ...fields };
    for (const k of Object.keys(fields)) if (fields[k] === undefined) delete out[k];
    return out;
  }) }));
  const CLEAR = { missedPushId: undefined, missedPushSent: undefined, missedPushAckTries: undefined };
  let nSent = 0;
  let nAcked = 0;
  for (const item of ack) {
    let ok = !item.sent;   // nothing went out, so there is no email to call off
    if (item.sent) { try { ok = typeof acked === 'function' && acked(item.id) === true; } catch { ok = false; } }
    if (ok && item.sent) nAcked += 1;
    try { setOn(item, ok || item.tries + 1 >= MAX_ACK_TRIES ? CLEAR : { missedPushAckTries: item.tries + 1 }); } catch { /* next sweep */ }
  }
  for (const item of send) {
    let sent = false;
    if (!seed && !item.quiet) {
      try {
        /* kosmos#11974: a task nobody is on names Kosmos, not the phone's "An agent" fallback: no agent is asking. Such
           pushes share Kosmos's cooldown key, so two stalls inside one window send one push (the other is recorded quiet,
           never sent late, and its row is on the board). */
        sent = typeof happened === 'function' && happened({ kind: 'needs_you', missed: true, id: item.id, agent: (item.who && (nameOf(item.who) || item.who)) || 'Kosmos',
          session: item.who, project: item.project, levelProjectId: item.projectId }) === true;
      } catch { sent = false; }
    }
    if (sent) nSent += 1;
    const fields = { missedPushId: item.id, missedPushSent: sent ? true : undefined };
    if (sent) fields.missedPushSentAt = new Date(now).toISOString();   // kept after the stall ends, for the hourly limit
    // A store that cannot be written: a push that did go out is not acked, so its email is not called off, and the
    // stall comes back next sweep, where sentInMemory holds it to the hourly limit.
    try { setOn(item, fields); } catch { if (sent) sentInMemory.set(item.projectId + '#' + item.n, now); }
  }
  return { sent: nSent, acked: nAcked };
}

/* kosmos#10152: the board's minute step. `readDowns` is boardup.read (null for a down-time file it cannot open or
   parse: the sweep is skipped, since boardup.downs() would answer none and every sleep-missed push would be acked. A
   damaged file is rewritten empty by the next beat, so there the acks follow a minute later; only a file that cannot be
   read at all keeps them off). The down times
   come from that record, not boardup.downs(), whose list is cached for a minute. `seedMark` is a file written before the
   first sweep, which then records what already waits without sending; a store that cannot take it skips the sweep.
   Returns the sweep's { sent, acked }, or null when skipped. */
function missedPushTick({ projects: projectList, now = Date.now(), readDowns, seedMark, happened, acked, nameOf, mutate = null } = {}) {
  const fs = require('node:fs');
  const rec = typeof readDowns === 'function' ? readDowns() : null;
  if (!rec || !Array.isArray(rec.downs)) return null;
  const downs = rec.downs.map((d) => ({ from: Date.parse(d.from), to: Date.parse(d.to) }));
  let seed = false;
  if (!fs.existsSync(seedMark)) {
    try { require('./store').saveFlushed(seedMark, new Date(now).toISOString() + '\n'); } catch { return null; }
    seed = true;
  }
  return missedPushSweep({ projects: projectList, now, downs, seed, happened, acked, nameOf, mutate });
}

/* kosmos#10152 review 1: the pushes still outstanding on these project records, for the project's removal to ack (its
   tasks go with it, so no sweep would). */
function sentPushIds(records) {
  const out = [];
  for (const p of Array.isArray(records) ? records : []) {
    for (const t of p && Array.isArray(p.tasks) ? p.tasks : []) {
      if (t && t.missedPushSent === true && typeof t.missedPushId === 'string' && t.missedPushId) out.push(t.missedPushId);
    }
  }
  return out;
}

/* kosmos#8586: a reviewer who cannot be reached (off the project, or switched off in it) is recorded once per stall,
   not once per missed slot. The task keeps which reviewer and why, and when; while that holds (no run since, neither
   the rule nor the reviewer changed), a later miss is not recorded again. markTold recording any other outcome clears
   it. */
function quietKey(item, why) { return String(item.reviewer) + '\n' + why; }
function stillQuiet(item, why) {
  const q = item.quiet;
  if (!q || typeof q.who !== 'string' || q.who !== quietKey(item, why)) return false;
  const at = Date.parse(q.at || '');
  if (!Number.isFinite(at)) return false;
  return !(Date.parse(item.lastRunAt || '') > at) && !(Date.parse(item.repeatSetAt || '') > at)
    && !(Date.parse(item.repeatReviewerSetAt || '') > at);
}

/* Store that `slot` was told about, and record it in the task's history. `why` (an unreachable reviewer's reason) also
   stores the stall (kosmos#8586); without it the stall is cleared. */
function markTold(item, outcome, why = null, now = Date.now()) {
  const projects = require('./projects');
  const taskchat = require('./taskchat');
  projects.mutate(item.projectId, (p) => ({
    ...p,
    tasks: (p.tasks || []).map((x) => {
      if (!x || x.number !== item.n) return x;
      const { missQuiet, ...rest } = x;   // eslint-disable-line no-unused-vars
      return { ...rest, missToldAt: new Date(item.slot).toISOString(),
        ...(why ? { missQuiet: { who: quietKey(item, why), at: new Date(now).toISOString() } } : {}) };
    }),
  }));
  taskchat.record(item.projectId, item.n, {
    kind: 'missed', slot: new Date(item.slot).toISOString(), count: item.count, ...(item.more ? { more: true } : {}),   // review 1: taskchat stamps its own `at`
    ...(item.person ? { person: true } : { told: item.reviewer, reached: outcome === 'reached' }),
  });
}

/**
 * One pass. `o`: { projects (readAll's list), roster, now, allowed (bool: live execution and the brake), limit
 * ({ on, perHour }), sent (the board-wide hour of Kosmos-to-agent lines, shared with the nudge), book (Map, tries per
 * task and slot), deliver(session, text, roster) -> { state }, DELIVERY, nameOf, log }. Never throws.
 */
function sweep(o) {
  const results = [];
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const book = o.book instanceof Map ? o.book : new Map();
    const sent = Array.isArray(o.sent) ? o.sent : [];
    while (sent.length && now - sent[0] >= HOUR_MS) sent.shift();
    // The book is memory: a slot older than a week is long past being owed, so its entry is dropped.
    for (const k of [...book.keys()]) { const slot = Number(String(k).split('@').pop()); if (Number.isFinite(slot) && now - slot > 7 * 24 * HOUR_MS) book.delete(k); }
    const cap = o.limit && o.limit.on === true && Number.isInteger(o.limit.perHour) ? o.limit.perHour : Infinity;
    const cards = new Map((Array.isArray(o.roster) ? o.roster : []).filter((a) => a && a.sessionName).map((a) => [a.sessionName, a]));
    /* Review 10: when each card was first seen idle in an unbroken run of passes (`o.idleSeen`, kept across passes). */
    const seen = o.idleSeen instanceof Map ? o.idleSeen : new Map();
    const nudgeable = require('./agentnudge').nudgeableCard;
    for (const [sn, c] of cards) {
      if (!nudgeable(c)) { seen.delete(sn); continue; }
      const e = seen.get(sn);
      seen.set(sn, e && now - e.at <= SEEN_GAP_MS ? { since: e.since, at: now } : { since: now, at: now });
    }
    /* Review 10: one line per reviewer per pass. The roster is read once, so a second line would see the reviewer idle
       although the first may have raised a prompt its Enter could answer. */
    const typedTo = new Set();
    const say = (r) => { if (typeof o.log === 'function') { try { o.log(r); } catch { /* never breaks a pass */ } } };
    for (const item of owed(o.projects, now)) {
      try {
        const key = item.projectId + '#' + item.n + '@' + item.slot;
        /* Review 1: a slot typed in this process is never typed again, even when its told mark could not be written. */
        if (book.get(key) === 'told') { results.push({ ...item, act: 'held', because: 'already told; its mark could not be saved' }); continue; }
        if (item.person) { markTold(item, 'person'); results.push({ ...item, act: 'person' }); continue; }
        // Review 1: a reviewer taken off the project is not typed into about its tasks (#5034's member boundary).
        // Review 12: these two last until the person changes something, so they are never typed. kosmos#8586: see stillQuiet().
        const off = !item.members.includes(item.reviewer) ? ['off', 'the reviewer is no longer on the project']
          : item.swarmOff ? ['swarm', 'the reviewer is switched off in this project'] : null;
        if (off) {
          const recorded = !stillQuiet(item, off[0]);
          if (recorded) markTold(item, 'not reached', off[0], now);
          results.push({ ...item, act: 'unreachable', because: off[1], recorded }); continue;
        }
        if (o.allowed !== true) { results.push({ ...item, act: 'held', because: 'Kosmos does not type into agents yet' }); continue; }
        const card = cards.get(item.reviewer);
        if (!card) { results.push({ ...item, act: 'held', because: 'the reviewer is not running' }); continue; }
        /* Review 9: the nudge's card rule WHOLE (agentnudge.nudgeableCard): ours, not a switched-off swarm, and IDLE. Typed
           into a pane stopped on a permission prompt, "...and Enter" can answer it; a rate-limited or signed-out session
           cannot take it either. Held with no try spent; it goes on a later minute, once the reviewer is idle. */
        if (!nudgeable(card)) { results.push({ ...item, act: 'held', because: 'the reviewer is not idle, or cannot be typed into' }); continue; }
        /* kosmos#8581: also an agent another sweep typed into this last minute (o.recentTyped, session -> ms). */
        const typedRecently = o.recentTyped instanceof Map && now - (Number(o.recentTyped.get(item.reviewer)) || -Infinity) < 60 * 1000;
        if (typedTo.has(item.reviewer) || typedRecently) { results.push({ ...item, act: 'held', because: 'one line to a reviewer per minute' }); continue; }
        /* Review 11, as the reply nudge (review 15 there): judged by WHEN it went idle, from its own idle report
           (o.idleSince), which also sees a turn taken and finished between two passes. Without a report, the two-pass
           record above. */
        let since = null;
        if (typeof o.idleSince === 'function') { try { since = o.idleSince(item.reviewer); } catch { since = null; } }
        if (!Number.isFinite(since)) { const idle = seen.get(item.reviewer); since = idle ? idle.since : null; }
        if (!Number.isFinite(since) || now - since < SETTLED_MS) { results.push({ ...item, act: 'held', because: 'the reviewer has only just gone idle' }); continue; }
        if (sent.length >= cap) { results.push({ ...item, act: 'held', because: 'Agent Communication\'s limit of ' + cap + ' an hour is reached' }); continue; }
        typedTo.add(item.reviewer);
        seen.delete(item.reviewer);   // review 11: a line may now be in its pane; its idle starts again from the next sighting
        let state = null;
        let wait = false;
        try { const r = o.deliver(item.reviewer, tellText(item, o.nameOf, now), o.roster); state = r && r.state; wait = Boolean(r && (r.held === true || r.busy === true)); }
        /* Review 13, as the reply nudge (its review 13) and chat.js say: a throw may have arrived (the text may be in the
           pane), so it counts as unconfirmed, i.e. told, never typed again. */
        catch { state = (o.DELIVERY && o.DELIVERY.UNCONFIRMED) || 'unconfirmed'; }
        /* Review 1, as the nudge and the reply nudge: a hold (quota, menu or usage limit) or a pane still placing another message typed nothing,
           so no try is spent (the slot is told after the reset, not given up on). */
        if (wait) { results.push({ ...item, act: 'held', because: 'the reviewer cannot take a line just now', delivery: state }); continue; }
        const D = o.DELIVERY || {};
        const reached = (D.PLACED != null && state === D.PLACED) || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
        const tries = (Number(book.get(key)) || 0) + 1;
        if (reached) { sent.push(now); book.set(key, 'told'); markTold(item, 'reached'); }
        else if (tries >= MAX_TRIES) { book.set(key, 'told'); markTold(item, 'not reached'); }
        else book.set(key, tries);
        results.push({ ...item, act: 'tell', reached, delivery: state, tries });
        say({ reviewer: item.reviewer, task: item.n, project: item.projectId, reached, delivery: state, tries });
      } catch (err) {
        results.push({ ...item, act: 'error', because: String((err && err.message) || err) });
      }
    }
  } catch { /* never throws: a pass is best-effort */ }
  return { results };
}

module.exports = { owed, tellText, personReviewMissed, unreviewedMissedDown, unreviewedMissedRepeat, unreviewedMissed, MISSED_IN_A_ROW, missedForPersonCount, missedPushOwed, missedPushSweep, missedPushTick, sentPushIds, MAX_ACK_TRIES, joinedDowns, leaveMissed, markTold, sweep, MAX_TRIES };
