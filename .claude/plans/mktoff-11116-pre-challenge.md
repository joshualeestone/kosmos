---
pre_challenge: true
method: challenge-loop
branch: mktoff-11116
diff_hash: ea7749e146a4e411739b49c24b10f052abbb9c7213d737d2d681034145faacd1
validation: focused (browser checks via tools/browser-checks.sh allowlist: render-orgchart-import-1280 45/45, render-orgchart-file-4559 all passed; mobile-shots create-team, nl-create-team, market at desktop light, chromium and webkit, 6 shots 0 errors; node --test wired, indexed, pr-select-4119, windows parity, catalogue.workflowteams-10403; full gate on CI)
subdir_audit: passed
timestamp: 2026-12-14T23:57:17Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes (iteration 5 raised no BLOCKER, WARNING or CONVENTION)
**Total findings:** 7 (0 BLOCKERs, 5 WARNINGs, 2 CONVENTIONs, NITs below)
**Fixed:** 7 | **Deferred:** 0 | **Asked (awaiting user):** 0

Reviews diffed origin/marketon-11111...HEAD: this branch is built on the unmerged #11111 branch (PR 11117) and is rebased onto main once that merges, so this proof's diff_hash (against origin/main) is regenerated then.

Controls run by hand on a sandbox board: render-orgchart-import-1280 handed a WRONG sandbox data root fails "the board itself reads the marketplace off" ({"on":true}, 44/45); handed the board's own root it passes 45/45, and afterwards the board reads on again with no file left. lib-marketplace-off restore: SIGTERM, SIGHUP, a throw and a normal exit leave no file; a saved {"on":true} comes back; with a second SIGTERM listener that never exits (Playwright's shape) the setting is back before it runs and the process exits 143 after 3 s; with the signal handlers removed, SIGTERM leaves the file (the perturbation arm).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/lib-marketplace-off.js:25 - restore on 'exit' does not run on a signal --> FIXED (6ea33b1f4)
- [WARNING] docs/browser-checks/mobile-shots.js:244 - after's PUT is relative, relies on go leaving the board's origin --> FIXED (6ea33b1f4: recorded as the weakest premise in the plan)
- [NIT] mobile-shots restore writes {on:true} where no file was; [NIT] require at load

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 1 of the above (README row written in iteration 0's commit, reworded in 6ea33b1f4)
- [WARNING] docs/browser-checks/README.md:622 - rows claimed the checks test the board's team list --> FIXED (b2952ebf2)
- [CONVENTION] docs/browser-checks/README.md:990 - unwrapped spliced line --> FIXED (b2952ebf2)
- [NIT] SIGHUP not handled --> FIXED (b2952ebf2); [NIT] "runner timeout" untrue --> FIXED (b2952ebf2); [NIT] requireSandbox says POST; [NIT] in-page fetch vs page.request

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] docs/browser-checks/lib-marketplace-off.js:36 - signal handler exits before Playwright closes the browser --> FIXED (0c121c161)
- [NIT] exitCode comment --> FIXED (0c121c161); [NIT] #11111 citation (confirmed on the card); [NIT] README breaks

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] docs/browser-checks/lib-marketplace-off.js:39 - Playwright's SIGTERM/SIGHUP handlers never exit, so deferring left the check running --> FIXED (9605d1f9a: exit after BROWSER_CLOSE_MS)
- [CONVENTION] docs/browser-checks/render-orgchart-file-4559.js:23 - run line lacks AGENT_WORKFORCE_DATA --> FIXED (9605d1f9a)
- [NIT] import-1280 run note --> FIXED (9605d1f9a); [NIT] plan "no later B8 check reads it" too broad --> FIXED (9605d1f9a); [NIT] lib-sandbox-guard's count of guarded checks (already stale on main)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] a --remote mobile-shots run not exercised; [NIT] stray blank line in the plan
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | docs/browser-checks/lib-marketplace-off.js:25 | BRANCH | no restore on a signal | FIXED | 6ea33b1f4 |
| 2 | 1 | WARNING | docs/browser-checks/mobile-shots.js:244 | BRANCH | relative after PUT premise | FIXED | 6ea33b1f4 (plan) |
| 3 | 2 | WARNING | docs/browser-checks/README.md:622 | SELF | rows overclaimed the team list | FIXED | b2952ebf2 |
| 4 | 2 | CONVENTION | docs/browser-checks/README.md:990 | SELF | unwrapped line | FIXED | b2952ebf2 |
| 5 | 3 | WARNING | docs/browser-checks/lib-marketplace-off.js:36 | SELF | exit before browser close | FIXED | 0c121c161 |
| 6 | 4 | WARNING | docs/browser-checks/lib-marketplace-off.js:39 | SELF | SIGTERM/SIGHUP never exit | FIXED | 9605d1f9a |
| 7 | 4 | CONVENTION | docs/browser-checks/render-orgchart-file-4559.js:23 | BRANCH | run line lacks data root | FIXED | 9605d1f9a |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- mobile-shots restore writes {on:true} where there was no file (reads the same; plan)
- requireSandbox's refusal says "sends POST requests" though the write is a file
- in-page fetch for the restore rather than page.request (the task-close sibling uses the same form)
- lib-sandbox-guard README counts guarded checks (stale before this branch)
- a --remote mobile-shots run not exercised
- stray blank line in the plan

### Strengths (across all iterations)
- The new first check asks the board over HTTP, so a wrong data root fails it (shown by the control above).
- requireSandbox runs before marketplaceswitch is required, so nothing is written outside a sandbox.
- The restore puts back exact bytes, once, on every exit path, and a failed restore fails the run.
- The mobile pair follows the documented go/after pattern; noServiceWorker dropped with the page stubs.
