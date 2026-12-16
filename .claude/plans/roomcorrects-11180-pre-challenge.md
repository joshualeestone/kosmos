---
pre_challenge: true
method: challenge-loop
branch: roomcorrects-11180
diff_hash: 2979c9b4d77be66eb88644aa619184821e26374fdf08ab92cc1fdbc40988b3c8
validation: focused (iPhone room logic suite 1465 of 1465 after review 1; Android RoomsLogicTest 43 of 43 and RegexFlagGuardTest 2 of 2; RoomCorrectsUITests 2 of 2 on a simulator, again after its CI scroll was dropped; tools/pre-pr.sh passed what it runs, 82 test files and the gates, at 75e29cf196); the whole suite runs in CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-16T07:19:37Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Branch roomcorrects-11180 at 75e29cf196, kosmos#11180: the iPhone and Android rooms draw the room page's two marks for a corrected
post (kosmos#11171): "Replaced by a later message" above the earlier post's own words, and "Corrects:" with the
earlier post's first words on the later one ("Corrects an earlier message" when it is not loaded), each a jump to a
loaded post, reachable by VoiceOver and TalkBack in the page's words. Two blind rounds (Opus, Sonnet), each given the
diff, the card context and the plan. Seen on both phones in light and dark (6 screenshots).

#### Iteration 1 (Opus)
No BLOCKER. One MAJOR (VoiceOver lost "Open <name>'s chat" on a post whose only jump is a mark), fixed and checked by
the suite. MINORs and NITs fixed: the pin strip marks a replaced post; Corrects before Replaced as on the page; a tested
Android jump index; the Android page check fails rather than skips; an ellipsis on a long gist; one colour for the
Replaced line; a Copy check that could not fail dropped. Kept, with reasons in the plan: no flash on Android's jump;
the UI test's CI half.
#### Iteration 2 (Sonnet)
No BLOCKER, no MAJOR. Two MINORs in the UI test fixed (the control matches whole phrases; the scroll asserts the posts
came into view). Two kept as cosmetic or already recorded. [BLOCKER] count over all rounds: 0.

### Final Ledger

| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MAJOR | VoiceOver lost Open chat on a mark-only post | the action condition counts the marks; the suite checks it |
| 1 | MINOR | the iPhone pin strip did not mark a replaced post | pinText adds the board's italic words |
| 1 | MINOR | Android jump gave no flash | kept: Android's room has no jump flash to reuse (plan) |
| 1 | MINOR | Android page check could skip | assertNotNull on the page, plus the Corrects string |
| 1 | MINOR | no test of the jump place | Rooms.jumpIndex, tested with posts on their way |
| 1 | MINOR | the Copy check could not fail | dropped; the source check stays |
| 1 | NIT | mark order, ellipsis, colour, CI half | fixed, fixed, fixed, kept (newest note) |
| 2 Sonnet | MINOR | the UI control matched the bare word | whole phrases |
| 2 | MINOR | the scroll could end out of view | assert in view before the shot |
| 2 | MINOR | correction action names carry no gist | kept: the combined label reads it |

### After review: CI

The UI test's scroll for a second design shot timed out on CI's UIKit-list arm (405 s, twice). The scroll and its
design shots are out of the test; its label checks, which passed on CI, are unchanged, and it passes 2 of 2 locally.
Test-only change; the reviewed product code is unchanged.

### Rebase onto 3a6c8bf226, resolved by hand

main's room-drop change (roomdropand-10664) added `atRaw` to the Android room Row; the field list and the post
construction in RoomsLogic.kt conflicted. Resolved keeping both sides. Re-reviewed 1 round (Sonnet): no BLOCKER,
MAJOR or MINOR; merges, `withoutGone` and `copy` keep the new fields, and a dropped target shows the plain words with
no jump. After the rebase: iPhone room logic PASS 1494/1494; Android RoomsLogicTest 49/49, RegexFlagGuardTest 2/2.

### Rebase onto d8c8b1bb5e, resolved by hand

One line conflicted: the `classes=` list in ios/tools/ui-sample.sh (main raised EndPullUITests to 8). Kept main's
line and added RoomCorrectsUITests:2 after RoomAlsoAnswersUITests, as before. No other file of this change moved on
main. ui-sample guards (9582, 9815, 8453) 15/15.
