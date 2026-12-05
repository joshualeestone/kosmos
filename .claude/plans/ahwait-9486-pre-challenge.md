---
pre_challenge: true
method: challenge-loop
branch: ahwait-9486
diff_hash: be53d37fa9b690f97e9581f481e9e604afa9a2a0cf9b3bc3ae24aa8c51849fb3
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T11:19:12Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 9: the auto-handoff minute decides on the shared reading and reads fresh only for a due prompt.
Two blind rounds; round 2 found no bug.

#### Iteration 1: 2 SHOULD, 1 NIT, fixed in 82ef7a314f
- [SHOULD] a 20 s old fill could prompt an agent that had handed off since: the send now checks the fresh fill.
- [SHOULD] a failed fresh read logged as "could not be typed" with no reason: each refusal now says why.
- [NIT] no test for either: both arms added, with the log line checked.

#### Iteration 2: no bug; 2 NIT, fixed
- [NIT] the prompt text and band keep the decision's fill: said in the comment (a climbed band is asked once more).
- [NIT] NaN fill read as over the threshold: Number.isFinite.

#### Checked and found sound
- The shared reading's cards carry context.percent as safeRoster's do (both through rosterOf / status.snapshot).
- The busy flag clears on every path (finally); a refused send sets neither the band nor the #5307 postAsked entry.
- The threshold comparison matches shouldPrompt's; try/catch, promptLogLine and pathFor from the old tick are kept.

#### Controls run by the author
- Reading fresh on every send: the once-per-tick test fails.
- Removing the busy guard: the not-joined test fails.
- Removing the fresh-fill check: the handed-off test fails.
