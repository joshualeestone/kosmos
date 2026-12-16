# roomanchor-7872: the read-higher-up room check ends its debug scroll with a real drag (kosmos#7872)

**Done when:** the card names what moved the list 542 pt and whether a person can meet it; `testRoomReadHigherUpStaysWhereItWas`
keeps every assertion it has and passes in GitHub's iOS run.

## Cause (read from the trace of CI run 49700407906, job 153218182720)
The old room list is pinned to one row by its bottom edge (`scrollPosition(id:anchor: .bottom)`). The debug scroll writes Post 181
into that pin. iOS then measured rows it had estimated (content 13815 to 17716), and the list came to rest with Post 181's bottom at
14480 in the content and the screen's bottom at 14239: 241 pt out of sight. At the tap, iOS's keyboard tracking (it is in the stack) applied the pin again,
before will-show. After the move the visible bottom with the keyboard up is 14218 + 262 = 14480, and Post 181's bottom is 14480.
The 542 is the keyboard's 301 pt plus the 241. (A first reading said 274 and 33: it took Post 173's text, 36 pt down
its row, for the row's top. The blind review caught it.) Rows that far off are no longer read,
so the hold's read-back (#7690) found none and held the place the list had moved to (#7882's fallback).

## Can a person meet it?
Not in what a person's room draws. A live room is the UIKit list since build 85, with neither this pin nor this hold. The old list
is drawn for the archive, which has no message box, and for a room put back on it under Settings > Diagnostics. There, the app pins
only the end marker or nothing; a row's name is written only by the debug hook or by SwiftUI during a person's scroll, and in the drag
check's trace that name is the row at the bottom of the screen (Post 208, Posts 202 to 208 in view).

## Decided
- Fix the check: after the debug scroll, a 120 pt real drag, asserted to have moved the list. No app change.
- Rejected: widening the hold to find a row after a move this large. It would add code to a list people do not see, for a state
  the app does not make.
- Rejected: a looser assertion, a retry, or dropping the check in favour of the drag check. This one still starts 40 posts up,
  where the rows above are estimates.
- 11-01 on #7690 a change to the hook was rejected because it was the only check that saw the early move. Since then the read-back
  and its fallback have their own LogicTests. An early move from a pin at the bottom of the screen (301 pt) fails here if the
  read-back does not work, but only in a run where the move comes early.
- `ios/tools/ui-sample.sh` prints this check's pin, jumps and rows on a pass too. The red is intermittent, so a green alone says
  little; the line that counts is the pinned row at the bottom of the screen at will-show.

**What this gives up:** the early move may come less often, or never, after a drag (the drag check's trace has none). The capture of
a jump just before will-show is then not run end to end here; LogicTests cover the choice of row, not that capture.

**Weakest part:** that no late measuring can leave a person's pin out of sight after a drag is read from one drag trace and from
the code, not proved. Another drag in the same log (testADragOnThePostsTakesTheKeyboardDown, keyboard already up, build 84's parts
on) renamed the pin p220, p219, p218, p186, p202, p164, p165 while the list jumped 2779 and 990 pt; where p165 sat is not in the trace. **Would change my mind:** a trace with a drag, a pin below the screen, and a jump before will-show.

## Not measured here
This Mac has no iPhone simulator. GitHub's iOS run is the check.
