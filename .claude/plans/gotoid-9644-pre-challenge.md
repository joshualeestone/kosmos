---
pre_challenge: true
method: challenge-loop
branch: gotoid-9644
diff_hash: 74191dd2045c579aaacc76650522e02e4316cd0272fc5349ced9f3c7c37b51ba
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T18:15:26Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** gotoid-9644 (kosmos#9644 step 2: the message list goes to one row and puts it in the middle of what shows; and the focus test repair for kosmos#9811).
**Iterations:** 4, one blind reviewer at a time, opus and sonnet in turn. Converged: round 4 found nothing above a nit and changed no code.
**Final validation:** validation helper PASSED on c855effa55 (rc 0, 2026-12-04 12:15 CST), subdir audit rc 0. All 30 iPhone logic suites passed on the last code change (11:51 CST).
**UI tests, on this Mac, one simulator (iPhone 17e, iOS 27, UIKit list), on the last code change:** GoToRowUITests 6 of 6 (11:58 CST), A11yFocusUITests 14 of 14 (12:02 CST).
**By hand:** the focus test's retry forced with a 0.8 s stall in a throwaway copy (12:09 CST): passed, "focus 314 ms after the jump, 1 jumps again, moved 0".
**Not shown:** a real caller (nothing passes the input yet); a go-to during an animated scroll; VoiceOver after a go-to; a row taller than what shows on a device (logic checks only); three late focus tries in a row; any hosted Mac.


#### Iteration 1
Reviewer model: opus
Read: 6f997e947d plus the uncommitted by-hand switch. 0 BLOCKER, 8 WARNING, 1 CONVENTION, 6 NIT.
- [WARNING] the near-the-end test passed with the go-to doing nothing (the chat opens at its end). FIXED: the sample first goes up the chat, then asks for the row near the end; the test requires the list to come down (moved under -40).
- [WARNING] the "missing" test was called the control for "moved" and is not one. FIXED: a real control, a go-to told to move nothing (KOSMOS_SAMPLE_GOTO_PASSES=0), where the row must stay off screen; the plan's wording corrected.
- [WARNING] nothing showed large text reached the rows, and a row grown taller than what shows would fail the centred check wrongly. FIXED: two launches, the row must be taller at the large size; a row taller than what shows must start at its top.
- [WARNING] an animated scroll already running is not stopped by a go-to. PARTLY: the list is now stopped in place whatever kind of scroll it is, and the comment and plan say this is not measured for a scroll made without a finger (toNewest found that unreliable).
- [WARNING] a list made with goTo set does not go there, and a counter starting at 0 is ignored, neither said. FIXED in the input's comment and the plan.
- [WARNING] a go-to on a list with no window or no height put the row at the top. FIXED: the ask is kept and run from the first layout that has room.
- [WARNING] the loop's last move was never measured, and near the end a strict end could leave the reader short of the newest and not following. FIXED: measured after every move (settled in the trace); a row reachable only by going to the end leaves the reader at the newest by the usual slack.
- [WARNING] kosmos#9811 repair: the layout pass and the report were timed from before any retry. FIXED: both are scheduled from the focus that is finally posted.
- [CONVENTION] the by-hand switch was uncommitted. FIXED: committed with this round (now KOSMOS_SAMPLE_GOTO_PASSES).
- [NIT] the middle counted the list's own 12 pt top padding as a bar (6 pt low). FIXED: centredOffset takes padTop; logic checks added. [NIT] the held row was not the one focusPlace() names. FIXED. [NIT] VoiceOver's refocus after a go-to. FIXED by the same one-second window as a jump to the newest; not tried with VoiceOver. [NIT] a comment called ONEPASS a control. FIXED. [NIT] one logic check implied by another. REPLACED. [NIT] go to the "end" spacer row. FIXED: refused.
- After round 1, from the simulator (12-04 11:21): one move on estimated places misses the middle by 86 pt (375 pt at Accessibility Large). ADDED as a sixth test, the control for measuring again; the by-hand switch in the test file is removed.

#### Iteration 2
Reviewer model: sonnet. BLOCKER 0, WARNING 1, CONVENTION 0, NIT 8.
- [WARNING] a kept ask was never superseded (a jump to the newest or a newer ask that failed left it to run later): FIXED, any ask and toNewest clear it.
- [NIT] out of passes, atEnd was set from a move not made: FIXED, the end branch needs the last measure to agree.
- [NIT] a first measure of nil counted as done: FIXED, the ask is kept and go returns false.
- [NIT] the Debug report fired for a kept ask: FIXED. [NIT] afterjump comment overstated: FIXED. [NIT] plan said eight checks, there are nine: FIXED. [NIT] the "missing" test is not a control: SAID in its comment.
- [NIT] unconditional setContentOffset before the loop: no change, as the reviewer says (the animated-scroll case stays under Not shown). [NIT] "near" asks could coalesce on a held main thread: harness only, left; noted for a hosted flake. [NIT] 0.9 s against 1.0 s leaves 0.1 s: left, the printed delay will show it.

#### Iteration 3
Reviewer model: opus. BLOCKER 0, WARNING 1, CONVENTION 0, NIT 11.
- [WARNING] laidOut cleared the kept ask when it scheduled it, so a jump or newer ask before the block ran did not replace it: FIXED, the block reads the kept ask again when it runs.
- [NIT] the unmeasured-row keep ran after the person's scroll was stopped and could repeat on every layout: FIXED, checked before anything is stopped, and the ask is dropped, not kept.
- [NIT] three comments (out of passes; the goTo doc; "measures and moves"): FIXED. [NIT] Debug failure report's y0: FIXED.
- [NIT] two logic checks could not fail for what they named: FIXED (equality case with padding added; the claim about a negative middle dropped). Ten checks now.
- [NIT] the tall-row arm of the UI check never runs on the sample; "to its end" is within 40 pt; plan measured section out of date: SAID in the plan.
- [NIT] "near" asks could coalesce (restated): left, harness only. [NIT] the afterjump retry has never executed: to be forced once by hand (a stall before the first block), result recorded in the plan.

#### Iteration 4
Reviewer model: sonnet. BLOCKER 0, WARNING 0, CONVENTION 0, NIT 6. Converged: nothing above a nit, no code change.
- [NIT] the early layout's drop path does not re-pin a reader at the newest: unreachable (a row in the snapshot has a place), left.
- [NIT] the 0.9 s retry threshold leaves 0.1 s: left; the printed delay shows it, and the same hook is already on train 1.
- [NIT] a tall row away from the first row starts 12 pt below the bar: a stated choice, pinned by a check.
- [NIT] lastFocusPart nil; a cancelled Debug task; the one-move control depends on the OS's estimates: left, as the reviewer says.
