---
pre_challenge: true
method: challenge-loop
branch: talkandroid-11691
diff_hash: ff93ba5459bd9c422ec7bc55b971af6f9e6fa30c151dbdafd5041690c5c31cf1
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T05:04:49Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, alternating Opus and Sonnet, one reviewer at a time, each blind and read-only.
**Converged:** Yes. Round 8 found no BLOCKER and two NITs, both fixed in 22f98d5690.
**Total findings:** 2 BLOCKERs, 18 SHOULD-FIX, about 30 NITs across rounds 1 to 8.
**Fixed:** all BLOCKERs and SHOULD-FIX. NITs fixed except where noted below. | **Deferred:** 0 | **Asked (awaiting user):** 0

**Validation (focused, as Splinter asked on 11-30; CI runs the whole suite):**
- `:app:testDebugUnitTest` on `io.kosmos.app.chat.*`, `io.kosmos.app.Chat*` and `io.kosmos.app.*Guard*`: 41 classes, 417 tests, 0 failures, 0 errors. The count was read from the JUnit XML, not the exit code.
- TalkLogicTest: 13 tests. TalkDictationTest: 2 tests.
- `:app:assembleRelease -PkosmosNoPush` (R8 and lint, as CI's android.yml runs it): rc 0.
- Node tests that read android/: `android.needswhy-11213`, `android.play-upload-4090` and `tools.no-mac-shell-9889`, 14 of 14 pass.
- No em dash in any changed file (checked by code point).

**Not checked here, and needing a person:** none of this has run on an Android phone. The card stays open until someone holds a three-turn spoken conversation on one, including a permission card, ideally with TalkBack on once.

### Per-iteration breakdown

1. **Opus.**
   - BLOCKER: TalkBack read the bar aloud and the open mic typed it. Fixed: the live region is off while the mic is open.
   - SHOULD-FIX:
     - a stale partial result was read as typing;
     - the mic was closed during the countdown on Android;
     - Talk stuck in "Typing" after a hand send;
     - a quick first press refused for no voice;
     - the voice choice.
   - NITs fixed: language-pack errors, the lifecycle import, audio attributes, last-moment typing at the countdown's end, older replies read after newer ones, Talk ending when the agent row vanished.
2. **Sonnet.**
   - BLOCKER: typed words were sent with speech after a tapped permission answer. Fixed: a tapped answer with typed words in the box pauses Talk.
   - SHOULD-FIX:
     - a start before the thread loaded;
     - stale recognizer callbacks (each recognizer now has its own listener);
     - a tight reopen loop (now spaced);
     - typing then clearing left the mic closed.
3. **Opus.** SHOULD-FIX:
   - TalkBack on a focused line or a changed label (the mic now waits 1.5 s with TalkBack on, and the line has fixed semantics while open);
   - Close did not cancel a waiting start;
   - a late voice was ignored;
   - refusal came after the mic permission (now before);
   - silent end on leaving (now "Talk ended");
   - deaf pauses (one segmented session on Android 13+).
4. **Sonnet.** SHOULD-FIX: the quiet clock ended Talk right after a tapped answer. NITs fixed: segmented double write, a note for a Talk that never started, a mic that cannot open.
5. **Opus.** SHOULD-FIX: final results lost when an engine ignores segments (`gotSegment`), and an instant recreate after a stop (300 ms). NITs fixed: quiet ends counted in a row, a 10 min idle end, the current box and window through `TalkNow`, a failed voice retried.
6. **Sonnet.** SHOULD-FIX: the idle clock survived `end()`. NITs fixed: a reading cap of 5 min, a replaced voice's late callback, quiet ends counted per run.
7. **Opus.** SHOULD-FIX:
   - a "Getting the voice ready" loop (`retry` flag);
   - typing while waiting or reading did not pause Talk (`typedNow`);
   - a failed voice was never retried from a press.

   NITs fixed: each reading has its own clock, and a 3 s TalkBack wait after a tapped answer.

   f6e6e31263 did not compile (a parameter put after the trailing lambda). 96f89fc50f fixed it, and later commits were gated on a green run.
8. **Sonnet.** No BLOCKER. Two NITs, both fixed in 22f98d5690: a stale typing pause after a hand send during a reading or a question, and `cannot()` called twice.

### NITs left as they are, on purpose

- A spoken "/giphy words" would open the private preview and Talk would wait as if sent. Dictation does not produce a leading slash.
- `prepare()` starts the voice engine when an agent chat opens, so the first reply is not lost. The cost is one engine bound per open chat.
- The audio focus request's result is not read. Speech plays either way and ducks others when granted.
- The segmented-session extra uses the silence-length extra's name as its value, as the API 33 documentation describes. An engine that ignores it falls back to per-utterance results, which round 5's `gotSegment` keeps.
