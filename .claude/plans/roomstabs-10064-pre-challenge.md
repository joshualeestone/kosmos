---
pre_challenge: true
method: challenge-loop
branch: roomstabs-10064
diff_hash: 93be35900ccc58704e0bffa3f70b670db3f308ee7ca91ac3aa7a931d40385932
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T06:23:44Z
iterations: 16
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10064 piece 4 of 4: no tab bar under an open room on a phone (RoomsHost.roomDrawn / roomsTabBarShown, the
same rule as the native chat and the iPhone's hidesTabBarInOneColumn), and a tab press that must move the board off
a page opened from Projects, made while that page is still on its way, held until the page arrives and run on it
(rooms/PressHold.kt, a pure state machine, wired in MainActivity). The branch targets android-shell-8046; reviewers
diffed against origin/android-shell-8046. The hash above is the gate's own, against origin/main.

**Iterations:** 16, alternating opus (odd) and sonnet (even), each a fresh blind agent given the code, the plan and
the conventions, never the ledger.
**Converged:** Yes. Iteration 11 had no BLOCKER, WARNING or CONVENTION; its NIT fixes reopened real WARNINGs in
iterations 12 to 14, all fixed. Iteration 15 (opus, at 8587cd05b7) had one NIT, fixed (an unused import). The
branch was then rebased onto android-shell-8046 at 381bba2ccd (#10306, a clean rebase; its MainActivity change is
in BoardApp's sign-in screen choice, apart from this wiring) and iteration 16 (sonnet), on that final head
8cd18a23c0, had no BLOCKER, WARNING or CONVENTION. No ASKED finding is open.
**Total findings (tags as the reviewers wrote them):** 0 BLOCKERs, 32 WARNINGs, 4 CONVENTIONs, 63 NITs
**Fixed:** 32 WARNINGs and 3 CONVENTIONs, in code or (where the plan accepts the limit) by naming it in the plan's
Weakest part sections; most NITs. **Deferred:** 1 CONVENTION (iteration 14: the WebView wiring is read, not
tested; the reviewer itself judged no change needed, and the plan says so), and the NITs listed below.
**Asked:** 0

## [CHALLENGE-LOOP] Per-iteration breakdown

| Iteration | Model | B | W | C | N | Main finding and fix |
|---|---|---|---|---|---|---|
| 1 | opus | 0 | 4 | 0 | 3 | held press ran on a page asked for later (requested drops it); late finish (awaitingStart); notification front door (onFrontDoor); untestable wiring (pure PressHold) |
| 2 | sonnet | 0 | 4 | 0 | 4 | failed front door re-set onFrontDoor; isFrontDoor needs `open=`; a press during our reload was not owed (reloading); a hung load held forever (second press runs) |
| 3 | opus | 0 | 3 | 0 | 5 | second press on the replaced page owed nothing; a front door that opens nothing; owe the reload on any owed press made while the page is on its way |
| 4 | sonnet | 0 | 3 | 0 | 5 | restarting our own reload; door not ready at the finish (retries); stale debt (PAID clears) |
| 5 | opus | 0 | 3 | 1 | 5 | a doorless tab in between (passedBy); retries raced newer presses (heldJob cancel, re-check); no reload owed during ours |
| 6 | sonnet | 0 | 2 | 0 | 4 | retries not cancelled at a new load (askedFor); requested KDoc |
| 7 | opus | 0 | 1 | 0 | 4 | a second press during our reload ran with nothing owed (stays held while still coming) |
| 8 | sonnet | 0 | 2 | 1 | 4 | a page moving on by itself lost the press (reheld) |
| 9 | opus | 0 | 3 | 0 | 3 | passedBy during reload; run-now answer owed; dropped callback (withTimeoutOrNull) |
| 10 | sonnet | 0 | 3 | 1 | 3 | host draw duplicated the rule (uses roomDrawn); press handler extracted (pressTheBoard); Retry asks only with a url |
| 11 | opus | 0 | 0 | 0 | 6 | none above NIT; NITs fixed |
| 12 | sonnet | 0 | 2 | 0 | 6 | the owed OR untested (PressHold.owed); timed-out calls could press the door several times (never re-sent) |
| 13 | opus | 0 | 1 | 0 | 3 | refusal on the page our reload brought caused a second reload (reloaded, Run.owesOnRefusal) |
| 14 | sonnet | 0 | 1 | 1 | 4 | an OPENED answer discarded as the page moved on (afterAnswer ordering); heldJob held as state (plain holder) |
| 15 | opus | 0 | 0 | 0 | 1 | unused import, removed |
| 16 | sonnet | 0 | 0 | 0 | 3 | none above NIT; deferred below |

## [CHALLENGE-LOOP] Deferred

- [NIT] iteration 16: PressHold's object KDoc names two reasons a press is owed; PressHold.owed has four. Left so the
  converged head is the reviewed head; owed()'s own KDoc lists all four.
- [NIT] iteration 16: passedBy's `s.held != null` repeats its caller's check. Kept so the pure function stands alone.
- [NIT] iteration 16: the error pane's Retry after our own reload failed asks with reload = false, so a press during
  that retry is owed only by the reload debt or a held press. Inside the plan's late or failed load limits; it ends
  at the next press.
- [CONVENTION] iteration 14: the WebView wiring is read, not tested (plan, Weakest part, second).

## [CHALLENGE-LOOP] Builds and validation

Gradle through the heavy queue (JDK 21), testDebugUnitTest and assembleDebug, judged by exit code and fresh XML
against the source @Test count, every fix built before the round that reviewed it:
- 9a1f4f15dd: exit 0, 623. 4ebe1e7e14: 635. 545c175e9f: 638. 5a4d110955: 641. 60f4b59ac1: 643. cbfe1efc16: 644.
  Iteration 6's head: 645. d9befd9d2f: 647. 110e4655e7, f58ad4da84, 87aa60dbe3, b81744bc8f: 648. 0d17f52861: 649.
  9a0ea45403: 650. 8587cd05b7 (iteration 14 fixes, reviewed by iteration 15): exit 0, 651, 0 failures.
- 8cd18a23c0 (the final head, rebased onto android-shell-8046 at 381bba2ccd, reviewed by iteration 16): exit 0, 653
  tests in fresh XML, 0 failures (source 653; the base added 2).
Validation (6j) at 8cd18a23c0: pre-pr 497 tests, 496 pass, 0 fail, 1 skipped; validation PASSED for hash
93be35900ccc; subdir audit rc 0.

## [CHALLENGE-LOOP] Not checked

Not device-checked. On a phone: the tab bar going and coming back with the room, and the held press after a slow
notification page; the WebView wiring was reviewed by reading only. Those are Compose and WebView behaviour no unit
test here observes.
