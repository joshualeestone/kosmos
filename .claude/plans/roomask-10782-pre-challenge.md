---
pre_challenge: true
method: challenge-loop
branch: roomask-10782
diff_hash: 00457acca589c74be7e9113562e30850009f90abae0aa2fe9c81dfdcf8041d3f
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T11:50:20Z
iterations: 4
converged: true
---

# Challenge loop proof: roomask-10782
diff_base: 16295a7906438d5289d6b4ae36da4c1805996b1f
reviewed_head: 3a0bfc3f704b46a77ccf6f9bcfa339ae2cec1e8d

Four blind rounds (Opus 5.5 and Sonnet 5.5 in turn), the last over the whole branch with no blocker.

#### Iteration 1
- [WARNING] Findings on the telling, the delete race and the wording of the line. FIXED with tests.

#### Iteration 2
- [WARNING] Each kept post read the agent's file again for every room row; an unreadable project dropped posts; a post deleted while its line was being typed. FIXED.
- [WARNING] Colleagues' posts waited on a slow pane. FIXED: at most 10 seconds.

#### Iteration 3
- [BLOCKER] A post with files read in the room first counted as told, and the files were never named to the agent. FIXED, with a test.
- [WARNING] A window scrolled back still lost the post. FIXED: kept, as a question is.
- [WARNING] The rule that an answered post is not told had no test of the real reading. FIXED.
- [WARNING] The minute's look read the roster with nothing kept. FIXED.
- [WARNING] The iPhone shows a note under its box, not under the post. KEPT: it needs an app build; in the plan.
- [NIT] Archiving a room ended "did not reach". FIXED.

#### Iteration 4
- [WARNING] A post to an agent nothing looks at any more could read "waiting" for good. FIXED: its age is read, not written.
- [WARNING] The room was read once per kept post. FIXED: once per telling.
- [NIT] A window scrolled back between the check and the typing. FIXED.
- [NIT] Small files stay a day after the last telling; "needs an answer" for an agent that waits for another reason. KEPT.

The fixes of iteration 4 were not read by a fifth reviewer; their tests fail without them.

## Runs
- engine messages, roomhold, chat, personhold, awaydigest; server room and reply; all web; reachability; fixtures; browser-check lists; iPhone routes: 5909 tests, 5904 pass, 0 fail, 5 skipped.
- every test file that reads a changed source file as text (791 files): 11189 tests, 11115 pass, 0 fail, the rest skipped.
- render-kept-post-10782.js: 48 pass, Chromium and WebKit, light and dark, 1280 and 320.
- Eight more browser checks this page change selects: pass.
- Real agents on a throwaway board, before and after: see the card.

## Mutations, each put back
- old messages.js, old server.js, old page: red. Files on a room read, the age, the two week limit, the answered rule, the scrolled window, the joining of a later post, "did not reach", the room read: each red.
