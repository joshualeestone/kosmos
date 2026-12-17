# kosmos#11028, #10161, #11129, #10691: settle four iPhone looks on a hosted simulator

## Why
These four cards wait for somebody to look at a phone, and no simulator may run on a fleet Mac while Josh uses Kosmos.
What each needs seen can be shown by the sample board in a UI test on GitHub's hosted Macs.

## What (tests and Debug-only samples; nothing a released app runs)
| card | test in `DesignShotsUITests` | shows |
|---|---|---|
| #11129 | `testPinTapped` | Pin tapped in a room and in a direct conversation; Unpin and Undo in the room |
| #11028, #10161 | `testLeaveItOnAScrolledRow` | Leave it on a row scrolled to: refused (no answer) and left; its line is in view |
| #10691 | `testTheRatingAsk` | the whole screen on the 5th open, kept as a picture |

`KOSMOS_SAMPLE_MISSED=refused|left` (Debug only) adds eight missed runs. `left` answers as the Mac's 200 does.

## Decided
- In `DesignShotsUITests`, because its jobs already keep pictures a person can open.
- The rating test asserts only that the app asked. Apple's sheet is another process's, so a person reads the picture.

## Not covered
- A real Mac's answer to Leave it or Pin: the sample answers in memory. The requests are in the logic tests.
- #11183 (a real agent asking two questions), real notifications, and the feel of a touch need a phone or a real agent.

## Weakest premise
That a hosted simulator lays the Tasks list out as a phone does.
