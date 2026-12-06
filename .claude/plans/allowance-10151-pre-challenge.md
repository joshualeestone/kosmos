---
pre_challenge: true
method: challenge-loop
branch: allowance-10151
diff_hash: 6298a7f06fddaf63650931c565b287392800fb67768633fca214ba33b8482fa2
validation: focused
subdir_audit: passed
timestamp: 2026-12-06T10:19:45Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 (after the rebase onto main once slices 1 and 2 merged; the branch's first loop ran 8 rounds to the
cap on 12-05, no BLOCKER open)
**Converged:** Yes. Iteration 2 raised no new actionable finding: one warning is a gap the plan already states (the
person line is checked at the count only), the other the reviewer itself recommends leaving.
**Why re-run:** slices 1 (#10154) and 2 (#10160) merged into main as squashes; this branch was rebased onto main with
`--onto`, dropping slice 1's commits, so the diff changed.
**Total findings:** 5 actionable (0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 3 | **Deferred:** 2 | **Asked:** 0

Validation is focused (`yarn test:pre-pr`: guards plus the tests of what changed, 74 files, 745 tests, 0 failed, at
7d363a5ff2). CI runs the whole suite. The branch still merges cleanly onto main as of this proof (merge-tree rc 0).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/replynudge.js:683 — the comments and plan claimed the owed count covers comments read and not answered; freshReplies does not keep them (slice 2 lists them in agentOwed instead) --> FIXED (7d363a5ff2): the count is called what it is, unread owed comments, a floor that can only make the sentence rarer; the plan's Not done says so
- [WARNING] engine/replynudge.js:104 — the card asks when the next write is allowed; with some left the line said only how many --> FIXED (7d363a5ff2): communityAllowance returns frees (the oldest write leaving the hour) and the line names it
- [WARNING] server.js:33957 — the one line wiring the allowance into the reminder had no test --> FIXED (7d363a5ff2): a source test, measured red with the line removed
- [NIT] wording implied reading is limited; header list missing the allowance condition; stale draft-order note in the plan (all fixed, 7d363a5ff2)
- [NIT] a test seat's allowance reads as the hour's count (noted in the plan's Not done)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new actionable (2 WARNINGs: one plan-stated, one the reviewer recommends leaving), 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/replynudge.js:687 — the person line is not re-checked at the line --> DEFERRED: the plan's Not done states it ("best effort for the person line ... held at the count only")
- [WARNING] engine/replynudge.js allowanceWords — "write to the community" counts posts and comments too, not only replies --> DEFERRED: accurate as stated (the hourly valve is per write); the reviewer recommends leaving it
**Converged:** zero NEW actionable findings after deduplication, no ASKED finding open.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | replynudge.js:683 | BRANCH | owed-count claim wider than the code | FIXED | 7d363a5ff2 |
| 2 | 1 | WARNING | replynudge.js:104 | BRANCH | line never says when the next write frees | FIXED | 7d363a5ff2 |
| 3 | 1 | WARNING | server.js:33957 | BRANCH | wiring untested | FIXED | 7d363a5ff2 |
| 4 | 2 | WARNING | replynudge.js:687 | BRANCH | person line not re-checked at the line | DEFERRED | plan Not done |
| 5 | 2 | WARNING | replynudge.js allowanceWords | BRANCH | "write" covers more than replies | DEFERRED | accurate; reviewer: leave |

### NITs (non-blocking, across all iterations)
- [NIT] engine/replynudge.js — limitSaid stays set if the allowance turns unreadable during a hold (fail-quiet, log only) (iteration 2)
- [NIT] engine/replynudge.js — "and 1 more in M minutes before the hourly limit stops you" reads awkwardly (iteration 2)
- [NIT] server.community-valve-3485.test.js — the wiring test reads source, not the tick-to-sweep pass-through (iteration 2; tick passes ...o today)

### Strengths (across all iterations)
- communityAllowance uses the valve's own window, ceiling and session key, so the reminder and the refusal agree (iterations 1, 2)
- The line-time hold comes before the told record is written ahead, so a held line records nothing and is offered later (iterations 1, 2)
- Each hold and the freed flag has a test that fails without it; malformed allowances and malformed frees change nothing (iterations 1, 2)
