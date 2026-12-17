---
pre_challenge: true
method: challenge-loop
branch: otherkosmos-11426
diff_hash: 2a4d537abc77ab367a5482fbef405420f24d929be1f433ca50028d29cd967e1b
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T20:54:14Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap of my standing review-loop rule (no BLOCKER open), not at a user request. Iteration 8's findings were fixed and proven by mutant, but no ninth pass reviewed them.
**Total findings:** 1 BLOCKER, 20 WARNINGs, 0 CONVENTIONs, about 25 NITs
**Fixed:** 15 | **Deferred (recorded as known gaps on the plan and card):** 6 | **Asked:** 0

Final validation: validation_log_run_or_skip rc 0 (774 tests, 772 pass, 0 fail, 2 skipped), subdir audit rc 0, on the rebased branch.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/otherkosmosagents.js: a Mac plist readJobVerdict never says absent, so a profile without a launch file read as "cannot tell" --> FIXED (jobPresence fallback; mutant H fails 5)
- [WARNING] removed-name compare case --> FIXED (later reverted to exact, iteration 2)
- [WARNING] profile-only listing --> DEFERRED: recorded as the weakest premise and on the card
- [WARNING] uncapped Windows cost --> DEFERRED: recorded in the plan
- [NIT] block placement, hoisted require, stopUnavailable comment --> fixed

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 (the safeKey compare from iteration 1)
- [WARNING] engine/otherkosmosagents.js: this Kosmos compared to registry roots without canonical paths --> FIXED (realpath; mutant J)
- [WARNING] engine/otherkosmosagents.js: safeKey removed match looser than knownAgentNames and fails open --> FIXED (exact match; mutant K)
- [WARNING] launch-file union with profiles --> DEFERRED: same known gap as iteration 1
- [WARNING] server.js Claude default Remove misses another Kosmos's mid-move agent --> DEFERRED: known gap, commented on #11426
- [NIT] registry read twice, display names, plural wording, own names, comment credit, two fail-closed tests --> fixed (mutants L, M)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] server.js: folder compare case-sensitive on Windows --> FIXED (sameAccountFolder)
- [WARNING] server.otherkosmos-11426.test.js: reverse direction (non-default Kosmos reading the default) untested --> FIXED (mutant: default skipped fails 1)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 (the skip form written in iteration 2)
- [WARNING] server.otherkosmos-11426.test.js: Windows skip passed as a bare string, so it never skipped --> FIXED ({ skip: ... })
- [WARNING] server.js: this Kosmos's names spoken by machine name --> FIXED (display name; mutant fails 1)
- [NIT] masked Linux unit blocks everything, cost note wrong call, vacuous control --> fixed or recorded

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/otherkosmosagents.js: removedAgentsHere silently skipped a capitalised removed entry --> FIXED (safeKey lookup or cannot tell; mutant fails 1)
- [WARNING] server.js: "cannot tell" refusal named no Kosmos --> FIXED (mutant fails 1)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [BLOCKER] engine/otherkosmosagents.js: Windows task cache never busted for another board's tasks, so a stale answer fails open --> FIXED (forgetTaskSpec before each read, exported from win32job; mutant P fails 1)
- [WARNING] server.otherkosmos-11426.test.js: add path counting another Kosmos's removed agent untested --> FIXED (mutant Q fails 1)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (the fresh read from iteration 6)
- [WARNING] Windows cost now linear in other Kosmoses' agents, uncached --> DEFERRED: accepted and written in the plan (rare actions; a stale answer takes an account)
- [WARNING] server.js: local names unlabelled in a mixed refusal --> FIXED ("(in this Kosmos)")
- [NIT] registryRaw seam comment --> fixed

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0
- [WARNING] server.otherkosmos-11426.test.js: no test could catch the refusal moving below the stop loop --> FIXED (local agent + removal runner records no stop; mutant R fails 1 with launchctl disable and bootout)
- [WARNING] Windows synchronous cost --> DEFERRED: same as iteration 7, now marked unmeasured in the plan
- [NIT] plan jobPresence wording; misspelled removed entry elsewhere leaves no way forward --> recorded in the plan

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/otherkosmosagents.js | BRANCH | Mac missing plist read as cannot tell | FIXED | jobPresence fallback |
| 2 | 1 | WARNING | engine/otherkosmosagents.js | BRANCH | profile-only listing | DEFERRED | known gap, plan + card |
| 3 | 1 | WARNING | engine/otherkosmosagents.js | BRANCH | uncapped Windows cost | DEFERRED | plan |
| 4 | 2 | WARNING | engine/otherkosmosagents.js | BRANCH | non-canonical root compare | FIXED | realpath |
| 5 | 2 | WARNING | engine/otherkosmosagents.js | SELF | safeKey removed match fails open | FIXED | exact match |
| 6 | 2 | WARNING | server.js | BRANCH | default-Claude mid-move agent of another Kosmos | DEFERRED | known gap, card comment |
| 7 | 3 | WARNING | server.js | BRANCH | Windows case-sensitive folder compare | FIXED | sameAccountFolder |
| 8 | 3 | WARNING | test file | BRANCH | reverse-world direction untested | FIXED | new test |
| 9 | 4 | WARNING | test file | SELF | Windows skip did nothing | FIXED | { skip } form |
| 10 | 4 | WARNING | server.js | BRANCH | local names by machine name | FIXED | display name |
| 11 | 5 | WARNING | engine/otherkosmosagents.js | BRANCH | capitalised removed entry skipped | FIXED | safeKey lookup |
| 12 | 5 | WARNING | server.js | BRANCH | cannot-tell refusal names no Kosmos | FIXED | unreadable list |
| 13 | 6 | BLOCKER | engine/otherkosmosagents.js | BRANCH | stale Windows task cache fails open | FIXED | forgetTaskSpec |
| 14 | 6 | WARNING | test file | BRANCH | other-Kosmos removed agent on add untested | FIXED | new test |
| 15 | 7 | WARNING | engine/otherkosmosagents.js | SELF | uncached Windows cost | DEFERRED | accepted in plan |
| 16 | 7 | WARNING | server.js | BRANCH | mixed refusal labels | FIXED | (in this Kosmos) |
| 17 | 8 | WARNING | test file | BRANCH | refusal-before-stop order untested | FIXED | runner seam test |
| 18 | 8 | WARNING | engine/otherkosmosagents.js | BRANCH | synchronous Windows cost | DEFERRED | plan, unmeasured |

### Outstanding questions
None.

### NITs (non-blocking, across all iterations)
- [NIT] server.js: sameAccountFolder is case-sensitive on macOS, matching the existing walk (iterations 4, 5, 8)
- [NIT] server.js: enumerateAgentsOnAccount still uses an exact path compare (iterations 6, 8)
- [NIT] engine/otherkosmosagents.js: removed list parsed by hand beside remove.js (iteration 6)
- [NIT] engine/otherkosmosagents.js: String(w.name) of a non-string name; duplicate registry ids (iteration 8)
- [NIT] engine/otherkosmosagents.js: removedAgentsHere skips a nameless entry silently (iteration 8)

### Strengths (across all iterations)
- Fail-closed throughout: registry, profiles folder, removed list and launch files that cannot be read make the answer incomplete
- Other Kosmoses' agents never enter usedBy, and the refusal sits before every stop path in all three routes
- Tests drive the real routes against a second sandboxed store, with controls and a mutant for every guard
