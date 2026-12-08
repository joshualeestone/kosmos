---
pre_challenge: true
method: challenge-loop
branch: reportsoff-10422
diff_hash: cd1d15c9a99d9d2f8cd21fe4b2108d94b15807da6c42699f6f5f2cc322e18fe1
validation: focused (tools/pre-pr.sh after the rebase onto main with #10441, 2026-12-08 04:50 CST: tests 7152, fail 0; its one red was the coarse browser-check gate, cleared by the Browser-check trailer after the browser checks were run)
subdir_audit: passed
timestamp: 2026-12-08T10:54:54Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (round 6 found no BLOCKER, WARNING or CONVENTION)
**Total findings:** 1 BLOCKER, 15 WARNINGs, 1 CONVENTION, and the NITs listed below
**Fixed:** 11 | **Moot under the redesign:** 4 | **Deferred:** 2 | **Asked (awaiting user):** 0
(4 of the round-1 WARNINGs became moot under the round-1 redesign and are listed as such.)

The loop ran while this branch was stacked on reportback-10422 (PR #10441, slice 1). #10441 merged, and this branch
was rebased onto main: slice 1's commits dropped as already applied, and the six slice-2 commits applied without a
conflict, so no reviewed line changed. The hash above is over slice 2 alone, against that main. The only commit
after the loop is an empty one carrying the Browser-check trailer.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 1 CONVENTION
**Self-generated:** 0 of the above
- [BLOCKER] engine/status.js - a resumed session mints a new token, so guessing the newest token marks the card falsely --> FIXED (cdc796c4: redesign, the card reads the hook's own .reportoff mark)
- [WARNING] a gemini control could not fail --> moot under the redesign
- [WARNING] server rows --> moot under the redesign
- [WARNING] duplicate runs --> moot under the redesign
- [WARNING] hover names the wrong cause --> moot under the redesign
- [CONVENTION] newestMint placed under readTokens' doc comment --> FIXED (cdc796c4)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] the hover overstates what clears the mark --> FIXED (1ea4cd90)
- [WARNING] a stale older token pins the card --> FIXED (1ea4cd90: newest token only)
- [NIT] unused data-reports attribute --> removed

#### Iteration 3
**Reviewer model:** opus
**New findings:** 3 WARNINGs, 4 NITs
**Self-generated:** 1 of the above (an overclaiming comment, fixed by narrowing it)
- [WARNING] the card stays marked after reports resume --> FIXED (c09ab250: a report from the run after the mark clears it)
- [WARNING] safeKey case-folding can collide two names --> FIXED (c09ab250: exact name first)
- [WARNING] a comment overclaims --> FIXED (c09ab250)
- [NIT] the gemini premise; per-tick cost; pillVh; order before "Not started yet" (documented)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 3 WARNINGs
**Self-generated:** 0 of the above
- [WARNING] a 20 ms window in the end-to-end test can flake --> FIXED (58f521e2)
- [WARNING] a resume on the same token --> DEFERRED: the safe direction (the card shows a mark a turn too long), recorded in the plan
- [WARNING] per-snapshot cost --> DEFERRED: small, and it never throws

#### Iteration 5
**Reviewer model:** opus
**New findings:** 3 WARNINGs, 5 NITs
**Self-generated:** 1 of the above (an overclaiming comment, fixed by narrowing it)
- [WARNING] the card's label copy was missing --> FIXED (74abe8c7)
- [WARNING] a later server row marks the card again --> FIXED (74abe8c7: reportedByRunSince scans the tail)
- [WARNING] the hover blames the network --> FIXED (74abe8c7)
- [NIT] comment completeness; the held wait; const placement; a redundant require (fixed); an exact-line pin

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] const placement; per-snapshot cost; resume on the same token; a literal em dash in a test regex

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/status.js | BRANCH | newest-token guess marks a resumed session falsely | FIXED | cdc796c4 |
| 2 | 1 | CONVENTION | engine/status.js | BRANCH | newestMint under readTokens' doc comment | FIXED | cdc796c4 |
| 3 | 2 | WARNING | web/index.html | BRANCH | hover overstates what clears it | FIXED | 1ea4cd90 |
| 4 | 2 | WARNING | engine/status.js | BRANCH | stale older token pins the card | FIXED | 1ea4cd90 |
| 5 | 3 | WARNING | engine/status.js | BRANCH | card stays marked after reports resume | FIXED | c09ab250 |
| 6 | 3 | WARNING | engine/status.js | BRANCH | safeKey case-fold collision | FIXED | c09ab250 |
| 7 | 3 | WARNING | engine/status.js | SELF | comment overclaims | FIXED | c09ab250 |
| 8 | 4 | WARNING | web.reportsoff-10422.test.js | BRANCH | 20 ms e2e flake | FIXED | 58f521e2 |
| 9 | 4 | WARNING | engine/status.js | BRANCH | resume on the same token | DEFERRED | safe direction, plan |
| 10 | 4 | WARNING | engine/status.js | BRANCH | per-snapshot cost | DEFERRED | small, never throws |
| 11 | 5 | WARNING | web/index.html | BRANCH | card label copy missing | FIXED | 74abe8c7 |
| 12 | 5 | WARNING | engine/status.js | BRANCH | later server row re-marks | FIXED | 74abe8c7 |
| 13 | 5 | WARNING | web/index.html | SELF | hover blames the network | FIXED | 74abe8c7 |

### NITs (non-blocking, across all iterations)
- unused data-reports attribute, removed (iteration 2)
- gemini premise, per-tick cost, pillVh, order before "Not started yet", documented (iteration 3)
- comment completeness, the held wait, const placement, a redundant require (fixed), an exact-line pin (iteration 5)
- const placement, per-snapshot cost, resume on the same token, a literal em dash in a test regex (iteration 6)

### Strengths (across all iterations)
- The card reads the hook's own mark rather than guessing from tokens, so a resumed session cannot mark it falsely (iteration 1 redesign)
- Controls on every arm: a card without the field, or with it false, adds nothing (iteration 2)

### Browser checks (after the loop)
render-agent-pill-3958.js 72 pass; render-restarting-2019.js 116 pass; render-needsyou-dealarm-2808.js and
render-project-needsyou-2699.js passed. render-not-running.js was not run: it needs a live board on 17421.

### After the PR opened (CI): resolved by hand, re-reviewed 1 round
CI suite node linux 1/3 was red: server.test.js "the board renderers hold the pack grammar" runs every card through
test-support/fleet.js's strict proxy, which throws on a field /api/status does not emit, and stateCopyOf read
reportsOff blind on cards that never carry it. The focused pre-PR did not choose server.test.js for a web/index.html
change (it names the file 424 times, 0 chosen), which is why it was first seen on CI.
- [BLOCKER] web/index.html stateCopyOf - blind read of reportsOff --> FIXED ('reportsOff' in a first, as
  stateReadAttrs already did). That test fails without the guard and passes with it, run here.
- The branch's own source pin followed the guarded line.
- Re-review (Opus, the two fix commits): [WARNING] engine/cardlabel.js labelOf, the engine twin, read it blind too
  --> FIXED (same guard). [NIT] the pin checks wording; cardlabel-5959 already runs stateCopyOf on the cases: left.
  [NIT] two comments on one line --> FIXED (merged).
- After the fixes: 153 tests across the cardlabel and reportsoff files and the pack grammar test pass.

