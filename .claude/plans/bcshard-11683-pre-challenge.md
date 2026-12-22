---
pre_challenge: true
method: challenge-loop
branch: bcshard-11683
diff_hash: daf80dcb01075e77cbdd1083526fadb12572fd1099359c7bd59b7e2bf66f1511
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T03:14:39Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 13 (0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 8 NITs), plus 1 synthetic validation BLOCKER
**Fixed:** 4 | **Deferred:** 2 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER (synthetic, from the validation run beside it), 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (ITER_COMMITS was empty)
- [BLOCKER] initial-validation: test-support.tmpscope-first-9104 red, tools.bc-shard-11683.test.js never requires tmpscope --> FIXED (86d7455328)
- [WARNING] .github/workflows/browser-checks.yml (aggregate step) - the SELECT_FAILED branch was unreachable behind SHARDS_RESULT, so a failed selection read as a red shard --> FIXED (86d7455328): selection checked first, order pinned by the guard, mutation back to the old order reds the guard
- [WARNING] .github/workflows/browser-checks.yml:125 and docs/browser-checks/README.md - header and README still said browser-checks runs the checks --> FIXED (86d7455328)
- [NIT] browser-checks.yml timeout comment "100 checks at most" untrue past 600 --> fixed in 86d7455328
- [NIT] tools/test-browser-checks-workflow.sh abort messages named the wrong job --> fixed in 86d7455328
- [NIT] tools/bc-shard.js NAME wider than bc-mac-only.js's rule --> left: its only input is bc-mac-only's output
- [NIT] .claude/plans/bcshard-11683.md shard-count sentence read as self-contradictory --> fixed in 86d7455328

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] browser-checks.yml:362 - would a skipped shard job still expand fromJSON on an empty linux_shards? --> DEFERRED: GitHub evaluates a job-level if before building the strategy matrix (which is why the matrix context is unavailable in jobs.<id>.if), so a failed select skips the job unexpanded; even in the worst case the run goes red, never green
- [WARNING] browser-checks.yml:477 - a reader matching browser-checks* by prefix now also sees shard check runs --> DEFERRED: no reader in the repo or on the fleet Mac matches by prefix (grepped ~/.local/bin, the handoff scripts, the runbooks: only path patterns and process lists); a prefix reader would see shard verdicts that always agree with the aggregate
- [NIT] docs/browser-checks/README.md:113 uneven wrap
- [NIT] the 150-minute shard limit could come down once shards are measured (the plan measures them)
- [NIT] bc-shard.js NAME refuses a comma, which fails loudly in select (the safe direction)
**Converged** - no new actionable findings after deduplication; validation 2 green (586 pass, 0 fail) on 86d7455328.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | initial-validation | BRANCH | new test misses tmpscope first | FIXED | 86d7455328 |
| 2 | 1 | WARNING | browser-checks.yml aggregate | BRANCH | unreachable SELECT_FAILED branch | FIXED | 86d7455328 |
| 3 | 1 | WARNING | browser-checks.yml:125, README:113 | BRANCH | stale job descriptions | FIXED | 86d7455328 |
| 4 | 2 | WARNING | browser-checks.yml:362 | BRANCH | matrix expansion on a skipped job | DEFERRED | if is evaluated before the matrix |
| 5 | 2 | WARNING | browser-checks.yml:477 | BRANCH | prefix readers see shard checks | DEFERRED | no prefix reader exists; verdicts agree |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- bc-shard.js NAME rule wider than bc-mac-only.js (iteration 1)
- README paragraph wrap (iteration 2)
- lower the 150-minute shard limit after measuring (iteration 2)
- a comma in a name fails loudly in select (iteration 2)

### Strengths (across all iterations)
- each shard keeps its own empty-list guard and bc-shard.js refuses an empty list, so no path reaches "run every check" (iteration 1)
- the aggregate keeps the browser-checks name, runs unless cancelled and goes red on any non-success, so a skip never reads as a pass (iterations 1 and 2)
- round-robin dealing in sorted order keeps shards within one of each other and spreads the render-* family; the test covers 353 checks, the cap, refusals and the CLI (iterations 1 and 2)
