---
pre_challenge: true
method: challenge-loop
branch: revising-9945
diff_hash: fbc505beeb3f03c7ccae2457a9a4a4cd2d6635344f48f2a017c0b811e13851b0
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T03:37:49Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** revising-9945 (kosmos#9945 slice 1: an open task carrying a built mark that has had new input since it was last marked built says so on its row).
**Iterations:** 8 on this branch, one blind reviewer at a time, each a fresh session reading the whole branch. Converged: round 8 found nothing above a nit and changed nothing. Eight is this builder's cap.
**Final validation:** validation helper PASSED on 383b4619fe at this hash (rc 0, 2026-12-04 21:30 CST, one queued turn, run after round 8: 607 chosen test files, 5175 pass, 0 fail, and the gates); subdir audit rc 0.
**Measured:** engine/tasks.builtinput-9945.test.js 30 of 30, server.tasks-builtinput-9945.test.js 8 of 8, web.tasks-builtinput-9945.test.js 8 of 8, engine/feedbackday-7875.test.js 22 of 22, engine.reachable.test.js 8 of 8, each file alone. Round 7's reviewer compared marking built on the branch with main across 7,554 two-mark scenarios with no new input: 0 differences, with a control that showed differences when input was present.
**Not shown:** the row was read as code and CSS and in design shots of a seeded board; it was not seen on a real board with real agents. The iPhone row and the command-line list are slice 2 and unchanged. Windows was not run locally.
**Plan:** .claude/plans/revising-9945.md

#### Iteration 1
- [BLOCKER] The route and the page disagreed about which rows carry the time of new input. Fixed: the route attaches it to every open row with a built mark and the page reads only that.
- [WARNING] Who counts as the builder was ambiguous for a task marked by several agents. Fixed (settled in round 2).

#### Iteration 2
- [WARNING] The builder is only the latest marker; an earlier marker's message is new input. Fixed and pinned.
- [WARNING] The words inferred that the task "may change again". Removed: the row states the fact only.

#### Iteration 3
- [WARNING] A builder could not clear the row by marking built again unchanged, because an identical mark was a no-op. Fixed: an identical re-mark with new input present is recorded.
- [NIT] Undo placement after the new sentence.

#### Iteration 4
- [WARNING] The recorded re-mark told the room, the phone and the community prompt as if it were a new mark. Fixed: it tells nobody.
- [WARNING] A side effect on the day's feedback list. Fixed: message rows are excluded there.

#### Iteration 5
- [WARNING] A wait-only correction could take the re-mark path and clear the row. Fixed: a wait-only correction never restamps and never clears.

#### Iteration 6
- [WARNING] A builder whose whole mark was a wait, with no note or file, could never clear the row by repeating it. Fixed: that repeat counts as the same mark again; with a note or a file it stays a no-op.
- [NIT] A re-mark restamped the landing time of an unchanged commit. Fixed.

#### Iteration 7
- [WARNING] Any agent's mark, a checker's included, clears new input, where the comments promised only the builder's. Decided as intended and stated: any mark that restamps the built time is a later statement that the task is built, made with the input already there. Comments corrected and a test pins it. No behaviour changed.

#### Iteration 8
- [NIT] Clean: no blocker, no warning. Seven nits recorded and left: a re-mark by an agent that did not read the message erases the signal (the stated design); names over 80 characters are cut two ways; a full stop after a note ending in a link; input in the same millisecond as the mark; the day's feedback lists a recorded re-mark; one inline require; one hard-to-read comment.
