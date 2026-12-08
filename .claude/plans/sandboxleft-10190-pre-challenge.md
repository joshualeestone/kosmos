---
pre_challenge: true
method: challenge-loop
branch: sandboxleft-10190
diff_hash: 1285e9e0d56673723a81e361a93908be71ccdf0b42f9076189c1691519dd9c54
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T06:49:21Z
restamped: 2026-12-08T15:10:16Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 37 (0 BLOCKERs, 15 WARNINGs, 2 CONVENTIONs, 20 NITs)
**Fixed:** 14 | **Deferred:** 6 | **Asked (awaiting user):** 0

The branch is stacked on sandboxfolder-10188 (PR #10192); reviewers were asked to review only what it adds on top.
The diff hash covers origin/main...HEAD, so it includes #10192's diff.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32uninstall.js:156 - the fail-closed (HOME-only) sandbox passed the uninstall guard, so it reported the sandbox's own live agents as left with steps to delete them --> FIXED (38091db137 / 84678f78e6, guardBoot() !== null)
- [WARNING] engine/win32uninstall.js:163 - removal reported from /Delete's answer, not confirmed by a read --> FIXED (84678f78e6, confirmed by the read after)
- [WARNING] engine/win32job.js:1205 - NO_SUCH_TASK English-only --> FIXED by the read-after rule
- [NIT] duplicate note on an unreadable first read (FIXED); wording "test" twice (FIXED); empty folder stays (accepted in plan); long comment line (FIXED)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
- [WARNING] engine/win32job.js:1198 - a path with '..' after the prefix passed --> FIXED (a71b5e0bed)
- [WARNING] engine/win32job.js:1198 - bare folder and subfolders accepted --> FIXED (a71b5e0bed, KosmosSandbox\agent-<leaf> only)
- [CONVENTION] no full-uninstall arm for a kept leftover --> FIXED (a71b5e0bed, Windows arm)
- [NIT] duplicate note when the read after fails; refused branch reached only by tests

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32uninstall.js:159 - a non-agent task in KosmosSandbox\ was refused then reported as left, keeping every removal unfinished --> FIXED (f3bb1c9570, a note, never tried)
- [WARNING] engine/win32uninstall.js:837 - settle re-read ignores sandbox tasks --> DEFERRED: plan's finished line now says "there when the removal began"
- [NIT] allowlist leaf alphabet; uncapped done lines (accepted in plan); report order (FIXED f3bb1c9570); guardBoot export

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
- [WARNING] engine/win32uninstall.js:869 - a kept test leftover made the person's removal unfinished --> FIXED (75e6976999, a note with the steps)
- [WARNING] engine/win32uninstall.js:1032 - a live test loses its agents --> DEFERRED: accepted limit in the plan

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/win32uninstall.js:152 - comment claimed every task in the folder --> FIXED (77442900a9)
- [WARNING] .claude/plans/sandboxleft-10190.md:51 - review 2 note contradicted review 4 --> FIXED (77442900a9)
- [WARNING] engine/win32uninstall.test.js:467 - wiring only covered on Windows --> FIXED (77442900a9, confirmed tools/windows-rest.js runs it; stated in plan)
- [NIT] unused left parameter (FIXED); JSDoc English-only (FIXED); export comment (FIXED)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs (2 WARNINGs and 3 NITs duplicate documented limits or earlier items)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/win32uninstall.js:156 | BRANCH | Fail-closed sandbox passed guard | FIXED | 84678f78e6 |
| 2 | 1 | WARNING | engine/win32uninstall.js:163 | BRANCH | Removal not confirmed by a read | FIXED | 84678f78e6 |
| 3 | 1 | WARNING | engine/win32job.js:1205 | BRANCH | English-only gone check | FIXED | 84678f78e6 |
| 4 | 2 | WARNING | engine/win32job.js:1198 | BRANCH | '..' after prefix | FIXED | a71b5e0bed |
| 5 | 2 | WARNING | engine/win32job.js:1198 | BRANCH | Bare folder or subfolder | FIXED | a71b5e0bed |
| 6 | 2 | CONVENTION | engine/win32uninstall.test.js | BRANCH | No kept-leftover arm | FIXED | a71b5e0bed |
| 7 | 3 | WARNING | engine/win32uninstall.js:159 | SELF | Refused task kept removal unfinished | FIXED | f3bb1c9570 |
| 8 | 3 | WARNING | engine/win32uninstall.js:837 | BRANCH | Settle read ignores sandbox | DEFERRED | Plan scope |
| 9 | 4 | WARNING | engine/win32uninstall.js:869 | BRANCH | Kept leftover blocks finish | FIXED | 75e6976999 |
| 10 | 4 | WARNING | engine/win32uninstall.js:1032 | BRANCH | Live test loses agents | DEFERRED | Accepted limit |
| 11 | 5 | WARNING | engine/win32uninstall.js:152 | SELF | Comment wider than code | FIXED | 77442900a9 |
| 12 | 5 | WARNING | .claude/plans/sandboxleft-10190.md:51 | SELF | Plan contradicts review 4 | FIXED | 77442900a9 |
| 13 | 5 | WARNING | engine/win32uninstall.test.js:467 | BRANCH | Wiring Windows-only | FIXED | 77442900a9 |

### NITs (non-blocking, across all iterations)
- Empty KosmosSandbox folder stays (iteration 1, accepted)
- Duplicate note when the read after fails (iterations 2, 6)
- Leaf denylist rather than allowlist (iteration 3)
- One done line per leftover, uncapped (iteration 3, accepted)
- guardBoot export widens the surface (iterations 3, 5, 6)

### Strengths (across all iterations)
- Removal confirmed by the read uninstall already makes, locale-independent, pinned by a SUCCESS-but-still-listed case
- No new schtasks query; existing call sequences unchanged
- Two-layer path guard with 12 hostile shapes and a zero-call assertion
- Every sandbox arm has a product control, including the fail-closed HOME-only case
- Each guard perturbed and its test went red

## Restamp after rebase (12-08)

The review above ran on this branch stacked on sandboxfolder-10188 (#10188), so its hash covered both pieces.
#10188 has since merged to main through its own review, and this branch was rebased onto main. `git range-diff`
shows every one of this branch's 8 commits identical (`=`) to the reviewed ones: rebased clean, no line changed.
Only the hash is restamped, over this branch's own diff against main.
