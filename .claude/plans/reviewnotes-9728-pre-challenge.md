---
pre_challenge: true
method: challenge-loop
branch: reviewnotes-9728
diff_hash: b4d780600840396edd48edf95c245b6e1a4cf80991e61f93ee494ee91e7a6ee1
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T07:55:18Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 15 (0 BLOCKERs, 7 WARNINGs, 0 CONVENTIONs, 8 NITs counted as raised)
**Fixed:** 9 | **Deferred:** 1 | **Asked (awaiting user):** 0

Baseline (6.0): validation and subdir audit passed; plan file written before iteration 1.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/store/listing.md:146 - heading still said "rewritten 2026-10-27" --> FIXED (fe7c33f3b0)
- [WARNING] ios/store/README.md:19,32-34,61 - README disagreed with listing.md (deletion "ships in", contact "in the review notes", "draft notes") --> FIXED (fe7c33f3b0)
- [WARNING] ios/store/listing.md:151-153 - "above"/"below" in the notes point at fields not in the file --> FIXED (fe7c33f3b0, the For-us paragraph says where they are)
- [NIT] ios/store/listing.md:148-151 - one long unwrapped line --> FIXED (fe7c33f3b0)
- [NIT] plan - where the paste starts --> left (the intro names it)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/store/README.md:6-9 - "screenshots were not uploaded" beside "approved" --> FIXED (33762499c6, 95ebd95786)
- [WARNING] ios/store/README.md:11-13 - pre-submission heading over a mixed list --> FIXED (33762499c6, dated note)
- [NIT] README item 3 vs notes' "Allow and Deny on a permission question" --> left; raised as an open question in the PR body
- [NIT] "below" likely wrong in App Store Connect --> FIXED in iteration 4 (named in the For-us paragraph)
- [NIT] keep the notes last --> FIXED (33762499c6)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the screenshot line, fix judged inadequate and redone)
- [WARNING] ios/store/README.md:5-8 - screenshot line still read as current --> FIXED (95ebd95786, dated "evening of 11-24, before the submission")
- [NIT] ios/store/privacy-label.md:124 - "from the first build that carries it" --> FIXED (95ebd95786)
- [NIT] heading tense, notes not self-contained --> covered by earlier fixes

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the WARNING: a note added in iteration 2)
- [WARNING] ios/store/README.md:15 - the added note said only item 1 changed, while item 5 was rewritten --> FIXED by deleting the claim (35021e0e3c)
- [NIT] notes call the demo account both "above" and "below" --> FIXED (35021e0e3c, named for the next submission)
- [NIT] "shipped in build 89" without a source --> FIXED (35021e0e3c, cites kosmos #9728)
- [NIT] plan does not say where the API read is --> FIXED (35021e0e3c)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs after dedup; 3 NITs
**Self-generated:** 0
- [WARNING] ios/store/listing.md:156 - a future fix of the above/below slip makes the plan's byte-for-byte claim untrue --> DEFERRED: the plan describes this branch's finished state; the file already says store edits are copied back here, which is the intended divergence path. Same concern as iteration 4's NIT.
- [NIT] the read script is local to the author, not in the repo --> noted in the PR body
- [NIT] README heading and screenshot line --> duplicates of iterations 2 and 3
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/store/listing.md:146 | BRANCH | stale heading date | FIXED | fe7c33f3b0 |
| 2 | 1 | WARNING | ios/store/README.md:19 | BRANCH | README disagrees with listing.md | FIXED | fe7c33f3b0 |
| 3 | 1 | WARNING | ios/store/listing.md:151 | BRANCH | above/below point outside the file | FIXED | fe7c33f3b0 |
| 4 | 2 | WARNING | ios/store/README.md:7 | BRANCH | screenshot line reads as current | FIXED | 95ebd95786 |
| 5 | 2 | WARNING | ios/store/README.md:11 | BRANCH | pre-submission heading | FIXED | 33762499c6 |
| 6 | 4 | WARNING | ios/store/README.md:15 | SELF | added note untrue about item 5 | FIXED | 35021e0e3c (claim deleted) |
| 7 | 5 | WARNING | ios/store/listing.md:156 | BRANCH | plan's byte-for-byte claim after a future edit | DEFERRED | by design, see iteration 5 |

### NITs (non-blocking, across all iterations)
- README item 3 says notification Approve/Deny are hidden; the approved notes mention "Allow and Deny on a permission question" (iteration 2). Open question for the PR, not changed here because the notes must stay a copy.
- asc-reviewnotes.js is local to the author (iteration 5).

### Strengths (across all iterations)
- No credential, demo login or contact entered the repo; the placeholders were removed, not filled (every iteration).
- The only reader of listing.md, check-listing.sh, is unaffected and passes (iterations 1-5).
- The pasted section equals the API read, checked by cmp with a control that fails on one added line (plan).
