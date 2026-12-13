---
pre_challenge: true
method: challenge-loop
branch: dayfix-10972
diff_hash: 1310534a77c93a13f22d4ec6818d1a26fcbe7b11d9fdf2c80139171ef87028c5
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T02:12:57Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Round 4 (whole branch, Sonnet, after round 3 on Opus) found no BLOCKER and no WARNING.
**Total findings:** 1 BLOCKER, 5 WARNINGs and 14 NITs across rounds 1 to 4
**Fixed:** the BLOCKER, every WARNING and 7 NITs | **Kept, with reasons:** the rest (below)

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 6 NITs
- [BLOCKER] PowerShell ends a single-quoted string at U+2018 to U+201B, so a title holding one ran a command from the printed line in pwsh (measured) --> FIXED: those titles get the title-and-shape form.
- [WARNING] a fix worked out from older words could overwrite a newer title --> FIXED: expect_sentence, refused with 409 inside setText's write; browser arm F6 fails without it (mutant run).
- [WARNING] control characters came out changed or raw --> FIXED: no fix offered for a title holding one.
- NITs: focus after the fix, the unsaved-rule case, double press, task show's whitespace --> FIXED. A CLI backslash case --> ADDED. The per-request closure in server.js --> KEPT (negligible).

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 4 NITs
- [WARNING] Windows PowerShell 5.1 drops or doubles a " or \ handing an argument to a program --> FIXED: those titles get the title-and-shape form.
- NITs: separators and lone surrogates --> FIXED (no fix offered); task show's prefix strip --> FIXED (titleFixBody); a leading dash --> FIXED (the shape form); the masked-sentence worry --> KEPT (the list sends the stored sentence).

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
- [WARNING] an agent was offered an edit setText refuses for the person's words --> FIXED: the line says to ask the person (personWordsOf mirrors the refusal); an agent-made task keeps the command (control).
- [WARNING] the shape in double quotes would expand a $ --> FIXED: "quoted for your shell".
- NITs: the leading-dash comment --> FIXED; the edit form and the button --> FIXED (hidden while the form is open, F8); task show's project id --> FIXED (scrubbed).

#### Iteration 4 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 4 NITs
- Mixed-case day names come out lower case --> KEPT: harmless and rare.
- ! history expansion in an interactive shell --> KEPT: the line is read by agents, whose shells are not interactive.
- "ask the person" also shown to the person at their own terminal --> KEPT: still true, and the page button does it.
- A cmd.exe shim on Windows --> CHECKED, none: kosmos.ps1 hands the arguments to node through an argv file.

### Validation
- engine/dayfix-10972.test.js 7/7; server.task-repeat-4787 and cli.task-reviewer-4787 pass; the 17 test files naming setText or the text route pass (271); every web.* test passes (4412, 5 skipped).
- Browser check render-dayfix-10972 (F1 to F8, light 1400 and dark 390) passes and fails against main's page; each surface-matched check ran on this branch (see the commit trailers).
