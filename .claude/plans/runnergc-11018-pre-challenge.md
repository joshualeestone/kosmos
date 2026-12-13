---
pre_challenge: true
method: challenge-loop
branch: runnergc-11018
diff_hash: 8f67a463e99e4e90b58a4fa6efb05937a58ff864ce18fdefbb292bc8452811bf
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T23:08:31Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the standing 8-round cap (Splinter's review-loop rule: at most 8 rounds unless a BLOCKER is open). No BLOCKER was raised in any round. Round 8's two new WARNINGs were fixed and tested (each with a mutant that goes red), and the final validation passed on that head, but no ninth blind pass reviewed those fixes.
**Total findings:** 26 (0 BLOCKERs, 22 WARNINGs, 4 CONVENTIONs, about 20 NITs)
**Fixed:** 24 | **Deferred:** 2 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/runner-gc.yml: the pull merge refs keep most objects reachable, so the saving estimate was unmeasured --> FIXED (a7519e8781: measured on both runners, numbers in header and plan)
- [WARNING] tools/test-ci-runner-gc-11018.sh: fixture not shaped like a runner checkout (no pull refs, no detached HEAD, no reflog-only commit) --> FIXED (a7519e8781: runnerize, reflog control)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] runner-gc.yml: a dispatch landing on the wrong runner ended green, reading as done --> FIXED (6304ab7603: ::error:: NOT RUN, exit 1)
- [WARNING] runner-gc.yml: no refusal on a stale git lock file --> FIXED (6304ab7603)
- [WARNING] runner-gc.yml: origin check did not print the URL it refused --> FIXED (6304ab7603)
- [CONVENTION] runner-gc.yml header: wording claimed more than the step does --> FIXED (6304ab7603)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] runner-gc.yml: step ran under the default shell (no pipefail) while the test ran with pipefail --> FIXED (049d221eb6: shell: bash pinned, asserted)
- [WARNING] runner-gc.yml: gc.pid in the lock list would refuse forever after a killed gc that git itself ignores --> FIXED (049d221eb6)
- [WARNING] runner-gc.yml: no checkout ended green --> FIXED (049d221eb6: red NOT RUN)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] runner-gc.yml: objects/info/alternates or a second worktree would let gc prune what another tree needs --> FIXED (7174336006: both refuse, mutants red)
- [WARNING] plan: tmp_pack leftovers after a cancel not described --> FIXED (7174336006)
- [CONVENTION] runner-gc.yml: rationale for the local-branch and stash stops missing --> FIXED (7174336006)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] the runners are partial clones (blob:none); fixture was a full clone --> FIXED (1f1fe5775b: measured both runners, fixture rebuilt as a partial clone with promisor packs, https blocked)
- [WARNING] gc.auto=0 on the runners, so growth returns without a schedule --> FIXED (1f1fe5775b: measured, in plan; the weekly run goes to Splinter separately)
- [WARNING] failed gc message did not say the reflog was already expired --> FIXED (1f1fe5775b)
- [WARNING] a cancel during the repack could strand packed-refs.lock --> FIXED (1f1fe5775b: pack-refs alone first)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] tools/test-ci-runner-gc-11018.sh:156: fixture precondition flaky (measured 3 of 5 runs had no duplicate copies) --> FIXED (71bf77b612: a marker blob per copy pack; 8 of 8 runs pass)
- [WARNING] runner-gc.yml:97: reflog expire, gc and fsck on a partial clone could lazy-fetch; fixture had no missing blob --> FIXED (71bf77b612: GIT_NO_LAZY_FETCH, a reachable blob never fetched, asserted)
- [WARNING] runner-gc.yml:90: local-work stop missed a detached HEAD at a local commit --> FIXED (71bf77b612: HEAD as a root, new case, red with HEAD removed)
- [WARNING] runner-gc.yml:81: a hard kill during pack-refs could leave packed-refs.lock --> DEFERRED: the job cannot remove a lock (no rm, by design); the window is the short pack-refs alone, the plan names the leftover and that its removal goes through Splinter
- [NIT] test:170 dead second fail; fsck result not asserted --> FIXED (71bf77b612)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] runner-gc.yml:13: safety claims depend on the runners' git version, unmeasured --> FIXED (06dde04e2d: measured /usr/bin/git 2.54.0 from a runner job log; test passes under it; the step prints its version and counts reachable objects not on disk before and after, red on a rise; walk measured 47 s on kosmos-ci)
- [WARNING] runner-gc.yml:23: both runners share labels, so a dispatch may land on the other one --> DEFERRED: a per-runner label changes runner registration, a separate change for Splinter (in plan); the wrong-runner case is red and changes nothing
- [NIT] gc failure message "nothing is lost" too strong --> FIXED (06dde04e2d)
- [NIT] header vs plan pack counts --> FIXED (06dde04e2d: plan gives both times)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] runner-gc.yml:99: a HEAD left on a tag checkout would refuse with a misleading reason --> FIXED (ceb938494d: tags on the not side; new case, red with --tags removed)
- [WARNING] runner-gc.yml:47: one shared concurrency group cancels a queued dispatch for the other runner --> FIXED (ceb938494d: group per runner, asserted)
- [NIT] pack-refs comment said "cannot" --> FIXED (ceb938494d: "much less likely")
**Loop ended here at the 8-round cap; these two fixes were not reviewed by a further blind pass.**

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | runner-gc.yml | BRANCH | saving estimate unmeasured (pull refs) | FIXED | a7519e8781 |
| 2 | 1 | WARNING | test | BRANCH | fixture not runner-shaped | FIXED | a7519e8781 |
| 3 | 2 | WARNING | runner-gc.yml | BRANCH | wrong runner green | FIXED | 6304ab7603 |
| 4 | 2 | WARNING | runner-gc.yml | BRANCH | no lock-file refusal | FIXED | 6304ab7603 |
| 5 | 2 | WARNING | runner-gc.yml | SELF | origin URL not printed | FIXED | 6304ab7603 |
| 6 | 2 | CONVENTION | runner-gc.yml | BRANCH | header overbroad | FIXED | 6304ab7603 |
| 7 | 3 | WARNING | runner-gc.yml | BRANCH | shell not pinned | FIXED | 049d221eb6 |
| 8 | 3 | WARNING | runner-gc.yml | SELF | gc.pid in lock list | FIXED | 049d221eb6 |
| 9 | 3 | WARNING | runner-gc.yml | BRANCH | no checkout green | FIXED | 049d221eb6 |
| 10 | 4 | WARNING | runner-gc.yml | BRANCH | alternates / second worktree | FIXED | 7174336006 |
| 11 | 4 | WARNING | plan | BRANCH | tmp_pack leftovers | FIXED | 7174336006 |
| 12 | 4 | CONVENTION | runner-gc.yml | BRANCH | stop rationale | FIXED | 7174336006 |
| 13 | 5 | WARNING | test | BRANCH | partial clone not modelled | FIXED | 1f1fe5775b |
| 14 | 5 | WARNING | plan | BRANCH | gc.auto=0 | FIXED | 1f1fe5775b |
| 15 | 5 | WARNING | runner-gc.yml | BRANCH | gc failure message | FIXED | 1f1fe5775b |
| 16 | 5 | WARNING | runner-gc.yml | BRANCH | pack-refs first | FIXED | 1f1fe5775b |
| 17 | 6 | WARNING | test:156 | SELF | flaky fixture | FIXED | 71bf77b612 |
| 18 | 6 | WARNING | runner-gc.yml:97 | BRANCH | lazy fetch unguarded | FIXED | 71bf77b612 |
| 19 | 6 | WARNING | runner-gc.yml:90 | BRANCH | detached HEAD local commit | FIXED | 71bf77b612 |
| 20 | 6 | WARNING | runner-gc.yml:81 | BRANCH | lock left by a hard kill | DEFERRED | no rm by design; plan names it |
| 21 | 7 | WARNING | runner-gc.yml:13 | BRANCH | runner git version | FIXED | 06dde04e2d |
| 22 | 7 | WARNING | runner-gc.yml:23 | BRANCH | per-runner label | DEFERRED | registration change, to Splinter |
| 23 | 8 | WARNING | runner-gc.yml:99 | BRANCH | tag checkout refused | FIXED | ceb938494d |
| 24 | 8 | WARNING | runner-gc.yml:47 | BRANCH | shared concurrency group | FIXED | ceb938494d |
| 25 | 1 | CONVENTION | plan | BRANCH | measured numbers missing | FIXED | a7519e8781 |
| 26 | 3 | CONVENTION | plan | BRANCH | pull-ref counts order | FIXED | 77196b8c1c |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] concurrency single pending wording (iteration 5; fixed by the per-runner group in iteration 8)
- [NIT] main-only wording (iteration 5)
- [NIT] refusal cases could also assert a reflog entry survives (iteration 7)
- [NIT] stale refs/**/*.lock not checked; named in the plan's weakest premise (iteration 7)
- [NIT] no free-space precheck before the repack (iteration 8)
- [NIT] the test's https block cannot by itself show GIT_NO_LAZY_FETCH does anything (iteration 8)
- [NIT] "Expected after" is a projection from distinct-object counts, not measured after a gc (iteration 8)
- [NIT] no ruby means the test skips green, as its sibling does (iteration 6)

### Strengths (across all iterations)
- The test runs the real step body parsed from the workflow under the same flags as shell: bash, against a runner-shaped partial clone with https blocked (iterations 5 to 8)
- Every refusal comes before any change and is red; both controls can fail; each new stop has a mutant that goes red (iterations 4 to 8)
- Values reach the script only through env; read-only token; dispatch only; main only; no checkout; no rm (iterations 6 to 8)
- The plan names its weakest premise (gc time inside 60 minutes on the real runner) and what a cancel leaves behind (iterations 6 to 8)
