---
pre_challenge: true
method: challenge-loop
branch: pasteph-8333
diff_hash: b9e0c1327f921f920de2728f0401bfb68bc2793b60e4539d401f36a3892c8e4b
validation: the five chip and composer test files through a queue turn on f5277d88df (122 pass, 0 fail, 22:03 CST 11-30; since then only three comments and this plan changed); nine mutants, one per condition, each turns a test red; full suite left to CI
subdir_audit: not run (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-01T05:18:52Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (round 2, the whole branch: no BLOCKER or WARNING)

#### Iteration 1
**Reviewer model:** default
- [WARNING] the after-Enter watch (couldBeOurFold) kept the 800-character test, so a fold seen only after the Enter could read as "sent" --> FIXED (same two-chunk widening; test and mutant added)
- [NIT] two comments said several-lines chips are never ours --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
- No BLOCKER or WARNING. NITs: three comments named only the 800 floor --> FIXED; chunkUtf8 recomputed per watch look (left); the residual named in the plan.

### Mutants (each must turn engine/chat.pastechip-6717.test.js red; all did)
whole-box only, exact count, two chunks minimum, numbers in a row, read empty before, the widened tie, the one-line floor, the several-lines path, the after-Enter tie.
