---
pre_challenge: true
method: challenge-loop
branch: legacycodex-8593
diff_hash: d7ea558e47f5e6e9a883076119ac49e2daea028521442ac0029a2e21ad4fcf7c
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T08:44:22Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped by the fleet's 8-round review rule after iteration 8 (one reviewer at a time, last round whole-branch), with no BLOCKER open. Not a user stop.
**Validation:** full local suite PASSED on head 3cff5aa697 (node: 32147 tests, 0 failing; shell shards green; validation-log hash d7ea558e47f5, the hash above).
**Reviewer models:** fresh blind agents across three models, alternated per round. The per-round model was not recorded before the session restarted at 01:58 CST, so it is listed as unknown below rather than reconstructed.

The decisions taken in each round are the ledger in `.claude/plans/legacycodex-8593.md` (sections "Review round N decisions"). Summary of what each round changed. The category on each line is RECONSTRUCTED from the plan's decision notes after the restart, not copied from the reviewers' output, which did not survive it:

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** unknown (not recorded)
**Self-generated:** 0
- [WARNING] engine/runnerupgrade.js — the sweep downloads the pin without a confirm on a Mac whose own Codex is older --> DEFERRED: same as the managed upgrade (#8606), gated by live execution and the brake; said in the header
- [WARNING] engine/runners.js — version shape differed from installedVersion --> FIXED (aligned; a prerelease reads null)
- [NIT] engine/runners.js — Homebrew formula (Cellar) layout not read --> DEFERRED: measured, only the cask exists

#### Iteration 2
**Reviewer model:** unknown (not recorded)
- [WARNING] engine/runnerupgrade.js — a Mac that uses Codex only outside Kosmos would get a download --> FIXED (codexAgents gate)
- [WARNING] engine/runners.js — a person's Codex newer than the pin --> FIXED in round 2, REVERTED in round 3 (it switched off the restart sweep)

#### Iteration 3
**Reviewer model:** unknown (not recorded)
- [WARNING] server.js — codexAgents wiring could go inert with every test green --> FIXED (shared helper runnerrestart.hasCodexAgent plus a source test)

#### Iteration 4
**Reviewer model:** unknown (not recorded)
- [WARNING] engine/runners.js — Connect's Install now downloads instead of answering installed --> DEFERRED: intended, said at the resolveBin comment

#### Iteration 5
**Reviewer model:** unknown (not recorded)
- [BLOCKER] engine/runners.js — on an x64 node the pinned arm64 build would be refused three times a run --> FIXED (stale only where the pinned build can run)

#### Iteration 6
**Reviewer model:** unknown (not recorded)
**Self-generated:** 1 (a round-5 sentence)
- [WARNING] engine/runnerupgrade.js — claim that stopped Codex agents count for the gate was false --> FIXED (claim deleted, not reworded)

#### Iteration 7
**Reviewer model:** unknown (not recorded)
- no decisions recorded in the plan for this round

#### Iteration 8 (whole branch)
**Reviewer model:** unknown (not recorded)
- [WARNING] engine/runners.js — installing() is true for seconds during the swap --> DEFERRED: same window as a managed upgrade, clears itself
- [CONVENTION] engine/runners.legacy-codex-8593.test.js — controls loop could be answered by an earlier receipt --> FIXED (resetForTests per case), commit 3cff5aa697

### Outstanding questions (ASKED)
- none

### NOT COVERED (follow-up)
- An agent started on the old Codex before the pin lands stays refused until restarted: kosmos#9374 (branch restartold-9374, stacked on this one).

### Strengths
- The person's own Codex is never touched; the pin installs beside it and writes no upgrade stamp.
- Mutants recorded in the plan: drop the resolveBin arm (5 red), drop the managed condition on `upgrading` (1 red).
