---
pre_challenge: true
method: challenge-loop
branch: dictation-main-8046
diff_hash: 3d1082cfde7c850500c5b002833182bc4794938976619db801d7566095b7b5d3
validation: passed
subdir_audit: passed
timestamp: 2026-12-24T12:09:13Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

Takeover loop by Sub-Zero (Liu Kang m11458), after Johnny Cage's earlier rounds on this branch.

**Iterations:** 8 blind rounds plus one fresh blind reader (9 reviews)
**Converged:** No. Stopped at the fleet's standing cap of 8 rounds plus one fresh reader (Liu Kang m9732, m9833, and m11458 "cap 8 plus one fresh reader"). Every finding of the last reader was fixed or recorded; one WARNING (no screen test for Talk and dictation together) is carried onto the PR as open.
**Total findings:** 1 synthetic BLOCKER, 20 WARNINGs, 0 CONVENTIONs, about 20 NITs
**Fixed:** 13 | **Deferred:** 7 | **Open, carried to the PR:** 1 | **Asked:** 0

Branch rebuilt on main as one commit (6018ac885c) after #11696 (Talk mode) merged during round 7, because both rewrote Send in ChatScreen; rounds 8 and the fresh reader read the rebuilt branch. Validation and the full Android unit suite ran after every code commit: last at f90674d505, VALIDATION rc 0, AUDIT rc 0, 1257 tests, 0 failures, 0 errors, 0 skipped, tree unchanged.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER (synthetic, validation), 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] android/app/src/main/java/io/kosmos/app/chat/Dictation.kt:447: main's ChatSheetBarsTest refuses a dialog opening its content on the same line --> FIXED (9b380c0849, BasicAlertDialog with SheetBarsFollowTheMode)
- [WARNING] .claude/plans/dictation-main-8046.md: restart-after-pause claim wrong --> FIXED (9b380c0849)
- [WARNING] android/app/src/main/AndroidManifest.xml: needs the rebase after #11696 --> FIXED (6018ac885c, one RECORD_AUDIO, one queries)
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/Dictation.kt: Use it opens no microphone --> DEFERRED: deliberate and tested, accepted cost, device-check list
- [NIT] asks-once wording (fixed), commit(), TalkBack line, sendTakes window

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/Dictation.kt: destroy inside a callback --> DEFERRED: a new session needs a new tap
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/ChatHost.kt:294: box normalisation --> DEFERRED: draft stored unchanged (ChatHost, ChatDrafts.put read)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** 0 of the above
- [WARNING] Talk and dictation conflict --> FIXED (6018ac885c, one listener at a time)
- [WARNING] .claude/plans/dictation-main-8046.md: stale rotation and caret --> FIXED (a421767fa6)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/Dictation.kt: commit() on the main thread --> FIXED (5113334efe, apply())
- [WARNING] docs/play-listing.md: permission line scope --> FIXED (5113334efe, native app only)
- [WARNING] lock screen not on the device-check list --> FIXED (5113334efe)
- [NIT] cite Josh's comment (fixed)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] default speech service untested on a device --> DEFERRED: the plan's weakest part and the PR's real-phone list
- [WARNING] per-tap on-device retry --> FIXED as a recorded accepted cost (c010947af6)
- [NIT] live flag in the fallback gap (fixed, c010947af6)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/ChatScreen.kt: Send's settle read SystemClock directly --> FIXED (fe8f901bb3, Dictation.sendTakes on the injected clock, flow test)
- [WARNING] release must answer shared --> DEFERRED: docs/play-listing.md states it
- [NIT] sentAt placement, files=0, remember capture

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] android/app/src/main/java/io/kosmos/app/board/ChatDictation.kt:123: busy (8) from the on-device recognizer moves to the default service; Talk could cause it --> DEFERRED: Talk and dictation never listen together (6018ac885c), and a switch still needs a stored yes and shows the line
- [NIT] no withdraw of the yes (accepted cost in the PR), KDoc owner, prefs read in composition, announceForAccessibility at API 36, screen tests assert only no write

#### Iteration 8
**Reviewer model:** sonnet (on the rebuilt branch)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER-free compile fix before it] duplicate Context.findActivity after Talk made ChatScreen's internal --> FIXED (58d3b04af3)
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/Dictation.kt:179: a stray final result in the fallback gap stops the switch --> FIXED (0196362f58, guard plus flow test)
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/ChatScreen.kt:477: dictation reset only from the Talk button --> FIXED (0196362f58, effect on Talk's state)
- [WARNING] docs/play-listing.md: cite of Josh's yes unverified --> DEFERRED: checked, #8046 comment 8011478641 records the 12-23 16:34 ruling
- [NIT] redundant generation check, sentAt placement, GIF send while listening

#### Fresh blind reader (after the cap)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 4 NITs
**Self-generated:** 1 of the above (the Talk reset effect, from 0196362f58)
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/ChatScreen.kt:386: the effect runs a frame after Talk opens its recognizer --> FIXED (f90674d505, reset in the Talk button's own tap, effect kept as backstop)
- [WARNING] android/app/src/test/java/io/kosmos/app/chat/ChatDictationScreenTest.kt: no screen test for Talk and dictation together --> OPEN, carried to the PR and the device-check list (cap reached)
- [NIT] busy (8) fallback (as iteration 7), no withdraw of the yes, two stale plan lines (fixed, f90674d505)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | Dictation.kt:447 | BRANCH | dialog shape refused by ChatSheetBarsTest | FIXED | 9b380c0849 |
| 2 | 1 | WARNING | plan | BRANCH | restart claim | FIXED | 9b380c0849 |
| 3 | 1 | WARNING | AndroidManifest.xml | BRANCH | rebase after #11696 | FIXED | 6018ac885c |
| 4 | 1 | WARNING | Dictation.kt | BRANCH | Use it opens no mic | DEFERRED | accepted cost |
| 5 | 2 | WARNING | Dictation.kt | BRANCH | destroy in callback | DEFERRED | new tap needed |
| 6 | 2 | WARNING | ChatHost.kt:294 | BRANCH | box normalisation | DEFERRED | stored unchanged |
| 7 | 3 | WARNING | ChatScreen.kt | BRANCH | Talk conflict | FIXED | 6018ac885c |
| 8 | 3 | WARNING | plan | BRANCH | stale rotation, caret | FIXED | a421767fa6 |
| 9 | 4 | WARNING | Dictation.kt | BRANCH | commit() | FIXED | 5113334efe |
| 10 | 4 | WARNING | play-listing.md | BRANCH | permission scope | FIXED | 5113334efe |
| 11 | 4 | WARNING | plan | BRANCH | lock screen check | FIXED | 5113334efe |
| 12 | 5 | WARNING | Dictation.kt | BRANCH | default service on device | DEFERRED | real-phone list |
| 13 | 5 | WARNING | ChatDictation.kt | BRANCH | per-tap retry | FIXED | c010947af6 |
| 14 | 6 | WARNING | ChatScreen.kt | BRANCH | SystemClock in Send | FIXED | fe8f901bb3 |
| 15 | 6 | WARNING | play-listing.md | BRANCH | answer shared | DEFERRED | doc states it |
| 16 | 7 | WARNING | ChatDictation.kt:123 | BRANCH | busy fallback | DEFERRED | one listener |
| 17 | 8 | WARNING | Dictation.kt:179 | BRANCH | stray final in gap | FIXED | 0196362f58 |
| 18 | 8 | WARNING | ChatScreen.kt:477 | BRANCH | reset only from button | FIXED | 0196362f58 |
| 19 | 8 | WARNING | play-listing.md | BRANCH | ruling cite | DEFERRED | verified |
| 20 | FR | WARNING | ChatScreen.kt:386 | SELF | effect a frame late | FIXED | f90674d505 |
| 21 | FR | WARNING | ChatDictationScreenTest.kt | BRANCH | no Talk screen test | OPEN | on the PR |

### NITs (non-blocking, across all iterations)
- [NIT] Dictation.kt: prefs read in composition; announceForAccessibility at API 36 (iteration 7)
- [NIT] ChatDictationScreenTest.kt: leaving tests assert no write, not the release (iteration 7)
- [NIT] ChatScreen.kt: a GIF can be sent while listening (iteration 8)
- [NIT] Dictation.kt: no way to take back the yes in the app (iterations 7, FR)

### Strengths (across all iterations)
- The default speech service never listens without a stored yes, at a start or a switch mid-sentence (iterations 7, 8, FR)
- Generation counter, live flag and finishing check each pinned by a named flow test (iterations 7, FR)
- Decision logic kept off Android in ChatDictation and tested on the JVM (iterations 8, FR)
- Nothing spoken while the microphone is open (iterations 7, FR)
