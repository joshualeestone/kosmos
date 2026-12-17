# kosmos#11028, #10161, #11129, #10691: settle four iPhone looks on a hosted simulator, and fix what they showed

## Why
These four cards wait for somebody to look at a phone, and no simulator may run on a fleet Mac while Josh uses Kosmos.
What each needs seen can be shown by the sample board in a UI test on GitHub's hosted Macs.

## What the first runs found (both in the app today)
1. **The Tasks list could be drawn from the read before the newest one.** iOS 16's `onChange` can run the closure of the view
   from before the change, whose own `read` is the old list. Seen: after Leave it the row and its button stayed in Needs Your
   Decision, and a pull to refresh kept the old list. Runs 49979431404 and 49985790898: the pull test and Leave it's count fail
   on the old code and pass on the new. Fix: one value (`ListInput`) is handed to the closure. The chosen project is in it
   only so that a pick is a change: it is a Binding, which reads the current value, and these functions also clear it. `leaving`
   is in it too, so the list is updated once more when a Leave it ends; `Tasks.settled`'s logic tests cover both values. A project's page had the same shape (its name and purpose boxes
   after a rename on the computer); fixed the same way, not seen failing.
2. **Leave it's answer stayed off screen on a scrolled row.** The scroll to the header line did not move the list. Four forms
   were run (49983252076, 49986609298), with pictures:

   | form | normal text | largest text |
   |---|---|---|
   | scroll to the header (the app today) | the list does not move | not run |
   | scroll to the first task, set low | the answer shows | **the answer is hidden behind the bar** (the first task fills the screen) |
   | first task, then the header | the answer does not show | the answer does not show |
   | the answer as a row of the list, scrolled to | shows | shows |

   Fix: the last. The line New task writes is the same line, so it is a row now too. Its spacing is a row's, a little
   more than the header text had; no picture of it after a New task was taken.

## What (tests and Debug-only samples)
| card | test in `DesignShotsUITests` | shows |
|---|---|---|
| #11129 | `testPinTapped` | Pin tapped in a room and in a direct conversation; Unpin and Undo in both |
| #11028, #10161 | `testLeaveItOnAScrolledRow` | Leave it on the oldest row: refused (no answer) and left; its line is in view, the count follows |
| #11028 | `testLeaveItsAnswerAtTheLargestText` | the refusal in view at the largest text |
| #10161 | `testAPullLaysOutTheNewRead` | a pull draws the list from its own read |
| #10691 | `testTheRatingAsk` | the whole screen on the 5th open, kept as a picture |

`KOSMOS_SAMPLE_MISSED=refused|left|pulled` (Debug only) adds eight missed runs; `left` answers as the Mac's 200 does, and the
next read has the task back on its repeat.

## Decided
- In `DesignShotsUITests`, because its jobs already keep pictures a person can open.
- "In view" is the line's frame below the bar's buttons and in the top half. `isHittable` said yes to a line hidden behind the bar.
- The rating test asserts that the app asked and that the sheet's Not Now is there; a person reads the picture for the rest.

## Not covered
- A real Mac's answer to Leave it or Pin: the sample answers in memory. The requests are in the logic tests.
- #11183 (a real agent asking two questions), real notifications, and the feel of a touch need a phone or a real agent.

## Weakest premise
That a hosted simulator lays the Tasks list out as a phone does.
