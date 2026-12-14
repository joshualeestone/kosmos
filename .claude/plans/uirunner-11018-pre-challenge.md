---
pre_challenge: true
method: challenge-loop
branch: uirunner-11018
diff_hash: a3a6c24e9742a0cb4cb1d5eae083a613b3ab5c400c44f3f17d727f7654d1493f
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T05:12:49Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

Restamped after a clean rebase onto main (git range-diff: all six branch commits unchanged, no line of the change moved; main had added a design-shot upload step to the ui halves, which uses $RUNNER_TEMP and upload-artifact and runs on any runner).

**Iterations:** 5
**Converged:** Yes
**Total findings:** 26 (1 BLOCKER, 9 WARNINGs, 0 CONVENTIONs, 16 NITs)
**Fixed:** 10 | **Deferred:** 0 | **Asked (awaiting user):** 0

Initial validation (6.0) on 9590636b7f passed (hash 96a810098a1d, audit 0). Final validation on 04e0030bab passed (hash 1208774b00e5, audit 0).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] ios/tools/ui-sample.sh:374 via ios.yml - a half killed at its time limit can leave its simulator on the shared Mac and nothing sweeps it --> FIXED (e480876e98): the self-hosted preflight deletes leftover kosmos-ui-sample simulators; tested with stand-in tools and a control
- [WARNING] tools/test-ci-ios-route-8993.sh:157 - the label case mapped kosmos-ci and kosmos-ci-ios to one letter, so it could not fail --> FIXED (e480876e98): the label has its own letter
- [WARNING] .claude/plans/uirunner-11018.md:24 - the plan claimed a wiring mutant the script did not have --> FIXED (e480876e98): three committed wiring mutants
- [NIT] ios.yml:79 - re-run and failed-route comment named only build --> taken (e480876e98)
- [NIT] ios.yml preflight - no hardware-keyboard check --> taken (e480876e98); launchd simulator boot named as unseen in the plan
- [NIT] preflight-before-checkout order not pinned --> not taken (checkout has no effect here)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the sweep came from iteration 1's fix)
- [WARNING] ios.yml:788 - the sweep deleted every kosmos-ui-sample device, safe only if each runner is its own user --> FIXED (2a6588fcc1): a device is deleted only when its process is gone; live and dead pids tested, with a control
- [WARNING] ios.yml:775 - a failed preflight is red, not a fallback --> FIXED in the plan (2a6588fcc1): the trial is watched, as build's is
- [WARNING] plan - a rebuild beside a node shard against the 75-minute limit --> FIXED (2a6588fcc1): the first trial's duration is posted on #11018 before a second half is named
- [NIT] wmut asserted only a non-zero exit --> taken (2a6588fcc1): each mutant must be refused for its own reason
- [NIT] the preflight is duplicated in ui and uikit --> not taken here (pinned equal in iteration 3)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the BLOCKER is in iteration 1's sweep)
- [BLOCKER] ios.yml:788 - under bash -e, simctl shutdown on an already shut-down leftover failed the step before the delete --> FIXED (3b3f843000): every simctl call in the sweep may fail; the stand-in fails shutdown on a shut-down device with 149 as simctl does; red with the fix removed (rc 149)
- [WARNING] route test - only ui's preflight was run --> FIXED (3b3f843000): uikit's copy pinned equal to ui's
- [WARNING] plan - "run for real" overstated the stand-ins --> FIXED (3b3f843000): the plan says what they model and cannot
- [NIT] comment missed the -warm suffix --> taken (3b3f843000)
- [NIT] label warning said "builds" --> taken (3b3f843000), now "jobs"

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the live-run check came from iteration 2's fix)
- [WARNING] ios.yml:785 - a reused pid kept a leftover forever --> FIXED (04e0030bab): a device is kept only while its pid is still the UI test script; a reused pid and a live script are both tested, with a control
- [WARNING] ios.yml:142 - the routing gate in the token loop had no comment --> FIXED (04e0030bab)
- [NIT] grep -q in a pipe would matter only under pipefail (as build's preflight) --> not taken
- [NIT] plan's case count --> taken (04e0030bab)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [NIT] route test header still says the UI jobs stay on macos-latest --> not taken
- [NIT] ios.yml:118 the label comment describes builds only; the label now also holds routed UI halves on the one runner --> not taken in code; said in the PR body for whoever sets the label
- [NIT] ios.yml:791 grep 'ui-sample' also matches other commands naming it; errs only toward keeping a device --> not taken
- [NIT] route test fifo trap could block if the stand-in reader died first --> not taken (the reader lives for the whole test)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/tools/ui-sample.sh:374 | BRANCH | killed half leaves its simulator | FIXED | e480876e98 |
| 2 | 1 | WARNING | tools/test-ci-ios-route-8993.sh:157 | BRANCH | label case could not fail | FIXED | e480876e98 |
| 3 | 1 | WARNING | .claude/plans/uirunner-11018.md:24 | BRANCH | claimed mutant missing | FIXED | e480876e98 |
| 4 | 2 | WARNING | .github/workflows/ios.yml:788 | SELF | sweep assumed one user per runner | FIXED | 2a6588fcc1 |
| 5 | 2 | WARNING | .github/workflows/ios.yml:775 | BRANCH | failed preflight is red | FIXED | 2a6588fcc1 (plan) |
| 6 | 2 | WARNING | .claude/plans/uirunner-11018.md | BRANCH | rebuild against the time limit | FIXED | 2a6588fcc1 (plan) |
| 7 | 3 | BLOCKER | .github/workflows/ios.yml:788 | SELF | shutdown fails under bash -e | FIXED | 3b3f843000 |
| 8 | 3 | WARNING | tools/test-ci-ios-route-8993.sh | SELF | only ui's preflight run | FIXED | 3b3f843000 |
| 9 | 3 | WARNING | .claude/plans/uirunner-11018.md | SELF | stand-ins overstated | FIXED | 3b3f843000 |
| 10 | 4 | WARNING | .github/workflows/ios.yml:785 | SELF | reused pid keeps a leftover | FIXED | 04e0030bab |
| 11 | 4 | WARNING | .github/workflows/ios.yml:142 | BRANCH | routing gate uncommented | FIXED | 04e0030bab |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- preflight-before-checkout order not pinned (iteration 1)
- grep -q pipe shape matters only under pipefail (iteration 4)
- route test header wording (iteration 5)
- the label now also holds routed UI halves (iteration 5; said in the PR body)
- grep 'ui-sample' is broad, errs toward keeping (iteration 5)
- fifo trap edge case (iteration 5)

### Strengths (across all iterations)
- nothing moves off macos-latest while the variable reads only "build"; every token passes one gate (kill switch on, own code), tested on the real decide body (iterations 1 to 5)
- the runs-on ternary falls back to macos-latest on a failed, skipped or empty route, and the UI jobs' if never reads route, so run and skip are unchanged (iterations 1 to 5)
- the early stop stays the first step; fork code is still refused by the machine's job guard (iterations 1, 3, 5)
- each case, mutant and control can fail, and the stand-ins model simctl's failure on a shut-down device (iterations 3, 4, 5)
