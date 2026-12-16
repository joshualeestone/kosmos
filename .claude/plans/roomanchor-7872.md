# roomanchor-7872: the read-higher-up room check ends its debug scroll with a real drag (kosmos#7872)

**Done when:** the card names what moved the list 542 pt and whether a person can meet it; `testRoomReadHigherUpStaysWhereItWas`
keeps every assertion it has and passes in GitHub's iOS run.

## Cause (read from the trace of CI run 49700407906, job 153218182720)
The old room list is pinned to one row by its bottom edge (`scrollPosition(id:anchor: .bottom)`). The debug scroll writes Post 181
into that pin. iOS then measured the rows above (content 13815 to 17716) and the row came to rest at 14513 in the content, with the
screen's bottom at 14239: 274 pt out of sight. At the tap, iOS's keyboard tracking (it is in the stack) applied the pin again,
before will-show. After the move the visible bottom with the keyboard up is 14218 + 262 = 14480, and Post 181's bottom is 14480.
The 542 is the keyboard's 301 pt, plus the 274, less about 33 the rows above measured shorter. Rows that far off are no longer read,
so the hold's read-back (#7690) found none and held the place the list had moved to (#7882's fallback).

## Can a person meet it?
Not in what a person's room draws. A live room is the UIKit list since build 85, with neither this pin nor this hold. The old list
is drawn for the archive, which has no message box, and for a room put back on it under Settings > Diagnostics. There, the app pins
only the end marker or nothing; a row's name is written only by the debug hook or by SwiftUI during a person's scroll, and the drag
check's trace shows that name is the row at the bottom of the screen (Post 208, Posts 202 to 208 in view).

## Decided
- Fix the check: after the debug scroll, a 120 pt real drag, asserted to have moved the list. No app change.
- Rejected: widening the hold to find a row after a move this large. It would add code to a list people do not see, for a state
  the app does not make.
- Rejected: a looser assertion, a retry, or dropping the check in favour of the drag check. This one still starts 40 posts up,
  where the rows above are estimates.
- 11-01 on #7690 a change to the hook was rejected because it was the only check that saw the early move. Since then the read-back
  and its fallback have their own LogicTests, and an early move from a pin at the bottom of the screen (301 pt) still fails here
  if the read-back does not work.

**Weakest part:** that no late measuring can leave a person's pin out of sight after a drag is read from one drag trace and from
the code, not proved. **Would change my mind:** a trace with a drag, a pin below the screen, and a jump before will-show.

## Not measured here
This Mac has no iPhone simulator. GitHub's iOS run is the check.
