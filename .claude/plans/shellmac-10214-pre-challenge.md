---
pre_challenge: true
method: challenge-loop
branch: shellmac-10214
diff_hash: 0f63ce9e2c5189019b1c681c4dceacea31135030ab5b294048e97e37c73ea02a
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T09:59:17Z
iterations: 10
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 (6 before the first rebase, 2 after it on 12-06, 2 after the rebase of 12-08)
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

## Re-review after the rebase onto main (2026-12-06 22:40 to 22:53 CST)

#10163 merged 19:00 CST, so the branch was replayed onto main with only its own 8 commits (`rebase --onto origin/main 2558dcee0b`, no conflicts). The diff no longer includes #10163, so the old hash no longer applied and two more blind rounds ran on the rebased branch. Validation passed on the new head, and both route guards pass (test-ci-runner-route-5488.sh 0 failures; test-ci-runner-setup-4601.sh all passed).

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] shellmac-10214.md:4 - the plan still said the branch was stacked on #10163 --> FIXED (68d278dfec)
- [NIT] shellmac-10214.md:12 - the Change list left out the runner-setup preflight --> FIXED (68d278dfec)
- [NIT] test.yml:183 - the log line says "macOS" while the token is `mac` (comments explain it; left)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] test.yml:177 - one comment line runs past 120 columns (left)
- [NIT] test.yml:140 - "most of all" reads as a measurement it is not (left)
**Converged** - no new actionable findings.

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

## Re-review after the rebase of 2026-12-08 (03:15 to 03:59 CST)

Main had moved under the branch, and `.github/workflows/test.yml` conflicted: main's #9889 now checks out every suite
job as a partial clone (`filter: blob:none`) and fetches the merge base's web/index.html in its own step. This branch's
review-1 rule (the filter only on a GitHub-hosted runner, so a reused self-hosted workspace would not turn partial under
the node jobs) no longer protects anything, since the node jobs are partial on main by design. Resolved by taking main's
checkout block as it is, removing the guard line in tools/test-ci-runner-route-5488.sh that pinned the hosted-only
filter (3ae3e39df2), and marking the plan's entry superseded (dac5636fc8). Validation after the rebase: 708 pass, 0 fail,
audit clean; both route guards pass.

#### Iteration 9
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/test.yml:303 - the suite comment named only the `mac` token as the condition for the self-hosted route, not that the node part must go there too --> FIXED (395983682d), stated as the decide step's lines 207 to 210 do
- [NIT] test.yml:187 - a comment line over 120 characters --> rewrapped in 395983682d
- [NIT] this file - frontmatter said 8 iterations and the body 6 --> both say 10 now
- [NIT] test-ci-runner-setup-4601.sh:320 - a negative `has` check leans on the preceding refuse call's output name (a positive assertion sits beside it)

Validation after iteration 9 (queued-heavy turn ending 03:55 CST, head 395983682d): 708 pass, 0 fail, audit clean.

#### Iteration 10
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] test.yml:196 - the kill switch does not move a job already queued on the self-hosted labels (the node comment near line 180 says the same)
- [NIT] test.yml:307 - the suite comment could name the macOS-only job sharing the Mac with that run's node job (the plan's weakest premise covers it)
- [NIT] ci-runner-setup.sh:416 - "names no shard" could read "names no shell job"
**Converged** - no new actionable findings. Final validation is the iteration-9 run above, at this same head.

