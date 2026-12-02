# stopnotice-9705: a Windows agent that stops on its own is noticed, said and started again; its supervisor never ends unsaid

Card: kosmos#9705. Plan comment on the card: https://github.com/joshualeestone/kosmos/issues/9705#issuecomment-7359550649

## Decision
Two halves, one branch.

1. **Board (engine/stopnotice.js, server.js, Windows only).** Every 15 s the board reads its supervisors' presence
   (win32presence.presenceByName, #8415). A name that read up and then reads not up on two readings in a row has
   stopped. It is judged: a fresh disruption record, a switched-off task or a removed task means Kosmos or a person
   did it (one line, nothing done); a task that cannot be read means we cannot tell (one line, nothing done);
   otherwise it stopped on its own: one board.log line and `win32job.start` (the Restore button's /Run). At most 3
   automatic starts per agent in 30 minutes (crashloop's numbers); past that, one line and one needs_you to the phone.
2. **Supervisor (engine/win32supervisor.js main()).** SIGINT, SIGTERM, SIGHUP (console close) and SIGBREAK
   (Ctrl+Break) each write a line to the persisted log, synchronously, then stop the agent; an `exit` no stop path saw
   writes `supervisor-exiting -- code <n>`. Agreed with Homer (Windows box owner) 12-02 15:39, including SIGBREAK and
   the synchronous write.

## Rejected
- A repeat trigger on the scheduled task (e.g. every 5 min): restarts blind, says nothing, and fights a person's stop
  between the stop and its disable.
- Restarting on Mac or Linux too: launchd's KeepAlive already restarts a Mac agent within 30 s and the crash-loop notice
  covers repeats; two restarters would race. A Linux unit's restart policy is its own card if it lacks one.
- Reading the task's "Running" status: localized, and true on the conhost wrapper before the supervisor is up (the
  reason liveNames uses presence).
- Changing the card: it already reads "Not running" from the same presence (#8410/#8415).

## Paths that end an agent's task, checked (none reads as "on its own")
- restart / model / account / provider / instructions: remove.js restartSteps begins a disruption first.
- stop or pause: the task is switched off (disable).
- remove, a failed create's undo: the task is ended, then deleted.
- uninstall: ends every task and the board with them.
- an update ends only the board's own task (win32board), never an agent's.

## Weakest premises
- That "up, then not up on two readings, task on, no disruption" means "on its own". A person ending the task by hand
  in Task Scheduler reads as on its own and is started again; the cap of 3 bounds it and the line names it.
- The SIGHUP lead is read from code; Homer could not name what ended reh-a (Task Scheduler's log is off on his box,
  nothing in Application or System at 02:18Z). He will run a live arm (a supervisor in conhost --headless whose console
  is closed, and a taskkill /F control that writes nothing).
- One occurrence.

## Tests
- engine/stopnotice-9705.test.js (14): the transitions, each judgement, the cap and the window, a failed read, a
  throwing log, and a source pin on the server wiring. 8 mutants, each red.
- engine/win32supervisor.signals-9705.test.js (7): each signal's line is on disk when its handler returns, the stop,
  the exit line, and that a stop removes every listener. 7 mutants, each red (a hanging mutant was made to fail
  instead, by stopping the supervisor in `finally`).

## What would change my mind
Homer finding that the close came from Kosmos itself (an update, a stop path): then that path is recorded as
deliberate, rather than started again after.

## Review round 1 (opus, blind): 0 BLOCKERs, 5 WARNINGs, 2 CONVENTIONs, 5 NITs; all acted on
- W1 a failed folder read made every agent read as stopped: `presenceByName({ detail: true })` now THROWS when the
  folder exists and cannot be listed (the tick skips); a missing folder is still empty. Tested on the real reader.
- W2 "left out" was read as "gone": with `detail`, an undecided record (busy pipe, pid alive) and an unreadable record
  file read `null`, which neither counts toward a stop nor clears a count; only false or a really gone record counts.
  Without `detail` every other reader's answer is unchanged (tested).
- W3 a start that brings nothing back went unsaid: after a start the name is expected up within 90 s, else one line and
  one phone notice.
- W4 a stop within 180 s of any restart read as deliberate: a disruption counts only if it began less than 30 s before
  the agent was last seen up; one it came back from no longer excuses a later stop. A record with no readable start is
  still taken as current (the safe side).
- W5 sync schtasks on the board's thread: new `win32job.taskEnabledAsync` / `startAsync` over runAsync (kosmos#9403),
  same answers and the same sandbox refusal as the sync forms (tested, including under setSandboxGuard), and the tick
  never stacks on itself.
- C1 causes in words ("a model change"); C2 the phone notice is recorded with needsyouack like stuck-terminal's.
- N2 the line says when the phone could not be told. N4 the server pin now requires the tick to be the first thing in
  its Windows block; the signals test also runs main() on the real process and checks its stop takes every listener off.
- N1 (dead branch) is gone with the rewrite. N3 (budget leak) did not hold: recent() already deletes an empty list.
- N5 (does a conhost /End deliver a close event at all) is the plan's weakest premise; Homer's live arm answers it.

Mutants after round 1: 22 across stopnotice.js, win32presence.js and win32job.js, plus 7 on the supervisor, each red.
A pre-pr run at bb576e9042 is void: I edited the tree while it ran. Rerun on the committed head.

## Review round 2 (sonnet, blind): 0 BLOCKERs, 3 WARNINGs, 5 NITs
- W1 one slow schtasks read (verdict unknown) or one failed /Run dropped the name for good, the 11-hour outage again
  with a log line: both now put the name back (`tracker.retry`), judged again at the very next reading still down,
  within the same budget (MAX_STARTS in WINDOW_MS); past it, one line and one phone notice ("gave up" / "capped").
- W2 removing the signal listeners on the first stop let a second signal end the process at once (Node's default),
  cutting off the child's stop and the presence record's removal, which the board would then read as a stop on its
  own: the signal listeners now STAY; a second signal is said ("again while stopping") and repeats the stop, which is
  safe to repeat. Only the exit listener comes off at a stop. This reverses round 1's N4 direction on purpose.
- W3 "came back" by time alone could take an old supervisor that took 30 s or more to die as the return, so the change's
  own stop read as on its own and was started again beside the change's own start: "came back" is now by pid
  (`presenceByName({ pids })`): the supervisor last seen up must have been first seen after the change began. No pid, or
  no readable start, is taken as current (do nothing).
- NIT taken: the comeback window starts when the start returns, not before; the server pin also requires the interval.
- NIT not taken, recorded: an agent of another world reads "its task is gone" (fails safe, nothing started; each world
  has its own data root, so presence names do not collide); an undecided (null) record has no time limit (a hung
  supervisor with its pid alive is never called stopped; correct, since its pid is alive); a SIGHUP line cannot tell a
  Kosmos /End from a person closing a console (the board's own line says which, from the task and disruption).
- A restart whose relaunch fails clears its disruption (remove.js), so the next readings start the agent: kept on
  purpose; an agent a restart failed to bring back being started again is the point of this card.

Mutants after round 2: 13 more (pid rule, retries, caps, pids fill, listeners), each red. Two that first survived were
fixed: one never applied (a loop over an empty list), one changed only timing (now pinned to the next reading).
