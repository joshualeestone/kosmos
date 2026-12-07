---
pre_challenge: true
method: challenge-loop
branch: exportzips-10157
diff_hash: d26bc1ab4801dc9b4238e9498b5412760227e54c711f480a66e9d5d4d9c11fb6
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T10:08:09Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No (stopped at the operator's review cap after iteration 8: the PM's standing rule, 17:47 CST 12-05, is a cap of 8 rounds unless a BLOCKER is open. Round 8 found wording only and two deferrals of points already decided.)
**Total findings:** 14 actionable (0 BLOCKERs, 14 WARNINGs, 0 CONVENTIONs), plus NITs listed below
**Fixed:** 10 | **Deferred:** 4 | **Asked (awaiting user):** 0

Reviewers saw only this branch's own change (base origin/exportdata-10088, Kitty's #10136, reviewed on its own PR). The diff hash is against origin/main, as the gate computes it.

Validation: passed on 96e3d8eea6 (pre-pr selection, 2,440 tests, 0 fail; subdir audit clean). Each new rule was switched off once and its test seen red: bytes check, place check, skip dirs, waiver everywhere, recorded projects (2 fail), recorded agents (2 fail), the size fallback (1 fail).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/dataexport.js:244 - LEFT-OUT.txt opened "Credentials are never included", now false --> FIXED
- [WARNING] engine/dataexport.js:11 - module header said the export is exactly a backup --> FIXED
- [WARNING] engine/dataexport.js:141 - "text is never carried unscanned" is stronger than a first-bytes check --> FIXED (wording, plan names it accepted, a test pins it)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/dataexport.js:112 - comment claimed the rule follows the pages; it judges the path's shape --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/dataexport.js:127 - an unrecorded folder in projects/ counted as a project page --> FIXED (recorded projects only)
- [WARNING] engine/dataexport.js:245 - the round-1 header sentence read as if credential-named zips were kept --> FIXED (deleted)
- [WARNING] engine/dataexport.js:339 - LEFT-OUT.txt sized in UTF-16 units --> DEFERRED: not so, the text is a UTF-8 Buffer before sizing; a non-ASCII test pins it

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/dataexport.js:112 - a Files folder under workers that is no agent's counted --> FIXED (recorded agents only)
- [WARNING] engine/dataexport.js:150 - first-bytes rule keeps prefixed text --> DEFERRED: duplicate of iteration 1's accepted case
- [WARNING] engine/dataexport.js:246 - a text .zip is listed then left out, slightly overcounting --> DEFERRED: errs toward refusing early; the file is named

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/dataexport.js:211 - kept zips could push an export over the limit and refuse it whole --> FIXED (they are left out and named instead)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/dataexport.js:226 - the size fallback's wording was broader than the name-waived files it covers --> FIXED (wording)
- [WARNING] engine/dataexport.js:331 - its LEFT-OUT reason did not fit a text .zip --> FIXED (wording)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/dataexport-10157.test.js:377 - a summary assertion that could not fail --> FIXED (summary reads the same limits; the test checks its answer, with a control)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupscan.js:222 - compressed() is wider than zip/Office/PDF --> DEFERRED: stated in the plan (iteration 5) and within the accepted exposure
- [WARNING] engine/dataexport.js:145 - agents/<id> relies on rootsFor building only recorded agents --> DEFERRED: that is rootsFor's contract, unchanged here
- [WARNING] plan - quoted a heading the code does not ship --> FIXED
Stopped here: wording only, at the cap of 8.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/dataexport.js:244 | BRANCH | false credentials line | FIXED | 6cb56d2c58 |
| 2 | 1 | WARNING | engine/dataexport.js:141 | BRANCH | never-text overclaim | FIXED | 6cb56d2c58 |
| 3 | 3 | WARNING | engine/dataexport.js:127 | BRANCH | unrecorded project folder | FIXED | 2f9e770718 |
| 4 | 3 | WARNING | engine/dataexport.js:339 | BRANCH | UTF-16 size | DEFERRED | not a defect, pinned |
| 5 | 4 | WARNING | engine/dataexport.js:112 | BRANCH | unrecorded workers folder | FIXED | fe3e6b8aa6 |
| 6 | 5 | WARNING | engine/dataexport.js:211 | BRANCH | zips refuse whole export | FIXED | 541f803ca6 |
| 7 | 7 | WARNING | engine/dataexport-10157.test.js | SELF | vacuous assertion | FIXED | d6309b81d9 |

### NITs (non-blocking, across all iterations)
- [NIT] a temp copy of a compressed name passes on a Files page (iteration 1)
- [NIT] the summary sentence is broader than the rule at the edges (iterations 1, 3, 5, 7)
- [NIT] the snapshot record ternary duplicates its literal (iterations 2, 8)
- [NIT] recordedIn uses the module fs, not the injected one (iteration 7)
- [NIT] LIST_SKIP_DIRS exported as a live Set (iteration 7)
- [NIT] all name-waived files drop together under size pressure (iteration 7; plan's Size section)

### Strengths (across all iterations)
- The weekly backup is unchanged: nothing it calls passes the option, and a test checks both arms (all iterations)
- Only the compressed-name rule is waived, by identity, at the walk, the near check, the read and the write (all iterations)
- Every test carries a control that can come out the other way (all iterations)

### Rebase after #10136 merged (12-06 04:1x CST)
The base (#10136) merged into main, so the branch was rebased onto main and retargeted. `git range-diff` shows all 10 commits patch-identical (`=`); no code changed. The hash was 48101ca4462e82cb against the stacked base and is now d26bc1ab4801dc9b against main.
