---
pre_challenge: true
method: challenge-loop
branch: reactpinci-12074
diff_hash: 3b2217b65b1ef4a60cdc11e3aec95b1bf9967a1237186fe187c914406a064803
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T00:29:12Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (round 2 had no BLOCKER, WARNING or CONVENTION)
**Total findings:** 8 (0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs)
**Fixed:** 2 WARNINGs + 6 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: the repo's own pre-pr gate (`tools/pre-pr.sh`, queued once after the last round): 68 test files and the
browser-check gates, EXIT=0 at 20a92f068b. No subdirectory CLAUDE.md changed.

Between the rounds the branch grew a second change: measuring the check on Linux before allowlisting it showed it
failed whenever it was the first WebKit check in a job (bcmeasure-12074, passes 1 to 5). The check now ends each wait
on two animation frames; round 2 reviewed the whole branch including that change.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/browser-checks.yml: the 13 of 13 record was the macOS nightly job, the check joins the Linux job --> FIXED (874a163c3d): Linux record, fixed check alone x10 (run 53061272787)
- [WARNING] .github/workflows/browser-checks.yml: "a page-wide CSS rule" was wrong; #12050 changed .sbadge-x and an inline svg --> FIXED (874a163c3d)
- [NIT] say "the check passed in 13 runs" --> superseded by the Linux record (874a163c3d)
- [NIT] name the check's fixed 80 to 150 ms sleeps --> FIXED: each now ends on two frames, stated in the check (c1df68c5b9)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the plan's reason for short waits, written by this loop's 874a163c3d)
- [NIT] plan: the reason for short waits was wrong (the page WITH the hold caught up late; a page without it never scrolls) --> FIXED (20a92f068b); the same claim corrected in card comments 8268809969 and 8268983241
- [NIT] check comment mixed measurement and inferred cause --> FIXED (20a92f068b)
- [NIT] allowlist comment said "this script" --> FIXED (20a92f068b): names tools/browser-checks.sh
- [NIT] no "if it goes red with no page fault" rule like the #11576 entry --> FIXED (20a92f068b)
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | .github/workflows/browser-checks.yml | BRANCH | macOS record cited for a Linux job | FIXED | 874a163c3d |
| 2 | 1 | WARNING | .github/workflows/browser-checks.yml | BRANCH | wrong description of #12050's change | FIXED | 874a163c3d |

### NITs (non-blocking, across all iterations)
- "passed in 13 runs" wording (iteration 1), superseded
- name the fixed sleeps (iteration 1), fixed
- plan's short-wait reason (iteration 2), fixed
- measured vs inferred in the check comment (iteration 2), fixed
- name tools/browser-checks.sh (iteration 2), fixed
- take-it-off rule (iteration 2), fixed

### Strengths (across all iterations)
- The recorded Linux runs tested this exact check file (same blob at the run's head; later commits touch comments only) (iteration 2)
- The frame waits do not hide the regression: without the per-row observer the check fails 6 assertions in both engines, controls still pass (iteration 2, reviewer's own mutant)
- Wiring: bc-mac-only.js puts it in the linux list, mac-only.txt does not name it, the #11576 "last nine" count still holds (iteration 2)
