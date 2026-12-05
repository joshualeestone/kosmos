---
pre_challenge: true
method: challenge-loop
branch: persondigest-9944
diff_hash: 2e5bd0822f6fefae4cadac10b6d11d400d5885321d6cb580e9f7d44978395f6a
validation: focused
subdir_audit: passed
timestamp: 2026-12-05T01:39:26Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, alternating opus (default) and sonnet
**Converged:** No. Ended at round 8 under Splinter's standing usage rule (10-22, restated 10-26): "past round 8 only an open BLOCKER continues". No round found a BLOCKER except round 1, whose BLOCKER was already fixed by the design review's must-fix 1 before that round reported.
**Total findings:** 1 BLOCKER, 21 WARNINGs, 4 CONVENTIONs, plus NITs
**Fixed:** 19 | **Deferred:** 3 | **Asked (awaiting user):** 0

Design review: Mona Lisa, two must-fixes and three smaller notes, all taken. She passed the design at 0547a7f6a4. The final shots at 0702f1dce2 are in ~/work/design-shots/kosmos-9944/ (12 shots, 0 overflow, 0 errors).

Validation is focused (Splinter 11-30: no whole-suite local run; CI runs the suite). Every web.* test, every test that reads web/index.html, every test naming closedAtOf or closedUnrunOf, the three new test files, and the meta tests (tmpscope-first, fixture-discipline, all-node-tests-considered, win32-separator, windows-tests list) after each round. Final run: 7,909 tests, 0 failures. Mutants, each restored from a copy: the store-blip guard (1 fail), the band focus fallback (1), and the midnight guard (1).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 1 BLOCKER, 4 WARNINGs, 1 CONVENTION, 4 NITs
- [BLOCKER] web/index.html tskDayRead: "Waiting on you" held tasks only, while the tile and icon count more --> FIXED (0547a7f6a4), together with design must-fix 1: the band is the tile's own set
- [WARNING] band ignored the project filter until a reload --> FIXED (0547a7f6a4): painted from tskPaint
- [WARNING] engine/persondigest.js:39 replaced-after-ran tasks dropped --> FIXED: tasks.closedUnrunOf, now exported
- [WARNING] saveYourDay weaker than the app icon switch --> FIXED: readYourDay with YD_SAVING held
- [WARNING] focus lost when the switch hides --> FIXED: note takes focus
- [WARNING] no page-level test --> FIXED: web.yourday-9944.test.js
- [CONVENTION] plan's "app icon rule" wording --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 6 NITs
- [WARNING] server.js "today" ignores the person's timezone --> FIXED in iteration 5 (raised again there with the stored setting)
- [WARNING] midnight staleness --> FIXED (re-read on poll, later rounds)
- [WARNING] band equals tile test circular --> FIXED: one count function, tskDecisionCount
- [WARNING] route paths untested --> FIXED: archived, paused, unrun, unreadable store

#### Iteration 3
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 5 WARNINGs, 2 CONVENTIONs, 6 NITs
- [WARNING] Off shown after one failed read --> FIXED
- [WARNING] idle screen keeps yesterday --> FIXED: tskDayPoll on the board poll
- [WARNING] browser day vs board day --> FIXED in iteration 5 (person's timezone), limit stated in iteration 8
- [WARNING] Settings switch untested --> FIXED: real functions via test-support/page
- [WARNING] "and N more" unreachable --> FIXED: a button to the tile
- [CONVENTION] yd-toggle not in web.switch-markup SWITCHES --> FIXED
- [CONVENTION] block split tskLoad's comment --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] ok:false answer replaced a good one --> FIXED (mutant-checked)
- [WARNING] cap read only at paint --> DEFERRED: "and N more" is computed from the same cap, so it never misstates
- [WARNING] focus jumps out of the band --> FIXED: band's first row

#### Iteration 5
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 6 NITs
- [WARNING] stored timezone unused --> FIXED: persondigest.dayKeyIn
- [WARNING] focus path untested --> FIXED: real tskFocusMark/tskFocusRestore on a stand-in DOM (mutant-checked)
- [WARNING] "and N more" toggles the tile off --> FIXED: always picks it and focuses it
- [CONVENTION] route under an older comment --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] kept answer crosses midnight --> FIXED (mutant-checked)
- [WARNING] band flashes after switching off --> FIXED: tskDaySwitched

#### Iteration 7
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 6 NITs
- [WARNING] stale list painted on arrival --> FIXED: tskDayFresh
- [WARNING] a band error could blank Tasks --> FIXED: isolated in tskPaint
- [CONVENTION] plan contradicted the code --> FIXED
- NITs taken: lost save tells the band, no empty list, project path, list order

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] browser calendar vs the person's Settings timezone --> DEFERRED: only when the two zones differ; up to 20 minutes; limit and fix written in the plan and the code
- [WARNING] a failed read waited 10 minutes --> FIXED: 30 seconds (tested)
**Loop ended** under the 8-round rule: no open BLOCKER.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | web/index.html tskDayRead | BRANCH | waiting set narrower than the tile | FIXED | 0547a7f6a4 |
| 2 | 1 | WARNING | web/index.html | BRANCH | project filter ignored | FIXED | 0547a7f6a4 |
| 3 | 1 | WARNING | engine/persondigest.js | BRANCH | replaced-after-ran dropped | FIXED | closedUnrunOf |
| 4 | 1 | WARNING | web/index.html saveYourDay | BRANCH | save path weaker than icon switch | FIXED | readYourDay |
| 5 | 1 | WARNING | web/index.html readYourDay | BRANCH | focus lost on hide | FIXED | note focus |
| 6 | 1 | WARNING | web.yourday-9944.test.js | BRANCH | no page test | FIXED | new file |
| 7 | 2 | WARNING | server.js | BRANCH | timezone | FIXED | dayKeyIn (iter 5) |
| 8 | 2 | WARNING | web/index.html | BRANCH | circular band=tile test | FIXED | tskDecisionCount |
| 9 | 2 | WARNING | server.yourday-9944.test.js | BRANCH | route paths untested | FIXED | 3 tests |
| 10 | 3 | WARNING | web/index.html tskDayRead | BRANCH | Off lost on failed read | FIXED | kept |
| 11 | 3 | WARNING | web/index.html | BRANCH | idle midnight | FIXED | tskDayPoll |
| 12 | 3 | WARNING | web/index.html | BRANCH | switch untested | FIXED | page.liftAll tests |
| 13 | 3 | WARNING | web/index.html tskDayMore | BRANCH | more unreachable | FIXED | button |
| 14 | 4 | WARNING | web/index.html tskDayRead | BRANCH | ok:false over good | FIXED | mutant 1 fail |
| 15 | 4 | WARNING | web/index.html tskDayShown | BRANCH | cap at paint only | DEFERRED | count never misstates |
| 16 | 4 | WARNING | web/index.html tskFocusRestore | BRANCH | focus jump | FIXED | first row |
| 17 | 5 | WARNING | web.yourday-9944.test.js | BRANCH | focus untested | FIXED | stand-in DOM |
| 18 | 5 | WARNING | web/index.html | BRANCH | more toggles off | FIXED | data-day-more |
| 19 | 6 | WARNING | web/index.html tskDayRead | BRANCH | kept across midnight | FIXED | mutant 1 fail |
| 20 | 6 | WARNING | web/index.html saveYourDay | BRANCH | flash after Off | FIXED | tskDaySwitched |
| 21 | 7 | WARNING | web/index.html tskDayPaint | BRANCH | stale on arrival | FIXED | tskDayFresh |
| 22 | 7 | WARNING | web/index.html tskPaint | BRANCH | band error blanks Tasks | FIXED | try/catch |
| 23 | 8 | WARNING | web/index.html tskDayFresh | BRANCH | browser vs person zone | DEFERRED | stated limit |
| 24 | 8 | WARNING | web/index.html tskDayPoll | BRANCH | 10-minute retry | FIXED | 30 s |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- finished rows name the project without its parents (iterations 5, 7); waiting rows use the path
- paused projects differ by column on purpose (iteration 3, in the plan)
- settings file unparseable reads as on, as every switch (iterations 5 to 7)
- repaint can swallow a click mid-press; heading levels unverified (iteration 8)

### Strengths (across all iterations)
- The band and the tile count through one function from the same arrays in the same paint (iterations 2 to 8)
- Every innerHTML value is escaped, counts coerced to numbers, tested (iterations 1 to 8)
- Could-not-read never reads as nothing, on the route and the page (iterations 1 to 8)
- The Settings switch matches the app icon switch, tested on the real functions (iterations 3 to 8)
