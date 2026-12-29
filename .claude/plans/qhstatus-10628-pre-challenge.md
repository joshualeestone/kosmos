---
pre_challenge: true
method: challenge-loop
branch: qhstatus-10628
diff_hash: f311130742817a00c40250069e30c1559698eb7750ad266cfe60f3bbb1b6abe6
validation: passed
subdir_audit: passed
timestamp: 2026-12-29T19:55:58Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 14 (0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 9 NITs)
**Fixed:** 13 | **Deferred:** 1 | **Asked (awaiting user):** 0

Validation each round: tools/test-relhold-10628.sh (78 ok, 0 bad at the end), tools/test-cut-guard.sh (0 failures),
tools/test-machine-claim-1962.sh (all pass), yarn test:pre-pr (718 pass, 0 fail, exit 0 on 8e63488ca1). Mutants: an
announcement read as clear, a held box read as clear, an expiry check removed, the start-time check removed, the
empty-start check removed, the announcement's own exit removed, a running run ignored: each reds at least one arm.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/queued-heavy.sh:330 - exit 0 claimed "not held" but a bare suite, harness or pre-push is not read; waiters left exit 0 --> FIXED (commit 8e63488ca1): claim narrowed in the header, waiters exit 1, heavy-gate.sh named for the rest
- [WARNING] tools/test-relhold-10628.sh:12b - expiry, dead label and release-claim paths untested --> FIXED (commit 8e63488ca1): three arms, each with a red mutant
- [NIT] tools/queued-heavy.sh:350 - older checkout's lib preferred --> FIXED (commit 8e63488ca1): own lib first
- [NIT] tools/queued-heavy.sh:370 - empty start time matches a dead pid --> FIXED (commit 8e63488ca1)
- [NIT] tools/queued-heavy.sh:357 - exit 3 not the only unreadable-box result --> FIXED (commit 8e63488ca1): header states it

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (the waiter rule from iteration 1 masked the announcement's own exit)
- [WARNING] tools/test-relhold-10628.sh:12b - the announcement's own exit 1 never tested alone --> FIXED (commit 3bf8e8c15c): arm with no waiter and free box, and a no-lib arm (1, not 3)
- [WARNING] tools/queued-heavy.sh:375 - a run that outlived its claim reads as clear --> FIXED (commit 3bf8e8c15c): a running run exits 1, arm drops the claim file
- [CONVENTION] tools/test-relhold-10628.sh - release-claim arm had no deadline --> FIXED (commit 3bf8e8c15c)
- [NIT] tools/queued-heavy.sh:350 - blank clock if both date forms fail --> FIXED (commit 3bf8e8c15c): raw epoch fallback
- [NIT] tools/queued-heavy.sh:295 - --where tries the libs in the other order --> DEFERRED: --where is not this change, and the two differ only between two checkouts' libs
- [NIT] tools/lib/cut-guard.sh:1543 - message names --status, an old copy may lack it --> FIXED (commit 3bf8e8c15c): "from a current checkout of main"

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the control arm added in iteration 2)
- [NIT] tools/test-relhold-10628.sh - control arm did not assert the box line --> FIXED (commit 7d440b6496)
- [NIT] tools/queued-heavy.sh:357 - a lib predating #11851 says free during a marked cut --> FIXED (commit 7d440b6496): the lib must name a running cut
- [NIT] .claude/plans/qhstatus-10628.md - exit contract out of date --> FIXED (commit 7d440b6496)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/queued-heavy.sh:330 | BRANCH | clear claim too wide | FIXED | 8e63488ca1 |
| 2 | 1 | WARNING | tools/test-relhold-10628.sh | BRANCH | expiry/dead/claim arms missing | FIXED | 8e63488ca1 |
| 3 | 1 | NIT | tools/queued-heavy.sh:350 | BRANCH | lib order | FIXED | 8e63488ca1 |
| 4 | 1 | NIT | tools/queued-heavy.sh:370 | BRANCH | empty start time | FIXED | 8e63488ca1 |
| 5 | 1 | NIT | tools/queued-heavy.sh:357 | BRANCH | exit 3 wording | FIXED | 8e63488ca1 |
| 6 | 2 | WARNING | tools/test-relhold-10628.sh | SELF | announcement exit masked | FIXED | 3bf8e8c15c |
| 7 | 2 | WARNING | tools/queued-heavy.sh:375 | BRANCH | run past its claim | FIXED | 3bf8e8c15c |
| 8 | 2 | CONVENTION | tools/test-relhold-10628.sh | SELF | no deadline | FIXED | 3bf8e8c15c |
| 9 | 2 | NIT | tools/queued-heavy.sh:350 | BRANCH | blank clock | FIXED | 3bf8e8c15c |
| 10 | 2 | NIT | tools/queued-heavy.sh:295 | BRANCH | --where lib order | DEFERRED | not this change |
| 11 | 2 | NIT | tools/lib/cut-guard.sh:1543 | BRANCH | old copy lacks --status | FIXED | 3bf8e8c15c |
| 12 | 3 | NIT | tools/test-relhold-10628.sh | SELF | control arm box line | FIXED | 7d440b6496 |
| 13 | 3 | NIT | tools/queued-heavy.sh:357 | BRANCH | lib predating #11851 | FIXED | 7d440b6496 |
| 14 | 3 | NIT | .claude/plans/qhstatus-10628.md | SELF | exit contract | FIXED | 7d440b6496 |
