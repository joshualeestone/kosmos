---
pre_challenge: true
method: challenge-loop
branch: captionui-10470
diff_hash: 45fbe7cbe00c57feeba984c58ac4f2ce53a1a0b9546c293a7b58923acdd25c19
validation: passed
subdir_audit: passed
timestamp: 2026-12-26T18:35:48Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 11 (0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 9 NITs)
**Fixed:** 2 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [NIT] ios/KosmosUITests/AttachedPreviewUITests.swift:55 - typeText straight after tap with no keyboard wait; watch the first CI run.
- [NIT] ios/KosmosUITests/AttachedPreviewUITests.swift:53 - the before-typing assertion adds little; line 67 is the discriminator.
- Its note that autocapitalisation could change a lower-case caption was acted on anyway (commit ae46b0b371): the caption now starts with a capital. That line then had its own rounds (2 and 3).

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (both cited lines predate ae46b0b371, written in the first commit)
- [WARNING] ios/KosmosUITests/AttachedPreviewUITests.swift:61 - the swipe loop checked field.exists at once, so a second flick could reach the chat under a sheet still sliding away --> FIXED (commit 350eda5397): wait up to 5 s for the sheet to go after each swipe.
- [WARNING] ios/KosmosUITests/AttachedPreviewUITests.swift:53 - a "CONTROL" that cannot come out the other way --> FIXED (commit 350eda5397): the assertion and its comment removed.
- [NIT] AttachedPreviewUITests.swift:57 - the stated reason for typing a return was shaky --> the reason comment removed (350eda5397).
- [NIT] plan:17 - "the pattern the other UI tests use" only partly true --> plan line rewritten (350eda5397).
- [NIT] AttachedPreviewUITests.swift:52 - the autocapitalisation comment holds; .autocorrectionDisabled() if a run disagrees --> the unguarded comment removed (350eda5397).

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] ios/tools/ui-sample.sh:261 - joins a half with no Mac run; read the first 1/2 job's time against its 75-minute limit.
- [NIT] .claude/plans/captionui-10470.md:15 - the hardware-keyboard reason conflicts with ui-sample.sh refusing a connected hardware keyboard.
- [NIT] AttachedPreviewUITests.swift:57 - the file-name check after typing does not test the caption.
- [NIT] AttachedPreviewUITests.swift:3 - the class header (pre-existing) says Remove is the only action.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | ios/KosmosUITests/AttachedPreviewUITests.swift:61 | BRANCH | swipe loop could send an extra flick | FIXED | 350eda5397 |
| 2 | 2 | WARNING | ios/KosmosUITests/AttachedPreviewUITests.swift:53 | BRANCH | control that cannot fail | FIXED | 350eda5397 |

### Outstanding questions
None.

### NITs (non-blocking, across all iterations)
- Iteration 1: keyboard focus wait (line 55); weak before-typing check (line 53, since removed).
- Iteration 3: sizing of 1/2 on its first run (ui-sample.sh:261); hardware-keyboard reason in the plan (plan:15); the file-name check after typing (line 57); the pre-existing class header (line 3).

### Strengths (across all iterations)
- The reopen-and-read design checks the real path, typing to client.caption to the waiting file and back into a fresh sheet, with no test-only hook (iterations 1, 2, 3).
- CI wiring consistent: :2 count, lazyfirst, off ui-not-on-ci.txt; the three shard guards pass 16/16 (iterations 1, 2, 3).
- The plan names its weakest premise and what the test does not cover (iterations 1, 2).
