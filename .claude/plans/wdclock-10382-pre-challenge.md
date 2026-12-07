---
pre_challenge: true
method: challenge-loop
branch: wdclock-10382
diff_hash: ae3e3c60b7bff50c2b598cce25f86fe46033d84eab546ee775de1ce466e028da
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T19:30:54Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 3 (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs), plus one peer review finding (Renet, 13:09 CST) taken between rounds
**Fixed:** 3 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/run-tests.sh:390 - seen rebuilt from one look, so an empty ps resets every count and a hang may never be stopped --> FIXED (f81fe7ca78: a ps that prints nothing keeps seen)
- [WARNING] tools/run-tests.sh:380 - the here-doc read loop writes a temp file in the shared TMPDIR every tick --> FIXED (f81fe7ca78: all bookkeeping in one awk, no temp file)
- [NIT] "etime still required, never sooner" is untested --> FIXED (the plan now says it is reasoned, and why an arm is costly)
- [NIT] the cost sentence understated the delay --> FIXED (comment and plan list every part)
- [NIT] the entry-format invariant was unwritten --> FIXED (comment)
- [NIT] plan worst case --> FIXED

#### Between rounds: peer review (Renet Tilley, built the #6668 watchdog)
- [WARNING] tools/run-tests.sh - the count keyed on pid@start restarts when a clock step moves the start time ps reports, so a hang is never stopped --> FIXED (3248c8b4ca: keyed on the pid; pid@start still keys the once-per-file stop; a stand-in ps whose start time moves every look still sees a hang stopped, and keyed on pid@start again it goes red)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools.run-tests-file-timeout-6668.test.js:207 - the liar arm's control proves the stand-in was asked, not that it was asked while the file lived --> DEFERRED: the stand-in is asked only in the watching branch, while node --test runs, which is the quick file's life. Under the old code any such look stops the file, so the arm fails for the right reason. The reviewer also judged it sound at the shipped numbers.
- [NIT] the drift control counts queries, not changed keys
- [NIT] the cost sentence is long
**Converged:** no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/run-tests.sh:390 | BRANCH | empty ps resets counts | FIXED | f81fe7ca78 |
| 2 | 1 | WARNING | tools/run-tests.sh:380 | BRANCH | here-doc temp file per tick | FIXED | f81fe7ca78 |
| 3 | peer | WARNING | tools/run-tests.sh | BRANCH | pid@start key restarts the count | FIXED | 3248c8b4ca |
| 4 | 2 | WARNING | tools.run-tests-file-timeout-6668.test.js:207 | BRANCH | liar control timing | DEFERRED | asked only while node runs |

### NITs (non-blocking)
- The drift control counts queries rather than changed keys (iteration 2).
- The cost sentence is long (iteration 2).

### Strengths
- The tick count is a true lower bound: it advances only on the path after a sleep, and the shim branch's continue skips it.
- The change is a conjunction with etime, so it can only stop a file later.
- Each new arm has a control and a mutation that turns it red.
