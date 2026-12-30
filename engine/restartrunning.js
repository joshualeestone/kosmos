'use strict';
/**
 * kosmos#11913: what an agent has running now, said before `kosmos agent restart` asks, so a restart does not end a
 * background command or a helper agent nobody knew about. From a feedback report on 0.8.78: the confirm said a restart
 * "stops what it is doing now" without saying what that was, and a "1 shell" line from a finished command read the same
 * as a live one to the agent that had to read the window.
 *
 * FROM THE BOARD'S OWN ROW, the reading `kosmos agent list` and "How is it going?" already use (engine/progress.js),
 * never a second reading of the window:
 *   - backgroundShells: background commands (and Monitor watches, kosmos#11999) its footer says are running
 *     (status.backgroundShellsOf, kosmos#8846);
 *   - backgroundTasks: helper agents running in the background, from the task list drawn under its footer
 *     (status.backgroundTasksOf, kosmos#11999), said once with stateBackgroundWait;
 *   - stateBackgroundWait: its turn has ended and it waits on a helper agent it started in the background (the
 *     "Waiting for N background agent(s) to finish" line, status.js #1889), the case progress.js says first;
 *   - oneStep: one tool call running for minutes, from its transcript (status.oneStepOf, kosmos#8286), which is how a
 *     helper agent run in the foreground (Agent, Task) shows.
 * The footer count follows live commands: measured on Claude Code 2026-12-27 on a real pane, "1 shell" showed while a
 * 25-second run_in_background command ran and was gone from the footer once it finished.
 * ⚠️ What this cannot see, kept: a helper agent or command started less than onestep.SHOW_MS ago is not a long step
 * yet, a helper agent started in the background while the agent is still mid-turn draws no wait line yet, and a footer
 * that is off screen reads 0 background commands, and an agent whose own report says needs_you or blocked carries no
 * background-wait flag (status.reconcileReport builds those states without it). These fail toward saying nothing, as
 * the card did before; the confirm's own sentence still says a restart stops what it is doing.
 * ⚠️ And one stale case in the other direction: when this tick's capture failed and the agent's own report says idle,
 * the row carries no 'remembered' mark (status.stateReadFields) while backgroundShellsOf keeps the last count. That can
 * list a command that has just ended and refuse --yes; --force restarts it anyway.
 *
 * Pure. runningLines(row) never throws: null when the row gives no reading (no row, a Windows row, a held reading),
 * else an array of plain phrases, empty when nothing is running.
 */
const { toolWords, spokenDuration } = require('./progress');

function runningLines(row, o = {}) {
  try {
    if (!row || typeof row !== 'object') return null;
    // As progress.js: no detail on a Windows row, and none from a reading that is only remembered.
    if (row.reachedByChannel === true || row.stateRead === 'remembered' || row.screenRead === 'remembered') return null;
    // A stopped agent runs nothing: its last frame can still show "1 shell", which must not hold up its restart.
    if (row.state === 'stopped') return null;
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const lines = [];
    const tasks = Number.isInteger(row.backgroundTasks) && row.backgroundTasks > 0 ? row.backgroundTasks : 0;
    if (tasks > 1) lines.push(tasks + ' helper agents it started in the background');
    else if (tasks === 1 || row.stateBackgroundWait === true) lines.push('a helper agent it started in the background');
    const step = row.oneStep && typeof row.oneStep === 'object' ? row.oneStep : null;
    const since = step ? Date.parse(step.since) : NaN;
    if (step && Number.isFinite(since)) lines.push(toolWords(step.tool) + ', running for ' + spokenDuration(now - since));
    const jobs = Number.isInteger(row.backgroundShells) && row.backgroundShells > 0 ? row.backgroundShells : 0;
    if (jobs === 1) lines.push('1 background command');
    else if (jobs > 1) lines.push(jobs + ' background commands');
    return lines;
  } catch { return null; }
}

module.exports = { runningLines };
