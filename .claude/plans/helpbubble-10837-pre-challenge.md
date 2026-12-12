---
pre_challenge: true
method: challenge-loop
branch: helpbubble-10837
diff_hash: 035c7bf84bed987bde6d988b5e6029ef7283205345d131090b999ec4f85048d9
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T02:39:08Z
iterations: 10
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10
**Converged:** No. The fleet cap of 8 rounds was reached with round 8 still raising a WARNING (fixed). After round 8 the closing browser check failed one precondition (the short-window arm never reached the cap): an open BLOCKER, so round 9 ran under the BLOCKER exception and the fix was reviewed. Round 10 was the one fresh blind reader after the cap (model: sonnet); it raised no new actionable finding (one WARNING judged not a defect, below).
**Total findings:** 1 BLOCKER, 1 synthetic browser-check BLOCKER, 27 WARNINGs, 4 CONVENTIONs, plus NITs
**Fixed:** most; **Deferred:** listed in the ledger with reasons | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

Self-generated counts were not measured with the blame lookup during this run; given as "not recorded" rather than estimated.

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs
**Self-generated:** 0 (no loop commit yet)
- [WARNING] web/index.html asbLift: comment claimed an empty line has no height (false for .fmsg) --> FIXED (bb57e15)
- [WARNING] web/index.html asbLift: full-width lines measured by box, not words --> FIXED (bb57e15: text rects)
- [WARNING] web/index.html asbLift: the nudge measured against every control --> FIXED (bb57e15: nudge only against the text lines)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** not recorded
- [WARNING] render-assistant-bubble-3034.js B15n: could pass without the fix (horizontal-only precondition) --> FIXED (3dbe416)
- [WARNING] web/index.html asbLift: the notice's border and padding not measured --> FIXED (3dbe416: the notice measured whole)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs
**Self-generated:** not recorded
- [BLOCKER] web/index.html asbLift: below 40rem a zero nudge box pinned every lift to 16, back over Send --> FIXED (5027e85: the nudge counts only when it has a box)
- [WARNING] browser check: no narrow-window arm --> FIXED (5027e85)
- [WARNING] web/index.html: .fmsg is the page-wide form message class --> FIXED (5027e85: scoped to ids)
- [WARNING] browser check: B15n writes #d-dmoff while the page's own paint rewrites it --> FIXED (5027e85: set and measured in one evaluate)
- [WARNING] browser check: empty-line control weak --> FIXED (5027e85)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION (a positive note, no defect)
**Self-generated:** not recorded
- [WARNING] browser check exercised only #d-dmoff --> FIXED (68c0ffb: working-line arms)
- [WARNING] short-window cap with the nudge untested --> FIXED (68c0ffb: short-window arm)
- [WARNING] text lines checked for visibility:hidden only, not opacity 0 --> DEFERRED: neither line fades today; a faded line lifting the bubble is harmless

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs
**Self-generated:** not recorded
- [WARNING] browser check: short-busy control could pass vacuously --> FIXED (6508119: before-paint pre-hits)
- [WARNING] browser check: empty-notice control did not prove overlap --> FIXED (6508119)
- [WARNING] browser check: short-window arm at 420px never reached the cap --> FIXED (6508119: 300px). See iteration 9: still did not reach it
- [WARNING] browser check: narrow arm could test nothing --> FIXED (6508119: in-view and lifted > 16 asserted)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION
**Self-generated:** not recorded
- [WARNING] #d-say-msg in the set but untested --> FIXED (3a8e2bb: taken out of scope, it sits below the box)
- [WARNING] transient lines move the bubble on the tick --> DEFERRED: deliberate (plan, Decided: movement follows the lines)
- [WARNING] a lift still needed after the third pass is left as is --> DEFERRED: pre-existing three-pass limit (plan)
- [CONVENTION] plan file name has no timestamp --> DEFERRED: this repo names plans by branch, as the pre-challenge gate expects

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING
**Self-generated:** not recorded
- [WARNING] web/index.html asbLift: lifted into the thread, the control rule can climb it further --> FIXED (4811678: recorded in the plan as the existing control rule, unchanged; elsewhere control proves its overlap)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION
**Self-generated:** 1 (the id test was written by an earlier fix)
- [WARNING] web/index.html asbLift: hard-coded `q.id !== 'd-dmoff'` beside the selector list --> FIXED (b292db6: ASB_TEXT_WHOLE named beside the list)
- [CONVENTION] commit trailers name Opus 5.5 --> DEFERRED: the trailer names the model that wrote the commits
- **Cap reached (8 rounds).** Closing browser check then failed:
- [BLOCKER] browser-check: B15n precondition false, the 300px arm lifted 120 against a cap of 236 (one reason sits about 110px above the bottom) --> attempted in ba64479 (the notice made five reasons tall); that did NOT fix it, see the closing run after iteration 10

#### Iteration 9 (BLOCKER exception)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING
**Self-generated:** not recorded
- [WARNING] browser check: the cap's nudge term (`over`) is 0 on today's stylesheet, so no arm can test it --> FIXED (47e1f0c: named a guard in the code, plan and the arm's label; the arm tests the bubble's cap)
- NITs fixed: #d-busy also holds the sign-in line (comment and plan say so); d-busy added to the check's surface header

#### Iteration 10 (the one fresh reader after the cap)
**Reviewer model:** sonnet
**New findings:** 0 actionable
- [WARNING] browser check: the short-busy arm relies on the left-aligned layout at 1280 --> DEFERRED: not a defect; its precondition fails loudly if the layout changes, never a false pass
- [CONVENTION] commit trailers --> duplicate of iteration 8, DEFERRED

#### Closing run after iteration 10 (no further review round)
The first closing browser check after the freeze (16:12 to 16:16 CST) failed the same B15n precondition again: five reasons at 300px still lifted 120 against a cap of 236. Measured cause: the notice's top stays about 110px above the bottom and a longer notice grows DOWN past the window, not up, so ba64479's fix could never work.
- [BLOCKER] browser-check: B15n short-window precondition still false --> attempted in 1bcd5fc (a 160px window); the second closing run (17:03 to 17:07 CST) failed it too: the notice sat at y 192 again, so the page lays it out a fixed distance from the top and a short window only hides it. My account of the layout was wrong twice.
- [BLOCKER] browser-check: the same precondition --> FIXED (11b36aa: the arm scrolls the notice to the top of a 300px window, as a person would, eight reasons tall; every scroller's place is kept and put back; the precondition requires that it scrolled). Raiden read this arm (m9767): sound; on his note the precondition also requires the notice reached the top (5362c81).
- [BLOCKER] browser-check: the third closing run (17:32 to 17:36 CST) scrolled but stopped the notice at 112 (eight reasons left only 80px to scroll); the at-top precondition caught it --> superseded (d9c5c97: fourteen reasons, which did not help: the room-to-scroll reading was wrong)
- [BLOCKER] browser-check: the fourth closing run (fourteen reasons, 394px tall) stopped at 112 too, so height was never the limit: scrollIntoView honours the page's scroll-padding-top (it keeps a target below the sticky header) --> FIXED (b162790: after scrollIntoView, the scroller that moved is scrolled on by the notice's remaining distance from the top, as a wheel would)
This fix is to the check's short-window arm only (and one plan line); no product code changed. It was not given a review round, since the cap was already used; it is proved by the closing run and the control run below, and named in the PR for the human reviewer.

### NITs (non-blocking, across all iterations)
- [NIT] asbAnchor lifts without the follower (the nudge is hidden while the panel is open) (iterations 8, 10)
- [NIT] asbPaint sets the nudge's bottom again after asbLift; the two agree (iteration 9)
- [NIT] B15n README cell is long (iteration 10)
- [NIT] asbTextRects returns nothing for a line with no text (iteration 8)

### Strengths (across all iterations)
- Lifts only for the agent page's two lines by id; controls keep the quarter rule (iterations 8, 9, 10)
- Every B15n arm proves before the paint that its line was in the way, and measures in one evaluate (iterations 8, 9, 10)
- The nudge's visibility is set before the measure, fixing a first-paint mismeasure (iterations 8, 9, 10)
- No em dashes in the diff (iterations 4, 8, 10)

#### Fresh blind reader on b162790 (Liu Kang, m9787)
- Reader: **Sonnet 5.5**, given the code only. No BLOCKER, WARNING or CONVENTION.
- NITs, not taken: if scrollIntoView moved two scrollers, the remainder goes to the innermost only and could clamp (the at-top precondition then fails loudly, never a false pass); `scrolled` is read after the extra scroll, so atTop carries the guarantee (as intended); the "taller than the window" comment is measured by the fourth closing run (the notice 394.875px on a 300px window), not by this commit.

#### Closing results at b162790
- Browser check (render-assistant-bubble-3034, queued-heavy, 2026-12-11 CST): all B15n arms pass. Short window: scrolled true, at top true, lifted 236px = cap 236px, bubble and nudge wholly on screen.
- Control run (the unfixed web/index.html with this check): fails exactly the four lift arms (the notice, the long working line, the short-window precondition with no lift at all, the narrow window); every precondition and CONTROL arm passes, the short-window one reaching the top.
- Browser-check surface gate: passes (overrides as listed in the commits).
- Final validation (validation_log_run_or_skip, queued-heavy): PASSED, 4682 tests, 4676 pass, 0 fail, 6 skipped; pre-pr gates passed.
