# notreporting-10627: a restart's leftover reporting-off mark on a live run no longer reads "Not reporting"

**Card:** kosmos#10627 (from 0.8.55 feedback, Windows). After a computer restart, live agents read "Not reporting" until
they act.

**Cause (read from main):** #10422's `reportsOffFields` (engine/status.js). Sessions start before the board after a
restart, so the report hook tells each at its start that reporting is off and writes its reporting-off mark. Only a later
report from that run clears it, and an idle agent sends none.

**Change:**
- `engine/status.js`: `BOARD_STARTED_MS` (this board's process start) and `runUpSinceBoot(name)`. A mark written BEFORE
  this board started, on a run whose supervisor record (`win32streamstate`: `liveIdentity` pid, `startedAt`) names a
  process that is alive and began since this computer started, no longer marks the card. The card then shows its
  ordinary idle reading.
- `engine/win32streamstate.js`: exports `processAlive` (it already existed).

**Rejected:** typing "are you there" into each session at board start (the card's literal ask): one model turn per
agent per restart, written into every conversation, can cut into a queued task, and a non-Claude runner may not answer.
The board needs to know the run is up, not to start a conversation; the supervisor already records that.

**Kept "Not reporting":** a mark written since this board started (the board really was unreachable for that run); a
run whose process is gone; a record from before this computer started (its process number can be reused); no record.

**Weakest premise:** the board's process start stands for "board start". A board restarted while the computer stays up
also clears marks from before it, which is right when the run is up (it reports at its next turn) but also hides a run
whose hook still cannot reach this board for another reason until its next turn tries. **What would change my mind:**
a hook that keeps failing to reach a board that is up.

**Tests:** `engine/reportsoff.win32-10422.test.js`: the leftover mark on a live run is cleared, and four controls keep it
(no record, a mark since board start, a dead process, a record from before boot). Each condition removed reds its
control (measured). The 32 test files naming reportsOff, win32streamstate or liveIdentity: 549 pass, 0 fail.

**Windows:** an engine change read on Windows cards; told to Homer.
