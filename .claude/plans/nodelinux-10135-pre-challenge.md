---
pre_challenge: true
method: challenge-loop
branch: nodelinux-10135
diff_hash: a6bf5f6e12e67e07f97cad793edee4ef3e9bca43844a876e6e9a8ea6a7e7a22b
validation: passed (the repo's pre-PR set: 100 test files and the gates, 1,179 tests, 0 fail, on 5dfef3c6b1; plus by hand on this Mac the 8 edited test files it does not name and the 3 edited shell tests, all green; CI runs the rest)
subdir_audit: passed
timestamp: 2026-12-06T00:32:42Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes, at iteration 5 (no new actionable finding after deduplication).
**Total findings:** 41 (3 BLOCKERs, 20 WARNINGs, 1 CONVENTION-class doc point folded into WARNINGs, 17 NITs)
**Fixed:** 17 | **Deferred:** 7 | **Asked (awaiting user):** 0

The review loop is capped at 8 rounds on this fleet; it converged before the cap. Each reviewer read the whole
branch with no knowledge of earlier rounds.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** fable (the session default)
**New findings:** 1 BLOCKER, 5 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (nothing had committed yet)
- [BLOCKER] .github/workflows/test.yml:155: main could reuse a split pull request's verdict (tools/ci-tree-reuse.sh) and so go green with no full Mac run --> FIXED (85ce456c70: a split run is declined, two arms in tools/test-ci-tree-reuse-9526.sh)
- [WARNING] tools/node-macos-only.txt:8: a test that returns early off a Mac counts as passed, so the measurement cannot see it (engine/agystatus, engine/heavyjobs-9217) --> FIXED (85ce456c70: both listed, a guard test for the shape)
- [WARNING] .github/workflows/test.yml:400: the list was measured with the home unset, the split runs in a cut's home --> FIXED (85ce456c70: linux.yml runs in a cut's home; run 47584938902 in that arm: the same 18 listed files fail, no unlisted file fails)
- [WARNING] .github/workflows/test.yml:243: two standing comments now claimed behaviour the workflow no longer has --> FIXED (85ce456c70)
- [WARNING] tools/release.sh:905: the cut's guard did not refuse KOSMOS_NODE_PLATFORM before the bump --> FIXED (85ce456c70, two arms in tools/test-cut-testpart-guard-5934.sh)
- [WARNING] tools.node-platform-10135.test.js:101: the workflow test pinned text only --> FIXED (85ce456c70: the decision lines are run for real against fake generators)
- [NIT] tools/ci-suite-matrix.js:33: an empty list would make the Mac job exit 2
- [NIT] .github/workflows/test.yml:213: multi-line generator output --> FIXED (85ce456c70: one line only)
- [NIT] .claude/plans/nodelinux-10135.md:18: the plan's count --> FIXED
- [NIT] tools/node-shard.js:57: the stale-entry check runs only with a platform --> header reworded (0280b37c4c)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/node-shard.js:485: --only with a shard and a platform would read the list as stale --> DEFERRED: run-tests.sh refuses --only beside KOSMOS_TEST_PART, and a shard needs KOSMOS_TEST_PART=node, so the three cannot meet
- [WARNING] tools/ci-tree-reuse.sh:407: with the split on, main never reuses a verdict, so every merge costs a full Mac run --> DEFERRED: Baron's condition on the card is that the full Mac run stays on main; the cost is written on the card and the closing measure counts main's runs
- [WARNING] .github/workflows/test.yml:144: a pull request's run reads its own copy of the list --> FIXED (b5155536f7: said in the list's header)
- [NIT] tools.node-platform-10135.test.js:34: the early-return guard covers one idiom (answered by iterations 3 and 4)
- [NIT] test-support/file-summary-reporter.js:308: a skipped describe counts once, so the skip count is a floor
- [NIT] .github/workflows/linux.yml:98: if-no-files-found on the artifact step

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above (both findings are on lines the branch wrote before the loop, or on the design)
**Duplicates of prior findings:** 1 (the measurement arm, iteration 1)
- [WARNING] .github/workflows/test.yml:209: main's matrix still came from the generator when it printed valid JSON, so a wrong generator could shrink main's run --> FIXED (0280b37c4c: a run that is not split writes no matrix; the suite job uses the literal)
- [WARNING] tools.node-platform-10135.test.js:36: no guard for the `skip: process.platform !== 'darwin'` shape --> FIXED (0280b37c4c: a second guard test)
- [NIT] .github/workflows/test.yml:430: the near-limit advice for the Mac share --> FIXED (0280b37c4c)
- [NIT] tools/release.sh:413: the refusal did not print the new variable's value --> FIXED (0280b37c4c)
- [NIT] .github/workflows/test.yml:242: which test pins the literal --> FIXED (0280b37c4c)
- [NIT] tools/node-shard.js:371: header wording --> FIXED (0280b37c4c)
- [NIT] .github/workflows/linux.yml:62: the plain arm on Linux is no longer run by a workflow --> DEFERRED: it runs by hand only, and the arm that decides the list is the one the split runs

#### Iteration 4
**Reviewer model:** fable (the session default)
**New findings:** 2 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (the two WARNINGs on the guard test and the list header are on lines iterations 1 and 3 wrote; both were about code and an overstated header sentence, and the sentence was rewritten to say only what the guards check)
**Duplicates of prior findings:** 1 (the measurement arm)
- [BLOCKER] tools/test-ci-runner-route-5488.sh:28: a shell test still pinned the old runs-on line, so the shell part would be red on this branch --> FIXED (b3c5fd252f; confirmed red by running it first, green after)
- [BLOCKER] tools/test-ci-runner-route-5488.sh:31: the same test read the matrix as a list --> FIXED (b3c5fd252f: it reads the literal, and evaluates the split's runner cases). The 12 other shell tests that read test.yml were run: all pass.
- [WARNING] tools.node-platform-10135.test.js:37: the guards miss a multi-line return and checks inside `if (process.platform === 'darwin')` (seven unlisted files) --> FIXED (b3c5fd252f: the seven are listed; a third guard fails on any unlisted file that asks whether it is on a Mac until it is listed or named as read)
- [WARNING] tools/node-macos-only.txt:13: the header overstated the guard --> FIXED (b3c5fd252f)
- [WARNING] .github/workflows/test.yml:213: a split matrix with rows missing would still be used --> FIXED (b3c5fd252f: exactly seven rows, counted)
- [WARNING] tools.node-platform-10135.test.js:101: the refusal test started the real run-tests.sh with the real node on PATH --> FIXED (b3c5fd252f: a stub node first on PATH)
- [NIT] tools/run-tests.sh:173: the platform is not checked against the host --> DEFERRED (plan, round 4)
- [NIT] engine/startplugins-5774.test.js:81: the tempRoots override applies on a Mac too --> DEFERRED (plan, round 4)
- [NIT] .github/workflows/linux.yml:9: the header did not say how to read the run now --> FIXED (b3c5fd252f)
- [NIT] .claude/plans/nodelinux-10135.md:16: the counts did not reconcile --> FIXED (b3c5fd252f)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (main never reusing a split verdict, iteration 2, deferred; the residual risk of shapes no guard sees, stated in the list's header)
- [WARNING] tools/run-tests.sh:371: sibling tests of run-tests.sh do not clear KOSMOS_NODE_PLATFORM from a developer's shell --> DEFERRED: they do not clear KOSMOS_NODE_SHARD either, and run-tests.sh unsets both before any test runs in CI
- [NIT] tools/node-macos-only.txt:20: the measurement arm (answered by run 47584938902, recorded in the header in 5dfef3c6b1)
- [NIT] test-support/file-summary-reporter.js:172: a long header line
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | .github/workflows/test.yml:155 | BRANCH | main could reuse a split run's verdict | FIXED | 85ce456c70 |
| 2 | 1 | WARNING | tools/node-macos-only.txt:8 | BRANCH | early-return tests unseen by the measurement | FIXED | 85ce456c70 |
| 3 | 1 | WARNING | .github/workflows/test.yml:400 | BRANCH | list measured in another arm | FIXED | 85ce456c70, run 47584938902 |
| 4 | 1 | WARNING | .github/workflows/test.yml:243 | BRANCH | stale comments | FIXED | 85ce456c70 |
| 5 | 1 | WARNING | tools/release.sh:905 | BRANCH | the cut did not refuse the new variable | FIXED | 85ce456c70 |
| 6 | 1 | WARNING | tools.node-platform-10135.test.js:101 | BRANCH | text-only workflow test | FIXED | 85ce456c70 |
| 7 | 2 | WARNING | tools/node-shard.js:485 | BRANCH | --only with shard and platform | DEFERRED | unreachable: run-tests.sh refuses it |
| 8 | 2 | WARNING | tools/ci-tree-reuse.sh:407 | SELF | main never reuses a split verdict | DEFERRED | the card's condition; cost on the card |
| 9 | 2 | WARNING | .github/workflows/test.yml:144 | BRANCH | the list is read from the pull request | FIXED | b5155536f7 |
| 10 | 3 | WARNING | .github/workflows/test.yml:209 | BRANCH | main's matrix came from the generator | FIXED | 0280b37c4c |
| 11 | 3 | WARNING | tools.node-platform-10135.test.js:36 | SELF | no guard for the skip shape | FIXED | 0280b37c4c |
| 12 | 4 | BLOCKER | tools/test-ci-runner-route-5488.sh:28 | BRANCH | shell test pinned the old runs-on | FIXED | b3c5fd252f |
| 13 | 4 | BLOCKER | tools/test-ci-runner-route-5488.sh:31 | BRANCH | shell test read the matrix as a list | FIXED | b3c5fd252f |
| 14 | 4 | WARNING | tools.node-platform-10135.test.js:37 | SELF | part-Mac files unseen by the guards | FIXED | b3c5fd252f |
| 15 | 4 | WARNING | tools/node-macos-only.txt:13 | SELF | header overstated the guard | FIXED | b3c5fd252f |
| 16 | 4 | WARNING | .github/workflows/test.yml:213 | SELF | split matrix rows not counted | FIXED | b3c5fd252f |
| 17 | 4 | WARNING | tools.node-platform-10135.test.js:101 | BRANCH | real node on PATH in a refusal test | FIXED | b3c5fd252f |
| 18 | 5 | WARNING | tools/run-tests.sh:371 | BRANCH | sibling scrub lists | DEFERRED | same gap as KOSMOS_NODE_SHARD; CI unsets both |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] tools/ci-suite-matrix.js:33: an empty list would make the Mac job exit 2 (iteration 1)
- [NIT] test-support/file-summary-reporter.js:308: the skip count is a floor (iteration 2)
- [NIT] .github/workflows/linux.yml:98: if-no-files-found (iteration 2)
- [NIT] tools/run-tests.sh:173: the platform is not checked against the host (iteration 4)
- [NIT] engine/startplugins-5774.test.js:81: the tempRoots override on a Mac (iteration 4)
- [NIT] test-support/file-summary-reporter.js:172: a long header line (iteration 5)

### Strengths (across all iterations)
- The change fails toward testing: only a pull request with the variable exactly `on` is split, and anything else is the full Mac shape from a literal the generator cannot change (iterations 3, 4, 5)
- The two shares are proven disjoint and complete on the real list through the shards CI runs; a stale or doubled entry stops the run (every iteration)
- run-tests.sh reads the new variables once and unsets them, so a nested run cannot inherit them (iterations 1, 3)
- The release cut refuses the new variable before the bump (iterations 2, 4, 5)

After the rounds: rebased onto main and one line added to tools/node-macos-only.txt (engine/status.clientupdate-9977.test.js, new on main with #10112; the guard was red on main without it). The guard file passes 10 of 10 on the new head. Not reviewed again: a list entry, no code.
