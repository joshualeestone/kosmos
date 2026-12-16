---
pre_challenge: true
method: challenge-loop
branch: ioshosted-11262
diff_hash: ff04ae1f726b43557ea19a39cfa0eb8482bcee834097c5c7b328022ef5880f62
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T15:54:27Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes
**Total actionable findings:** 11, plus 2 from the closing validation and 1 from CI. Repeats of earlier entries are not counted.
**Deferred:** 1 | **Asked (awaiting user):** 0

Validation ran after iteration 6 converged and failed on two repo rules. Both were fixed, which changed code, so
iteration 7 reviewed the branch again before validation ran a second time and passed.
CI then refused the new workflow for a missing repo-wide setting. That was added, iteration 8 reviewed the whole branch, and
validation passed a third time.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/adopt-archive.sh - the archive was not tied to a commit --> FIXED (9e59f2f3c1)
- [WARNING] .github/workflows/ios-archive.yml - the runner label `xcode-27` might not exist --> answered by run 49824200135, green on a GitHub-hosted Mac with that label
- [WARNING] ios/tools/adopt-archive.sh - member paths of the tar are not checked --> DEFERRED: macOS bsdtar refuses `..` and absolute paths by default, the hash is checked, and the README limits the tool to your own runs

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 2 CONVENTIONs, 3 NITs
**Self-generated:** not recorded for this iteration
- [BLOCKER] ios/tools/adopt-archive.sh - the shared keychain group was signed without the team prefix (build 90 shipped that way and was replaced by 91) --> FIXED (1f82bc55da), and check-ipa-entitlements.sh now refuses it
- [WARNING] and [CONVENTION] x2 --> FIXED (1f82bc55da)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 1 WARNING (two more were repeats), 4 NITs
**Self-generated:** not recorded for this iteration
- [WARNING] ios/tools/archive.sh - a tar kept inside the folder the run clears would be deleted --> FIXED (f12ca4560c), with a test

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- The workflow was then changed (63f1b0c566: shallow checkout, and GitHub's compare API for the on-main check), so the loop went on.

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** not recorded for this iteration
- [WARNING] ios/README.md - the hash proves an undamaged download, not where it came from --> FIXED (af6d9e20df), stated plainly
- [WARNING] .github/workflows/ios-archive.yml - the on-main step had never run --> answered by running it on GitHub for four commits: on main passed; off main, unknown and short were refused
- [CONVENTION] comment wrapping --> FIXED (af6d9e20df)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- Closing validation then failed on two rules:
- [BLOCKER] final-validation: two pipes in ios/tools/adopt-archive.sh ended in `grep -q` under pipefail (#8195) --> FIXED (9b6e07ab00)
- [BLOCKER] final-validation: ios.asc-open-11262.test.js did not require test-support/tmpscope first (#9104) --> FIXED (9b6e07ab00)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 3 (the runner label and the Xcode path, both shown by run 49824200135; the tar's member paths, deferred in iteration 1)
**Converged** - no new actionable findings.

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] .github/workflows/ios-archive.yml - from CI, before this round: AGENT_WORKFORCE_CREATED_URL missing from the top-level env --> FIXED (68bde3f1ef); all 21 shell guards that read workflows then passed
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/tools/adopt-archive.sh | BRANCH | archive not tied to a commit | FIXED | 9e59f2f3c1 |
| 2 | 1 | WARNING | .github/workflows/ios-archive.yml | BRANCH | runner label unproven | FIXED | run 49824200135, no code change |
| 3 | 1 | WARNING | ios/tools/adopt-archive.sh | BRANCH | tar member paths | DEFERRED | bsdtar default, hash, README |
| 4 | 2 | BLOCKER | ios/tools/adopt-archive.sh | BRANCH | keychain group without team prefix | FIXED | 1f82bc55da |
| 5 | 2 | WARNING and 2 CONVENTION | signing tools and docs | BRANCH | three smaller faults | FIXED | 1f82bc55da |
| 6 | 3 | WARNING | ios/tools/archive.sh | BRANCH | tar inside the cleared folder | FIXED | f12ca4560c |
| 7 | 5 | WARNING | ios/README.md | BRANCH | provenance overstated | FIXED | af6d9e20df |
| 8 | 5 | WARNING | .github/workflows/ios-archive.yml | BRANCH | on-main step never run | FIXED | four runs, no code change |
| 9 | 5 | CONVENTION | ios/tools | BRANCH | comment wrapping | FIXED | af6d9e20df |
| 10 | 6 | BLOCKER | ios/tools/adopt-archive.sh | BRANCH | early-exit reader under pipefail | FIXED | 9b6e07ab00 |
| 11 | 6 | BLOCKER | ios.asc-open-11262.test.js | BRANCH | tmpscope not required first | FIXED | 9b6e07ab00 |
| 12 | 8 | BLOCKER | .github/workflows/ios-archive.yml | BRANCH | install-ping setting missing (CI) | FIXED | 68bde3f1ef |

Origin is BRANCH where the line-by-line lookup was not recorded, which is the field's safe value.

### NITs (non-blocking, left on purpose)
- [NIT] ios.asc-open-11262.test.js - the on-sale fixture uses the older state name READY_FOR_SALE (iteration 8)
- [NIT] ios/tools/test-archive-config.sh - "without touching" this checkout: it does write a few unreferenced objects (iteration 8)
- [NIT] ios/tools/archive.sh - the folder guard compares paths by case (iteration 6)
- [NIT] ios/tools/adopt-archive.sh - a missing key in a plist gives a plain tool error (iteration 6)
- [NIT] ios/tools - four refusals, and `--from-archive` with `--upload`, have no test of their own (iteration 6)
- [NIT] ios/README.md - that node must be on PATH is not stated (iteration 6)
- [NIT] ios/tools/asc-open.js - it wants a build number above every version's newest, stricter than Apple (iteration 7)

### Strengths
- The hosted workflow holds no secret, is started by hand only, and a test pins both (iterations 1 to 7)
- The entitlement check refuses the fault build 90 shipped with (iterations 5 to 7)
