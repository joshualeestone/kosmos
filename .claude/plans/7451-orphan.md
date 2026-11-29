# kosmos#7451: a Windows board vanished seconds after an agent's task was ended

## What is known (Homer, 10-28, on the card)
24 fresh-board runs of "remove 1 s after a restart": one failed (run 107). The board process was gone (ECONNREFUSED),
and four board losses in that batch each came within seconds of an agent's task being ended. A task-started board exits
with code 0 when its host conhost is gone (win32orphan.exitWhenParentGone). Since #2988 (#7495) the board's exit cause
is written to win32-logs and a watchdog brings it back. Nothing since has reported such an exit.

## The reading (a hypothesis, not a finding)
Ending an agent (win32stop.end, endSession, endSteps) runs `taskkill /PID <pid> /T /F` on the pid the list of running
agents gives. Mid-restart that pid can be stale. Windows reuses pids, and /T ends everything recorded as its child. A
fresh board's host conhost is a recently made process, so a stale agent pid landing on it ends the board's host and the
board leaves: the run-107 shape, and only with a fresh board, as measured.

## The call
- A pid is never ended when it is this process or the one that started it (process.pid, process.ppid). The stop fails
  with its reason instead of taking the board down. Only a DIRECT pid match is refused. taskkill /T follows recorded
  parent pids without checking creation times, so a pid (stale or current) that is an ancestor, or that equals the
  recorded parent of something above this process, can still reach it. No ancestor walk was built; the note shows it.
- The callers in remove.js keep only whether the stop worked, so the person sees an ordinary "could not stop" and the
  reason goes to the board log. Threading the reason to the person is not done here; that half of the card's done-when
  ("a sentence the person can act on") stays open.
- Every real end writes a note in the board log (win32-logs): the pid, the session, what taskkill said (ended it, no
  such process, failed: "no such process" is the stale-pid sign) and whether it was gone afterwards; a refusal says so.
  The note is one small synchronous append on each stop, on the board's thread even on the async path: accepted on
  purpose, since a line per stop is small and the note must be on disk before a loss. Notes are written only where a real taskkill may run (#1598's gate) and never inside a test run; an end is not
  noted after a dry run (on both paths).
  The next loss then names the pid that was ended just before it.

## Rejected
- Reproducing on windows-latest: the case needs a Task Scheduler-started board and real Claude agents under conhost,
  which a GitHub runner does not have. A runner run would test a different system. The guard's tests run there (the file
  has win32 in its name, so the Windows job selects it).
- Checking the pid's image name with tasklist before each kill: a second process per stop, and a reused pid can be the
  same image (node). The own-pid rule is exact for the observed harm; the notes cover the rest.

## Known residual
The guard protects the process that calls a stop. Today that is always the board (remove.js, create's rollback); another
caller would protect itself, not the board.

process.ppid is the parent at start. If that parent is gone and its pid is handed to an agent, that agent's stops are
refused until the board restarts. A task-started board leaves when its parent goes, so it needs a board started another
way. Checking the parent is alive cannot tell a reused pid, so no check was added.

A refused stop inside create's rollback (it ignores endSession's result) leaves the agent running while its folder is
removed; that needs the same reused parent pid.

## Not done
- One helper for the guard on both paths: endSteps is a generator that yields its taskkill, so the two keep their own
  few lines; the shared part is finishKill. Every entry point's refusal is tested; endSession's real-end note goes
  through the same killAndForget as end's, which is tested.

## Known limit of the notes (review round 8, left for a follow-up card)
On the sync path, win32stop's run() keeps stdout, or the error message when stdout is empty, so a /T reply with a
child's SUCCESS on stdout and our pid's ERROR on stderr is noted "failed" there, where the async path (which reads both
streams) says "no such process". Only the note's words differ; the stop itself is unchanged. Not changed here: run()
calls the real taskkill.exe, which no test reaches (tests use the runner seam), so the change would ship untested.

## Weakest premise
That the board's host was the stale target. The guard is cheap and correct either way, but if the host died some other
way it changes nothing; the notes are what would show that.
