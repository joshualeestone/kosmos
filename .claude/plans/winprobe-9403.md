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
  Each task carries an agent-shaped argument line, so win32job.taskSpec parses it (a bare `cmd.exe /c exit 0` reads as
  known:false, which is never remembered, and made every reader re-ask). Arm A starts with the spec cache COLD, as after
  a move: setAccount re-registers each task, which forgets its definition (review round 4).
- Each synchronous call keeps its engine stack frames; a failing check prints each distinct caller with its count.
- Arm A: restartAsync of three agents in a row, with a 5 ms setInterval probe. PASS: all restarted, the stub ran, real
  /Query calls were made, none of either read went through execFileSync, and the longest probe gap is under 250 ms.
- Arm B (control): the sync restart of three other agents (the sync live read is uncached). It must read both
  synchronously and hold the thread for at least the stub's 600 ms, or arm A's small gap would prove nothing.
- Only the restart's own commands (/End, /Run, taskkill) stay faked: they were already async steps (#6183).

## The fix (found by the measurement)
Cold, as after a move, the first run showed one synchronous `schtasks /Query /XML` per agent: status.readIdentity
(remove.js restartSteps) -> create.recordedRunner -> readJob -> win32job.cachedTaskSpec. Fixed:
- win32job.cachedTaskSpecAsync: cachedTaskSpec over runAsync; the same parse (taskSpec takes an already-made read) and
  the same one cache writer (known answers only). A per-task generation (moved by forgetTaskSpec; the runner swap moves
  all) keeps a read in flight across a re-registration from being remembered; an answer a sync read stored meanwhile wins.
- remove.restartSteps yields it as an async call on Windows before readIdentity; the sync driver reads as before.
- Tests: engine/win32job.spec-async-9403.test.js (8), engine/remove.spec-async-9403.test.js (3, the wiring); each
  guard was removed once to see its test fail.
- Measured: before 3 sync /Query, gap 33 ms (run 47479421667); after 0 sync, gap 20 ms (run 47479534284).

## Not done here
- The board roster read (status.paneRosterAsync -> win32roster cachedRun) is a fixed pane source here; on a real board a
  cold cache (no read for 30 s) reads synchronously. Review round 2 found it; noted on the card as its own question.
- (Was "no product code changes". The measurement found one synchronous read a move still made, so the branch now fixes
  it; see "The fix" below.)
- The workflow is not a required check.
- Review round 5 MINORs left as they are: a read that STARTS after a forget but before the /Create ends can store the old
  definition (true of the sync read before this change too; needs a restart and a put-back of one agent at once, which
  the move's holds prevent); and the async read is bounded by execFile's 20 s timeout, not remove.execAsync's backstop
  (the same path jobForWin32Async already uses).
- A real account move on Josh's PC with a second Claude account stays open on the card, if anyone still wants it after
  this measurement.
