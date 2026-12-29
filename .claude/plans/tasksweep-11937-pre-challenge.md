---
pre_challenge: true
method: challenge-loop
branch: tasksweep-11937
diff_hash: bc20bce855bb4ad486680fd37e0450baa98234c169c0a6786a451e23a8e2854c
validation: passed
subdir_audit: passed
timestamp: 2026-12-29T01:26:29Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the cap)
**Converged:** Yes, at round 8 (0 above NIT)
**Total findings:** 1 BLOCKER, 9 WARNINGs, 0 CONVENTIONs, NITs as listed
**Fixed:** 10 | **Deferred:** 0 | **Asked (awaiting user):** 0

Final validation ran on head 12e902ddbb: 1558 tests, 1544 pass, 0 fail, hash 77208074df30. The first final validation, on 003bf8e927, failed 1 test: the #3628 guard (every process call in a cli.* test checks its exit code is a number), which flagged the new test's calls; fixed in 12e902ddbb (test harness only), then validated again.

Rebased 12-28 19:0x onto main 0a919caf0e (after #11946, #11959, #11961). Two commits after review, both in the require.main block #11946 changed: the sweep verb now uses the shared EPIPE handler (its own was a duplicate), and that handler also treats ENOTCONN as a reader leaving early (the first validation after the rebase failed #11946's early-reader test once; reproduced 1 in 24 parallel runs on main, 0 in 48 with the change). Validation on c5bfdab214: PASSED, hash bc20bce855bb.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] install/kosmos: Mac --since shape check looser than Windows (2026-12-28T17Z passed) --> FIXED (5136e37502): the same pattern on both CLIs
- [WARNING] install/kosmos: an empty --since "" was ignored on the Mac --> FIXED (5136e37502): seen apart from its value
- [NIT] impossible calendar days rolled over (2026-02-30) --> FIXED (5136e37502): refused
- [NIT] --ids lost the "board sent fewer rows" signal --> FIXED (5136e37502): warning on stderr

#### Iteration 2
**Reviewer model:** sonnet
- [BLOCKER] engine/tasklist.js sweep verb: process.exit cut a piped --json at 64 KB with exit 0 --> FIXED (e12dd95c8c): process.exitCode
- [WARNING] install/kosmos: Mac refusals on stdout in sweep mode --> FIXED (e12dd95c8c): fd swap, sweep output on fd 3

#### Iteration 3
**Reviewer model:** opus
- [WARNING] engine/tasklist.js: EPIPE crash when the reader stops early --> FIXED (89b23596d4)
- [NIT] --state every done cap missing --> FIXED (89b23596d4)

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] engine/tasklist.js: --ids dropped the "your token reads only your own" note --> FIXED (734d206ec1)

#### Iteration 5
**Reviewer model:** opus
- [WARNING] no test that --mine and --every-project reach the older-board checks --> FIXED (71a7d73478)
- [NIT] done-cap warning counted before the cap --> FIXED (71a7d73478), counted before --since too

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] no test that a project's --ids forms reach the older-board checks --> FIXED (885d73e6f1)
- [WARNING] no test that one-project --mine/--stale print bare numbers --> FIXED (885d73e6f1)

#### Iteration 7
**Reviewer model:** opus
- [WARNING] --since untested on a project's own forms --> FIXED (cd9c3e6aa2)
- [NIT] years 0000 to 0099 refused; a non-object row could crash --> FIXED (cd9c3e6aa2)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Converged**: no new actionable findings.
- [NIT] impossible hours, minutes and offsets take the engine's exit 1 path --> recorded in plan decision 8

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | install/kosmos | BRANCH | loose Mac --since check | FIXED | 5136e37502 |
| 2 | 1 | WARNING | install/kosmos | BRANCH | empty --since ignored | FIXED | 5136e37502 |
| 3 | 2 | BLOCKER | engine/tasklist.js | BRANCH | piped --json cut at 64 KB | FIXED | e12dd95c8c |
| 4 | 2 | WARNING | install/kosmos | BRANCH | refusals on stdout | FIXED | e12dd95c8c |
| 5 | 3 | WARNING | engine/tasklist.js | SELF | EPIPE crash after exitCode | FIXED | 89b23596d4 |
| 6 | 4 | WARNING | engine/tasklist.js | BRANCH | own-token note dropped | FIXED | 734d206ec1 |
| 7 | 5 | WARNING | test | BRANCH | --mine/--every-project untested | FIXED | 71a7d73478 |
| 8 | 6 | WARNING | test | BRANCH | project forms untested | FIXED | 885d73e6f1 |
| 9 | 6 | WARNING | test | BRANCH | bare numbers untested | FIXED | 885d73e6f1 |
| 10 | 7 | WARNING | test | BRANCH | project --since untested | FIXED | cd9c3e6aa2 |

### Outstanding questions
None.

### NITs (non-blocking, across all iterations)
- [NIT] impossible hours, minutes, offsets refused with exit 1 after the board read (iteration 8; plan decision 8)
- [NIT] --json passes webhook text as the board sent it, with addedVia (iterations 2, 3, 4; plan decision 9)

### Strengths (across all iterations)
- With the new words absent, every existing task list form takes exactly the old path on both CLIs (all rounds)
- Every sweep output passes the printed list's own older-board checks first (all rounds)
- Each fix has a control that turns its test red when the fix is removed (rounds 1 to 7)
