---
pre_challenge: true
method: challenge-loop
branch: dlwatch-11750
diff_hash: 8d3682c2ef11116eff5191b51957defc141da1d2af8f96fd1cb532c06f9c9699
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T01:37:30Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the fleet's cap; round 8 found no new actionable finding)
**Converged:** Yes
**Total findings:** 33 (0 BLOCKERs, 17 WARNINGs, 1 CONVENTION, 15 NITs)
**Fixed:** 13 | **Deferred:** 5 (duplicates of recorded residuals) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] native-app/main.swift - access(2) may not see a macOS privacy refusal --> FIXED (e75e130773): the folder is tried with an open
- [WARNING] native-app/main.swift - a writable folder with a slow first byte was failed with a false reason --> FIXED (e75e130773): only a refused folder counts
- [WARNING] native-app/main.swift - cancel after a late finish could leave an unmarked file --> FIXED (e75e130773): the refused-folder rule removes the window; logged if seen
- [NIT] cancel's answer is assumed; [NIT] one look only; [NIT] static var never assigned (made let); [NIT] no EPERM row (added)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 1 of the above (the race the off-main move would open)
- [WARNING] native-app/main.swift - the open on the main queue could hang the window during a privacy question --> FIXED (25a44d8794): off the main queue
- [WARNING] native-app/main.swift - a single snapshot would race once off main --> FIXED (25a44d8794): read again on main before acting
- [WARNING] a writable-folder stall stays silent; EPERM is reasoned --> DEFERRED: recorded in the plan (Rejected, weakest premise)
- [CONVENTION] the plan's test counts unverifiable by the reviewer --> DEFERRED: counts are from runs recorded on the card
- [NIT] a leftover check file unlogged (logged); [NIT] comment order; [NIT] finish-after-all; [NIT] source-only tests

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (strong capture in the iteration 2 closure)
- [WARNING] native-app/main.swift - a place the person picked could be judged refused by a file beside it --> FIXED (6449486df6): only Downloads is watched
- [WARNING] native-app/main.swift - the background closure held the download strongly --> FIXED (6449486df6): weak captures
- [WARNING] native-app/main.swift - a download WebKit drops keeps its entry --> FIXED (6449486df6), later withdrawn in iteration 4
- [NIT] finish-after-all consequence; [NIT] full path in a log (name only); [NIT] hidden file side effect; [NIT] plan count

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (both in iteration 3's let-go branch)
- [WARNING] native-app/main.swift - the let-go branch cleared an entry by address, which a later download can share --> FIXED (7ded8f92c4): branch removed, case named as not covered
- [WARNING] native-app/main.swift - the let-go branch left downloadInfo --> FIXED (7ded8f92c4): same removal
- [NIT] a double cancel answer; [NIT] source-only tests; [NIT] privacy prompt; [NIT] unknown total size

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] native-app/main.swift - a stalled download that finishes after all was left unmarked --> FIXED (03bc3d3232): its place is remembered and it is put back in flight
- [NIT] any errno counted (narrowed in iteration 6); [NIT] test header; [NIT] row breakdown; [NIT] two terminal callbacks

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the broad errno rule written in iteration 5's comments)
- [WARNING] native-app/main.swift - EMFILE, EINTR, EIO counted as a refusal --> FIXED (27f6aa9185): five errnos only, EMFILE control row
- [NIT] not listed as saved (said); [NIT] stalled entry if no answer; [NIT] an unused row (replaced); [NIT] log-path test (tightened); [NIT] size floor

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (iteration 6's set had no positive row per errno)
- [WARNING] native-app/main.swift - no row fails if EACCES leaves the set --> FIXED (4ba0e74b73): one row requires all five and the exact set; a mutation build without EACCES fails exactly that row
- [NIT] map value lifetime (comment); [NIT] stat on main; [NIT] "at least 10s"; [NIT] EROFS gets no offer (as WebKit's own); [NIT] repeated assertion (removed)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2, both recorded residuals: a download WebKit drops (plan, not covered; its premise now also named under weakest premise, ea93dc9489), and finish-after-all after a failure was said (accepted in the plan)
- [NIT] the first-line test could be tighter by index; [NIT] the map comment wording
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | native-app/main.swift | BRANCH | access(2) misses privacy | FIXED | e75e130773 |
| 2 | 1 | WARNING | native-app/main.swift | BRANCH | slow first byte failed | FIXED | e75e130773 |
| 3 | 1 | WARNING | native-app/main.swift | BRANCH | cancel vs late finish | FIXED | e75e130773 |
| 4 | 2 | WARNING | native-app/main.swift | BRANCH | open on main can hang | FIXED | 25a44d8794 |
| 5 | 2 | WARNING | native-app/main.swift | SELF | race once off main | FIXED | 25a44d8794 |
| 6 | 2 | WARNING | plan | BRANCH | writable stall silent; EPERM reasoned | DEFERRED | Recorded in the plan |
| 7 | 2 | CONVENTION | plan | BRANCH | counts unverifiable | DEFERRED | Runs recorded on the card |
| 8 | 3 | WARNING | native-app/main.swift | BRANCH | picked place judged refused | FIXED | 6449486df6 |
| 9 | 3 | WARNING | native-app/main.swift | SELF | strong capture | FIXED | 6449486df6 |
| 10 | 3 | WARNING | native-app/main.swift | BRANCH | dropped download keeps entry | FIXED | 6449486df6, withdrawn 7ded8f92c4 |
| 11 | 4 | WARNING | native-app/main.swift | SELF | entry cleared by shared address | FIXED | 7ded8f92c4 |
| 12 | 4 | WARNING | native-app/main.swift | SELF | downloadInfo left | FIXED | 7ded8f92c4 |
| 13 | 5 | WARNING | native-app/main.swift | BRANCH | late finish unmarked | FIXED | 03bc3d3232 |
| 14 | 6 | WARNING | native-app/main.swift | SELF | any errno counted | FIXED | 27f6aa9185 |
| 15 | 7 | WARNING | native-app/main.swift | SELF | no row per refusal errno | FIXED | 4ba0e74b73 |
| 16 | 8 | WARNING | native-app/main.swift | BRANCH | dropped download unsaid | DEFERRED | Duplicate of #10/#11; plan names it |
| 17 | 8 | WARNING | native-app/main.swift | BRANCH | late finish after failure said | DEFERRED | Duplicate of #13; accepted in the plan |

### NITs (non-blocking, across all iterations)
- Iteration 1: cancel's answer assumed (comment says "if WebKit answers"); one look only (plan); static var made let; EPERM row added
- Iterations 2 to 7: as listed per iteration above
- Iteration 8: first-line test by index; map comment wording

### Strengths (across all iterations)
- The stall fails through the delegate's own didFailWithError, so every existing route (another place, the restart offer, the page's event, the bookkeeping) runs unchanged
- Read again on the main queue after the off-main check; the download is held weakly, so a later one at the same address is never acted on
- A writable folder is never judged stalled; only five errnos count, with an EMFILE control
- Selftest rows each have a control, and a mutation build without EACCES fails exactly the new row
- Validation PASSED at 8d3682c2ef11, audit rc 0
