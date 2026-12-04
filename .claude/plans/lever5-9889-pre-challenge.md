---
pre_challenge: true
method: challenge-loop
branch: lever5-9889
diff_hash: ca3416ab2ef679a683a46442334546694b0bc953aa6d098a2e60360790fc1e24
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T19:43:26Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (iteration 2's two WARNINGs repeated iteration 1's, both already recorded in the plan)
**Total findings:** 3 actionable (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 2 | **Deferred:** 1 | **Asked (awaiting user):** 0

**Validation:** focused, per Splinter 11-30 (no whole-suite local run; CI runs the suite). Every test that reads test.yml: 10 shell tests (test-runner-scale-export-5727, test-cut-shape-6977, test-run-tests-cuthome-9636, test-ci-runner-job-guard-5488, test-ci-tree-reuse-9526, test-ci-runner-setup-4601, test-ci-gate-armed-2518, test-ci-plans-only-reuse-5488, test-ci-created-url-6742, test-ci-runner-route-5488) all rc 0. Plus ci.main-runs-finish-4021, tools.shell-shard-4317 and the three meta tests: 63/63. Run via queued-heavy at the final code. The YAML parses (ruby).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 (ITER_COMMITS empty)
- [WARNING] .github/workflows/test.yml:295 — blob:none on every suite entry: the node shards' browser-checks-pr-select-4119 test would fetch many past copies of the 7.2 MB web/index.html on demand --> FIXED (365868c219): only the `platform: mac` entry (shell macOS) gets the filter
- [WARNING] tools/lib/browser-check-surface-gate.sh:110 — a failed on-demand fetch turns the #2518 surface gate off with a green result --> FIXED (365868c219): the node shards and Linux shell shards keep a full clone and run the same gate (run-tests.sh:1388, :1396 run in any part whose node status is 0), so the gate still decides the PR; the macOS job's residual is recorded in the plan
- [WARNING] .claude/plans/lever5-9889.md:16 — local validation is a full clone and cannot show partial-clone behaviour --> DEFERRED: true and stated in the plan; the PR's own run is the measurement, and the plan asks to record which runner it used
- [NIT] test.yml:290 comment "when a test reads one" --> FIXED (365868c219), comment rewritten
- [NIT] web.change-dialog.test.js:102 silent skip on an unreadable origin/main (a retired control; node shards keep a full clone)
- [NIT] plan cites the scope job as precedent; it is ubuntu-only and one small blob

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0
**Duplicates of prior findings (confirmed):** 2 (the macOS job's vacuous-gate residual, and local validation being a full clone)
- [NIT] test.yml:290 the empty string branch could be named as deliberate
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | .github/workflows/test.yml:295 | BRANCH | partial clone reached the node shards | FIXED | 365868c219 |
| 2 | 1 | WARNING | tools/lib/browser-check-surface-gate.sh:110 | BRANCH | gate can go vacuous on a failed lazy fetch | FIXED | 365868c219 (full clone where the gate decides) |
| 3 | 1 | WARNING | .claude/plans/lever5-9889.md:16 | BRANCH | local validation cannot show partial-clone behaviour | DEFERRED | stated; the PR run measures it |

### NITs (non-blocking, across all iterations)
- web.change-dialog.test.js:102 silent skip (iteration 1)
- the scope-job precedent is ubuntu-only (iteration 1)
- name the empty-filter branch as deliberate (iteration 2)

### Strengths (across all iterations)
- Full history kept (fetch-depth 0), so origin/main and the #1794, #1025 and #2518 invariants hold (iterations 1, 2)
- The shell tests that touch this checkout read only HEAD blobs or temp repos they build (iteration 1)
- The expression uses the same `matrix.platform == 'mac' &&` idiom as lines 213, 266 and 416, and is null-safe for entries with no platform key (iteration 2)
