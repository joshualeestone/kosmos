---
pre_challenge: true
method: challenge-loop
branch: plaindate-10787
diff_hash: 6453f975f8f433a107819c1a206a761001aad89567f1fecb50e574583ad219cd
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T07:14:47Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes. Round 6 (Sonnet) found no BLOCKER, WARNING or CONVENTION, after rounds 1 to 5 alternated Opus and Sonnet.
**Total findings:** 0 BLOCKERs, 9 WARNINGs, 1 CONVENTION, 22 NITs
**Fixed:** 9 WARNINGs, 1 CONVENTION, 18 NITs | **Deferred:** 4 NITs | **Asked (awaiting user):** 0

**Validation (focused, as Splinter asked on 11-30; CI runs the whole suite):**
- Every secretmask and backup test (30 files): 869 tests, 869 pass, 0 fail, on the final content.
- Meta tests (tmpscope-first-9104, all-node-tests-considered-1934, fixture-discipline, skip-on-win32, one-derivation): 34 tests, 34 pass.
- Mutants, each restored by cp and checked with cmp, each failing at least one new test: no mark-shape limit, no one-acronym-one-unit limit, any letters as a unit, no date merge, no full-date condition, a date taken as the commit id, and in the equal case: two units, a site id, a commit id, extra digits, a timestamp as the date.
- No subdir CLAUDE.md is in the diff.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/secretmask.js:1380 : equal marks let two random 12-letter mixed-case chunks pass (138 of 3000) --> FIXED (bc770af74d): equal marks only for acronym and unit shapes
- [WARNING] engine/secretmask.js:1339 : the dash-date merge is a second loosening (4 digits given back), untested --> FIXED (bc770af74d): digit-cap and heavy-mark tests with a control; plan states it
- [WARNING] engine/secretmask-plaindate-10787.test.js:31 : the month-13 case cannot detect a broken month check --> FIXED (bc770af74d): removed
- [WARNING] engine/secretmask-plaindate-10787.test.js:36 : no key case reaches the new code --> FIXED (bc770af74d): seeded random pairs and fixed near cases
- [CONVENTION] engine/secretmask.js:1314 : doc line 176 characters --> FIXED (bc770af74d): rewrapped
- [NIT] test:21 : control named "old rule" but runs the non-plain rule --> FIXED (bc770af74d): renamed
- [NIT] engine/secretmask.js:1380 : marks <= 2 redundant --> FIXED (bc770af74d): removed
- [NIT] engine/secretmask.js:1368 : only the first date decides --> FIXED (bc770af74d): plan Known limits
- [NIT] engine/secretmask.js:1339 : impossible dates accepted --> FIXED (bc770af74d): plan Known limits

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 2 of the above (plan and unit-shape lines written in iteration 1)
- [WARNING] engine/secretmask.js:1370 : any lowercase letters after a number counted as a unit; two acronyms passed every time --> FIXED (18501b08cf): one acronym and one unit from a fixed list
- [WARNING] .claude/plans/plaindate-10787.md:27 : weakest premise understated, wrong alphabets --> FIXED (18501b08cf): remeasured per alphabet, counting only flagged runs
- [NIT] comments say "lowercase unit" --> FIXED (18501b08cf)
- [NIT] engine/secretmask.js:1341 : a merged date was taken as the commit id --> FIXED (18501b08cf): !isDate(seg) plus a test
- [NIT] plan: timestamp not merged --> FIXED (18501b08cf): Known limits
- [NIT] test:61 : key cases are smoke only --> FIXED (18501b08cf): renamed smoke; near cases added
- [NIT] secretmask-10787.test.js attack comment --> FIXED (18501b08cf)
- [NIT] seeded caps5 sample included runs never flagged --> FIXED (18501b08cf): count only flagged runs, require at least 100

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (prose claim in the plan; deleted, not rewritten)
- [WARNING] .claude/plans/plaindate-10787.md:42 : "only in that exact layout" false --> FIXED (d1bd92cf8c): claim deleted; any-order cases pinned by tests
- [NIT] plan: unit count wrong --> FIXED (d1bd92cf8c): count dropped
- [NIT] plan: seed not named --> FIXED (d1bd92cf8c)
- [NIT] test: no slash-bounded date case; second-date claim untested --> FIXED (d1bd92cf8c): slash case added; unguarded claim deleted
- [NIT] engine/secretmask.js:1340 : 4-piece floor tightening --> FIXED (d1bd92cf8c): Known limits
- [NIT] engine/secretmask.js:1314 : broken doc line --> FIXED (d1bd92cf8c)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 of the above (the plan's bit bound)
- [WARNING] .claude/plans/plaindate-10787.md:42 : the equal case still took the site id, commit id, timestamp and extra digits --> FIXED (5f06081eb9): code tightened (exact YYYYMMDD, no site id, no commit id, no digit but the unit's); five runs pinned as refused
- [NIT] engine/secretmask.js:1326 : doc Residual did not name this change --> FIXED (5f06081eb9)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the two-unit test case)
- [WARNING] test:47 : two-unit case refused by the heavy-mark rule, so units <= 1 was unpinned --> FIXED (6c6e23bc1a): short units case; mutant now fails
- [NIT] engine/secretmask.js:1351 : date-shaped 8-digit commit id now a date --> FIXED (6c6e23bc1a): Known limits
- [NIT] engine/secretmask.js:1325 : residual said YYYY-MM-DD, code takes any 8-digit first date --> FIXED (6c6e23bc1a)
- [NIT] dash-date merge is most of the loosening in practice --> DEFERRED: already stated as the second loosening in the plan
- [NIT] test LCG loses precision past 2^53 --> DEFERRED: measured sound at this seed (1000 distinct runs per shape)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** : no new actionable findings. The reviewer reproduced the plan's measurement table at seed 777.
- [NIT] engine/secretmask.js:1348 : long counter declaration line --> DEFERRED: matches the existing single-line style
- [NIT] plan: 4-piece floor note could say it is harmless --> DEFERRED: a claim no test guards

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/secretmask.js:1380 | BRANCH | random mixed-case marks pass | FIXED | bc770af74d |
| 2 | 1 | WARNING | engine/secretmask.js:1339 | BRANCH | date merge untested loosening | FIXED | bc770af74d |
| 3 | 1 | WARNING | test:31 | BRANCH | month-13 case vacuous | FIXED | bc770af74d |
| 4 | 1 | WARNING | test:36 | BRANCH | key cases miss new code | FIXED | bc770af74d |
| 5 | 1 | CONVENTION | engine/secretmask.js:1314 | BRANCH | long doc line | FIXED | bc770af74d |
| 6 | 2 | WARNING | engine/secretmask.js:1370 | SELF | unit not a unit; two acronyms | FIXED | 18501b08cf |
| 7 | 2 | WARNING | plan:27 | SELF | premise understated | FIXED | 18501b08cf |
| 8 | 3 | WARNING | plan:42 | SELF | exact-layout claim false | FIXED | d1bd92cf8c |
| 9 | 4 | WARNING | plan:42 | SELF | equal case takes free allowances | FIXED | 5f06081eb9 |
| 10 | 5 | WARNING | test:47 | SELF | units limit unpinned | FIXED | 6c6e23bc1a |

### NITs (non-blocking, across all iterations)
- Fixed: 18 (see the per-iteration lists).
- Deferred: dash-date merge is most of the loosening (iteration 5), LCG precision (iteration 5), long declaration line (iteration 6), 4-piece floor wording (iteration 6).

### Strengths (across all iterations)
- Regex boundaries correct: no merge inside a longer number, before T, or for month 13 (iteration 1).
- Every mark branch is counted exactly once; marks can equal words only at 2 and 2 (iteration 3).
- Non-plain callers cannot change: plainShape runs only under plain (iterations 4, 5, 6).
- Seeded tests count only flagged runs and require at least 100, so they cannot pass empty (iterations 3, 6).
