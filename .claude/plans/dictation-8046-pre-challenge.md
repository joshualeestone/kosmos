---
pre_challenge: true
method: challenge-loop
branch: dictation-8046
diff_hash: 8b99bc6575e4902c1aeb9e789d225f9abaf3c3f2e0ff59a9d9101eda970fc7a3
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T05:59:09Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind rounds, then 1 review of the code changed after them (round 9)
**Converged:** No. The loop stopped at round 8 under Splinter's rule (Liu Kang m8812): the review loop ends at 8 rounds unless a BLOCKER is still open, and none was. Round 8 still raised a WARNING, so the loop had not converged when it stopped.
**After the cap:** the round 8 fix and the merge with search (the rebase onto android-shell-8046 at 382b6ac892) were new code in src/main with no review, so one more blind round reviewed them (m8848: anything in src/main after review needs a review round). Its two WARNING fixes have not themselves been reviewed by a blind round.
**Fixed:** every BLOCKER (none raised) and every WARNING except those recorded below as deferred, a decision, or an accepted cost | **Asked (awaiting user):** 0

Reviewers alternated opus and sonnet (kosmos#2032). Every fix round was followed by the Android unit tests through `tools/queued-heavy.sh`.

Final gate at 45ee63e183, rebased onto android-shell-8046 at 669d401b90 (after #10396 merged; the only conflict was two imports, and every file's own change is identical to before the rebase): Android build and unit tests 860, 0 failures; validation helper PASSED (hash 8b99bc6575e4); subdir audit passed.

Earlier gate at 5b71d54e5c (on 382b6ac892): Android build and unit tests 815, 0 failures (ChatDictationFlowTest 18, ChatDictationTest 10); a control with the round 9 gap fix taken out turned ChatDictationFlowTest red (1 of 18 failed), and with the fix restored all passed; validation helper PASSED (hash 9eef446bff14); subdir audit passed. The full run-tests at the pushed head is recorded on the pull request.

### Per-Iteration Breakdown

**Round 1 (opus):** [WARNING] 6, all fixed: an offline-only ask removed, a closed permission dialog asked again, the microphone marked not required, one dictation per chat key, a plan case, the TalkBack label sent to the device list. [NIT]/[CONVENTION] fixed: imports, lifecycle owner, dots under reduced motion, boxChanged reading the box live, stop before announce, flow tests added.

**Round 2 (sonnet):** [WARNING] 2, fixed: a stop found by a result is said; going to the background lets go while finishing. [NIT] doc fixed.

**Round 3 (opus):** [WARNING] 4: one dictation per Mac and session (fixed); the press line ranks first (fixed); the label is fixed while listening so TalkBack cannot speak a changed label into the microphone (fixed); the caret after dictated words (deferred: it closes with Sub-Zero's more-8046, m8895). [NIT] fixed.

**Round 4 (sonnet):** [WARNING] 2, fixed: "Stopped dictating" waits until the microphone is let go; with TalkBack a fresh grant waits for the next tap. [NIT] fixed.

**Round 5 (opus):** [WARNING] 3, fixed: no label change while finishing; a grant under TalkBack clears the refusal line; no speech service is said before any permission is asked. [NIT] fixed.

**Round 6 (sonnet):** [WARNING] 1, recorded as a decision: the fallback to the phone's default speech service may send audio to its provider's servers; this goes in the Play data-safety answers and the PR body. [NIT] Send's settle on elapsedRealtime (fixed); dots colour kept for consistency.

**Round 7 (opus):** [WARNING] 3: the fallback starts on the next turn, not inside the old recognizer's callback (fixed); the microphone switch on Android 12+ (unmeasured, on the device-check list); rotation stops dictation (accepted cost). [NIT] fixed.

**Round 8 (sonnet):** [WARNING] 1: a stop by hand in the gap before the fallback starts must not start a new session. Fixed after the round and pinned by two flow tests. [NIT] the old recognizer is let go outside its own callback (fixed). The loop stopped here (8-round rule).

**Round 9 (sonnet), review of the code changed after round 8 (the round 8 fix and the merge with search):** 0 BLOCKER. [WARNING] 3:
- A stop by hand in the fallback gap held "finishing" (dots, Send held) for the full 2 s wait with nothing left to bring words. Fixed: stop at once in that case; the gap test now asserts not busy, endedAt and one "Stopped dictating", and a control with the fix taken out turned it red.
- A lasting microphone refusal line hid the search's "sent while searching" line. Fixed: the search line now comes before the microphone line.
- A microphone refusal is not drawn while a press line shows. Declined: round 3 ranked the press line first on purpose; it is listed in the PR's accepted costs.
[CONVENTION] none. [NIT] 7, left: refusals drawn grey, not red; a "Stop dictating first." line can linger after dictation ends; search and dictation do not interact badly (confirmed, no change); the microphone is offered only on an empty box (as on the iPhone); NO_SERVICE could read as UNAVAILABLE when only the default service is missing at fallback; Voice Access and Switch Access are not covered by the TalkBack check; one finish-wait test uses real time.

### Final Ledger

- BLOCKER: none raised in 9 rounds.
- Deferred: the caret after dictated words (closes with more-8046, m8895).
- Decision: the default-service fallback may use servers (data safety; in the PR body).
- Accepted costs (in the PR body): rotation stops dictation; a refusal under a press line is announced but not drawn; the microphone only on an empty box; a session ends at a pause in speech.
- Unmeasured, on the device-check list: the microphone switch, TalkBack behaviour on a real phone, the fallback not coming back busy, a phone with no speech service.
- Not reviewed by a blind round: the two round 9 fixes (Dictation.kt gap stop, ChatScreen note order), commit 45ee63e183.
