---
pre_challenge: true
method: challenge-loop
branch: choicesname-8046
diff_hash: 6111e82b6844e8804beba811084bb37f4e46e5997cd14b5586b4482b79a5dc29
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T15:07:10Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4, on android-shell-8046 (after #10347 merged).
**Converged:** Yes. Iteration 4 raised no new BLOCKER, WARNING or CONVENTION; its one WARNING (the evidence folder)
repeats iteration 3's and is now committed.
**Total findings:** 4 actionable (0 BLOCKERs, 3 WARNINGs, 1 CONVENTION), 11 NITs.
**Fixed:** 3 | **Deferred:** 1 | **Asked (awaiting user):** 0
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD`. The hash above is the hook's `origin/main...HEAD` form.
**Final validation:** 4d8eba7f43 (the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 729 tests, 0 failures, 0 errors, 0 skipped; emulator layout-dump checks in the same turn passed,
FATAL 0. After it: the plan, the evidence folder and this proof only. The validation helper is not used in this repo's
Android lane: the full suite goes through the shared heavy queue.
**Reviewer models:** opus (iterations 1, 3), sonnet (iterations 2, 4).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatScreen.kt ChoiceButtons: a labelled container holding buttons is not a TalkBack stop in Compose 1.7.3 (isScreenReaderFocusable, read from the bytecode), and the layout dump cannot tell --> FIXED (7e50037af6: the name is its own 1 dp speaking leaf before the options; the dump check now reads leaf and order)
- [NIT] a question's buttons are "Choices" on the iPhone --> FIXED (plan records the difference)
- [NIT] the Allow/Deny no-label comment vs the new stop --> FIXED (ChoiceButtons' doc says which take the stop)
- [NIT] no test pins the words --> FIXED (theOtherOptionsAreCalledOtherChoices)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the leaf's hairline focus box, written in iteration 1's fix)
- [WARNING] ChatPermissionsTest.kt: the test pins the words only; nothing in the suite checks the stop --> DEFERRED: the repo has no Compose UI test harness (no ui-test dependency); adding one for one label is beyond this follow-up; the emulator run checks it and the plan states the gap
- [WARNING] ChatScreen.kt: the stop rests on a Compose behavior, and the hairline focus box is an unstated cost --> FIXED (plan Costs paragraph, 4d8eba7f43)
- [NIT] recursive ChoiceButtons with an early return --> FIXED (ChoiceButtonsLaidOut, 4d8eba7f43)
- [NIT] "one-pixel" vs 1 dp, library claim in the KDoc --> FIXED (4d8eba7f43)
- [NIT] lowerCamel const, as its neighbours

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] plan cites android/evidence/choicesname-8046, which did not exist yet --> FIXED (evidence committed after the queued run)
- [CONVENTION] plan check 1 described a label on the group, not the leaf --> FIXED (6b14e55ad0)
- [NIT] the test's name suggests more than wording; [NIT] the KDoc points at the plan for the reason; [NIT] the leaf adds 1 dp of height

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs (new), 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (evidence, then committed)
- [NIT] the wording test is not coverage (stated in the plan); [NIT] small nodes and TalkBack, unverified; [NIT] the KDoc could say Android adds a stop where the iPhone does not
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ChatScreen.kt:704 | BRANCH | labelled container is not a stop | FIXED | 7e50037af6 |
| 2 | 2 | WARNING | ChatPermissionsTest.kt:260 | SELF | no test of the stop | DEFERRED | no Compose UI harness; emulator checks it; plan states it |
| 3 | 2 | WARNING | ChatScreen.kt:708 | SELF | hairline focus box, Compose dependency unstated | FIXED | 4d8eba7f43 (plan) |
| 4 | 3 | CONVENTION | choicesname-8046.md:10 | BRANCH | check 1 described the group label | FIXED | 6b14e55ad0 |

### NITs (non-blocking, across all iterations)
- [NIT] lowerCamel const, as its neighbours in Chat (iteration 2)
- [NIT] the KDoc points at the plan for why a line (iteration 3)
- [NIT] small focus box at default text (observed in the evidence: 12 x 2 px) (iterations 3, 4)

### Strengths (across all iterations)
- groupLabel defaults to null, so a question's buttons and Allow/Deny are unchanged (all)
- the words match ChatChoices.swift's "Other choices" (all)
- the leaf is a stop by Compose 1.7.3's own rule, confirmed from the bytecode by two reviewers (iterations 1, 3)
