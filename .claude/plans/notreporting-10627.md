# notreporting-10627: a restart's leftover reporting-off mark on a live run no longer reads "Not reporting"

**Card:** kosmos#10627 (from 0.8.55 feedback, Windows). After a computer restart, live agents read "Not reporting" until
they act.

**Cause (read from main):** #10422's `reportsOffFields` (engine/status.js). Sessions start before the board after a
restart, so the report hook tells each at its start that reporting is off and writes its reporting-off mark. Only a later
report from that run clears it, and an idle agent sends none.

**Change:**
- `engine/kosmos-report-hook.js`: the mark keeps the session on line 1 and adds why on line 2: `unreachable` (no board
  answering: the board proof found nothing listening, refused or not in time, which is what a restart gives since the
  proof runs before any send; or a send that failed with one of the same nothing-listening codes) or `refused` (a
  listener answered with any status, a cut-off answer, a listener that could not prove it is this Kosmos, a send that
  timed out, was reset or ran out of time after the proof passed, or "no fetch available", which is this runtime). The hook's own back-on check reads line 1. A later report that also
  found no board writes its time on line 3 and keeps the mark's own time (the board compares the run's recorded reports
  against that); a send that timed out (the board may have kept it) writes nothing, a proof that timed out does.
- `engine/status.js`: `restartLeftover` clears the card's reporting-off reading only when ALL hold: line 2 is
  `unreachable`; the mark, and any line 3, are older than when this board began answering plus a 2-minute grace
  (`noteBoardListening`, called from server.js's `listening` handler; the process start until then); the supervisor's
  state record (`win32streamstate.runRecord`) names the same session as line 1; that process (pid > 0) is alive; and
  its record was written since this computer started.
- `engine/win32streamstate.js`: `runRecord` (pid, session, start in one read) and `processAlive` exported.

**Rejected:** typing "are you there" into each session at board start (the card's literal ask): one model turn per
agent per restart, written into every conversation, can cut into a queued task, and a non-Claude runner may not answer.
The board needs to know the run is up, not to start a conversation; the supervisor already records that.

**Kept "Not reporting":** a refusal (a listener answered and did not record, which a restart does not fix); a mark, or
a later no-board failure on line 3, after the grace window; another session's record; a dead process; a record from
before this computer's boot line; a mark with no reason (written by an older hook); no record.

**Weakest premise and limits:**
- "alive" is a process-number check, so a reused number reads alive.
- The boot line is `os.uptime()`, which on Windows counts from the last full boot (Fast Startup skips it) and moves with
  a clock step, as `liveNames` already says. The session match carries the weight against a record left from before a
  restart: that record names its old session.
- The grace window: a board that has just started listening can be too busy to answer a proof in time, so sessions
  starting then are marked unreachable too. Failures in the first 2 minutes after listening count as the restart's.
- **Accepted, after any restart (of the computer or the board alone):** an idle agent whose hook can never reach the
  board (a wrong address or port reads as refused connection, so `unreachable`) looks exactly like a restart leftover.
  Its card reads as reporting until its next turn, whose failed report writes line 3 and brings "Not reporting" back. An
  agent that stays idle stays hidden that long. Requiring a recent boot would narrow it, but on Windows uptime counts
  from the last full boot, so a Fast Startup power-on (the common restart) would no longer be cleared.
- Writing line 3 rewrites the mark and then restores its time; between the two the board can read it as new for one
  tick (it then keeps "Not reporting", the safe side), and two hooks of one agent racing an unlink could recreate it.
- **What would change my mind:** a supervisor that relaunches with the same session id (`--resume`) before it rewrites
  the state record, leaving an old pid under the current session's id.

**Tests:**
- `engine/reportsoff.win32-10422.test.js`: the leftover is cleared; controls keep it (a mark after the grace window, a
  later no-board failure on line 3 with its own no-line-3 control, a refusal, no reason, another session, a dead
  process, pid 0, a record from before boot); a mark within the grace window, and one written before the board
  listened, are cleared.
- `engine/kosmos-report-hook.backon-10422.test.js`: through the real proof path (the proof stubbed to fail as the real
  check does), nothing listening and no answer in time mark `unreachable`, a listener that cannot prove itself marks
  `refused`; with the proof passed, a refused connection marks `unreachable`, a 403, a 503, a timed-out send and a reset `refused`; line 1 is the
  session and the back-on check reads it; a later report whose proof found nothing, or timed out, writes line 3 and
  keeps the mark's time, while an answered refusal and a send that timed out write nothing.
- Measured by hand (no script is committed): removing the reason check, the session check, the listening time, the
  grace window, the line-3 check, the line-1 read, the timed-out exclusions, the mark-time restore, the proof arm, the
  5xx exclusion or pid > 0 each reds a test.

**Windows:** an engine change read on Windows cards; told to Homer.
