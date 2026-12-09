---
pre_challenge: true
method: challenge-loop
branch: wnhl-0855
diff_hash: f3cf9e923b00ba0fd8730c0854ffd6b63898ef95aef2d94787aff1324347e130
validation: passed (yarn test:pre-pr on 0738165967 and on the final head; whats-new tests 119/119 and whats-new-check mac and windows on the final head)
subdir_audit: passed
timestamp: 2026-12-09T17:26:38Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 7 (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs)
**Fixed:** 3 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] web/whats-new.json:10 - "Clearer project notices" described an iPhone-only warning change and agent wording, neither visible in the Mac or Windows window --> FIXED f401dc0ee9 (dropped from the pool; reason in the plan's left-out list)
- [WARNING] web/whats-new.json:15 - the team title overstated #10593 (a Qwen team with no account, and an OpenAI model the account cannot run, still leave a project) --> FIXED f401dc0ee9 (reworded)
- [NIT] the Files line is accurate; Windows skips the X_OK check but still names EACCES/EPERM folders
- [NIT] the left-out list is sound

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the team line written in iteration 1)
- [WARNING] web/whats-new.json:11 - the reworded team line still promised every case a lead cannot run, and "now says so" was not new behaviour --> FIXED 49e79671c4 (the line claims only the tested case, no account for the lead, and drops "now says so")
- [NIT] .claude/plans/wnhl-0855.md - the #10117 reason was slightly off: the `kosmos post` hint does reach Mac and Windows --> FIXED 49e79671c4 (the reason now says it changes how agents write, not what the app shows)
- [NIT] the Files line holds for a list with files; an empty list puts the sentence above it (close enough for one line)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [NIT] the #10117 exclusion rests on "agent wording is not guaranteed", which the plan states
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/whats-new.json:10 | BRANCH | project-notices line not visible on Mac/Windows | FIXED | f401dc0ee9 |
| 2 | 1 | WARNING | web/whats-new.json:15 | BRANCH | team title overstated #10593 | FIXED | f401dc0ee9 |
| 3 | 2 | WARNING | web/whats-new.json:11 | SELF | reworded team line still over-broad; "now says so" not new | FIXED | 49e79671c4 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- Files line: Windows skips X_OK, still names EACCES/EPERM (iteration 1)
- Left-out list sound (iteration 1)
- Files line, empty-list placement (iteration 2)
- #10117 exclusion reason (iterations 2 and 3; the plan now states it)

### Strengths (across all iterations)
- The pool diff is exactly what `whats-new-pool.js build` writes: lastProd and lastProdWin to 0.8.54, the 0.8.54 items stamped shown and shipped, the new items pending at ranks 203 and 204 (iterations 1 to 3)
- Each remaining line claims only what its PR tested, on the platforms the window shows (iteration 3)
- No em dash in any spelling and no "~" (iterations 1 to 3)
