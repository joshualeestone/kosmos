---
pre_challenge: true
method: challenge-loop
branch: attach-8046
diff_hash: 2641cb88dfb295641200f34bf44468b0d37f655ee45eb3fa74f030a77d02fea0
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T14:02:13Z
iterations: 17
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 17
**Converged:** Yes (iteration 17: zero new BLOCKER, WARNING or CONVENTION findings)
**Total findings:** 107 raw (0 BLOCKERs, 38 WARNINGs, 3 CONVENTIONs, 66 NITs), many repeated across rounds
**Fixed:** every WARNING that named a code or wording defect | **Deferred:** the untested-wiring WARNING (repeated), with the reasons below | **Asked (awaiting user):** 0

Diff base note: the hash is over origin/main...HEAD, as the pre-challenge-gate hook computes it, so it
covers the android-shell-8046 base the branch sits on. The reviewed change is the 20 commits over
origin/android-shell-8046 (b95dee5067): FileChooserLogic.kt, BoardChromeClient.kt, MainActivity.kt
(3 lines), FileChooserLogicTest.kt, OpenableDocumentTest.kt and the plan.

Final validation (6j) at 6961ef5b19 on a clean tree: validation helper PASSED (pre-pr, 485 tests,
484 pass, 0 fail, 1 skipped, through the heavy queue), subdir CLAUDE.md audit rc 0. Gradle
`:app:testDebugUnitTest` at 6961ef5b19: 229 tests, 0 failures (FileChooserLogicTest 15,
OpenableDocumentTest 5).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] plan:49 nothing had compiled the wiring yet --> FIXED (gradle run through the heavy queue; Kotlin nested-comment break found and fixed, 2e9a3ac207)
- [WARNING] BoardFileChooser.kt:69 Android-facing wiring untested --> DEFERRED: Compose launcher registration needs a device or instrumented test; recorded as cannot-verify, owned by Sub-Zero and Raiden (no emulator without them)
- [WARNING] FileChooserLogic.kt:13 claimed the board's type check refuses a picture; the save does --> FIXED (2f3ec206f6)
- [NIT] native JS dialogs side effect --> FIXED (documented, 2f3ec206f6)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (wiring untested)
- [WARNING] BoardFileChooser.kt:23 activity recreation drops the pick --> FIXED as a documented known limit (b910353106)
- [WARNING] FileChooserLogic.kt:121 "false means the WebView settles it" reasoned, not measured --> FIXED (labelled reasoned, b910353106; later removed by show() always returning true, d2a18dc7e8)
- [WARNING] FileChooserLogic.kt:128 isMediaType accepted */png --> FIXED (malformed tokens open the unfiltered picker, b910353106)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above
- [WARNING] FileChooserLogic.kt:17 "a wrong file is noticed" rationale wrong about the board --> FIXED (108f377068)
- [WARNING] FileChooserLogicTest.kt:14 inputs hand-copied, not read from web/index.html --> FIXED (drift guard theBoardsInputsHaveNotChanged reads index.html, 108f377068)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 1 of the above
- [WARNING] BoardFileChooser.kt:40 dispose leaves a chooser waiting --> FIXED (DisposableEffect answers null, a5fe3a82fb)
- [WARNING] BoardFileChooser.kt:47 mode mapping untested --> FIXED (pickerFor takes the WebView's own values, a5fe3a82fb)
- [WARNING] FileChooserLogicTest.kt:19 multiple hard-coded --> FIXED (guard reads multiple, a5fe3a82fb)
- [CONVENTION] MainActivity.kt:160 trailing comment --> FIXED (a5fe3a82fb)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] BoardFileChooser.kt:26 known limits named only rotation --> FIXED (memory pressure named, e4541edf09)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (Compose part untested)
- [WARNING] BoardFileChooser.kt:43 folder mode and capture --> FIXED (documented limit, d2a18dc7e8)
- [WARNING] FileChooserLogic.kt:128 return-false path unmeasured --> FIXED (show always returns true, d2a18dc7e8)
- [WARNING] FileChooserLogic.kt:22 picture inputs lose exact type restriction --> FIXED (named as the weakest part with the rejected alternative, d2a18dc7e8)
- [CONVENTION] file named BoardFileChooser.kt for rememberBoardChromeClient --> FIXED (renamed BoardChromeClient.kt, d2a18dc7e8)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] BoardChromeClient.kt:45 OpenDocument adds no CATEGORY_OPENABLE (virtual files) --> FIXED (Openable contracts + Robolectric OpenableDocumentTest with stock control, b1b5e13827)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved):** 2 (wiring untested; exact picture types)
- [WARNING] BoardChromeClient.kt:52 photo pickers fall back to plain ACTION_OPEN_DOCUMENT --> FIXED (openable() wraps the fallback too, 2fe4c24906; Launchers restored 247b805dc7)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] FileChooserLogic.kt:73 SVG gives an empty photo picker --> FIXED (PHOTO_TYPES, 4cf090daa7)
- [WARNING] OpenableDocumentTest.kt:43 OpenablePhotos never built --> FIXED (4cf090daa7)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2 of the above
- [WARNING] BoardChromeClient.kt:55 dispose answer on recreation --> FIXED (documented, e700e98b14)
- [WARNING] FileChooserLogic.kt:56 PHOTO_TYPES unmeasured --> FIXED (labelled reasoned, kept to plain types, e700e98b14)
- [WARNING] OpenableDocumentTest.kt:44 fallback claim not exercised --> FIXED (SDK 29 test with stock control, 238e4c43b8)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] FileChooserLogic.kt:57 non-reported spellings (image/jpg) filter to nothing --> FIXED (ALIASES, b8993d6140)

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (pick lifecycle untested)
- [WARNING] BoardChromeClient.kt:45 contracts rebuilt each recomposition --> FIXED (remembered, 302880ba3a)
- [WARNING] BoardChromeClient.kt:55 late answer may throw on dispose --> FIXED (302880ba3a, hardened 0d2fde0547)

#### Iteration 13
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] OpenableDocumentTest.kt:44 photo half cannot fail --> FIXED (SDK_INT 29 fallback test, 238e4c43b8; control recorded e8afe4aa2f: wrap removed, 5 run, 1 failed, restored)

#### Iteration 14
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] FileChooserLogic.kt:150 begin() can throw through a refused callback --> FIXED (OneAnswer drops a refusal, tested, 0d2fde0547)
- [WARNING] OpenableDocumentTest.kt:52 photo branch only asserted loosely --> FIXED (asserts ACTION_PICK_IMAGES and type, 0d2fde0547)

#### Iteration 15
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] plan:57 says a late answer is logged; code did not log --> FIXED (OneAnswer refusal hook logs, 1844ec0255)

#### Iteration 16
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved):** 3 (dispose path untested; one picker at a time; guard quoting)
- [WARNING] FileChooserLogic.kt:86 GIF over the save cap on picture inputs --> FIXED (documented as the board's behaviour, same as desktop, 6961ef5b19)
- [WARNING] FileChooserLogicTest.kt:49 guard missed single-quoted or bare type=file --> FIXED (regex widened, 6961ef5b19)
- [CONVENTION] plan claims vs code --> FIXED (header wording, 6961ef5b19)

#### Iteration 17
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger (deduplicated)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1,2,6,8,12,16 | WARNING | BoardChromeClient.kt | BRANCH | Compose wiring, dispose answer and device behaviour untested | DEFERRED | needs a device; cannot-verify owned by Sub-Zero and Raiden; named in the KDoc |
| 2 | 6,8,16 | WARNING | FileChooserLogic.kt | BRANCH | picture inputs open the photo picker for all images; HEIC refused at save | FIXED (documented) | weakest part named; post-pick check is a product call, card follow-up |
| 3 | 7,8,13 | WARNING | BoardChromeClient.kt | BRANCH | CATEGORY_OPENABLE missing on document and fallback intents | FIXED | b1b5e13827, 2fe4c24906, 238e4c43b8 |
| 4 | 14,15 | WARNING | FileChooserLogic.kt | SELF | refused callback could break begin()/dispose; not logged | FIXED | 0d2fde0547, 1844ec0255 |
| 5 | 9,11 | WARNING | FileChooserLogic.kt | BRANCH | unindexed types and alias spellings | FIXED | 4cf090daa7, b8993d6140 |
| 6 | 7,16 | NIT/WARNING | FileChooserLogic.kt | BRANCH | one picker at a time assumption | FIXED (documented) | KDoc on OneAnswer |

### NITs (non-blocking, deferred to the PR follow-ups)
- [NIT] BoardChromeClient.kt:40 other WebChromeClient defaults beyond native dialogs (iteration 17)
- [NIT] FileChooserLogic.kt:164 an accept token with parameters passes through as a filter (iteration 17)
- [NIT] BoardChromeClient.kt:59 rememberUpdatedState around remembered launchers is redundant (iterations 13, 16, 17)
- [NIT] BoardChromeClient.kt:88 the queries-entry likelihood is reasoned (iteration 17)
- [NIT] FileChooserLogicTest.kt:45 the guard's strings are not fed into theBoardsOwnInputs (iterations 5, 8, 14, 17)

### Strengths (across all iterations)
- The decisions live in a pure object with JVM tests; MainActivity changes by three lines.
- The page's callback is answered exactly once on every path, including a refusing callback, and show() never returns false.
- Two controls were run and reverted: one accept changed fails only the drift guard; OpenablePhoto's wrap removed fails only the fallback test (5 run, 1 failed).
