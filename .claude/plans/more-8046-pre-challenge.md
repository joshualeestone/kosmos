---
pre_challenge: true
method: challenge-loop
branch: more-8046
diff_hash: d965d64bc7b0f02b29f78b3bcda78be9863a1e001d2c09e374b718ad5687c17f
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T09:26:12Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, on android-shell-8046 at 20f204ea87 (the emoji picker and More squashed from their trial history,
backed up as more-8046-trial-backup at 01a10d8bcb, and rebased onto it as 741747488a after part 3 merged as #10467).
**Converged:** No. Stopped at Splinter's 8-round cap (Liu Kang m8970: past 8 only while a BLOCKER is open). Round 8
ended with no BLOCKER open and one new WARNING (#11, deferred), so the loop stopped there; what is left is listed as
deferred below.
**Total findings:** 11 actionable (0 BLOCKERs, 10 WARNINGs, 1 CONVENTION), plus 6 WARNINGs that repeated earlier ones;
about 20 NITs.
**Fixed:** 7 | **Deferred:** 4 | **Asked (awaiting user):** 0
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD` (the PR's base). The hash above is the hook's
`origin/main...HEAD` form.
**Final validation:** bcf997a1c0 (the last code change, round 7), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 876 tests, 0 failures (ChatEmojiTest 11, ChatReactTest 17, ChatReplyTest 15); both emulator runs
in the same turn: every check as expected, STEPS_FAILED 0, FATAL 0. After it: the plan, the evidence READMEs and their
shots only. The validation helper is not used in this repo's Android lane: the full suite goes through the shared
heavy queue.
**Reviewer models:** opus (iterations 1, 3, 5, 7), sonnet (iterations 2, 4, 6, 8).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0
- [WARNING] both evidence READMEs: built at beeef74c3d, not an ancestor after the rebase --> FIXED (reruns at 087b6913b1, then bcf997a1c0; READMEs, shots, plan Verified)
- [WARNING] more README: a tap in the box closing the panel not run --> FIXED (emoji run.sh step, 4f8433450b; as expected at bcf997a1c0)
- [CONVENTION] plan: Verified a placeholder; the TalkBack action claimed --> FIXED (wording 4f8433450b; Verified filled)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
**Self-generated:** 0
- [WARNING] ChatScreen.kt:1573: the cursor logic relies on the host passing the draft back unchanged --> DEFERRED (ChatHost stores it as given; the emulator picks mid-text and over a selection through the real box)
- [WARNING] ChatScreen.kt:1639: the Compose glue for a pick's ordering untested --> DEFERRED (the pure parts unit-tested; the glue exercised on the emulator)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 4 NITs (1 WARNING repeating #1)
**Self-generated:** 0
- [WARNING] ChatScreen.kt:305: the search field never closes the emoji panel (the agreement with Kano, and search is in the base) --> FIXED (2d663d0cd4, with an emoji run.sh step; MoreReactions keyed on its target)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs (1 WARNING repeating #4)
**Self-generated:** 0
- [WARNING] ChatScreen.kt:1263: the hide's completion when the chat leaves mid-slide, unexplained --> FIXED (comment, ec296fe8d4)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 (1 WARNING repeating #1), 5 NITs
**Self-generated:** 0
- [NIT] plan's note-line sentence described a change that did not happen --> applied (087b6913b1)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs (1 WARNING repeating #4)
**Self-generated:** 0
- [WARNING] ChatScreen.kt:1227: More's target captures react and the marks when it opens --> DEFERRED (ChatPoller.react sends only the message and the emoji and the Mac decides add or remove; only the sheet's mark can lag)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
**Self-generated:** 0
- [WARNING] ChatScreen.kt:1270: a second touch cutting the hide short re-armed the guard and left the sheet up after a pick (the likely cause of the one-off pick-then-Back miss) --> FIXED (bcf997a1c0: the sheet closes when its hide ends, however it ends)
- [WARNING] more run.sh: a step that found nothing carried on --> FIXED (bcf997a1c0: STEPS_FAILED in both scripts)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs (1 WARNING repeating #4)
**Self-generated:** 0
- [WARNING] ChatScreen.kt:1257: a swipe or dim dismiss does not set the guard, so a pick during that slide still sends --> DEFERRED (one tap sends one reaction, the one tapped; the guard is against a double toggle; no code change after the last round)
**Stopped:** Splinter's 8-round cap; no BLOCKER open.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | evidence READMEs | BRANCH | evidence built before the rebase | FIXED | reruns; final at bcf997a1c0 |
| 2 | 1 | WARNING | more README | BRANCH | tap in the box not run | FIXED | emoji run.sh step |
| 3 | 1 | CONVENTION | plan | BRANCH | Verified placeholder; TalkBack claim | FIXED | 4f8433450b; Verified filled |
| 4 | 2 | WARNING | ChatScreen.kt:1573 | BRANCH | draft must come back unchanged | DEFERRED | ChatHost stores as given; emulator |
| 5 | 2 | WARNING | ChatScreen.kt:1639 | BRANCH | Compose glue untested | DEFERRED | emulator covers it |
| 6 | 3 | WARNING | ChatScreen.kt:305 | BRANCH | search does not close the panel | FIXED | 2d663d0cd4 |
| 7 | 4 | WARNING | ChatScreen.kt:1263 | BRANCH | completion on leave unexplained | FIXED | ec296fe8d4 |
| 8 | 6 | WARNING | ChatScreen.kt:1227 | BRANCH | captured react and marks | DEFERRED | the Mac decides the toggle |
| 9 | 7 | WARNING | ChatScreen.kt:1270 | BRANCH | sheet could stay up after a pick | FIXED | bcf997a1c0 |
| 10 | 7 | WARNING | more run.sh | BRANCH | steps carried on after a miss | FIXED | bcf997a1c0 |
| 11 | 8 | WARNING | ChatScreen.kt:1257 | BRANCH | swipe dismiss bypasses the guard | DEFERRED | one tap, one reaction |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- mutableIntStateOf imported twice (pre-existing)
- the kept selection is dropped when the panel closes without a pick
- the sheet's mark can lag a refused or in-flight reaction
- the leaving guard covered only by the emulator, not a JVM test
- react captured while the row stops answering (the Mac would refuse)
- reactSpoken repeats Chat.reactActions' wording
- EmojiButton and More's button set role through clickable, the grid explicitly
- run.sh settings not restored if a run dies midway (read-only emulator)

### Strengths (across all iterations)
- ChatEmoji.insert and pickAt are pure, with JVM tests for surrogate pairs, reversed and out-of-range selections, a kept selection and words changed from outside (every iteration)
- the 80 are tested against web/index.html's PJ_EMOJI, in order and unique (every iteration)
- picks read the words as they are now, so two picks in one frame are two (iterations 1, 3, 5)
- More's sheet is held by the chat, keyed on its target, and closes on the hide's completion (iterations 1, 3, 5)
- the evidence scripts count reactions from the fixture's log and say plainly what was not run (iterations 5, 7)
