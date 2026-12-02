---
pre_challenge: true
method: challenge-loop
branch: railkeep-9608
diff_hash: 1c15e7bf9bec8c51f88fc173b8ed1c7ad000660df58c7bb8ade6b4bff7fa671f
validation: focused
subdir_audit: passed
timestamp: 2026-12-01T22:47:33Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes: round 2 found no BLOCKER and no WARNING; its nits are fixed or accepted below.
**Total findings:** 3 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 8 NITs (round 1: 3/3/3; round 2: 0/0/5)

Validation is focused (Splinter 11-30), on head 4c703c76c2 rebased onto main 62afbc0d24, at normal priority: the 11
browser checks this branch changes or adds all green on 39cdc1650c (the head before a unit-test-only commit); yarn
test:pre-pr 4256 tests, 0 failed. Before that, every browser check that uses a width of 640 px or less (83 files) was
run: 67 green, 3 red from this change (fixed, then green), 13 red on the base c3d8c8d297 as well (not this branch's).
Red controls: the new check and plus-bar P9 go red with the phone and rail queries put back to their width-only forms.

### Per-Iteration Breakdown

#### Iteration 1
- [BLOCKER] render-dm-chatfirst-718.js - compared against the old phone query; phone pages without touch --> FIXED (70b85769b5)
- [BLOCKER] render-agent-rail-9499.js - R6's 500 px control was a mouse window, which now keeps the rail --> FIXED (touch for R6, new R8 for the mouse)
- [BLOCKER] render-agent-nav.js - the 420 px narrow arm assumed the phone layout --> FIXED (a touch page for the phone; the mouse page asserts the rail)
- [WARNING] render-detail-header-1841.js - part 5's phone Talk header at 412 px with a mouse --> FIXED (its own touch page)
- [WARNING] the 33-check set was incomplete (files with any hasTouch were skipped) --> FIXED (all 83 checks at 640 px or less were run)
- [WARNING] render-railkeep-9608.js - the README row claimed markers it did not assert --> FIXED (the phone Talk header asserted both ways; the row says what is asserted)
- [NIT] stale comments; the dead width escape; the unit test pins the exact below-40rem arms --> FIXED

#### Iteration 2
No BLOCKER, no WARNING.
- [NIT] the new agent-rail arm reused R7 --> FIXED (R8)
- [NIT] plus-bar P9 asserted only a negative --> FIXED (the desktop header keeps a way around)
- [NIT] profile-field-widths' touch arm did not assert the pointer flipped --> FIXED
- [NIT] two stale comments --> FIXED
- [NIT] no measured floor below about 320 px with a mouse --> ACCEPTED (plan: a contentMinSize or rail floor if ever reported)

### Strengths
- [STRENGTH] One phone query in eight places, pinned equal by a unit test, with the rail query its exact complement below 40rem.
- [STRENGTH] The primary pointer, not any-pointer, so a touch laptop driven by a mouse is a desktop.
- [STRENGTH] Every red check was traced against the base before being called this branch's or not.

- After the PR opened, CI's browser-check surface map refused the new check's 'drail' token (no functional
  occurrence); replaced by drail-open and d-rail-fold (tools/test-browser-check-surface-map.sh passes).

### Disclosures
- Part 1 (#9632) writes its title shrink query as the complement of the width-only phone query; whichever of the two
  merges second must add the below-40rem mouse arm to it.
- A 375 px window with a mouse keeps the rail, and the direct conversation's toggle may wrap under its search there.

### Rebase onto d2376a1a26 (12-02)
- Rebased after #9635 merged. One conflict, in web/index.html, resolved by keeping both sides: #9635's inset hairline and its comment without "navy", and this branch's phone query (narrow AND touch).
- Local run on head c8e6fbf8b7: 606 files reading the moved files, 7430 pass, 0 fail; 16 browser checks (this branch's 12 plus #9635's 6) rc=0, none skipped; test:pre-pr 4352 tests, 0 fail.
