---
pre_challenge: true
method: challenge-loop
branch: acceptcommit-10725
diff_hash: 95dd03c776ad91fbdfcf4af11d320c01fa19eab9a0209a70c3b201cefc20d1e1
validation: "21 engine/page suites green (acceptcommit-10725 4/4, web.acceptcommit-10725 3/3, web.task-landed-7508 6/6, landedsave, landedcheck, inmain, tasks.built*, acceptbuild-10704, shell-shard 27/27); 35 repo-wide lints pass. Controls: page and tasklist at main fail all 3 web tests; tasks.js at main fails exactly the same-commit test."
subdir_audit: "web/index.html tskRow, engine/tasklist.js Commit field, engine/tasks.js setBuilt landed fields, two new test files"
timestamp: 2026-12-13T22:42:14Z
iterations: 2
converged: true
---

# Challenge loop: acceptcommit-10725 (kosmos#10725 part 2)

## Iteration 1 (Opus, blind)
[BLOCKER] none.
[WARNING] The next build after an accept re-sending the same commit restamped landedAt (sameAgain needs a mark), so the row read the accepted commit as new work. **Fixed** in setBuilt: an unmarked task sent its kept commit keeps when and by whom it was recorded; engine test, and tasks.js at main fails exactly it.
[WARNING] Only hand-written fixtures. **Fixed:** engine/acceptcommit-10725.test.js runs accept then setBuilt (no commit, same, new) and reads task show, with a marked-task control.
[NIT] Readers lacked the engine's typeof guard on buildAcceptedAt. **Fixed** in both.
[NIT] No task-show test for a commit with no readable time. Kept: the row covers it and both readers share the expression.

## Iteration 2 (Sonnet, blind)
[BLOCKER] none.
[WARNING] none. Every route to an unmarked task with landed fields was traced: only an accept reaches the new keep; nothing else keys on landedAt changing.
[NIT] Pin that a new commit is recorded anew. **Done.**
[NIT] Name that a next build with real work but no new commit keeps the accepted wording. **Recorded in the plan** as accepted.

## Weakest premise
landedAt is read as "which build this commit belongs to". If a future change restamps landedAt on a mark without a commit, the row silently loses the accepted wording; the engine test (accept, then a mark with no commit) would catch it.
