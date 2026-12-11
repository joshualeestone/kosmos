---
pre_challenge: true
method: challenge-loop
branch: iosone-8993
diff_hash: ac792ca1c79284ecf36297c8c9af216d4e0a3d5cbb178ce439239f3b212619cb
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-11T03:33:10Z
iterations: 5
converged: true
validation: passed (the changed files' own tests and every test that reads ios.yml; the full suite runs on the pull request)
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5, one blind reviewer at a time, Opus and Sonnet alternating; rounds 2, 3 and 4 on the whole branch.

#### Iteration 1: Round 1 (Opus, blind)
- [WARNING, reasoned] verify never read KOSMOS_CI_IOS_LABEL, so it could not see a label no runner carries. Fixed: ios_label_check; eight cases; mutant red on one case only.
- [NIT] four taken: wording of the waiting state, a warning instead of an echo, a misnamed case, the route test's locale.

#### Iteration 2: Round 2 (Sonnet, blind, whole branch)
- [WARNING, reasoned] a trailing newline was accepted by verify and refused by the workflow. Fixed in the workflow; two cases.
- [NIT] three taken: the real carriers query run by jq, a comment, the warning only when routed.

#### Iteration 3: Round 3 (Opus, blind, whole branch)
- No blocker or warning. Seven NITs, not taken, listed in the plan with a follow-up on #8993.

#### After round 3: pre-pr red on the pipefail guard (#8195)
- The shape test piped into grep -q under pipefail. Rewritten as the workflow's own case, no pipe; three cases added. That is a changed line, so round 4.

#### Iteration 4: Round 4 (Sonnet, blind, whole branch, newest commit first)
- No blocker or warning. The two rules measured identical in two locales.

#### Iteration 5: after the rebase onto main of 12-10 (Sonnet, blind, whole branch)
- The eight commits came through the rebase unchanged (range-diff: all equal). Only the lines around them moved.
- No blocker or warning.
- [NIT] .github/workflows/ios.yml: the comment said an unset label warns; only a refused one does, and only on a routed run --> FIXED
- [NIT] verify reads the literal text "<unset>" as unset, the workflow refuses it --> KEPT, nobody sets it
- [NIT] "one at a time" counts online runners only --> KEPT, in the plan
- Run after the rebase: test-ci-runner-setup-4601.sh, test-ci-ios-route-8993.sh, the three other ios route tests, and the eight node tests that read ios.yml or guard shell shape. All passed. The full suite is the pull request's own run.

## Final ledger
Converged at iteration 4. Details: .claude/plans/iosone-8993.md. tools/test-ci-ios-route-8993.sh all passed; tools/test-ci-runner-setup-4601.sh all passed, 292 ok; shell.pipefail-ratchet-8195.test.js 3 pass.
