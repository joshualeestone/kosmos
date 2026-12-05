---
pre_challenge: true
method: challenge-loop
branch: winprobe-9403
diff_hash: f9199d53163764c1b6d2196ff66059aa1e59eb9f3d47b41093decb5a5cfde79f
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T04:44:35Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9403. A Windows measurement that found one synchronous read a move still made, and the fix for it: tools/windows/restart-lag-9403.js runs an account move's
async restart (remove.restartAsync, three agents) with the REAL reads (schtasks /Query, and a stub claude.exe that
waits 600 ms for `claude agents --json`) on a GitHub-hosted Windows runner, and probes the event loop every 5 ms.
Workflow .github/workflows/windows-restart-lag-9403.yml (workflow_dispatch, and pull requests that touch the files it runs).
Five blind rounds over the whole branch against origin/main. Round 5 found nothing above MINOR: converged.

Validation: the 209 guard and related test files on 853f1235e1 (queued-heavy turn, END rc=0 at 22:00:53 CST):
2743 tests, 2569 pass, 0 fail, 174 skipped. The measurement itself runs only on the Windows runner; its result is
posted on the card from the PR's run.

#### Iteration 1: findings fixed in eaf2d5ed7e
- No data-folder sandbox (it turns on the #9549 guard, a path a person's board never takes); a warm-up outside the probe; the stub's delay tied to the async read.

#### Iteration 2: 1 MAJOR, MINORs, fixed in 394ecc4789
- [MAJOR] the last agent's tail was unmeasured: a sleep and a final gap read after the loop.
- [MINOR] spawn and execSync counted too; exact counts; a move's own options.
- [MINOR, not covered, on the card] a real board's cold roster cache reads synchronously (comment 7431311685).

#### Iteration 3: MINOR only, fixed in 853f1235e1
- Other synchronous commands asserted zero; /Query at least one per agent; the control arm runs the same probe; the workflow's paths list every module the script runs.

#### Iteration 4: 1 MAJOR, fixed
- [MAJOR] arm A warmed the task-spec cache that a move empties (setAccount -> install -> forgetTaskSpec), hiding one sync
  /Query /XML per agent. Arm A now starts cold (c28a7f0207: 3 sync, run 47479421667); fixed in product code (158f0f0e53:
  win32job.cachedTaskSpecAsync, asked first by remove.restartSteps; 0 sync, gap 20 ms, run 47479534284).

#### Iteration 5: MINOR only
- Fixed in 07f6ce7726: per-task spec generation; wiring test engine/remove.spec-async-9403.test.js; plan updated.
- Left, stated in the plan: a read starting between a forget and its /Create (pre-existing for the sync read); the async
  read bounded by execFile's 20 s timeout as jobForWin32Async already is.

Validation on 07f6ce7726: 60 related test files, 780 tests, 767 pass, 0 fail, 13 skipped (queued-heavy END rc=0).
