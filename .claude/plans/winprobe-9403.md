# winprobe-9403: measure an account move's async restart on Windows with the real reads

Card: kosmos#9403. PR #9418 (merged 657c1acd6f) made both reads async and proved it with the processes faked. Left on
the card: "Measured on the Windows PC: a move with an event-loop probe". Angel's read on 12-04: the Windows CI runner,
with real win32job/win32live readers, real schtasks and a stub claude.exe, and an event-loop lag probe during
restartAsync of several agents.

## Why a script and not a test
Inside `node --test`, win32job refuses to run schtasks (`liveExec.inTestRun`), and an injected runner is called
synchronously on a microtask. So the real async path (`cp.execFile`) is reachable only from a plain `node` process. The
precedent is windows-rootacl-8439.yml: a script that refuses to run anywhere but a GitHub-hosted Windows runner, in its
own workflow, triggered by its own paths and by hand.

## What it does (tools/windows/restart-lag-9403.js)
- Counts every execFile and execFileSync by kind (schtasks /Query, claude, other), installed before the engine loads.
- Moves the workers, Claude config and launch folders to a temp folder, but NOT the data folder: AGENT_WORKFORCE_DATA
  makes the board count as sandboxed, and the #9549 guard then reads each task synchronously to refuse the restart, a
  path a person's board never takes (review round 1). Asserted before arm A with the real guard.
- Warms up outside the probe: one run of the stub and one whole async restart of a seventh agent.
- Builds a stub claude.exe (tools/windows/stub-claude-agents-9403.cs) with the .NET Framework csc.exe. It waits 600 ms,
  logs one line per run, and prints the agents list.
- Registers real scheduled tasks for seven agents, so /Query answers from the real Task Scheduler. Deletes them after.
- Arm A: restartAsync of three agents in a row, with a 5 ms setInterval probe. PASS: all restarted, the stub ran, real
  /Query calls were made, none of either read went through execFileSync, and the longest probe gap is under 250 ms.
- Arm B (control): the sync restart of three other agents (the sync live read is uncached). It must read both
  synchronously and hold the thread for at least the stub's 600 ms, or arm A's small gap would prove nothing.
- Only the restart's own commands (/End, /Run, taskkill) stay faked: they were already async steps (#6183).

## Not done here
- The board roster read (status.paneRosterAsync -> win32roster cachedRun) is a fixed pane source here; on a real board a
  cold cache (no read for 30 s) reads synchronously. Review round 2 found it; noted on the card as its own question.
- No product code changes.
- The workflow is not a required check.
- A real account move on Josh's PC with a second Claude account stays open on the card, if anyone still wants it after
  this measurement.
