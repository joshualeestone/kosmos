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
  at `now`, one line: "[kosmos] Times in this view are in <zone>, the time zone saved in Settings, <N hours M minutes>
  ahead of / behind this computer's clock now." Otherwise ''.
- The room route's text view shows it when the view has a hold, a loop line, pins or rows: below the hold and loop
  lines, which stay first (#5800, review 3), and above the pins and rows. So the hold's own "lift by" time sits above
  the line that names its zone; the hold being first matters more to an agent about to post. So the line says
  "Times in this view", which covers the hold's time too (review 5).
- The times themselves are unchanged: they stay in the saved zone, the person's own, as #1668 and #1895 chose.

## Rejected
- Showing times in this computer's zone instead: the saved zone is the person's, and agents quote times back to them.
- A zone name on every line: one line says it, and rows stay one line each (#314).
- Re-saving the zone from the browser on every page load: a phone remote or another computer opening the page would
  then move the zone the other way.

## Weakest premise
That the reporter's case was a saved zone. Homer measured the Windows case on 0.8.72 (card, 12-22): with no saved zone,
Node follows Windows' daylight saving switch, so the room clock matches the computer's clock either way. The case that
reads an hour off is a saved zone with daylight saving off (a saved America/Chicago reads 13:00 against a 12:00 clock in
summer), and this line catches it, because it compares offsets at the moment of listing, not zone names (measured with
this engine on a fixed UTC-6 clock). The card closes when PROD serves this (Splinter, 12-22). That the reporter's
case was a saved zone is still assumed, not shown: the report came in December, when a saved Chicago with daylight
saving off reads no difference, and Homer's no-saved-zone result is one Windows machine. Left as is: the offsets are compared at the
moment of listing, so in winter an old summer notice on such a computer still reads an hour off with no line.

## Checks
- `server.room-zone-11751.test.js` (new): the board process at a fixed UTC-6 (Etc/GMT+6) and the view arms' saved zones
  fixed too (Etc/GMT+5, Etc/GMT+6), so no arm runs on a region's laws at the current time (review 3: America/Winnipeg
  read an hour ahead of UTC-6 in December on the Linux runner, cause not found). Unit arms name regions only at fixed
  instants: New York an hour ahead and Denver behind in December, a half-hour zone, a saved Chicago an hour ahead of a
  standard-time clock in July (the Windows case with daylight saving off) and none in December. View arms: no zone,
  the same offset, an hour east (line above the rows), an empty room, a pins-only room.
- `server.room-held-5800.test.js`: one arm added. With a fixed zone an hour east of the run's own saved, the hold
  stays the first line and the zone line is present. **Control:** with the zone line put first, the arm fails.
- Every `server.room*` and `cli.room*` test plus the held and pin server tests pass.
