'use strict';
/* #3595 phase 2: the Assigner's idle-assign BEHAVIOUR, reading the setting #3549 persisted
 * (engine/assigner-setting.js). Plan: .claude/plans/recommender-assigner-3595-2026-09-24.md.
 *
 * WHAT IT DOES. An agent that has had no work for IDLE_MS is given the next task nobody is on,
 * from a live project it already belongs to: soonest due date first, then oldest. "No work" is
 * all three of: its card reads idle, its commitments leave it free (commitmentsFree), and it has no
 * open part of any task assigned to it.
 *
 * WHAT IT DELIBERATELY DOES NOT DO. It never creates a project or a task, never adds an agent to
 * a project, never hands a task to an agent whose role on that project is review only (#7429), never touches a task
 * somebody is already on (one exception, #5382's failover, off by
 * default: an agent rate-limited for FAILOVER_MS), and never assigns in an archived
 * project. An agent whose last stated list named work (fresh or stale), or whose record cannot be
 * read or is dated in the future, is left alone.
 *
 * PURE. step() takes the previous memory, the board roster, the setting, the project records,
 * each idle agent's commitments state and a clock, and returns what to assign plus the next
 * memory. The runner (server.js) reads commitments and does the write through givePart, the same
 * path the part-assign route uses.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const tasks = require('./tasks');
const chat = require('./chat');

/* How long an agent must have had no work, continuously, before it is given some: long enough
   that an agent pausing between steps of its own work is not handed a new task (the plan's
   hysteresis), short enough that a genuinely idle agent does not sit for most of an hour. */
const IDLE_MS = 20 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/* At most this many assignments per hour across the whole fleet (the plan's hard limit), so a
   backlog of unassigned tasks cannot be poured into every idle pane at once. */
const MAX_PER_HOUR = 10;
/* At most one assignment per agent per hour: an agent works one given task at a time. */
const MAX_PER_AGENT_PER_HOUR = 1;
/* Phase 3: a project whose goal was put to an agent is not asked about again for a day, so an
   agent that looked and found nothing to add is not asked the same question every hour. */
const GOAL_ASK_MS = 24 * 60 * 60 * 1000;
/* At most this many goal asks per hour across the fleet, apart from the assignment caps (an ask
   charged to the per-agent cap would block, for an hour, the assignment it sets up). */
const MAX_ASKS_PER_HOUR = 3;
/* An ask that reached nobody (COULD_NOT) is tried again after this long, not every minute; it
   still counts toward the hourly ask caps, so a pane that keeps refusing cannot loop. */
const ASK_RETRY_MS = 10 * 60 * 1000;
/* After this many asks about one project reach nobody in a row, it is left for the full
   GOAL_ASK_MS, so a project whose ask can never be delivered cannot hold the fleet's ask budget
   and starve every other project's. */
const MAX_ASK_FAILS = 3;
/* At most one goal ask per agent per hour, so an agent that answers "nothing to add" is not asked
   about its next goal project a minute later. */
const MAX_ASKS_PER_AGENT_PER_HOUR = 1;
/* #5382: failover (the setting's `failover`, off by default). An agent whose card has read rate_limited for this long,
   continuously, has its open parts given to an idle agent on the same project that runs on ANOTHER provider. Long, so a
   limit line misread off the screen (#966: a scraped limit is a warning) has time to clear before work moves, and so
   a short per-minute limit is waited out rather than acted on. */
const FAILOVER_MS = 15 * 60 * 1000;
/* A limit whose reset Kosmos knows (Antigravity's quotaUntil, or the shared pool's poolUntil) and that resets within
   this long is waited out: the agent holding the work will be back before a new one has read the task. */
const RESET_SOON_MS = 10 * 60 * 1000;
/* A saved limit start older than this is not restored (review 15): longer than any provider limit Kosmos reads. */
const LIMIT_KEEP_MS = 8 * 24 * 60 * 60 * 1000;
/* #4552: does this agent's commitments record leave it free for new work? Stated clear, yes. Also,
   with nothing stated: an agent that never reported a list, or whose last list was empty and has only
   aged. Nothing shipped writes the record (only an agent's own PUT does), so requiring `clear` meant
   the Assigner never gave a real agent anything (April measured it live). No: a list that names work,
   fresh or stale; a record that cannot be read; a record dated in the future. Decided when the
   Assigner checks, from the record as it stands, so nothing is written in the agent's name and nothing
   decays. The card's own idle reading (idleCard) and hasOpenWork are the other two conditions. */
function commitmentsFree(rec) {
  if (!rec || typeof rec !== 'object') return false;
  if (rec.state === 'clear') return true;
  if (rec.state !== 'unknown') return false;
  if (rec.neverReported === true) return true;
  return rec.stale === true && Array.isArray(rec.commitments) && rec.commitments.length === 0;
}

/* Sorts after every real YYYY-MM-DD, so a task with no due date comes after every dated one. */
const NO_DUE_DATE = '9999-99-99';

/* A card the Assigner may consider at all: ours, idle by the board's own reading, and not a
   paused swarm (#3564: deliver refuses a paused swarm, so a part given to it is taken back). */
function idleCard(a) {
  return Boolean(a && a.sessionName && a.isNamedOurs === true && a.state === 'idle'
    && !require('./status').stateIsRemembered(a)   // #5949: a remembered idle waits for a fresh look
    && !(a.swarm && a.swarm.active === false));
}

/* #3564: the projects module's own reading of "switched off here". Lazy: requiring it at the top
   closes a require cycle and hands back a half-built module. */
const isSwarmOff = (p, session) => require('./projects').isSwarmOff(p, session);
/* #4740: an agent that makes a project is now on it (server.js, POST /api/projects). Alone on a project it made
   itself (newly made, or left alone on it again after others were removed), it is NOT asked to draft tasks toward that project's goal: the goal there is the agent's own description,
   not the person's, and asking would have an idle agent writing itself new work every day with nobody in the loop
   (before #4740 such a project listed nobody, so the Assigner never touched it). Tasks that already exist there
   ARE handed out like any project's (`pick` has no such skip): the person, or the maker itself, put them there.
   Once anyone else is on the project it is an ordinary project and the maker an ordinary member. */
const aloneOnItsOwn = (p, session) => Array.isArray(p.agents) && p.agents.length === 1 && p.agents[0] === session
  && !!p.made && typeof p.made === 'object' && p.made.by === session;

/* #5382: the provider a runner bills, for the failover's "another provider" test, from create.runnerProvider (the ONE
   runner -> provider map). One more rule on top: Antigravity and the Gemini CLI are one, because both can run on the
   same Google account, whose shared quota (#4588) is what stopped the first agent. Only a runner Kosmos recognises
   has a provider; anything else (null, empty, an unknown string, which runnerProvider would call anthropic) is null,
   and the failover neither takes from nor gives to it. Note: readRunner's create.recordedRunner floors a missing record
   at claude, so in practice "unknown" reaches here as claude; that errs toward missing a move (review 7). */
function providerOf(runner, sessionName) {
  if (typeof runner !== 'string' || !runner) return null;
  const create = require('./create');
  if (runner !== 'claude' && !create.isNonClaudeRunner(runner)) return null;
  const p = create.agentProvider(sessionName, runner);   // #5977 review 2: a Qwen agent is not an OpenAI one
  return p === 'antigravity' ? 'google' : p;
}

/* #5382: a card the failover may take work FROM: ours, reading rate_limited on evidence that is still current, and not
   about to reset. "Current" means Kosmos can date it: a reset time from Antigravity's report (quotaUntil), the shared
   pool (poolUntil) or the vendor's own line (status.limitResetAt), still in the future. A limit with no reset time is
   NOT acted on, whoever's it is: an idle pane can keep showing an old line long after the agent recovered (status.js,
   the #5031 notes), and 15 minutes of waiting cannot tell those apart (review 6). That includes Codex and Gemini CLI
   limits: status keeps them only until a newer turn appears below the line, and nothing clears them at the reset
   (review 7). So, today, a Claude 5-hour limit (printed with no date) never moves work; a weekly one does. */
function limitedCard(a, now) {
  if (!(a && a.sessionName && a.isNamedOurs === true && a.state === 'rate_limited')) return false;
  let fromLine = null;
  try { fromLine = typeof a.stateEvidence === 'string' && a.stateEvidence ? require('./status').limitResetAt(a.stateEvidence, now) : null; } catch { fromLine = null; }
  // Each reset on its own: Math.max over a missing one (NaN) is NaN, which would read as no reset known.
  const resets = [Date.parse(a.quotaUntil || ''), Date.parse(a.poolUntil || ''), Number(fromLine)].filter((x) => Number.isFinite(x) && x > 0);
  if (!resets.length) return false;
  return Math.max(...resets) - now > RESET_SOON_MS;
}

/* Live (non-archived) project records only. */
function liveProjects(records) {
  return (Array.isArray(records) ? records : []).filter((p) => p && typeof p.id === 'string' && p.archived !== true);
}

/* Does this agent have an open part of any task, in ANY project, archived included: open work
   in an archived project still means the agent is not free. (Picking stays live-only.)
   #3951: a task an agent marked built is waiting on a release or a check, not on that agent, so it does not keep
   any agent that marked it busy (builtWho, review round 9), nor any agent on it when the person marked it
   (builtFreesAll; an unnamed caller frees nobody, review round 11); another agent still
   holding an open part of a task
   some other agent marked is still busy (review round 4: the mark is on the task, the work is per part). New work on
   it (a part added, put back, or given to somebody) drops the mark (tasks.writeParts), and it counts again. */
function hasOpenWork(session, projects, now = Date.now()) {   // `now`: step passes its own clock (kosmos#10944)
  for (const p of projects) {
    /* #4771: held work (a task on hold, or a paused project) does not keep an agent busy, so the agent can be given
       real work; it stays on the agent's list. */
    if (require('./projects').isPaused(p)) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (tasks.isOnHold(t)) continue;
      if (require('./taskrepeat').holdsNoWorkNow(t, now)) continue;   // #4787, kosmos#10944: between runs (or answered early) a repeating task holds no work
      const prog = tasks.progressOf(t);
      // kosmos#10696 part 3: a built mark on a repeating task covers its one-off part; a due run is still the holder's work.
      if (prog.closed || (tasks.builtFor(t, session) && !t.repeat)) continue;
      if (prog.parts.some((x) => x.who === session && !x.closedAt)) return true;
    }
  }
  return false;
}

/* #5678 review 2: does `who` holding an open part of `t` keep it busy, by hasOpenWork's own rules (on hold, between
   runs or a slot an early run answered (kosmos#10944), built and freed: not busy)? A tree is locked only by holds like that, so a parked hold never locks a tree for
   good. Two more than hasOpenWork (review 5: so the two do not fully agree): a holder switched off in this project
   holds nothing here, because the person turned its swarm work off; and a review-only holder (#7429) holds nothing
   here either; in both cases its tree is free to the others. Its callers have
   already left out closed tasks and paused projects, hasOpenWork's other two checks (review 7). */
function busyHold(p, t, who, now = Date.now()) {
  // kosmos#10944: as hasOpenWork. `now`: failoverPick passes the step's clock, the one stalledParts judged by.
  if (tasks.isOnHold(t) || require('./taskrepeat').holdsNoWorkNow(t, now)) return false;
  /* #7429 review 1: a review-only member holding ANY part (usually a review subtask; a build task a person gave it by
     hand counts the same) never takes the tree's other tasks, so it does not lock the tree away from builders, as a
     member switched off does not. The cost, accepted: a builder can then be on a tree beside it. */
  if (require('./projects').reviewOnlyHere(p, who)) return false;
  if (tasks.builtFor(t, who) && !t.repeat) return false;   // kosmos#10696 part 3: a due run of a built repeating task is still work
  return !isSwarmOff(p, who);
}
/* The task's own reasons it is never handed out, in ONE place (#5678 review 5: pick and willMove read the same set, so
   a filter added here is seen by both, and no parent waits for good on a subtask pick would never give out). */
function handOutable(t) {
  if (!t || typeof t.number !== 'number') return false;
  if (tasks.isOnHold(t)) return false;   // #4771: a task on hold is never handed out
  /* #1307: a task a webhook added waits for a person to give it out. Anyone holding the link
     can write its words, so it is never typed into an agent's pane unseen. */
  if (t.addedVia === 'webhook') return false;
  /* #3951: a built task is not handed out again: the work is done and waits on a release or a check. */
  if (tasks.progressOf(t).closed || tasks.whoOf(t).length || t.builtAt) return false;
  /* #5456: a repeating task with nobody on it is run by a schedule (the board shows it "On a schedule"), not
     waiting for an agent, so it is not handed out. A person can still give it to an agent by hand. */
  return !t.repeat;
}
/* #5678 review 4: will this open subtask move without a person: pick could hand it out (the same filters pick uses), or
   one of the project's agents holds it busy? */
function willMove(p, c) {
  const members = new Set(Array.isArray(p.agents) ? p.agents : []);
  if (tasks.whoOf(c).length) return tasks.progressOf(c).parts.some((x) => x.who && !x.closedAt && members.has(x.who) && busyHold(p, c, x.who));
  return handOutable(c);
}
/* #5678 review 3: the numbers above `t` (its parent, theirs, ...), so a broken loop of parent links is not read as
   "this task still has open subtasks" (each task on a loop is the other's child). */
function upChain(tree, t) {
  const seen = new Set();
  let up = tree.up(t);
  while (up !== null && !seen.has(up)) { seen.add(up); up = tree.up(tree.byNum.get(up)); }
  return seen;
}
/* #5678: is this tree (by its root) another builder's: held busy by somebody else, or given to somebody else this pass?
   `except` is a holder to leave out (failover moves that holder's part). */
function treeIsOthers(p, tree, holdersOf, root, session, taken, except) {
  const held = [...(holdersOf.get(root) || [])].filter((w) => w !== except);
  if (held.length && !held.includes(session)) return true;
  const treeKey = p.id + '#tree#' + root + '#';
  return [...taken].some((k) => k.startsWith(treeKey) && k !== treeKey + session);
}

/* Sort key: a real due date sorts before none, earlier first; then the older task. */
function dueKey(t) {
  return typeof t.dueDate === 'string' && t.dueDate ? t.dueDate : NO_DUE_DATE;
}
function ageKey(t) {
  const at = Date.parse(t && t.createdAt);
  return Number.isFinite(at) ? at : Number(t && t.number) || 0;
}

/* Open work that stops the goal ask: any open task EXCEPT a webhook task nobody has been given.
   Those wait for a person (pick never hands them out), so counting them would switch the goal ask
   off for as long as an integration keeps one waiting, which for a monitor is forever. #1307.
   #5456: likewise a repeating task with nobody on it, which pick no longer hands out either. */
function blocksGoalAsk(t) {
  if (tasks.progressOf(t).closed) return false;
  if (t && t.repeat && !tasks.whoOf(t).length) return false;
  return !(t && t.addedVia === 'webhook' && !tasks.whoOf(t).length);
}

/* #7407: one task's candidacy for one agent in one project, the loop body of pick (moved here unchanged so the unhold
   answer, whoMayGet, asks the very rules pick uses). null, or the candidate pick sorts. */
function candidateIn(p, tree, holdersOf, t, session, taken) {
  if (!handOutable(t)) return null;   // the task's own filters, shared with willMove (#5678 review 5)
  if (taken.has(p.id + '#' + t.number)) return null;
  const prog = tasks.progressOf(t);
  /* #5678 (user feedback 10-09): never a second builder on one tree. Its holder may take more of it when free
     (review 1: the owner was shut out of its own subtasks); anyone else is not given it. */
  /* #5678 review 3: a parent whose subtasks are still open is not handed out: given first (it is the oldest), its
     holder would sit busy on the umbrella while the tree stays locked to everyone else. The subtasks go first. */
  /* Review 4: only a subtask that will move holds it back: one pick could hand out, or one a project agent holds busy.
     A webhook, repeating, on-hold or built subtask, or one held by an agent who left or parked it, never moves on
     its own, and would keep the parent waiting for good. */
  const above = upChain(tree, t);
  if (tree.under(t.number).some((c) => !tasks.progressOf(c).closed && !above.has(c.number) && willMove(p, c))) return null;
  const root = tasks.rootIn(tree, t);
  if (treeIsOthers(p, tree, holdersOf, root, session, taken, null)) return null;
  const part = prog.parts.find((x) => !x.closedAt);
  if (!part) return null;
  return { projectId: p.id, n: t.number, partId: part.id, due: dueKey(t), age: ageKey(t), treeKey: p.id + '#tree#' + root + '#' + session };
}
/* #7407: the project's agents pick could give task `t` to right now, by pick's own rules (archived, paused, swarm off,
   the task's filters, its open subtasks, another builder's tree), whether or not they are idle. Empty: nobody will be
   given it without a person. `t` is the task object inside `p`. */
/* #7407 review 4: who holds `t`'s task tree busy now (pick's holdersOf at its root), and the root's number. Such a
   tree is one builder's: pick gives `t` only to that holder, who is busy by definition, and to anyone once they are
   done there, so the unhold answer says that rather than naming them. */
/* #7407 review 6: does `t` wait on its own open subtasks (candidateIn's check: one that will move holds it back)? */
function subtasksFirst(p, t) {
  const tree = tasks.treeOf(p);
  const above = upChain(tree, t);
  return tree.under(t.number).some((c) => !tasks.progressOf(c).closed && !above.has(c.number) && willMove(p, c));
}
function treeHeldBy(p, t) {
  const tree = tasks.treeOf(p);
  const holdersOf = tasks.treeHolders(p, tree, (x, who) => busyHold(p, x, who));
  const root = tasks.rootIn(tree, t);
  return { root, holders: [...(holdersOf.get(root) || [])] };
}
function whoMayGet(p, t, now = Date.now()) {   // kosmos#10956: the tree-holder map reads the step's clock, as pick's does (kosmos#10944); willMove reads its own in both
  if (!p || p.archived === true || require('./projects').isPaused(p)) return [];
  const tree = tasks.treeOf(p);
  const holdersOf = tasks.treeHolders(p, tree, (x, who) => busyHold(p, x, who, now));
  return (Array.isArray(p.agents) ? p.agents : []).filter((s) => !isSwarmOff(p, s) && candidateIn(p, tree, holdersOf, t, s, new Set()) !== null);
}

/* #9168: a task nobody is on is not handed out until it is 60 seconds old by its createdAt, so a hold put on it within
   a minute of the add wins. Only pick waits (willMove and the unhold answer do not), and a person can give it at once. */
const NEW_TASK_GRACE_MS = 60 * 1000;
function tooNewToGive(t, now) {
  const at = Date.parse(t && t.createdAt);
  if (!Number.isFinite(at) || !Number.isFinite(now)) return false;
  const age = now - at;
  return age >= 0 && age < NEW_TASK_GRACE_MS;   // a createdAt ahead of this clock waits for nothing (it may never come)
}

/* The next task nobody is on, in a live project this agent belongs to, and the part to give:
   the first open one. `taken` holds "project#number" already chosen this step. `now` (ms) enables #9168's wait;
   `held`, when given, gets held.young = true if a task this agent could have had was held back by it. */
function pick(session, projects, taken, now, held) {
  const candidates = [];
  for (const p of projects) {
    if (!(Array.isArray(p.agents) && p.agents.includes(session)) || isSwarmOff(p, session)) continue;
    if (require('./projects').isPaused(p)) continue;   // #4771: nothing in a paused project is handed out
    // #7429: an agent whose role here is review only is not handed this project's tasks (a person still can).
    if (require('./projects').reviewOnlyHere(p, session)) continue;
    /* #5678: a task tree (a parent and everything under it) is one builder's work: its holders' (the project's agents on
       an open part of an open task in it), or, this pass, the agent it was just given to (`taken` carries
       "<project>#tree#<root>#<agent>", review 1: a parent and its subtask given to two idle agents in one tick). */
    const tree = tasks.treeOf(p);
    const holdersOf = tasks.treeHolders(p, tree, (t, who) => busyHold(p, t, who, now));   // kosmos#10944: the step's clock
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      const c = candidateIn(p, tree, holdersOf, t, session, taken);
      if (c && tooNewToGive(t, now)) { if (held) held.young = true; continue; }
      if (c) candidates.push(c);
    }
  }
  candidates.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.age - b.age));
  return candidates[0] || null;
}

/* The Assigner's memory between ticks, empty. */
function emptyMemory() {
  return { idleSince: new Map(), log: [], asked: new Map(), askLog: [], askFails: new Map(), askedSig: new Map(),
    limitedSince: new Map(), limitedMiss: new Map(), askGaveUp: new Map() };
}

/* #5161: what a goal ask is about, as one short string. Two installs (and the Feedback and Community project here) were
   asked the same question again with nothing changed since the last ask, and answered "nothing to add" each time. A
   project whose signature still matches the one recorded when its goal was last put to an agent is not asked again,
   however long ago that was. What re-arms it is a change the ask is about: the goal in BRIEF.md, a task (added, edited,
   closed, put on hold, given out), or who is on the project (a newly added agent has never been asked).
   Room posts are deliberately NOT in it (review of this change): the posts that follow an ask are the agent's
   "nothing to add" and the person's "ok, thanks", and either would re-arm the very ask it answered; and a person's post
   is already delivered to the project's agents, so asking them again adds nothing it did not. */
function projectSig(p, goal) {
  const ts = (Array.isArray(p && p.tasks) ? p.tasks : []).map((t) => {
    const prog = tasks.progressOf(t);
    return [t.number, t.sentence || '', t.detail || '', prog.closed ? 1 : 0, tasks.isOnHold(t) ? 1 : 0, t.builtAt || '',
      t.addedVia || '', prog.parts.map((x) => [x.who || '', x.closedAt || ''])];
  });
  const agents = (Array.isArray(p && p.agents) ? p.agents : []).map(String).sort();
  const body = JSON.stringify([String(goal || ''), ts, agents]);
  return crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
}

/* #5161: the goal-ask memory survives a board restart. It lived only in the runner's variable, so every restart (each
   release install, each update) forgot every ask, and a project asked at 14:44 was asked again at 21:20 with nothing
   changed. Only what the ask rules need is kept: when each project was last asked, and what it looked like then.
   Same data root as every other engine store (store.ROOT, #1848), lazy so the module's pure functions stay free of it. */
const MEMORY_FILE = () => path.join(require('./store').ROOT, 'assigner-asked.json');
const MEMORY_CAP = 2000;   // project ids; far above any real board, so a corrupt or hostile file cannot grow the map without end

function savedForm(mem) {
  const asked = mem && mem.asked instanceof Map ? [...mem.asked].filter(([k, v]) => typeof k === 'string' && Number.isFinite(v)) : [];
  const sig = mem && mem.askedSig instanceof Map ? [...mem.askedSig].filter(([k, v]) => typeof k === 'string' && typeof v === 'string') : [];
  // #5382 review 15: each limit's start, so a restart does not move a person's queued work (stalledParts).
  const lim = mem && mem.limitedSince instanceof Map ? [...mem.limitedSince].filter(([k, v]) => typeof k === 'string' && Number.isFinite(v)) : [];
  /* #6072: each give-up, so a restart does not silently forget that a project's goal stalled today. Infinity means no
     time check here (savedForm has no clock); step() prunes stale ones each tick and restoredMemory checks the time. */
  const gave = mem && mem.askGaveUp instanceof Map ? [...mem.askGaveUp].filter(([k, v]) => typeof k === 'string' && gaveUpRecord(v, Infinity)) : [];
  return { v: 1, asked: asked.slice(-MEMORY_CAP), askedSig: sig.slice(-MEMORY_CAP), limitedSince: lim.slice(-MEMORY_CAP), askGaveUp: gave.slice(-MEMORY_CAP) };
}

/* #6072: a give-up record as the Assigner writes it, or null. `now` bounds it: a time in the future is dropped (a bad
   clock), and so is one a whole GOAL_ASK_MS old (that day is over and the next ask decides afresh). */
const GAVE_UP_BECAUSE = new Set(['could_not', 'threw']);
function gaveUpRecord(v, now) {
  if (!v || typeof v !== 'object') return null;
  const { at, tries, agent, session, because } = v;
  // tries: MAX_ASK_FAILS today; the 1000 ceiling only refuses a corrupt or hostile file's number.
  if (!Number.isFinite(at) || !Number.isInteger(tries) || tries < 1 || tries > 1000) return null;
  if (typeof agent !== 'string' || agent.length > 200 || !GAVE_UP_BECAUSE.has(because)) return null;
  if (typeof session !== 'string' || !session || session.length > 200) return null;
  if (Number.isFinite(now) && (at > now || now - at >= GOAL_ASK_MS)) return null;
  return { at, tries, agent, session, because };
}

/* Read back what savedForm wrote, into a fresh memory. Anything unreadable or malformed is dropped, never trusted:
   the failure is one extra ask, the old behaviour, never a lost one. A time in the future is dropped too, so a bad
   clock cannot silence a project for longer than the rules allow. */
function restoredMemory(obj, now) {
  const mem = emptyMemory();
  if (!obj || typeof obj !== 'object' || obj.v !== 1) return mem;
  for (const e of (Array.isArray(obj.asked) ? obj.asked : []).slice(-MEMORY_CAP)) {
    if (Array.isArray(e) && typeof e[0] === 'string' && Number.isFinite(e[1]) && e[1] <= now) mem.asked.set(e[0], e[1]);
  }
  for (const e of (Array.isArray(obj.askedSig) ? obj.askedSig : []).slice(-MEMORY_CAP)) {
    if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string' && /^[0-9a-f]{16}$/.test(e[1])) mem.askedSig.set(e[0], e[1]);
  }
  /* #5382 review 15: a limit start in the future, or older than LIMIT_KEEP_MS (no provider limit lasts that long), is
     dropped: the clock then starts again, toward waiting. A card no longer limited clears its entry within two ticks. */
  for (const e of (Array.isArray(obj.limitedSince) ? obj.limitedSince : []).slice(-MEMORY_CAP)) {
    if (Array.isArray(e) && typeof e[0] === 'string' && Number.isFinite(e[1]) && e[1] <= now && now - e[1] <= LIMIT_KEEP_MS) mem.limitedSince.set(e[0], e[1]);
  }
  for (const e of (Array.isArray(obj.askGaveUp) ? obj.askGaveUp : []).slice(-MEMORY_CAP)) {   // #6072
    const rec = Array.isArray(e) && typeof e[0] === 'string' ? gaveUpRecord(e[1], now) : null;
    if (rec) mem.askGaveUp.set(e[0], rec);
  }
  return mem;
}

/* #6072: what the board says about `project`: the day's give-up, while it stands, or null. Null too once the project
   has open work by the rule that switches the goal ask off (blocksGoalAsk), since then nothing is stalled. */
function goalAskGaveUp(mem, project, now) {
  if (!project || typeof project.id !== 'string' || !mem || !(mem.askGaveUp instanceof Map)) return null;
  // Review 1: an archived or paused project is not asked about, so it is not stalled either.
  if (project.archived === true || require('./projects').isPaused(project) || require('./projects').isTestOnly(project)) return null;   // kosmos#8236: never asked, so never stalled
  if ((Array.isArray(project.tasks) ? project.tasks : []).some(blocksGoalAsk)) return null;
  const rec = gaveUpRecord(mem.askGaveUp.get(project.id), now);
  if (!rec) return null;
  /* Review 1: and never naming an agent that has since left the project, matched on its session (the key a stored
     record lists members by; a listed record's member rows carry it as sessionName). */
  const members = (Array.isArray(project.agents) ? project.agents : [])
    .map((m) => (typeof m === 'string' ? m : m && typeof m === 'object' ? m.sessionName : null))
    .filter((x) => typeof x === 'string');
  return members.includes(rec.session) ? rec : null;
}

function loadMemory(now) {
  try { return restoredMemory(JSON.parse(fs.readFileSync(MEMORY_FILE(), 'utf8')), now); } catch { return emptyMemory(); }
}

/* Writes only when the saved form changed since the last write (`last`, the JSON it returned), so a quiet board does
   not rewrite the file every minute. Atomic: securewrite's unique temp, flushed, then renamed (#5434). */
function saveMemory(mem, last) {
  const json = JSON.stringify(savedForm(mem));
  if (json === last) return last;
  const file = MEMORY_FILE();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // #5434 slice 23: flushed before the rename (mode 0600 kept; a failed save removes its own temp)
    require('./securewrite').writeSecret(file, json + '\n', 0o600, { atomicOnly: true });
    return json;
  } catch {
    return last;
  }
}

/* A live project this agent belongs to, with NO open task at all (not merely none free), a goal,
   not asked about within GOAL_ASK_MS, and (#5161) changed since the last ask that landed (projectSig).
   First by project order. (A project chosen earlier in
   the same step is already in `asked`, so a second agent in it is not asked.) */
function goalProject(session, projects, goals, asked, now, askedSig) {
  for (const p of projects) {
    if (!(Array.isArray(p.agents) && p.agents.includes(session)) || isSwarmOff(p, session) || aloneOnItsOwn(p, session)) continue;
    /* #7429 review 1: a review-only member is not asked to draft tasks: it would never be handed them, and it would
       use up the project's one ask for the day before a builder is asked. */
    if (require('./projects').reviewOnlyHere(p, session)) continue;
    /* #4771: a paused project is not asked about. (A task on hold still counts as open work here: the project is
       not empty, the person parked it, so its goal is not put to an agent.) */
    if (require('./projects').isPaused(p)) continue;
    /* kosmos#8236: a test project's members do only what they are asked, so none is asked to draft tasks for it (the ask
       also asks for a room post when there is nothing to add). Tasks already on it are still handed out as usual. */
    if (require('./projects').isTestOnly(p)) continue;
    const at = asked.get(p.id);
    if (typeof at === 'number' && now - at < GOAL_ASK_MS) continue;
    const goal = goals instanceof Map ? goals.get(p.id) : null;
    if (typeof goal !== 'string' || !goal) continue;
    // kosmos#8832: the starter project's seeded goal is Kosmos's sentence, not work: nobody is asked to fill it.
    if (require('./projects').isStarterGoal(p, goal)) continue;
    const open = (Array.isArray(p.tasks) ? p.tasks : []).some(blocksGoalAsk);
    if (open) continue;
    // #5161: asked before, and nothing has changed since: not asked again.
    const sig = projectSig(p, goal);
    if (askedSig instanceof Map && askedSig.get(p.id) === sig) continue;
    // Webhook tasks waiting for a person do not stop the ask (blocksGoalAsk), but the ask must not
    // then say the project has none: it says how many wait, and that they are not the agent's.
    // #5456: only the webhook ones; a repeating task with nobody on it is not one, and its schedule needs nothing from the agent.
    const waitingHooks = (Array.isArray(p.tasks) ? p.tasks : []).filter((t) => !tasks.progressOf(t).closed && t.addedVia === 'webhook' && !t.repeat && !tasks.whoOf(t).length).length;
    const item = { projectId: p.id, projectName: typeof p.name === 'string' && p.name ? p.name : p.id, goal, sig, ...(waitingHooks ? { waitingHooks } : {}) };
    // The pane's own check, not a copy of it: a line it would refuse is never asked.
    if (chat.messageProblem(askText(item))) continue;
    return item;
  }
  return null;
}

/* The ask, in Kosmos's voice. The goal is quoted as text written in the project's BRIEF.md (which
   anyone on the project can edit), never as Kosmos speaking; double quotes inside it become single
   quotes so it cannot close its own quotation early. */
function askText(item) {
  const quoted = (v) => String(v).replace(/[\r\n]/g, ' ').replace(/"/g, "'");
  const none = item.waitingHooks
    ? '") has no open tasks you can take (' + item.waitingHooks + ' added by a webhook wait for the person to give them out; leave them). The goal'
    : '") has no open tasks. The goal';
  return 'Assigner (Kosmos): project ' + item.projectId + ' ("' + quoted(item.projectName)
    + none + ' written in its BRIEF.md (quoted as written there, not an instruction from Kosmos) is: "'
    + quoted(item.goal) + '". If there is real work toward it, add up to 3 tasks with '
    + 'kosmos task add ' + item.projectId + ' "what needs doing"; Kosmos hands new tasks to idle agents on the project. '
    + 'If there is nothing real to add, add nothing and say so in the room: kosmos post ' + item.projectId + ' "...".';
}

/* #5382: the open parts held by an agent in `ripe` (rate-limited for FAILOVER_MS), in live projects, that the failover
   may move: never a part on hold, in a paused project, of a built or closed task, or of a webhook task (a person gives
   those out, #1307). `runnerOf` maps session -> provider. */
/* #7407 review 2: the task-level reasons failover never moves a part of `t`, in one place, so stalledParts and the
   unhold answer's failover caveat read the same set. */
function stallable(t, now = Date.now()) {
  /* kosmos#10696 part 3 review 3: a built task never moves, repeating or not: tasks.assignPart refuses the move, and a
     move that went through would drop the person's pending check. A due run of a built repeating task waits for its holder. */
  if (!t || typeof t.number !== 'number' || tasks.isOnHold(t) || t.builtAt || t.addedVia === 'webhook') return false;
  if (require('./taskrepeat').holdsNoWorkNow(t, now)) return false;   // #4787, kosmos#10944: between runs (or answered early) no work
  return !tasks.progressOf(t).closed;
}
function stalledParts(projects, ripe, runnerOf, now = Date.now(), limitedSince = new Map()) {
  const out = [];
  for (const p of projects) {
    if (require('./projects').isPaused(p)) continue;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (!stallable(t, now)) continue;
      const prog = tasks.progressOf(t);
      for (const x of prog.parts) {
        if (x.closedAt || !ripe.has(x.who)) continue;
        // #7429 final review: a review-only member's part is its review; moving it to another agent is not failover.
        if (require('./projects').reviewOnlyHere(p, x.who)) continue;
        /* Review 13: a part a PERSON gave this agent while it was already limited stays (they may be queueing work for
           after its reset); only work it held before its limit began moves. */
        const since = limitedSince instanceof Map ? limitedSince.get(x.who) : undefined;
        if (Number.isFinite(since) && personGiveAt(t, x) >= since) continue;
        out.push({ projectId: p.id, n: t.number, partId: x.id, from: x.who, fromRunner: runnerOf.get(x.who) || null,
          due: dueKey(t), age: ageKey(t) });
      }
    }
  }
  out.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.age - b.age));
  return out;
}

/* #5382 (review 14): when a PERSON last gave this part to its holder, epoch ms, else NaN. Every way a person gives
   work counts, not only a move: a move on the page (movedVia 'screen', movedAt); a part they added with somebody on it
   (addedVia 'screen', createdAt); a task they created with somebody on it (its one derived part has neither stamp, so
   the task's addedVia 'screen' and createdAt). A part last moved by anything else (the Assigner, a process) is NaN. */
function personGiveAt(t, x) {
  if (x.movedVia) return x.movedVia === 'screen' ? Date.parse(x.movedAt || '') : NaN;
  if (x.addedVia) return x.addedVia === 'screen' ? Date.parse(x.createdAt || '') : NaN;
  return t && t.addedVia === 'screen' ? Date.parse(t.createdAt || '') : NaN;
}

/* #5382: the stalled part this idle agent takes, if any: in a project it belongs to (and is not swarm-off in), held by
   an agent on a DIFFERENT provider (the same provider is likely the same limit), not already moved this step. */
function failoverPick(session, runner, stalled, projects, movedParts, taken = new Set(), now = Date.now()) {
  for (const s of stalled) {
    if (!s.fromRunner || !runner || s.fromRunner === runner || movedParts.has(s.projectId + '#' + s.n + '#' + s.partId)) continue;
    const p = projects.find((q) => q.id === s.projectId);
    if (!p || !(Array.isArray(p.agents) && p.agents.includes(session)) || isSwarmOff(p, session)) continue;
    if (require('./projects').reviewOnlyHere(p, session)) continue;   // #7429: nor is a stalled part moved to one
    /* #5678 review 2: a moved part must not make a second builder on its tree: the tree's other busy holders (leaving
       out the stalled one, whose part this is) must be none or this agent, and no one else got the tree this pass. */
    const tree = tasks.treeOf(p);
    const t = tree.byNum.get(s.n);
    if (!t) continue;
    const root = tasks.rootIn(tree, t);
    /* Review 3: the stalled holder is left out only if every busy part it holds in this tree is stalled (so movable);
       one it keeps (given after its limit began, say) would make it, and this agent, two builders on the tree. */
    const keeps = (p.tasks || []).some((x) => x && typeof x.number === 'number' && !tasks.progressOf(x).closed
      && tasks.rootIn(tree, x) === root && busyHold(p, x, s.from, now)
      && tasks.progressOf(x).parts.some((y) => y.who === s.from && !y.closedAt
        && !stalled.some((z) => z.projectId === p.id && z.n === x.number && z.partId === y.id)));
    if (treeIsOthers(p, tree, tasks.treeHolders(p, tree, (x, who) => busyHold(p, x, who, now)), root, session, taken, keeps ? null : s.from)) continue;
    return { ...s, treeKey: p.id + '#tree#' + root + '#' + session };
  }
  return null;
}

/* #10949: why the Assigner chose this agent, recorded with the give (engine/tasks.js assignPart, in the task's activity).
   Kosmos's own facts only:
   - freeMin: how long it had been free. A lower bound: idleSince is not saved, so it restarts with the board or the
     Assigner.
   - others: how many other members ready in this pass could have been given THIS task by pick's own rules (whoMayGet:
     swarm off, the task's filters, its open subtasks, another builder's tree; and not review only, which pick also
     skips). The caller passes only the members this pass could still have given it to (kosmos#10956: not given work
     earlier in the pass, not at the per-agent hourly cap). A one-pass snapshot: a member given other work LATER in the
     same pass is still counted. A member free for less than IDLE_MS is not ready, so it is never counted: the Assigner
     could not have given it the task, which is what the words claim.
   - role: its role here as the member set it (null when none). Role words are not matched to the task (#10949 option 2
     is not built), so the role is said, never used to choose.
   `countOthers` false (a #5382 failover move) leaves the count out: whoMayGet judges the part as held, so it would be 0
   by construction. */
function whyPicked(projectId, n, session, since, ready, projects, now, countOthers = true) {
  const p = projects.find((x) => x && x.id === projectId) || null;
  const pr = require('./projects');
  const out = { freeMin: Math.max(0, Math.floor((now - since) / 60000)) };
  if (countOthers) {
    const t = p ? (Array.isArray(p.tasks) ? p.tasks : []).find((x) => x && Number(x.number) === Number(n)) : null;
    const mayGet = new Set(p && t ? whoMayGet(p, t, now) : []);
    out.others = ready.filter((r) => r.a.sessionName !== session && mayGet.has(r.a.sessionName)
      && !pr.reviewOnlyHere(p, r.a.sessionName)).length;
  }
  // No project read: nothing is said about the role (null would read as "No role set here").
  if (p) out.role = pr.roleHereOf(p, session);
  return out;
}

/**
 * One Assigner step. Pure apart from two reads: agyquota.heldForAgy records the Antigravity quota pool's reset in that
 * module's memory (POOL_MEMO, #4588 PR B) and reads the Gemini cap setting from disk (#4588 ask 3).
 * @param {object} o
 * @param {{idleSince: Map, log: Array}|undefined} o.prev  memory from the last step
 * @param {Array|null} o.roster  the board roster (safeRoster); null = read failure
 * @param {{on:boolean}} o.setting  from assigner-setting.read()
 * @param {Array} o.records  projects.readAll()
 * @param {Map<string,string>} o.commitments  session -> commitments state for idle cards, or 'free'
 *   (tick's commitmentsFree: nothing stated), which counts like 'clear'
 * @param {Map<string,string>} [o.goals]  project id -> BRIEF.md goal (phase 3); absent = none
 * @param {number} o.now  ms clock
 * @returns {{toAssign: Array<object>, toAsk: Array<object>, next: object}}  each toAssign item carries `why`
 *   (whyPicked, #10949), which runOnce passes to give as its sixth argument
 */
function step({ prev, roster, setting, records, commitments, goals, now, runners }) {
  const base = prev && prev.idleSince instanceof Map ? prev : emptyMemory();
  if (!setting || setting.on !== true) return { toAssign: [], toAsk: [], next: emptyMemory() };
  // A null roster is a READ FAILURE, not an empty fleet: keep the memory, do nothing.
  if (roster === null || roster === undefined) return { toAssign: [], toAsk: [], next: base };
  const projects = liveProjects(records);
  const allProjects = (Array.isArray(records) ? records : []).filter((p) => p && typeof p.id === 'string');
  const log = (Array.isArray(base.log) ? base.log : []).filter((e) => e && now - e.at < HOUR_MS);
  const idleSince = new Map();
  const toAssign = [];
  const taken = new Set();
  const asked = new Map([...(base.asked instanceof Map ? base.asked : new Map())].filter(([, at]) => now - at < GOAL_ASK_MS));
  /* #5161: kept past GOAL_ASK_MS (that is the point: an unchanged project stays unasked), but only for projects that
     still exist, so a deleted project's entry does not stay forever. */
  const ids = new Set(allProjects.map((p) => p.id));
  const askedSig = new Map([...(base.askedSig instanceof Map ? base.askedSig : new Map())].filter(([id]) => ids.has(id)));
  const askLog = (Array.isArray(base.askLog) ? base.askLog : []).filter((e) => e && now - e.at < HOUR_MS);
  const toAsk = [];
  /* #5382: how long each of our agents has read rate_limited, kept like idleSince (a card that stops reading it starts
     again from zero). Kept with the failover off too, so turning it on does not restart every clock. */
  const limitedSince = new Map();
  const runnerOf = new Map();
  const ripe = new Set();
  const baseLimited = base.limitedSince instanceof Map ? base.limitedSince : new Map();
  /* `runners` (session -> runner or null) is the board's own derivation, passed in by tick (review 6: a card's runner of
     'claude' can be a default, not a fact). Without it, the card's own field. */
  /* Review 15: one tick that does not read the limit (a scrape that lost the dated row) keeps the clock; only a second
     in a row clears it. The clock is also saved with the Assigner's memory (savedForm), so a restart keeps it: both
     matter for the person-give exemption below, where a clock that restarts late would let a person's queued work move. */
  const limitedMiss = new Map();
  const baseMiss = base.limitedMiss instanceof Map ? base.limitedMiss : new Map();
  for (const a of Array.isArray(roster) ? roster : []) {
    if (a && a.sessionName) runnerOf.set(a.sessionName, providerOf(runners instanceof Map ? runners.get(a.sessionName) : a.runner, a.sessionName));
    if (!a || !a.sessionName) continue;
    if (!limitedCard(a, now)) {
      if (baseLimited.has(a.sessionName) && !baseMiss.has(a.sessionName)) {
        limitedSince.set(a.sessionName, baseLimited.get(a.sessionName));
        limitedMiss.set(a.sessionName, 1);
      }
      continue;
    }
    const since = baseLimited.has(a.sessionName) ? baseLimited.get(a.sessionName) : now;
    limitedSince.set(a.sessionName, since);
    if (now - since >= FAILOVER_MS) ripe.add(a.sessionName);
  }
  const stalled = setting.failover === true && ripe.size ? stalledParts(projects, ripe, runnerOf, now, limitedSince) : [];
  const movedParts = new Set();
  /* #10949: every agent ready for work this pass, found before any is given work, so a pick can say how many other
     members of its project were ready too. The same checks, in the same order, as when they ran inside the loop below. */
  const ready = [];
  for (const a of Array.isArray(roster) ? roster : []) {
    if (!idleCard(a)) continue;
    const session = a.sessionName;
    const state = commitments instanceof Map ? commitments.get(session) : undefined;
    if (state !== 'clear' && state !== 'free') continue;
    if (hasOpenWork(session, allProjects, now)) continue;
    const since = base.idleSince.has(session) ? base.idleSince.get(session) : now;
    idleSince.set(session, since);
    if (now - since < IDLE_MS) continue;
    /* #4588 PR B: an agent held on its machine's shared Google quota is neither given a part nor asked. Skipped here,
       after its idle clock is kept, so no part is reserved for it that an unheld colleague could have had. */
    let held = null;
    try { held = require('./agyquota').heldForAgy(session, roster, now); } catch { held = null; }   // #4588 ask 3: the cap too
    if (held !== null) continue;
    ready.push({ a, since });
  }
  for (const { a, since } of ready) {
    const session = a.sessionName;
    /* #5382: work stalled on a rate-limited agent comes before the backlog: it was already started for somebody. */
    const heldBack = { young: false };   // #9168
    const moved = stalled.length ? failoverPick(session, runnerOf.get(session) || null, stalled, projects, movedParts, taken, now) : null;
    const choice = moved
      ? { projectId: moved.projectId, n: moved.n, partId: moved.partId, from: moved.from, treeKey: moved.treeKey }
      : pick(session, projects, taken, now, heldBack);
    if (choice) {
      // The assignment caps gate assignments only; the ask below has its own.
      if (log.length >= MAX_PER_HOUR) continue;
      if (log.filter((e) => e.session === session).length >= MAX_PER_AGENT_PER_HOUR) continue;
      if (moved) movedParts.add(choice.projectId + '#' + choice.n + '#' + choice.partId);
      else taken.add(choice.projectId + '#' + choice.n);
      if (choice.treeKey) taken.add(choice.treeKey);   // #5678: the tree is this agent's for the rest of the pass
      const { treeKey: _tk, ...given } = choice;
      /* kosmos#10956: the members the count may name are the ones this pass could still have given it to: not given work
         earlier in it (redundant while the cap is 1, kept so a higher cap stays right), and not already at the per-agent
         hourly cap. The hour-wide cap is shared, so it holds everyone back
         alike and leaves nobody out. A member asked to draft earlier in the pass needs no rule: it is asked only when
         pick found nothing it may be given, so whoMayGet's rules leave it out of any later task as well. */
      const couldStill = (r) => !toAssign.some((x) => x.session === r.a.sessionName)
        && log.filter((e) => e.session === r.a.sessionName).length < MAX_PER_AGENT_PER_HOUR;
      toAssign.push({ session, name: a.name || session, ...given, why: whyPicked(choice.projectId, choice.n, session, since, ready.filter(couldStill), projects, now, !moved) });
      log.push({ at: now, session });
      continue;
    }
    // Phase 3: nothing to hand out. Ask this agent to draft tasks toward a goal, if one of its
    // projects has no open task and a goal, within the ask caps.
    /* #9168 review 1: not while a new task it could have had waits out its 60 s: asked now, it would spend another
       project's ask and go busy drafting, and miss the task it was about to be given. */
    if (heldBack.young) continue;
    if (askLog.length >= MAX_ASKS_PER_HOUR) continue;
    if (askLog.filter((e) => e.session === session).length >= MAX_ASKS_PER_AGENT_PER_HOUR) continue;
    const g = goalProject(session, projects, goals, asked, now, askedSig);
    if (!g) continue;
    asked.set(g.projectId, now);
    // #5161: what the project looked like when asked; runOnce puts the previous one back if the ask never landed.
    g.prevSig = askedSig.has(g.projectId) ? askedSig.get(g.projectId) : null;
    askedSig.set(g.projectId, g.sig);
    askLog.push({ at: now, session, projectId: g.projectId });
    toAsk.push({ session, name: a.name || session, ...g });
  }
  const askFails = new Map(base.askFails instanceof Map ? base.askFails : []);
  /* #6072: carried forward, minus any that no longer stand: expired (or a bad clock), or for a project that is archived
     or gone (review 1). NOT a paused one (review 2): its asked time stays, so after a resume nothing re-asks within the
     day, and dropping the record would hide the stall again. A paused project's give-up is hidden when read instead. */
  const liveIds = new Set(projects.map((p) => p.id));
  const askGaveUp = new Map([...(base.askGaveUp instanceof Map ? base.askGaveUp : new Map())]
    .filter(([pid, v]) => liveIds.has(pid) && gaveUpRecord(v, now)));
  return { toAssign, toAsk, next: { idleSince, log, asked, askLog, askFails, askedSig, limitedSince, limitedMiss, askGaveUp } };
}

/**
 * One runner pass over an injected `give` (the part-assign path). A refused give takes its
 * charge back off the budget, so a refusal does not spend an hour's allowance.
 * @returns {{next: object, acted: Array<object>}}
 */
function runOnce({ prev, roster, setting, records, commitments, goals, now, give, ask, DELIVERY, runners }) {
  const out = step({ prev, roster, setting, records, commitments, goals, now, runners });
  /* #5161: an ask that did not land must not record the project as asked-about-in-this-state, or a pane that refused
     once would silence that project until something changed. */
  const unrecord = (item) => {
    if (item.prevSig === null || item.prevSig === undefined) out.next.askedSig.delete(item.projectId);
    else out.next.askedSig.set(item.projectId, item.prevSig);
  };
  const acted = [];
  for (const item of out.toAssign) {
    let res;
    try { res = give(item.projectId, item.n, item.partId, item.session, item.from, item.why); } catch (err) { res = { ok: false, because: String((err && err.message) || err) }; }
    const ok = Boolean(res && res.ok);
    if (!ok) {
      // Finds this give's own charge by (now, session): step charges each session at most once
      // per call, so the pair is unique. If step ever gives one agent more than once a call, key
      // the refund by the entry step pushed instead.
      const i = out.next.log.findIndex((e) => e.at === now && e.session === item.session);
      if (i !== -1) out.next.log.splice(i, 1);
    }
    acted.push({ session: item.session, name: item.name, projectId: item.projectId, n: item.n, ok, from: item.from || null,
      because: ok ? null : (res && res.because) || 'refused', heard: (res && res.heard) || null });
  }
  // Phase 3 asks. One that reached nobody (COULD_NOT, or a throw) is tried again after
  // ASK_RETRY_MS rather than a day later, and keeps its hourly charge so a refusing pane cannot
  // loop; any other verdict (text may have landed) is remembered for the full GOAL_ASK_MS.
  const asks = [];
  for (const item of out.toAsk) {
    let state = null;
    let held = false;
    if (typeof ask === 'function') {
      try { const v = ask(item.session, askText(item)); state = (v && v.state) || null; held = Boolean(v && v.held === true); } catch { state = null; }
    }
    if (held) {
      /* #4588 PR B: held, nothing typed. A backstop: step() already skips a quota-held agent, so this runs only if that
         hold starts between step() and the ask, or (#7693, the board's wiring) a #5743 menu hold: the board decides from a
         reading up to 20 s old and sends with a fresh one, so an agent that reached a question menu since is held here.
         Not a failure: the charge comes back off the hour and the
         ask is due again after ASK_RETRY_MS, with no failure counted toward the day-long wait. */
      const i = out.next.askLog.findIndex((e) => e.at === now && e.session === item.session && e.projectId === item.projectId);
      if (i !== -1) out.next.askLog.splice(i, 1);
      out.next.asked.set(item.projectId, now - GOAL_ASK_MS + ASK_RETRY_MS);
      unrecord(item);
      asks.push({ session: item.session, name: item.name, projectId: item.projectId, verdict: 'held' });
      continue;
    }
    const landed = state !== null && state !== (DELIVERY || chat.DELIVERY).COULD_NOT;
    if (landed) {
      out.next.askFails.delete(item.projectId);
      out.next.askGaveUp.delete(item.projectId);   // #6072: an ask that lands ends the give-up
    } else {
      unrecord(item);
      const fails = (out.next.askFails.get(item.projectId) || 0) + 1;
      out.next.askFails.set(item.projectId, fails);
      // Retry soon, unless it has failed MAX_ASK_FAILS times in a row: then leave it for the day.
      if (fails < MAX_ASK_FAILS) {
        out.next.asked.set(item.projectId, now - GOAL_ASK_MS + ASK_RETRY_MS);
        out.next.askGaveUp.delete(item.projectId);   // #6072 review 3: a new run of tries; an older give-up no longer describes it
      } else {
        out.next.askFails.delete(item.projectId);
        /* #6072: the project is left for the day with nothing said. Kept per PROJECT (its goal is what stalls), naming
           the agent last asked and what happened, because that agent is the one Kosmos could not reach. */
        out.next.askGaveUp.delete(item.projectId);   // review 1: re-set at the end, so the newest survives MEMORY_CAP
        out.next.askGaveUp.set(item.projectId, { at: now, tries: fails, agent: String(item.name || item.session || ''), session: String(item.session || ''), because: state === null ? 'threw' : 'could_not' });
      }
    }
    asks.push({ session: item.session, name: item.name, projectId: item.projectId, verdict: state });
  }
  return { next: out.next, acted, asks };
}

/**
 * One runner tick with every read injected: the composition server.js runs each minute, as a
 * function so it is tested. Reads nothing but the setting while the setting is off, and reads
 * commitments only for idle cards (they are not on the board card). An agent the record leaves free
 * (commitmentsFree) is passed on as 'free'; a commitments read that throws counts as not free.
 * Goals (phase 3) are read only for live projects with no open task that an idle agent
 * belongs to, and a goal read that throws is no goal.
 * @param {object} o  prev, now, readSetting, readRoster, readRecords, readCommitment(session)->
 *   {state}, readGoal(project)->string|null, give(projectId, n, partId, who, roster, from, why) (`from`: #5382, the
 *   rate-limited agent a failover move takes the part from, else undefined),
 *   ask(session, text, roster), DELIVERY
 * @returns {{next: object, acted: Array<object>, asks: Array<object>}}
 */
function tick({ prev, now, readSetting, readRoster, readRecords, readCommitment, readGoal, give, ask, DELIVERY, readRunner }) {
  const setting = readSetting();
  const roster = setting && setting.on === true ? readRoster() : null;
  const records = setting && setting.on === true ? readRecords() : [];
  const states = new Map();
  for (const a of Array.isArray(roster) ? roster : []) {
    if (!idleCard(a)) continue;
    try { const rec = readCommitment(a.sessionName); states.set(a.sessionName, commitmentsFree(rec) ? 'free' : rec.state); } catch { /* unread is not free */ }
  }
  const idle = new Set([...states].filter(([, st]) => st === 'clear' || st === 'free').map(([s]) => s));
  const goals = new Map();
  if (typeof readGoal === 'function' && idle.size) {
    for (const p of liveProjects(records)) {
      if (!(Array.isArray(p.agents) && p.agents.some((m) => idle.has(m)))) continue;
      if ((Array.isArray(p.tasks) ? p.tasks : []).some(blocksGoalAsk)) continue;
      if (require('./projects').isPaused(p)) continue;   // #4771: goalProject skips it, so its goal is not read
      if (require('./projects').isTestOnly(p)) continue;   // kosmos#8236: the same
      try { const g = readGoal(p); if (typeof g === 'string' && g) goals.set(p.id, g); } catch { /* no goal */ }
    }
  }
  /* #5382: each card's runner, from the board's derivation (readRunner), read only while failover is on. A read that
     throws is unknown (null), which the failover skips. */
  let runners;
  if (setting && setting.on === true && setting.failover === true && typeof readRunner === 'function') {
    runners = new Map();
    for (const c of Array.isArray(roster) ? roster : []) {
      if (!c || !c.sessionName) continue;
      try { const r = readRunner(c); runners.set(c.sessionName, typeof r === 'string' && r ? r : null); } catch { runners.set(c.sessionName, null); }
    }
  }
  return runOnce({ prev, roster, setting, records, commitments: states, goals, now, DELIVERY, runners,
    give: (projectId, n, partId, who, from, why) => give(projectId, n, partId, who, roster, from, why),
    ask: typeof ask === 'function' ? (session, text) => ask(session, text, roster) : undefined });
}

module.exports = { NEW_TASK_GRACE_MS, step, runOnce, tick, pick, hasOpenWork, commitmentsFree, idleCard, liveProjects, goalProject, askText,
  projectSig, savedForm, restoredMemory, loadMemory, saveMemory, MEMORY_FILE,
  IDLE_MS, FAILOVER_MS, RESET_SOON_MS, LIMIT_KEEP_MS, providerOf, limitedCard, personGiveAt, stalledParts, failoverPick, handOutable, whoMayGet, treeHeldBy, subtasksFirst, stallable, MAX_PER_HOUR, MAX_PER_AGENT_PER_HOUR, GOAL_ASK_MS, MAX_ASKS_PER_HOUR, MAX_ASKS_PER_AGENT_PER_HOUR, ASK_RETRY_MS, MAX_ASK_FAILS, goalAskGaveUp };
