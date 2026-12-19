---
pre_challenge: true
method: challenge-loop
branch: keptnewer-11563
diff_hash: ed2e7915027c59560c37541f3c309ddf29bc0c96e7b1ade76f36793e278d1ee1
validation: passed (targeted, not the full suite: limittask-5805, limitmsg-5805, latemark-8016, heldnote-7936, workcap-7406, messages, messages.typingbroke-4926, 344/344; full kosmos suites run only through the queue and in CI)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-19T23:57:40Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 15 (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 12 NITs)
**Fixed:** 3 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/messages.js:232 - laterRoom (the room #6065 leaves for text added to a kept line later) did not measure the new count clause; safe today only because a longer note sets the room --> FIXED (a4b0f46aff): measured at MAX_KEPT - 1, comment names it, latemark-8016 test added
- [NIT] engine/limitqueue.js:225 - entries typed or dropped this run whose removal failed (`done`) were counted --> taken (a4b0f46aff)
- [NIT] engine/limitqueue.js:183 - built notices counted: say so --> decided and stated: counted, it is news about the task
- [NIT] test - nothing pins a run capped at PER_RUN --> test added (a4b0f46aff)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the iteration 1 test)
- [WARNING] engine/latemark-8016.test.js:190 - the room test cannot go red on today's text --> FIXED (d4ee04e3e4): laterRoom exported and compared directly; retitled and commented to say it guards the next change. Both arms measured with the clause 80 characters longer: green when laterRoom measures it, red when it does not
- [NIT] withNewer comment run-on --> rewrapped (d4ee04e3e4)
- [NIT] a claimed entry is counted, comment mentions only `done` --> comment says so (d4ee04e3e4)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the `done` filter from iteration 1)
- [WARNING] engine/limitqueue.js:228 - the `done` exclusion and the project match were unpinned --> FIXED (9749fd1843): withNewer takes the gone set (default the run's own); cases for both, each with a control; each mutation alone 1 red, restore checked by hash
- [NIT] "follow it" promises lines that may never come --> reworded (9749fd1843): "N newer lines on this task are kept behind it"
- [NIT] a built notice called a message --> "line" (9749fd1843)
- [NIT] plan mutation count stale --> re-measured: bypass 2 red

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/messages.js:232 | BRANCH | reserved room ignored the count clause | FIXED | a4b0f46aff |
| 2 | 2 | WARNING | engine/latemark-8016.test.js:190 | SELF | room test could not go red today | FIXED | d4ee04e3e4 |
| 3 | 3 | WARNING | engine/limitqueue.js:228 | SELF | done exclusion and project match unpinned | FIXED | 9749fd1843 |

### NITs (non-blocking, across all iterations)
- [NIT] engine/limitqueue.js:226 - a claimed entry is counted though another path may type it first (iterations 2, 4; stated cost)
- [NIT] engine/limittask-5805.test.js - the fit test's margin is a fixed 5 characters, sound while the clause adds about 45 (iteration 4)

### Strengths (across all iterations)
- The count is read from the file just before each line is typed, so it counts down in one sweep and stays true across a capped run (iterations 1-4)
- The fit check mirrors asTyped: the clause never makes a line too long to type (iterations 1-4)
- Records and delivery bookkeeping still get the original entry, so no stale count is stored (iterations 3, 4)
- Every condition of the count has a test that goes red without it (iterations 3, 4)
