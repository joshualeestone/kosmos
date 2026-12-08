---
pre_challenge: true
method: challenge-loop
branch: pullrefresh-8046
diff_hash: 7cd8d2378f8d4ffe4592215f31f47d8858413d1d6578644ccd7c9240508b45c2
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T14:31:09Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, alternating opus and sonnet. Reviewers were blind, diffing against origin/android-shell-8046
(base 92c49856f6).
**Converged:** Yes, at iteration 8: NITs only, no new BLOCKER, WARNING or CONVENTION. That is the last round
Splinter's 8-round cap allows, and no BLOCKER was open at any point.
**Total findings:** 41 (0 BLOCKERs, 9 WARNINGs, 5 CONVENTIONs, 27 NITs)
**Fixed:** 31 | **Deferred:** 10 | **Asked (awaiting user):** 0

The plan's weakest part was whether the list hands the drag past its end to the parent before Android's stretch
overscroll takes it. It was seen on the AVD: the list is lifted, not stretched. The device evidence was retaken at the
round 7 code (14d032c769):
- A pull past the threshold reads once, and the reader's place does not move (before and after are pixel identical).
- A short pull, and a pull with the search row open, read nothing (the search case has a control).
- Two quick pulls read once.
- Closing or rotating mid-read leaves the read to finish.

### Per-Iteration Breakdown

#### Iteration 1 (opus)
Reviewer model: opus. Self-generated: 0.
- [WARNING] An older pull's read was not cancelled, and its end() could end a newer pull. FIXED: pullJobs.read is cancelled before a new one starts.
- [WARNING] `pulled` was read in composition, so every drag frame recomposed. FIXED: derivedStateOf, and the dots moved in a graphicsLayer.
- [NIT] The ease animation was never cancelled. FIXED.
- [NIT] markSeen = true contradicted the readOnce doc. FIXED: the doc names the pull and why, and the double /seen was checked against the dmSeen route.

#### Iteration 2 (sonnet)
Reviewer model: sonnet. Self-generated: 0.
- [WARNING] The read ran in the screen's scope, so a cut after it showed a message but before its /seen left that message unread. FIXED: the read runs in the poller's scope and the screen only waits.
- [WARNING] The ease was not cancelled before the Refreshing early return. FIXED.
- [WARNING] A pull that stopped counting mid-drag still read on release. FIXED: ChatPull.dropped(), with a test.
- [NIT] pullDrag 0.5 differs from the iPhone. FIXED: the reason is documented in the plan.
- [NIT] An empty visible list counts as the end shown. DEFERRED: only an empty thread, where it is harmless.
- [NIT] A KDoc line was too long. FIXED.
- [NIT] The haptic was not checked. FIXED: stated as not measured.

#### Iteration 3 (opus)
Reviewer model: opus. Self-generated: 1 (the poller-scope wait from iteration 2).
- [WARNING] A cancelled poller scope skipped end(), so the dots stuck forever. FIXED: ensureActive() in the catch, so it counts as a failed read.
- [NIT] The lift was unbounded. FIXED: capped at twice the threshold.
- [NIT] A pull read during an opening skips the immediate whole-window read. DEFERRED: at most 5 s more, nothing lost.
- [CONVENTION] The evidence did not name the AVD density. FIXED at the retake (268).

#### Iteration 4 (sonnet)
Reviewer model: sonnet. Self-generated: 0.
- [NIT] A short pull's dots popped off. FIXED: they fade with the ease.
- [NIT] The stretch shows on a drag while a read is out. FIXED in the plan: accepted, as the iPhone still bounces.
- [CONVENTION] The README density and Gradle result were missing. FIXED (retake).
- [CONVENTION] The plan's weakest part still said unseen. FIXED.
- [NIT] A KDoc paragraph was too long. FIXED.
- [NIT] `pullable` lags by one frame. NO CHANGE: dropped() covers it.

#### Iteration 5 (opus)
Reviewer model: opus. Self-generated: 1 (the `pullable` state from iteration 2).
- [WARNING] `lastShown` was read in composition, so ordinary scrolling recomposed the chat. FIXED: pullable() is read lazily inside the connection.
- [WARNING] The lift could be left up after a wheel scroll, or after a drag during a read. FIXED: letGo() on the isScrollInProgress edge, and the ease is cancelled only on lifting moves.
- [CONVENTION] The dots did not match the iPhone's SweepDots settings. FIXED: 24 dp, no scaling, still when reduced.
- [NIT] The dots had no "Refreshing" label. FIXED.
- [NIT] The plan's haptic claim was false. FIXED.
- [NIT] The density was not named. FIXED (retake).

#### Iteration 6 (sonnet)
Reviewer model: sonnet. Self-generated: 0.
- [WARNING] A drag over a lift still easing during a read showed lift and stretch together. FIXED: the drag is consumed while the list is lifted.
- [NIT] The label is never announced. DEFERRED: as on the iPhone.
- [NIT] An unused catch variable. FIXED.
- [NIT] A named class instead of the anonymous connection. DEFERRED: it works, and both callers are guarded.
- [NIT] The dots and the "New messages" capsule can overlap. DEFERRED: rare.

#### Iteration 7 (opus)
Reviewer model: opus. Self-generated: 1 (the scope comment from iteration 2).
- [CONVENTION] Comments said the search row opening makes a new list. FIXED: only a typed word does; `loaded` turns the pull off.
- [NIT] The fixture's fake read ran in the screen's scope. FIXED: an outliving scope, and the end is logged after close and rotate.
- [NIT] The double letGo was not named as safe. FIXED: comment.
- [NIT] The evidence predates the review. FIXED: retaken at 14d032c769.

#### Iteration 8 (sonnet)
Reviewer model: sonnet. Self-generated: 0.
- [NIT] The dots' label is reachable during a short pull's ease. DEFERRED: a touch-exploring TalkBack user could focus "Refreshing" at alpha near 0 for a moment.
- [NIT] The lift freezes when a pull stops counting mid-drag. DEFERRED: cosmetic, and the release path is right.
- [NIT] The app's read route is not measured on the device. FIXED: the README says so.
- [NIT] Import order. DEFERRED: the file's imports are already unsorted.
- [NIT] The catch comment could name the SupervisorJob. DEFERRED.

## Final validation

On head 4d5a89beaa (on android-shell-8046 at 92c49856f6):
- Gradle `:app:testDebugUnitTest` through queued-heavy: rc 0, 66 suites, 883 tests, 0 failures, 0 errors.
- validation-log through queued-heavy: PASSED, stack typescript, hash 7cd8d2378f8d. The subdir CLAUDE.md audit passed.
- The device check on AVD 5600 (read-only, no sign-in) is in android/evidence/pullrefresh-8046.
