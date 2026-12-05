---
pre_challenge: true
method: challenge-loop
branch: winlang-5080
diff_hash: 44ec8b24b2750ebd1a64ecf40bc75e803ed20ae6e99408de1915b5773274e978
validation: focused
subdir_audit: passed
timestamp: 2026-12-05T02:25:51Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, alternating opus (default) and sonnet
**Converged:** No. Ended at round 8 under Splinter's standing usage rule (10-22, restated 10-26): past round 8 only an open BLOCKER continues. No round found a BLOCKER.
**Total findings:** 0 BLOCKERs, 17 WARNINGs, 2 CONVENTIONs, plus NITs
**Fixed:** 14 | **Deferred:** 5 | **Asked (awaiting user):** 0

Validation is focused (Splinter 11-30). It covered:
- every test naming personlanguage, the boot message, windows-tests, check-block-delivery or the rootacl workflow;
- the meta tests (tmpscope-first, fixture-discipline, all-node-tests-considered, win32-separator, windows-coupling, real-root-5418), plus test-ci-created-url-6742.sh and test-created-url-plist-6760.sh.

Final run: 1,052 tests, 0 failures, 57 skipped (Windows-only arms included). Each of four mutants, restored from a copy, was caught by 1 or 2 failures: the win32 return dropped, the last entry taken instead of the first, the private-use filter dropped, and the underscore form refused.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
- [WARNING] server.js boot line: a failed Windows read was silent --> FIXED (darwin or win32)
- [WARNING] the plan's "effect on a running board" was wrong --> FIXED (rewritten: removes and adds at first boot)
- NITs taken: stale comments, a one-line regex, the defaults-never-asked assertion, a MEASURED line, the windows.yml English pin

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
- [WARNING] HKCU could be another account's --> FIXED (verified: win32job.js InteractiveToken as the person; in the plan)
- [CONVENTION] the windows.yml pin was untested --> FIXED
- NIT taken: pseudo-locale qps-ploc

#### Iteration 3
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] the pseudo-locale test held a real NUL and could not fail --> FIXED (mutant 1 fail)
- [WARNING] the plan's claim about Windows CI selection was false --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] windows-tests.js run by hand had no English pin --> FIXED (process.env default before childEnv)
- [WARNING] list order vs display language --> DEFERRED: the weakest premise, with the fix named in the plan
- [WARNING] first-boot change --> DEFERRED: documented; release note in the PR
- NITs taken: und, zxx, mul and mis refused

#### Iteration 5
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
- [CONVENTION] check-block-delivery.js comment --> FIXED
- [WARNING] a runner image with no value --> FIXED in iteration 6 (skip with a MEASURED line)
- [WARNING] release note --> DEFERRED: duplicate of iteration 4

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] es-ES_tradnl refused --> FIXED (mutant 1 fail)
- [WARNING] real arm red on an image change --> FIXED (skip on no value)
- [WARNING] plan's selection wording --> FIXED

#### Iteration 7
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] the Windows arm could not fail --> FIXED: a scratch HKCU key written by real reg.exe and read back through the same code
- [WARNING] release note --> DEFERRED: duplicate, in the PR body
- NITs taken: exclusion on the normalised tag, the rootacl workflow pin, reg-never-asked off Windows recorded

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] display language vs list: duplicate of iteration 4, DEFERRED
- [WARNING] confirm the first Windows run is green on all shards: DEFERRED to this PR's CI
- [WARNING] first-boot change and boot message: duplicate, DEFERRED
**Loop ended** under the 8-round rule, with no BLOCKER open.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js boot sweep | BRANCH | failed Windows read silent | FIXED | darwin or win32 |
| 2 | 1 | WARNING | plan | BRANCH | wrong first-boot effect | FIXED | rewritten |
| 3 | 2 | WARNING | engine/personlanguage.js winPreferred | BRANCH | whose HKCU | FIXED | InteractiveToken, plan |
| 4 | 2 | CONVENTION | engine/personlanguage.test.js | BRANCH | windows.yml pin untested | FIXED | assert |
| 5 | 3 | WARNING | engine/personlanguage.win-5080.test.js | BRANCH | NUL in fixture | FIXED | mutant 1 fail |
| 6 | 3 | WARNING | plan | BRANCH | CI selection claim | FIXED | reworded |
| 7 | 4 | WARNING | tools/windows-tests.js | BRANCH | no pin by hand | FIXED | process.env default |
| 8 | 4 | WARNING | engine/personlanguage.js | BRANCH | list vs display language | DEFERRED | weakest premise |
| 9 | 4 | WARNING | server.js | BRANCH | first-boot change | DEFERRED | release note |
| 10 | 5 | CONVENTION | tools/check-block-delivery.js | BRANCH | stale comment | FIXED | reworded |
| 11 | 5 | WARNING | win-5080 test | BRANCH | image with no value | FIXED | skip, MEASURED |
| 12 | 6 | WARNING | engine/personlanguage.js | BRANCH | underscore tag refused | FIXED | mutant 1 fail |
| 13 | 6 | WARNING | win-5080 test | BRANCH | red on image change | FIXED | skip |
| 14 | 6 | WARNING | plan | BRANCH | selection wording | FIXED | reworded |
| 15 | 7 | WARNING | win-5080 test | BRANCH | arm cannot fail | FIXED | scratch key |
| 16 | 8 | WARNING | windows.yml | BRANCH | first Windows run green | DEFERRED | this PR's CI |
| 17 | 8 | WARNING | engine/personlanguage.js | BRANCH | display language | DEFERRED | duplicate of 8 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- comment lines past the usual width in personlanguage.js and server.js (iterations 5 to 8)
- tools/windows-test-times.json lacks the new file (iteration 5); the runner places it by a guess
- the boot message is pinned by text, as the Mac's is (iteration 5)

### Strengths (across all iterations)
- reg.exe by absolute path from SystemRoot with a 2 s timeout, as macPreferred (iterations 1 to 8)
- first entry only, a bad first entry is null, never the second (iterations 1 to 8)
- a failed read stays not sure and changes nothing (iterations 1 to 8)
- a real-reg.exe arm on a scratch key that can fail on a parse (iteration 8)
