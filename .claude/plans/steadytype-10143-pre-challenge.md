---
pre_challenge: true
method: challenge-loop
branch: steadytype-10143
diff_hash: 0f31fb37178ff402e29f5b94b746c55af51f8d2d6febd042bd1fdca57c21f099
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T23:10:31Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes (iteration 3 found no new BLOCKER, WARNING or CONVENTION)
**Total findings:** 3 actionable (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs), plus 9 NITs
**Fixed:** 3 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: 6.0 passed on the first head (486 node tests, the gates). The UI test target compiled (xcodebuild
build-for-testing, simulator platform, no simulator booted) on every head. The final gate (6j) passed on 21607734f8:
TEST BUILD SUCCEEDED, validation PASSED hash 0f31fb37178f, subdir audit clean. One intermediate run was refused because a
commit landed while it ran, and was re-run on the committed head. The UI tests themselves run only in CI; this Mac runs
no simulator.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] ios/KosmosUITests/ComposerSendUITests.swift:30-47 — typing one key at a time can hide a real race in the room's box (it does work on every key), so the original "Rom one / Room twoo" might be the product --> FIXED (cb10a79423): typing speed split to its own card kosmos#10145 with the evidence and a check that separates the app from XCTest; the helper's comment and the plan say this test checks Return, not speed
- [WARNING] ios/KosmosUITests/ComposerSendUITests.swift:42 — the failure message named a cause ("the box dropped or doubled a key") the timeout cannot know --> FIXED (cb10a79423): it now says what was expected and what the box reads
- [NIT] :43-46 — unused @discardableResult return value --> fixed in cb10a79423 (returns Void)
- [NIT] :58,62,89,92 — callers pass the box's prior text by hand
- [NIT] :39 — per-key waits make the tests slower

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (a code line written by cb10a79423; fixed as code)
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] ios/KosmosUITests/ComposerSendUITests.swift:37 — the exact `value ==` comparison after every key can fail falsely if the box reports Return's newline (or trailing whitespace) differently --> FIXED (21607734f8): each comparison leaves out trailing whitespace; a missing or doubled newline still fails on the next key, whose comparison includes it
- [NIT] :32 — `after:` repeats the caller's text --> the helper's comment now says why (an empty box can read its placeholder)
- [NIT] :61,91 — the contains() assertions are implied by the last wait
- [NIT] plan — "(review iteration 1)" process residue --> removed in 21607734f8

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (the typing-speed WARNING; #10145 confirmed open with the evidence; the PR body will say this test no longer covers typing at speed)
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ComposerSendUITests.swift:30-47 | BRANCH | steady typing can hide a real race | FIXED | cb10a79423, split to #10145 |
| 2 | 1 | WARNING | ComposerSendUITests.swift:42 | BRANCH | failure message names a cause it cannot know | FIXED | cb10a79423 |
| 3 | 2 | WARNING | ComposerSendUITests.swift:37 | SELF | exact comparison may fail on Return's newline | FIXED | 21607734f8 |

### NITs (non-blocking, across all iterations)
- [NIT] callers pass the prior text by hand (iterations 1 and 2; the comment now says why)
- [NIT] per-key waits slow the tests (iteration 1)
- [NIT] contains() assertions after typing are now implied (iteration 2)
- [NIT] :45 XCTFail reports at the helper, not the call site; the message tells the two calls apart (iteration 3)
- [NIT] :32-33 "the next key's comparison includes it" holds only when a non-whitespace key follows; no caller ends in whitespace (iteration 3)
- [NIT] :46 `return` after XCTFail is redundant with continueAfterFailure = false (iteration 3)

### Strengths (across all iterations)
- The same XCTNSPredicateExpectation/XCTWaiter pattern as ConnUITests, LongPressKeyboardUITests and EarlierDeleteShiftUITests (iterations 1, 3)
- A dropped key, a doubled key, a doubled or missing Return, and a Return that sends instead all still fail (iteration 3)
- Expected text comes from the caller, never from the box, so a placeholder cannot pollute it (iterations 2, 3)
- The plan names its weakest premise and splits the speed question rather than burying it (iterations 1, 3)
