---
pre_challenge: true
method: challenge-loop
branch: wnpool-0873b
diff_hash: 51f619407338452365b84a94536b2efd5e2831cc264b5b004d905026f41e8fc2
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T15:30:07Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (iteration 2 raised no BLOCKER, WARNING or CONVENTION)
**Total findings:** 4 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs)
**Fixed:** 2 | **Deferred:** 2 | **Asked (awaiting user):** 0

Final validation: validation_log_run_or_skip PASSED (5159 tests, 0 failed, hash 51f619407338), subdir audit rc 0.
Also: whats-new-pool.js prod-check (pool and prod agree on 0.8.72, Mac and Windows), whats-new-check.js 0.8.73
(3 highlights, mac 3, windows 2), tools.whats-new-pool-5711.test.js 20/20, the six *whatsnew* page tests 0 failed,
render-whatsnew-title-6299, -phone-7839 and -badge-10681 browser checks pass.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] release/whats-new-pool.json:6352 — "sign-in and join codes and invitations" stacks two "and"s --> FIXED (a13bd50c38: "sign-in codes, join codes and invitations")
- [NIT] release/whats-new-pool.json:6352 — "your phone shows when it is on" is true only of the board opened in a phone's browser (#11661, html.kremote) --> FIXED (a13bd50c38: "the board on your phone")

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [NIT] release/whats-new-pool.json:6351 — the new Presenting line overlaps 0.8.72's "codes" --> DEFERRED: the reviewer itself would leave it; "also hides" with the new specifics is the point of the line
- [NIT] .claude/plans/wnpool-0873b.md:25 — "(round 1)" refers to a review this diff does not show --> DEFERRED: harmless, and this proof names the round
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | NIT | release/whats-new-pool.json:6352 | BRANCH | two "and"s in the Presenting line | FIXED | a13bd50c38 |
| 2 | 1 | NIT | release/whats-new-pool.json:6352 | BRANCH | "your phone" reads as the iPhone app | FIXED | a13bd50c38 |
| 3 | 2 | NIT | release/whats-new-pool.json:6351 | SELF | overlap with 0.8.72's "codes" | DEFERRED | intended: also hides, with specifics |
| 4 | 2 | NIT | .claude/plans/wnpool-0873b.md:25 | SELF | "(round 1)" unexplained in the diff | DEFERRED | harmless |

### Strengths (across all iterations)
- Each highlight checked against the merged PRs and web/index.html: the button words "How is it going?" exactly, Talk Mac-only (html.has-hf), Presenting's new blurs (#11720, #11740) and the phone-board sign (#11661), the unread fix (#11762).
- All six cited PRs merged after the 0.8.72 freeze, so nothing repeats 0.8.72.
- The pool follows the tool's rules (icons, lengths, ranks, since); web/whats-new.json rebuilt from scratch is identical to the committed file.
- iPhone-only work (widget, iPhone Talk) is left out, as it ships in the iPhone app's own release.
