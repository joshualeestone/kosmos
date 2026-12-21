---
pre_challenge: true
method: challenge-loop
branch: dropswitch-11207
diff_hash: 113c248127eab4707ce026218ffa8c6eff4b1827b5f818ac49e6bdaf13c2cadf
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T14:03:10Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 0 WARNINGs, 0 NITs.
**Fixed:** 0 | **Deferred:** 0 | **Asked (awaiting user):** 0

A clean revert of #11210's two code commits (c8a14531a7, bce4a2b246): the marketplace switch leaves Settings > Advanced before it ships. Validation PASSED (5,067 pass, 0 fail, 6 skipped; 608 files and the gates). The marketplace browser check passed (591, chromium and webkit), the tree guards passed (6,702 pass, 0 fail, 708 files), the marketplace and switch unit tests passed (23 of 23), and the browser-check surface gate passes with two per-check trailers.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0 of the above
- The reviewer read the whole branch against both original commits hunk by hunk, searched the whole worktree for every name and label the switch used (with origin/main as the control, where all are found), confirmed marketRead, MARKET_SEEN, SEEDED_STALE and MARKET_ON are still declared and used, that GET and PUT /api/marketplace-setting and `kosmos marketplace on|off` stay, and that all three inline scripts parse (a broken copy fails the same check).
**Converged**, no findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|

### Strengths
- The removal is the exact inverse of the two commits that added the switch, so nothing else in New Agent or the marketplace moves.
- The terminal command and the endpoints stay, so anyone who needs the marketplace off still has a way.
