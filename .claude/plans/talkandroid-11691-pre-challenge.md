---
pre_challenge: true
method: challenge-loop
branch: talkandroid-11691
diff_hash: 92aac64fde70710cc1f609bdf550f9c4e646cf75feefb35307e3de4e1a0d5f8a
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T05:06:23Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, alternating Opus and Sonnet, one reviewer at a time, each blind and read-only.
**Converged:** Yes. Round 8 found no BLOCKER and two NITs, both fixed in 22f98d5690.
**Total findings:** 2 BLOCKERs, 18 SHOULD-FIX, about 30 NITs across rounds 1 to 8.
**Fixed:** all BLOCKERs and SHOULD-FIX. NITs fixed except where noted below. | **Deferred:** 0 | **Asked (awaiting user):** 0

**Rebased clean, no line changed:** onto origin/main b0d1eaf517 (which handles a rotation in place, #11678, so Talk now survives one). The changed lines are identical before and after (`git diff -U0` without hunk headers compared equal); only context and line numbers moved, so the hash changed. The tests below were run again on the rebased head.

**Validation (focused, as Splinter asked on 11-30; CI runs the whole suite):**
- `:app:testDebugUnitTest` on `io.kosmos.app.chat.*`, `io.kosmos.app.Chat*` and `io.kosmos.app.*Guard*`: 42 classes, 423 tests, 0 failures, 0 errors on the rebased head (41 and 417 before the rebase; main added ChatRotateFollowTest). The count was read from the JUnit XML, not the exit code.
- TalkLogicTest: 13 tests. TalkDictationTest: 2 tests.
- `:app:assembleRelease -PkosmosNoPush` (R8 and lint, as CI's android.yml runs it): rc 0.
- Node tests that read android/: `android.needswhy-11213`, `android.play-upload-4090` and `tools.no-mac-shell-9889`, 14 of 14 pass.
- No em dash in any changed file (checked by code point).

**Not checked here, and needing a person:** none of this has run on an Android phone. The card stays open until someone holds a three-turn spoken conversation on one, including a permission card, ideally with TalkBack on once.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 5 SHOULD-FIX, 8 NIT. All fixed (22aee276ef).
- [BLOCKER] TalkBack read the bar aloud and the open mic typed it --> FIXED: no live region while the mic is open.
- [WARNING] A stale partial result read as typing; the mic closed during the countdown on Android; stuck "Typing" after a hand send; a quick first press refused for no voice; the voice choice --> FIXED.

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 4 SHOULD-FIX, 6 NIT. All fixed except the cosmetic NITs listed below (d56fba9cfd).
- [BLOCKER] Typed words sent with speech after a tapped permission answer --> FIXED: typed words in the box pause Talk.
- [WARNING] A start before the thread loaded; stale recognizer callbacks; a tight reopen loop; typing then clearing left the mic closed --> FIXED.

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 6 SHOULD-FIX, 6 NIT. All fixed (1352116326).
- [WARNING] TalkBack on a focused line or a changed label; Close did not cancel a waiting start; a late voice ignored; refusal after the mic permission; silent end on leaving; deaf pauses --> FIXED (1.5 s TalkBack wait, fixed semantics while open, refusal first, "Talk ended", one segmented session on Android 13+).

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 1 SHOULD-FIX, 4 NIT. All fixed (fbb93554ff).
- [WARNING] The quiet clock ended Talk right after a tapped answer --> FIXED.
- [NIT] Segmented double write; a note for a Talk that never started; a mic that cannot open --> FIXED.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 2 SHOULD-FIX, 6 NIT. All fixed except where listed below (308652a019).
- [WARNING] Final results lost when an engine ignores segments; an instant recreate after a stop --> FIXED (gotSegment, 300 ms).

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 1 SHOULD-FIX, 6 NIT (5281f934dd).
- [WARNING] The idle clock survived end() --> FIXED.
- [NIT] A reading cap; a replaced voice's late callback; quiet ends per run --> FIXED.

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 3 SHOULD-FIX, 1 NIT (f6e6e31263, which did not compile, then 96f89fc50f; later commits were gated on a green run).
- [WARNING] A "Getting the voice ready" loop; typing while waiting or reading did not pause Talk; a failed voice never retried from a press --> FIXED.

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 0 SHOULD-FIX, 2 NIT. Both fixed (22f98d5690).
- [NIT] A stale typing pause after a hand send during a reading or question --> FIXED.

### Final Ledger
All BLOCKER and SHOULD-FIX findings fixed; NITs fixed except the four below.

### NITs left as they are, on purpose

- A spoken "/giphy words" would open the private preview and Talk would wait as if sent. Dictation does not produce a leading slash.
- `prepare()` starts the voice engine when an agent chat opens, so the first reply is not lost. The cost is one engine bound per open chat.
- The audio focus request's result is not read. Speech plays either way and ducks others when granted.
- The segmented-session extra uses the silence-length extra's name as its value, as the API 33 documentation describes. An engine that ignores it falls back to per-utterance results, which round 5's `gotSegment` keeps.

## Rebase 2026-12-23T22:35:48Z
Rebased onto origin/main (6dc01304c9), rebased clean, no line changed (the +/- lines of the diff compared equal); diff_hash restamped.
