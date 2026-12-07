---
pre_challenge: true
method: challenge-loop
branch: promoterun-10350
diff_hash: f8abacf8d9c25fd39659c83259607f941118d32cf7fb3baefa2c836504334b76
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T14:54:15Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No (stopped at the 8-round cap of Splinter's standing review-loop rule, 2026-10-22, restated 2026-10-26 16:07: "a review loop stops at 8 rounds unless a BLOCKER is still open"; no BLOCKER was ever raised, and round 8's one WARNING was fixed in 2901395e8a)
**Total findings:** 51 (0 BLOCKERs, 27 WARNINGs, 0 CONVENTIONs, 24 NITs)
**Fixed:** 46 | **Deferred:** 5 | **Asked (awaiting user):** 0

Final validation (6j) on 2901395e8a with a clean tree: PASSED, 568 tests, 567 pass, 0 fail (typescript stack,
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

### Outstanding questions (ASKED, still unresolved when the run ended)
None.
