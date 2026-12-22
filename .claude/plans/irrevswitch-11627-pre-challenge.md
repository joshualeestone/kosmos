---
pre_challenge: true
method: challenge-loop
branch: irrevswitch-11627
diff_hash: 8b079ca3772494f0f7c9f3a5eeeec52e5997ec4fc916500673413cba54c19e2a
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T05:45:59Z
iterations: 5
converged: true
---

## Rebase onto main 95ff95a5bd (2026-12-22)

Rebased after #11680 merged, with no conflicts and no hand edits. The change is byte-identical to the reviewed one (patch-id 64e2a360a038 before and after); only the surrounding lines moved. Validation passed on the rebased head (hash 8b079ca37724).

## [CHALLENGE-LOOP] Summary

Post-rebase loop, 2026-12-21. Slice 2 (#11641) merged at 17:02; this branch was rebased onto main from slice 2's tip
(de467a14c4, 16 commits, clean) and the PR retargeted to main. The earlier proof covered slices 2 and 3 together, so the
loop ran again on the slice 3 diff alone. Hosted CI on the pre-rebase head (9b68e29) had failed server.preview-sweep-5254
on test and windows; that is fixed here and recorded as a validation-type finding.

**Iterations:** 5
**Converged:** Yes
**Total findings:** 14 (2 BLOCKERs, 9 WARNINGs, 3 CONVENTIONs, plus NITs)
**Fixed:** 9 | **Deferred:** 5 | **Asked (awaiting user):** 0

Validation: passed (hash 830e606b27ff), subdir audit passed. Focused suites run locally at the final head's code:
engine/irreversiblehold-default-11627, server.irreversible-hold-fresh-11627, install.boot-adds-5584,
server.preview-sweep-5254, server.board-auth-worldswitch-3055, server.orgenroll-5531, tools.throwaway-board-store-11140
(all pass).

### Per-Iteration Breakdown

#### Pre-loop (hosted CI on the old head)
- [BLOCKER] server.js start(): the settle block pushed filepreview.sweep past server.preview-sweep-5254's 400-character
  window (test and windows red on 9b68e29) --> FIXED e46ce85 (the settle step is its own function, called first; the
  fresh-install test still fails with an earlier-run file planted before it, then restored)

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/irreversiblehold-setting.js EARLIER_RUN: a marker written before the first start would read a new install as old --> DEFERRED: setup.sh and the CLI only read or delete the six files, no native or Windows writer, restartnote writes only on a restart, start() settles first and server.irreversible-hold-fresh-11627 guards it
- [WARNING] install/setup.sh uninstall keeps irreversible-hold.json --> FIXED c709108 (plan: a reinstall keeps the person's choice; ping.json is kept too, so it would settle off anyway)
- [CONVENTION] proof file tracked --> intended (the hook's artifact)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] tools/test-install.sh EXPECTED_ADDS lacks ./Kosmos/irreversible-hold.json, so the next cut's install gate goes red --> FIXED 4422798 (perturbed: install.boot-adds-5584 and the helpers test both fail without the entry)
- [WARNING] tools/browser-checks.sh shell-started boards and test-install's launchd board settle ON --> FIXED 4422798 (both export KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off)
- [WARNING] the helpers test missed the shell harnesses --> FIXED 4422798; the overclaiming "every check board sets it" comment deleted

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] installer-path heuristic --> duplicate of iteration 1, DEFERRED
- [WARNING] an agent can PUT the switch off through the new route --> DEFERRED: the plan's residual; the screen-only isViaScreen shape every setting route uses, 403 with an agent token, and an agent can write the file directly, so the route is not the weakest point
- [CONVENTION] engine/irreversiblehold-setting.js header "OFF when never configured" read as the install default --> FIXED 53fa574

#### Iteration 4
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] server.orgenroll-5531's fixed 4000-character window over start(): the pinned line moved from 3965 to 4052 --> FIXED afb40b1 (the window is start()'s whole body; perturbed: removing the guarded line fails it)
- [WARNING] tools/lib/throwaway-board.sh (the release gates' sign-in and render board) settles ON --> FIXED 358005941b (passes the off value; plan and helpers test name it)
- [WARNING] the fresh test's header claimed more than it covers --> FIXED 358005941b (narrowed)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs, 0 new CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] installer heuristic; agent PUT --> duplicates (iterations 1 and 3)
- [WARNING] two presses to reach Off from an unreadable value --> DEFERRED: the plan's rule, a first press never saves off; the hint says so
- [CONVENTION] route comment omits the 500; header omits the retry window --> DEFERRED: read() never throws, so the 500 is defensive; the header already says "after a first write failed"
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | pre | BLOCKER | server.js start() | BRANCH | #5254 400-char window | FIXED | e46ce85 |
| 2 | 1 | WARNING | engine/irreversiblehold-setting.js | BRANCH | earlier-run heuristic | DEFERRED | no writer before start; fresh test guards it |
| 3 | 1 | WARNING | install/setup.sh uninstall | BRANCH | reinstall keeps the hold file | FIXED | c709108 (plan) |
| 4 | 2 | BLOCKER | tools/test-install.sh | BRANCH | EXPECTED_ADDS lacks the hold file | FIXED | 4422798 |
| 5 | 2 | WARNING | tools/browser-checks.sh, test-install.sh | BRANCH | shell boards settle ON | FIXED | 4422798 |
| 6 | 2 | WARNING | engine/irreversiblehold-default-11627.test.js | BRANCH | helpers test misses shell harnesses | FIXED | 4422798 |
| 7 | 3 | WARNING | server.js PUT route | BRANCH | agent can turn the hold off | DEFERRED | plan residual |
| 8 | 3 | CONVENTION | engine/irreversiblehold-setting.js:6 | BRANCH | header read as the default | FIXED | 53fa574 |
| 9 | 4 | BLOCKER | server.orgenroll-5531.test.js | BRANCH | 4000-char window | FIXED | afb40b1 |
| 10 | 4 | WARNING | tools/lib/throwaway-board.sh | BRANCH | release-gate board settles ON | FIXED | 358005941b |
| 11 | 4 | WARNING | server.irreversible-hold-fresh-11627.test.js | BRANCH | header overclaims | FIXED | 358005941b |
| 12 | 5 | WARNING | web/index.html holdSwitchClick | BRANCH | two presses to Off | DEFERRED | plan rule |
| 13 | 5 | CONVENTION | server.js route comment | BRANCH | omits the 500 | DEFERRED | read() never throws |
| 14 | 5 | CONVENTION | engine/irreversiblehold-setting.js header | BRANCH | omits retry window | DEFERRED | already stated |

### NITs (non-blocking, across all iterations)
- best-effort ensureSettings on the PUT and on a late retry (iteration 1)
- the page is the only enforcer of "never off first" (iteration 1)
- storecheck HOLDS has no entry for irreversible-hold.json (iteration 2)
- the first-hold hint is once per browser and repeats when storage throws (iterations 3, 4, 5)
- retryDefault without onGiveUp leaves its give-up in the log only (iteration 3)
- the header omits the downgrade case (iteration 4)

### Strengths (across all iterations)
- The default is decided once, written, and never decided again; an existing or damaged file is never touched, and a failed first write retries with the same decision
- Throwaway boards are off at every layer, each carrying only the fixed word off, with injection-shaped controls
- The UI never shows a confident Off on a failed read, and a first press on an unreadable value saves on
- The PUT route follows the house screen-only pattern, and a refused PUT leaves both files unchanged
