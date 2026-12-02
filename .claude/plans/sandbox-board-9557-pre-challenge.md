---
pre_challenge: true
method: challenge-loop
branch: sandbox-board-9557
diff_hash: 02c477dd7347d7e009b31d98a207c033dde28e17e5dbdc03b18210b2cf827024
validation: passed (box-safe equivalent; the generic helper was not run, see below)
subdir_audit: passed
timestamp: 2026-12-01T16:03:47Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 (a fresh blind reviewer each round)
**Converged:** Yes. Round 6 returned no new BLOCKER, WARNING or CONVENTION.
**Total findings:** 0 BLOCKERs, 9 WARNINGs, 2 CONVENTIONs, plus NITs
**Fixed:** all 9 WARNINGs and both CONVENTIONs, each with a test that fails on the code before its fix | **Deferred:** NITs only (listed in the plan) | **Asked (awaiting user):** 0

**Validation, stated exactly.** The skill's generic `validation_log_run_or_skip` was NOT run. For this repo it runs `yarn test` (the whole suite with no schtasks preload), which on this Windows box makes thousands of REAL Task Scheduler calls. Everything below ran on the final rebased commit (9b3fc9e4e0, main f5ef5ab01b) through `kosmos-scripts/no-schtasks-preload.cjs`:
- **Comparison against main:** every test file mentioning win32job, win32board, the update module or the rollback route, plus the six policy tests (126 files), run on this branch AND on a clean worktree of main, compared by fail count and failing names. No file differs except the two new test files (absent on main), and none fails on either side.
- **Frozen roots:** `tools/check-frozen-roots.js engine` passes (only the known FOLDER_MEMO entry, which #9592 removes).
- **8.3 TEMP:** the new and changed suites also pass under an 8.3 TEMP.
- **server.test.js** (370/370) and the other files touching the rollback route.
- **The real install was left alone:** the real anchor's files (C:\Users\joshu\AppData\Local\Kosmos\runtime) were unchanged (mtimes) after every test run. Every test passes the sandbox's own roots in `opts.env`.

### Per-Iteration Breakdown (full detail in .claude/plans/sandbox-board-9557.md)

#### Iteration 1
- [WARNING] HOME-only sandbox rewrote the person's anchor before the refusal --> FIXED (anchorWriteRefusal before any write; test)
- [WARNING] a sandbox could register the person's missing board/watchdog task --> FIXED (absentRefused for the two singletons; test)
- [CONVENTION] the own-task control was circular --> FIXED (round trip through the XML the boot writes; found and fixed boot calls that read the real claim file)

#### Iteration 2
- [WARNING] HOME-only still registered a NEW agent task, anchoring first --> FIXED (sandboxRefusal refuses absent when the anchor is ''; test)
- [WARNING] a test's `remove` would have deleted the real claim file if the guard regressed --> FIXED (sandbox env on every call)

#### Iteration 3
- [WARNING] a moved USERPROFILE made a HOME-only sandbox read as the product (a regression from round 2's NIT) --> FIXED (account home via os.userInfo; realpath compare; test)
- [WARNING] a sandboxed board could start a Windows update into the person's install --> FIXED (installOwner 'sandbox' on win32; new test file)

#### Iteration 4
- [WARNING] a sandboxed board still offered and started the rollback --> FIXED (rollbackOffer, beginRollback, the route; tests)

#### Iteration 5
- [CONVENTION] the Windows held card arm had no test --> FIXED (sandbox + product tests); NIT taken: beginInstall refuses a sandbox itself (test)

#### Iteration 6
No new BLOCKER, WARNING or CONVENTION. NITs: comment and plan wording (fixed); AGENT_WORKFORCE_DATA=%LOCALAPPDATA% (left, on record).

**Amended after review (12-01, Mac CI):** the round-trip control respelled AGENT_WORKFORCE_DATA (upper case plus a trailing backslash) on every platform. On a Mac that spelling names another folder, so the control failed there (Baron Draxum, three TMPDIR forms, 7 of 8 passing). The respelling is now Windows-only, and off Windows the round trip runs with the folder's own spelling. This is a test-only change. On Windows the arm still passes and still goes red when win32job.lineRunsBoot's case folding is removed (checked). diff_hash recomputed.

**Amended again (12-01, Baron's reading):** the cause was not the spelling. win32board.install writes the task line with the platform's own path.join, while sandboxAnchoredPath uses path.win32.join, so off Windows the two never match (and the arm's mkdirSync made a folder named with backslashes). The round trip is now Windows-only (`skip` off win32, with the reason), and its first body is restored (upper case plus a trailing backslash, unconditional). This is a test-only change. On Windows it runs and passes (8/8, 0 skipped). tools/windows-tests.js selects the file for the Windows CI job (checked with its own selectFiles). diff_hash recomputed.
