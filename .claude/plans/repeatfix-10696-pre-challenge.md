---
pre_challenge: true
method: challenge-loop
branch: repeatfix-10696
diff_hash: ae705bccf309642ccbc2a41684c15276b5c5d42fffca8bf1ee586b372d6bbec7
validation: local only (engine/repeatfix-10696.test.js 25/25, server.task-repeat-4787 20/20, cli.task-reviewer-4787 6/6, web.task-runpost-10696 4/4, and 43 related test files (grep of repeatdue|missedtell|taskrepeat|fieldsOf|showLines|tasklist|agentnudge) with 0 failures, on 9c6a0fb368); the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-10T23:44:16Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at iteration 8 under Splinter's 8-round rule (past 8 only with a BLOCKER open); round 8 raised no BLOCKER. A rule stop, not a user stop.
**Total actionable findings:** 0 BLOCKERs, 15 WARNINGs, 1 CONVENTION (plus NITs)
**Fixed:** 15 WARNINGs, 1 CONVENTION | **Deferred NITs:** listed below | **Asked:** 0

The last suite ran on 9c6a0fb368 (the head this proof covers).

### Per-Iteration Breakdown

#### Iteration 1 (opus): 3 WARNINGs, 2 NITs, all FIXED (b66fde260d)
- Windows CLI showed the clash on a reviewer-only change; per-task room-log walk; task show lacked the new lines; reviewer self-post wording; window end at the next slot's early window.

#### Iteration 2 (sonnet): 5 WARNINGs FIXED (88e54f21e4), 2 NITs deferred
- Page down-text contradicted the question; missed line said "did not happen"; unreadable projects file named another project's post; cache re-read; holder line lost earlier runs and record-by time.
- Deferred NIT: another holder's post is offered to the picked holder (the line names whose it is).
- Deferred NIT: "Black Friday" style titles trip the weekday check (plan's stated premise; the CLI words only ask to check).

#### Iteration 3 (opus): 2 WARNINGs, 2 NITs FIXED (1d7e4e0103)
- Reviewer line said "missed" beside the question; the yes branch lacked the record-by time; cache handed out its array; unknown stamps never cached.

#### Iteration 4 (sonnet): 1 WARNING, 3 NITs FIXED (f3ed1a4682)
- Command now ends its sentence, earlier runs last; "the one due"; roster names in the holder line; sweeps use the per-project cache.

#### Iteration 5 (opus): 2 WARNINGs, 1 CONVENTION, 1 NIT FIXED (ba4fae6e92, 73d68d5363)
- task show label "Not recorded"; sweep-level test of the holder line's names (perturbed: dropping nameOf goes red); post ids of the board's shape only; --note on the reviewer's own record.

#### Iteration 6 (sonnet): 0 WARNINGs, 3 NITs: 1 FIXED (0eb6c595a1), 2 deferred
- Fixed: only "you" capitalised.
- Deferred: "Monday.com"-style titles (plan premise); a post in the last minute before the next window gets a record-by time a minute early (the line only asks).

#### Iteration 7 (opus): 3 WARNINGs, 3 NITs FIXED (bea71de933)
- Prompter-on due nudge (engine/agentnudge.js) now asks about the post; "If not" gives the plain command; "No run is recorded yet"; window from the task's birth; page file name plain; a reviewer who runs it records it.

#### Iteration 8 (sonnet): 1 WARNING, 1 NIT FIXED (9c6a0fb368), 3 wording NITs deferred
- Fixed: Prompter post lookup once per task, on the caller's clock.
- Deferred NIT: reviewer line "has no run recorded for 3 runs" could read "no run is recorded for".
- Deferred NIT: a lower-case roster name starts the reviewer sentence lower-case (round 6 chose roster names as written).
- Deferred NIT: task show label "Was it run?" above text ending "was that the run?".

#### After iteration 8
- CI's #1720 browser-check gate was red: web/index.html changed with no docs/browser-checks assertion. Added one to
  render-tasks-view-3559.js (349f885be8): a holder's post turns the missed line into the question; control `never`.
  Not run locally (the 0.8.56 cut was running); CI's browser-checks job runs it.

## After iteration 8 (CI, 2026-12-10 18:38 CST)
- engine/repeatfix-10696.test.js Prompter-on test used the real clock and required "today"; CI at 00:28 UTC saw "yesterday". Widened to today|yesterday; reproduced under TZ=UTC (old regex red, new green). Test-only.

#### After iteration 8 (CI, second run)
- render-tasks-view-3559's #10696 step never saw its room post: engine/messages.js record() drops a post stamped before its project was made (#7185), and the check's project was made at its start. The step now dates the project back for its own duration and puts it back. Passed locally in America/Chicago and UTC (it had never run locally: the 0.8.56 cut forbade browser checks here).
- cli.proof-visible-6358 (red on one Linux shard) passes here 9/9 and does not reach this PR's install/kosmos change (task repeat output only).
