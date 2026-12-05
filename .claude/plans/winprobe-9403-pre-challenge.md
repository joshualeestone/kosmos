---
pre_challenge: true
method: challenge-loop
branch: winprobe-9403
diff_hash: c3ffd4ea7133997717da46eea8a29bc64d962593a86fde3e434845e5f9340a2a
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T04:01:27Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9403. A Windows-only measurement, no product code: tools/windows/restart-lag-9403.js runs an account move's
async restart (remove.restartAsync, three agents) with the REAL reads (schtasks /Query, and a stub claude.exe that
waits 600 ms for `claude agents --json`) on a GitHub-hosted Windows runner, and probes the event loop every 5 ms.
Workflow .github/workflows/windows-restart-lag-9403.yml (workflow_dispatch, and pull requests that touch the files it runs).
Three blind rounds over the whole branch against origin/main. Round 3 found nothing above MINOR: converged.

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
