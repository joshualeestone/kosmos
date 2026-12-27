---
pre_challenge: true
method: challenge-loop
branch: uishards-11896
diff_hash: 2e9582c7041de4849b0d81456f42e0e8e32c80a80dce10bbe6f43748e1522922
validation: passed (focused)
subdir_audit: passed
timestamp: 2026-12-27T17:43:53Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 (4 before the rebase onto 18307d1d9a, 1 after it, 1 after the UIKit rebalance)
**Converged:** Yes (iteration 4 raised no BLOCKER, WARNING or CONVENTION)
**Total findings:** 5 (0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 15 NITs)
**Fixed:** 4 | **Deferred:** 1 | **Asked (awaiting user):** 0

validation: focused (Splinter 11-30: no whole-suite local run; CI runs the suite). Final HEAD 818ddfcebb:
337 node test files (tests naming ios.yml, ui-sample, ui-flaky-count or DesignShotsUITests, plus every
*.test.js that lists and reads files): 8564 tests, 8401 pass, 0 fail, 163 skipped, rc 0. Shell tests, all
pass: test-check-ipa-entitlements, test-ci-ios-route-8993, test-ci-ios-treeskip-9889, test-ci-ios-uilabel-9889,
test-ci-ios-uiready-9889, test-ios-logic-onone-9213, test-ui-flaky-count-10311, test-ui-flaky-keep-11890,
test-ui-flaky-words-9726. ios.yml parses (ruby YAML); bash -n on ui-sample.sh and ui-flaky-count.sh.

### Rebalance after the first run (c0adabf147), re-reviewed 1 round

PR #11897's first run (52135767903) measured UIKit tests at 24.5 / 35.5 / 38.9 minutes and plain at 36.0 / 39.2 /
39.7. KeyboardSlideUITests moved from uikit 3/3 and TenSendsUITests from 2/3 into `uikit1` (about 32 / 34 / 33 by
that run); comments carry the measured figures; the last half wording says part. Focused validation: 9124 tests,
8894 pass, 0 fail, 230 skipped; nine shell tests pass.

#### Iteration 6 (after the rebalance)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** - printed all six parts: no class dropped or doubled, the opener in all three plain parts.
- [NIT] ios/tools/ui-sample.sh:361,380 older notes describe the halves in present tense (corrected two lines later)
- [NIT] ios/tools/ui-sample.sh:602 "the lazy list's halves"
- [NIT] tools/test-ci-ios-uilabel-9889.sh:127, ios.ui-halfstop-9889.test.js:110 fixtures use four 1/2 names (match by prefix)
- [NIT] tools/test-ci-ios-route-8993.sh:197 ui3_runner control accepts any differing reading
- [NIT] .claude/plans/uishards-11896.md:24 Decision section predates the move (last paragraph records it)

### Rebase onto 18307d1d9a (Angel's #11895 merged), resolved by hand, re-reviewed 1 round

The rebase conflicted only in ios/tools/ui-sample.sh's plain-arm lists (main's `lazyfirst` gained four classes). Resolved
by keeping `lazy1`/`lazy2` and placing #11895's classes by their measured times: ReplyOptionsUITests (1.1 min) in lazy1,
SqueezedChatUITests (1.2) in lazy2, TaskHoldEventUITests (1.6) and WakeHelloUITests (unmeasured) left to 3/3. Their
notes lost the "in 1/2 (lazyfirst)" claims. One more commit fixed round 4's leftover half wording (63dd448e0f), and the
plan records the placement (079d314b30). Focused validation on the rebased tree: 374 node test files, 9124 tests, 8894
pass, 0 fail, 230 skipped, rc 0; the same nine shell tests all pass.

#### Iteration 5 (after the rebase)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings. Printed every part of both arms: no class lost or doubled, the four new
classes where the comments say, DesignShotsUITests:27 and Marketplace in uikit 1/3 (matrix index 0).
- [NIT] .github/workflows/ios.yml:766,906 per-part minute estimates predate #11895 (uikit 1/3 about 3 min more; plain parts now about 35/35.5/37)
- [NIT] .github/workflows/ios.yml:763 "count each half"
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:357 "the half of the suite that exports no shots" (pre-existing)
- [NIT] tools/test-ci-ios-route-8993.sh:1068,1076 fail and control text say "half"

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/ios.yml:777-956 - user-facing messages (early-stop error, unread warning, self-hosted preflight) still said "half" on jobs named "... 2/3" --> FIXED (117502323c), halfstop test pattern updated
- [WARNING] .github/workflows/ios.yml:73-76 - routing tokens ui-2/uikit-2 now name thirds, not halves --> DEFERRED: KOSMOS_CI_IOS_JOBS reads "build" only (read 12-27), so no UI token is set and nothing moves; recorded in the plan and the PR body
- [NIT] ios/tools/ui-sample.sh per-class "In 1/2 (named in lazyfirst)" notes (later fixed under iteration 3's CONVENTION)
- [NIT] ios/tools/ui-flaky-count.sh:8,14 "halves now run", "four jobs" --> fixed in 117502323c
- [NIT] tools/test-ci-ios-uilabel-9889.sh and ios.ui-halfstop-9889.test.js fixtures use the halves' names (match by prefix; correct)
- [NIT] tools/test-ci-ios-route-8993.sh:590 pass text "each UI half" --> fixed in 117502323c

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] .github/workflows/ios.yml:912 - six UI parts on five hosted Macs: one part queues even on an idle pool, a run's time to green can exceed today's slowest half, and nothing said so --> FIXED (51d1eb1963, 3fc12c4b63): the ui job comment and the plan state the cost, why it is kept (the shared pool is the bottleneck, median waits 73 to 123 min in #11018, so total Mac minutes matter more), and the lever (route ui-3 to the self-hosted Mac after the cut)
- [NIT] ios.yml current-behaviour comments still say "half" --> fixed in 51d1eb1963
- [NIT] ios.yml:768 cost counted the plain arm only --> fixed in 51d1eb1963 (both arms, about 18 Mac-minutes)
- [NIT] ui-sample.sh header "only the half whose list holds DesignShotsUITests" --> fixed in 51d1eb1963

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/ui-flaky-count.sh:86 - all-ui summary printed "the four UI jobs" to the reader; no test pinned it --> FIXED (818ddfcebb): "the UI jobs", pinned by a new check in test-ui-flaky-count-10311.sh that fails on the old words (mutated and restored, cmp OK)
- [CONVENTION] ios/tools/ui-sample.sh:140,225,257,262,265,270,579,655 - per-class notes asserted placement in halves and named removed variables --> FIXED (818ddfcebb): the stale placement claims deleted (the part lists decide now), the budget note restated for a part
- [NIT] tools/test-ci-ios-route-8993.sh - refused-label warning had no case with only a third part routed --> fixed in 818ddfcebb (ui-3 and uikit-3 cases; dropping $ui3 from the comparison turns the route test red, mutated and restored)
- [NIT] ui-flaky-count.sh:91 "whose halves never started" --> fixed in 818ddfcebb
- [NIT] uilabel and halfstop fixtures use four jobs with the halves' names (correct; match by prefix and by conclusion)
- [NIT] ios.yml:73-75 one clause on the -2 token meaning (same as iteration 1's deferred WARNING)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] ios/KosmosUITests/AgentActionsUITests.swift:5 still says lazy arm (1/2)
- [NIT] ios/tools/ui-not-on-ci.txt:26 "both halves are near their limit"
- [NIT] ios/KosmosUITests/EndPullUITests.swift:83 "half 2/2"
- [NIT] ios/tools/ui-sample.sh:366 and others: present-tense half wording in timing notes
- [NIT] tools/test-ci-ios-route-8993.sh:196 ui3_runner control accepts any differing reading, not the exact one
- [NIT] tools/test-ci-ios-uilabel-9889.sh:127 fixtures still use halves' names

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | .github/workflows/ios.yml:777 | BRANCH | user-facing messages said "half" | FIXED | 117502323c |
| 2 | 1 | WARNING | .github/workflows/ios.yml:73 | BRANCH | -2 tokens now name thirds | DEFERRED | variable names only build; nothing moves; stated in plan and PR |
| 3 | 2 | WARNING | .github/workflows/ios.yml:912 | BRANCH | six parts on five hosted Macs, unstated | FIXED | 51d1eb1963, 3fc12c4b63 |
| 4 | 3 | WARNING | ios/tools/ui-flaky-count.sh:86 | BRANCH | "the four UI jobs" printed, unpinned | FIXED | 818ddfcebb |
| 5 | 3 | CONVENTION | ios/tools/ui-sample.sh:225 | BRANCH | stale half placement claims | FIXED | 818ddfcebb |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- Iteration 4's six NITs above are left for a follow-up: stale "half" wording in AgentActionsUITests.swift:5, EndPullUITests.swift:83, ui-not-on-ci.txt:26 and some ui-sample.sh timing notes; the ui3_runner control could require the exact reading; the uilabel fixtures could use six jobs.

### Strengths (across all iterations)
- 3/3 is the remainder of each arm, so the parts always make the whole list and a new class cannot drop out of CI (iterations 1-4)
- runs-on is correct under Actions precedence; every arm has its own macos-latest fallback; pinned with mutants (iterations 1-3)
- --shard refuses 1/2 and 2/2, so a workflow left on halves fails loudly (iterations 1-4)
- the guards were widened: parts union, no class in both lists, opener never named, design shots pinned to 1/3, a ui3_runner control (iterations 1-4)
- ui-flaky-count all-ui reads both the halves' and the parts' names, tested on a mixed fixture (iterations 1-4)
