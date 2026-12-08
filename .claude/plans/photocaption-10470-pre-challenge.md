---
pre_challenge: true
method: challenge-loop
branch: photocaption-10470
diff_hash: 478b5a297cf52a4d9361d389d26fbc4230932de9a1e4996af174a9c5a77addad
validation: focused (tools/pre-pr.sh at 97d97cfe0e, 2026-12-08 05:00: PASSED, 97 test files and the gates, 1481 pass, 2 skipped, 0 failures; ios/LogicTests/run.sh 3110/3110 and run-room.sh 1288/1288 on this Mac; the iOS app itself is compiled by CI only)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-08T11:00:35Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4, one blind reviewer at a time, models alternated (Sonnet, Opus, Sonnet, Opus); rounds 2, 3 and 4 read the whole branch.
**Converged:** Yes, at round 4: 0 blockers, 0 warnings, 3 nits, and no code changed after it. The only commit after round 4 is the plan (f42333bad7).

| round | model | blockers | warnings | nits | what changed after it |
|---|---|---|---|---|---|
| 1 | Sonnet | 0 | 2 | 6 | hidden characters and lone halves removed; the phone counts code points; the press check by id; client tests |
| 2 | Opus | 0 | 5 | 7 | a direct conversation's row keeps the caption; joiners only after something seen; a send-and-retry test; comments |
| 3 | Sonnet | 0 | 1 | 3 | a cut on the raw text (a pattern ran 49 s on 200,000 joiners); a joiner ending a word is kept |
| 4 | Opus | 0 | 0 | 3 | nothing (plan only) |

**Measured by the reviewers:** every code point in four positions (4,456,448 inputs) and 300,000 random hostile strings through `cleanCaption`: no control, bracket, double quote, lone half or line break, never over 200 code points, never a throw; 4 MB of any repeated character or pair cleans in about a millisecond.

**Not measured, said plainly:** the caption field in the picture's sheet has not been compiled for iOS, drawn or typed into. The UIKit-free logic compiles and passes on macOS; CI builds the app; no UI test types into the field. The card's "measured in the app" is owed at the next release.

**Open nits and accepted losses:** in the plan (`.claude/plans/photocaption-10470.md`, Decisions 6 to 8 and Reviews, round 4).
