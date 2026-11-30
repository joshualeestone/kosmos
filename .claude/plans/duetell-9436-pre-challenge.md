---
pre_challenge: true
method: challenge-loop
branch: duetell-9436
diff_hash: f01f9442860b3f30a55c18d2b2dacb186b869156d3ebdead443b2593c1ed6339
validation: passed
subdir_audit: passed
timestamp: 2026-11-30T04:50:53Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (iteration 4, sonnet: no new findings)
**Total findings:** 6 WARNINGs and 9 NITs raised
**Fixed:** 6 WARNINGs and 5 NITs | **Deferred:** 4 NITs | **Asked (awaiting user):** 0

Reviewer models alternated opus / sonnet, from opus. Iterations 1 to 4 reviewed the branch stacked on duepast-9436
(`diff duepast-9436...HEAD`). After #9449 (slice 1) merged, the branch was rebased onto main with `--onto origin/main
duepast-9436`, which dropped slice 1's commits and changed no line of this slice's own diff; the rebase dropped slice 1's
Browser-check trailer, so 21ba9e5428 adds one for this slice's only web/ change (one tkActPhrase case; both gates rc 0).
After convergence, 297c5cc7f9 split the iPhone phrase into plain steps (an older Swift in CI can refuse one long chained
expression; ios/LogicTests 1218/1218). Final validation on the rebased branch PASSED (32,369 tests, 0 fail, hash
f01f9442860b).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 6 NITs
- [WARNING] engine/duepasttell.js owed(): no age limit, so the first board to run this tells every old passed date, one line a minute, and spends the shared hourly limit --> FIXED (41c8d65706): only a date that passed in the last RECENT_DAYS (3) days is told; tested with weeks-old dates
- [WARNING] a repeating task the person set up would be told to close, and the close route refuses it --> FIXED: repeating tasks are skipped (repeatdue.js tells their runs)
- [WARNING] no test of the shared one-line-per-minute rule or the hourly limit; the tick test matched source only --> FIXED: sweep tests for both, and the tick test names every shared gate
- [NIT] "only your person can move the date" is true of the CLI, not the API --> FIXED: "there is no kosmos command to move the date, your person moves it on the task page"
- [NIT] a line sent while the date changes between owed() and mark leaves no history row --> DEFERRED: race-safe in behaviour (never told twice, the new date told when it passes)
- [NIT] a failed mark write is held until restart, then told once more --> DEFERRED: as engine/taskwake.js, the loop this copies
- [NIT] one holder per date on a task with several parts --> DEFERRED: the plan's decision, as the sibling tells
- [NIT] a met-hold line and this one can come the same day --> DEFERRED: different facts
- [NIT] a task title holding a double quote breaks the line's quoting --> DEFERRED: shared with the sibling tells

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 NIT
- [WARNING] a task its holder marked built (handed over) would be told to close it --> FIXED (48775208aa), and corrected in iteration 3
- [NIT] the iPhone task history had no phrase for the new row --> FIXED: ios/Kosmos/TaskPageLogic.swift activityPhrase and ios/LogicTests cases

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 2 NITs
- [WARNING] the line named `kosmos task close` to a holder on a task others share, or the person held --> FIXED (d6d8c7fa4c): it asks the holder to ask the person in those cases, holdstale.js's closeText rule (kosmos#8140), sharing its othersBelow (now exported)
- [WARNING] the built skip read the whole-task mark, but one agent's mark covers only that agent (kosmos#9177) --> FIXED: holders are filtered by tasks.builtFor
- [NIT] "(add --not-run ...)" straight after the command made it unpasteable --> FIXED: its own sentence
- [NIT] no test of a holder whose part is closed --> FIXED: test added

#### Iteration 4
**Reviewer model:** sonnet
- NO NEW FINDINGS.
