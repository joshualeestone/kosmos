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
- A pid is never ended when it is this process or its host (process.pid, process.ppid). The stop answers a sentence a
  person can act on ("the list was out of date; try again in a moment") instead of taking the board down. This is the
  card's own done-when: "a remove sent mid-restart either completes or answers a sentence the person can act on".
- Every end writes a note in the board log (win32-logs): the pid, the session, and whether it went; a refusal says so.
  The next loss then names the pid that was ended just before it.

## Rejected
- Reproducing on windows-latest: the case needs a Task Scheduler-started board and real Claude agents under conhost,
  which a GitHub runner does not have. A runner run would test a different system. The guard's tests run there (the file
  has win32 in its name, so the Windows job selects it).
- Checking the pid's image name with tasklist before each kill: a second process per stop, and a reused pid can be the
  same image (node). The own-pid rule is exact for the observed harm; the notes cover the rest.

## Weakest premise
That the board's host was the stale target. The guard is cheap and correct either way, but if the host died some other
way it changes nothing; the notes are what would show that.
