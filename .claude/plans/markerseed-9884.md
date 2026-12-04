# markerseed-9884: the board stops caching the in-flight marker as an outcome

Card: kosmos#9884 (Ice Cream Kitty), split from #9881 / PR #9886.

## Why
`lastAttemptView` seeded the attempt record from disk once. The board the installer starts reads
`logs/install.started` on its first status while setup.sh is still on its last steps (the shell removes the marker
only after its status write), so `readStartedRecord` built an "interrupted" record (code null) and the board kept it
for its life. A finishing install read as interrupted for good, and a setup.sh failure after the new board was up
never showed (after #9886 the overlay reads that pair as done).

## Change
- `readStartedRecord` tags its record `fromMarker: true`.
- `lastAttemptView` re-seeds from disk on every view while the held record has that tag (`reseedFromMarker`), so the
  status for that start replaces it: a failure shows, a success clears it (the existing same-attempt suppression),
  and a marker with no status keeps reading as interrupted.
- The tag is stripped from the served view.
- Records from the status file, the in-memory press records and the Windows record are unchanged (no tag, no re-read).

## Readers
`updates.lastAttempt()` is read by server.js status (`updateAttempt`, the overlay's input) and `startedStamp` (right
after a press, when the record is the press's own in-memory one, never tagged).

## Tests
engine/update-markerseed-9884.test.js: marker alone stays interrupted on every view, no tag served; marker then a
failing status shows the failure; marker then a success status clears it (with and without the marker still
present); control: a status-seeded record is not re-read. Mutation: removing the re-read fails the two finishing tests.

## Weakest premise
That the shell always writes its status before removing the marker. If a marker vanished with no status for its
start, the re-read would fall back to an older status record (another start stamp, so the overlay ignores it) or to
nothing.
