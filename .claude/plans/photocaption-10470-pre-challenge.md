---
pre_challenge: true
method: challenge-loop
branch: photocaption-10470
diff_hash: b830603647e174ddb21541c9752185c1475c6a1af8c39e3694d914fb076d0637
validation: focused (tools/pre-pr.sh at 97d97cfe0e, 2026-12-08 05:00: PASSED, 97 test files and the gates, 1481 pass, 2 skipped, 0 failures; ios/LogicTests/run.sh 3110/3110 and run-room.sh 1288/1288 on this Mac; the iOS app itself is compiled by CI only)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-09T03:49:59Z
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

## The rounds, one heading each (from the plan's Reviews: the counts are as each round rated them; the plan lists what was fixed after a round, not which fix answered which finding)

#### Iteration 1 (Sonnet)
- Rated: [BLOCKER] 0, [WARNING] 2, [NIT] 6.
- Fixed after it: hidden characters and lone halves, the phone's count of the limit, the press check by id, client tests.

#### Iteration 2 (Opus, whole branch)
- Rated: [BLOCKER] 0, [WARNING] 5, [NIT] 7.
- Fixed after it: a direct conversation's row keeps the caption, joiners only where they join, a send-and-retry test on the phone, stale comments. Decisions 6, 7 and 8 in the plan record the rest.

#### Iteration 3 (Sonnet, whole branch)
- Rated: [BLOCKER] 0, [WARNING] 1, [NIT] 3.
- Fixed after it: the cut is made on the raw text (a pattern ran 49 seconds on 200,000 joiners); a joiner at a word's end is kept (Malayalam); two comments.

#### Iteration 4 (Opus, whole branch, last round)
- Rated: [BLOCKER] 0, [WARNING] 0, [NIT] 3. Converged; no code changed after it.
- The three nits are left as they are and written in the plan's Reviews: a mixed run of joiners survives after one seen character; chat.js cuts at a literal 200 where attachments.js has MAX_CAPTION; the test's time bound cannot be the line that fails.
