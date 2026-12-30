# autorestart-11999: Auto-save restarts the agent once its handoff is written (kosmos#11999)

Card: kosmos#11999. Ruling: Josh via Splinter 2026-12-30 11:05 CST, "this should be happening automatically"; Splinter's four calls (part of Auto-save, restart only once the handoff is written and nothing runs, one room line, a kickoff naming the handoff) are all kept.

**Building it (Ice Cream Kitty, branch `autorestart-11999`).** Josh ruled it should happen automatically; Splinter gave four calls and I kept all four. The details are my calls, written here so they can be overturned in a sentence.

**What it does.** With Auto-save on (no new switch), an agent Kosmos asked for a handoff is restarted once all of these hold:
1. the handoff was written (it appeared, or was rewritten) since the ask. This is the same freshness test the restart dialog's "Write a handoff, then restart" and an account move use. The baseline is the file as it was just before the climb's first prompt, so a handoff written after the 85% ask still counts at the 90% ask;
2. it is idle: its turn has ended, on a fresh idle reading, never a remembered one (`assigner.idleCard`);
3. it has nothing running: no background command, no helper agent, no long tool step (`restartrunning.runningLines`, #11913). A row with no reading of that is never restarted;
4. 1 to 3 held for two minute-passes in a row, with the handoff file unchanged between them;
5. and again on a fresh reading just before the restart.

It never interrupts: an agent that keeps working is waited for, however long. There is one restart a minute across all agents. Quiet hours and the usage cap hold it. An account move that holds the agent holds it too.

After the restart, the account move's pickup (#9010) waits for the new session to come up idle and types "read your handoff at ...". Then one line goes in each room the agent is on, or in its own conversation when it is on none: "X restarted with its handoff, because its memory was 92% full. Kosmos pointed its fresh session at the handoff." If the pointer did not land, the line says so and asks the person to tell it.

**Words that changed.**
- The handoff prompt's last line was "Keep working after this". For an agent that will be restarted it now says: finish the step you are on and end your turn; once you are idle with nothing running, Kosmos restarts you and points your fresh session at this handoff; if you keep working first, refresh the handoff before you stop.
- The room note at the start of a climb (#11532) says Kosmos restarts the agent itself, and keeps Restart under Fresh start as a second sentence for an agent that never writes its handoff (review 2).
- The Auto-save setting (page and iPhone) adds one sentence after Josh's verbatim one: on a Mac or Linux computer, a Claude agent Kosmos started is then restarted with its handoff once it has finished what it is doing.

**Rejected.**
- A separate switch: Josh's simplification rule.
- Restarting only at 100%: the agent has the least room to finish there, and the handoff is already written at 85%.
- Restarting as soon as the handoff appears: a handoff written in two edits, or an agent between two turns, would be cut off.

**Scope, decided rather than missed.**
- Claude agents only. Condition 3 reads Claude Code's own footer and transcript, so for another runner "nothing running" would be a guess. Other runners keep the old prompt line.
- Mac and Linux only. A Windows row gives no reading of what runs.
- An agent Kosmos did not start (no launch job) gets a refused restart, tried 3 times per climb, then given up with a board-log line.
- `AGENT_WORKFORCE_AUTOSAVE_RESTART_OFF=1` is an operator brake, not a setting.

**Weakest premise.** An agent that refreshes its handoff, then works on for a while, then goes idle without refreshing it again, loses that last stretch: the fresh-since-ask test cannot tell an old refresh from a current one. The prompt tells it to refresh before it stops. Comparing the handoff's time with its last turn's end would close this. I did not build that comparison, because the board has no settled reading of when a turn ended.

**What would change my mind.** If the restart lands on agents mid-thought in practice (an agent idle between two steps of its own plan), the steady count should go from two minutes to more, or wait for an idle report from the agent's own hook rather than the screen.

## Known limits (decided, not missed)
- "Nothing running" is what the footer and transcript show: background shells, Monitor watches, helper agents, a long tool step. An in-session timer (a /loop, a scheduled wake-up) between firings shows nothing, so a restart ends it. The handoff is where an agent records one; Kosmos cannot see it (review 6).
- The waits are kept in memory: after a board restart the next minute asks again (review 5).
- Auto-save switched off and on within one climb: the sweep keeps its band map (autohandoff-sweep's own behaviour, unchanged here), so an agent already past its last band is not asked again, and not restarted, until its memory falls and climbs again.
- Only the "⏺ main" task list is measured; the "●", "◯ main" and focused forms follow shapes this repo already reads.

## Files
- engine/autorestart.js: the pure rules (noteAsked, judge, passOnce, restartedNote, carryOnLine, gaveUpNote, maybeRestartedLine, maybeRestartedNote, logLine). Lines to the agent: `notRestartingLine` (memory drop) and `autoSaveOffLine` (Auto-save off).
- engine/autohandoff.js: handoffPrompt's `restarts` closing line.
- engine/autohandoff-sweep.js: restartsAgent (Claude, ours, not switched off, and a launch job: create.hasJob), the `restarts` and `hasJob` options, nearFullNote's restart wording.
- server.js: the ask recording in autohandoffTick, autorestartTick, autorestartRestart, the gave-up and maybe notes, and its wiring in the auto-handoff minute, moveHandoffDeps.remember.
- engine/status.js: backgroundShellsIn counts Monitor watches and comma lists ("1 shell, 1 monitor"), measured on a real pane (review 4); the usage mover reads the same count. Also (review 12/13) a new `backgroundTasks` card field: helper agents from the task list drawn under the footer ("⏺ main" rows, measured on a real pane 12-30), counted apart from shells; read by restartrunning (one line, never doubled with the wait line) and by the usage mover.
- web/index.html and ios/Kosmos/AutomationLogic.swift: the Auto-save hint's added sentence (the toggle's accessible name is unchanged: unscoped, it would promise a restart on Windows; review 7).
- tests: engine/autorestart.test.js, server.autorestart-11999.test.js, two updated signature pins.

## Validation
Targeted suites per review round; tools/pre-pr.sh queued once after the last round (Ice Cream Kitty's standing rule: no per-round queues).
