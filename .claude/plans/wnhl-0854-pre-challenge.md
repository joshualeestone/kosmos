---
pre_challenge: true
method: challenge-loop
branch: wnhl-0854
diff_hash: 0714e088178d8108ed9091aa9fb8b5852c6a28c4711b538028fd8c996cd574ea
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T05:52:33Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (iteration 4 raised no BLOCKER, WARNING or CONVENTION)
**Total findings:** 6 (0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs, plus NITs below)
**Fixed:** 6 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: yarn test:pre-pr (tools/pre-pr.sh) PASSED, 569 test files and the gates, 4783 pass, 0 fail, queue rc=0.
whats-new-check.js 0.8.54 passes for mac and windows after every round; whats-new-pool.js build rc=0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] release/whats-new-pool.json (trust item) — "not asked again for 30 days" is too broad: some routes still ask for a fresh code --> FIXED (5d28fc92de)
- [WARNING] release/whats-new-pool.json (code history item) — the list also names folders with changes not sent yet --> FIXED (5d28fc92de)
- [NIT] setup shows a choice, not a question --> FIXED (5d28fc92de)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the trust line written in iteration 1)
- [WARNING] release/whats-new-pool.json:5033 — "that browser stays trusted" does not say the computer being shown keeps the trust --> FIXED (e2c1dee499)
- [WARNING] release/whats-new-pool.json:5041 — an updating person never sees first run; the label read as broken grammar --> FIXED (e2c1dee499)
- [NIT] the download row is under Settings, Advanced --> FIXED (e2c1dee499)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (lines rewritten in iteration 2)
- [WARNING] release/whats-new-pool.json (joining item) — an unquoted label runs into the sentence --> FIXED (64c08982f9)
- [WARNING] release/whats-new-pool.json (code history item) — the menu path runs into the sentence, and the line misses that the zip leaves the history out --> FIXED (64c08982f9)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | release/whats-new-pool.json | BRANCH | trust line too broad | FIXED | 5d28fc92de |
| 2 | 1 | WARNING | release/whats-new-pool.json | BRANCH | history list's second case | FIXED | 5d28fc92de |
| 3 | 2 | WARNING | release/whats-new-pool.json:5033 | SELF | who keeps the trust | FIXED | e2c1dee499 |
| 4 | 2 | WARNING | release/whats-new-pool.json:5041 | BRANCH | first run unseen by updaters | FIXED | e2c1dee499 |
| 5 | 3 | WARNING | release/whats-new-pool.json | SELF | unquoted label in sentence | FIXED | 64c08982f9 |
| 6 | 3 | WARNING | release/whats-new-pool.json | SELF | zip leaves history out | FIXED | 64c08982f9 |

### NITs (non-blocking, open)
- [NIT] trust line: "that computer" could be read as the computer the window was opened from; "a window showing another of your computers" is clearer (iteration 4)
- [NIT] trust line: routes held to a fresh 10-minute code (letting in a device, backup routes) still ask; the line is not false (iterations 1, 4)
- [NIT] the download feature itself never had a highlight, so "names" assumes people know the button (iteration 2)
- [NIT] titles could be more specific (iteration 3)

### Strengths (across all iterations)
- Every claim was traced to code: engine/stepup.js 30 days sliding, index.html fr-invited and fedInviteText, exportReposLine and repohistory.js (iterations 1 to 4)
- The pool diff is exactly what the build writes: lastProd and lastProdWin 0.8.53, the four 0.8.53 items shown with their platform stamps (iterations 2, 4)
- The plan leaves out backup and restore items that reach nobody yet, and names its weakest premise (iterations 1, 2)
