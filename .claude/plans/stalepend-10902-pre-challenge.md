---
pre_challenge: true
method: challenge-loop
branch: stalepend-10902
diff_hash: b2efa825e725098eb852f9d0d889da8d6eb90eb736ff23cdab7a758e841ce5f1
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T04:28:15Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap of Splinter's standing usage rule (10-22 and 10-26: at most 8 review rounds unless a BLOCKER is open). Round 8 raised no BLOCKER. Its two WARNINGs were fixed after it (commit 6a0d38a8be); those two small changes were not seen by a further blind round. Each has a test, and a hand mutation of each turned the suite red.
**Total findings:** 19 actionable (0 BLOCKERs, 18 WARNINGs, 1 CONVENTION), plus NITs below
**Fixed:** 15 | **Deferred:** 4 | **Asked (awaiting user):** 0

Every iteration: validation through queued-heavy, VERDICT validation=0 audit=0 (validations 1 to 9, the last on 6a0d38a8be).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/stale-pending-check.js - no timeout on gh calls --> FIXED (d10d571587)
- [WARNING] tools/stale-pending-check.js - a job with a conclusion but no completed_at skipped the 15 minute floor --> FIXED (d10d571587)
- [WARNING] tools.stale-pending-check-10902.test.js - several paths untested --> FIXED (d10d571587)
- [CONVENTION] package.json - no bash -n line for the wrapper in test:shell --> DEFERRED: the merge pool holds any PR that changes test:shell while its freeze is on, and the node test runs the wrapper end to end
- [NIT] --min-minutes accepted loose numbers --> FIXED
- [NIT] a repo of dots accepted --> FIXED
- [NIT] header omitted what exit 0 covers --> FIXED
- [NIT] run.updated_at wording --> FIXED
- [NIT] JOB_LINK not bound to the repo (safe direction) --> later fixed in iteration 6

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the started_at clock added in iteration 1)
- [WARNING] tools.stale-pending-check-10902.test.js - the no-gh test could reach a real /usr/bin/gh on Linux CI --> FIXED (534897d8ec): tools-only PATH, tokens removed
- [WARNING] tools/stale-pending-check.js - started_at as a clock false-alarms on a long job that is only now finishing --> FIXED (534897d8ec): removed
- [WARNING] tools/stale-pending-check.js - a pending check on a job GitHub calls completed was not named --> FIXED (534897d8ec)
- [WARNING] tools/stale-pending-check.js - a PR with no checks gives exit 2 --> DEFERRED: fail-safe, and the pool calls this only while a check is pending
- [NIT] control characters in names --> FIXED
- [NIT] plan alignment --> FIXED
- [NIT] overall deadline --> fixed in iteration 3

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/stale-pending-check.js:75 - runs re-read per check, no total budget; a slow GitHub could stall the pool --> FIXED (04b6075848): per-run cache, 2 minute budget
- [WARNING] tools/stale-pending-check.js:26 - exits 1 and 127 undocumented --> FIXED (04b6075848): only 0 means none; wrapper exits 2 with no node; a crash exits 2
- [NIT] unknown minutes undocumented --> FIXED
- [NIT] clean helper inside the loop shadows v --> FIXED
- [NIT] C1 controls pass through --> left: only newline and carriage return break a line, and both are replaced
- [NIT] run read with a failed parseable answer untested; job with no status untested --> FIXED
- [NIT] link repo not compared with --repo --> fixed in iteration 5

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/stale-pending-check.js:85 - a failed run read on a job that already shows it finished gives 2 rather than stale --> DEFERRED: with no run there is no clock, and naming it at once would false-alarm on a job that is only now finishing; the pool asks again next pass (recorded in the plan)
- [WARNING] tools/stale-pending-check.js:77 - a pending check with no job link skipped in silence --> FIXED (48cdba5a8c): named on stderr as not judged
- [NIT] clock skew --> fixed in iteration 6
- [NIT] node's own exit 3 --> left: vanishingly rare, and a caller reading STALE lines is immune
- [NIT] dirname through a symlink --> left: fails as could-not-tell
- [NIT] proof-file claim unverifiable to the reviewer --> left: by design

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools.stale-pending-check-10902.test.js:93 - no test that a concluded job whose run cannot be read is a failed read --> FIXED (d3644d1eb0)
- [NIT] a test title contradicted its body --> FIXED
- [NIT] raw check names in stderr error lines --> FIXED
- [NIT] a job link in another repository read under --repo --> FIXED: not judged, named on stderr
- [NIT] gh call cost not stated --> FIXED: stated in the header

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (the substring repo test added in iteration 5)
- [WARNING] tools/stale-pending-check.js:85 - case-sensitive repo compare; a differently cased --repo marks every job as another repository's and exits 0 --> FIXED (5425cd2dcc): owner/repo parsed from the link and compared without case
- [WARNING] tools/stale-pending-check.js:85 - substring test accepted another host --> FIXED (5425cd2dcc): link anchored on github.com
- [NIT] minutes negative under clock skew --> FIXED: clamped at 0
- [NIT] unparseable completed_at untested --> left: named at once as unknown, the documented no-time rule
- [NIT] no-checks PR wording --> left (see iteration 2 deferral)
- [NIT] the forged arm reads unclearly --> left

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/stale-pending-check.js:73 - a checks read cut off by the runner was accepted if its partial output parsed --> FIXED (529501d427)
- [WARNING] tools/stale-pending-check.js:86 - API cost on the shared token --> DEFERRED: the cheaper run-first design misses a concluded job in a running run; the plan records the cost and that the pool should call it only after a check has been pending about 15 minutes, and this goes to Baron with the PR
- [NIT] comment said gh pr checks exits 8 (measured exit 0 on 12-11) --> FIXED
- [NIT] unparseable completed_at untested --> left
- [NIT] the forged arm comment --> left
- [NIT] dirname through a symlink --> left

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/stale-pending-check.js:23 - exit 0 could be read as clear to merge --> FIXED (6a0d38a8be): header says exit 0 is never permission to merge
- [WARNING] tools/stale-pending-check.js:122 - a gh killed by a signal (status null) was not a cut-off call --> FIXED (6a0d38a8be), tested, mutation red
- [NIT] C1 controls --> left (as iteration 3)
- [NIT] now fixed at process start --> left: only delays a report by up to 2 minutes
- [NIT] proof-file claim unverifiable --> left: by design
**Stopped** at the 8-round cap, no BLOCKER open.

### Mutation record (by hand, file restored by shasum after each)

Each rule below was broken on purpose and the suite went red (fail 1 or more): no completed_at sign; queued counted stale; read failure read clean; threshold off by one; gh api exit ignored; old fetch condition; started_at fallback; dot repo; loose min-minutes; completed job not stale; no cleaning; run not read for a conclusion; no run cache; run exit ignored; no node guard; no budget stop; no budget in timeout; spawn error ignored; no not-judged note; missing run tolerated when concluded; no repo check; raw name in error; case-sensitive compare; any host; no clamp; checks status ignored; null status passed.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/stale-pending-check.js | BRANCH | no gh timeout | FIXED | d10d571587 |
| 2 | 1 | WARNING | tools/stale-pending-check.js | BRANCH | conclusion without completed_at skipped the floor | FIXED | d10d571587 |
| 3 | 1 | WARNING | tools.stale-pending-check-10902.test.js | BRANCH | untested paths | FIXED | d10d571587 |
| 4 | 1 | CONVENTION | package.json | BRANCH | no test:shell line | DEFERRED | pool freeze on test:shell; node test runs the wrapper |
| 5 | 2 | WARNING | tools.stale-pending-check-10902.test.js | BRANCH | no-gh test could reach a real gh | FIXED | 534897d8ec |
| 6 | 2 | WARNING | tools/stale-pending-check.js | SELF | started_at clock | FIXED | 534897d8ec |
| 7 | 2 | WARNING | tools/stale-pending-check.js | BRANCH | completed job still pending not named | FIXED | 534897d8ec |
| 8 | 2 | WARNING | tools/stale-pending-check.js | BRANCH | no-checks PR gives 2 | DEFERRED | fail-safe; called only while pending |
| 9 | 3 | WARNING | tools/stale-pending-check.js:75 | BRANCH | no total budget, runs re-read | FIXED | 04b6075848 |
| 10 | 3 | WARNING | tools/stale-pending-check.js:26 | BRANCH | undocumented exits | FIXED | 04b6075848 |
| 11 | 4 | WARNING | tools/stale-pending-check.js:85 | BRANCH | failed run read on a concluded job | DEFERRED | no clock; would false-alarm |
| 12 | 4 | WARNING | tools/stale-pending-check.js:77 | BRANCH | unjudged check silent | FIXED | 48cdba5a8c |
| 13 | 5 | WARNING | tools.stale-pending-check-10902.test.js:93 | BRANCH | rule untested | FIXED | d3644d1eb0 |
| 14 | 6 | WARNING | tools/stale-pending-check.js:85 | SELF | case-sensitive repo compare | FIXED | 5425cd2dcc |
| 15 | 6 | WARNING | tools/stale-pending-check.js:85 | SELF | any host accepted | FIXED | 5425cd2dcc |
| 16 | 7 | WARNING | tools/stale-pending-check.js:73 | BRANCH | cut-off checks read accepted | FIXED | 529501d427 |
| 17 | 7 | WARNING | tools/stale-pending-check.js:86 | BRANCH | API cost | DEFERRED | documented; pool calls after 15 minutes |
| 18 | 8 | WARNING | tools/stale-pending-check.js:23 | BRANCH | exit 0 read as merge permission | FIXED | 6a0d38a8be |
| 19 | 8 | WARNING | tools/stale-pending-check.js:122 | BRANCH | signal-killed gh | FIXED | 6a0d38a8be |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] tools/stale-pending-check.js:47 - C1 controls and U+2028/2029 pass oneLine (iterations 3, 8)
- [NIT] tools/stale-pending-check.js:57 - an unparseable completed_at is named at once as unknown, untested (iterations 6, 7)
- [NIT] tools/stale-pending-check.sh:6 - dirname through a symlink (iterations 4, 7)
- [NIT] tools/stale-pending-check.js:141 - now fixed at start, minutes may read up to 2 low (iteration 8)
- [NIT] tools.stale-pending-check-10902.test.js:117 - the forged arm reads unclearly (iterations 6, 7)

### Strengths (across all iterations)
- Report only by construction: never treats a check as passed, never re-runs, never merges (every iteration)
- Every gh failure shape ends in exit 2, never 0, and each has a test (iterations 3 to 8)
- The fixture is the real 12-11 job and run, checked live against GitHub by two reviewers (iterations 3, 7)
- A start time is never the clock, pinned by a test (iterations 3, 6, 8)
- The wrapper test runs end to end with no real gh and no token (iterations 3 to 8)
