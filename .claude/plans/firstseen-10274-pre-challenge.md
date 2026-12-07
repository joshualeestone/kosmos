---
pre_challenge: true
method: challenge-loop
branch: firstseen-10274
diff_hash: 4b03b3837c1a655d7f64791531e6d6e6ac53e0f5b80501ed568e0eff8074c9aa
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T01:19:19Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8: 0 BLOCKERs, 0 WARNINGs)
**Total findings:** 46 (0 BLOCKERs, 21 WARNINGs, 2 CONVENTIONs, 23 NITs)
**Fixed:** 30 | **Deferred:** 6 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 5 NITs
- [WARNING] an edited file no longer rose (sort on first seen alone) --> FIXED 4472597aa (later of first seen and modified)
- [WARNING] incomplete walks never pruned, so deep projects grew to MAX_NAMES --> FIXED 4472597aa (prune per folder read in full)
- [WARNING] old files first reached by the walk read as new --> FIXED 4472597aa (stamp 0 outside folders read in full before)
- [WARNING] project ids are reused --> FIXED 4472597aa (removeProject from projects.remove)
- [CONVENTION] records.fsync-5434 writer list --> FIXED 4472597aa
- [NIT] x5 (cache key, clock, test controls, MAX_NAMES comment) --> FIXED 4472597aa / be35708cd

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] a repointed folder stamped everything new --> FIXED be35708cd + cd5c8ac83 (root in the record)
- [WARNING] a file missing for one look comes back new --> DEFERRED: stated as a limit in the plan
- [WARNING] repaint stamp misses an order-only change --> NO CHANGE: measured, the stamp hashes rows after the sort; a mutant without any change keeps the pinning test green
- [NIT] x5 (dead write in a test, titles, concurrency, clock base) --> FIXED be35708cd or noted

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] names under deleted folders never pruned --> FIXED 65f74566e (dirsSeen, folderGone)
- [WARNING] an unusable record fell back for good --> FIXED 65f74566e (started again)
- [WARNING] no route test --> FIXED 65f74566e (server.firstseen-10274.test.js)
- [WARNING] edited-file test raced a coarse clock --> FIXED 65f74566e
- [NIT] x2 (any ?limit=, plan limits) --> FIXED 65f74566e

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] test compared a JS realpath with the native one (Windows 8.3) --> FIXED 8f52ecd94
- [NIT] listFiles docblock --> FIXED 8f52ecd94
- [NIT] stamp copies the record each poll; a failing save retries each poll --> DEFERRED: cost only, never order or rows

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] a newcomer stamped at discovery outranked a file edited after it arrived --> FIXED 7aaae24d9 (previous look's time), then REVERSED in iteration 7 by decision (see there)
- [WARNING] names in a folder never read in full could pass MAX_NAMES --> FIXED 7aaae24d9 (absent 0-stamped names dropped)
- [NIT] x3 (sub-ms tie, a long line, plan wording) --> FIXED 7aaae24d9 / 6562e4ad5

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] `last` moved only on saving looks --> FIXED d34a3e650, later superseded (last removed in iteration 7)
- [WARNING] 10 tied newcomers in 9 slots made a test order-dependent --> FIXED d34a3e650
- [NIT] now after the walk; future last; comments x2 --> FIXED d34a3e650

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] a failed READ of the record wiped it --> FIXED 6562e4ad5 (null for that look, left as it is)
- [WARNING] saved stamps ahead of the clock never pulled back --> FIXED 6562e4ad5
- [WARNING] the previous-look stamp hid a newcomer behind edits made while nobody looked (the card's own case) --> FIXED 6562e4ad5 by DECISION: back to Splinter's ruling, stamped when a listing runs; last removed (record v4); the iteration 5 concern is the smaller cost and is a stated limit; decision on the card
- [NIT] x2 (a doubled look in an assertion message, JSDoc) --> FIXED 6562e4ad5

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
- [NIT] a comment's "never" overstated; a long line; plan omitted `now` --> FIXED (comments only, this head)
- [NIT] the orders-only test checks rows, not ghost ordering --> DEFERRED: adequate for its claim; ordering is covered elsewhere
**Converged** - no new BLOCKERs, WARNINGs or CONVENTIONs.

### Final Ledger

| # | Iter | Category | Area | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | sort key | BRANCH | edited file no longer rose | FIXED | 4472597aa |
| 2 | 1 | WARNING | prune | BRANCH | deep projects never pruned | FIXED | 4472597aa |
| 3 | 1 | WARNING | stamp | BRANCH | first-reached old files read new | FIXED | 4472597aa |
| 4 | 1 | WARNING | remove | BRANCH | reused project ids | FIXED | 4472597aa |
| 5 | 2 | WARNING | root | BRANCH | repointed folder all new | FIXED | cd5c8ac83 |
| 6 | 2 | WARNING | prune | BRANCH | one-look absence reads new | DEFERRED | stated limit |
| 7 | 3 | WARNING | prune | BRANCH | gone folders never pruned | FIXED | 65f74566e |
| 8 | 3 | WARNING | read | BRANCH | permanent fallback | FIXED | 65f74566e |
| 9 | 3 | WARNING | tests | BRANCH | no route test | FIXED | 65f74566e |
| 10 | 4 | WARNING | tests | BRANCH | Windows realpath | FIXED | 8f52ecd94 |
| 11 | 5 | WARNING | bound | BRANCH | MAX_NAMES reachable | FIXED | 7aaae24d9 |
| 12 | 6 | WARNING | tests | BRANCH | tied newcomers | FIXED | d34a3e650 |
| 13 | 7 | WARNING | read | BRANCH | read error wiped record | FIXED | 6562e4ad5 |
| 14 | 7 | WARNING | clock | BRANCH | future stamps kept | FIXED | 6562e4ad5 |
| 15 | 7 | WARNING | stamp | BRANCH | previous-look stamp hides newcomer | FIXED | 6562e4ad5, decision on card |
| 16 | 4 | NIT | cost | BRANCH | copy per poll, retry per poll | DEFERRED | cost only |

### Strengths (across all iterations)
- The record only orders: rows, total, names and the repaint stamp come from the walk; any trouble returns null and the list keeps the modified-time order.
- A folder counts as read in full only when its read reached the end; a budget cut or read error never prunes a stamped name.
- The route turns the order on only for the tile (no ?limit=); View All, iOS, an agent's Files, the room valve and find are untouched.

### Evidence
- engine/firstseen-10274.test.js 19 pass; server.firstseen-10274.test.js 1 pass; engine/projects.test.js 167, server.test.js 370, records.fsync-5434 4, web.files-sort-8627 6, find-9488 11, all 0 fail (run from the worktree).
- Mutants, each on a copy, never the worktree: ignoring the record, first seen alone, every new name stamped now, prune regardless of folder, no removeProject, no root check, no folderGone, keep absent 0 names, a cut-short folder counted as full, route never or always passing firstSeen, a broken record kept, an earlier stamp (now - 1 h), no clock clamp, a read error treated as a reset: each reds the test that guards it.
- pre-pr at 6562e4ad5 (turn 19:17:17 CST, after the commit): PASSED, 119 test files and the gates. The head since then changes comments and the plan only (no code line).
