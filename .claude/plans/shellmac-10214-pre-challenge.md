---
pre_challenge: true
method: challenge-loop
branch: shellmac-10214
diff_hash: 1c0340cebc0c29a656ca0454761f9e17ec0d426b5b2318bce903ffd598384861
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T12:27:50Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 24 (0 BLOCKERs, 8 WARNINGs, 0 CONVENTIONs, 16 NITs)
**Fixed:** 7 | **Deferred:** 1 | **Asked (awaiting user):** 0

The branch is stacked on nodelinux-10135 (Mona's PR #10163, base 2558dcee0b); reviewers were asked to review only what
it adds on top. The diff hash covers origin/main...HEAD, so it includes #10163's diff.
Validation on the final head (7cb07bedc0) passed in a queued-heavy turn ending 06:27 CST (hash 1c0340cebc0c, the same
diff): pre-pr's 100 test files and gates, 0 fail, and the yarn build. Both route guards pass at the head
(tools/test-ci-runner-route-5488.sh 0 failures; tools/test-ci-runner-setup-4601.sh all passed). Perturbations, each
committed first and restored from a scratch copy: removing `sm="$mac"`, the runs-on alternative, the checkout filter's
hosted condition, and `mac` from shards_check each turned its guard red.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/test.yml:268 - comment said the macOS-only commands never run on the self-hosted Mac --> FIXED (726f09f7f9)
- [WARNING] .claude/plans/shellmac-10214.md - #4601 preconditions (shared user, launchd, process sweeps) not addressed --> FIXED (726f09f7f9, plan section)
- [WARNING] tools/run-tests.sh:1315 - routed commands lose the cut's shape on pull requests --> FIXED (726f09f7f9, accepted limit in plan)
- [WARNING] .github/workflows/test.yml:316 - blob:none would make the reused self-hosted workspace a partial clone --> FIXED (726f09f7f9, filter only on github-hosted, pinned)
- [NIT] test.yml:206 - vague log line (FIXED)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/ci-runner-setup.sh:409 - shards_check passed `mac` while test.yml routed it --> FIXED (7e779ea789, plus parity cases)
- [NIT] test.yml:175 comment lists only 1/2 and 2/2 (FIXED); log line always prints macOS (accepted)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] .claude/plans/shellmac-10214.md - "the required test check" contradicted by test.yml comments --> DEFERRED: measured the main ruleset, required_status_checks = test, windows, scope; the comments are stale, the plan is right and now records the reading (b9fc00c42e)
- [NIT] shard() signature comment (FIXED); header wording; comment width; a queued job keeps its label after a flip (inherited)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/test.yml:135 - the #4601 conditions comment never names `mac` --> FIXED (ca99b3f808)
- [WARNING] tools/ci-runner-setup.sh:412 - refusal text said "shard" for the mac job --> FIXED (ca99b3f808)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] refusal named the macOS-only job for 1/2 alone (FIXED 7cb07bedc0); fixed refuse cases lacked mac (FIXED 7cb07bedc0); stale "no check required" comments (out of scope); tree reuse across a variable change (pre-existing)
**Converged** on NITs; two were fixed, so one more pass ran on the changed diff.

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | .github/workflows/test.yml:268 | BRANCH | never-self-hosted comment | FIXED | 726f09f7f9 |
| 2 | 1 | WARNING | .claude/plans/shellmac-10214.md | BRANCH | #4601 preconditions | FIXED | 726f09f7f9 |
| 3 | 1 | WARNING | tools/run-tests.sh:1315 | BRANCH | cut shape lost | FIXED | 726f09f7f9 |
| 4 | 1 | WARNING | .github/workflows/test.yml:316 | BRANCH | partial clone in reused workspace | FIXED | 726f09f7f9 |
| 5 | 2 | WARNING | tools/ci-runner-setup.sh:409 | BRANCH | preflight blind to mac | FIXED | 7e779ea789 |
| 6 | 3 | WARNING | .claude/plans/shellmac-10214.md | BRANCH | required check claim | DEFERRED | measured ruleset |
| 7 | 4 | WARNING | .github/workflows/test.yml:135 | BRANCH | conditions comment omits mac | FIXED | ca99b3f808 |
| 8 | 4 | WARNING | tools/ci-runner-setup.sh:412 | BRANCH | refusal says shard | FIXED | ca99b3f808 |

### NITs (non-blocking, across all iterations)
- test.yml comments at the top and near `test` say no check is required; the ruleset requires test, windows, scope (iterations 3, 5)
- verify on the runner goes red once `mac` is set, as for 1/2 and 2/2 (iteration 6, intended tripwire)
- a job queued before a variable flip keeps its label (iterations 3, 6)
- main can reuse a pull request's verdict across a variable change (iteration 5, pre-existing)

### Strengths (across all iterations)
- Off by default: `sm` changes only inside the existing `$mac` gate, and an empty scope output falls back to macos-latest
- Routing cases run the REAL decide step, with whole-token controls (`macOS`, `mac` alone leaves 1/2 on ubuntu)
- The preflight and test.yml agree, proven by running both on the same values
- The checkout filter fails safe on a self-hosted runner, pinned by text
- The plan names the weakest premise, the accepted limits, and what must happen before `mac` is set
