---
pre_challenge: true
method: challenge-loop
branch: postattach-11852
diff_hash: f11e3d4e4ef426ddf91e0d9d4444e844115d93335e4c185961f9f21750d46bb3
validation: focused
subdir_audit: passed
timestamp: 2026-12-25T23:43:11Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 24 (1 BLOCKER, 9 WARNINGs, 1 CONVENTION, 13 NITs actioned or recorded)
**Fixed:** 11 actionable (plus 9 NITs taken) | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: focused, per the fleet rule (no whole-suite local run; CI runs the suite). The final sweep ran 118 files (room-text readers, rowFields and attachments users, the by-id read tests, guard, audit, lint, meta and #3628 tests): 3073 tests, 3072 pass, 0 fail, 1 skipped.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js postFileLines: attachments.read walks every owner, so a file held elsewhere could be hashed --> FIXED (49efd34335): owner and scope must be this room
- [WARNING] server.js: 16 MB cap per file, up to 10 files per post --> FIXED (49efd34335): one budget per read
- [WARNING] server.js: statSync with no isFile check, a FIFO could block --> FIXED (49efd34335)
- [WARNING] test: no tests for the cap, catch, legacy single attachment, comma sizes --> FIXED (49efd34335)
- [NIT] C1 controls not flattened --> taken
- [NIT] size from the row vs the file now --> taken (says so)
- [NIT] hard-coded "16 MB" text --> taken (derived)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] test: no --since control on a post with files --> FIXED (39ec161b78); mutant listing files on --since fails it
- [NIT] store-wide walk cost --> raised again in iteration 3 as a WARNING, fixed there
- [NIT] incomplete (cut-short) files not marked --> taken
- [NIT] size mismatch silent when not hashed --> taken
- [NIT] hash is of the stored file, not a smaller delivered copy --> taken (wording)
- [NIT] format characters kept in names --> taken

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js: attachments.read is a store-wide sync walk per file --> FIXED (96ec07fecd): attachments.storedIn looks only in this room's folder
- [NIT] two cases share one wording --> taken ("not found in this room's store")
- [NIT] \p{Cf} strips joiners --> taken (its implementation caused the iteration 4 BLOCKER)
- [NIT] test rewrote the shared message log --> taken (time set on the row)
- [NIT] stat/read window; per-read cap only; 27 MB fixture; silent drop of bad ids --> recorded; the window was fixed in iteration 5

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the BLOCKER: iteration 3's replace-all touched five unrelated \p{Cf} sites)
- [BLOCKER] server.js (fileWord and four task-summary sites): \p{Cf} replaced by a narrower class at five sites outside the card --> FIXED (b466780348): all five back to main's text; diff vs main now touches only the new code
- [WARNING] server.js flat: only bidi and U+FEFF stripped, tag and zero-width characters kept --> FIXED (b466780348): every Cf except U+200C/U+200D; tests for zero-width, tag and joiner; mutant fails
- [NIT] statSync follows links --> taken (lstat, then a single descriptor in iteration 5)
- [NIT] leftover `rec = held` --> taken
- [NIT] storedIn repeats read's name fallback --> recorded

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 3 of the above
- [WARNING] server.js: no test for the link check --> FIXED (ef79af3742); dropping O_NOFOLLOW fails it
- [WARNING] server.js: lstat then readFileSync are separate --> FIXED (ef79af3742): one open (O_NOFOLLOW, O_NONBLOCK), fstat and read through that descriptor, closed in finally; links higher up named as not covered in the plan
- [CONVENTION] plan said not-plain files are listed "as not found" --> FIXED (ef79af3742)
- [NIT] unbounded name length --> taken (160)
- [NIT] no hash cache; storedIn duplication --> recorded

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] inner `n` shadows the forEach index
- [NIT] a cut name has no marker
- [NIT] plan's "2 of the 3 original tests" and sweep line read loosely

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js postFileLines | BRANCH | store-wide read could hash another owner's file | FIXED | 49efd34335 |
| 2 | 1 | WARNING | server.js postFileLines | BRANCH | cap per file, not per read | FIXED | 49efd34335 |
| 3 | 1 | WARNING | server.js postFileLines | BRANCH | no isFile check | FIXED | 49efd34335 |
| 4 | 1 | WARNING | server.postattach-11852.test.js | BRANCH | untested branches | FIXED | 49efd34335 |
| 5 | 2 | WARNING | server.postattach-11852.test.js | BRANCH | no --since control | FIXED | 39ec161b78 |
| 6 | 3 | WARNING | server.js postFileLines | BRANCH | store-wide sync walk | FIXED | 96ec07fecd |
| 7 | 4 | BLOCKER | server.js fileWord + 4 sites | SELF | unrelated \p{Cf} sites changed | FIXED | b466780348 |
| 8 | 4 | WARNING | server.js flat | SELF | tag and zero-width characters kept | FIXED | b466780348 |
| 9 | 5 | WARNING | server.js postFileLines | SELF | link check untested | FIXED | ef79af3742 |
| 10 | 5 | WARNING | server.js postFileLines | SELF | check and read separate | FIXED | ef79af3742 |
| 11 | 5 | CONVENTION | .claude/plans/postattach-11852.md | SELF | plan wording did not match code | FIXED | ef79af3742 |

### NITs (non-blocking, recorded)
- storedIn repeats read's safeName/storedAsIs fallback (iterations 4, 5)
- no hash cache across reads; the plan names a hash stored at upload as the later fix (iterations 3, 5)
- inner `n` shadows the forEach index (iteration 6)
- a cut name carries no marker (iteration 6)
- plan's test-count wording is loose (iteration 6)

### Strengths
- Only the one-post read changes; plain and --since reads have controls that fail if files leak into them
- The lookup is confined to the room's own folder, so a foreign id never gets another owner's file hashed
- One descriptor per file, always closed, with a shared 16 MB budget per read
- Names are flattened and JSON-quoted, so a name cannot forge a room line or the "Read by id:" head
- Both CLIs print the board's text unchanged, so Mac and Windows get the lines with no CLI change
