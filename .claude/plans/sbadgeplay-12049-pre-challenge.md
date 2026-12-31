---
pre_challenge: true
method: challenge-loop
branch: sbadgeplay-12049
diff_hash: 762029291424685468ca810611340c6d38cb4c76cf0cae0744e9ce3a56425c98
validation: passed
subdir_audit: passed
timestamp: 2026-12-31T23:55:00Z
iterations: 12
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 12 (6 before the rebuild, 6 after)
**Converged:** Yes (iteration 12, NITs only)
**Total findings:** 0 BLOCKERs, 7 WARNINGs (3 review, 2 CI before the rebuild; 2 review after), 0 CONVENTIONs, plus 2 final-validation findings; NITs listed below
**Fixed:** all 7 WARNINGs and both validation findings | **Deferred:** 0 | **Asked (awaiting user):** 0

Rebuild: #12050 (part 1, the X as an inline svg in a grid cell) merged, broke render-reactpin-11480 in CI's Linux WebKit,
and was reverted by #12067. This branch was rebuilt on main after the revert as one commit (its 11 commits each
conflicted with the reverted lines; the old head is 9bc3fb243f) and draws the X as two span bars. Iterations 7 to 11
reviewed the whole branch diff, origin/main...HEAD, fresh.

Correction to iteration 6 below: neither the body-wide :has hides nor #12050's svg caused the reactpin failure (see iteration 12: run order). Changing them
(80a662bcd3) did not clear it; reversing #12050's page change did (runs 53034076462 and 53037622432). The sibling
selectors stay, as reviewed. A comment that repeated the :has claim was cut in iteration 9.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1673 - side by side the pair reaches about 315 px; an open project room's composer starts about 256 px in at 1160 --> FIXED (e059973fd8: the badges do not show in an open project room; measured at 1280, the hover X reached the composer, and stacked the pair covered the room's agent cards)
- [NIT] render check: no click test on the Play badge (its img takes no pointer) --> taken in e059973fd8
- [NIT] header comment still names one badge --> taken in e059973fd8
- [NIT] "the pair shows once" comment inaccurate --> taken in e059973fd8 (sentence removed)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] render-storebadge-10934.js:73 - the gap probe sat between the two badges, so the pair-to-X gap was never probed at rest --> FIXED (11b7ff5f26: both gaps probed, at rest and hovered)
- [NIT] permanent-close comment should name Josh's ruling --> taken in 11b7ff5f26
- [NIT] agent page with no My Agents: pair side by side (later raised as WARNING in iteration 3)
- [NIT] old localStorage key never removed
- [NIT] ordering assertion passes vacuously without PLAY_STORE (covered by constOf just above)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1678 - agent page without has-myagents (only the Guide): the pair sits side by side and reaches the composer --> FIXED (2ba257dde0: the badges do not show there; check with control)
- [NIT] plan file did not name the project-room hide --> taken in 2ba257dde0
- [NIT] README row omitted the project-room absence --> taken in 2ba257dde0
- [NIT] unused DAY constant in the unit test --> taken in 2ba257dde0

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings. The reviewer swept every bottom-anchored fixed or sticky control (.pjmid .composer, .dmbar, #d-reauth, .tsk-bulk, .msg-toast, assistant widgets) and found each hidden for or out of reach.

#### Iteration 5 (after a CI red on the rebased head)
**Reviewer model:** sonnet
CI's named-controls check found both badge links answering to " (opens in your browser)": the check reads a link's text before its image's alt. Fixed in 523ce1a89d (each link carries an aria-label with its store and the hint); named-controls on a throwaway board then showed no badge duplicate, render-storebadge-10934 all passed, unit 9 of 9, full validation passed (5010 pass, 0 fail, hash f0fd0e485d2b).
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** - re-reviewed 1 round on the changed lines.
- [NIT] README row 696 still says "to the badge's right" beside "to the pair's right"
- [NIT] render-storebadge-10934.js header: Tab order and "the badge's right" stale
- [NIT] mobile-shots.js store-badge-hover-10934 comment names one badge
- [NIT] the vh "(opens in your browser)" spans are now dead under aria-label (pinned by the unit test)
- [NIT] plan says #12050 is not merged yet

#### Iteration 6 (after a second CI red)
**Reviewer model:** opus
CI's WebKit (Linux) failed render-reactpin-11480 on two runs with identical numbers (the newest row and its reaction 27 px under the box; a row growing above a reader moved them); it passes on main, on #12050 and on this computer's WebKit. The two body-wide :has hides this branch added are the only new rules matching while that check's conversation and room are open. Fixed in 80a662bcd3: the agent-page hide is a sibling selector with no :has, and the room hide anchors its :has on #panel-projects. Unit 9/9, render-storebadge-10934 all passed, reactpin passed in chromium and webkit here, full validation passed (5010 pass, 0 fail, hash c0ff188e7195). Whether it clears Linux WebKit is for the PR's CI run to show.
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 8 NITs (header bullets, a unit-test comment, README wording, settle() waits for the first image only, "the badge last" should read "after them", dead vh spans, the old key never removed, plan says stacked)
**Self-generated:** 0 of the above acted on (all NITs)
**Converged** - re-reviewed 1 round on the changed lines.

#### Iteration 7 (after the rebuild)
**Reviewer model:** sonnet
6.0 note: the initial validation on the rebuilt commit failed only on the browser-check surface gate (the flattening dropped the per-check trailers). The nine named checks then ran on eba6fd7ccc here and passed; honest trailers were written in iteration 8's commit.
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] plan stale (said stacked on an unmerged #12050) --> taken in fd43e16f2e
- [NIT] X comment blamed the svg alone; the revert removed svg and grid cell together --> taken in fd43e16f2e (states only what was measured)
- [NIT] mobile-shots.js store-badge-hover comment named one badge --> taken in fd43e16f2e
- [NIT] "no room for the badge" singular --> taken in fd43e16f2e

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-storebadge-10934.js:85 - settle() waited on the first badge image only, while black() needs Google Play's PNG loaded too --> FIXED (96893a9f03: waits for every badge image)
- [NIT] header bullet line too long --> taken in 96893a9f03
- [NIT] sbadgeClosed comment "keeps the time" (never read); old key never removed; a test message wording

#### Iteration 9
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the :has comment NIT; its claim was deleted, per 6e)
- [WARNING] web/index.html:1700 - the bars are background-painted, so forced colours would leave the circle with no cross --> FIXED (4537676206: ButtonText under forced-colors)
- [NIT] the centring check would pass two unrotated bars (a minus) --> taken in 4537676206 (box must be tall too)
- [NIT] two "to the badge's right" leftovers --> taken in 4537676206
- [NIT] a comment blamed a body-wide :has for reactpin, which was measured false --> taken in 4537676206 (claim cut)

#### Iteration 10
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
Final validation (6j) on that head failed: the surface gate read the word "grid" in the X's comment as a layout change for render-allagents-4812, render-phone-offline-718 and render-star-6719. --> FIXED in 4efba19082 (the comment no longer names it), with two comment NITs taken (Tab order, where the X shows). Rebased onto origin/main ed7ba2c18d (a version bump only).
- [NIT] dead vh spans under aria-label; old key never removed; branch behind main (fixed by the rebase)

#### Iteration 11
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings. Final validation passed (hash 5a67cf8b9e5b); render-storebadge-10934 all passed in chromium and webkit (104), the cross centred at 0 px both ways with the 3 px control reading off; render-reactpin-11480 passed in this computer's WebKit (9 of 9) on def0b81aeb, which is not CI's Linux WebKit. Only this PR's CI run shows that.

#### Iteration 12 (after a correction)
CI's Linux WebKit still failed render-reactpin-11480 with the two-bar X (job 164270620994). Ice Cream Kitty then measured the real cause (#12074, run 53057009346): the check's WebKit arm fails whenever it is the first WebKit check in a job, 5 of 5 each way, badge or no badge. My "#12050 broke it" runs had differed in run order. 26d7736958 cuts the svg-cause claim from the X's comment and the plan. Validation passed (hash 762029291424); unit 9 of 9.
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] plan says "two :has hides"; only the room rule uses :has
- [NIT] old key never removed (again)
- [NIT] the stacked arm sets has-myagents on the home panel, not an agent page

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:1673 | BRANCH | Pair reaches the project room composer | FIXED | e059973fd8 |
| 2 | 2 | WARNING | docs/browser-checks/render-storebadge-10934.js:73 | BRANCH | Pair-to-X gap never probed at rest | FIXED | 11b7ff5f26 |
| 3 | 3 | WARNING | web/index.html:1678 | BRANCH | Agent page without My Agents: pair reaches the composer | FIXED | 2ba257dde0 |
| 4 | CI | WARNING | web/index.html:56664 | BRANCH | Both badge links answer to the same accessible name | FIXED | 523ce1a89d |
| 5 | CI | WARNING | web/index.html:1708 | BRANCH | Body-wide :has hides break reactpin pinning in Linux WebKit | FIXED | 80a662bcd3 |
| 6 | 6.0 | BLOCKER | initial-validation | BRANCH | Surface gate: per-check trailers lost in the flattening | FIXED | 96893a9f03 |
| 7 | 8 | WARNING | docs/browser-checks/render-storebadge-10934.js:85 | BRANCH | settle() waits for the first image only | FIXED | 96893a9f03 |
| 8 | 9 | WARNING | web/index.html:1700 | BRANCH | Forced colours erase the drawn cross | FIXED | 4537676206 |
| 9 | 10 | BLOCKER | final-validation | BRANCH | Surface gate read "grid" in a comment | FIXED | 4efba19082 |

Row 5's description is corrected above: the :has hides were not the cause.

### NITs (non-blocking, left as PR follow-ups)
- [NIT] web/index.html - the old kosmos.storeBadge.closedAt key is never removed (iterations 2, 4, 8, 10)
- [NIT] web/index.html - the vh "(opens in your browser)" spans are dead under each link's aria-label (iterations 5, 6, 10, 11)
- [NIT] web/index.html - sbadgeClosed's comment says the close "keeps the time", which is never read (iteration 8)
- [NIT] web.storebadge-10934.test.js:329 - assertion message wording (iteration 8)
- [NIT] render check: the stacked layout's 10 px gap between the badges is not click-probed at rest (iteration 11)
- [NIT] README row and check header still open with "Apple's App Store badge" (iteration 11)
- [NIT] the 315 px reach: nothing checks other fixed controls on short windows beyond those swept in iteration 4 (iteration 11)
- [NIT] web.storebadge-10934.test.js - ordering assertion vacuous alone (iteration 2)

### Strengths (across all iterations)
- PLAY_STORE moved above sbadgeInit, with a unit test pinning the order (iterations 1-4)
- New key tested both ways, with an old-key control in unit and browser checks (iterations 1-4)
- Geometry consistent and measured: 315 px side by side, 185 px stacked in 268, X top 33 px on a 90 px pair, list padding 122 px (iterations 2, 4)
- Each hide rule has a shown control; click probes and an off-centre control can fail (iterations 3, 4)
- The centring check measures the box the bars draw, with a 3 px control and now a minus-sign guard (iterations 8-11)
