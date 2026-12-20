---
pre_challenge: true
method: challenge-loop
branch: outputline-11609
diff_hash: 361ee37237f4755f0248ef1afecd85bd684c8f70269cc973cbcd90af10c36447
validation: passed
subdir_audit: passed
timestamp: 2026-12-20T23:36:37Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 4 (0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 11 NITs)
**Fixed:** 4 | **Deferred:** 0 | **Asked (awaiting user):** 0

Initial validation (6.0) on beed7b5378: 928 pass, 0 fail, audit clean.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/releasenotes.js:166 - outputByVersion grouped by neighbouring notes, so a version split around another could read as checked and print "none" with one note unchecked --> FIXED (commit e6735205f2): grouped by version; new test fails on the old code
- [WARNING] docs/releasing.md - release writers were never told about `output` --> FIXED (commit e6735205f2)
- [NIT] engine/releasenotes.js:166 - `changed: []` must be read beside `checked`
- [NIT] engine/releasenotes.js:182 - a title with `;` or `(` makes the text line ambiguous
- [NIT] tools/whats-new-pool.js:121 - strict command regex; the same command may repeat across items

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/releasenotes.js:183 - "Command output changed: none" reads as a claim about the release, but covers only the notes; a change with no note is not in it --> FIXED (commit 965f2085d3): wording "per these notes", doc sentence asking for a note (notesOnly), plan weakest premise updated
- [NIT] engine/releasenotes.js:196 - a split version repeats its line (raised as a WARNING in iteration 3)
- [NIT] engine/releasenotes.js:184 - text line ambiguous on titles; --json is the parseable path (doc comment now says so)
- [NIT] tools/whats-new-pool.js:121 - refusal message did not say flags are not allowed (message now says so)
- [NIT] engine/releasenotes.js:129 - readNotes accepts an empty string in output

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (grouping by version)
- [WARNING] engine/releasenotes.js:195 - format printed a split version's line under every block of it --> FIXED (commit 5b5b1bdb77): line only after the version's last note; new exact-text test fails on the old code
- [NIT] engine/releasenotes.js:206 - title ambiguity (doc already points to --json)
- [NIT] engine/releasenotes.js:131 - readNotes looser than the pool check, same as restart
- [NIT] engine/releasenotes-output-11609.test.js:63 - interleaved test did not pin the repeat (now pinned by the iteration 3 test)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] engine/releasenotes.js:143 - source-checkout path reads the pool without readPool's check; a non-array output stays unchecked (safe direction)
- [NIT] engine/releasenotes-output-11609.test.js:74 - `|| ''` fallback could make one assertion vacuous; the next test pins exact text
- [NIT] engine/releasenotes-output-11609.test.js:121 - damaged-file test tries only a string output, not [5]
- [NIT] engine/releasenotes.js:186 - the line shares the bullets' two-space indent
- [NIT] engine/releasenotes.js:52 - a note wrongly tagged to one platform can leave another platform saying none; pre-existing platform semantics, named in the plan

Final validation (6j) on 5b5b1bdb77: 940 tests, 939 pass, 0 fail, 1 skipped; audit clean.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/releasenotes.js:166 | BRANCH | grouping by neighbour can launder an unchecked note | FIXED | e6735205f2 |
| 2 | 1 | WARNING | docs/releasing.md | BRANCH | release writers not told about output | FIXED | e6735205f2 |
| 3 | 2 | WARNING | engine/releasenotes.js:183 | BRANCH | "none" read as covering the whole release | FIXED | 965f2085d3 |
| 4 | 3 | WARNING | engine/releasenotes.js:195 | BRANCH | split version repeats its line | FIXED | 5b5b1bdb77 |

### NITs (non-blocking, across all iterations)
Listed per iteration above (11 in all); none changes what an agent is told about a checked version.

### Strengths (across all iterations)
- "none" needs every note of the version to carry an array output; any unmarked note makes the version claim nothing (all four reviewers, inputs tried)
- Existing readers unaffected: Mac and Windows CLIs share render(); --json only adds outputByVersion; the window copies none of the field
- Pool-check refusals each paired with passing controls; end-to-end test through install/kosmos, including a damaged built file refused
