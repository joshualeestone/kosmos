---
pre_challenge: true
method: challenge-loop
branch: roomslow-9644
diff_hash: ed4d148cc2d73ea01ffee7ab31022e6a2645276c21d49ec315cec8b2a59e4585
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T03:00:02Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** roomslow-9644 (kosmos#9644 stopgap and kosmos#9964: an iPhone project room looks for a blank from more causes than the keyboard, keeps to the newest after the person's own post, and lets a drag take the keyboard down).
**Iterations:** 6 on this branch, one blind reviewer at a time, each a fresh session reading the whole branch. Converged: round 6 found nothing above a nit and changed nothing.
**Final validation:** validation helper PASSED on 827fa1a7c6 at this hash (rc 0, 2026-12-04 20:59 CST, one queued turn, run after round 6: 78 chosen test files, 596 pass, 0 fail, and the gates); subdir audit rc 0.
**Measured:** built for testing and the 30 iPhone logic suites pass on 827fa1a7c6 (the final head). On a simulator (iPhone 17e, iOS 27) at 912515db8b: RoomSlowArrivalUITests 4 of 4, and the room guards 9 of 9 including the new drag test. Source pins: 28 added strings each found, a planted control reads 0.
**Not shown, and it matters:** the staged case (posts held back, the message box tapped first) did NOT blank on the simulator, with or without the new looks. So the self-repair is not shown to fix the blank the person reported; it is bounded and costs nothing in a working room, which is what the six rounds examined. The commits after 912515db8b (the hold's look as on main, the look on appearing, the sends guard, the second sighting) were not run on a simulator; they compile and pass the logic suites. The own-send pull cannot run on the sample board (its send finishes in one turn). The real fix is the move of rooms to the UIKit list (kosmos#9644 step 3, another builder's).
**Plan:** .claude/plans/roomslow-9644.md

#### Iteration 1
- [BLOCKER] A look could rebuild a room whose only rows were the person's own bubbles still sending. Fixed: a guard for pending sends.
- [WARNING] A look landing just after a rebuild could spend the second try early. Fixed: looks that are not the rebuild's own wait for its look.
- [NIT] Wording of two trace lines.

#### Iteration 2
- [WARNING] The look after the opening depended on which handler ran first. Fixed: decided when the look fires; a look inside the opening is put off to its end.
- [WARNING] The pull to the newest after an own send could drag back a move the person did not make with a finger. Fixed: it ends once the newest has been reached, on a scroll, or after 20 seconds.
- [WARNING] No look when the keyboard went down. Fixed: one look, as in a chat.

#### Iteration 3
- [BLOCKER] After returning to a long-open room the keyboard hold's own look was put off by the opening wait, later than on main. Fixed: the hold's look is an own look and waits for nothing.
- [WARNING] A room opened with its posts already held got no look. Fixed: one look when the thread appears with posts held.
- [NIT] A clock set back could disable the waits. Fixed: both capped.

#### Iteration 4
- [BLOCKER] The pending-sends guard also stood down the keyboard hold's look and Try again, which main never did, so a refused post left in a room could stop a repair. Fixed: the guard applies only to the looks this branch added.
- [WARNING] The same line could rebuild a room where the person was reading inside their own tall pending bubble. Fixed by the same change (any pending bubble stands the added looks down).

#### Iteration 5
- [WARNING] An added look could land while the list was mid-move and rebuild a room the hold's own look would have found drawn. Fixed: an added look must find the blank twice, a look apart, before it rebuilds.
- [WARNING] The added looks share the limit of two rebuilds with the keyboard hold. Not changed: resetting the count in the hold could loop if a rebuild lost the row again, and the reviewer could not show the case reachable. Stated in a code comment.
- [NIT] Three stale comments.

#### Iteration 6
- [NIT] Clean: no blocker, no warning. Nine nits recorded and left: stale comment and check-message wording after rounds 4 and 5, the second-sighting line pinned for presence but not order, a control's margin now 0.5 s, the shared limit of two (as above), and a list squeezed to no height in landscape, which main cannot tell from a blank either.
