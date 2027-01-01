'use strict';

/*
 * #4544: the Prompter nudges the AGENT, not only the person (Josh's Automation spec: "Automatically
 * checks on your agents to ensure they continue working if they have tasks to complete").
 *
 * What was there. The Prompter (engine/heartbeat.js, run by server.js every interval) finds agents
 * in a stall and writes them to the person's check-in (engine/prompternudge.js, Settings'
 * #hb-nudges). The agent-facing half went with #2623 (it rode the phone-home POST) and #3508
 * rebuilt only the person's half. This is the agent's half, local: one message typed into the
 * agent's session through chat.deliver, the board's own typing path (engine/firstreply-nudge.js
 * and engine/connlost-heal.js use it the same way). Nothing leaves the Mac.
 *
 * Who is nudged, all of:
 *  - the Prompter holds an open stall episode for it this tick (heartbeat.step's toAsk). That
 *    already leaves out needs_you (a permission prompt, which needs the person), blocked (the agent
 *    reported it is waiting) and rate_limited;
 *  - it did not go idle on this very tick (an episode the Prompter opened on a working-to-idle edge
 *    is nudged one interval later, so an agent that just finished a turn is not nudged at once);
 *  - the Prompter read it as idle (toAsk's `to`), and its card reads idle, is ours, and is not a
 *    switched-off swarm (the Assigner's idleCard). Every other reading is left to the person's
 *    check-in, a low-confidence idle included (the Prompter reads it as unknown);
 *  - it holds an open part of a task in a live project where it is not switched off (openParts, the
 *    Assigner's hasOpenWork rule). An agent with none is the Assigner's lane, so the two never both
 *    poke one agent (an agent whose only open task waits for a check's day is neither's until then, kosmos#9513);
 *  - none of its open parts was given to it within the last interval (moved, or created on it), so
 *    an agent that was just told about its work is not told again.
 *
 * How often: one nudge per stall episode. The book entry is dropped when the Prompter's record
 * says the episode closed (the agent worked again, or reported blocked). A delivery that reached
 * nothing is retried on later ticks, up to MAX_TRIES. While Agent Communication's limit is on, nudges
 * across the board are capped at its per-hour number in any hour (a nudge is Kosmos to agent, so
 * there is no pair to charge).
 *
 * Known limit: the Prompter samples once an interval, so an agent that works for less than an
 * interval after its nudge and goes idle again is never seen working; its episode stays open and it
 * is not nudged again. One nudge per stall is the card's rule, and a timer that re-armed it would
 * also re-nudge an agent that answered in plain words that it is waiting.
 * Known limit: the book and the hour's log live in memory, as the Prompter's own record does, so a
 * board restart (every release) forgets them and a still-stalled agent is nudged once more, about one
 * interval after the restart (the Prompter opens a never-seen stall on its second tick).
 *
 * #4544 (Josh): the person's check-in lists only real stalls (realStalls), and prompterTick
 * is the whole of what the Prompter's tick does after heartbeat.step, so its gates are tested here.
 *
 * The planner is pure; the reads and the delivery are injected, so tests drive it without a pane.
 */

const HOUR_MS = 60 * 60 * 1000;
/* Tries that reached nothing (COULD_NOT, or a throw) before an episode is left alone, as in
   firstreply-nudge.js. */
const MAX_TRIES = 3;
/* The cap on a part's sentence in the typed line, so one long task cannot fill the pane. */
const SENTENCE_CAP = 160;

/* The open parts this agent holds in live projects. The same rule as assigner.hasOpenWork (a closed
   task, or one this agent marked built, holds nothing; agentnudge.test.js holds the two to agreement),
   narrowed to live projects because it must name a part the agent can pick up. Narrower too for a task on which the agent
   can do nothing before a day to come (kosmos#9513, engine/checkdates.js: 90 days at most). The Assigner still reads that one
   as the agent's, so until the day it is neither nudged about it nor given other work in its place. And narrower for a
   repeating task with no missed run by taskrepeat.missedRuns (kosmos#10939): a due slot still inside its miss grace, or
   one answered by an early run. Neither is nudged. The Assigner counts the first as open work, and since kosmos#10944
   not the second (taskrepeat.holdsNoWorkNow, asked below too; the #10939 tests pin both). */
function openParts(session, projects, now = Date.now(), seen = null) {
  const tasks = require('./tasks');
  const out = [];
  for (const p of Array.isArray(projects) ? projects : []) {
    /* #4771: nothing in a paused project, and no task on hold, is the agent's work to be nudged about. */
    if (!p || p.archived === true || require('./projects').isPaused(p)) continue;
    let tree = null;   // #6421: built once per project, only when one of this agent's open parts is found
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (tasks.isOnHold(t)) continue;
      if (require('./taskrepeat').holdsNoWorkNow(t, now)) continue;   // #4787, kosmos#10944: between runs (or answered early) no work
      const prog = tasks.progressOf(t);
      // kosmos#10696 part 3: a built repeating task is still nudged for a due run (holdsNoWorkNow above skips it between runs, or when an early run answered the slot).
      if (prog.closed || (tasks.builtFor(t, session) && !t.repeat)) continue;   // kosmos#10696 part 3, as assigner.hasOpenWork
      if (require('./projects').isSwarmOff(p, session)) continue;
      // kosmos#9513: nothing on it can be looked at before a day to come. `seen.waiting`, for the caller that asked.
      if (require('./checkdates').waitsForADate(t, session, now)) { if (seen) (seen.waiting = seen.waiting || []).push(p.id + '#' + t.number); continue; }
      let postOf;   // kosmos#10696: the room post that may have been the due run, looked up at most once per task
      for (const x of prog.parts) {
        if (x.who !== session || x.closedAt) continue;
        /* When the part came to this agent: moved to it, or created on it (a part added with a who,
           or a task created with one, carries no movedAt). */
        const givenAt = x.movedAt || x.createdAt || t.createdAt || null;
        /* #4787 (10-08 feedback: an hourly check lost results and took a manual rerun): a repeating task here is due (the
           holdsNoWorkNow check above let it through), so the line names the run that is due and how to record it. */
        /* Review 1: the LATEST due slot (what `kosmos task ran` answers and what the reviewer's line names), not the
           first unrun one, which after a long gap is days old; "and earlier ones" when more than one is outstanding. */
        let due = {};
        if (t.repeat) {
          const tr = require('./taskrepeat');
          const slot = tr.dueSlot(t, now);
          /* kosmos#10939 (12-12 feedback: nudged a minute before the agent's own timer for the run): a due slot still inside
             its miss grace is not yet owed. The nudge defers to taskrepeat.missedRuns, as repeatdue.owed does, both for
             whether a run is owed and for which run it names (its lastAt, and "earlier ones" from its count). */
          const missed = slot !== null ? tr.missedRuns(t, now) : null;
          if (slot !== null && (!missed || missed.lastAt === null)) continue;   // repeatdue.owed skips the same
          if (slot !== null) {
            const at = missed.lastAt;
            /* kosmos#5920: the doctrine's per-run deadline for the latest due run, named so a retry that drags on knows
               when to record what it has and move on (taskrepeat.recordBy; none when it has already passed). */
            const by = tr.recordBy(t.repeat, at, now);
            const earlier = missed.count > 1 || missed.more === true;
            due = { dueWords: tr.whenWords(at, now), ...(earlier ? { dueEarlier: true } : {}), ...(by !== null ? { byWords: tr.whenWords(by, now) } : {}) };
            /* kosmos#10696 review 7: with the Prompter on this is the holder's due line, so it asks about a holder's room
               post in the run's window too, as engine/repeatdue.js does with the Prompter off. */
            // Review 8: once per task (not per part), and against the caller's clock.
            if (postOf === undefined) postOf = tr.runPostFor(t, p.id, at, tr.roomPostsOf(p.id), now) || null;
            if (postOf) due.runPost = { id: postOf.id, words: tr.runPostWords(postOf, now, undefined, session) };
          }
        }
        /* #6421 (10-17 feedback: a delivered parent whose subtasks were built, not closed, was nudged with no reason): the
           subtasks' counts, so the line says built ones wait for the person and what is left. */
        /* Not for a repeating task: its subtasks are not counted here (kosmos#10696 part 3: it can be built now, but its line is about the run). */
        if (!tree && !t.repeat) tree = tasks.treeOf(p);
        const k = t.repeat ? { total: 0 } : tree.progress(t.number);
        /* Another open part (someone else's, or nobody's) means the task is not this agent's alone to mark (review 1:
           setBuilt marks the whole task, so "mark it built" would declare a colleague's unfinished part built). */
        /* Its own second part is not another's (review 2), and nor is the part of a colleague who has already marked the
           task built: marking never closes a part, so theirs reads open though they are done (review 3). */
        const markedBy = t.builtAt && Array.isArray(t.builtWho) ? t.builtWho : [];
        const others = prog.parts.some((y) => y.who !== session && !y.closedAt && !markedBy.includes(y.who));
        const checks = Array.isArray(t.doneWhen) ? t.doneWhen.length : 0;
        /* kosmos#8140 follow-up: held subtasks are said even with none built, so an agent nudged about a parent whose open
           pieces are on hold is not left to redo them (nobody is given a held one). */
        const subs = k.total > 0 && (k.built > 0 || Number(k.held) > 0) ? { subs: { done: k.done, built: k.built, held: Number(k.held) || 0, total: k.total, others, checks, ...builtByOf(tree, t, session, tasks) } } : {};
        out.push({ projectId: p.id, project: typeof p.name === 'string' && p.name ? p.name : p.id, n: t.number, sentence: x.sentence || '', givenAt, ...due, ...subs,
          /* kosmos#8067: a mark that does not free this agent (a colleague's, or an unnamed caller's) stays open work on purpose, so the line says it is marked. */
          /* kosmos#10696 part 3: on a repeating task the line is the run's, whoever marked it (review 7: a colleague's mark
             too, since "mark it yourself and Kosmos stops nudging you" is not true while runs come due). */
          ...(t.builtAt && !t.repeat ? { marked: markFacts(t, x, prog.parts, now, tasks) } : {}),
          /* kosmos#8137: the others still to finish, by the rule the screens show. */
          ...(() => {
            const w = tasks.whoIsLeft(t, new Set(Array.isArray(p.agents) ? p.agents : []));
            const also = w ? w.left.filter((n) => n !== session) : [];
            return also.length ? { alsoLeft: also } : {};
          })() });
      }
    }
  }
  return out;
}

/* kosmos#11671 (feedback 12-18 to 12-21): who marked a parent's built subtasks (open, not on hold, marked built, as
   tasks.treeOf counts them), so its line can say by whom and what that covers. builtMine: how many of them this agent
   marked (builtWho names it; builtBy when builtWho is empty). builtOthers: every other name, once, in
   subtask order. builtNoName: how many built subtasks carry a mark that names nobody, or the person's (from the screen). */
function builtByOf(tree, t, session, tasks) {
  let mine = 0;
  let noName = 0;
  const others = [];
  for (const c of tree.under(t.number)) {
    if (!c || tasks.progressOf(c).closed || tasks.isOnHold(c) || typeof c.builtAt !== 'string' || !c.builtAt) continue;
    // As builtunseentell's reviewer line: a mark is said to be agents' only when its last marker named itself (builtBy)
    // and the person has never marked it; then everyone in builtWho marked it.
    const named = typeof c.builtBy === 'string' && c.builtBy && c.builtByPerson !== true && c.builtFreesAll !== true;
    const names = !named ? [] : Array.isArray(c.builtWho) && c.builtWho.length ? c.builtWho : [c.builtBy];
    if (!names.length) noName++;
    if (names.includes(session)) mine++;
    for (const n of names) if (n !== session && typeof n === 'string' && n && !others.includes(n)) others.push(n);
  }
  return { builtMine: mine, builtOthers: others, builtNoName: noName };
}

/* kosmos#11144 (12-14 agent feedback): a task with two or more holders on open parts and a built mark (named or not).
   The facts its line adds, read here so nudgeText stays pure: when it was marked, this agent's own part sentence, the
   other open holders' own part sentences, and the done-when checks still open here. A part has a sentence of its own
   only when addPart added it (addedVia, or any id but 1, for parts stored before addedVia) and its trimmed sentence
   differs from the task's: part 1 is the task itself, and its stored sentence keeps an old title after a rename. A check
   reported unmet and moved to another task is not open here. Fewer than two holders: {}. */
const SHARED_OTHERS_NAMED = 3;
/* A task's done-when checks not reported met here (a check reported unmet and moved to another task is not open
   here), numbered from 1. The idle nudge and the wake reminder (engine/taskwake.js) both read this one. */
function openChecksOf(t, tasks) {
  const results = tasks.checkResultsOf(t) || [];
  return (Array.isArray(t.doneWhen) ? t.doneWhen : []).map((c, i) => ({ n: i + 1, text: typeof c === 'string' ? c : '' }))
    .filter((c, i) => !(results[i] && (results[i].met === true || results[i].movedTo)));
}
/* kosmos#11569: the facts the marked line reads, for one holder's part. The idle nudge and the wake reminder
   (engine/taskwake.js) both build them here, so the two lines say the same about the same mark. */
function markFacts(t, part, parts, now, tasks) {
  return { by: t.builtAt && Array.isArray(t.builtWho) ? t.builtWho : [], checks: Array.isArray(t.doneWhen) ? t.doneWhen.length : 0,
    ...sharedMarkFacts(t, part, parts, now, tasks) };
}
function sharedMarkFacts(t, part, parts, now, tasks) {
  const open = parts.filter((y) => y.who && !y.closedAt);
  if (new Set(open.map((y) => y.who)).size < 2) return {};
  const task = typeof t.sentence === 'string' ? t.sentence.trim() : '';
  const ownOf = (y) => ((y.addedVia || y.id !== 1) && typeof y.sentence === 'string' && y.sentence.trim() && y.sentence.trim() !== task ? y.sentence.trim() : null);
  const ms = Date.parse(t.builtAt);
  const others = open.filter((y) => y.who !== part.who).map((y) => ({ who: y.who, sentence: ownOf(y) })).filter((o) => o.sentence);
  return { shared: {
    atWords: Number.isFinite(ms) ? require('./taskrepeat').whenWords(ms, now) : '',
    own: ownOf(part),
    task,
    otherParts: others.slice(0, SHARED_OTHERS_NAMED),
    otherPartsMore: Math.max(0, others.length - SHARED_OTHERS_NAMED),
    openChecks: openChecksOf(t, tasks),
  } };
}

/* Words people and agents wrote, made safe to type as one line: control characters and double quotes
   out (chat.deliver refuses a control character, which would spend every try), whitespace flattened,
   cut on a character boundary. */
function plainWords(v, cap) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f"]/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(s);
  return chars.length > cap ? chars.slice(0, cap - 3).join('') + '...' : s;
}

/* kosmos#11144: the marked line for a task with two or more holders: who marked it and when, which part is this agent's
   (its own sentence; else the task apart from the others' separate parts; else plainly that there are no separate parts),
   the done-when checks not yet reported met, and the one command, which marks it for this agent only. An unnamed mark
   keeps the #8067 words, with the time and the checks, and promises no end. */
function sharedMarkedLine(s, markedBy, command, stops = ' and Kosmos stops nudging you about it') {
  const when = s.atWords ? ' (' + plainWords(s.atWords, 40) + ')' : '';
  /* Every open check is named: a task holds at most tasks.DONE_WHEN_MAX (3) of them, so the line stays short. */
  const shown = s.openChecks.map((c) => c.n + (c.text ? ' ("' + plainWords(c.text, 60) + '")' : ''));
  const checks = shown.length ? ' Its done-when checks not yet reported met: ' + shown.join(', ') + '.' : '';
  if (!markedBy) {
    return ' It is already marked built' + when + ', but the mark carries no name, so it covers nobody.'
      + (s.own ? ' Your own part, "' + plainWords(s.own, SENTENCE_CAP) + '", is still open.' : '') + checks
      + ' If your part is done, mark it again from your own session ' + command + '.';
  }
  const head = ' It is already marked built by ' + markedBy + when;
  const others = s.otherParts.map((o) => plainWords(o.who, 80) + ' ("' + plainWords(o.sentence, 60) + '")').join(', ')
    + (s.otherPartsMore > 0 ? ' and ' + s.otherPartsMore + ' more' : '');
  const part = s.own
    ? head + ', but that mark covers only ' + markedBy + '. Your own part, "' + plainWords(s.own, SENTENCE_CAP) + '", is still open.'
    : others
      ? head + ', but that mark covers only ' + markedBy + '. Your part is the task as written; the other holders have separate parts of their own: ' + others + '.'
      : head + '. This task has no separate part for each holder, so that mark covers only ' + markedBy + ', and your share is the whole task as written.';
  return part + checks + ' If your part is done too, mark it yourself' + stops + ' ' + command + '.';
}

/* The marked line (kosmos#8067, #11144): `m` as markFacts gives it, or nothing; `id` a project id safe to type, or ''.
   `forWake` (kosmos#11569): the wake reminder leaves out the promise about the idle nudge, which is not what it is. */
function markedLine(m, id, n, { forWake = false } = {}) {
  if (!m) return '';
  const stops = forWake ? '' : ' and Kosmos stops nudging you about it';
  const shared = m.shared || null;
  const markedBy = Array.isArray(m.by) ? plainWords(m.by.map((x) => plainWords(x, 80)).filter(Boolean).join(', '), SENTENCE_CAP) : '';
  const at = id ? id + ' ' + n : '<project-id> <task-number>';
  /* #8464 item 2: with checks, report each (kosmos task check), after which the mark needs no note. */
  const command = m.checks > 0 ? '(kosmos task check ' + at + ' <check-number> met|unmet \'<how you checked it>\', then kosmos task built ' + at + ', with a note saying what is left if a check is not met)'
    : '(kosmos task built ' + at + ' \'<what you finished>\')';   // a note of its own: a bare mark would leave the task saying nothing
  /* A mark with no name came from a caller Kosmos could not identify, which can be this agent, so nothing here says it was
     someone else's, and nothing promises the command ends this: from a pane Kosmos cannot name, it would not. */
  return shared ? sharedMarkedLine(shared, markedBy, command, stops)
    : markedBy
      ? ' It is already marked built by ' + markedBy + ', but that mark does not cover your own part. If your part is done too, mark it yourself' + stops + ' ' + command + '.'
      : ' It is already marked built, but the mark carries no name, so it covers nobody. If your part is done, mark it again from your own session ' + command + '.';
}

function nudgeText(part) {
  /* kosmos#11144: on a shared task the opening quotes the task's own words (the part's when the task has none), and the
     marked line names this agent's own part, named mark or not. */
  const shared = part.marked && part.marked.shared ? part.marked.shared : null;
  const words = plainWords(shared && shared.task ? shared.task : part.sentence, SENTENCE_CAP);
  /* #4771 (review 2): the agent in Josh's 0.7.15 report was nudged here about a project its person had paused in the
     room. Its instructions teach `kosmos project pause` only after they are next re-written, so the nudge, which
     reaches a running agent at exactly that moment, names the verb too. */
  /* Review 3: only an id in the slug set the CLIs take as it is (and at most 80 characters, a cap of this hint's own;
     a longer id just gets no hint), so the hint can never name another
     project; and the hint says the pause must be the person's ask, and that the room is told who paused. */
  // Not all dots: both CLIs refuse such an id (review 4).
  const id = (typeof part.projectId === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(part.projectId) && /[^.]/.test(part.projectId)) ? part.projectId : '';
  /* #4787: a repeating task's due run, named with how to record it, so a missed run is rerun and recorded, not lost. */
  const ran = 'kosmos task ran ' + (id ? id + ' ' + part.n : '<project-id> <task-number>');
  const by = typeof part.byWords === 'string' && part.byWords ? plainWords(part.byWords, 60) : '';
  /* kosmos#10696 review 7: a holder's post in the run's window may have been the run, so it asks, as repeatdue does. */
  const asked = part.runPost && typeof part.runPost.id === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(part.runPost.id) && typeof part.runPost.words === 'string';
  const due = asked && typeof part.dueWords === 'string' && part.dueWords
    ? ' No run is recorded for its scheduled run (' + plainWords(part.dueWords, 60) + '), but ' + part.runPost.words
      /* kosmos#12130 review 3: with no record-by time left, a record made now answers the next slot, so the post is not
         offered as the run. */
      + (by
        ? ' If it was, record it before ' + by + ' with ' + ran + ' --note "the run was ' + part.runPost.id + '".'
          + ' If not, run it now and record it with ' + ran + ', also before ' + by + '.'
        : ' It can no longer be recorded as that run: a run recorded now counts for the next one. Run it now and record it with ' + ran + '.')
      + (part.dueEarlier === true ? ' Earlier runs have not been reported either.' : '')
    : typeof part.dueWords === 'string' && part.dueWords
    ? ' Its scheduled run (' + plainWords(part.dueWords, 60) + ')' + (part.dueEarlier === true ? ', and earlier ones,' : '')
      + ' has not been reported: run it now'
      + (typeof part.byWords === 'string' && part.byWords ? ' (record it before ' + plainWords(part.byWords, 60) + ', ahead of the next one; if it is still going then, stop it, record it as it stands with what stopped it, and start the next)' : '')
      + ', then record it with kosmos task ran '
      + (id ? id + ' ' + part.n : '<project-id> <task-number>') + ' (add --unchanged if it found nothing new).'
    : '';
  const m = part.marked;   // kosmos#8067: when set, the marked line below says what to do about the mark, so the subtask line does not
  /* #6421: a parent whose subtasks are built says why it is still open. Built is waiting for the person to check and
     close, not unfinished; with nothing below left unfinished, the next step is the parent's own mark. */
  const s = part.subs;
  const sub = s && (s.built > 0 || Number(s.held) > 0)
    ? (() => {
      /* kosmos#8140: held subtasks are said apart: an agent is never told to finish what is on hold (no one is given it). */
      const held = Number(s.held) || 0;
      const left = s.total - s.done - s.built - held;   // built never counts a closed or held subtask (tasks.treeOf isBuilt)
      const are = (c) => (c === 1 ? ' is' : ' are');
      /* kosmos#8140 follow-up: none built, some held: the held ones first (what the agent must not take up), then what is
         left. No built arm applies, so nothing here says to mark the parent built. */
      if (s.built === 0) return ' ' + held + ' of its ' + s.total + ' subtasks' + are(held) + ' on hold'
        + (left > 0 ? '; ' + left + are(left) + ' not finished' : '') + '.';
      /* kosmos#11671: by whom (only when every built subtask's mark names someone), and (unless the task's own mark
         line follows, which says what a mark covers) that a colleague's mark on a subtask is not this agent's part of
         the task. */
      const others = Array.isArray(s.builtOthers) ? s.builtOthers.map((n) => plainWords(n, 80)).filter(Boolean) : [];
      const names = others.slice(0, 3).concat(others.length > 3 ? [(others.length - 3) + ' more'] : []);
      const whom = (Number(s.builtMine) > 0 ? ['you'] : []).concat(names);
      const by = whom.length && !(Number(s.builtNoName) > 0) ? ' by ' + (whom.length === 1 ? whom[0] : whom.slice(0, -1).join(', ') + ' and ' + whom[whom.length - 1]) : '';
      const covers = others.length && !m ? ' A mark on a subtask covers that subtask only, so your own part of this task is still open.' : '';
      const waiting = ' built' + by + ', waiting for the person to check and close ' + (s.built === 1 ? 'it' : 'them');
      if (left > 0 || held > 0) return ' ' + s.built + ' of its ' + s.total + ' subtasks' + are(s.built) + ' built' + by + ', waiting for the person; '
        + [left > 0 ? left + are(left) + ' not finished' : '', held > 0 ? held + are(held) + ' on hold' : ''].filter(Boolean).join(', ') + '.' + covers;
      const all = ' Every subtask under it is closed or built (' + s.built + are(s.built) + waiting + ')';
      if (m) return all + '.';
      if (s.others === true) return all + ', and another part of it (someone else\'s, or nobody\'s) is still open, so it is not yours alone to mark built.' + covers;
      /* In brackets, so a full stop after it is not copied into the command (as setBuilt's own example; review 1). */
      /* "When", not "if": the fixed "Pick it up" follows, so the two read as one order of work (review 2). */
      /* #8464 item 2: with checks, each is reported first (kosmos task check), and then the mark needs no note. */
      const where = id ? id + ' ' + part.n : '<project-id> <task-number>';
      return all + ', so when your own part of it is done, ' + (s.checks > 0 ? 'report each check (kosmos task check ' + where + ' <check-number> met|unmet \'<how you checked it>\') and ' : '')
        + 'mark it built (kosmos task built ' + where + ')' + (s.checks > 0 ? ', with a note saying what is left if a check is not met' : '') + '.';   // a note only asked for with checks (review 3)
    })()
    : '';
  /* kosmos#8067 (11-05 feedback): an agent told "open work" about a task it could see marked built read it as a nudge about
     finished work, and each new stall repeated it. The mark is on the task and the work is per part (assigner.hasOpenWork), so
     this agent's part really is open: the line says so and names the one command that ends it. Names as the record holds them. */
  const marked = markedLine(m, id, part.n);
  const alsoLeft = Array.isArray(part.alsoLeft) ? plainWords(part.alsoLeft.map((n) => plainWords(n, 80)).filter(Boolean).join(', '), SENTENCE_CAP) : '';
  const others = alsoLeft ? ' Each agent on it marks its own part; also still to finish: ' + alsoLeft + '.' : '';
  return 'Kosmos here, from the Prompter: you have been idle while you still have open work: task #' + part.n
    + (words ? ' "' + words + '"' : '') + ' in ' + plainWords(part.project, SENTENCE_CAP) + '.' + due + sub + marked + others + ' Pick it up, or if you are waiting on something, '
    /* #5318: two states, two machines. blocked is a wait nobody chases (another agent, a deploy, a review); only
       needs_you is escalated (recommender.js, after its grace). Offering blocked alone sent person-blocked work there,
       where it went inert (0.7.22, a real install). The question is in SINGLE quotes: unquoted, a ? stops zsh with "no
       matches found" and an apostrophe opens a quote, and double quotes are kept to the two around the task sentence. */
    + 'say so: on another agent, a deploy or a review, kosmos report blocked --on <what> --owner <who>; '
    + 'on a person (a decision, a meeting, an answer), kosmos report needs_you \'<your question>\', which Kosmos follows up and blocked never is'
    /* kosmos#9810 piece 4: a task waiting on the person is parked on THEM, where it shows in what is waiting on them and
       this nudge skips it (openParts skips any task tasks.isOnHold reads as held). The flag existed and nothing an agent read named it.
       kosmos#9871: also a task that waits on someone outside Kosmos, whom only the person can reach: an agent kept
       addressing them in a room, where nobody could receive it, and the task looked like an agent yet to answer. */
    + (id ? '; when this task cannot go on until they decide or do something only they can, or until someone outside Kosmos answers (no room or message reaches that someone), park it on them: kosmos task hold ' + id + ' ' + part.n + ' --for-you --because \'<what you need from them>\'' : '')
    /* #6683: an agent told to hold a task wrote "on hold" into its title, which nothing reads, and was nudged again;
       the held state it asked for exists. Named here, where an agent meets the nudge. */
    + (id ? '. Only if your person asked to hold this task (a plain hold, not waiting on them): kosmos task hold ' + id + ' ' + part.n + ' (Kosmos then stops nudging you about it)' : '')
    + (id ? '. Only if your person asked (in the room or to you) to pause this project: kosmos project pause ' + id + ' (the room is told you paused it)' : '');
}

/* A card the nudge may type into: the Assigner's own idleCard (ours, idle, not a paused swarm). */
function nudgeableCard(a) {
  return require('./assigner').idleCard(a);
}

/*
 * One agent's decision. card: its roster card; parts: openParts(); entry: its book entry;
 * now: epoch ms; intervalMs: the Prompter's interval; ask: its toAsk entry ({ session, from, to }).
 * Returns { act: 'none' | 'nudge', because, part? }.
 */
function plan(card, parts, entry, now, intervalMs, ask) {
  if (entry && entry.nudgedAt != null) return { act: 'none', because: 'already nudged in this stall' };
  if (entry && Number.isInteger(entry.tries) && entry.tries >= MAX_TRIES) return { act: 'none', gaveUp: true, because: 'gave up after ' + MAX_TRIES + ' tries that reached nothing' };   // #5154 slice B: gaveUp lets the sweep surface this on the board
  if (!nudgeableCard(card)) return { act: 'none', because: 'not an idle card of ours' };
  if (!ask || ask.to !== 'idle') return { act: 'none', because: 'the Prompter did not read it as idle' };
  if (ask.from === 'working') return { act: 'none', because: 'went idle this interval; asked at the next one' };
  if (!Array.isArray(parts) || !parts.length) return { act: 'none', because: 'nothing open to do now in a live project (the Assigner\'s lane, or a check whose day has not come)' };
  const fresh = parts.some((x) => { const at = Date.parse(x.givenAt); return Number.isFinite(at) && now - at < intervalMs; });
  if (fresh) return { act: 'none', because: 'was given work within the last interval' };
  return { act: 'nudge', because: 'idle past the interval with open work', part: parts[0] };
}

/*
 * One pass, run by the Prompter's tick. o = { toAsk, next (heartbeat's record map), roster,
 * projects, book (Map session -> entry), sent (array of epoch ms, the board-wide log), now,
 * intervalMs, limit ({ on, perHour }), deliver(session, text, roster), DELIVERY, log }.
 * Returns { results }. Never throws.
 */
function sweepOnce(o) {
  const results = [];
  try {
    if (!o || !Array.isArray(o.roster)) return { results, skipped: 'roster unreadable' };
    const book = o.book instanceof Map ? o.book : new Map();
    const sent = Array.isArray(o.sent) ? o.sent : [];
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const intervalMs = Number.isFinite(o.intervalMs) && o.intervalMs > 0 ? o.intervalMs : 15 * 60 * 1000;
    const next = o.next instanceof Map ? o.next : new Map();
    const say = (r) => { if (typeof o.log === 'function') { try { o.log(r); } catch { /* never breaks a pass */ } } };
    // #5154 slice B: the give-up SIGNAL to the board (ownbounds), SEPARATE from `say`/`log` (which stays the
    // deliberate once-at-give-up stdout line, never per-sweep). `bound` fires every sweep the agent is given up,
    // so the board's staleness clock stays fresh; it writes no stdout. Optional: unset in tests and anywhere not wired.
    const bound = typeof o.bound === 'function' ? o.bound : null;
    releaseClosed(book, next);
    // The board-wide hour, for Agent Communication's limit.
    while (sent.length && now - sent[0] >= HOUR_MS) sent.shift();
    const cap = o.limit && o.limit.on === true && Number.isInteger(o.limit.perHour) ? o.limit.perHour : Infinity;
    const cards = new Map(o.roster.filter((a) => a && a.sessionName).map((a) => [a.sessionName, a]));
    for (const ask of Array.isArray(o.toAsk) ? o.toAsk : []) {
      const session = ask && ask.session;
      const card = session && cards.get(session);
      if (!card) continue;
      const display = plainWords(card.name || session, 80);
      // One agent's failure is recorded and the pass goes on to the next agent.
      try {
        const seen = {};
        let parts = openParts(session, o.projects, now, seen);
        /* kosmos#9513: a task the agent was waiting on has something to do again (its day came, or its checks or parts
           changed): it is nudged about THAT task, once, though its stall (one nudge each) never ended. Other work given
           meanwhile keeps the stall's rule, and the tries already spent stay spent. */
        let entry = book.get(session);
        if (seen.waiting && !parts.length) { book.set(session, { ...(entry || { nudgedAt: null, tries: 0 }), waited: seen.waiting }); continue; }
        if (entry && entry.waited) {
          const { waited, ...rest } = entry;
          const back = parts.filter((x) => waited.includes(x.projectId + '#' + x.n));
          if (back.length) { entry = { ...rest, nudgedAt: null }; book.set(session, entry); parts = [...back, ...parts.filter((x) => !back.includes(x))]; }
        }
        if (seen.waiting && entry) { entry = { ...entry, waited: seen.waiting }; book.set(session, entry); }
        const p = plan(card, parts, entry, now, intervalMs, ask);
        // #5154 slice B: the nudge gave up (tries exhausted). Signal the board via `bound` (not `say`), so the
        // give-up surfaces on the card without the sweep otherwise just `continue`-ing past it, and without a
        // per-sweep stdout line. Gated on `card.state === 'idle'` (like firstreply): a nudge give-up only applies
        // to an idle agent, so this avoids writing a record for a spent-but-working agent that isMoot would just
        // clear (churn with no push). `bound` fires every idle sweep it stays given up, keeping the clock fresh.
        if (p.gaveUp && bound && card.state === 'idle') { try { bound(session, p.because); } catch { /* best-effort: a board-signal failure never breaks the sweep */ } }
        if (p.act !== 'nudge') continue;
        /* kosmos#9810 piece 3: when the agent also owes its person a reply, this one nudge says so, and its delivery spends
           the later-reply reminder's slot, so a stalled agent is not sent two messages for one stall. Optional deps. */
        let lo = null;
        if (typeof o.owed === 'function') { try { lo = o.owed(session); } catch { lo = null; } }
        const fr = lo && lo.state === 'owes' && Number.isFinite(Date.parse(lo.heardAt)) ? require('./firstreply-nudge') : null;
        // Round 3: only when the reminder itself is due now (its bound, cap and schedule), so a reminder just sent is not
        // repeated by this nudge, and old chatter is not raised here and put back on the schedule.
        // No book, no line: it could not be spent. Round 7: an agent that never replied is the first-contact reminder's and
        // the later one's (which wait on each other); the nudge carries no owed line for it, so it cannot race them.
        const owes = Boolean(fr && o.laterBook instanceof Map && !lo.neverReplied && fr.laterGate(o.laterBook, session, lo, now).due);
        const text = nudgeText(p.part) + (owes ? fr.laterLine(lo, now) : '');
        if (sent.length >= cap) { say({ name: display, session, act: 'held', because: 'Agent Communication\'s limit of ' + cap + ' an hour is reached' }); continue; }
        let state = null;
        let held = false;
        let heldBy = null;   // #4588 ask 3: which hold, so the log does not say "quota" for the Gemini limit
        try { const r = o.deliver(session, text, o.roster); state = r && r.state; held = Boolean(r && r.held === true); heldBy = r && (r.heldFor === 'signin' ? 'signin' : r.heldBy); }
        catch (err) { state = 'threw: ' + String((err && err.message) || err); }
        /* #4588 PR B: held (the shared Google quota, the Gemini cap, #5743 an answer awaited on its screen, or #5805 a usage limit), nothing typed: no try is spent and nothing counts toward the hour. */
        if (held) { results.push({ session, name: display, act: heldBy === 'input' ? 'input-held' : heldBy === 'menu' ? 'menu-held' : heldBy === 'signin' ? 'signin-held' : heldBy === 'limit' ? 'limit-held' : 'quota-held', delivered: false, delivery: state, because: p.because + (heldBy === 'input' ? '; held while its input box holds text not yet sent (#6249)' : heldBy === 'cap' ? '; held by a working-at-once limit you set' : heldBy === 'menu' ? '; held while it waits for an answer on its screen' : heldBy === 'signin' ? '; held while it is signed out (#5948)' : heldBy === 'limit' ? '; held while it is out of usage (#5805)' : '; held on the shared Google quota'), task: p.part.n }); continue; }
        const D = o.DELIVERY || {};
        const delivered = D.PLACED != null && state === D.PLACED;
        const mayHaveReached = delivered || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
        const tries = ((entry && Number.isInteger(entry.tries)) ? entry.tries : 0) + 1;
        book.set(session, { nudgedAt: mayHaveReached ? now : null, tries, delivery: state, ...(seen.waiting ? { waited: seen.waiting } : {}) });
        if (mayHaveReached) sent.push(now);
        if (mayHaveReached && owes) { fr.laterSpend(o.laterBook, session, lo, now); if (typeof o.persistLater === 'function') { try { o.persistLater(); } catch { /* best-effort */ } } }
        results.push({ session, name: display, act: 'nudge', delivered, delivery: state, because: p.because, task: p.part.n, ...(owes ? { owedReply: true } : {}) });
        // Logged when it may have reached the pane, on the first try, and when given up on (firstreply-nudge's rule).
        if (mayHaveReached || tries === 1 || tries >= MAX_TRIES) say({ name: display, session, act: 'nudge', delivered, delivery: state, because: p.because + ' (task #' + p.part.n + ')' });
      } catch (err) {
        results.push({ session, name: display, act: 'error', because: String((err && err.message) || err) });
      }
    }
  } catch { /* never throws: a pass is best-effort */ }
  return { results };
}

/* #4544 (Josh): the person's check-in lists only real stalls, not every idle agent: an agent in toAsk
   that still holds an open task in a live project (openParts, the nudge's own rule), or one that is
   signed out or has lost its connection. Those two stay whatever they hold: engine/heartbeat.js asks
   about them because they have no other path to the person. */
const BROKEN = new Set(['auth_failed', 'connection_lost']);
function realStalls(toAsk, projects, now = Date.now()) {
  return (Array.isArray(toAsk) ? toAsk : []).filter((n) => n && typeof n.session === 'string'
    && (BROKEN.has(n.to) || openParts(n.session, projects, now).length > 0));
}

/* Drop the book entry of every stall the Prompter's record says has closed (worked again, or reported
   blocked), so its next stall can be nudged. Run on every tick, gated or not. */
function releaseClosed(book, next) {
  if (!(book instanceof Map)) return;
  const rec = next instanceof Map ? next : new Map();
  for (const session of [...book.keys()]) {
    const r = rec.get(session);
    if (!r || r.open !== true) book.delete(session);
  }
}

/*
 * Everything the Prompter's tick does after heartbeat.step (server.js calls only this). o = {
 *   setting ({ on, intervalMinutes }), roster (the board's, null on a read failure), outcome (heartbeat.step's),
 *   readProjects(), shouldWrite(on, roster), write(list) (prompternudge's), allowed() (live execution),
 *   env, readLimit(), limitDefaults, book, sent, now, deliver, DELIVERY, log }.
 * The person's list: written when shouldWrite says so, filtered to real stalls; if the projects cannot be
 * read it is written whole (too many check-ins, never real ones hidden). The agent's nudge: only with the
 * Prompter on, live execution allowed and the brake off; an unreadable roster or projects nudges nobody
 * (sweepOnce refuses the roster, and no projects means no open parts).
 * Returns { written: list | null, nudged: sweepOnce's results | null }. Never throws.
 */
function prompterTick(o) {
  const out = { written: null, nudged: null };
  try {
    const setting = (o && o.setting) || { on: false };
    const toAsk = (o.outcome && Array.isArray(o.outcome.toAsk)) ? o.outcome.toAsk : [];
    // Nothing stalled means nothing to filter or nudge, so the projects are read only when there is.
    let records = null;
    if (toAsk.length) { try { const r = o.readProjects(); records = Array.isArray(r) ? r : null; } catch { records = null; } }
    if (o.shouldWrite(setting.on, o.roster)) {
      const shown = records ? realStalls(toAsk, records, Number.isFinite(o.now) ? o.now : Date.now()) : toAsk;
      try { o.write(shown); out.written = shown; } catch { /* best-effort */ }
    }
    // A closed stall frees its agent even while the nudge is off, so the next stall after it is nudged.
    if (o.outcome && o.outcome.next instanceof Map) releaseClosed(o.book, o.outcome.next);
    let allowed = false;
    try { allowed = o.allowed() === true; } catch { allowed = false; }
    if (setting.on === true && nudgeEnabled(allowed, o.env)) {
      let limit = { ...(o.limitDefaults || { on: true, perHour: 20 }) };
      try { const l = o.readLimit(); if (l && typeof l === 'object') limit = l; } catch { /* keep the default, which is on */ }
      out.nudged = sweepOnce({
        toAsk, next: o.outcome.next, roster: o.roster, projects: records, book: o.book, sent: o.sent,
        now: Number.isFinite(o.now) ? o.now : Date.now(), intervalMs: Number(setting.intervalMinutes) * 60 * 1000, limit,
        deliver: o.deliver, DELIVERY: o.DELIVERY, log: o.log, bound: o.bound,   // #5154 slice B: give-up -> board
        owed: o.owed, laterBook: o.laterBook, persistLater: o.persistLater,   // kosmos#9810 piece 3
      }).results;
    }
  } catch { /* never throws into the tick */ }
  return out;
}

/* THE one "does the agent nudge run" rule: live execution allowed and the operator brake off. */
function nudgeEnabled(allowed, env) {
  return allowed === true && (env || process.env).AGENT_WORKFORCE_AGENT_NUDGE_OFF !== '1';
}

module.exports = { markFacts, markedLine, openChecksOf, plan, openParts, realStalls, releaseClosed, prompterTick, plainWords, nudgeText, nudgeableCard, sweepOnce, nudgeEnabled, MAX_TRIES, HOUR_MS };
