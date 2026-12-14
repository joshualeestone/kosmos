---
pre_challenge: true
method: challenge-loop
branch: roomsworking-10064
diff_hash: 7af84e6690a31ea1337d8d99d290bcaa3cd1ee5ebf39471acf702e173255f253
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T02:44:01Z
iterations: 10
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10064 piece 3b: the room's "is working..." line (members working on this project, from the room's own
api/status read, leaving out anyone whose post reached the room after that read), a port of the iPhone's working
line. The branch targets android-shell-8046; reviewers diffed against roomsneeds-10064 in iterations 1 to 6 (stacked
on #10303) and against origin/android-shell-8046 from iteration 7 (after #10303 merged at 1531ab50f7). The hash above
is the gate's own, against origin/main.

**Iterations:** 10
**Converged:** Yes (iteration 8 had no BLOCKER, WARNING or CONVENTION; its NITs were fixed and iteration 9 found a
WARNING in them, fixed; iteration 10, on the final head, had none; no ASKED finding open)
**Total findings:** 0 BLOCKERs, 14 WARNINGs, 1 CONVENTION, 46 NITs
**Fixed:** 14 WARNINGs, 1 CONVENTION, 27 NITs | **Deferred:** 0 WARNINGs, 0 CONVENTIONs, 19 NITs | **Asked:** 0

Gradle through the heavy queue (JDK 21), testDebugUnitTest and assembleDebug, judged by exit code and fresh XML
against the source @Test count:
- d60dcddcc1 (first build): exit 0, 609 tests, 0 failures (source 609).
- cd28d0f968 (iteration 1 fixes): exit 0, 610. d26efe4113 (iteration 2): exit 0, 611. afabcc70e1 (iteration 3):
  exit 0, 612. d07da7fb06 (iteration 4): exit 0, 613. 841f935c01 (iteration 5): exit 0, 615. bd6c5aa9f3
  (iteration 6): exit 0, 615.
- 24fd9b3213 (iteration 6's head rebased onto android-shell-8046 at 1531ab50f7, which carries #10303 and #10290):
  exit 0, 617 tests (source 617).
- c748384bfc (iteration 7): exit 0, 617. 318644a24d (iteration 8 NITs): exit 0, 619.
- 71836c75f4 (iteration 9, the final head, reviewed by iteration 10): exit 0, 621 tests, 0 failures (source 621).
Every fix was built before the round that reviewed it; no first build forced a fix (m8026 does not apply). Validation
(6j) at 71836c75f4: pre-pr 497 tests, 496 pass, 0 fail, 1 skipped; validation PASSED for hash 7af84e6690a3; subdir
audit rc 0.

Not device-checked, stated plainly: the line's look on a phone (the dots beside wrapped names, at large text sizes)
and TalkBack reading it as one line. The pure rules, the poller and the host's composition are unit-tested; the
Compose screen is not.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 5 NITs
- [WARNING] RoomsPollerTest stamping test -- a fixed clock could not tell "first read stamps nobody" from a wrong
  first-read stamp --> FIXED (cd28d0f968: the clock moves per read; the first read's stamps asserted empty)
- [WARNING] RoomsPollerTest computer-change test -- asserted stamps empty that were never made --> FIXED (runs the room
  over two pages first, then checks the other computer)
- [CONVENTION] RoomsPoller -- runStatus's KDoc sat on the _status property --> FIXED
- [NIT] readAt taken when the answer landed --> FIXED (taken when asked: the line can only under-claim)
- [NIT] a status from before the background stayed current for a frame --> FIXED (a run ends not current)
- [NIT] dots centred on wrapped names --> FIXED (top-aligned)
- [NIT] stamps not taken for posts made while away, unnamed --> FIXED (named, later redesigned in iteration 5)
- [NIT] stamps grow per room --> FIXED (commented)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] RoomsPoller runStatus -- a cancelled run whose blocking send returned late cleared the newer run's
  current flag --> FIXED (d26efe4113: run number; only the newest run ends it; test with a NonCancellable send)
- [WARNING] RoomsPoller runStatus -- one more request to the old computer after a change --> FIXED (checked before
  sending)
- [NIT] the baseline set's threading unstated --> FIXED (commented)
- [NIT] wall clock for stamps and reads --> DEFERRED (parity with the iPhone and the board; errs toward hiding)
- [NIT] workingLine used only by tests --> DEFERRED (the iPhone's string form, kept)
- [NIT] dots offset at large text --> DEFERRED (cosmetic; device check named above)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] RoomsPoller -- a reply landing between a visit's status ask and its first room read sat under the line
  for one poll --> FIXED (afabcc70e1: the room's rows kept across visits; redesigned in iteration 5)
- [WARNING] computer-change test -- could not fail with the baseline clear removed --> FIXED (partial then whole read)
- [WARNING] visit test -- could not fail with the start-of-run reset removed --> FIXED (NonCancellable send)
- [NIT] a 401 kept the old line for two more reads --> FIXED (an ended or absent session is not current at once)
- [NIT] a partial read then a whole one stamps every post --> FIXED (planned, then removed by iteration 5's design)
- [NIT] two status requests can overlap on a room switch --> DEFERRED (harmless; the cancelled one is discarded)
- [NIT] two LaunchedEffects on the same keys --> DEFERRED (correct as written)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] RoomsPoller -- partial rows stored as the comparison base made the next whole read stamp everyone, and
  could repeat --> FIXED (d07da7fb06; superseded by iteration 5's growing id set)
- [WARNING] statusAfterRead KDoc -- omitted that no session also drops the line --> FIXED
- [NIT] a dead null check --> FIXED
- [NIT] dots at 30 fps and moving under Reduce Motion --> FIXED (15 fps, still when reduced)
- [NIT] a bottom-pinned room and the line's height --> DEFERRED (the reversed list keeps the newest post in view)
- [NIT] stamps grow --> DEFERRED (named in the plan in iteration 6)
- [NIT] remember recomputes each tick --> DEFERRED (negligible)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] RoomsPoller -- an earlier page, or a partial read, made old posts look new and hid their agent --> FIXED
  (841f935c01: every row id the room has shown, earlier pages and partial reads included, grows per room; tests
  anEarlierPageIsNeverNews and aShortPartialPageNeverMakesTheRestOfTheRoomLookNew)
- [WARNING] partial-read test -- could not fail with its guard removed --> FIXED (rewritten on a short first page)
- [NIT] opening a room could draw the old visit's line for a frame --> FIXED (open and close end the status)
- [NIT] 401 grace not applied, unstated --> FIXED (KDoc)
- [NIT] var never reassigned --> FIXED
- [NIT] host composition untested --> FIXED later (iteration 9)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] known ids and stamps never pruned --> FIXED (bd6c5aa9f3: named as the plan's second weakest part; not
  capped, since a cap could let an old post look new again)
- [NIT] a test's name promised a status ask --> FIXED (renamed)
- [NIT] a test's unjoined cancel unexplained --> FIXED (commented)
- [NIT] host wiring untested --> DEFERRED then FIXED in iteration 9
- [NIT] wall clock --> DEFERRED (as iteration 2)

#### Iteration 7
**Reviewer model:** opus (first against origin/android-shell-8046)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] computer-change test -- did not pin the status reset or the known-ids clear --> FIXED (c748384bfc: a
  status read first; three reads on the other computer, each pinning one clear)
- [NIT] rows shown before stamps, a one-frame gap --> FIXED (stamped before the rows are shown)
- [NIT] known-ids clear untested --> FIXED (same test)
- [NIT] plan's poller bullet garbled, tests list stale --> FIXED
- [NIT] archive restore stamps, unstated --> FIXED (KDoc)
- [NIT] dots by padding, not baseline --> DEFERRED (cosmetic)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs (converged)
- [NIT] newSpeakers KDoc garbled --> FIXED (318644a24d)
- [NIT] class KDoc named one loop --> FIXED
- [NIT] status run's computer-change break and ended session untested --> FIXED (two tests)
- [NIT] a test relies on runBlocking ordering --> DEFERRED (commented already)
- [NIT] host and screen untested --> FIXED in iteration 9 for the host; screen DEFERRED (device check named above)

#### Iteration 9
**Reviewer model:** opus (on the NIT fixes)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] RoomsPollerTest -- nothing pinned readAt as the ask time --> FIXED (71836c75f4:
  aStatusReadIsTimedWhenItWasAsked, the clock moves inside the send)
- [NIT] the host's line built inline, untested --> FIXED (Rooms.workingParts, one test)
- [NIT] member order rests on associate's map, unstated --> FIXED (KDoc)
- [NIT] open's comment claimed more than the code guarantees --> FIXED (reworded)
- [NIT] wall clock --> DEFERRED (as iteration 2)
- [NIT] a near-trivial newSpeakers assertion --> DEFERRED (the poller tests carry the property)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs (converged on the final head)
- [NIT] workingLine used only by tests --> DEFERRED (as iteration 2)
- [NIT] import order in RoomsScreen --> DEFERRED (cosmetic)
- [NIT] import order in RoomsPollerTest --> DEFERRED (cosmetic)
- [NIT] the line is not a live region --> DEFERRED (as the iPhone's SwiftUI line; a change of who is working is
  read when focused, not announced)
- [NIT] open's comment could say the status is not per project --> DEFERRED (the line is filtered by stateProject and
  per-room stamps, as the KDoc of workingParts says)

### Deferred, with reasons

19 NITs, none changing behaviour: wall clock (parity, errs toward hiding), the test-only workingLine, cosmetic dot
alignment and import order, overlapping status requests on a room switch (discarded), two effects on the same keys,
remember recomputation, the reversed list already keeping the newest post in view, an unjoined cancel already
commented, a near-trivial assertion, the line not being a live region (iPhone parity), and the unpruned id growth
(named in the plan as its second weakest part).
