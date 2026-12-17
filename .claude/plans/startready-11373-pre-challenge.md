---
pre_challenge: true
method: challenge-loop
branch: startready-11373
diff_hash: 4d2fb4e99d9c91dc0148ee2737ba73a976a36339d3a1493df8fcbb7053c71bd3
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T13:07:04Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 6 (0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs)
**Fixed:** 3 (1 WARNING, 2 NITs) | **Deferred:** 0 | **Asked (awaiting user):** 0

Base: origin/main 0dc0f3e997. Reviewed head af335f578e. Validation: pre-pr PASSED (591 test files and the gates),
validation-log hash 4d2fb4e99d9c, run 07:06 CST. Browser checks run by hand on the final page:
render-start-agent-3410.js all good (Parts 10 and 11 PASS); before the loop, the 8 other browser checks naming
this code passed (render-autohello-2686, render-restart-line-7411 on a sandboxed board, render-handoff-restart-3492,
render-restart-kloader-2831, render-autohello-switch-2716, render-agent-pill-3958, render-signin-visible-3892,
render-dm-chatfirst-718), and web.pill-remembered-3958 plus web.avatar-4038 unit tests 14 of 14.

Controls (before the loop, at 9e1b8216c5 plus the check's one-step press): the unchanged main page fails Part 10
and passes Part 11; a fix that always seeds the gap passes Part 10 and fails Part 11.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (ITER_COMMITS was empty)
- [WARNING] web/index.html:60871 - the before-look is itself a cached snapshot, so the exposure window is the snapshot's age (SESSION_CACHE_MS), not a few ms as the plan said --> FIXED (af335f578e): the plan's weakest premise and the wait's comment now state the window
- [NIT] web/index.html:78247 - agentReadyNow used an unbounded fetch ahead of the POST; the page has statusFetchWithin (#4562) --> FIXED (af335f578e), a timeout returns null and keeps the old rule
- [NIT] web/index.html:78204 - the older paragraph still claimed the faster-than-one-poll fallback for every caller --> FIXED (af335f578e), it now points at seenUnready for Start

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (the bounded read; reviewer notes a hung read returns null and keeps the old rule)
- [NIT] web/index.html:78213 - one rewrapped comment line runs long and its parenthetical interrupts the sentence
- [NIT] web/index.html:60866 - the bounded before-look can delay the POST up to STATUS_POLL_TIMEOUT_MS on a slow board (reviewer: no change needed)
- [NIT] .claude/plans/startready-11373.md:35 - the two controls are recorded in the plan, not repeatable from the check file alone
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:60871 | BRANCH | before-look window is the snapshot's age, not a few ms | FIXED | af335f578e |
| 2 | 1 | NIT | web/index.html:78247 | BRANCH | unbounded status fetch ahead of the POST | FIXED | af335f578e |
| 3 | 1 | NIT | web/index.html:78204 | BRANCH | older paragraph's scope | FIXED | af335f578e |

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html:78213 - long rewrapped comment line (iteration 2)
- [NIT] web/index.html:60866 - bounded before-look may delay the POST on a slow board (iteration 2)
- [NIT] .claude/plans/startready-11373.md:35 - controls recorded in the plan only (iteration 2)

### Strengths (across all iterations)
- The seed defaults to false and only Start passes it; autoHelloAfterRestart is unchanged (iterations 1 and 2)
- A null or ready before-look keeps the old rule, so a stale ready card still gets no hello (iterations 1 and 2)
- Parts 10 and 11 guard both directions, and the hello counter counts only POSTs (iterations 1 and 2)
