'use strict';
/* #4581 (Josh's Five Families project, #4580 items 2 and 7; four of five model families asked for it):
 * `kosmos project list` and `kosmos project show <id>`, so an agent can see what projects exist, who is on
 * them, which model family each member runs, the folder, the open tasks, the brief's goal and "done", and
 * whether each member's running summary is current. Before this, only `kosmos project create` existed, and
 * agents checked each other's summary files by looking in each other's folders.
 *
 * ONE module for both CLIs: the board builds the payload here (overviewOf / listOf, from the same
 * projects.list the page reads), and install/kosmos and tools/windows/kosmos-cli.js both print it with
 * renderList / renderShow, so the Mac and Windows words cannot drift.
 *
 * Read-only. Membership is an organising fact, never a boundary (server.js, GET /api/projects), so any
 * agent may read any project; nothing here grants or checks an access level.
 */
const fs = require('node:fs');
const path = require('node:path');

/* The rhythm the roles ask for (engine/roles.js SUMMARY_RHYTHM): a summary file every four hours while
   working, as summaries/YYYY-MM-DD-HH.md in the agent's own folder. */
const SUMMARY_RHYTHM_HOURS = 4;
/* kosmos#5635 (Josh's 0.7.83 model-family report, 11-02): two seats working at the check read current on two-day-old
   summaries, because little of their work was reported. Counting only reported work (Josh, 0.7.48) still holds under this:
   a member the board reads WORKING now whose summary is older than this by the clock reads stale, whatever was counted.
   24 hours, so the 0.7.48 case (woken after a quiet night or afternoon) still reads current. Known cost (review 1): a
   seat woken after more than a day of no work reads stale at its first minute, which 0.7.48 had read current; the
   0.7.83 report asks for clock age while working, and a summary that old is not current. The working read here is the
   board's (report or screen), so the screen now gates this cap, though it still adds no work. A turn-ends runner is
   already stale (untimed) past TURN_ENDS_CAP_MS, also 24 hours, so this applies to the timed runners. */
const WORKING_WALL_CAP_HOURS = 24;
/* kosmos#8298 item 5 (0.8.0 cross-seat report: a working seat read "not overdue" on a 12-hour-old summary because little
   work was counted): past the rhythm by the clock is enough once the agent's CURRENT stretch of work has run WAKE_GRACE_MS
   by its own reports (the board's read of the screen adds nothing, Josh 0.7.48). WAKE_GRACE_MS keeps what #5635 F2 fixed:
   a seat woken five hours after a morning summary does not read overdue in its first minutes. */
const WAKE_GRACE_MS = 30 * 60 * 1000;
function wallClockStale(summary, member, stretchMs) {
  if (!member || member.state !== 'working' || !Number.isFinite(summary.ageMinutes)) return false;
  return summary.ageMinutes > WORKING_WALL_CAP_HOURS * 60
    || (summary.ageMinutes > SUMMARY_RHYTHM_HOURS * 60 && stretchMs >= WAKE_GRACE_MS);
}
const SUMMARY_NAME = /^\d{4}-\d{2}-\d{2}-\d{2}\.md$/;
/* How many of the newest-NAMED summaries are checked (round 2: the whole folder was sorted and up to 5000 files were
   stat'ed per member per request, on the single-threaded board). The names are dated, so the newest file is among the
   newest names unless an old one was rewritten later, which this reports by its write time anyway. */
const SUMMARY_SCAN_MAX = 20;
/* How far ahead of this computer's clock a write time may be before it is not believed. */
const FUTURE_SLACK_MINUTES = 5;

/**
 * How current an agent's running summary is: the newest summaries/YYYY-MM-DD-HH.md in its folder, by the
 * time it was last written. Never throws.
 * @returns {{ state: 'current'|'stale'|'future'|'none'|'nofolder'|'unreadable', file: string|null, at: string|null, ageMinutes: number|null }}
 *   current: written within the four-hour rhythm; stale: longer ago (an agent that has been idle is not
 *   expected to write, so stale is a fact to read, not a fault); none: no summaries yet; unreadable: we
 *   could not look (the reader must not take that as none).
 */
/* #6329: a summary workExcused leaves stale carries what decided it: workedSince (minutes counted as work, with
   workAllReported when working reports stand behind all of it), turnsSince (turns after the writing one), waitedSince or
   untimed (turn-ends-only runners).
   #5635 0.7.33: a stale summary of a member the board reads as rate limited now carries limitedNow (idleNoted).
   overviewOf may then mark a stale summary 'idle', with idleKind ('idle' or 'started'), idleSince and idleMinutes
   (#4581 N10, idleExcused), or 'quiet', with quietSince and quietMinutes (#4581 R9, quietExcused), or 'worked', with
   workMinutes (#5635 F2, workExcused; a turn-ends-only runner also carries turnsOnly, and its 0 minutes mean
   unmeasured, not none). Not the member's
   own state, which also reads 'idle'. */
function summaryFreshness(folder, nowMs) {
  const none = { state: 'none', file: null, at: null, ageMinutes: null };
  /* No usable folder at all (none recorded, or not absolute) is "we do not know where it is" (round 4), not "we
     could not look". */
  if (typeof folder !== 'string' || !folder || !path.isAbsolute(folder)) return { ...none, state: 'nofolder' };
  /* Blind review round 1: "we do not know where this agent's folder is" is not "it wrote no summaries", and the PM
     role raises a missing summary as a finding, so the two are said apart. The agent's own folder missing is
     `nofolder`; only a folder that exists with no summaries/ in it is `none`. */
  /* Round 3: something at the path that is not a plain folder (a symlink, a file) is there and not read: unreadable. */
  try { if (!fs.lstatSync(folder).isDirectory()) return { ...none, state: 'unreadable' }; }
  catch (e) { return { ...none, state: (e && e.code === 'ENOENT') ? 'nofolder' : 'unreadable' }; }
  const dir = path.join(folder, 'summaries');
  let names;
  try {
    const st = fs.lstatSync(dir);
    /* A symlink or a file where summaries/ should be: not read (it is not the agent's own folder), and so
       `unreadable`, never `none`: something is there and we did not look (round 1). */
    if (!st.isDirectory()) return { ...none, state: 'unreadable' };
    names = fs.readdirSync(dir);
  } catch (e) {
    return (e && e.code === 'ENOENT') ? none : { ...none, state: 'unreadable' };
  }
  let best = null;
  let future = null;   // round 4: a future-dated file must not hide a real current one
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  /* Only summary-shaped names, newest name first, so the cap never drops the newest file of a big folder. */
  /* Round 3: the cap counts real files, not names (20 newest-named symlinks or folders used to hide older real
     summaries), with a hard bound on how many entries are checked at all. */
  const candidates = names.filter((n) => SUMMARY_NAME.test(n)).sort().reverse();
  let files = 0;
  const bound = SUMMARY_SCAN_MAX * 10;
  let checked = 0;
  for (let i = 0; i < candidates.length && i < bound && files < SUMMARY_SCAN_MAX; i += 1) {
    checked = i + 1;
    const name = candidates[i];
    let st;
    try { st = fs.lstatSync(path.join(dir, name)); } catch { continue; }
    if (!st.isFile()) continue;
    files += 1;
    if (Math.round((now - st.mtimeMs) / 60000) < -FUTURE_SLACK_MINUTES) { if (!future) future = { name, ms: st.mtimeMs }; continue; }
    if (!best || st.mtimeMs > best.ms) best = { name, ms: st.mtimeMs };
  }
  /* A write time well ahead of now (clock skew, a restored copy, a touch) is not evidence of a current summary. It is
     reported as its own state only when there is no believable file (round 4: one future-dated file used to hide a real
     current summary). */
  /* Round 5: stopped at the bound with no file found and more names left: we did not look at all of them. */
  if (!best && !future && checked >= bound && candidates.length > bound) return { ...none, state: 'unreadable' };
  if (!best && future) return { state: 'future', file: 'summaries/' + future.name, at: new Date(future.ms).toISOString(), ageMinutes: null };
  if (!best) return none;
  const raw = Math.round((now - best.ms) / 60000);
  const ageMinutes = Math.max(0, raw);
  return {
    state: ageMinutes <= SUMMARY_RHYTHM_HOURS * 60 ? 'current' : 'stale',
    file: 'summaries/' + best.name,
    at: new Date(best.ms).toISOString(),
    ageMinutes,
  };
}

/* The model family a person reads, from the runner the board recorded for the member. The one
   runner -> provider -> vendor map is create.js's; "Claude" is the product word for Anthropic, as the
   families themselves were named (Claude, GPT via OpenAI, Gemini, Grok, Meta Muse). Null when the board
   could not tie a program to the member. */
function familyOf(runner, sessionName) {
  if (typeof runner !== 'string' || !runner) return null;
  const create = require('./create');
  const provider = create.agentProvider(sessionName, runner);   // #5977 review 2: a Qwen member is Qwen, not GPT
  return provider === 'anthropic' ? 'Claude' : create.providerLabel(provider);
}

/* `open` here is every task not yet closed, which callers inside this file still mean. kosmos#8917 (feedback): `project
   show` printed that count as "N open", while `kosmos task list --state open` excludes built and held tasks, so
   "no open tasks" from one meant nearly the opposite of the other. `groups` is the task list's own four groups (open,
   built, held, done), counted by its own rule (tasks.listGroup, a paused project's tasks held as the list holds
   them), so each number the summary prints is what `kosmos task list <id> --state <group>` lists. */
function openTasks(tasks, paused = false) {
  const list = Array.isArray(tasks) ? tasks : [];
  const open = list.filter((t) => t && !(t.progress && t.progress.closed));
  const { listGroup } = require('./tasks');
  const groups = { open: 0, built: 0, held: 0, done: 0 };
  for (const t of list) { if (t) groups[listGroup(paused ? { ...t, projectPaused: true } : t)] += 1; }
  return { total: list.length, open: open.length, built: open.filter((t) => t.builtAt).length, groups };
}

/* #4581 N10 (0.7.15 diagnostic, a Claude agent): "freshness counts idle overnight hours, so a quiet night marks three of
   five agents as behind". The rhythm is a summary every four hours WHILE WORKING (roles.js SUMMARY_RHYTHM). So a stale
   summary of a member that is idle now, written within the rhythm of when it went idle, was current when it stopped:
   state 'idle', with when it went idle. A summary already stale when it went idle stays 'stale'. When it went idle is
   its latest report, an `idle` or a `started` (the time of that report), never an operator's clear; any other state,
   or none, leaves the summary as it was. A member not running reads as before (it is not idle, it is gone).
   Known (review 6): reports reach the board only while it is running, so work done while the board was down leaves no
   working report, and the last idle before the outage can excuse it. Not refused by the board's start time: that would
   read every idle member stale after each Kosmos restart or update, the complaint this answers.
   Known: Antigravity and Muse report their launch as an `idle` (no turn yet), so a restarted one reads "when it went
   idle" where a Claude member reads "when this session started"; it cannot hide a gap (review 4). */
const REPORTS_WORKING = new Set(['claude', 'gemini', 'grok', 'antigravity', 'muse']);
// #5635 F2 (0.7.48): runners whose only reports are turn ends (idle), so their work can be counted in turns, not timed.
const REPORTS_TURN_ENDS = new Set(['codex']);
const TURN_END_SAME_MS = 2 * 60000;   // idle reports this close together are the same turn ending
// A turn-ends-only summary is never excused past this much clock time: it bounds a seat whose turn-end reports stopped
// arriving (no rows read as no turns). Six rhythms; the 0.7.48 GPT repro was 18 hours.
const TURN_ENDS_CAP_MS = 6 * SUMMARY_RHYTHM_HOURS * 3600000;
function idleExcused(summary, member, readReport, nowMs) {
  if (!summary || summary.state !== 'stale' || !summary.at) return summary;
  if (!member || !member.present || !member.tied || member.state !== 'idle') return summary;
  /* Review 4/5: only a runner known to REPORT working too, so a newer working report always replaces an old idle. Codex
     reports idle and nothing else (bin/codex-report-bridge.js), and a paneless member (Windows, remote) carries no
     runner at all; for either, an older idle after an unfinished turn would hide hours of unsummarised work. An
     allowlist, so a runner added later is not excused until someone checks its bridge.
     NOTE: workExcused (#5635 F2, 0.7.48) does excuse codex by counting turn ends, accepting that cost on Josh's ask;
     this function stays strict because it says "idle since", which a running turn would make false. */
  if (!REPORTS_WORKING.has(member.runner)) return summary;
  let rep = null;
  try { rep = readReport(member.sessionName); } catch { rep = null; }
  /* Review 2: `started` too (a Claude agent reports started at launch where Antigravity and Muse report idle, so a
     member restarted and given no turn reads alike across families), and never an operator's clear: that is when the
     person cleared a stuck report, not when the agent stopped. */
  if (!rep || rep.found !== true || (rep.state !== 'idle' && rep.state !== 'started') || rep.by === 'operator') return summary;
  const idleAt = Date.parse(rep.at);
  const wroteAt = Date.parse(summary.at);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!Number.isFinite(idleAt) || !Number.isFinite(wroteAt) || idleAt > now) return summary;
  // Review 1: a summary written AFTER the idle report (a later turn whose idle was lost, or skewed clocks) is not one
  // that "was current when it went idle"; it stays stale rather than print an idle time before the summary.
  if (wroteAt > idleAt) return summary;
  if (idleAt - wroteAt > SUMMARY_RHYTHM_HOURS * 3600000) return summary;
  // Review 3: a `started` is a restart, not a turn's end, so it is said as such ("when this session started").
  return { ...summary, state: 'idle', idleKind: rep.state === 'started' ? 'started' : 'idle', idleSince: new Date(idleAt).toISOString(), idleMinutes: Math.max(0, Math.round((now - idleAt) / 60000)) };
}

/* #4581 (10-05 user diagnostic R9, on 0.7.22): idleExcused measures from the member's LATEST idle report, and any turn
   while the project is quiet (a community prompt every few hours, a room post) moves that report on, so a summary
   written when the work ended reads as behind for days. The rhythm is a summary every four hours of WORK, so on a
   project with no open task, the clock that matters is when the work ended: for a member that held parts here, the
   newest close of its own parts (quietKind 'own'), else the newest close of any task or part here ('project'). A stale
   summary of an idle member written no earlier than the rhythm before that reads 'quiet', with quietSince. A project that has never had a task has no such time and is left as it
   was, and so is one with any open task: there is work to summarise. Weakest premise: work done outside any task
   (a member asked in a room or a DM to do something) leaves no task time, so it is not counted here. */
function lastWorkAt(tasks, who) {
  const tasksMod = require('./tasks');
  let at = NaN;
  const take = (v) => { const t = Date.parse(v); if (Number.isFinite(t) && !(t <= at)) at = t; };
  for (const t of Array.isArray(tasks) ? tasks : []) {
    if (!t) continue;
    if (who === undefined) take(t.closedAt);
    for (const part of tasksMod.partsOf(t)) {
      if (!part) continue;
      if (who === undefined) take(part.closedAt);
      else if (part.who === who) take(part.closedAt || t.closedAt);
    }
  }
  return at;
}
/* Review 2 (Opus): the summary is the AGENT's, shared by all its projects, so work on another project counts. Busy when
   it holds an open part on any project, or any part of its closed more than the rhythm after the summary. An
   unreadable store (null) is busy. */
function busyElsewhere(allProjects, sessionName, wroteAt) {
  if (!Array.isArray(allProjects)) return true;
  const tasksMod = require('./tasks');
  for (const q of allProjects) {
    for (const t of (q && Array.isArray(q.tasks)) ? q.tasks : []) {
      if (!t) continue;
      for (const part of tasksMod.partsOf(t)) {
        if (!part || part.who !== sessionName) continue;
        const closed = Date.parse(part.closedAt || t.closedAt);
        if (!Number.isFinite(closed)) return true;
        if (closed - wroteAt > SUMMARY_RHYTHM_HOURS * 3600000) return true;
      }
    }
  }
  return false;
}
function quietExcused(summary, member, tasks, nowMs, allProjects) {
  if (!summary || summary.state !== 'stale' || !summary.at) return summary;
  if (!member || !member.present || !member.tied || member.state !== 'idle') return summary;
  if (openTasks(tasks).open !== 0) return summary;
  const own = lastWorkAt(tasks, member.sessionName);
  const quietKind = Number.isFinite(own) ? 'own' : 'project';
  const endedAt = quietKind === 'own' ? own : lastWorkAt(tasks);
  const wroteAt = Date.parse(summary.at);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!Number.isFinite(endedAt) || !Number.isFinite(wroteAt)) return summary;
  if (endedAt - wroteAt > SUMMARY_RHYTHM_HOURS * 3600000) return summary;
  if (busyElsewhere(typeof allProjects === 'function' ? allProjects() : allProjects, member.sessionName, wroteAt)) return summary;
  return { ...summary, state: 'quiet', quietKind, quietSince: new Date(endedAt).toISOString(), quietMinutes: Math.max(0, Math.round((now - endedAt) / 60000)) };
}

/* kosmos#5635 F2 (0.7.50): how long one Claude `working` report counts as work. Infinity for any other runner (see
   workExcused). Review 2: the same cap summarydue-nudge.js puts on a working gap (WORK_GAP_CAP_MS, 30 min): the same value,
   anchored differently (here at the report's own time, there at the previous row; the nudge counts nothing after the
   last report, this counts up to the cap); the board's 5-minute decay (status.js) undercounted a long tool call or a long stretch of
   thinking, neither of which heartbeats. Read lazily (summarydue-nudge requires this module); 30
   minutes if it cannot be read. */
function workingCapMs(member) {
  if (!member || member.runner !== 'claude') return Infinity;
  let cap = 30 * 60 * 1000;
  try { const c = require('./summarydue-nudge').WORK_GAP_CAP_MS; if (Number.isFinite(c) && c > 0) cap = c; } catch { /* 30 minutes */ }
  return cap;
}

/* kosmos#5635 F2 (five-family reports on 0.7.45 and 0.7.46): every seat wrote a summary in the morning, went idle, and was
   woken by a request five hours later; at the first minute of that new work the board read all five "older than the
   4-hour rhythm". idleExcused only helps a member idle NOW, and its latest idle report moves on with every short
   prompted turn, so a working member, or one that answered a community prompt, fell back to clock time. The rhythm is a
   summary every four hours of WORK, so this measures exactly that: the time the member's own reports show it working
   since the summary was written. At or under the rhythm, the summary reads 'worked' with workMinutes.
   FIRST, the rule's limit (0.7.48, Josh: "no reported work since its last summary reads current whatever its state at
   the moment"): only reported work is counted, so a member whose working report was lost reads current however long it
   has really been working; the "errs toward stale" points below hold only for what was reported.
   - A runner that reports working too (REPORTS_WORKING) is timed. One that reports turn ends only (REPORTS_TURN_ENDS,
     codex) is counted in turns instead (below); any other runner is left as it was.
   - Busy is any report but idle, started and stopped (as communityturn's workedSince), so a wait (needs_you, blocked,
     a provider failure) counts as work: it errs toward stale. (For codex only a wait reported after the summary counts.)
   - The stretch before the member's first report after the summary is counted as work unless an earlier report shows
     what it was doing then; a history cut short (selfreport's bounded tail) that starts after the summary is unknown,
     and leaves the summary as it was.
   - Known, as for idleExcused: reports reach the store only while the board runs, so work while it was down reads as
     whatever the last report said, and with no cap on the clock age for the timed runners (decided in the plan; turn-
     ends-only runners are capped by TURN_ENDS_CAP_MS) that holds however long the
     outage, except for a Claude member since 0.7.50: its last working counts at most WORK_GAP_CAP_MS (30 min), so
     hours worked through an outage read as half an hour (errs toward current; #5635 F2). Unlike idleExcused this also applies to a member working now.
   - Since 0.7.48 (Josh): the board's read of the screen adds nothing (the limit stated first, above). */
function workExcused(summary, member, readHistory, nowMs) {
  if (!summary || summary.state !== 'stale' || !summary.at) return summary;
  if (!member || !member.present || !member.tied) return summary;
  const reportsWorking = REPORTS_WORKING.has(member.runner);
  /* #5635 F2 (0.7.48 five-family report, Josh 2026-10-14): a runner that reports turn ends only (codex) cannot be timed;
     it reads current while at most one turn has ended since the summary was written (the turn that wrote it), and
     stale once a later turn has ended. Known costs, chosen over never excusing it (the GPT repro): a later turn still
     running reads current however long it runs, and so does the writing turn itself when no turn has ended since; so
     does an agent in a blocked or needs-you wait standing from before the summary was written (selfreport refuses the
     automatic idle then) or one whose turn-end
     reports stopped arriving (bounded by TURN_ENDS_CAP_MS); a short prompted turn ending, or a manual idle report,
     makes it stale again; and if the writing turn's idle lands BEFORE the summary's time (clock skew, a late write), the
     next turn's idle is taken for it, so two real turns read as one. */
  if (!reportsWorking && !REPORTS_TURN_ENDS.has(member.runner)) return summary;
  let rows = null;
  try { rows = readHistory(member.sessionName); } catch { rows = null; }
  if (!Array.isArray(rows)) return summary;
  const wroteAt = Date.parse(summary.at);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!Number.isFinite(wroteAt) || wroteAt > now) return summary;
  /* Review 3: an operator's clear is when a person cleared a report, not when the agent stopped (as idleExcused and
     idleNoted refuse it), so it changes nothing here. */
  const read = rows.filter((r) => r && Number.isFinite(r.at) && r.at <= now && typeof r.state === 'string');
  // Review 3: a cut history is judged by where the file's tail starts (its first row not dated after now), before any
  // reordering.
  if (rows.truncated === true && (!read.length || read[0].at > wroteAt)) return summary;
  const kept = read.filter((r) => r.by !== 'operator');
  // Review 1: in time order (stable, so equal times keep file order); a clock stepped back must not shorten the work.
  const valid = kept.map((r, i) => ({ r, i })).sort((a, b) => (a.r.at - b.r.at) || (a.i - b.i)).map((x) => x.r);
  const busy = (st) => st !== 'idle' && st !== 'started' && st !== 'stopped';
  if (!reportsWorking) {
    if (now - wroteAt > TURN_ENDS_CAP_MS) return { ...summary, untimed: true };   // #6329: too old to time from turn ends
    const after = valid.filter((r) => r.at > wroteAt);
    // A busy report it filed itself (kosmos report working, needs_you, blocked) is reported work: left stale, even when
    // the wait has since been answered (errs toward stale).
    if (after.some((r) => busy(r.state))) return { ...summary, waitedSince: true };   // #6329: its own busy or wait report
    // Idle rows within TURN_END_SAME_MS of the one before are one turn end (an automatic idle and a manual one together);
    // a real second turn that short is counted with the first, the window's known cost. The window chains (each idle is
    // measured from the one before), so a run of idles each under 2 min apart is one turn end.
    let turnsEnded = 0; let lastIdle = -Infinity;
    for (const r of after) {
      if (r.state !== 'idle') continue;
      if (r.at - lastIdle > TURN_END_SAME_MS) turnsEnded += 1;
      lastIdle = r.at;
    }
    // #6329: when it stays stale, the count that decided it travels with it, so the line can say why.
    // turnsEnded counts the turn that wrote the summary, so the later turns are one fewer (it inherits the caveat above:
    // if the writing turn's idle landed before the summary's time, this is one too many).
    return turnsEnded <= 1 ? { ...summary, state: 'worked', workMinutes: 0, turnsOnly: true } : { ...summary, turnsSince: turnsEnded - 1 };
  }
  let state = null;   // what the member was doing at wroteAt: its last report at or before it; none known reads as busy
  let stateAt = NaN;  // when that report was filed (the cap below runs from it)
  for (const r of valid) { if (r.at <= wroteAt) { state = r.state; stateAt = r.at; } }
  /* kosmos#5635 F2 (0.7.50 five-family report, Josh 2026-10-15, the Claude seat): its reports went working, idle,
     working within two seconds and then nothing for 18 hours, and that last `working` counted all 18 as work. A Claude
     member heartbeats `working` on its tool calls (once a minute at most), so a working report with nothing after it
     says little past that; for it, a working stretch counts at most to that report's time plus workingCapMs (30 min, the
     cap summarydue-nudge.js already puts on a working gap). Only Claude: other runners can file one automatic working at a turn's
     START, so capping theirs would drop hours of real work. Antigravity heartbeats like Claude only on a Mac with its
     hooks installed (not in a git project; not on Windows), which this reader cannot tell apart, so it is not capped:
     an interrupted Antigravity turn can still count a night as work (a known gap, review 5). Waits
     (needs_you, blocked) are not capped: they are long by nature. Known cost, in the direction Josh's 0.7.48 rule already
     takes (only reported work counts): one tool call or a stretch of thinking longer than 30 min with no heartbeat
     between (a subagent's tool calls most likely heartbeat too, so its run is usually counted) is counted only to the cap. A Claude member whose report hook is
     missing or failing files working only by hand, and each such report also counts only to the cap. Known cost
     the other way (review 8): the hook sends reports in the background and the board stamps arrival, so a turn's last
     heartbeat can land just after its idle (the F2 night may be that); each such turn adds up to the cap (WORK_GAP_CAP_MS) of
     work that did not happen, where it used to add all the time to the next report. */
  const cap = workingCapMs(member);
  const span = (st, at, a, b) => (st === 'working' && Number.isFinite(cap) && Number.isFinite(at) ? Math.max(0, Math.min(b, at + cap) - a) : b - a);
  let from = wroteAt;
  let worked = 0;
  let reportedWorking = 0;   // #6329: the part of `worked` that `working` reports stand behind (not waits, not unknown)
  const add = (st, ms) => { worked += ms; if (st === 'working') reportedWorking += ms; };
  for (const r of valid) {
    if (r.at <= wroteAt) continue;
    if (state === null || busy(state)) add(state, span(state, stateAt, from, r.at));
    state = r.state;
    stateAt = r.at;
    from = r.at;
  }
  /* #5635 F2 (0.7.48 five-family report, Josh 2026-10-14: "a seat with no reported work since its last summary reads
     current whatever its state at the moment of the check"): only REPORTED work counts. The time since the last report
     is work only when that report says busy (or there is none); the board's read of the screen right now does not add
     to it. This replaces review 3's rule that the board's busy read wins (#1995). */
  if (state === null || busy(state)) add(state, span(state, stateAt, from, now));
  /* #6329: stale because more than the rhythm was counted as work since it was written. Said as reported work only when
     `working` reports stand behind all of it; waits and stretches with no report are counted too (errs toward stale),
     and then the line says so instead. */
  if (worked > SUMMARY_RHYTHM_HOURS * 3600000) {
    // Reported work alone past the rhythm is said as such, even if waits were counted too.
    const byReports = reportedWorking > SUMMARY_RHYTHM_HOURS * 3600000;
    return { ...summary, workedSince: Math.ceil((byReports ? reportedWorking : worked) / 60000), workAllReported: byReports || reportedWorking >= worked };
  }
  /* The stretch it is in now: back from its latest report while they say busy. A heartbeating runner (a working cap) is
     timed between its working reports, so one dangling row after an idle adds nothing; one that files a single working at
     a turn's start is timed from that report. Zero unless its latest report says working. */
  let stretch = 0;
  if (state === 'working') {
    let first = NaN; let last = NaN;
    for (let i = valid.length - 1; i >= 0 && valid[i].at > wroteAt && busy(valid[i].state); i -= 1) {
      if (valid[i].state === 'working') { if (!Number.isFinite(last)) last = valid[i].at; first = valid[i].at; }
    }
    if (Number.isFinite(first)) stretch = (Number.isFinite(cap) ? last : now) - first;
  }
  if (wallClockStale(summary, member, stretch)) return { ...summary, wallClock: true };   // #5635 (0.7.83 report), #8298
  // Review 5: rounded up, so any reported work reads as at least a minute, never as none.
  return { ...summary, state: 'worked', workMinutes: Math.max(0, Math.ceil(worked / 60000)) };
}

/* kosmos#5635 F2 (Josh's multi-model feedback on 0.7.27): every member of a project with no open work read "older than
   the 4-hour rhythm", 16 hours to 2 days, so the line could not tell idle from overdue. idleExcused and quietExcused
   above only RE-LABEL a summary they can prove was current when the work stopped, and both leave cases out on purpose
   (a runner that reports idle only, a project that never had a task, work outside any task). For what is still stale,
   this adds the one fact that tells the two apart, without claiming more: the member is idle now, and since when (its
   latest idle or started report, never an operator's clear). Any runner: it is the member's report, said as a report,
   and the state stays 'stale'. */
function idleNoted(summary, member, readReport, nowMs) {
  if (!summary || summary.state !== 'stale') return summary;
  /* #5635 F2 (0.7.33 report: "the flag does not use the idle or rate-limited states"): a member the board reads as
     rate limited now cannot work, so its line says that instead of reading as overdue. The board's own state, said as
     what it is now; when it began is not known, so no time is claimed. */
  if (member && member.present && member.tied && member.state === 'rate_limited') return { ...summary, limitedNow: true };
  if (!member || !member.present || !member.tied || member.state !== 'idle') return summary;
  let rep = null;
  try { rep = readReport(member.sessionName); } catch { rep = null; }
  if (!rep || rep.found !== true || (rep.state !== 'idle' && rep.state !== 'started') || rep.by === 'operator') return summary;
  const at = Date.parse(rep.at);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!Number.isFinite(at) || at > now) return summary;
  // Review 1: a summary written AFTER the idle report means a later turn whose idle was lost; saying "idle since" an
  // earlier time would contradict it, as idleExcused's review 1 refuses to.
  const wroteAt = Date.parse(summary.at);
  if (Number.isFinite(wroteAt) && wroteAt > at) return summary;
  /* Review 1: a runner that reports idle only (Codex) or carries none can have worked since; its line says what it
     reported, never that it has been idle since then (idleReported). */
  /* Review 2: whether it was written more than the rhythm before the idle report, measured here (not inferred from
     idleExcused having refused), so the words that say so are always backed by this read. */
  const beforeIdleGap = Number.isFinite(wroteAt) && at - wroteAt > SUMMARY_RHYTHM_HOURS * 3600000;
  return { ...summary, beforeIdleGap, idleKind: rep.state === 'started' ? 'started' : 'idle', idleReported: !REPORTS_WORKING.has(member.runner), idleSince: new Date(at).toISOString(), idleMinutes: Math.max(0, Math.round((now - at) / 60000)) };
}

/**
 * The payload for one project, from a projects.list() entry (already described against the roster).
 * @param {object} p      one element of projects.list(roster)
 * @param {Array} roster  the cards the list was described against (for each member's model)
 * @param {{ now?: number, folderOf?: (sessionName: string) => string|null, readBrief?: (folder: string) => object,
 *   readReport?: (sessionName: string) => object, readHistory?: (sessionName: string) => Array|null,
 *   allProjects?: Array|null }} [o]
 *   readHistory: the member's report history (selfreport.history); when readReport is given and this is not, none.
 *   allProjects: every stored project, for the cross-project check (busyElsewhere); null means the store could not be
 *   read (no member reads quiet); omitted, the store is read when a member first needs it.
 * Each member's `summary` is summaryFreshness's answer, or (#4581 N10, idleExcused) a stale one marked
 * { state: 'idle', idleKind: 'idle'|'started', idleSince, idleMinutes } when it was current as the member stopped, or
 * (#4581 R9, quietExcused) { state: 'quiet', quietKind: 'own'|'project', quietSince, quietMinutes } when it was current
 * as its own tasks here, or the project's, ended, or (#5635 F2, workExcused) { state: 'worked', workMinutes } when the
 * member's reports show at most the rhythm of work since it was written (for a turn-ends-only runner, at most the turn
 * that wrote it has ended: { turnsOnly: true, workMinutes: 0 }).
 */
function overviewOf(p, roster, o) {
  const opts = o || {};
  const readReport = opts.readReport || ((name) => { try { return require('./selfreport').read(name); } catch { return null; } });
  /* #5635 F2: a caller that supplies its own report source and no history gets no history (workExcused then leaves the
     summary as it was), so a view never mixes that source with the store's record of a different timeline. */
  const readHistory = opts.readHistory || (opts.readReport ? (() => null)
    : ((name) => { try { return require('./selfreport').history(name); } catch { return null; } }));
  const folderOf = opts.folderOf || ((name) => { try { return require('./create').workerDir(name); } catch { return null; } });
  const readBrief = opts.readBrief || require('./brief').readBrief;
  const BRIEF_LIMIT = require('./brief').MAX_BYTES;
  // Read once, and only when a member reaches busyElsewhere (review 3).
  let allRead = false; let all = null;
  const allProjects = () => {
    if (!allRead) {
      allRead = true;
      if (opts.allProjects !== undefined) all = opts.allProjects;
      else { try { all = require('./projects').readAll(); } catch { all = null; } }
    }
    return all;
  };
  const cards = Array.isArray(roster) ? roster : [];
  const brief = readBrief(p.folder) || { goal: null, done: null, found: false };
  /* kosmos#9837: what the members reach, only when the caller hands the sources in (`held`: the board's disk-only
     list; `found`: connfound.list(); `reachOf(sessionName)`: that agent's plugin reach). A caller that hands none in
     gets no `connections` at all, and `project show` then prints nothing about them. Names only: see
     engine/roomconnections.js. */
  const conn = opts.connections && typeof opts.connections === 'object' ? opts.connections : null;
  const roomconn = conn ? require('./roomconnections') : null;
  const reachOf = conn && typeof conn.reachOf === 'function' ? conn.reachOf : (() => null);
  const members = (p.agents || []).map((m) => {
    const card = m.tied ? cards.find((c) => c && c.sessionName === m.sessionName) : null;
    return {
      name: m.name,
      sessionName: m.sessionName,
      role: m.role || null,
      /* #4896: the role as the board says it (roles.roleTitle), worked out HERE, in the board, which holds the
         same downloaded catalogue the page learns its titles from. The CLI only prints it: requiring roles.js in
         the CLI would read the store there and can print a catalogue line on stderr (review 1). */
      roleTitle: m.role ? require('./roles').roleTitle(m.role) : null,
      // #5300: what the member said it does on this project.
      roleHere: typeof m.roleHere === 'string' && m.roleHere ? m.roleHere : null,
      state: m.present && m.tied ? m.state : 'unknown',
      present: Boolean(m.present),
      family: m.tied ? familyOf(m.runner, m.sessionName) : null,
      model: (card && (card.modelName || card.model)) || null,
      // kosmos#9837. The board hands no reach for a pane it cannot tie to this member (server.js memberPluginReach).
      ...(conn ? { connections: roomconn.memberConnections(m.sessionName, (() => { try { return reachOf(m.sessionName); } catch { return null; } })(), conn.found) } : {}),
      /* Only for a member tied to its pane (round 1): a stranger's pane holding the name must not have a folder
         derived from that name reported as this member's summary. */
      /* Round 2: only a live pane that is NOT this member (a stranger holding the name) is kept off its folder. A
         member that is not running is still this member, and its last summary is exactly what a PM checks. */
      summary: (m.present && !m.tied) ? { state: 'nofolder', file: null, at: null, ageMinutes: null } : idleNoted(workExcused(quietExcused(idleExcused(summaryFreshness(folderOf(m.sessionName), opts.now), m, readReport, opts.now), m, p.tasks, opts.now, allProjects), m, readHistory, opts.now), m, readReport, opts.now),
    };
  });
  return {
    id: p.id,
    name: p.name,
    ...(conn ? { connections: (() => { const c = roomconn.computerConnections(conn.held); return { computer: c ? c.connected : null, unsure: c ? c.unsure : [] }; })() } : {}),   // kosmos#9837
    folder: p.folder || null,
    /* #4927 review 1: whether that folder is there on this computer, so `project show` does not hand back a path the
       join line has just said is gone. */
    // The bare state name ('readable', 'missing', ...), unlike describe()'s folderState object, hence its own key.
    folderStatus: p.folderState && typeof p.folderState.state === 'string' ? p.folderState.state : null,
    archived: p.archived === true,
    testOnly: p.testOnly === true,   // kosmos#8236
    description: p.description || '',
    goal: brief.goal,
    done: brief.done,
    doneSection: brief.doneSection !== false,   // #4583: a brief with no Done section says so; unknown (absent) keeps the old words
    briefFound: brief.found === true,
    /* kosmos#8663: why nothing was read ('missing', 'symlink', 'not_a_file', 'too_large', 'unreadable'), and for a
       brief too large to read its size and the limit, so `project show` can say which instead of "no readable brief". */
    briefWhy: brief.found === true ? null : (typeof brief.why === 'string' ? brief.why : null),
    briefBytes: brief.found !== true && brief.why === 'too_large' && Number.isFinite(brief.size) ? brief.size : null,
    briefLimit: BRIEF_LIMIT,
    members,
    tasks: openTasks(p.tasks, p.paused === true),
    records: recordsSummary(p.id),
    activity: activityOf(p, opts),   // kosmos#8996
    ...(opts.files !== undefined ? { agentFiles: agentFilesOf(opts.files) } : {}),   // kosmos#9843
    ...(opts.roomLeaves === true ? { roomLeaves: true } : {}),   // kosmos#9843: posts in its room go to another Kosmos
  };
}

/* kosmos#9843: the files this project's agents wrote, for `project show` and the project page: who was first seen
   writing each (and whether that agent MADE it), and one line read from the file itself. The caller supplies them
   (`opts.files`): { rows: [{ name, by, made, line }], more } with the newest first, or null when the folder could not
   be read. Only those four fields pass, as text, each bounded; nothing else a caller put on a row leaves here. A
   caller that supplies nothing gets no `agentFiles` at all (an older board), so a reader can tell "none" from
   "not asked". */
const AGENT_FILES_MAX = 20;
function agentFilesOf(files) {
  /* Review 1: withheld from an agent that is not on the project (the caller decides; see the overview route). Said, so
     the reader can tell it from "none". */
  if (files && typeof files === 'object' && files.withheld === true) return { rows: [], more: 0, withheld: true };
  if (!files || typeof files !== 'object' || !Array.isArray(files.rows)) return null;
  const rows = [];
  for (const r of files.rows) {
    if (rows.length >= AGENT_FILES_MAX) break;
    if (!r || typeof r !== 'object' || typeof r.name !== 'string' || !r.name || typeof r.by !== 'string' || !r.by) continue;
    rows.push({ name: r.name.slice(0, 300), by: r.by.slice(0, 80), made: r.made === true, line: typeof r.line === 'string' ? r.line.slice(0, 200) : '' });
  }
  const dropped = files.rows.length - rows.length;
  const more = (Number.isSafeInteger(files.more) && files.more > 0 ? files.more : 0) + (dropped > 0 ? dropped : 0);
  return { rows, more, ...(files.partial === true ? { partial: true } : {}) };   // partial: the folder was too big to list whole
}

/* kosmos#8996: when anything last happened on the project, and whether it has been quiet long enough to tell the person.
   An agent on a quiet project could not tell "new" from "quiet long enough that the person should hear", so each picked
   its own threshold. Activity is the newest of: a post in its room (messages.lastPostAt, which leaves out Kosmos's own
   notes, #6341), any task's last activity (tasks.lastActivityOf, the board's "Quietest first" measure), and the project
   being made. A project whose quiet is expected (paused, archived, a test project, the starter project with no task, or
   parked: every unfinished task on hold or built, where a hold waiting on an outside event does not count, kosmos#10959)
   says why and is never called quiet. A room log that cannot be read
   makes the answer "cannot say", never "quiet". This is a line of text for `project show`; it raises nothing on the
   board (#6209, #6341: no new "needs you"). */
const QUIET_DAYS = 14;
function activityOf(p, o) {
  const opts = o || {};
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  let room;
  try { room = opts.lastPostAt ? opts.lastPostAt(p.id) : require('./messages').lastPostAt(p.id); } catch { room = undefined; }
  const readTask = opts.lastActivityOf || ((id, t) => require('./tasks').lastActivityOf(id, t));
  const taskAt = (id, t) => { try { return readTask(id, t); } catch { return null; } };   // review 2: guarded, injected or not
  const seen = [];
  /* A post or a task time in the future (clock skew, a wrong zone on an outside post, a clock stepped back) is read as
     now. Review 6: the readers return only the newest time, so dropping it would hide every older one under it, and a
     busy project could be called quiet; read as now, it errs toward "not quiet", never toward a false notice. The
     making in the future proves nothing and is left out, so it can never outrank a real post. */
  const add = (ms, kind) => {
    if (!Number.isFinite(ms)) return;
    if (kind === 'made' && ms > now) return;
    seen.push({ ms: Math.min(ms, now), kind });
  };
  if (Number.isFinite(room)) add(room, 'post');
  for (const t of Array.isArray(p.tasks) ? p.tasks : []) add(Date.parse(taskAt(p.id, t)), 'task');
  add(Date.parse(p.createdAt), 'made');
  /* Why quiet is expected here, when it is ('paused' | 'archived' | 'test' | 'starter' | 'parked'), else null. Review 3: a
     test project (#8236: its agents do only what they are asked) and the starter project Kosmos seeded (#8832) are quiet
     by design, as a paused one is. Review 4: the reason itself, not one flag for all of them, so the line names it. */
  let isTest = p.testOnly === true;
  let isStarter = p.starter === true;
  try { const pj = require('./projects'); isTest = isTest || pj.isTestOnly(p); isStarter = isStarter || pj.isStarter(p); } catch { /* the payload's own flags */ }
  /* Review 5: the starter project only while it holds no task, open or finished. Work put there (a task) is watched like any
     project's (the Assigner's isStarterGoal draws the same line for a goal the person wrote). */
  const hasTasks = Array.isArray(p.tasks) && p.tasks.some(Boolean);
  const set = p.archived === true ? 'archived' : p.paused === true ? 'paused' : isTest ? 'test' : (isStarter && !hasTasks) ? 'starter' : null;
  /* Review 1: a project whose every unfinished task is on hold, or built and waiting on a release or a check, is parked
     on purpose, and its quiet is expected too (#6341 removed that kind of flag). At least one such task, none in work. */
  let parked = false;
  let eventWait = false;   // kosmos#10959: every unfinished task waits, and at least one only on an outside event
  try {
    /* listGroup on the stored task, without projectPaused (a paused project's own reason wins above, so a task held only
       by the pause never decides this). Review 2: a hold
       whose own reopening condition is met (its date passed, the task it waits for closed) is not parked: it should
       have reopened, and nothing clears the flag by itself. */
    const { listGroup, holdUntilState } = require('./tasks');
    const left = (Array.isArray(p.tasks) ? p.tasks : []).filter((t) => t && listGroup(t) !== 'done');
    const waits = (t) => {
      const g = listGroup(t);
      if (g === 'built') return true;
      if (g !== 'held') return false;
      const u = holdUntilState(p, t, now);
      /* kosmos#10959, decided: an outside event (#10951) is never checked, so its hold does not make the project parked.
         Placing the hold is task activity, so the project still has the normal 14 quiet days from then; past them the
         quiet notice asks for one post in the room, the only check such a wait gets. holdstale does not cover it: it
         fires only after the owner's posts, never in a silent room (holdstale.js, the MIN_POSTS rule). A hold with no
         condition stays parked: it names no end, so nothing it waits for can have passed unnoticed. The members still
         rest (eventWait, for restingWhy): their work waits too. */
      if (u && u.unchecked === true) return 'event';
      return !(u && u.met === true);
    };
    const w = left.map(waits);
    parked = left.length > 0 && w.every((x) => x === true);
    eventWait = left.length > 0 && !parked && w.every(Boolean);
  } catch { parked = false; eventWait = false; }
  const expected = set || (parked ? 'parked' : null);
  /* kosmos#9186: how many open or on-hold tasks wait on a project with NO agent member: nothing can move them, and a newly
     added coordinator could not tell staffing from a pause. Built tasks wait on a release, not on an agent, and are left
     out. 0 when it has a member or no such task. listGroup reads the stored task without projectPaused, so in a paused
     project an open task counts as open (the paused sentence covers it). */
  let unstaffed = 0;
  try {
    const { listGroup } = require('./tasks');
    /* review 1: on the real path (overviewOf of a described project) each member is an object with a sessionName; a stored
       project holds names. Either counts; an empty entry does not. */
    const named = (a) => (typeof a === 'string' ? a : (a && typeof a.sessionName === 'string' ? a.sessionName : ''));
    const members = Array.isArray(p.agents) ? p.agents.filter((a) => named(a)) : [];
    if (!members.length) unstaffed = (Array.isArray(p.tasks) ? p.tasks : []).filter((t) => t && (listGroup(t) === 'open' || listGroup(t) === 'held')).length;
  } catch { unstaffed = 0; }
  const base = { quietDays: QUIET_DAYS, expected, unstaffed, ...(eventWait && !set ? { eventWait: true } : {}) };
  if (room === undefined) return { at: null, kind: null, ageDays: null, quiet: false, unknown: true, ...base };
  if (!seen.length) return { at: null, kind: null, ageDays: null, quiet: false, unknown: false, ...base };
  // The newest wins; on a tie, a post or a task says more than the making.
  seen.sort((a, b) => b.ms - a.ms || (a.kind === 'made') - (b.kind === 'made'));
  const last = seen[0];
  const ageDays = Math.floor((now - last.ms) / 86400000);
  return { at: new Date(last.ms).toISOString(), kind: last.kind, ageDays, quiet: !expected && ageDays >= QUIET_DAYS, unknown: false, ...base };
}

/* #6994: how many records the project keeps and how many are stale, for `project show` (the rows themselves are read
   with `kosmos records`, and describe() leaves them out of every project read). null when they cannot be read. */
function recordsSummary(id) {
  try {
    const l = require('./records').list(id);
    return { total: l.rows.length, stale: l.stale, label: l.label, staleDays: l.staleDays };
  } catch { return null; }
}

/** The payload for the list: one short row per project. */
function listOf(described) {
  return (Array.isArray(described) ? described : []).map((p) => {
    const members = p.agents || [];
    const families = [...new Set(members.filter((m) => m.tied).map((m) => familyOf(m.runner, m.sessionName)).filter(Boolean))];
    return {
      id: p.id,
      name: p.name,
      archived: p.archived === true,
      folder: p.folder || null,
      members: members.length,
      families,
      /* Members waiting on the person at all, whichever project their question is about: the project's own
         summary.needsYou counts only questions tied to this project, and an agent whose question is not tied
         to any is still waiting (measured: a Codex member asking read 0 there). */
      /* #6341: not a member the person quieted on THIS project: a row they dismissed here (whichever project its question
         is about: dismissing it here is their word that this project's list should not carry it), or any member of a
         paused or archived project except one asking about another project, which still waits. A quiet room drops none:
         this count is "waiting on the person at all, whichever project", and an idle room says nothing about that. */
      needsYou: members.filter((m) => m.present && m.tied && m.state === 'needs_you'
        // Review 7: a paused project does not drop a question about ANOTHER project ('elsewhere'): that one still waits.
        && !(m.needsYouQuiet && (m.needsYouQuiet.because === 'dismissed'
          || (m.needsYouQuiet.because === 'paused' && m.needsYouQuiet.reason !== 'elsewhere')))).length,
      tasks: openTasks(p.tasks, p.paused === true),
    };
  });
}

/* Text from a person or a file, printed on one line: control characters and line breaks become spaces,
   so a name or a brief can never print a line of its own. */
function one(v) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    /* Round 3: only the invisibles that can hide or reorder text go: bidi overrides, isolates and marks, the
       zero-width space and BOM, word joiners, and the Unicode tag block (read by a model, invisible to a person),
       except inside an emoji flag sequence, where tags ARE the flag. The zero-width joiner and non-joiner stay:
       family emoji and Persian and Indic spellings need them, and they reorder or hide nothing. */
    /* Round 4: a flag is the black-flag mark and 4 to 6 lowercase or digit tags then the terminator (gbeng, gbsct,
       usca); an unbounded run was itself a hidden channel. Also gone: the variation-selector supplement, the
       deprecated format controls, interlinear annotation marks, and the Hangul fillers (they print as blank). */
    .replace(/(\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{4,6}\u{E007F})|[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]|[\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u061c\u00ad\ufeff\ufff9-\ufffb\u115f\u1160\u3164\uffa0]/gu, (m, flag) => flag || '')
    /* Round 5: joiners and variation selectors are legitimate one or two at a time (a family emoji, a Persian word,
       a flag's VS16 then ZWJ), and a covert channel in runs (zero-width steganography), so a run of three or more
       goes. */
    .replace(/[\u200c\u200d\ufe00-\ufe0f]{3,}/g, '')
    .replace(/\s+/g, ' ').trim();
}
/* A folder path is printed exactly, not tidied (round 3: collapsing spaces or dropping joiners printed a different,
   non-existent path, and a path is the one value an agent acts on). Only what would break the line or hide or reorder
   text is replaced, by a visible "?", so the reader can see the path is not shown as it is. */
function pathText(v) {
  return String(v == null ? '' : v)
    /* Round 5: the same carriers the name filter drops (soft hyphen, deprecated format controls, interlinear marks,
       Hangul fillers, the variation-selector supplement, runs of joiners), each shown as "?" rather than removed. */
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u061c\u00ad\ufeff\ufff9-\ufffb\u115f\u1160\u3164\uffa0]|[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]|[\u200c\u200d\ufe00-\ufe0f]{3,}/gu, '?');
}
function span(minutes) {
  if (minutes < 60) return minutes + ' min';
  return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
}
function ago(minutes) {
  if (minutes == null) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes + ' min ago';
  const h = Math.floor(minutes / 60);
  if (h < 48) return h + 'h ' + (minutes % 60) + 'm ago';
  return Math.floor(h / 24) + ' days ago';
}
function taskLine(t) {
  /* Numbers only (round 4): a board answer's counts can never print text of their own. */
  const n = (x) => Math.max(0, Math.floor(Number(x) || 0));
  if (!t || !n(t.total)) return 'no tasks yet';
  /* kosmos#8917: the task list's own groups, in its order, by its words, so "2 open" here is what `kosmos task list
     --state open` lists (built and held are no longer counted as open). Groups with none are left out; "open" always
     shows, so a project with nothing left to start says "0 open". An older board sends no groups: the old words. */
  const g = t.groups;
  if (g && typeof g === 'object') {
    return [n(g.open) + ' open'].concat(n(g.built) ? [n(g.built) + ' built'] : [], n(g.held) ? [n(g.held) + ' on hold'] : [], n(g.done) ? [n(g.done) + ' done'] : []).join(', ');
  }
  return n(t.open) + ' open' + (n(t.built) ? ' (' + n(t.built) + ' built)' : '') + ', ' + (n(t.total) - n(t.open)) + ' done';
}

/* One line per project, as `kosmos project list` prints it (renderList and renderMine). */
function listRows(rows) {
  const out = [];
  for (const r of rows) {
    const fam = r.families && r.families.length ? r.families.map(one).join(', ') : 'no family we can tell';
    out.push(one(r.id) + '  ' + one(r.name) + (r.archived ? '  [archived]' : '')
      + '  | ' + (Number(r.members) || 0) + (Number(r.members) === 1 ? ' member' : ' members') + ' (' + fam + ')'
      + '  | tasks: ' + taskLine(r.tasks)
      + (Number(r.needsYou) > 0 ? '  | ' + Number(r.needsYou) + ' waiting on the person' : ''));   // numbers only (round 4)
  }
  return out;
}
/** `kosmos project list`, as lines of text. */
/* An answer that is not this shape is not "no projects": it is an answer we cannot read (round 2: an older board or a
   proxy's JSON error read as "No projects yet", exit 0). Both CLIs treat a throw here as unreadable and exit 1. */
function renderList(payload) {
  if (!payload || !Array.isArray(payload.projects)) throw new Error('not a project list');
  const rows = payload.projects;
  if (!rows.length) return ['No projects yet. Make one: kosmos project create "<name>" <folder>'];
  const out = listRows(rows);
  out.push('Details: kosmos project show <id>');
  if (payload && payload.agentsUnreadable) out.push('(We could not read the agents on this computer just now, so members are listed without their state.)');
  return out;
}

/* kosmos#11008: `kosmos project list --mine`, the projects the calling agent is a member of (GET
   /api/projects/overview?mine=1, filtered by the board from the agent's own token). kosmos#8867's lesson: a board that
   does not know mine=1 sends every project, which must never print as the agent's own, so the answer has to say mine
   (mineProblem), and the first line says which filter was applied and for whom. No project is a sentence, not an error. */
function mineProblem(payload) {
  if (!payload || !Array.isArray(payload.projects)) return 'Kosmos gave an answer we could not read, so nothing is shown.';
  if (payload.mine !== true) return 'This Kosmos board is older than `kosmos project list --mine`, so it sent every project and nothing is shown. Ask your person to restart Kosmos, which updates it.';
  return '';
}
function renderMine(payload) {
  const problem = mineProblem(payload);
  if (problem) throw new Error(problem);
  const who = one(payload.memberAs) || 'you';
  const rows = payload.projects;
  if (!rows.length) return ['Projects ' + who + ' is a member of: none. Ask your person to add you to a project, or see every project: kosmos project list'];
  const out = ['Projects ' + who + ' is a member of (' + rows.length + '; every project: kosmos project list):'];
  out.push(...listRows(rows));
  out.push('Details: kosmos project show <id>');
  if (payload.agentsUnreadable) out.push('(We could not read the agents on this computer just now, so members are listed without their state.)');
  return out;
}

/* What a stale summary's line adds about the work and the idleness since it was written. */
function staleWhy(s) {
  /* #6329: which rule fired, when it is known: reported work past the rhythm since it was written, or (a runner that
     reports turn ends only) turns that have ended since. Otherwise the line says only what was measured, as before. */
  return Number.isFinite(s.workedSince)
    ? (s.workAllReported ? '; ' + span(s.workedSince) + ' of reported work since it was written'
      : '; ' + span(s.workedSince) + ' counted as working or waiting since it was written')
    : Number.isFinite(s.turnsSince) ? '; ' + (s.turnsSince === 1 ? '1 more turn has' : s.turnsSince + ' more turns have') + ' ended after the one that wrote it'
      : s.waitedSince ? '; it reported working or a wait since it was written'
        : s.untimed ? '; written more than ' + (TURN_ENDS_CAP_MS / 3600000) + ' hours ago, and this agent reports only when a turn ends, so the board no longer counts its turns'
      : s.wallClock ? '; it is working now, and the summary is more than ' + SUMMARY_RHYTHM_HOURS + ' hours old by the clock' : '';
}
function staleIdle(s) {
  return Number.isFinite(s.idleMinutes) ? (s.idleReported ? (s.idleKind === 'started' ? '; last reported starting ' : '; last reported idle ') : s.idleKind === 'started' ? '; idle since this session started ' : '; idle since ') + ago(s.idleMinutes) : '';   // review 3: as before for every runner
}
/* kosmos#9497: a project the person paused or archived, or whose unfinished tasks all wait, reads as resting, not as a
   team neglecting its record: the same reasons activityOf gives for expecting quiet. A test or starter project is not
   here: work in one is done as asked, and its summaries are read as any project's. */
const RESTING = {
  paused: 'the project is paused',
  archived: 'the project is archived',
  parked: 'every unfinished task here is on hold or built and waiting',
};
function restingWhy(activity) {
  let e = activity && typeof activity === 'object' ? activity.expected : null;
  if (!e && activity && activity.eventWait === true) e = 'parked';   // kosmos#10959: quiet is noticed, the members still rest
  return typeof e === 'string' && Object.prototype.hasOwnProperty.call(RESTING, e) ? RESTING[e] : null;
}
/* A stale summary in a resting project. The measured facts stay; what goes is the overdue reading. A member the board
   reads working now is working on something (a summary is the agent's, not the project's), so its own line stays whole
   and the project's rest is only added. */
function staleResting(s, why, working) {
  if (working) return SUMMARY_WORDS.stale(s) + '; ' + why;
  return 'no update expected for this project, since ' + why + ' (last one ' + one(s.file) + ', ' + ago(s.ageMinutes)
    + staleWhy(s) + staleIdle(s) + (s.limitedNow ? '; rate limited now' : '') + ')';
}

const SUMMARY_WORDS = {
  current: (s) => 'current (' + one(s.file) + ', ' + ago(s.ageMinutes) + ')',
  /* #5635 F2: a stale summary of a member idle now says so, so idle reads differently from overdue (idleNoted). */
  stale: (s) => {
    /* 0.7.33 report F2: a reporting runner that went idle more than the rhythm after its summary leads with that gap
       (measured), and being rate limited now is added to the overdue line. A working member's line is unchanged. */
    /* Review 2: the overdue fact stays; being rate limited now is added, never offered as why it is old. */
    if (s.limitedNow) return 'older than the ' + SUMMARY_RHYTHM_HOURS + '-hour rhythm (' + one(s.file) + ', ' + ago(s.ageMinutes) + '); rate limited now, so it cannot work until the limit lifts';
    if (Number.isFinite(s.idleMinutes) && !s.idleReported && s.beforeIdleGap === true) {
      /* Review 1/2: beforeIdleGap is measured in idleNoted: written more than the rhythm before the idle report, and
         the line says exactly that. */
      return (s.idleKind === 'started' ? 'last written more than ' + SUMMARY_RHYTHM_HOURS + ' hours before this session started (' : 'last written more than ' + SUMMARY_RHYTHM_HOURS + ' hours before it went idle (') + one(s.file) + ', ' + ago(s.ageMinutes)
        + (s.idleKind === 'started' ? '; started ' + ago(s.idleMinutes) + ' and idle since then)' : '; idle since ' + ago(s.idleMinutes) + ')');
    }
    return 'older than the ' + SUMMARY_RHYTHM_HOURS + '-hour rhythm (' + one(s.file) + ', ' + ago(s.ageMinutes) + staleWhy(s) + staleIdle(s) + ')';
  },
  // #4581 N10: the rhythm is while working; this one was current when the member went idle.
  idle: (s) => s.idleKind === 'started'
    ? 'current when this session started (' + one(s.file) + ', ' + ago(s.ageMinutes) + '; started ' + ago(s.idleMinutes) + ' and idle since then)'
    : 'current when it went idle (' + one(s.file) + ', ' + ago(s.ageMinutes) + '; idle since ' + ago(s.idleMinutes) + ')',
  // #5635 F2: the rhythm is four hours of work, and the member's reports show less than that since it was written.
  // #5635 (feedback 11-05): this state only follows a summary past the rhythm by the clock (workExcused runs on a stale one), so
  // it is not plainly "current", though it is not overdue, since the rhythm counts work. A reader who knows the rhythm is four
  // hours read "current" on a fifteen-hour file as wrong.
  // kosmos#8828 item 2 (feedback 11-19): "not overdue, though past the rhythm" on a 21-hour file read as a seat hidden by
  // the rule. The line now says why nothing is owed, first: the rhythm counts time working or waiting (review 6: waits too), and this is how much there was.
  // Review 4: scoped to this seat, since the same screen can flag a seat that is working now by the clock (#8298).
  worked: (s) => 'not due yet: past ' + SUMMARY_RHYTHM_HOURS + ' hours by the clock, but '
    // Review 7: a runner that reports only when a turn ends is counted in turns, not time (workExcused).
    + (s.turnsOnly ? 'this seat reports only when a turn ends, and no later turn has ended'
      : 'for this seat the rhythm counts time working or waiting, and ' + (s.workMinutes > 0 ? 'there has been ' + span(s.workMinutes) + ' of it' : 'there has been none'))
    + ' since it was written (' + one(s.file) + ', ' + ago(s.ageMinutes) + ')',
  // #4581 R9: the project has no open task; this summary was current when its last task ended.
  quiet: (s) => (s.quietKind === 'own' ? 'current when its own tasks here ended' : 'current when work on the project\'s tasks ended')
    + ' (' + one(s.file) + ', ' + ago(s.ageMinutes) + '; work ended ' + ago(s.quietMinutes) + ')',
  none: () => 'none yet',
  nofolder: () => 'we do not know where its folder is',
  future: (s) => 'dated in the future (' + one(s.file) + '), so we cannot tell how current it is',
  unreadable: () => 'we could not look',
};

/* kosmos#8996: the one line `project show` prints for a project's activity. Numbers and fixed words only. kosmos#9186
   adds one sentence when tasks wait on a project with no agent on it (unstaffedSentence). */
function activityLine(a, id) {
  const core = activityCoreLine(a, id);
  const extra = unstaffedSentence(a, id);
  return core && extra ? core + ' ' + extra : core;
}
/* kosmos#9186: the sentence for tasks with nobody to move them. A paused project says its tasks wait on purpose, so a
   coordinator can tell a pause from missing staff; an archived or test project says nothing more. */
function unstaffedSentence(a, id) {
  if (!a || typeof a !== 'object') return null;
  const count = Math.max(0, Math.floor(Number(a.unstaffed) || 0));
  if (!count || a.expected === 'archived' || a.expected === 'test' || a.expected === 'starter') return null;
  const tasksWord = count === 1 ? '1 open or on-hold task' : count + ' open or on-hold tasks';
  /* review 3: the person adds a member (the + beside Members, the words of messages.NOT_ON_PROJECT_FIX). An agent reading
     this is by definition not on the project, and the assign route refuses a non-member's writes on most projects, so no
     agent command is offered. Review 3: each sentence stands alone, since the line before it does not always name a pause. */
  if (a.expected === 'paused') return 'No agent is on this paused project, so when your person resumes it, its ' + tasksWord
    + (count === 1 ? ' still needs' : ' still need') + ' someone added.';
  return 'No agent is on this project to pick up its ' + tasksWord + '. Tell your person: they add an agent with'
    + ' the + beside Members on the project\'s page.';
}
function activityCoreLine(a, id) {
  if (!a || typeof a !== 'object') return null;
  const n = (x) => Math.max(0, Math.floor(Number(x) || 0));
  const days = (d) => (d === 1 ? '1 day' : d + ' days');
  const quietDays = n(a.quietDays) || QUIET_DAYS;   // review 5: a missing or zero threshold is the default, never "0 days"
  /* Review 4: why quiet is expected, in words, named. Known without the room, so said even when it cannot be read. */
  const EXPECTED = {
    paused: 'The project is paused, so quiet is expected.',
    archived: 'The project is archived, so quiet is expected.',
    test: 'It is a test project, so quiet is expected.',
    starter: 'It is the starter project Kosmos made, so quiet is expected.',
    parked: 'Every unfinished task is on hold or built and waiting, so quiet is expected.',
  };
  /* Review 5: a reason this CLI does not know (a newer board's) still means quiet is expected: said plainly, never left
     to contradict the board's own verdict. */
  const why = typeof a.expected === 'string' && a.expected
    ? (Object.prototype.hasOwnProperty.call(EXPECTED, a.expected) ? EXPECTED[a.expected] : 'Kosmos expects this project to be quiet.')
    : null;
  if (a.unknown === true && why) return 'Last activity: Kosmos could not read the project\'s room just now. ' + why;
  if (a.unknown === true) return 'Last activity: Kosmos could not read the project\'s room just now, so it cannot say how long the project has been quiet.';
  if (!a.at) return 'Last activity: none Kosmos can date.';
  // Review 5: a kind this CLI does not know (a newer board's) is said neutrally, never as the making.
  const what = a.kind === 'post' ? 'a post in its room' : a.kind === 'task' ? 'work on a task' : a.kind === 'made' ? 'the project was made' : 'something on the project';
  // Review 5: an age that is not a number is left out, never read as fresh.
  const age = Number.isFinite(Number(a.ageDays)) && a.ageDays !== null && a.ageDays !== '' ? n(a.ageDays) : null;
  const when = age === null ? '' : age === 0 ? ', within the last day' : ', ' + days(age) + ' ago';
  /* Review 1: the date in this computer's own time zone (the CLI prints it), so it matches the person's calendar. */
  const ms = Date.parse(a.at);
  const pad = (x) => String(x).padStart(2, '0');
  const local = Number.isFinite(ms) ? (() => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); })() : '';
  const head = 'Last activity: ' + what + when + (local ? ' (' + local + ')' : '') + '.';
  if (why) return head + ' ' + why;
  /* Review 1: said in the room, so every member sees it was said (and the post restarts this clock): six members do not
     each tell the person, and a restarted agent does not tell them again. Review 2: with the command that shows whether
     someone already has, since `project show` prints no room. The post then counts as activity, so this verdict goes
     quiet for every member: once said, it is said. */
  const room = typeof id === 'string' && id ? 'kosmos room ' + one(id) : 'its room';
  // Review 3: only a member can read or post in the room, and the person may run this too.
  if (a.quiet === true) return head + ' That is past the ' + days(quietDays) + ' Kosmos counts as normal quiet. If you are on'
    + ' the project, read ' + room + ': if nobody has told your person there in the last ' + days(quietDays) + ' that it is quiet, post that there once.';
  if (a.kind === 'made') return head + ' Nothing has been posted or moved since it was made; quiet is normal until ' + days(quietDays) + '.';
  return head + ' Quiet is normal until ' + days(quietDays) + '.';
}

/** `kosmos project show <id>`, as lines of text. */
function renderShow(payload) {
  const p = payload && payload.project;
  if (!p || typeof p !== 'object' || typeof p.id !== 'string') throw new Error('not a project');
  const out = [];
  out.push(one(p.name) + '  (id: ' + one(p.id) + ')' + (p.archived ? '  [archived]' : ''));
  const fnote = p.folderStatus === 'missing' || p.folderStatus === 'not_a_folder'
    ? '  (not on this computer right now: moved, removed, or on a drive that is not connected)'
    : p.folderStatus === 'unreadable' ? '  (Kosmos could not check it just now; check that you can open it)' : '';
  out.push('Folder: ' + (p.folder ? pathText(p.folder) + fnote : 'none recorded'));
  // kosmos#8236: an older board sends no testOnly, and says nothing here.
  if (p.testOnly === true) out.push('Test project: its agents do only what they are asked, and Kosmos asks none of them to add tasks for it. Turn it off: kosmos project test ' + one(p.id) + ' off');
  /* The brief is a file anyone on the project can edit, so its words are quoted as written there, never
     presented as an instruction (the Assigner quotes the goal the same way, engine/assigner.js). */
  /* kosmos#8663: say WHY no brief was read. An older board sends no briefWhy and keeps the old sentence. */
  const kb = (n) => Math.ceil(n / 1024) + ' KB';
  if (!p.briefFound) {
    out.push(p.briefWhy === 'symlink'
      ? 'Brief: BRIEF.md in the folder is a link to another file, and Kosmos reads only a file kept in the folder itself, so no goal or "done" is read.'
      : p.briefWhy === 'not_a_file'
        ? 'Brief: BRIEF.md in the folder is not a file (a folder or something else), so no goal or "done" is read.'
        : p.briefWhy === 'too_large' && Number.isFinite(p.briefBytes) && Number.isFinite(p.briefLimit)
          ? 'Brief: BRIEF.md is ' + kb(p.briefBytes) + ', over the ' + kb(p.briefLimit) + ' Kosmos reads, so no goal or "done" is read. Shorten it, or move notes out of it into another file.'
          : p.briefWhy === 'unreadable'
            ? 'Brief: Kosmos could not read BRIEF.md just now, so no goal or "done" is read. Check that you can open it.'
            : 'Brief: there is no readable BRIEF.md in the folder, so no goal or "done" is written down.');
  } else {
    /* Double quotes inside become single (round 1), so the brief's words cannot close the quotation early and read
       as Kosmos's own; the same rule as a webhook task's words (install/kosmos task list). */
    const quoted = (t) => '"' + one(t).replace(/["\u201C\u201D]/g, "'") + '"';
    out.push('Goal (as written in BRIEF.md): ' + (p.goal ? quoted(p.goal) : 'not filled in yet'));
    out.push('Done looks like (as written in BRIEF.md): ' + (p.done ? quoted(p.done)
      : (p.doneSection === false ? 'BRIEF.md has no Done section (a "## Done looks like" heading) to read' : 'not filled in yet')));
  }
  out.push('Tasks: ' + taskLine(p.tasks) + (p.tasks && p.tasks.total ? '. List them: kosmos task list ' + one(p.id) : ''));
  const act = activityLine(p.activity, p.id);   // kosmos#8996; an older board sends no activity, and says nothing here
  if (act) out.push(act);
  /* #6994: the records, and the verb, where an agent looks at a project (teaching it in the operating block is #6995;
     the boot file is at its size canary). An older board sends no `records`, and says nothing here. */
  const rec = p.records;
  if (rec && typeof rec.total === 'number') {
    out.push(rec.total
      ? 'Records' + (rec.label && rec.label !== 'records' ? ' (' + one(rec.label) + ')' : '') + ': ' + rec.total + (rec.stale ? ', ' + rec.stale + ' stale (evidence more than ' + rec.staleDays + ' days old)' : '')
        + '. Read them: kosmos records ' + one(p.id)
      : 'Records: none yet. A list this project keeps (accounts, leads) goes there: kosmos records set ' + one(p.id) + ' "<name>" --status "<status>"');
  }
  /* kosmos#9843: the files its agents wrote, so an agent asked "what should I read" answers from a list and not from
     memory. The line is the file's own words, so it is quoted: it must never pass for Kosmos's voice. An older board
     sends no `agentFiles`, and says nothing here. */
  if (Object.prototype.hasOwnProperty.call(p, 'agentFiles')) {
    const af = p.agentFiles;
    // Every double quote in the file's words becomes a single one, straight ones too: nothing ends the quoting early.
    const dq = (t) => String(t).replace(/["\u201C-\u201F\u00AB\u00BB\u02BA\u2033\u2036\u301D-\u301F\uFF02]/g, "'");
    const say = (t) => '"' + dq(one(t)) + '"';
    if (!af || !Array.isArray(af.rows)) out.push('Files its agents wrote: Kosmos could not read the folder just now');
    else if (af.withheld === true) out.push('Files its agents wrote: listed for the agents on this project (you are not on it)');
    else if (!af.rows.length) out.push('Files its agents wrote: none seen yet (Kosmos sees a file when an agent writes it with its edit tool; one made by a shell command is not seen)');
    else {
      const more = Number.isSafeInteger(af.more) && af.more > 0 ? af.more : 0;
      out.push('Files its agents wrote or changed (' + (af.partial === true ? 'at least ' : '') + (af.rows.length + more) + ', newest first; the words in quotes are each file' + "'" + 's own first heading or line, not Kosmos' + "'" + 's):');
      for (const r of af.rows) {
        if (!r || typeof r.name !== 'string') continue;
        // A name is not in quotes, so it carries no double quote of its own: the quoted words on a line are the file's line.
        out.push('  ' + dq(pathText(r.name)) + ', ' + (r.made === true ? 'made by ' : 'first changed by ') + dq(one(r.by))
          + (typeof r.line === 'string' && one(r.line) ? ': ' + say(r.line) : ', no description shown'));   // Splinter's ruling: said, so a missing line is not read as an empty file
      }
      if (more) out.push('  and ' + (af.partial === true ? 'at least ' : '') + more + ' more. Find one by name: kosmos find <words>');
      /* Review 1: the board sends none of this to another person's Kosmos, but a post does leave, so the agent is told
         the room is shared before it types these into one. */
      if (p.roomLeaves === true) out.push('  This project' + "'" + 's room is shared beyond this computer, and a post there leaves it: do not post these names or lines there unless your person asks you to.');
    }
  }
  const members = Array.isArray(p.members) ? p.members : [];
  out.push('Members (' + members.length + '):' + (payload.agentsUnreadable ? '  (we could not read the agents on this computer just now, so their state is unknown)' : ''));
  if (!members.length) out.push('  nobody yet');
  const resting = restingWhy(p.activity);   // kosmos#9497; an older board sends no activity, and the line is as before
  for (const m of members) {
    const fam = m.family ? one(m.family) + (m.model ? ', ' + one(m.model) : '') : 'family unknown';
    const sum = resting && m.summary && m.summary.state === 'stale'
      ? staleResting(m.summary, resting, m.state === 'working')
      : (SUMMARY_WORDS[m.summary && m.summary.state] || SUMMARY_WORDS.unreadable)(m.summary || {});
    /* Round 2: when the board could not read its agents, "not running" would be a claim nobody checked. */
    const where = payload.agentsUnreadable ? 'state unknown' : (m.present ? one(m.state).replace(/_/g, ' ') : 'not running');
    /* #4896: the board's own spelling of the role (an older board sends none: the role as stored), then (#5300) what
       the member said it does here, quoted: agent-written words, so they cannot pass for Kosmos's own (inner double
       quotes become single, as for the brief). */
    const role = [m.roleTitle || m.role || '', m.roleHere ? 'on this project: "' + String(m.roleHere).replace(/["\u201C\u201D]/g, "'") + '"' : '']
      .filter(Boolean).join('; ');
    out.push('  ' + one(m.name) + (role ? ', ' + one(role) : '') + '  | ' + fam + '  | ' + where
      + '  | summary: ' + sum);
  }
  // kosmos#9837: what the members reach. An older board sends no connections, and nothing is printed.
  for (const line of require('./roomconnections').renderLines(p)) out.push(line);
  return out;
}

module.exports = { summaryFreshness, idleExcused, workExcused, familyOf, overviewOf, listOf, renderList, renderMine, mineProblem, renderShow, one, SUMMARY_RHYTHM_HOURS, WORKING_WALL_CAP_HOURS, WAKE_GRACE_MS,
  activityOf, activityLine, QUIET_DAYS };   // kosmos#8996
