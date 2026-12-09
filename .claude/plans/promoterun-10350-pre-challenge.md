---
pre_challenge: true
method: challenge-loop
branch: promoterun-10350
diff_hash: 008a8104f325dae280cf0eb09481e4cd482072ea328e5f567b5eb0fd479282c5
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T11:17:59Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary (re-run after the 2026-12-09 rebase onto origin/main)

**Iterations:** 1
**Converged:** Yes
**Total findings:** 5 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs)
**Fixed:** 0 | **Deferred:** 0 | **Asked (awaiting user):** 0

Why a re-run: the merge pool parked the PR at 08:31 on 12-08 because it no longer rebased cleanly. Rebased at 05:13 CST on 12-09. The only conflict was the `test:shell` line in package.json. Resolution: main's line, plus the two pieces this branch adds (`bash -n tools/promote-run.sh`, `bash tools/test-promote-run-10350.sh`). These were computed against the branch commit's own parent, and nothing was removed.

Validation (6.0 and 6j): PASSED, stack typescript, hash 008a8104f325. The 6j run skipped on that same clean entry with a clean tree. The branch test passed. Subdir audit: rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [NIT] tools/promote-run.sh:174 - hold_line takes the last HOLD|PARTIAL line; a later mention of a name such as SITE_DEPLOY_HOLD could be quoted. Deferred before, in the plan.
- [NIT] tools/promote-run.sh:86 - no test covers the EXIT trap's PROMOTE-UNFINISHED. Deferred before, in the plan.
- [NIT] tools/promote-run.sh:103 - a hold value with a trailing period ("9.9.9.") reads as not set. Fails safe (exit 22).
- [NIT] docs/releasing.md - one long bullet. Deferred before, in the plan.
- [NIT] the proof file is part of the branch diff, which is the hook convention.
**Converged** - no new actionable findings.

The reviewer compared both `test:shell` lines piece by piece, splitting on `&&`. The only difference is the two added pieces.

### Strengths
- Every exit path ends in one verdict line, and the EXIT trap catches a run with no verdict.
- Test seams are refused outside test mode, and that is tested.
- Pointers and setup are compared byte for byte with the approved commit before any push.
- docs/releasing.md matches the script's exit codes and verdict words.

---

# Earlier runs on this branch (history)

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 (8 before the rebase onto main of 2026-12-07 11:3x, 2 after it)
**Converged:** Yes, after the rebase (round 10 raised no new BLOCKER, WARNING or CONVENTION: its two WARNINGs repeat deferred items 49 and the trailer-as-marker risk of round 3; its NITs are deferred). Before the rebase the loop stopped at the 8-round cap with no BLOCKER ever raised.
**Total findings:** 64 (0 BLOCKERs, 31 WARNINGs, 0 CONVENTIONs, 33 NITs)
**Fixed:** 48 | **Deferred:** 16 | **Asked (awaiting user):** 0

Final validation (6j) after the rebase, on d12c03f7eb with a clean tree: PASSED, 568 tests, 0 fail (typescript stack, hash fe1bb31ab4af); the branch test all passed. Before the rebase: validation on 2901395e8a with a clean tree: PASSED, 568 tests, 567 pass, 0 fail (typescript stack,
hash f8abacf8d9c2). The branch's own test, tools/test-promote-run-10350.sh: all passed. Every fix
from round 4 on was checked with a mutant that turns at least one check red.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh: deploy-site.sh got no KOSMOS_SITE, so it would deploy its default checkout --> FIXED (5d636a3c76)
- [WARNING] tools/promote-run.sh: --commit not passed to promote-channel.sh --> FIXED (5d636a3c76)
- [WARNING] tools/promote-run.sh: a pointer written then a failure reported REFUSED --> FIXED, now UNFINISHED (5d636a3c76)
- [WARNING] tools/promote-run.sh: stray local commits would be pushed --> FIXED, stops (5d636a3c76)
- [WARNING] tools/promote-run.sh: a rerun ended red on deploy "already equals LIVE" --> FIXED, DONE (5d636a3c76)
- [WARNING] tools/promote-run.sh: SITE_DEPLOY_HOLD not required --> FIXED, stops if unset (5d636a3c76)
- [NIT] tools/promote-run.sh: shared log file --> FIXED, per-run log (5d636a3c76)
- [NIT] docs/releasing.md: an undocumented keep-dir restore --> FIXED, dropped (5d636a3c76)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (rc 2 after a write, a path added by round 1's UNFINISHED fix)
- [WARNING] tools/promote-run.sh: pointer and /setup not checked against the approved shas on a rerun or recovered commit --> FIXED (762853d3c0)
- [WARNING] tools/promote-run.sh: a recovered commit could carry any file --> FIXED, pointer and installer files only (762853d3c0)
- [WARNING] tools/promote-run.sh: rc 2 after a write read HELD --> FIXED, UNFINISHED (762853d3c0)
- [NIT] tools/promote-run.sh: seams word-split on a space --> FIXED, arrays (762853d3c0)
- [NIT] tools/test-promote-run-10350.sh: HOLDING line not asserted --> FIXED (762853d3c0)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh: deploy-site.sh loaded libs from ~/work/agent-workforce --> FIXED, KOSMOS_REPO (18adca32d0)
- [WARNING] tools/promote-run.sh: site not required to be on main --> FIXED (18adca32d0)
- [WARNING] tools/promote-run.sh: a hand-made commit with the same subject passed as recovery --> FIXED, Promote-Run trailer (18adca32d0)
- [WARNING] tools/promote-run.sh: hold not re-read before the push --> FIXED (18adca32d0)
- [NIT] tools/promote-run.sh: approval not recorded in the commit --> FIXED (18adca32d0)
- [NIT] tools/promote-run.sh: missing setup-floor lib passed silently --> FIXED, UNFINISHED (18adca32d0)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the plan's "two seams" wording)
- [WARNING] tools/promote-run.sh: a multi-line gh error broke the one-last-line verdict --> FIXED, one_line (59b69474cc)
- [WARNING] tools/promote-run.sh: test seams honoured in a real promote --> FIXED, need KOSMOS_PROMOTE_RUN_TEST=1 (59b69474cc)
- [NIT] tools/promote-run.sh: trailer depended on sha prefix length --> FIXED, first 8 (59b69474cc)
- [NIT] tools/promote-run.sh: no catch-all verdict --> FIXED, EXIT trap (59b69474cc)
- [NIT] package.json: no syntax check --> FIXED, bash -n in test:shell (59b69474cc)
- [NIT] tools/test-promote-run-10350.sh: stray `: ;` --> FIXED (59b69474cc)
- [NIT] .claude/plans/promoterun-10350.md: "two seams" --> FIXED (59b69474cc)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the runbook rerun sentence written in round 1)
- [WARNING] tools/promote-run.sh:28: "posts nowhere" but the deploy publishes release notes --> FIXED (4f6a5d3767)
- [WARNING] tools/promote-run.sh:99: a local versions.html edit discarded unrecorded --> FIXED, printed first (4f6a5d3767)
- [WARNING] tools/promote-run.sh:139: gates skipped for a hand-pushed pointer naming V --> FIXED, stops unless this script committed it (4f6a5d3767)
- [WARNING] docs/releasing.md:319: hold-cleared UNFINISHED rerun described wrongly --> FIXED (4f6a5d3767)
- [NIT] tools/promote-run.sh:74: trap exited with the original rc --> FIXED, 23 (4f6a5d3767)
- [NIT] tools/promote-run.sh:53: short --hand-check left to promote-channel --> FIXED, usage error (4f6a5d3767)
- [NIT] tools/test-promote-run-10350.sh: fast-forward and rc 75 untested --> FIXED (4f6a5d3767)
- [NIT] docs/releasing.md:305: paragraph placement --> DEFERRED: it sits beside the hold paragraph it depends on; a move is its own docs change

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh:89: a stale hold from an earlier promote counted --> FIXED, must name V (5744663933)
- [WARNING] tools/promote-run.sh:113: a forged trailer could carry other bytes --> FIXED, byte-for-byte compare with the approved staging files (5744663933)
- [WARNING] tools/promote-run.sh:62: hold read on a hard-coded repo --> FIXED, the repo the site pushes to (5744663933)
- [NIT] tools/test-promote-run-10350.sh: Linux tarball and /setup checks untested --> FIXED (5744663933)
- [NIT] tools/promote-run.sh:114: grep -c exit 1 under a future set -e --> FIXED, comment (5744663933)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (the behind-origin and Linux-tarball tests added in rounds 5 and 6)
- [WARNING] tools/test-promote-run-10350.sh:202: behind-origin test never behind (fixture origin HEAD was master) --> FIXED (20a52cf752)
- [WARNING] tools/test-promote-run-10350.sh:224: Mac tarball test could not fail --> FIXED (20a52cf752)
- [WARNING] tools/promote-run.sh:201: already-live DONE claimed more than the run checked --> FIXED, says no served bytes checked and no notes published (20a52cf752)
- [WARNING] tools/promote-run.sh:33: --port 16180 overrode KOSMOS_PORT --> FIXED, passed only when given (20a52cf752)
- [NIT] tools/promote-run.sh:96: substring hold match --> FIXED (20a52cf752, then 2901395e8a)
- [NIT] tools/promote-run.sh:76: one_line joined words --> FIXED (20a52cf752)
- [NIT] tools/promote-run.sh:141: no hint for a missing Linux tarball --> FIXED (20a52cf752)
- [NIT] tools/test-promote-run-10350.sh: EXIT trap untested --> DEFERRED: needs a seam that dies mid-run; the trap is two lines read by every round

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (round 7's escaped-dot regex)
- [WARNING] tools/promote-run.sh:98: awk -v turned `\.` back into any-character, so "9x9y9" counted as a hold for 9.9.9 --> FIXED, exact word match, test added (2901395e8a)
- [NIT] tools/promote-run.sh:166: hold_line not anchored on promote-channel's prefix --> DEFERRED: every exit-2/3 message names HOLD or PARTIAL today
- [NIT] tools/promote-run.sh:63: main hard-coded where deploy-site reads origin/HEAD --> DEFERRED: same today, and the wrapper fails closed if it changes
- [NIT] .claude/plans/promoterun-10350.md:31: "next promote runs through it" unchecked --> DEFERRED: that is the card's served condition, not code

#### Iteration 9 (after the rebase; package.json resolved by hand: main's test:shell line plus this branch's two entries, nothing of main's removed)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] tools/promote-run.sh: the setup floor's test knobs (KOSMOS_SETUP_FLOOR_TEST/LOWER) were honoured in a real promote --> FIXED, refused unless KOSMOS_PROMOTE_RUN_TEST=1, test + mutant red (d12c03f7eb)
- [WARNING] tools/promote-run.sh: a rerun's gate skip rested on a typed trailer --> FIXED in part: the pointer's commit must also carry this run's Approval line, test + mutant red (d12c03f7eb); the trailer stays a marker, as the runbook says
- [NIT] header's exit-23 line vs the EXIT trap --> DEFERRED: the trap's own wording says no verdict was printed
- [NIT] "a gate could not tell" also covers PARTIAL --> DEFERRED: wording
- [NIT] --allow-older / --skip-linux-check not passed through --> DEFERRED: deliberate; a rollback is run by hand
- [NIT] port check could match inside NC --> DEFERRED: 1 in 16,000
- [NIT] one_line can cut a UTF-8 character --> DEFERRED: cosmetic

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs (both duplicates), 0 CONVENTIONs, 4 NITs (converged)
- [WARNING] rerun skip rests on a marker --> DEFERRED: duplicate of iteration 9's second WARNING (bytes are still cmp-checked on every path)
- [WARNING] hold_line not anchored --> DEFERRED: duplicate of ledger #49
- [NIT] empty git show hashes as e3b0... --> DEFERRED: unreachable after the pointer's setup_sha256 check
- [NIT] EXIT trap untested --> DEFERRED: duplicate of #47
- [NIT] stub omits the real tool's side files --> DEFERRED: gitignored
- [NIT] proof file in the diff --> DEFERRED: the repo's pattern

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1-8 | 1 | 6 WARNING, 2 NIT | tools/promote-run.sh, docs/releasing.md | BRANCH | see iteration 1 | FIXED | 5d636a3c76 |
| 9-13 | 2 | 3 WARNING, 2 NIT | tools/promote-run.sh, test | BRANCH/SELF | see iteration 2 | FIXED | 762853d3c0 |
| 14-19 | 3 | 4 WARNING, 2 NIT | tools/promote-run.sh | BRANCH | see iteration 3 | FIXED | 18adca32d0 |
| 20-26 | 4 | 2 WARNING, 5 NIT | promote-run, test, package.json, plan | BRANCH/SELF | see iteration 4 | FIXED | 59b69474cc |
| 27-33 | 5 | 4 WARNING, 3 NIT | promote-run, releasing.md, test | BRANCH/SELF | see iteration 5 | FIXED | 4f6a5d3767 |
| 34 | 5 | NIT | docs/releasing.md:305 | BRANCH | paragraph placement | DEFERRED | beside its hold paragraph |
| 35-39 | 6 | 3 WARNING, 2 NIT | promote-run, test | BRANCH | see iteration 6 | FIXED | 5744663933 |
| 40-46 | 7 | 4 WARNING, 3 NIT | promote-run, test | BRANCH/SELF | see iteration 7 | FIXED | 20a52cf752 |
| 47 | 7 | NIT | test | BRANCH | EXIT trap untested | DEFERRED | needs a mid-run death seam |
| 48 | 8 | WARNING | tools/promote-run.sh:98 | SELF | hold regex lost its escapes | FIXED | 2901395e8a |
| 49-51 | 8 | 3 NIT | promote-run, plan | BRANCH | hold_line anchor, origin/HEAD, served box | DEFERRED | see iteration 8 |

| 52-58 | 9 | 2 WARNING, 5 NIT | promote-run, test | BRANCH | floor knobs, approval on rerun, wording | 2 FIXED, 5 DEFERRED | d12c03f7eb |
| 59-64 | 10 | 2 WARNING, 4 NIT | promote-run, test | BRANCH | duplicates and small items | DEFERRED | converged |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

## 2026-12-08: rebased onto main

Parked by the pool (did not rebase cleanly). package.json test:shell conflicted twice and was resolved by hand as main's line plus this branch's two entries (bash -n tools/promote-run.sh, bash tools/test-promote-run-10350.sh); every other commit applied cleanly. Re-reviewed 1 blind round (opus): no findings (checked the four tools promote-run.sh calls are unchanged on main, and the new guard tests). Shell test passes.
