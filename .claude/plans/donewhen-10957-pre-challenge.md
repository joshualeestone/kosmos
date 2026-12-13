---
pre_challenge: true
method: challenge-loop
branch: donewhen-10957
diff_hash: d2bd89523b2740cb8f7803b9edc30265e6c639770823366957fc59983cac1c7f
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T06:05:00Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

This is a re-run. The earlier proof matched the reviewed code at d636a12f58; a 7-line test-only commit
after it (0d59cf4cb4, the Windows skip passed bare so node ignored it) was never reviewed, and the merge
pool refused the PR for that. This run reviewed the whole branch again from that head.

**Iterations:** 3
**Converged:** Yes
**Total findings:** 3 actionable (0 BLOCKERs, 2 WARNINGs, 1 CONVENTION), 12 NITs
**Fixed:** 3 | **Deferred:** 0 (one finding half-deferred, see iteration 2) | **Asked (awaiting user):** 0

Validation: baseline on 0d59cf4cb4 passed (6092 pass, 0 fail). The run on 4311e6b4fb was discarded:
I edited the worktree while it ran (its 2 reds were web.autobalance-quiet-9795 and web.yourday-9944, in a
run that crossed midnight; both files pass 34 of 34 alone). Final validation on f3baeb96d7: 6093 pass,
0 fail, 14 skipped, clean tree.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] engine/tasks.donewhen-replaced-10957.test.js:342 - nothing held the agent's view of the replaced checks quoted; dropping own() passed every test --> FIXED (4311e6b4fb: new test, red when own() is removed)
- [CONVENTION] engine/tasks.js:2370 - the kosmos#10957 note sat between the #5152 JSDoc and setDoneWhen --> FIXED (4311e6b4fb: moved above the JSDoc)
- [NIT] engine/taskactphrase.test.js:34 - no done-when-set fixture with replaced in the engine/page parity list
- [NIT] install/kosmos:9427 - a backslash prints twice in the shell CLI (raised again as a WARNING in iteration 2)
- [NIT] cli.donewhen-replaced-10957.test.js:198 - Windows control-character stripping and indent not pinned
- [NIT] server.js:31228 - top-level replaced shares a name with the per-check replaced mark

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos:9468 - the shell CLI prints JSON escapes literally for a backslash, newline or tab in an old check --> FIXED for the backslash (f3baeb96d7: unescaped after the sed; a C:\logs case runs on both CLIs and is red without it). The newline/tab half is not real: checksListed folds every whitespace run to one space before the CLI sees it.
- [NIT] engine/tasks.js:2459 - dropped is computed on paths that ignore it
- [NIT] engine/tasks.js:2362 - two stacked comment blocks over setDoneWhen
- [NIT] cli.donewhen-replaced-10957.test.js:35 - module-level answer shared between tests

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] cli.donewhen-replaced-10957.test.js:23 - LISTED fixture carries rows this file does not use
- [NIT] install/kosmos:9466 - the greedy sed relies on dropped being the last key
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/tasks.donewhen-replaced-10957.test.js:342 | BRANCH | agent view of replaced checks not held quoted | FIXED | 4311e6b4fb |
| 2 | 1 | CONVENTION | engine/tasks.js:2370 | BRANCH | note between JSDoc and its function | FIXED | 4311e6b4fb |
| 3 | 2 | WARNING | install/kosmos:9468 | BRANCH | shell CLI printed a backslash twice | FIXED | f3baeb96d7 |

### NITs (non-blocking, across all iterations)
- [NIT] engine/taskactphrase.test.js:34 - parity fixture without replaced (iteration 1)
- [NIT] cli.donewhen-replaced-10957.test.js:198 - Windows stripping and indent not pinned (iteration 1)
- [NIT] server.js:31228 - replaced key name shared with the per-check mark (iteration 1)
- [NIT] engine/tasks.js:2459 - dropped computed on paths that ignore it (iteration 2)
- [NIT] engine/tasks.js:2362 - stacked comment blocks (iteration 2)
- [NIT] cli.donewhen-replaced-10957.test.js:35 - shared module-level answer (iteration 2)
- [NIT] cli.donewhen-replaced-10957.test.js:23 - LISTED fixture wider than needed (iteration 3)
- [NIT] install/kosmos:9466 - greedy sed relies on key order (iteration 3)

### Strengths (across all iterations)
- Nothing is refused: the change records and reports, and a first list, the same list, a one-check change and a clear record nothing, each tested (iterations 1, 2, 3)
- dropped is computed inside the one write that drops the reports, so the count matches what went (iteration 3)
- All three copies of the activity sentence (engine, web, iPhone) changed together, each tested; the web copy renders through esc() (iteration 3)
- The Windows CLI tests run on every platform; the bash CLI tests skip on win32 with a reason (iterations 2, 3)
