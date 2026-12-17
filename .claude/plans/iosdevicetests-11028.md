# kosmos#11028, #10161, #11129, #10691: settle four iPhone looks on a hosted simulator, and fix what they showed

## Why
These four cards wait for somebody to look at a phone, and no simulator may run on a fleet Mac while Josh uses Kosmos.
What each needs seen can be shown by the sample board in a UI test on GitHub's hosted Macs.

## What the first runs found (both in the app today)
1. **The Tasks list could be drawn from the read before the newest one.** iOS 16's `onChange` can run the closure of the view
   from before the change, whose own `read` is the old list. Seen: after Leave it the row and its button stayed in Needs Your
   Decision, and a pull to refresh kept the old list. Run 49979431404: the pull test fails on the old code and passes on the new.
   Fix: one value (`ListInput`) is handed to the closure. A project's page had the same shape (its name and purpose boxes
   after a rename on the computer); fixed the same way, not seen failing.
2. **Leave it's answer stayed off screen on a scrolled row.** The scroll to the header line did not move the list. Run
   49983252076: scrolling to the header fails; scrolling to the first row passes, and the answer shows.
   Fix: scroll to the first row drawn, set low.

## What (tests and Debug-only samples)
| card | test in `DesignShotsUITests` | shows |
|---|---|---|
| #11129 | `testPinTapped` | Pin tapped in a room and in a direct conversation; Unpin and Undo in both |
| #11028, #10161 | `testLeaveItOnAScrolledRow` | Leave it on the oldest row: refused (no answer) and left; its line is in view, the count follows |
| #10161 | `testAPullLaysOutTheNewRead` | a pull draws the list from its own read |
| #10691 | `testTheRatingAsk` | the whole screen on the 5th open, kept as a picture |

`KOSMOS_SAMPLE_MISSED=refused|left|pulled` (Debug only) adds eight missed runs; `left` answers as the Mac's 200 does, and the
next read has the task back on its repeat.

## Decided
- In `DesignShotsUITests`, because its jobs already keep pictures a person can open.
- The rating test asserts only that the app asked. Apple's sheet is another process's, so a person reads the picture.

## Not covered
- A real Mac's answer to Leave it or Pin: the sample answers in memory. The requests are in the logic tests.
- #11183 (a real agent asking two questions), real notifications, and the feel of a touch need a phone or a real agent.

## Weakest premise
That a hosted simulator lays the Tasks list out as a phone does.
