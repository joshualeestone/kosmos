# notreporting-10627: a restart's leftover reporting-off mark on a live run no longer reads "Not reporting"

**Card:** kosmos#10627 (from 0.8.55 feedback, Windows). After a computer restart, live agents read "Not reporting" until
they act.

**Cause (read from main):** #10422's `reportsOffFields` (engine/status.js). Sessions start before the board after a
restart, so the report hook tells each at its start that reporting is off and writes its reporting-off mark. Only a later
report from that run clears it, and an idle agent sends none.

**Change:**
- `engine/kosmos-report-hook.js`: the mark keeps the session on line 1 and adds why on line 2: `unreachable` (no board
  answering: the board proof found nothing listening, refused or not in time, which is what a restart gives since the
  proof runs before any send; or a send that could not connect, or a 5xx) or `refused` (a listener answered: a 4xx, a
  cut-off answer, a listener that could not prove it is this Kosmos; or "no fetch available", which is this runtime).
  The hook's own back-on check reads line 1. A later report that also found no board (not a send that timed out, which
  the board may have kept; a proof that timed out, or no time left to send, does count, as nothing was sent) renews a standing mark's time, so a hook that still cannot reach the board keeps "Not
  reporting" after the board restarts.
- `engine/status.js`: `restartLeftover` clears the card's reporting-off reading only when ALL hold: line 2 is
  `unreachable`; the mark is older than when this board began answering (`noteBoardListening`, called from server.js's
  `listening` handler; the process start until then); the supervisor's state record (`win32streamstate.runRecord`) names
  the same session as line 1; that process is alive; and its record was written since this computer started.
- `engine/win32streamstate.js`: `runRecord` (pid, session, start in one read) and `processAlive` exported.

**Rejected:** typing "are you there" into each session at board start (the card's literal ask): one model turn per
agent per restart, written into every conversation, can cut into a queued task, and a non-Claude runner may not answer.
The board needs to know the run is up, not to start a conversation; the supervisor already records that.

**Kept "Not reporting":** a refusal (the board answered and did not record, which a restart does not fix); a mark
written since this board began answering; another session's record; a dead process; a record that began before this
computer's boot line; a mark with no reason (written by an older hook); no record.

**Weakest premise and limits:** "alive" is a process-number check, so a reused number reads alive; the boot line is
`os.uptime()`, which on Windows counts from the last full boot (Fast Startup skips it) and moves with a clock step, as
`liveNames` already says. The session match carries the weight against a record left from before a restart: that record
names its old session. A 5xx that is a real refusal reads as unreachable. **Accepted:** a board restarted on its own
(an update) while an idle agent's hook persistently cannot reach it clears that card until the agent's next turn, whose
failed report renews the mark and brings "Not reporting" back. Requiring a recent boot would close it, but on Windows
uptime counts from the last full boot, so a Fast Startup power-on (the common restart) would no longer be cleared. **What would change my mind:** a supervisor
that relaunches with the same session id (`--resume`) before it rewrites the state record, leaving an old pid under the
current session's id.

**Tests:** `engine/reportsoff.win32-10422.test.js`: the leftover is cleared; six controls keep it (a mark since the board
began answering, a refusal, no reason, another session, a dead process, a record from before boot); a mark written after
the process started but before the board listened is cleared. `engine/kosmos-report-hook.backon-10422.test.js`: through the real proof path (the proof stubbed to fail as the
real check does), nothing listening and no answer in time mark `unreachable`, a listener that cannot prove itself marks
`refused`; with the proof passed, a refused connection and a 503 mark `unreachable` and a 403 `refused`; line 1 is the
session and the back-on check reads it; a later report that found no board renews the mark and an answered refusal does
not. Removing the reason check,
the session check, the listening time, the line-1 read, the renewal, its narrowing, the proof arm or the 5xx arm each reds a test (measured by hand, each against the test named for it above;
no script is committed).

**Windows:** an engine change read on Windows cards; told to Homer.
