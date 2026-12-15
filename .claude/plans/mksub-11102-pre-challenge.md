---
pre_challenge: true
method: challenge-loop
branch: mksub-11102
diff_hash: 8ac5b05c2413771bc02c435ee8eb6d4471031b41e51af934926b5ff47cf2f5fe
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T01:04:32Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 11 (0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 10 NITs) plus 1 failed validation test
**Fixed:** 3 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:72857: a fixed "some" is untrue with the workflow filter on (every team shown is planned) and for a catalogue with no workflow team --> FIXED (marketSubline picks some, all or none from the teams shown, 4c7887cd8c)
- [NIT] plan:6: a What's New line not in the repo --> FIXED (plan reworded)
- [NIT] test:3: a catalogue count that goes stale --> FIXED (removed)
- [NIT] test:13: a source count cannot tell the two copies apart --> FIXED (the test now runs the function; a browser check reads the painted line)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] web/index.html:72864: a modules-only Discover reads "Ready-made teams of agents." (pre-existing wording state)
- [NIT] web/index.html:72830: modules left out of the count on purpose, uncommented
- [NIT] test:15: the extraction regex ends at the first column-0 brace (fails loudly)
**Converged** on findings. Validation then failed one test: the new root test did not require test-support/tmpscope first (#9104) --> FIXED (016e99b671); that line needed a round.

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs (whole branch)
**Self-generated:** 0 of the above
- [NIT] web/index.html:72832: modules-only and workflow-module states read the plain line (wording only)
- [NIT] web/index.html:17984: the static copy says "some" before the first paint (replaced synchronously)
- [NIT] test:23: the wiring assertion matches an exact source line (the browser check covers the wiring)
- [NIT] test:13: extraction regex (fails loudly)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:72857 | BRANCH | fixed "some" untrue in two states | FIXED | 4c7887cd8c |
| 2 | 2 | BLOCKER | initial-validation | BRANCH | test-support.tmpscope-first-9104 failed on the new test | FIXED | 016e99b671 |

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html: modules-only Discover reads the plain line (iterations 2, 3)
- [NIT] web/index.html: modules not counted, by design (iteration 2)
- [NIT] web/index.html:17984: static copy before first paint (iteration 3)
- [NIT] test: exact-line wiring assertion and extraction regex (iterations 2, 3)

### Strengths (across all iterations)
- Both places that write the subtitle were changed together, and no "each" wording remains anywhere in the repo (iteration 1)
- The line reads the same field the filter and the "Workflow included" tag read, on the same filtered list Discover paints (iteration 3)
- Both browser assertions can fail on the fixture; a fixed string fails the filter arm in both engines (measured) (iterations 2, 3)

### Validation
validation-log PASSED, hash 8ac5b05c2413: 4,774 tests, 4,768 pass, 0 fail; subdir audit rc 0.
