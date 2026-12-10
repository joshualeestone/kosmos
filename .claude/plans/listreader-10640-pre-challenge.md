---
pre_challenge: true
method: challenge-loop
branch: listreader-10640
diff_hash: b173fca3ea64835cc376ae4eccd051e292ea8be43a9482f6661e0697c3e3e6d3
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T01:21:34Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 8 WARNINGs, 2 CONVENTIONs, NITs below
**Fixed:** 13 | **Deferred:** 4 | **Asked (awaiting user):** 0

Rounds 1-4 ran on the branch stacked on taskowe-10624 (PR #10633). After #10633 merged the branch was rebased onto main and
converged as it was. Baron then took PR #10644 out of the pool so that Mona Lisa's PR #10634 (kosmos#10625: a task held only
by its paused project prints [project paused], not [on hold]) could merge first: round 3's tag led a paused row with
[on hold], which would have broken that rule with no textual conflict. The branch was rebased onto it (a comment conflict
in engine/tasks.js kept both comments), aligned, and reviewed again whole-branch in rounds 5 and 6.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js:27129 - `kosmos task files <project>` (state=built, no order) would drop a colleague's delivered file while show points there --> FIXED (the reader applies to the plain read, order=state and quietDays only; tested)
- [WARNING] server.js:27107 - --all stayed task-level, so the one-project and every-project lists disagreed --> FIXED (listCaller reads for the agent; tested)
- [NIT] engine/tasklist.js:202 - the tag started "[built" on an open-group row --> FIXED
- [NIT] the plan of taskowe-10624 - its list notes false on this branch --> FIXED (superseded note)
- [NIT] four phrasings; --stale compact adds no words --> DEFERRED (one shape per view; its own format)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] server.js:27135 - a token naming nobody beside the board token falls back to the person's view --> DEFERRED with reasoning: a refusal breaks an older key-only agent's list; nothing past one project is read; said in the code and pinned by a test
- [WARNING] plan "What" section - builtTag words stale --> FIXED
- [WARNING] coordinators' --built changes --> by design, the plan's weakest premise
- [CONVENTION] em dashes in the lower branch's proof file --> carried; see iteration 6
- [NIT] readerCaller precedence --> FIXED (named projectRead); held row's tag --> FIXED (pinned)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasklist.js:203 - a paused-project row's first mark named no group --> FIXED (superseded in iteration 5's rebase by kosmos#10625's [project paused])
- [NIT] compact --blocked row had no words --> FIXED; mineMark name --> FIXED (readerMark)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
Converged on the stacked branch; reopened by the #10625 alignment below.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos:8463, tools/windows/kosmos-cli.js:2460 - each CLI's fallback tag (no tasklist.js) printed [built] on a row grouped open or held --> FIXED (both fallbacks print the reader's tag, [project paused] first when held only by the pause)
- [WARNING] install/kosmos:8463 - the Mac printer's once-only [project paused] was untested --> FIXED (install/kosmos run on the reader's token with no engine folder; reverting its check or its fallback arm each fails the test)
- [NIT] Windows printer computed the tag twice --> FIXED
- [NIT] --stale compact words; phrasings --> DEFERRED (as iteration 1)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (this proof file)
- [CONVENTION] .claude/plans/listreader-10640-pre-challenge.md - em dashes in the previous proof's finding rows --> FIXED (this proof is written with hyphens)
- [NIT] an older engine with a newer CLI prints [built] --> DEFERRED (named in the plan; updates remove it)
**Converged** - no new BLOCKER or WARNING, and the one CONVENTION is resolved by this file.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js:27129 | BRANCH | task files would drop a delivery | FIXED | projectRead excludes a bare state= |
| 2 | 1 | WARNING | server.js:27107 | BRANCH | --all disagreed with one project | FIXED | listCaller in readerCaller |
| 3 | 2 | WARNING | server.js:27135 | BRANCH | unnamed token falls back silently | DEFERRED | refusal breaks older agents; pinned |
| 4 | 2 | WARNING | plan | SELF | builtTag words stale | FIXED | plan corrected |
| 5 | 2 | WARNING | behaviour | BRANCH | coordinators' --built | DEFERRED | by design, weakest premise |
| 6 | 3 | WARNING | engine/tasklist.js:203 | SELF | paused row's first mark | FIXED | [project paused] first (#10625) |
| 7 | 5 | WARNING | both CLI fallbacks | BRANCH | fallback tag printed [built] | FIXED | fallbacks print the reader's tag |
| 8 | 5 | WARNING | install/kosmos:8463 | BRANCH | Mac printer check untested | FIXED | Mac CLI test, two mutants red |
| 9 | 2,6 | CONVENTION | proof files | SELF | em dashes | FIXED | hyphens here |

### NITs (non-blocking, across all iterations)
- [NIT] four phrasings of one fact, one per view (iterations 1, 3, 5, 6)
- [NIT] the --stale compact row adds no words (iterations 1, 5)
- [NIT] an older engine or CLI against a newer board prints [built] on these rows (iterations 4, 6)

### Strengths (across all iterations)
- One reader rule (readerWho, readerMark) for --mine, --all, the one-project list, the stale list and show
- The person's read, the Tasks view and task files keep the task-level view; tests pin each
- kosmos#10625's rule holds on every arm, with and without the engine on both CLIs; [project paused] prints once
- Every new guard has a test that fails without it; the #9177 control repointed, not deleted

Validation: pre-pr passed (194 test files and the gates) through queued-heavy on the branch rebased onto main with #10634; subdir audit passed. The 66 test files that read the task routes, the tags or "project paused": 872 tests pass.
