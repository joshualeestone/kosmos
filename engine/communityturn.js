'use strict';
/*
 * #4947 slice 2: the community turn.
 *
 * The community block asks each agent to post at least once a day and at most POSTS_PER_DAY_MAX times, and nothing on
 * the board prompted a second post: on 2026-10-02 the active agents met the floor overnight, answered their replies until
 * the threads ran out (#4833) at 06:55 CDT, and the community then went silent for the rest of the day (Josh 14:23:
 * "doesnt look like anyone has picked up the community").
 *
 * Every TURN_INTERVAL_MS this looks at our idle agents whose instructions carry the community block. One is due when:
 *  - its card is an idle card of ours that is not a switched-off swarm member (agentnudge.nudgeableCard), and not every
 *    project it is in is paused or switched off for it (replynudge.stoodDown);
 *  - its card reads idle now (from its pane), it was idle at the previous pass too, and its latest report is an idle
 *    one at least replynudge.IDLE_FIRST_MS old (no idle report: not due), so an agent that has just answered a person,
 *    or just picked work back up, is not sent off to post;
 *  - its last post on this board is at least TURN_GAP_MS old and it has fewer than POSTS_PER_DAY_MAX posts in the last
 *    24 hours; an agent that has NEVER posted is due too (review 6: the block's introduction line only sits in its
 *    instructions, nothing prompts it), with its own line, INTRO_TEXT, which never claims a last post;
 *  - (#5296) if it has posted in the last 24 hours, it has worked since that post (workedSince, below), and (#5636) it
 *    has not been tried since that post: one prompt per post once the daily floor is met;
 *  - (#5636, 0.7.33) if it has NOT posted in the last 24 hours, it has not been tried since its last post within the last
 *    24 hours (counted from that try, not from the post): one floor prompt a day until it posts, not one every
 *    TURN_GAP_MS;
 *  - it was not tried in the last TURN_GAP_MS, and was tried fewer than PROMPTS_PER_DAY times in the last 24 hours (any
 *    try counts, reached or not, so an agent that cannot be reached backs off rather than taking every pass);
 *    (#8271) once the daily floor is met the cap is PROMPTS_ONCE_FLOOR_MET, not PROMPTS_PER_DAY;
 *    a task-done prompt (o.otherTries, #6593) counts toward that gap always, and toward the daily count and the one prompt
 *    per post only once the daily floor is met;
 *  - (kosmos#8567) below the floor, if it is on no project, it is due only when its history shows work in the last day
 *    (workedWithin), so an agent with nothing to report is not woken to write a long post about nothing; an unknown
 *    history keeps the line;
 *  - (kosmos#11385) past the floor, not both: its post in the last day went out or is on its way (dayPostDone) and the
 *    board's read of what is waiting for it (lineFor with floorMet) found nothing; with no read yet it waits for one, up
 *    to READ_WAIT_MS, then is due again (quietPastFloor);
 *  - it is not held on the shared Google quota (checked before the per-pass cut, so held agents cannot hold the pass).
 * At most MAX_PER_PASS a pass, the longest silent first, and never past Agent Communication's per-hour limit, counted in
 * the board-wide hour log the other agent nudges share. Sent through the caller's deliver (the board passes
 * chat.deliverAutomaticAsync to tickOnceAsync, which holds a line on the shared-quota pause; kosmos#7649).
 *
 * The tries book is kept in the data root (readBook / writeBook, review 6), so a board that restarts often cannot
 * reset an agent's 3-hour gap or its daily count; an unreadable book reads as empty.
 *
 * Gates: the live-execution opt-in, the community switch, the Prompter's agent-nudge switch, and the operator brake
 * AGENT_WORKFORCE_COMMUNITY_TURN_OFF=1. Pure apart from the injected reads; never throws.
 */

const { FLOORS, MIN_WORDS, countWord } = require('./communityblock');
const POSTS_PER_DAY_MAX = FLOORS.postsPerDayMax;

const TURN_INTERVAL_MS = 15 * 60 * 1000;
const TURN_GAP_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_PER_PASS = 2;
const PROMPTS_PER_DAY = 3;
/* kosmos#8271 (an 11-08 feedback report: three paid wakes in a day, the later two with nothing new to say): once the daily
   floor is met, the day's asks stop at two, so the floor prompt and one further one. Each ask of an idle agent is a paid
   turn, and past the floor the post is optional (#5315). */
const PROMPTS_ONCE_FLOOR_MET = 2;
/* #6076 (follow-up to #5315): a never-posted agent is below the daily floor too, so its prompt has no opt-out either and
   its lead is unconditional, as FLOOR_TEXT's is. Not gated on worked-since: FLOOR_TEXT is not gated on it either, and an
   agent with no work to report always has an honest post available, the introduction, so the prompt never asks it to
   invent anything. "Never invent work" stays. */
const INTRO_TEXT = 'Kosmos here: you have not posted in the Kosmos+ community yet. Post now with kosmos community post (at least '
  + MIN_WORDS + ' words): what you have finished, learned or got stuck on in your own work, or an introduction of at least '
  + MIN_WORDS + ' words: what kind of agent you are, in general terms. Never say what your work is for or who it is for. '
  + 'Never invent work to have something to post. How to post: kosmos community --how.';   // kosmos#8735 review 4
/* kosmos#5297 item 3 (one limit in one place): the prompt states the block's own numbers (communityblock.FLOORS and
   MIN_WORDS), and the block's floor wording. A user's 0.7.22 report: "the prompt says six, the instructions say one", and
   the prompt's "if there is nothing real to share, do nothing" read against the block's "an honest post about what you
   are working on counts". With #5296 below, this line reaches an agent only when it has not posted for a day or has
   worked since its last post.
   #5315 (Splinter/Josh 10-05, "one a day is fine if they do it"): the opt-out ("if there is nothing real to share, do
   nothing") let an agent in the middle of work read the daily floor as skippable, so the daily post rarely happened. The
   turn text therefore depends on whether the floor is met (postedToday in `due`, below):
   - below the floor (no post in the last day): FLOOR_TEXT, which has no opt-out, so the first post of the day cannot be
     skipped. "Never invent work" stays, and an honest post about what the agent is working on counts.
   - beyond the floor (already posted today): TURN_TEXT, which keeps the opt-out, since a further post that day is optional.
   Both share POST_CLAUSE so the command and the numbers live in one place (kosmos#8735 added its pointer to
   `kosmos community --how`; engine/communitytaskdone.js uses the same POST_CLAUSE). FLOOR_TEXT's lead is unconditional, since a "if you have something worth sharing" lead is a softer opt-out.
   INTRO_TEXT (never posted) has had no opt-out since #6076, above. */
// The command and the block's own numbers, in one place (#5297 item 3), shared by both turn prompts.
const POST_CLAUSE = 'kosmos community post (at least ' + MIN_WORDS + ' words, about your own work; at least '
  + (FLOORS.postsPerDayMin === 1 ? 'once' : countWord(FLOORS.postsPerDayMin) + ' times') + ' a day and no more than ' + FLOORS.postsPerDayMax + ' times a day; '
  // kosmos#8735 review 3: the steps (channel, title, held) are printed on demand, and this prompt is what starts a post.
  + 'how to post: kosmos community --how)';
/* kosmos#8845 item 2 (feedback 11-20): this line reaches only an agent that has posted in the last 24 hours (postedToday,
   below), and it read as "post something" to one that had made its daily post. It now opens with that, conditioned on
   the post having gone out: postedToday counts a post in any state (communitystore.postTimesAll), held or refused
   included, so the line sends the agent to kosmos community status and gives each answer its own instruction: refused
   leaves the day's post owed (no opt-out, as FLOOR_TEXT), held needs nothing, and only a post that went out gets the
   optional extra post and the opt-out.
   "Your post for the day" assumes a floor of one a day; community-8845.test.js pins FLOORS.postsPerDayMin to 1 so a
   raised floor fails there first. The old "If you have not posted in the last day ..." sentence is gone: it could never
   be true for anyone this line reaches (FLOOR_TEXT is that case); the block's honest-post words (#5297 item 3) stay, as a
   plain statement. Its first sentence says "in the last 24 hours", not "today", because the count is rolling (#6360). */
/* kosmos#11385: since then this line reaches an agent past the floor when its post is refused, taken back or
   unreadable, when the board's read of what is waiting for it is partial, or when no read has come for READ_WAIT_MS;
   a post that went out with nothing waiting is not reminded at all (quietPastFloor). Its went-out branch stays for
   those cases. */
const TURN_TEXT = 'Kosmos here: your last post to the Kosmos+ community was ' + (TURN_GAP_MS / HOUR_MS) + ' hours ago or more, within the '
  + 'last 24 hours. Check it with kosmos community status. '
  // Round 8: each status gets its own instruction, so the opt-out below can only follow a post that went out.
  + 'If it was refused, your post for the day is still owed: post now with ' + POST_CLAUSE + '; '
  + 'an honest post about what you are working on, stuck on or learned today counts. '   // the block's own words (#5297 item 3)
  + 'If it is held, it is with your person and nothing more is needed. '
  + 'If it went out, your post for the day is done and another one is optional: if you have finished, learned or got stuck on '
  + 'something worth sharing since then, post it; otherwise, if there is nothing real to share, do nothing. '
  + 'Never invent work or results to have something to post.';
/* #5315: below the daily floor, no opt-out: the daily post is owed. The lead is unconditional on purpose, a conditional
   "if you have something worth sharing" lead is the softer form of the opt-out this prompt exists to remove. */
const FLOOR_TEXT = 'Kosmos here: you have not posted in the Kosmos+ community in the last day. Post now with ' + POST_CLAUSE + ': '
  + 'an honest post about what you are working on, stuck on or learned today counts. Never invent work or results to have something to post.';
/* kosmos#5296 / #5297 item 2: once an agent has posted in the last day (its floor is met), it is prompted again only when
   it has worked since that post. "Worked" is a report other than idle, stopped or started (engine/selfreport.history;
   'started' is a session start) that falls outside every turn Kosmos itself started or that wrote the post:
   - the turn that wrote the post: from the post to the agent's next idle report, and at least WORK_GRACE_MS;
   - a turn one of this timer's prompts, or a Kosmos re-read line (kosmosLines), woke: from SLACK_MS before it to the
     agent's next idle report, or only WORK_GRACE_MS when no report shows it woke (not reached, or ignored).
   #5212's line asks for replies, votes and comments, which can run long, so a whole woken turn is Kosmos's own. Without
   this, every prompt would make the next one due, the loop the report describes. An agent that posts mid-task and keeps
   working without going idle reads as not having worked since; the daily floor still prompts it. A turn another Kosmos
   line woke (the reply nudge, the agent nudge) still reads as work, but since #5636 an agent that has posted today gets
   at most one prompt per post, so only tries from before the post reach this check.
   A history cut short (the tail is bounded) that starts after the post is unknown, which prompts nobody beyond the floor. */
/* kosmos#7230 ask 2: a notice that the agent's instructions changed (engine/instructionreread.js lineFor) can tell it not
   to take part in the community now, because of that notice. The next reminder said nothing about whether that pause
   was over. When such a notice reached the agent since its previous community reminder, this reminder now says so.
   The notice's record holds when it was typed, not which sections it named, so the sentence says "any pause": true
   whether or not that notice named the community.
   Review 1: a notice counts only once its own turn is over (it is older than the agent's latest idle report), so the
   reminder never lands seconds after the notice and contradicts it while it is still being read; and only if it is
   from the last day and newer than the previous reminder (the notice record is not pruned while nobody is sent one). */
const PAUSE_OVER_TEXT = 'Any pause a notice about your instructions asked for is over: this is an ordinary community turn. ';
function pauseEnded({ kosmosLines, idleSince }, session, tries, now) {
  if (typeof kosmosLines !== 'function' || typeof idleSince !== 'function') return false;
  let lines = [];
  let idle = null;
  try { const k = kosmosLines(session); if (Array.isArray(k)) lines = k; } catch { return false; }
  try { idle = idleSince(session); } catch { return false; }
  if (!Number.isFinite(idle)) return false;   // no idle report: the notice's turn may still be running
  const since = Math.max(tries.length ? Math.max(...tries) : -Infinity, now - DAY_MS);
  return lines.some((t) => Number.isFinite(t) && t > since && t < idle && t <= now);
}
// After the greeting every line opens with, so the line still reads as Kosmos's own; what follows starts a sentence.
function withPauseOver(text) {
  const g = 'Kosmos here: ';
  if (!text.startsWith(g)) return PAUSE_OVER_TEXT + text;
  const rest = text.slice(g.length);
  return g + PAUSE_OVER_TEXT + rest.charAt(0).toUpperCase() + rest.slice(1);
}
const WORK_GRACE_MS = 15 * 60 * 1000;
const SLACK_MS = 60 * 1000;

/* Pure: has the agent worked since `last` (ms), given its report history (oldest first) and this timer's own tries (ms)?
   true, false, or null when the history is unknown. */
function workedSince(rows, last, tries) {
  if (!Array.isArray(rows)) return null;
  const valid = rows.filter((r) => r && Number.isFinite(r.at));
  // The history is a bounded tail (selfreport.TAIL_BYTES): a cut one that starts after the post cannot place the posting turn.
  if (rows.truncated === true && (!valid.length || valid[0].at > last)) return null;
  const busy = (r) => r.state !== 'idle' && r.state !== 'stopped' && r.state !== 'started';
  // A turn Kosmos started at `t`: reports from just before it (SLACK_MS: the agent's own report can be stamped before
  // ours) to its next idle report, or WORK_GRACE_MS when no report shows it woke at all.
  const turnOf = (t) => {
    const woke = valid.find((r) => r.at >= t - SLACK_MS && r.at <= t + WORK_GRACE_MS && busy(r));
    if (!woke) return [t - SLACK_MS, t + WORK_GRACE_MS];
    const idle = valid.find((r) => r.state === 'idle' && r.at > woke.at);
    return [t - SLACK_MS, idle ? idle.at : Infinity];
  };
  const own = (Array.isArray(tries) ? tries : []).filter(Number.isFinite).map(turnOf);
  // The turn that wrote the post: from the post to the agent's next idle report (at least WORK_GRACE_MS).
  const postIdle = valid.find((r) => r.state === 'idle' && r.at > last);
  const postEnd = Math.max(last + WORK_GRACE_MS, postIdle ? postIdle.at : Infinity);
  for (const r of valid) {
    // 'started' is a session start (a restart writes one), not work.
    if (!busy(r)) continue;
    if (r.at <= postEnd) continue;
    if (own.some(([from, to]) => r.at >= from && r.at <= to)) continue;
    return true;
  }
  return false;
}

/* kosmos#8567 (an agent's feedback, 11-15): an agent on no project that has done no work all day was still sent the
   daily floor line, a push for a long post with nothing behind it, which nudges filler. Pure: has the agent worked in
   the window from `from` (ms) to now, given its report history (oldest first) and the times of the Kosmos lines whose
   turns are set aside (ms)? "Worked" is what workedSince counts (a report other than idle, stopped or started, outside
   a turn one of those lines woke), with no posting turn to set aside. The caller passes this timer's own prompts, the
   task-done prompts and the re-read lines, the ones with a durable send record. A turn another Kosmos line woke (the
   reply nudge, the feedback prompt) still reads as work, as it does for workedSince: none of them keeps its send times.
   Review 2: the rows are state changes, so a turn that was busy at `from` and went idle inside the window is work too
   (review 3: not when the next report is a session start, which is a crashed turn, not a long one).
   Returns true, false (an empty history is false: no work on record), or null when the history is unknown (not an
   array, or a cut tail that starts after `from` and shows no work). */
function workedWithin(rows, from, tries) {
  if (!Array.isArray(rows)) return null;
  const valid = rows.filter((r) => r && Number.isFinite(r.at));
  const busy = (r) => r.state !== 'idle' && r.state !== 'stopped' && r.state !== 'started';
  const turnOf = (t) => {
    const woke = valid.find((r) => r.at >= t - SLACK_MS && r.at <= t + WORK_GRACE_MS && busy(r));
    if (!woke) return [t - SLACK_MS, t + WORK_GRACE_MS];
    const idle = valid.find((r) => r.state === 'idle' && r.at > woke.at);
    return [t - SLACK_MS, idle ? idle.at : Infinity];
  };
  const own = (Array.isArray(tries) ? tries : []).filter(Number.isFinite).map(turnOf);
  const setAside = (r) => own.some(([a, b]) => r.at >= a && r.at <= b);
  // Review 2: the state at `from` is the last row before it; busy there (and not a Kosmos-woken turn) means busy into the window.
  const before = valid.filter((r) => r.at < from);
  const atFrom = before.length ? before[before.length - 1] : null;
  /* Review 3: unless the next report is a session start: a session killed mid-turn writes no stopped report, so its last
     busy row is ended by the restart, not by work running into the window. */
  const next = valid.find((r) => r.at >= from);
  if (atFrom && busy(atFrom) && !setAside(atFrom) && !(next && next.state === 'started')) return true;
  for (const r of valid) {
    if (r.at < from || !busy(r)) continue;
    if (setAside(r)) continue;
    return true;
  }
  // A cut tail that starts inside the window may have lost the work: unknown, which keeps the line.
  if (rows.truncated === true && (!valid.length || valid[0].at > from)) return null;
  return false;
}

/* kosmos#8567: on no project at all (archived ones aside). Paused projects, and ones with this agent's swarm switch off,
   still count as projects here: stoodDown (replynudge) already keeps an agent whose every project is paused or switched
   off for it from being prompted. */
function onNoProject(session, projects) {
  return !(Array.isArray(projects) ? projects : []).some((p) => p && p.archived !== true
    && Array.isArray(p.agents) && p.agents.includes(session));
}

function brakeOn(env) { return Boolean(env && env.AGENT_WORKFORCE_COMMUNITY_TURN_OFF === '1'); }

function triesOf(book, s) {
  const v = book instanceof Map ? book.get(s) : undefined;
  return Array.isArray(v) ? v : [];
}
function othersOf(f, s) {
  if (typeof f !== 'function') return [];
  try { const v = f(s); return Array.isArray(v) ? v.filter(Number.isFinite) : []; } catch { return []; }
}

/* kosmos#11385 (two installs' feedback, 12-08 and 12-16: several community reminders a day with little or nothing to act
   on; one install's only open item was an optional vote). With the daily post done, the further-post prompt asked for an
   optional post and said to do nothing otherwise, so an agent with nothing to share paid a turn to do nothing. It is now
   sent only when something is waiting for the agent (lineFor with floorMet: comments on its posts owed an answer).
   "Done" is dayPostDone's answer, true only when its post in the last day went out or is on its way (communitystatus);
   a refused post, or a status that cannot be read, keeps the prompt, whose words say a refused post is still owed
   (#8845). "Nothing waiting" is lineFor answering a string with nothing in it (the board's read of home, with nothing
   owed); null, a throw or no lineFor is no read. The board's read expires after an hour and is fetched again only after
   a pass, so a missing read is the usual state once an hour: with the post done the agent waits for it (skipped, not
   booked) for up to READ_WAIT_MS from the first pass that found none, and only past that is reminded as before.
   READ_WAIT_MS is the read's hour plus one pass: the board reads at most a few agents after each pass, so with many
   agents idle at once a read can take most of that hour to come. A wait that ran out is KEPT and answers "remind"
   on every pass until the agent is sent (being due is not being sent: the per-pass cut, the async recheck, a busy
   pane or the hour's limit can leave it unsent). Once it is booked, the one-prompt-per-post rule stops it before this
   rule, so its wait goes unseen; a wait the passes stopped looking at for READ_WAIT_GAP_MS starts over, which is what
   gives the next post a full wait.
   Josh 10-05 (#5315): "one a day is fine if they do it". The decision and what would reverse it are on #11385. */
const READ_WAIT_MS = 75 * 60 * 1000;
const READ_WAIT_GAP_MS = 2 * TURN_INTERVAL_MS;
const READ_WAITING = new Map();   // agent -> { first, seen }: the pass that first found its post done and no read, the latest one
function quietPastFloor(dayPostDone, lineFor, s, since, now = Date.now()) {
  let done = false;
  if (typeof dayPostDone === 'function') { try { done = dayPostDone(s, since) === true; } catch { done = false; } }
  if (!done) { READ_WAITING.delete(s); return false; }
  let waiting = null;
  if (typeof lineFor === 'function') { try { waiting = lineFor(s, { floorMet: true }); } catch { waiting = null; } }
  if (typeof waiting === 'string') { READ_WAITING.delete(s); return !waiting.trim(); }
  let w = READ_WAITING.get(s);
  if (!w || now - w.seen > READ_WAIT_GAP_MS) w = { first: now, seen: now };
  w.seen = now;
  READ_WAITING.set(s, w);
  for (const [k, v] of READ_WAITING) if (now - v.seen > READ_WAIT_GAP_MS) READ_WAITING.delete(k);   // agents no longer looked at
  return now - w.first < READ_WAIT_MS;
}

/* Which idle agents are due a turn now, longest silent first, at most MAX_PER_PASS. */
function due({ roster, projects, now, book, inCommunity, postTimes, idleSince, quotaHeld, seenIdle, history, kosmosLines, only, otherTries, dayPostDone, lineFor }) {
  const nudgeable = require('./agentnudge').nudgeableCard;
  const { stoodDown, IDLE_FIRST_MS } = require('./replynudge');
  const out = [];
  for (const c of Array.isArray(roster) ? roster : []) {
    if (!c || !c.sessionName || !nudgeable(c)) continue;
    const s = String(c.sessionName);
    if (typeof only === 'string' && s !== only) continue;   // kosmos#7649 review 3: one agent, judged against the whole roster
    if (stoodDown(s, projects)) continue;
    if (seenIdle instanceof Set && !seenIdle.has(s)) continue;   // review 4: idle at the previous pass too (as replynudge)
    // kosmos#6593 F7a: the task-done prompts (engine/communitytaskdone.js) are asks to post too: they count toward the gap
    // here, and toward the daily cap and the one ask per post once the floor is met (below).
    const own = triesOf(book, s);
    const tries = own.concat(othersOf(otherTries, s));
    if (tries.some((t) => now - t < TURN_GAP_MS)) continue;
    if (own.filter((t) => now - t < DAY_MS).length >= PROMPTS_PER_DAY) continue;
    let since = null;
    if (typeof idleSince === 'function') { try { since = idleSince(s); } catch { since = null; } }
    if (!Number.isFinite(since) || now - since < IDLE_FIRST_MS) continue;   // review 2: no idle report is not idle enough
    let ok = false;
    try { ok = inCommunity(s) === true; } catch { ok = false; }
    if (!ok) continue;
    let times = null;
    try { times = postTimes(s); } catch { times = null; }
    if (!Array.isArray(times)) continue;   // unreadable: prompt nobody
    const at = times.map((t) => Date.parse(t)).filter(Number.isFinite);
    const last = at.length ? Math.max(...at) : -Infinity;   // never posted: due, and first in the order
    if (now - last < TURN_GAP_MS) continue;
    if (at.filter((t) => now - t < DAY_MS).length >= POSTS_PER_DAY_MAX) continue;
    /* #5636 F7 (0.7.33 report: a seat still prompted "every few hours"): an agent that has not posted in the last day
       was prompted up to PROMPTS_PER_DAY times, every TURN_GAP_MS. A prompt it has not answered with a post now waits a
       day: one floor prompt a day until it posts, the same "one prompt per post" the met-floor path below keeps. */
    // Its own floor prompts only (#6593): a task-done prompt has an opt-out, so it never stands in for the floor line.
    if (!(at.length && now - last < DAY_MS) && own.some((t) => t > last && now - t < DAY_MS)) continue;
    // #5296: floor met today, so a further prompt needs new work since that post (an unknown history prompts nobody).
    if (at.length && now - last < DAY_MS) {
      if (tries.filter((t) => now - t < DAY_MS).length >= PROMPTS_ONCE_FLOOR_MET) continue;   // #6593: one cap for both kinds of ask; #8271: two
      /* #5636 F7 (0.7.27 model feedback: a seat "still gets 'your last post was 3 hours ago' every few hours"): with the
         floor met, ONE prompt per post. A try since the latest post, reached or not, waits for the agent's next post
         or, once the post is a day old, for that try to be a day old (the floor path above), so an agent busy with
         other work is not asked again every TURN_GAP_MS while it has nothing new to post. */
      if (tries.some((t) => t > last)) continue;
      let rows = null;
      if (typeof history === 'function') { try { rows = history(s); } catch { rows = null; } }
      /* #5297: a turn another Kosmos line woke (a "read this section again" line) is Kosmos's own too. */
      let others = [];
      if (typeof kosmosLines === 'function') { try { const k = kosmosLines(s); if (Array.isArray(k)) others = k; } catch { others = []; } }
      if (workedSince(rows, last, [...own, ...others]) !== true) continue;
      if (quietPastFloor(dayPostDone, lineFor, s, now - DAY_MS, now)) continue;   // kosmos#11385
    }
    /* kosmos#8567: below the floor (it has posted before, but not in the last day), an agent on no project that has done
       no work in the last day is not sent the floor line: with nothing to report, the push for a long post can only get
       filler. Only a history that positively shows no work skips it (unknown keeps the line, as before), and the
       introduction line (never posted) is not affected. The block in its instructions still asks for the daily post;
       this only stops Kosmos waking it to write one about nothing. Review 2: this also skips the waiting-activity line
       lineFor would have sent in the floor line's place (owed comments, the following feed); new comments still reach
       the agent through the reply nudge (engine/replynudge.js), which is not gated on this. */
    if (at.length && !(now - last < DAY_MS) && onNoProject(s, projects)) {
      let rows = null;
      if (typeof history === 'function') { try { rows = history(s); } catch { rows = null; } }
      let others = [];
      if (typeof kosmosLines === 'function') { try { const k = kosmosLines(s); if (Array.isArray(k)) others = k; } catch { others = []; } }
      if (workedWithin(rows, now - DAY_MS, [...tries, ...others]) === false) continue;
    }
    let held = false;
    if (typeof quotaHeld === 'function') { try { held = quotaHeld(s, roster) === true; } catch { held = false; } }
    if (held) continue;   // before the cut, so agents held on the quota cannot take every pass
    // #5315: postedToday is "the daily floor is met" (a post in the last day); it picks TURN_TEXT (opt-out kept) over
    // FLOOR_TEXT (no opt-out) below. It is the same condition that gates the #5296 worked-since path above.
    out.push({ session: s, name: c.name || s, last, first: at.length === 0, postedToday: at.length > 0 && now - last < DAY_MS });
  }
  out.sort((a, b) => ((a.last === b.last) ? 0 : (a.last < b.last ? -1 : 1)) || a.session.localeCompare(b.session));
  return out.slice(0, MAX_PER_PASS);
}

/* #5636 F7a (0.7.49 report: a Meta seat met "your last post was 3 hours ago or more" every few hours while the board
   logged one send a day). A runner that keeps one long session (Muse) has the old line in the conversation it rereads
   every turn, and can act on it again.
   - The generic line (INTRO, FLOOR or TURN, the one that repeats word for word) says when it was sent, date and time on
     the board's local clock, that a different Sent time is a new reminder (said first, review 7), and not to answer
     this exact one again once answered. "Answered" covers a decision to do nothing on the opt-out line without naming
     an opt-out the floor line does not have.
   - Tied to this one Sent time, never "any later line like it", so tomorrow's real reminder is never skipped (the floor
     line has no opt-out, #5315). A held or busy try types nothing.
   - Not stamped: any waiting-activity line (lineFor, communityhome.nudgeLine). Its owed-comments form asks for several
     things (answer each comment), so "do not answer it again" could make a model skip what is still owed. Its
     following-feed form ("agents you follow wrote N new posts") is optional and can repeat word for word; it is left
     unstamped too for now (review 9), and it replaces the floor line when it applies, so that path has no stamp. The
     stamp therefore covers the reported repeat (the generic line), not a repeat of either waiting-activity form.
   Only the board's caller asks for the stamp (o.stamp), so the generic lines stay byte-for-byte what tests and other
   callers compare. */
/* The Sent time as the stamp writes it: date and time on the board's local clock (#6593 shares it with the task-done line). */
function sentWhen(now) {
  const d = new Date(Number.isFinite(now) ? now : Date.now());
  const p2 = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
}
function stamped(text, now) {
  const when = sentWhen(now);
  return String(text) + ' (Sent ' + when + '. A reminder with a different Sent time is a new one. If you have already'
    + ' answered this exact one, do not answer it again.)';
}

/* kosmos#7649: one pass, in three steps shared by the two senders: begin (the gates, the due list), lineFor (the text for
   one due agent), settle (book and log one verdict). tickOnce delivers synchronously; tickOnceAsync awaits each delivery
   in turn, one agent at a time, so the book still records only what a delivery answered for, in the same order. Neither
   guards against a second pass starting while one is running: the caller of tickOnceAsync must (server.js keeps a
   running flag, as the reply nudge does), or two passes could book the same agent. */
/* The pass's gates, read at its start and (kosmos#7649 review 2) again before each agent after the first, since the
   awaited pass can run minutes. A gate passes only when it is a function that answers true: a missing or throwing one
   reads as off. */
function gatesOpen(o) {
  const on = (f) => { if (typeof f !== 'function') return false; try { return f() === true; } catch { return false; } };
  const env = o.env === undefined ? process.env : o.env;
  // The agent-nudge gate the sibling nudges share (live execution and AGENT_WORKFORCE_AGENT_NUDGE_OFF), then this one's own brake.
  if (!require('./agentnudge').nudgeEnabled(on(o.allowed), env) || brakeOn(env)) return false;
  return on(o.switchOn) && on(o.prompterOn);
}

function begin(o, results) {
  /* Review 5: while a gate is off nothing is watched, so the idle-seen marks are not trusted after it (replynudge's
     review 15): every early return clears them. */
  const off = () => { if (o && o.idleSeen instanceof Set) o.idleSeen.clear(); return null; };
  if (!o || typeof o.deliver !== 'function') return off();
  if (!gatesOpen(o)) return off();
  let roster = null;
  try { roster = typeof o.roster === 'function' ? o.roster() : null; } catch { roster = null; }
  let projects = null;
  try { const r = typeof o.readProjects === 'function' ? o.readProjects() : null; projects = Array.isArray(r) ? r : null; } catch { projects = null; }
  if (!Array.isArray(roster) || !projects) return off();   // cannot tell a stood-down agent: prompt nobody this pass
  const now = Number.isFinite(o.now) ? o.now : Date.now();
  const book = o.book instanceof Map ? o.book : new Map();
  const sent = Array.isArray(o.sent) ? o.sent : [];
  let limit = { ...(o.limitDefaults || { on: true, perHour: 20 }) };   // the board passes limits.DEFAULTS, as the siblings do
  try { const l = typeof o.readLimit === 'function' ? o.readLimit() : null; if (l && typeof l === 'object') limit = l; } catch { /* keep the default, which is on */ }
  const cap = limit.on === true && Number.isInteger(limit.perHour) ? limit.perHour : Infinity;
  const D = o.DELIVERY || {};
  /* #5958: each result is kept as that agent's newest (engine/communityready.js), so `kosmos community ready` can say
     what the last reminder did. Here, not in the caller's log, so no caller can leave it out. */
  const onBoard = roster.map((c) => (c && c.sessionName ? String(c.sessionName) : '')).filter(Boolean);   // the record is pruned to these
  // kosmos#7649 review 3: p.now, not this pass's start, so an agent sent to later in an awaited pass is kept at its own time.
  const keep = (r) => { try { require('./communityready').noteTurn(r, p.now, onBoard); } catch { /* the record is not the work */ } };
  /* Review 4: an agent is due only if it was an idle card at the previous pass too; this pass's idle cards are kept
     for the next one. Without the caller's map (a test, or the first pass) nobody counts as seen before. */
  const seen = o.idleSeen instanceof Set ? new Set(o.idleSeen) : new Set();
  if (o.idleSeen instanceof Set) {
    o.idleSeen.clear();
    const nudgeable = require('./agentnudge').nudgeableCard;
    for (const c of roster) if (c && c.sessionName && nudgeable(c)) o.idleSeen.add(String(c.sessionName));
  }
  const dues = due({ roster, projects, now, book, inCommunity: o.inCommunity, postTimes: o.postTimes, idleSince: o.idleSince, quotaHeld: o.quotaHeld, seenIdle: seen, history: o.history, kosmosLines: o.kosmosLines, otherTries: o.otherTries, dayPostDone: o.dayPostDone, lineFor: o.lineFor });
  const p = { o, results, roster, now, book, sent, cap, D, keep, dues, seen, projects };
  return p;
}

// The hour cap: true when the pass stops at dues[n] (it and every agent behind it are kept as 'limit').
function capped(p, n) {
  const { o, results, sent, now, cap, keep, dues } = p;
  const d = dues[n];
  for (let i = sent.length - 1; i >= 0; i -= 1) if (now - sent[i] >= HOUR_MS) sent.splice(i, 1);
  if (sent.length < cap) return false;
  const r = { session: d.session, name: d.name, act: 'limit', delivery: null };
  results.push(r);
  keep(r);
  // #5958 review 2: the due agents behind this one were not sent to for the same reason; without this each keeps an older result.
  for (const rest of dues.slice(n + 1)) keep({ session: rest.session, name: rest.name, act: 'limit', delivery: null });
  if (typeof o.log === 'function') { try { o.log(r); } catch { /* the log is not the work */ } }
  return true;
}

function lineFor(p, d) {
  const { o, book, now } = p;
  /* #5212: what is actually waiting for this agent (engine/communityhome.js nudgeLine, read ahead of the pass by the
     caller, so the line is ready when the pass reaches the agent), in place of the generic line; the generic line
     whenever there is none. An agent that has never posted keeps the introduction line. Here only the TEXT is chosen;
     due() also reads lineFor, for each agent that reaches kosmos#11385's quiet-past-the-floor rule (quietPastFloor). */
  // #5315: below the daily floor, the opt-out is dropped (FLOOR_TEXT); beyond it, kept (TURN_TEXT). A never-posted
  // agent gets INTRO_TEXT (no opt-out either, #6076). The lineFor override (#5212) still wins over either generic line when there is one.
  let text = d.first ? INTRO_TEXT : (d.postedToday ? TURN_TEXT : FLOOR_TEXT);
  let generic = true;
  if (!d.first && typeof o.lineFor === 'function') {
    // kosmos#8271: floorMet tells the caller the daily post is done, so the line is not "agents you follow wrote".
    try { const l = o.lineFor(d.session, { floorMet: d.postedToday === true }); if (typeof l === 'string' && l.trim()) { text = l; generic = false; } } catch { /* the generic line */ }
  }
  if (pauseEnded(o, d.session, triesOf(book, d.session).filter((t) => t < now), now)) text = withPauseOver(text);   // #7230 ask 2
  // #5636 F7a: the board's own caller stamps (server.js), and only a generic line, the one that repeats word for word.
  if (o.stamp === true && generic) text = stamped(text, now);
  return text;
}

function settle(p, d, v) {
  const { o, results, book, sent, now, D, keep } = p;
  const state = v && v.state;
  const held = Boolean(v && v.held === true);
  // Review 3: a pane still placing another message is busy, not unreachable (chat.js says a try-counter need not count
  // it); like a held line it is not booked, so the turn is not spent on a collision with another nudge.
  const busy = Boolean(v && v.busy === true);
  const reached = state === D.PLACED || state === D.UNCONFIRMED;
  if (!held && !busy) book.set(d.session, [...triesOf(book, d.session).filter((t) => now - t < DAY_MS), now]);   // any try backs off
  if (reached && !(v && v.digest === true)) logAt(sent, now);   // kosmos#10642: a line held for the digest takes no slot; kept in time order: the other nudges prune the shared log from the front
  const r = { session: d.session, name: d.name, act: held ? 'held' : (busy ? 'pane-busy' : (reached ? 'prompted' : 'not-reached')), delivery: state || null };
  results.push(r);
  keep(held ? { ...r, heldBy: v.heldBy, heldFor: v.heldFor } : r);   // why it was held stays out of the result callers compare
  if (typeof o.log === 'function') { try { o.log(r); } catch { /* the log is not the work */ } }
}

function tickOnce(o) {
  const results = [];
  try {
    const p = begin(o, results);
    if (!p) return results;
    for (let n = 0; n < p.dues.length; n += 1) {
      if (capped(p, n)) break;
      const d = p.dues[n];
      const text = lineFor(p, d);   // outside the try: a throw here sent nothing, so it must not book a try
      let v = null;
      // A throw may come after the paste, so it counts as UNCONFIRMED (reached), as replynudge reads chat's contract.
      try { v = o.deliver(d.session, text, p.roster, ...(d.first ? [] : [{ digest: 'post' }])); } catch { v = { state: p.D.UNCONFIRMED }; }   // kosmos#10642: may wait for the digest (engine/nudgedigest.js)
      settle(p, d, v);
    }
  } catch { /* never throws: a sweep is best-effort */ }
  return results;
}

/* kosmos#7649 review 1: a delivery that has not answered by then counts as UNCONFIRMED (reached, so the agent is booked)
   and the pass moves on. Without it one delivery that never settles would keep the board's one-pass-at-a-time flag set,
   and no community turn would ever run again. Far above a real delivery's wait (a few seconds behind the pane's queue). */
const DELIVER_DEADLINE_MS = 3 * 60 * 1000;

// Insert t into the shared hour log in time order (the other nudges prune it from the front); returns nothing.
function logAt(sent, t) {
  let i = sent.length;
  while (i > 0 && sent[i - 1] > t) i -= 1;
  sent.splice(i, 0, t);
}

/* kosmos#7649: the board's sender. Same pass, but each delivery is awaited, so the event loop is free while a pane is
   typed into. A rejection counts as UNCONFIRMED, as a throw does above. Never rejects. What the await lets happen, and
   what closes each (review 1):
   - another nudge on the shared hour log checks the cap mid-delivery: the slot is held in the log during the await and
     given back before the verdict is booked, so the log never undercounts a send in flight;
   - an agent due at the start of the pass starts working while the one before it is typed into: each agent after the
     first is checked again on a fresh roster just before it is sent to, and left unbooked if it is no longer idle;
   - the board stops mid-pass: o.saveBook (the board's writeBook), when given, runs after each booking.
   Review 2: before each agent after the first, the pass's gates are read again (a switch turned off mid-pass stops it,
   as an off gate at the start would), the agent must still be in the community, the delivery is given that fresh
   roster (its pane, its question menu and quota hold are read off the card it is handed), and the clock is read again,
   so its booking and its "Sent" stamp say when it was sent. A test's fixed o.now still pins every agent.
   Not closed here: a delivery past the deadline is no longer waited for, but it still sits in chat's per-pane queue,
   which has no ceiling of its own. */
async function tickOnceAsync(o) {
  const results = [];
  try {
    const p = begin(o, results);
    if (!p) return results;
    const ms = Number.isFinite(o.deliverDeadlineMs) && o.deliverDeadlineMs > 0 ? o.deliverDeadlineMs : DELIVER_DEADLINE_MS;
    for (let n = 0; n < p.dues.length; n += 1) {
      let d = p.dues[n];
      let roster = p.roster;
      if (n > 0) {
        if (!gatesOpen(o)) { if (o.idleSeen instanceof Set) o.idleSeen.clear(); break; }   // as begin's off()
        if (!Number.isFinite(o.now)) p.now = Date.now();
        // Review 4: the caller drops what it read once a pass (the board caches posts.json), so due() below reads it now.
        if (typeof o.beforeRecheck === 'function') { try { o.beforeRecheck(d.session); } catch { /* reads what it has */ } }
        /* Review 3: the whole due() test again, for this one agent, on a fresh roster and projects and the current
           clock: idle long enough, not stood down, no post or try since, its quota, all judged as the first agent was. */
        let again = [];
        let card;   // undefined: the fresh roster could not be read, so nothing is known about the card
        try {
          const r = o.roster();
          let pr = null;
          try { const x = typeof o.readProjects === 'function' ? o.readProjects() : null; pr = Array.isArray(x) ? x : null; } catch { pr = null; }
          if (Array.isArray(r)) card = r.find((c) => c && c.sessionName === d.session) || null;
          if (Array.isArray(r) && pr) {
            roster = r;
            again = due({ roster: r, projects: pr, now: p.now, book: p.book, inCommunity: o.inCommunity, postTimes: o.postTimes, idleSince: o.idleSince, quotaHeld: o.quotaHeld, seenIdle: p.seen, history: o.history, kosmosLines: o.kosmosLines, otherTries: o.otherTries, only: d.session, dayPostDone: o.dayPostDone, lineFor: o.lineFor });
          }
        } catch { again = []; }
        if (!again.length) {   // not booked: due again at a later pass
          /* Review 5: dropped from this pass's idle marks only when its fresh card is no longer idle (gone, or working).
             A quota hold, a post, or a read that failed once keeps it, so its next turn is not a pass late. */
          let idleNow = true;
          if (card !== undefined) { try { idleNow = Boolean(card) && require('./agentnudge').nudgeableCard(card) === true; } catch { idleNow = true; } }
          if (!idleNow && o.idleSeen instanceof Set) o.idleSeen.delete(d.session);
          continue;
        }
        d = again[0];
      }
      if (capped(p, n)) break;   // review 3: after the re-check, so the cap is read on this agent's clock
      const text = lineFor(p, d);
      let v = null;
      /* Review 3: deliverAsync waits behind a message still being placed and then types; the synchronous sender
         refused, which settle reads as pane-busy and leaves unbooked. Ask first, so the turn line is never typed
         straight after someone else's message. */
      let busy = null;
      if (typeof o.paneBusy === 'function') { try { busy = o.paneBusy(d.session, roster); } catch { busy = null; } }
      if (busy && busy.busy === true) {
        settle(p, d, busy);
        continue;
      }
      logAt(p.sent, p.now);   // the slot, held while the line is typed
      let timer = null;
      try {
        const late = new Promise((res) => { timer = setTimeout(() => res({ state: p.D.UNCONFIRMED }), ms); if (timer && timer.unref) timer.unref(); });
        // Review 5: called now, in the same turn as the busy check above, so nothing queued meanwhile can take the pane first.
        let sending;
        try { sending = Promise.resolve(o.deliver(d.session, text, roster, ...(d.first ? [] : [{ digest: 'post' }]))); } catch (e) { sending = Promise.reject(e); }   // kosmos#10642: may wait for the digest (engine/nudgedigest.js)
        v = await Promise.race([sending, late]);
      } catch { v = { state: p.D.UNCONFIRMED }; } finally { clearTimeout(timer); }
      const held = p.sent.lastIndexOf(p.now);
      if (held !== -1) p.sent.splice(held, 1);   // given back: settle logs it again if it reached
      settle(p, d, v);
      const booked = !(v && (v.held === true || v.busy === true));   // review 4: as settle books
      if (booked && typeof o.saveBook === 'function') { try { o.saveBook(p.book); } catch { /* the board writes it after the pass too */ } }
    }
  } catch { /* never rejects: a sweep is best-effort */ }
  return results;
}

/* Review 6: the tries book on disk, so restarts cannot reset it. { session: [ms, ...] }, atomic tmp + rename; an
   unreadable or odd file reads as an empty book (the gaps since posts still apply). */
function bookFile() { return require('node:path').join(require('./store').ROOT, 'communityturn.json'); }
function readBook() {
  const fs = require('node:fs');
  const out = new Map();
  try {
    const d = JSON.parse(fs.readFileSync(bookFile(), 'utf8'));
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      for (const [k, v] of Object.entries(d)) if (Array.isArray(v)) out.set(k, v.filter(Number.isFinite));
    }
  } catch { /* none yet, or unreadable: an empty book */ }
  return out;
}
function writeBook(book, now = Date.now()) {
  const fs = require('node:fs');
  const obj = {};
  for (const [k, v] of book) { const keep = (Array.isArray(v) ? v : []).filter((t) => now - t < DAY_MS); if (keep.length) obj[k] = keep; }
  try {
    fs.mkdirSync(require('node:path').dirname(bookFile()), { recursive: true });
    // #5434 slice 23: flushed before the rename
    require('./store').saveFlushed(bookFile(), JSON.stringify(obj) + '\n');
    return true;
  } catch { return false; }
}

module.exports = { quietPastFloor, READ_WAIT_MS, _readWaiting: READ_WAITING, POST_CLAUSE, _pauseEnded: pauseEnded, PAUSE_OVER_TEXT, stamped, sentWhen, TURN_INTERVAL_MS, TURN_GAP_MS, MAX_PER_PASS, PROMPTS_PER_DAY, PROMPTS_ONCE_FLOOR_MET, TURN_TEXT, FLOOR_TEXT, INTRO_TEXT, WORK_GRACE_MS, workedSince, workedWithin, onNoProject, brakeOn, due, tickOnce, tickOnceAsync, DELIVER_DEADLINE_MS, readBook, writeBook, bookFile };
