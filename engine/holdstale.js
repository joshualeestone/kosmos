'use strict';
/**
 * kosmos#6209 part 3: a task left on hold while its work goes on in the project room. A user's agents kept working a
 * task with the person in its project room for days while the task stayed on hold, and nothing told either agent the
 * task's state no longer matched.
 *
 * Who is told: each holder of an open part of a held task that has posted in that project's room at least MIN_POSTS
 * times since the task was put on hold, once the hold is MIN_AGE_MS old. One line typed into its session through the
 * board's own typing path (chat.deliverAutomatic, as engine/missedtell.js and engine/agentnudge.js do), counted against
 * Agent Communication's limit. The line names the task, when it was put on hold and by whom, and how many posts the
 * owner made since, and asks the owner to take it off hold if its work is going on (or, for the person's own hold, to
 * ask the person), or to say on the task why it stays held. The posts are the room's, not the task's, so the held tasks
 * of one owner in one project that are owed in the same pass go in ONE line naming them all. A hold that becomes owed
 * later (it reached MIN_AGE_MS after the others were told) gets its own line.
 *
 * Once: the task stores, per owner, the hold it was told about (holdStaleTold: { <owner>: <hold time> }). A new hold
 * (taken off and put back) can be told about again. A delivery that reached nothing is tried again on later sweeps, up
 * to MAX_TRIES for one hold, then recorded as not reached. Nothing in a paused project is told about.
 *
 * kosmos#7180: a hold with a checkable reopening condition (tasks.holdUntilState) is tested, not counted. While the
 * condition is not met the hold is parked on it and nobody is told. kosmos#10951: an outside event is unchecked (Kosmos
 * cannot see it), so it is never parked on and never told as met; the posts rule treats it as a hold with no condition.
 * kosmos#10958: an event with a date to ask again is parked until that date, as a time hold is, and then told once as the
 * date passing, never as the event happening. Once a condition is met, each owner is told once (its own
 * holdMetTold mark) that the task can come off hold, whatever its age or the owner's posts; after that the hold is
 * treated as any other, so the posts rule can still tell about it. The two reasons are never told in one line.
 * kosmos#11877: with the Prompter off, only the met line is told (forPrompter); the posts rule waits for the Prompter.
 */

const MAX_TRIES = 3;
const MIN_POSTS = 3;
const MIN_AGE_MS = 2 * 60 * 60 * 1000;
/* As missedtell: typed into only after it has been seen idle for a minute, so a line never lands the instant it
   finishes answering the person. */
const SETTLED_MS = 50 * 1000;
const SEEN_GAP_MS = 90 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function plain(s, max) { return require('./agentnudge').plainWords(s, max); }

/* When the task was last put on hold, and whether the person did it, from its own history (setOnHold records each
   change there). Null when there is no hold-set event, or a hold-cleared after the last one (the record of a later hold
   failed: taskchat.record is best-effort). A clear AND a re-hold whose records both failed still read as the first
   hold, so posts from the gap would be counted; that costs at most one line per owner. */
function holdSet(projectId, n, read) {
  let events = [];
  try { events = read(projectId, n) || []; } catch { events = []; }
  let last = null;
  let cleared = -Infinity;
  for (const e of events) {
    if (!e) continue;
    const at = Date.parse(e.at);
    if (!Number.isFinite(at)) continue;
    if (e.kind === 'hold-cleared' && at > cleared) cleared = at;
    /* kosmos#7797 review 2: marking or unmarking a hold for the person is recorded (it moves the task between groups) but
       is not a new hold: the condition's age and the stale-hold count keep running from the hold itself. */
    if (e.kind === 'hold-set' && e.markOnly !== true && (!last || at >= last.at)) last = { at, byPerson: e.via === 'screen' };
  }
  return last && cleared <= last.at ? last : null;
}

/* The owners owed a line now. Pure but for the task histories it reads (`o.read`, taskchat.read by default):
   `projects` as projects.readAll() gives them, `log` the message rows (messages.readLog()). */
function owed(projects, log, now = Date.now(), o = {}) {
  const tasks = require('./tasks');
  const read = typeof o.read === 'function' ? o.read : require('./taskchat').read;
  /* #7367: while the projects file cannot be read, task histories and room rows keep a deleted same-id project's rows
     (fails open), and this sweep ACTS on them (a line typed to an owner, a row written): it owes nobody until it reads. */
  if (!require('./projectborn').snapshot().ok) return [];
  /* The room's posts by project and sender, read once per pass rather than once per held task and owner. */
  const posted = new Map();
  for (const r of Array.isArray(log) ? log : []) {
    if (!r || r.kind !== 'post' || typeof r.project !== 'string' || typeof r.from !== 'string') continue;
    const at = Date.parse(r.at);
    if (!Number.isFinite(at)) continue;
    const k = r.project + '\u0000' + r.from;
    if (!posted.has(k)) posted.set(k, []);
    posted.get(k).push(at);
  }
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!p || p.archived === true || require('./projects').isPaused(p)) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!t || typeof t.number !== 'number' || !tasks.isOnHold(t) || tasks.progressOf(t).closed) continue;
      const hold = holdSet(p.id, t.number, read);
      if (!hold) continue;
      const until = tasks.holdUntilState(p, t, now);
      // kosmos#7180: parked on its condition, which is not met yet. kosmos#10951: an unchecked one (an event with no date) parks nothing.
      if (until && !until.met && until.unchecked !== true) continue;
      const told = t.holdStaleTold && typeof t.holdStaleTold === 'object' ? t.holdStaleTold : {};
      const metTold = t.holdMetTold && typeof t.holdMetTold === 'object' ? t.holdMetTold : {};
      /* As missedtell's review 4: only holders of an open part. One whose part is done is not working this task. */
      const owners = [...new Set(tasks.partsOf(t).filter((x) => x && x.who && !x.closedAt).map((x) => x.who))];
      for (const owner of owners) {
        if (typeof owner !== 'string' || !owner) continue;
        // kosmos#7180: a met condition is told once (holdMetTold); after that, the posts rule applies as to any hold.
        const metNow = Boolean(until && until.met === true) && Date.parse(metTold[owner]) !== hold.at;
        if (!metNow && (now - hold.at < MIN_AGE_MS || Date.parse(told[owner]) === hold.at)) continue;
        /* kosmos#7788: a hold for the person (`--for-you`) waits on their answer, and the owner talking with them in the
           room is that wait, not work going on past the hold. Asking it to lift the hold would take the task out of
           Needs Your Decision unanswered, so the posts rule never tells about it. A met condition still does. */
        if (!metNow && t.onHoldForPerson === true) continue;
        const posts = (posted.get(p.id + '\u0000' + owner) || []).filter((at) => at > hold.at).length;
        if (!metNow && posts < MIN_POSTS) continue;
        out.push({
          /* kosmos#10958: an event with a date comes due on the date, so `met` is the date (as a time hold's), and the event
             goes in metEvent. The activity record carries the date as askAt instead (markTold). */
          ...(metNow ? (until.kind === 'event' && until.at ? { met: until.at, metEvent: until.words } : { met: until.words }) : {}),
          projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, sentence: t.sentence || '',
          owner, holdAt: hold.at, byPerson: hold.byPerson || t.onHoldByPerson === true, posts,
          ...(t.onHoldForPerson === true ? { forPerson: true } : {}),   // kosmos#7797: the met line says it waits on the person
          /* kosmos#8140: other agents hold open parts, or an open part has nobody, so closing the whole task is not this
             owner's call; and the person's repeat rule or reviewer makes the close route refuse an agent (server.js). */
          ...(owners.length > 1 || tasks.partsOf(t).some((x) => x && !x.who && !x.closedAt) || othersBelow(p, t.number, owner) ? { shared: true } : {}),
          ...(t.repeat && (t.repeatByPerson === true || t.repeatReviewerByPerson === true) ? { personCloses: true } : {}),
          members: Array.isArray(p.agents) ? p.agents.slice() : [],
          swarmOff: require('./projects').isSwarmOff(p, owner),
        });
      }
    }
  }
  // #7367: checked again after the task histories were read, as receipt.js and undo.plan do (the stamps can go unknown).
  if (!require('./projectborn').snapshot().ok) return [];
  return out;
}

/* kosmos#8140 review 2: whether an open task anywhere under task `n` has an open part another agent holds. Closing `n`
   then offers that agent's built work for closing too (the close route's builtLeft), so it is not this owner's call. A
   subtask nobody is on is the parent holder's already (#5678), so it does not count. The walk goes on below a closed
   subtask too: open work further down is still under `n`. */
function othersBelow(p, n, owner) {
  const tasks = require('./tasks');
  const tree = tasks.treeOf(p);
  const seen = new Set([n]);
  const stack = [...tree.under(n)];
  while (stack.length) {
    const c = stack.pop();
    if (!c || seen.has(c.number)) continue;
    seen.add(c.number);
    if (tasks.partsOf(c).some((x) => x && x.who && x.who !== owner && !x.closedAt)) return true;
    stack.push(...tree.under(c.number));
  }
  return false;
}

/* How long ago, in words a line can carry ("3 days", "5 hours"). */
function agoWords(at, now) {
  const h = Math.max(1, Math.round((now - at) / HOUR_MS));
  if (h < 48) return h + (h === 1 ? ' hour' : ' hours');
  const d = Math.round(h / 24);
  return d + ' days';
}

/* kosmos#8140 item 3: a hold can outlive the work it belonged to (that work was delivered, or the app moved on), and
   taking it off hold then only wastes a turn. So both lines also offer closing it. Only the owner's own hold on a task it
   alone holds is its to close; the person's hold, one that waits on the person, or one other agents share, it asks the
   person about. `idOf` as the line's own. */
function closeText(items, idOf) {
  const own = (x) => !x.byPerson && !x.forPerson && !x.shared && !x.personCloses;
  const notRunHint = (list) => (list.some(own) ? ' Add --not-run if it never ran.' : '');   // kosmos#8301: its own sentence, so the command stays pasteable
  if (items.length === 1) {
    const x = items[0];
    return 'If it no longer needs doing, ' + (own(x) ? 'close it: kosmos task close ' + idOf(x) + ' ' + x.n : 'ask the person whether to close it') + '.' + notRunHint(items);
  }
  /* Review 2: with several tasks, each condition names its own task, so no command reads as meant for another one
     ("if one no longer needs doing, close #1" read as closing #1 when #2 was the finished one). */
  const sentence = (x) => 'If #' + x.n + ' no longer needs doing, '
    + (own(x) ? 'close it: kosmos task close ' + idOf(x) + ' ' + x.n : 'ask the person whether to close it') + '.';
  return items.map(sentence).join(' ') + notRunHint(items);
}

/* The line an owner is sent, for its held tasks in one project (`group`, items of owed() for one owner and project). Names
   each task, its hold and the one way off it, and the owner's posts since the earliest hold. */
function tellText(group, now = Date.now()) {
  const items = (Array.isArray(group) ? group : [group]).slice().sort((x, y) => x.n - y.n);
  if (items[0] && typeof items[0].met === 'string') return metText(items, now);
  const first = items[0];
  const posts = Math.max(...items.map((x) => x.posts));
  /* As the nudge's review 3: a project id is typed into a command only when it is one the CLI takes as it is. */
  const idOf = (x) => (typeof x.projectId === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(x.projectId) && /[^.]/.test(x.projectId) ? x.projectId : '<project-id>');
  const unhold = (x) => 'kosmos task unhold ' + idOf(x) + ' ' + x.n;
  const list = (xs) => (xs.length < 3 ? xs.join(' and ') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
  const one = (x) => 'task #' + x.n + ', "' + plain(x.sentence, 120) + '" (' + (x.byPerson ? 'the person put it on hold' : 'put on hold') + ' ' + agoWords(x.holdAt, now) + ' ago)';
  const theirs = items.filter((x) => x.byPerson);
  const mine = items.filter((x) => !x.byPerson);
  const ask = (n) => 'ask the person to take ' + (n === 1 ? 'it' : 'them') + ' off hold (only they can lift their own hold, on the screen)';
  let liftText;
  if (items.length === 1) liftText = 'If its work is going on, ' + (first.byPerson ? ask(1) : 'take it off hold: ' + unhold(first));
  else {
    const parts = [];
    if (mine.length) parts.push((mine.length === 1 ? 'take #' + mine[0].n + ' off hold: ' : 'take them off hold: ') + mine.map(unhold).join(', then '));
    if (theirs.length) parts.push((mine.length ? 'for ' + list(theirs.map((x) => '#' + x.n)) + ', ' : '') + ask(theirs.length));
    liftText = 'If their work is going on, ' + parts.join('; ');
  }
  return 'Kosmos: ' + (items.length === 1 ? one(first) + ' in ' + plain(first.project, 80) + ' is still on hold'
    : list(items.map(one)) + ' in ' + plain(first.project, 80) + ' are still on hold')
    + ', but you have posted ' + posts + ' times in ' + (items.length === 1 ? 'its' : 'their') + ' project room since then. '
    + liftText + '. ' + closeText(items, idOf) + ' If ' + (items.length === 1 ? 'it' : 'one') + ' should stay on hold, say why on the task.';
}

/* kosmos#7180: the line for held tasks whose reopening condition is met (owed()'s items with `met`, one owner and
   project). Names each task and its condition, and the one way off the hold. */
function metText(items, now = Date.now()) {
  const idOf = (x) => (typeof x.projectId === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(x.projectId) && /[^.]/.test(x.projectId) ? x.projectId : '<project-id>');
  // holdAt is when this condition was set (a changed condition is a new hold), so the age is said of the condition.
  /* kosmos#10958: an event with a date to ask again is told when the DATE passes. Kosmos cannot see the event, so the line
     never says it happened. */
  const one = (x) => 'task #' + x.n + ', "' + plain(x.sentence, 120) + '", '
    + (x.metEvent ? 'waits for "' + plain(x.metEvent, 80).replace(/"/g, "'") + '", to be asked about again at ' + plain(x.met, 40)
      + ' (set ' + agoWords(x.holdAt, now) + ' ago), and that time has passed'
      : 'is on hold until ' + plain(x.met, 80) + ' (set ' + agoWords(x.holdAt, now) + ' ago), and that has now happened');
  /* kosmos#7797: a hold for the person also waits on their answer, so its owner lifts it only once they have answered;
     lifted sooner, it leaves Needs Your Decision unanswered. */
  const way = (x) => (x.byPerson ? 'ask the person to take #' + x.n + ' off hold (only they can lift their own hold, on the screen)'
    : x.forPerson ? 'take #' + x.n + ' off hold once your person has answered (it also waits on them): kosmos task unhold ' + idOf(x) + ' ' + x.n   // review 1: reads on from "If its work can go on now,"
    : 'take #' + x.n + ' off hold: kosmos task unhold ' + idOf(x) + ' ' + x.n);
  const many = items.length > 1;
  return 'Kosmos: in ' + plain(items[0].project, 80) + ', ' + items.map(one).join('; ') + '. '
    + (many ? 'If their work can go on now, ' : 'If its work can go on now, ') + items.map(way).join('; ') + '. '
    + closeText(items, idOf) + ' '
    + (many ? 'If one should stay on hold, say why on that task' : 'If it should stay on hold, say why on the task')
    + again(items, idOf) + '.';
}

/* kosmos#10496: a hold that stays on after its date has passed would otherwise wait with no date again, so the owner is
   given the command that sets a new one. Holding again with only --until changes the date and keeps the reason, the
   for-the-person mark and its suggested answer (tasks.setOnHold). The person's own hold is theirs to date, on the
   screen, so it is offered only when every task in the line is the owner's own hold. */
function again(items, idOf) {
  if (!items.length || items.some((x) => x.byPerson)) return '';
  const cmd = items.length === 1 ? idOf(items[0]) + ' ' + items[0].n : (new Set(items.map(idOf)).size === 1 ? idOf(items[0]) : '<project-id>') + ' <task-number>';
  /* kosmos#10958: --until alone replaces the condition, so a hold that waits for an event is given its event again. The
     command names a placeholder, never the stored words, which could carry $( ) or a backtick into a pasted shell line. */
  const ev = items.filter((x) => x.metEvent);
  const keep = items.length === 1 && ev.length === 1 ? ' --until-event "<what it waits for>"' : '';
  return ', and give it a new date to ask again: kosmos task hold ' + cmd + keep + ' --until <date>'
    + (ev.length && !keep ? ' (for one that waits for an event, add --until-event with its event, or it stops waiting for it)' : '');
}

/* Store that `owner` was told about this hold, and record it in the task's history. */
function markTold(item, outcome) {
  const projects = require('./projects');
  const taskchat = require('./taskchat');
  const at = new Date(item.holdAt).toISOString();
  projects.mutate(item.projectId, (p) => ({
    ...p,
    // kosmos#7180: a met line has its own mark, so it never stops the posts rule from telling about the same hold later.
    tasks: (p.tasks || []).map((x) => {
      if (!x || x.number !== item.n) return x;
      const field = item.met ? 'holdMetTold' : 'holdStaleTold';
      return { ...x, [field]: { ...(x[field] && typeof x[field] === 'object' ? x[field] : {}), [item.owner]: at } };
    }),
  }));
  /* kosmos#10958: an event with a date is recorded with the date as askAt, never as met: an iPhone app from before this
     reads met as "what its hold waited for happened". Without met it shows the posts rule's line instead, which gives the
     wrong reason (posts in the room) but never says the event happened. */
  taskchat.record(item.projectId, item.n, { kind: 'hold-stale', hold: at, told: item.owner, posts: item.posts, ...(item.met ? (item.metEvent ? { askAt: item.met, metEvent: item.metEvent } : { met: item.met }) : {}), reached: outcome === 'reached' });
}

/**
 * One pass. `o`: { projects, rows (messages.readLog()), items (owed()'s answer, when the caller already has it), roster, now, allowed (live execution and the brake), limit ({ on, perHour }), sent
 * (the board-wide hour of Kosmos-to-agent lines, shared with the nudge), book (Map of { tries | told, at } per owner, project
 * and the held tasks told together; a tries entry is dropped 30 days after it was written, a told one never), idleSeen
 * (Map), idleSince(session), deliver(session, text, roster) -> { state }, DELIVERY, read (task history), log, recentTyped (Map,
 * session -> ms: an owner another sweep typed into this last minute is held, kosmos#11877) }.
 * Never throws.
 */
function sweep(o) {
  const results = [];
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const book = o.book instanceof Map ? o.book : new Map();
    const sent = Array.isArray(o.sent) ? o.sent : [];
    while (sent.length && now - sent[0] >= HOUR_MS) sent.shift();
    /* Review 7: an entry is pruned by when it was WRITTEN, not by how old its hold is. A hold can last longer than any
       window, and pruning by the hold's age wiped its tries every pass, so it was retried every minute for ever. */
    /* Review 8: a told entry is never pruned (its group is told once; keys are bounded by the holds there are), so a group
       whose mark on the task was lost is not retyped a month later. */
    for (const [k, e] of [...book.entries()]) if (!e || typeof e !== 'object' || (e.told !== true && (!Number.isFinite(e.at) || now - e.at > 30 * 24 * HOUR_MS))) book.delete(k);
    const cap = o.limit && o.limit.on === true && Number.isInteger(o.limit.perHour) ? o.limit.perHour : Infinity;
    const cards = new Map((Array.isArray(o.roster) ? o.roster : []).filter((a) => a && a.sessionName).map((a) => [a.sessionName, a]));
    const seen = o.idleSeen instanceof Map ? o.idleSeen : new Map();
    const nudgeable = require('./agentnudge').nudgeableCard;
    for (const [sn, c] of cards) {
      if (!nudgeable(c)) { seen.delete(sn); continue; }
      const e = seen.get(sn);
      seen.set(sn, e && now - e.at <= SEEN_GAP_MS ? { since: e.since, at: now } : { since: now, at: now });
    }
    const typedTo = new Set();   // one line per owner per pass
    const say = (r) => { if (typeof o.log === 'function') { try { o.log(r); } catch { /* never breaks a pass */ } } };
    const items = Array.isArray(o.items) ? o.items : owed(o.projects, o.rows, now, { read: o.read });
    const groups = new Map();
    // kosmos#7180: a met condition and a posts count are different reasons, so they are never told in one line.
    for (const it of items) { const k = it.owner + '\u0000' + it.projectId + '\u0000' + (it.met ? 'met' : 'posts'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
    for (const group of groups.values()) {
      const item = group[0];
      try {
        // kosmos#7180: the reason is part of the key, as it is of the group, so a met line never blocks a later posts line.
        const key = item.projectId + ':' + item.owner + (item.met ? ':met' : '') + '@' + group.map((x) => x.n + '/' + x.holdAt).sort().join(',');
        const markAll = (outcome) => { for (const x of group) markTold(x, outcome); };
        if ((book.get(key) || {}).told === true) { results.push({ ...item, act: 'held', because: 'already told; its mark could not be saved' }); continue; }
        if (!item.members.includes(item.owner)) { markAll('not reached'); results.push({ ...item, act: 'unreachable', because: 'the owner is no longer on the project' }); continue; }
        if (item.swarmOff) { markAll('not reached'); results.push({ ...item, act: 'unreachable', because: 'the owner is switched off in this project' }); continue; }
        if (o.allowed !== true) { results.push({ ...item, act: 'held', because: 'Kosmos does not type into agents yet' }); continue; }
        const card = cards.get(item.owner);
        if (!card) { results.push({ ...item, act: 'held', because: 'the owner is not running' }); continue; }
        if (!nudgeable(card)) { results.push({ ...item, act: 'held', because: 'the owner is not idle, or cannot be typed into' }); continue; }
        /* kosmos#11877: also an owner another sweep typed into this last minute (o.recentTyped, session -> ms), as the
           missed-run tell does: with the Prompter off this runs beside the due-passed tell, which can name the same task. */
        const typedRecently = o.recentTyped instanceof Map && now - (Number(o.recentTyped.get(item.owner)) || -Infinity) < 60 * 1000;
        if (typedTo.has(item.owner) || typedRecently) { results.push({ ...item, act: 'held', because: 'one line to an owner per minute' }); continue; }
        let since = null;
        if (typeof o.idleSince === 'function') { try { since = o.idleSince(item.owner); } catch { since = null; } }
        if (!Number.isFinite(since)) { const idle = seen.get(item.owner); since = idle ? idle.since : null; }
        if (!Number.isFinite(since) || now - since < SETTLED_MS) { results.push({ ...item, act: 'held', because: 'the owner has only just gone idle' }); continue; }
        if (sent.length >= cap) { results.push({ ...item, act: 'held', because: 'Agent Communication\'s limit of ' + cap + ' an hour is reached' }); continue; }
        typedTo.add(item.owner);
        seen.delete(item.owner);
        let state = null;
        let wait = false;
        try { const r = o.deliver(item.owner, tellText(group, now), o.roster); state = r && r.state; wait = Boolean(r && (r.held === true || r.busy === true)); }
        catch { state = (o.DELIVERY && o.DELIVERY.UNCONFIRMED) || 'unconfirmed'; }   // a throw may have arrived: told, never retyped
        if (wait) { results.push({ ...item, act: 'held', because: 'the owner cannot take a line just now', delivery: state }); continue; }
        const D = o.DELIVERY || {};
        const reached = (D.PLACED != null && state === D.PLACED) || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
        const tries = (Number((book.get(key) || {}).tries) || 0) + 1;
        if (reached) { sent.push(now); book.set(key, { told: true, at: now }); markAll('reached'); }
        else if (tries >= MAX_TRIES) { book.set(key, { told: true, at: now }); markAll('not reached'); }
        else book.set(key, { tries, at: now });
        results.push({ ...item, tasks: group.map((x) => x.n), act: 'tell', reached, delivery: state, tries });
        say({ owner: item.owner, task: group.map((x) => x.n).join(','), project: item.projectId, reached, delivery: state, tries });
      } catch (err) {
        results.push({ ...item, act: 'error', because: String((err && err.message) || err) });
      }
    }
  } catch { /* never throws: a pass is best-effort */ }
  return { results };
}

/* kosmos#11877: which owed items are told, given the Prompter. The posts rule's line was asked for by nobody, so it waits
   for the Prompter as the reply nudge and the community turn do (review 5 of #6209): a person who turned the Prompter off
   gets no unprompted lines. A met condition is different: someone set the date (or named the task) to be asked on, as a
   reminder (kosmos#11037) is, so it is told whether the Prompter is on or not. That includes the person's own hold, whose
   line asks the owner to ask the person. Without this, a board whose Prompter is
   off (the fleet Mac: night-shift prompts there) never told any holder its date had passed. */
function forPrompter(items, prompterOn) {
  const list = Array.isArray(items) ? items : [];
  return prompterOn === true ? list : list.filter((x) => x && typeof x.met === 'string');
}

module.exports = { owed, forPrompter, tellText, metText, markTold, sweep, holdSet, othersBelow, MAX_TRIES, MIN_POSTS, MIN_AGE_MS };   // othersBelow: engine/duepasttell.js too (kosmos#9436)
