---
pre_challenge: true
method: challenge-loop
branch: rootacl-8439
diff_hash: 7c1832c67319c6003be16d984282048a11dc1bbd83b49f11a69d5ef332454c87
validation: yarn test:pre-pr PASSED on main d2d49d001b (rc 0, 67 files, 521 tests, 0 fail, 14:33 CST; the first run went red on rawwrites-8718, fixed in c1233cd0b3); engine/win32rootacl-8439.test.js, store.mode-hardening-1760, windows-tests-1777, windows-test-times-9562 and every-test-runs 56 tests, 0 fail; Homer's run of the test file on the Windows box 13/13 at 37c9ba2d3a; the real board start on a GitHub-hosted Windows runner (run 46717642542) all pass, the kill proof included; after #9641's Windows CI went red on two fixture arms, the fixed test file measured on the hosted runner (run 46748671881) elevated 13/13 and as a standard user 13/13, 0 skipped
subdir_audit: not run (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-01T21:28:14Z
iterations: 8
converged: false
explicit_override: loop stopped at its cap of 8 rounds (usage rule) with no BLOCKER open; Splinter's three merge conditions (Homer's Windows rerun, a live proof with a kill between the icacls calls, an off switch) are met and stand in for a ninth reader
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, the cap. Rounds 1 to 3 were Homer's, rounds 4 to 8 Renet Tilley's.
**Converged:** No round returned zero findings. The loop stopped at its cap with no BLOCKER open. Round 8's only WARNING had a premise that was measured false, and it is hardened with a test anyway.
**Total findings, rounds 4 to 8:** 4 real WARNINGs fixed; 1 WARNING whose premise was false, hardened anyway; NITs taken or declined, each with its reason.

The full record of every round is in `.claude/plans/homer-win-rootacl-8439.md`, and so are Splinter's merge conditions and the real-board CI runs.

### Per-Iteration Breakdown

#### Iteration 1 to 3 (Homer)
- See the plan. These rounds covered: a network drive locked against the board, explicit entries surviving `/grant:r`, a child keeping its own entry, a resumable reset marker, `icacls /C` exiting 0 past failures, and junctions followed by `/T` (a BLOCKER, fixed by a walk that never enters a reparse point).

#### Iteration 4 (Renet Tilley)
- [WARNING] A failed icacls call left the folder letting nobody in. Fixed, and later superseded by iteration 7.
- [WARNING] A failed write of the `started` marker was ignored. Fixed: nothing is changed without the marker, and the folder is read again before the walk.
- The link check, and arms for the three asks.

#### Iteration 5 (opus)
- [WARNING] The walk could report itself complete when it was not. Fixed: it must print `complete`, and any path it failed on fails the start.
- [WARNING] After a double failure, a folder that let nobody in was read as private. Fixed: it is reported, and the undo is claimed only when it worked.

#### Iteration 6 (sonnet)
- [WARNING] The pass-down guard ignored `PropagationFlags` and Deny entries. Fixed: it needs `PropagationFlags` None, and no Deny for the person or their groups.

#### Iteration 7 (opus)
- [WARNING] One kill during the single icacls call could leave the folder letting nobody in. Fixed by order: grant first, then strip, as two calls, with no undo.

#### Iteration 8 (sonnet)
- [WARNING] "AGENT_WORKFORCE_DATA at D:\ would have D:\ rewritten." The premise is false: `dataRootFor` always joins the app name. Hardened anyway: only a folder named Kosmos or AgentWorkforce is changed.

### After the loop
- Splinter's conditions:
  - Homer's rerun at 37c9ba2d3a: 13/13.
  - A real board start on a GitHub-hosted runner: all checks passed, the kill proof included, after run 46716273204 found and fixed an 8.3 short-path refusal.
  - The off switch, `KOSMOS_PRIVATE_DATA_FOLDER=0`.
- pre-pr went red on rawwrites-8718. The marker is now fsynced, and the count is raised with the reason.

### After the PR opened
- #9641's Windows CI went red on the two lockout-guard arms. The cause was a fixture that could not build its scenario on an elevated admin host: there `icacls /inheritance:r` keeps the inherited entries. The fixture now builds in steps and reads its result back.
- Measured on the hosted runner: elevated 13/13 and as a standard user 13/13. The guard was correct throughout.
