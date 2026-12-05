---
pre_challenge: true
method: challenge-loop
branch: rooms-8046
diff_hash: 4bd4f310aed4d1bd2fed2fb663743563a798e4e35afcddb2f3f3ce05d2bdda6e
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T19:44:06Z
iterations: 33
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#8046, the rooms piece: a native Android Projects list and room, ported from ios/Kosmos (BoardRoom.swift),
stacked on agents-8046. 27 blind iterations on the piece itself, then 6 more (28 to 33) after agents-8046 brought in
android-shell-8046 (the #9814 squash and native push) and was merged into this branch. Reviewer model alternating
between Sonnet and Opus, each with no knowledge of the ledger. Converged at iteration 33: zero NEW BLOCKER, WARNING or
CONVENTION findings after dedup, and no ASKED finding open.

### Rounds run on uncompiled code

19 of the 27 iterations (9 to 27) reviewed code that had not been compiled since iteration 8: a release-cut hold
(0.8.48) stopped every Gradle and test run on this Mac. The first build after the hold lifted (2026-12-05 08:02 CST,
head f401495d73, through the heavy queue) was the real test: `./gradlew --no-daemon :app:testDebugUnitTest
:app:assembleDebug` exit 0, test XML 344 tests, 0 failures, 0 errors, 0 skipped (RoomsLogicTest 24, RoomsPollerTest
30), and every test class's @Test count in the source matches its XML. It needed no code fix, so no unreviewed code
went in after the last blind round and no extra round was owed.

### Merge with agents-8046 (iterations 28 to 33, all compiled)

b0b606fe6c merged origin/agents-8046 at 8a4193c625 (no rebase; the only textual conflict was MainActivity's imports).
The merge needed one code fix and the rounds after it found more; every fix was committed and reviewed by the next
blind round, and the last code change (d780e9e9f9) was reviewed by iteration 33, which found no BLOCKER or WARNING.
4ab77538d4 after it changes comments and the plan only (iteration 33's own wording nit).

Final Gradle at 4ab77538d4 (2026-12-05 13:39 CST, heavy queue, JDK 21): `./gradlew --no-daemon :app:testDebugUnitTest
:app:assembleDebug` exit 0; test XML fresh, 370 tests, 0 failures, 0 errors, 0 skipped (RoomsPollerTest 34); the
source's @Test count is 370.

### Final validation (6j)

validation_log_run_or_skip on the clean committed tree at 4ab77538d4: type-check, lint-fix, test:pre-pr (485 tests,
484 pass, 0 fail, 1 skipped) and build, PASSED, hash 4bd4f310aed4. The node pre-pr suite chooses no tests for the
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
- No new BLOCKER, WARNING or CONVENTION findings (on the piece before the merge).

#### Iterations 28 to 33 (the agents-8046 merge, compiled)
- [WARNING] Merge: a notification tapped on Projects loaded its page under the native rooms list (Agents.pushOpened
  covers only Agents); it opens as a board page over Projects (roomsPushOpensBoard).
- [CONVENTION] Iteration 28: that rule inline in Compose with no test (now a pure step); a launch-only arm that could
  not run (removed).
- [WARNING] Iteration 29: macIs cleared the board page on a change of computer, so a notification for another computer
  was covered by that computer's list; the page now stays over the tab, as Agents.pageSettled keeps boardOver.
- [WARNING] Iterations 29, 30: tests that could not fail or tested two things (split; a real poller test).
- [WARNING] Iteration 31 (pre-existing): a tab press cleared the owed reload when sent, so a press the board refused
  left a room page under the list (roomsPressStillOwes); a room opened on the board before the list first covered it
  stayed under it (roomsShownOwesReload).
- [WARNING] Iteration 32: that check read the last loaded page, which misses the board's history.replaceState, and
  ran only for the Projects list; it reads webView.url under either list.
- Iteration 33: no BLOCKER, WARNING or CONVENTION. Converged. Its wording nit fixed in 4ab77538d4.
- Deferred or declined with reasons in the plan: Projects pressed mid-redirect (#10064), a bare page after Close on a
  new computer until its list answers (the tab's rule), two timing nits that cost one hidden reload.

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
