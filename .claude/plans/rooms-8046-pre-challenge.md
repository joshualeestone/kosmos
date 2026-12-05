---
pre_challenge: true
method: challenge-loop
branch: rooms-8046
diff_hash: 21cfcdc9e6dd75ac2b20da627296d1fdf23ba4bdcb4e9d1070cba20e263e658d
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T14:06:45Z
iterations: 27
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#8046, the rooms piece: a native Android Projects list and room, ported from ios/Kosmos (BoardRoom.swift),
stacked on agents-8046. 27 blind iterations, reviewer model alternating between Sonnet and Opus, each with no
knowledge of the ledger. Converged at iteration 27: zero NEW BLOCKER, WARNING or CONVENTION findings after dedup,
and no ASKED finding open.

### Rounds run on uncompiled code

19 of the 27 iterations (9 to 27) reviewed code that had not been compiled since iteration 8: a release-cut hold
(0.8.48) stopped every Gradle and test run on this Mac. The first build after the hold lifted (2026-12-05 08:02 CST,
head f401495d73, through the heavy queue) was the real test: `./gradlew --no-daemon :app:testDebugUnitTest
:app:assembleDebug` exit 0, test XML 344 tests, 0 failures, 0 errors, 0 skipped (RoomsLogicTest 24, RoomsPollerTest
30), and every test class's @Test count in the source matches its XML. It needed no code fix, so no unreviewed code
went in after the last blind round and no extra round was owed.

### Final validation (6j)

validation_log_run_or_skip on the clean committed tree at f401495d73: type-check, lint-fix, test:pre-pr (485 tests,
484 pass, 0 fail, 1 skipped) and build, PASSED, hash 21cfcdc9e6dd. The node pre-pr suite chooses no tests for the
android/ files; the Gradle run above is what tests them. subdir CLAUDE.md audit: passed.

### Per-Iteration Breakdown

Fixes per iteration are in the commit messages "rooms-8046 -- address challenge-loop iteration N findings".

#### Iterations 1 to 8 (compiled and unit-tested each round)
- [WARNING] Board pages unreachable from the native list (a Board button added); drafts and posts lost on a tab switch.
- [BLOCKER] Reading a room never told the Mac it was seen (iteration 7: POST /api/project/<id>/seen).
- [WARNING] 401 under a shown list ended the session on one gap; the Agents list's 15 s grace ported.
- [WARNING] Tab press ran the board script into the gate's sign-in page; limited to the Projects hand-back.
- Iteration 8's blank-post change broke one iteration-6 test (326 of 327); fixed in da465a993f.

#### Iterations 9 to 27 (reviewed uncompiled, during the hold)
- [BLOCKER] A post answer from a previous Mac could land in the new Mac's box (iteration 9: macGen generation counter).
- [WARNING] A throwing cookie jar could crash a read loop or LaunchedEffect (iterations 10, 11: guarded{} to status 0).
- [WARNING] Earlier-page reads could run past what the screen needs (iteration 12: one frame wait and re-check).
- [WARNING] A slow seen answer could hold up the room loop (iterations 16, 19: bounded, then a fire-and-forget child).
- [WARNING] New posts landed below the screen; a newest page with nothing drawable cleared the room (iteration 17).
- [WARNING] Keyless Kosmos lines took a page-position id and showed twice (iterations 18, 21: content id).
- [WARNING] A hidden room page under the list could mark posts seen (iterations 21 to 23, 26: owed reload).
- [WARNING] Words given back could be dropped or come back twice (iterations 24, 25: Rooms.takeReturnedInto).
- [WARNING] A 2xx post answer with no delivery state was called refused (iteration 26: unsure, a commented departure).
- [CONVENTION] Orphaned KDoc, import order, plan notes (iterations 20, 21).

#### Iteration 27
- No new BLOCKER, WARNING or CONVENTION findings. Converged.

### Final Ledger

- Deferred, with reasoning in the plan: the seen-retry tradeoff; adjustResize applying to every tab (a device check);
  clearAndSetSemantics on project rows (declined: the row's sentence already reads as one unit).
- Filed: #10063 (three iPhone room edges Android fixed), #10064 (one shared Mac request builder; a list of
  not-confirmed posts per room).
- Not device-verified before review: the plan's "Not device-verified" list (keyboard on both sides of Android 15,
  Back, dark mode, TalkBack, cold start, the board-page reload under the list).

### NITs (non-blocking, across all iterations)
- [NIT] Wording of several KDocs and plan lines, taken as they came.

### Strengths (across all iterations)
- [STRENGTH] Pure decision functions (object Rooms, roomsListShown, roomsPressClosesRoom, roomsReloadUnderList)
  carry the logic and are unit-tested with the iPhone's captured vectors.
- [STRENGTH] One room loop woken through a conflated channel; landed read numbers and macGen keep late answers out.
