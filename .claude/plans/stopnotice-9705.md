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
- engine/stopnotice-9705.test.js (58): the transitions (up, dead, gone, undecided), each judgement including the pid
  "came back" rule, the start cap and window, retries with their growing waits and their give-up line, a start that
  brings nothing back, a failed read, a throwing log, the real presence reader's `detail` and `pids` answers (and that
  its other readers get the old answer), the async task forms against the sync ones (sandbox refusal included), and a
  source pin on the server wiring.
- engine/win32supervisor.signals-9705.test.js (8): each signal's line is on disk when its handler returns; the first
  signal stops the agent and sets the exit backstop once; a second signal is said and repeats the stop; the signal
  listeners STAY after a stop and only the exit listener comes off; the exit line says its code; on the real process
  the same holds, and the test takes its listeners back off so a runner's SIGTERM still ends it.
- Every rule has a mutant that turns a test red (93 in all across the rounds; see each round below).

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

## Review round 3 (opus, blind): 0 BLOCKERs, 2 WARNINGs, 5 NITs, 1 CONVENTION
- W1 (MEASURED by the reviewer with a probe) retries spent the START budget: three failed or unreadable looks in 45 s
  gave "started it again 3 times ... keeps stopping" with zero starts, and left the agent down. Now retries have their
  own count and growing waits (next look, then 1, 2, 5 min; about 9 min in all), the start budget counts only starts
  that went in, and the give-up line says what happened ("5 times its task could not be read", "5 starts failed").
  The reviewer's exact case (unknown x3, then readable) is a test: it is started, not capped.
- W2 after a signal nothing forced the exit: the first signal now sets the same exit backstop host-gone does
  (exitLater(HOST_GONE_GRACE_MS)), once.
- NITs taken: one stop keeps one time across its tries; notice ids are one lower-case word before the colon
  (phonenotify's idKind): stopnotice, stopnoticeback, stopnoticegaveup; the test that runs main() on the real process
  takes its listeners back off.
- NITs recorded, not taken: the phone notice names the agent by its key (for a valid agent name that is its name, and
  Windows agents have no separate display name here); a reused pid for the new supervisor keeps the old first-seen
  time (errs toward doing nothing, inside the 180 s disruption window only); a record whose pid is reused by another
  process reads undecided for good (pre-existing in the presence rule; the board never calls a live pid stopped);
  other suites that call main() on the real process (win32presence-8415, win32usage-6570) still leave their signal
  listeners, as they left SIGINT and SIGTERM before this change.
- C8 the Tests section above was stale (it said a stop removes every listener): rewritten.
Mutants after round 3: 10 more, each red; one ("no backoff") first survived because the test read only the wording of
the wait, and now pins when each try happens.

## Review round 4 (sonnet, blind): 0 BLOCKERs, 4 WARNINGs (all reasoned), 3 NITs
- W1 the pid rule could be fooled both ways. (a) A board that comes up in the middle of a change sees the OLD supervisor
  first, after the change began, and took it as the return: a supervisor already up at the board's first reading now has
  an unknown start (null) and never counts as come back. (b) A supervisor that dies on its own while a change is on file
  was blamed on Kosmos and left down: a stop excused ONLY by a change in progress is now looked at again once that
  change's 180 s window has run out (at most RECHECKS = 3 times), and judged then with nothing excusing it; a change that
  brings it back makes it read up, which drops the look. The 180 s is pinned equal to disruption.WINDOW_MS by a test.
- W2 a presence that reads undecided for good (its pid alive, its pipe gone: a reused pid after a hard kill, or an
  unreadable record) was silent forever: after 20 readings in a row (5 min) it is said once, and nothing is started (a
  live pid may be a real, hung supervisor).
- W3 NOT TAKEN, out of scope: an agent already down when the board starts is not noticed. That is the logon start's job
  (each task has a LogonTrigger), and starting every task the board finds down at boot is a different decision (it would
  start agents a person left stopped across a reboot only if their task were on, which is the logon rule anyway).
  Recorded for a follow-up if the card's owner wants it.
- W4 CHECKED, nothing to change: the update (win32apply) ends only the board's own task; relocate and handoff end no
  agent task (grep of /End, win32job, win32stop, disruption in win32apply.js, win32relocate.js, win32handoff.js).
- NITs not taken: the presence read is synchronous (a folder listing and a small file per agent every 15 s; the same
  reader the board's card state already runs); a repeat cap inside one window keeps one phone id (one notice per window
  on purpose); the give-up line's first half names the last kind of try (the "(n ... , m ...)" part gives the mix).
Mutants after round 4: 8 more, each red.

## Review round 5 (opus, blind, with a probe of 11 sequences): 0 BLOCKERs, 4 WARNINGs (all measured), 6 NITs
- W1 a person's stop or removal right after our start sent a false "not back" phone notice: the not-back path now reads
  the change and the task first; switched off, gone or a change on file is theirs, said and not told.
- W2 the mid-change fix failed when the board's first reading was undecided: "came back" now needs an arrival we SAW
  (after a reading that decided the name was not up, or in place of another supervisor we had seen); anything else has
  an unknown start. Each of the two "decided not up" sites has its own test.
- W3 an undecided presence ended in one log line: it now reads the task; switched off or gone is said and not told;
  otherwise the person is told (the likely cause is a dead supervisor whose pid was reused). Still nothing is started.
  The line no longer assumes why it is undecided (an unparseable record reads the same).
- W4 undecided readings after a start reported "not back": they hold the deadline, for at most UNDECIDED_READINGS.
- NITs taken: the line after a second look says the change is over and it is still down; "stopped at" is the first
  reading that found it down; the undecided line counts by the board's tick (server passes STOP_NOTICE_TICK_MS); tests
  for a throwing phone notice, a slow start (the 90 s from when it returned) and the pid boundary (both mutants the
  reviewer saw survive are now red).
- NITs recorded, not taken: the phone names the agent by its key (as above); signals now end the supervisor after the
  2 s grace, the same as host-gone (round 3's W2, on purpose); the start budget lives in memory, so a board restart
  resets it (a board restarting every few minutes is its own alarm, and an agent down while the board was down is the
  logon trigger's, round 4 W3).
Mutants after round 5: 18 more, each red. Three that first survived led to: a test placed at the wrong reading time,
a redundant deadline arm (removed: 20 undecided readings always pass the 90 s deadline), and a wording no test pinned.

## Review round 6 (sonnet, blind, with its own probe): 0 BLOCKERs, 3 WARNINGs (2 measured), 3 NITs
- W1 (measured) a change on file at the first look and every second look ended in "nothing to do" with the agent still
  down: after RECHECKS it is now told to the person ("still down after 4 looks with a Kosmos change on file each time;
  not started"). Never "nothing to do" for a stop only a change excused.
- W2 (reasoned) a change that began inside the 90 s after our start excused "not back" for good: it is now looked at
  again when the change is over, like any stop a change excused, and started then if still down.
- W3 (measured) the undecided count was not reset by a down reading, so "20 readings in a row" could be untrue: a down
  reading now resets it.
- NIT taken: a capped stop's phone id carries the stop's own time, so each capped stop is its own notice.
- NITs recorded: signals end the supervisor after the 2 s grace (as host-gone; round 3 W2); a signal's clean stop
  removes the presence record, so the board reads gone and starts it again unless its task is off, which is the rule
  (a person's or Kosmos's stop switches the task off first; a console close or a stray Ctrl+C is not a stop anyone
  meant). The server pin is a source pin; the tick itself is covered by behaviour tests.
Mutants after round 6: 5 more, each red.

## Review round 7 (opus, blind, whole branch, probes incl. a 200,000-tick fuzz): 0 BLOCKERs, 4 WARNINGs, 4 NITs
- W1 (measured) an arrival was dated at the reading that first saw it, up to a tick late, so a restart beginning in that
  gap counted as come back and the board started the agent during it: an arrival is now dated at the last reading that
  decided the name was not up (the earliest it can have arrived), kept fresh while the name stays down or gone; a name
  gone a day is forgotten.
- W2 (measured) not-back was excused by a change it had already come back from before our start, and the retry took a new
  time: only a change that began after our start (kept in `expected`) excuses it, and the retry keeps the stop's own time.
- W3 (reasoned) the needs-you cooldown is shared per agent, so "could not be told" could be false and a stop notice could
  silence the agent's own buzz: stop notices are their own cooldown class (`stopped` flag, board-side, like `stall`;
  the payload carries no such field, tested), and the line says "the phone notice was not sent (... or one for this
  agent went in the last 5 min)". NOT taken: phonenotice.parseId knows only report/reply, so a stop arrives as a plain
  "needs you"; giving the phone app a stop kind is a phone-side change, a follow-up.
- W4 a dead record at the board's FIRST reading (it died while the board was down or restarting) is now watched as found
  down, so the next dead reading is a stop judged like any other (a person's stop switches the task off first; a clean
  stop removes the record). Only the first reading: a dead record first seen later, never up, is still not a stop.
  Looks that keep failing are said once at 20 in a row; a good look resets the count.
- NITs taken: the not-back line gives the real time since the start; a failed change says so; a stop after a change it
  had come back from says "the Kosmos change on file had already brought it back"; the comment on undecided readings
  after a start says "of them", not "in a row". NOT taken: the phone names the agent by its key (as before).
- Also ran the suites that load phonenotify: needsyouack-8024, stallack-7794, secrets.fsync-5434,
  communitymine-ownerpage-7215, engine.phonenotify-nopush-7448, engine.phonenotify-send-4163, server.phonenotify-718,
  server.phonenotify-gate-718, web.phone-notify-catalog-6487: all pass.
Mutants after round 7: 16 more, each red (two first survived and their tests were tightened).

## Review round 8 (sonnet, blind, WHOLE branch, probes): 0 BLOCKERs, 3 WARNINGs, 5 NITs. The loop stops here (8 rounds).
- W1 (reasoned, a regression from round 7's W4): after a reboot every agent's old record reads dead until its logon start
  runs, so the board would start the fleet itself and call each "on its own". REVERTED round 7's first-reading seed: a
  dead record at the board's first reading is not a stop, as round 4 W3 decided (the logon trigger owns it). Its test
  now pins that nothing is judged or started.
- W2 ("stopped at" is the board's start for a record found dead at its start): gone with the revert.
- W3, and NITs 4 to 8, go to a follow-up card per the 8-round rule: the server wiring is pinned by its source only;
  "told the person" means handed to the coordinator; stop ids do not parse in phonenotice (the phone shows a plain
  "needs you"); one 5-min window for every stop notice of an agent; another world's agent reads "its task is gone".
- Then one final whole-branch read of the code as it now stands (the last read must be of the final code).
