---
pre_challenge: true
method: challenge-loop
branch: addwait-11802
diff_hash: 85238c445c55f6dcd0d9b18aa7bd9734194c1a83f647e9a1caec5381e77ef49f
validation: passed (Mortals, 40603 tests, 0 failed)
subdir_audit: passed
timestamp: 2026-12-24T00:32:55Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 11 (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 8 NITs)
**Fixed:** 2 WARNINGs plus 5 NITs | **Deferred:** 1 WARNING | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-plus-bought-4756.js:385 - paid-by-visible could pass on main by the page's own 10 s tick (the switch stayed on, AUTO_LAST 0) --> FIXED (19a392c32a: AUTO_LAST pinned to now, dispatch synchronous with the switch off on both sides; re-measured on main: the assertion fails)
- [NIT] web/index.html:69073 - PLUS_SI_NONE_SINCE comment named focus only --> FIXED (19a392c32a)
- [NIT] web/index.html:69300 - "fast for the first minutes" missed the after-press pace --> FIXED (19a392c32a)
- [NIT] web/index.html:69083 - "within seconds, whether or not the return is seen" overstated --> FIXED (19a392c32a)
- [NIT] web/index.html:68505 - the typeof guard on PLUS_SI_BUY_AT is redundant --> kept: it matches the guarded names beside it and protects a harness that lifts the function

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:69318 - PLUS_SI_BUY_AT outlived the add panel when a list with free addresses replaced it --> FIXED (4e2e8382ce: cleared beside PLUS_SI_NONE_SINCE)
- [WARNING] docs/browser-checks/render-plus-bought-4756.js:401 - the two CONTROL waits are a fixed 700 ms --> DEFERRED: the scenario's mock answers at once (no delay), and the same counter proves a read counted within the positive arm's wait; a slower mock would be a different scenario
- [NIT] web/index.html:69314 - visibilitychange and focus both fire; safe through PLUS_SI_AUTO_BUSY --> no change (reviewer confirmed the guard)
- [NIT] web/index.html:69318 - listener attached at script evaluation --> no change (same pattern as the code beside it)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] web/index.html:69083 - "10 s of a read that finds it" should be "of the payment" --> FIXED (91bce27edc)
- [NIT] docs/browser-checks/render-plus-bought-4756.js:63 - "a web view can send only that" claims more than measured --> FIXED (91bce27edc, "may send this and no focus")
- [NIT] web/index.html:69318 - a middle-click arms no fast pace --> no change (the app shell has no middle-click; focus and visibility still apply)
- [NIT] web/index.html:68505 - redundant typeof guard (again) --> kept, as iteration 1
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | docs/browser-checks/render-plus-bought-4756.js:385 | BRANCH | paid-by-visible timing-dependent on main | FIXED | 19a392c32a |
| 2 | 2 | WARNING | web/index.html:69318 | BRANCH | press outlived a list with free addresses | FIXED | 4e2e8382ce |
| 3 | 2 | WARNING | docs/browser-checks/render-plus-bought-4756.js:401 | BRANCH | fixed 700 ms CONTROL waits | DEFERRED | mock answers at once |

### Checks
- render-plus-bought-4756, headless: 231 PASS, 0 FAIL at 4e2e8382ce (the last commit, 91bce27edc, changes comments and the plan only).
- Mutation: the same check with main's web/index.html fails exactly the four new assertions; both CONTROLs pass.
- Full validation on Mortals at 91bce27edc: 40603 tests, 0 failed (hash 85238c445c55).

### NITs (non-blocking, across all iterations)
- Redundant typeof guard on PLUS_SI_BUY_AT in the sign-out reset, kept for harness safety (iterations 1, 3)
- Double call on return (visibilitychange then focus) is safe by PLUS_SI_AUTO_BUSY, untested (iteration 2)
- Middle-click arms no fast pace (iteration 3)

### Strengths (across all iterations)
- paid-after-press isolates PLUS_SI_BUY_AT: each tick undoes the click's own re-arm of the 2-minute window, and both CONTROLs can fail (iterations 1, 2, 3)
- The pace change is additive; focus, the 20-minute cap, the busy guard and the visibility check are untouched (iteration 2)
- Sign-out and a free list both clear the press, so it cannot leak into a later sign-in (iteration 3)
