---
pre_challenge: true
method: challenge-loop
branch: donewhen-9803
diff_hash: 2a8ba4ad132ef26b9f44e89d3f7d5c7d6add7f5eee0c6787cd2d47620f8d16d3
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T17:18:34Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round review cap (Splinter's usage rule, 2026-10-22: past 8 only with a BLOCKER).
Round 8 found no BLOCKER: two WARNINGs (one fixed after the cap with a mutation-proven test, 9ae33eee05; one deferred)
and four NITs.
**Total findings:** 37 (0 BLOCKERs, 17 WARNINGs, 2 CONVENTIONs, 18 NITs)
**Fixed:** 27 | **Deferred:** 10 | **Asked (awaiting user):** 0

### Validation
- Local, at 9ae33eee05: every test that reads doneWhenResults, checkCounts, setBuilt, the task guide or the built route,
  plus every cli.* and tools.windows* test: 3173 tests, 3132 pass, 0 fail, 41 skipped.
- Page tests (web*.test.js, 492 files) at 9dd4db551a, after the last web/index.html change: 4059 pass, 0 fail.
- Tests that read server.js (293 files) at b9aa24a281: one run had 1 failure that two reruns did not repeat (6362 pass,
  0 fail); the failing test was not named. Recorded, not explained.
- iOS: ios/LogicTests/run-taskpage.sh at 1d9a15f72e: PASS 1233/1233, including the two new checks.
- Mutation checks: the checkdates test (review 3) and the withdrawn-file refusal test (review 8) fail without their fix.
- Mortals validation is queued for after the PR opens.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html task row counted a replaced report as "not met" --> FIXED (9dd4db551a)
- [WARNING] engine/tasks.js refusal said "reported not met" for a replaced report --> FIXED (9dd4db551a)
- [WARNING] engine/tasks.js the replacing mark itself skipped the note rule --> FIXED (9dd4db551a)
- [NIT] checkdates let a stamped met report wait for a date --> FIXED; empty cards FILE --> FIXED; tasklist wording --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the refusal wording from iteration 1)
- [WARNING] engine/tasks.js replacing-mark refusal advised reporting first, which loops --> FIXED (d668e21855)
- [NIT] an unmet report hidden by a stamped one in the wording --> FIXED; ranOnRecord comment --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] the later-mark refusal detours through a second refusal --> FIXED (daec46bed2, then superseded in iteration 4)
- [WARNING] the documented redo costs a refusal and a second round --> FIXED (daec46bed2 time rule; REVERTED in iteration 4, see there)
- [WARNING] raw file name in the refusal (quote, direction override) --> FIXED (daec46bed2, plainName)
- [WARNING] the checkdates test could not fail --> FIXED (daec46bed2, moved into checkdates-9513; mutation-proven)
- [NIT] multi-file advice shows one --file --> FIXED in iteration 5; BOM parity --> FIXED; same-millisecond stamp test --> FIXED in iteration 5

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 2 of the above (the time rule and its comment, from iteration 3)
- [WARNING] the time rule leaves a report made against the old file unstamped --> FIXED (aeaa1f2935, every report stamped again; time rule rejected)
- [WARNING] a checker's mark between moves the time line --> FIXED by the same revert
- [WARNING] comment contradicts the rule --> FIXED (true again after the revert)
- [WARNING] doctrine block says the note is optional --> DEFERRED: the block is versioned and size-capped in every agent's brief (the edit pushed the pm brief over its guard); the task guide, the refusals and the built reply carry the rule
- [CONVENTION] web tests read the page source --> DEFERRED: tskRow and paintTaskPage cannot be lifted alone
- [NIT] several files: only the first name is stored --> DEFERRED: documented choice; BOM in the pipe --> FIXED; empty list for a repo with no cards --> DEFERRED: "Leave out --cards" works

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] a noted replacing mark sets reports aside with no word to the agent --> FIXED (b9aa24a281, stampedReports and the built reply's summary line)
- [WARNING] a refusal points at a file not stored yet --> FIXED (b9aa24a281, note first for a mark that sends files)
- [WARNING] advice drops files from a multi-file mark --> FIXED (b9aa24a281, "the same --file arguments")
- [NIT] same-millisecond stamp test --> FIXED; count of all checks in the wording --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the reply count)
- [WARNING] ios TaskPageLogic ignores the stamp --> FIXED (1d9a15f72e, with a logic test)
- [WARNING] doctrine order --> duplicate of iteration 4's deferral
- [NIT] one-fingerprint mark --> FIXED; reply counted unmet reports --> FIXED; install comment --> FIXED; first name only --> duplicate

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] the general refusal gives a command with no --file to a mark that sends files --> FIXED (413dd7772e)
- [WARNING] the not-met refusal, same --> FIXED (413dd7772e)
- [CONVENTION] the report shape comment lacks replaced --> FIXED (413dd7772e)
- [NIT] example always names check 1 --> DEFERRED: pre-existing wording, gets through; moved reports stamped --> DEFERRED: wording only, checkdates unaffected; raw array count --> DEFERRED: no shape writes a mismatch

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (heldFile from iteration 7)
- [WARNING] a withdrawn file is not counted as held when choosing the refusal --> FIXED (9ae33eee05, after the cap, test fails without it)
- [WARNING] count and example name every check, not the stale ones --> DEFERRED: duplicate of iteration 7's NIT
- [NIT] doctrine --> duplicate; CLIs check only the stamp's time --> DEFERRED: no stored shape differs; NBSP parity --> DEFERRED: no shape produces it; one vacuous assertion beside a real one --> DEFERRED
Stopped at the cap; nothing open is a BLOCKER.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html | BRANCH | row counts replaced as not met | FIXED | 9dd4db551a |
| 2 | 1 | WARNING | engine/tasks.js | BRANCH | refusal says not met | FIXED | 9dd4db551a |
| 3 | 1 | WARNING | engine/tasks.js | BRANCH | replacing mark skips note | FIXED | 9dd4db551a |
| 4 | 2 | WARNING | engine/tasks.js | SELF | report-first advice loops | FIXED | d668e21855 |
| 5 | 3 | WARNING | engine/tasks.js | BRANCH | raw name in refusal | FIXED | daec46bed2 |
| 6 | 3 | WARNING | engine.donewhen-replaced-9803.test.js | BRANCH | checkdates test vacuous | FIXED | daec46bed2 |
| 7 | 4 | WARNING | engine/tasks.js | SELF | time rule leaves stale reports | FIXED | aeaa1f2935 |
| 8 | 4 | WARNING | engine/defaults.js | BRANCH | doctrine order | DEFERRED | size-capped block |
| 9 | 5 | WARNING | engine/tasks.js, server.js | BRANCH | silent set-aside | FIXED | b9aa24a281 |
| 10 | 5 | WARNING | engine/tasks.js | BRANCH | multi-file advice | FIXED | b9aa24a281 |
| 11 | 6 | WARNING | ios/Kosmos/TaskPageLogic.swift | BRANCH | iOS ignores stamp | FIXED | 1d9a15f72e |
| 12 | 7 | WARNING | engine/tasks.js | BRANCH | no --file in advice | FIXED | 413dd7772e |
| 13 | 8 | WARNING | engine/tasks.js | SELF | withdrawn not held | FIXED | 9ae33eee05 |

### NITs (non-blocking, across all iterations)
- Deferred: first replaced name only (4), empty list with no cards (4), example names check 1 (7), moved reports stamped (7), raw array count (7), CLIs check only the time (8), NBSP parity (8), one vacuous assertion (8).

### Strengths (across all iterations)
- The stamp is stored once, at write time, and the engine, both CLIs, the web page and iOS read one fact.
- The report is kept on the record and marked, never deleted; a fresh report in the same words is written.
- Each refusal was followed literally by a reviewer and gets the agent through; the built reply says when reports are set aside.
- Item 2's late flags apply only when every word left is a flag with the message on stdin; item 3 matches across both CLIs.

### Rebase
Rebased onto main 680a33a32f on 2026-12-03 with no conflicts. The added and removed lines are byte-identical to the reviewed
diff (compared with the +/- lines only); only context and offsets moved, so diff_hash is recomputed and no review is repeated.

### Added after review (Ice Cream Kitty, 2026-12-03T21:00:43Z): browser check for the page change
- PR #9826's Windows shard 2 failed tools.shell-shard-4317 because run-tests.sh's #1720 guard found web/index.html changed with no browser-check assertion. That was a real gap: no round had asked for one.
- docs/browser-checks/render-checkresults-8464.js now pins the Tasks row ("0 of 1 check reported met, 1 reported before a file was replaced") and the task page line, light and dark, 1400 and 390, with the fixture built through tasks.setBuilt. A test-only change, measured rather than reviewed: headless run all PASS; against main's web/index.html all six new assertions FAIL.
- diff_hash recomputed.
