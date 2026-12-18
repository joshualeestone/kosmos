---
pre_challenge: true
method: challenge-loop
branch: xpostharden-11481
diff_hash: 39432c8e2878b87aa35384f0ec40f16bef4941ceb919f96e384c04d7e0e93b11
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T21:06:50Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's 8-round cap for review loops (Splinter's usage rule, 2026-10-22: past 8 only with a BLOCKER). Iteration 8 raised one WARNING and no BLOCKER; it is deferred with reasons below and on kosmos#11481.
**Total findings:** 9 actionable (0 BLOCKERs, 9 WARNINGs, 0 CONVENTIONs), plus NITs
**Fixed:** 8 | **Deferred:** 1 | **Asked (awaiting user):** 0

Validation: tools/pre-pr.sh at c06fd15d08 (rebased onto origin/main 85d2453ad8 after #11482 merged), validation-log PASSED, stack typescript, hash 39432c8e2878.

Reviewer models alternated between opus and sonnet across the eight iterations. Which iteration ran on which model was not written down at the time, so it is not stated per iteration below.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
- [WARNING] tools.x-post-11479.test.js:356 - "a 404 resets the count" was not tested in a way that could fail (4 blips stay under the limit even with no reset) --> FIXED (f40eee8689): the sequence now crosses the limit unless the 404 resets it

#### Iteration 2
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] tools/x-post.js:194 - the 429/500/504 wait covered only about 10 s of polls --> FIXED (93f7211104): a doubling backoff between erroring polls, capped at 30 s

#### Iteration 3
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] tools/x-post.js:200 - the backoff comment gave the wrong wait times --> FIXED (049552b475)
- [WARNING] tools/x-post.js:205 - errored answers that may have taken the code were not named in the final message --> FIXED (049552b475): 500/504 answers are counted with failed requests in the final message (and the backoff exponent corrected)

#### Iteration 4
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] tools/x-post.js:196 - a 429 was counted as possibly having taken the code --> FIXED (a1969d4fdb): only 500 and 504 count

#### Iteration 5
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] tools.x-post-11479.test.js:424 - the 429 arm could pass with a poll loop that never ran --> FIXED (b6049702d4): the test asserts the fake fetch answered the 429; the error wording says 'with no normal answer between'

#### Iteration 6
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] tools/x-post.js:198 - the "too many in a row" error did not say the code may already be spent --> FIXED (3143fe83aa): when a 500/504 was among them, it says the link may have been used

#### Iteration 7
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] tools/x-post.js:195 - after a 500/504 that took the code, the person waited 30 minutes with no message --> FIXED (c06fd15d08): at the first 500/504 it says to start again if no code arrives in a minute or two; header updated

#### Iteration 8
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs
- [WARNING] tools/x-post.js:199 - "a 429 is refused before the callback takes anything" is a premise --> DEFERRED: the callback core never answers 429 itself, so a 429 can only come from the platform in front of the function, which answers before the function runs. A rate limiter added inside the callback after the take would change this (kosmos#11481 comment 7850981535).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools.x-post-11479.test.js:356 | BRANCH | 404 reset not testable | FIXED | f40eee8689 |
| 2 | 2 | WARNING | tools/x-post.js:194 | BRANCH | blip wait about 10 s | FIXED | 93f7211104 |
| 3 | 3 | WARNING | tools/x-post.js:200 | SELF | backoff comment numbers | FIXED | 049552b475 |
| 4 | 3 | WARNING | tools/x-post.js:205 | BRANCH | errored take not named | FIXED | 049552b475 |
| 5 | 4 | WARNING | tools/x-post.js:196 | SELF | 429 counted as a take | FIXED | a1969d4fdb |
| 6 | 5 | WARNING | tools.x-post-11479.test.js:424 | SELF | 429 arm could not fail | FIXED | b6049702d4 |
| 7 | 6 | WARNING | tools/x-post.js:198 | SELF | message omitted a spent code | FIXED | 3143fe83aa |
| 8 | 7 | WARNING | tools/x-post.js:195 | SELF | silent 30-minute wait | FIXED | c06fd15d08 |
| 9 | 8 | WARNING | tools/x-post.js:199 | SELF | 429 premise | DEFERRED | reasons above |

### NITs (non-blocking, across all iterations)
- [NIT] the "N times in a row" wording when the run mixes 429, 500 and 504
- [NIT] a whitespace-only or bare-@ expected name falls back to the default account
- [NIT] a value quoted with a trailing space after the closing quote keeps its quotes
- [NIT] an empty lock older than 5 s is called stale on age alone; a future mtime keeps it held (the safe direction)
- [NIT] the backoff sleep can run up to 30 s past the 30-minute end

### Strengths (across all iterations)
- The wait never posts or saves anything on an ambiguous answer; every refusal names what to do next
- Tests drive the real poll loop with a fake fetch, and each new rule has a test that fails without it
