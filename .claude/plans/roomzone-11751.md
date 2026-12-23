# roomzone-11751 (kosmos#11751): the room listing names its zone when it is not this computer's

From today's feedback (Windows, 0.8.72): a room listing showed a Kosmos notice about an hour later than the computer's
clock.

## Measured first (served 0.8.72, throwaway board, board process TZ=America/Chicago, 18:12)
- no saved zone: the notice's line read 18:12
- saved America/New_York: 19:12, and nothing on the line or in the view named the zone
- saved America/Chicago: 18:12

The stored instant is UTC. The text view shows every line in the zone saved in Settings, else this computer's. The
saved zone is captured silently, once, from whichever browser opened the page first, and never revisited.

## Call
- `messages.roomZoneLine(zone, now)`: when a zone is saved, known, and at another offset from UTC than this computer
  at `now`, one line: "[kosmos] Times below are in <zone>, the time zone saved in Settings, <N hours M minutes>
  ahead of / behind this computer's clock." Otherwise ''.
- The room route's text view puts it above the first line that can show a time (the hold, the loop line, the pins,
  the rows), and only when one of those is there.
- The times themselves are unchanged: they stay in the saved zone, the person's own, as #1668 and #1895 chose.

## Rejected
- Showing times in this computer's zone instead: the saved zone is the person's, and agents quote times back to them.
- A zone name on every line: one line says it, and rows stay one line each (#314).
- Re-saving the zone from the browser on every page load: a phone remote or another computer opening the page would
  then move the zone the other way.

## Weakest premise (review 1)
That the reporter's case was a saved zone. A Windows computer with "Adjust for daylight saving time automatically"
off, in a zone with daylight saving now, may read an hour ahead with no saved zone at all; there is no Windows machine
here to measure that, and this change does not cover it. In that case this line could also be wrong, since "this computer's clock" is the board
process's own offset; the card says the Windows case is unmeasured and stays open for it.

## Checks
- `server.room-zone-11751.test.js` (new): the line's words for an hour ahead, behind, and a half-hour zone; none for
  this computer's zone, another name at the same offset, no zone or an unknown one; daylight saving read at the instant;
  the room view with no saved zone, the same zone, New York (line above the rows), and an empty room. The board
  process is pinned to America/Chicago. **Control:** against main, the three new cases fail and the control and
  empty-room cases pass.
- Every `server.room*` and `cli.room*` test (34 files, 271 tests) passes.
