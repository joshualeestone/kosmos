---
pre_challenge: true
method: challenge-loop
branch: step8-9685
diff_hash: ac8e2eb5ef37e59e600e91a363d41836a36351cd62d2596b5a35fe5d4f99b195
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T09:18:47Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes (iteration 7: NITs only, two wording NITs fixed)
**Total findings:** 30 (1 BLOCKER, 16 WARNINGs, 1 CONVENTION, 12 NITs)
**Fixed:** 22 | **Deferred:** 8 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/lib/site-deploy.sh:358 - a retry does not recheck the staging Kosmos.pkg, and redeploys a failed try that landed late --> FIXED (ca3a630b7e: _vdep_pkg_check in the hook, KOSMOS_VERCEL_LANDED_IF)
- [WARNING] docs/releasing.md:295 - "the trap deleted the tarball pair" now false --> FIXED (ca3a630b7e)
- [WARNING] docs/releasing.md:315 - "the trap deletes the local .sha256" now false --> FIXED (ca3a630b7e)
- [WARNING] tools/test-release-linux-7281.sh:141 - Linux keep-aside untested --> FIXED (ca3a630b7e)
- [WARNING] tools/test-release-detached.sh:305 - "outside the site" check passes on an empty folder name --> FIXED (ca3a630b7e)
- [CONVENTION] tools/release.sh:1032 (+2077, release-leftovers.sh:4, release-linux.sh:61) - comments still say "removes" --> FIXED (ca3a630b7e)
- [NIT] tools/lib/release-freeze.sh:352 - a partial mv could leave a short copy --> FIXED (ca3a630b7e)
- [NIT] tools/release.sh:2132 - fallback "removed:" line not named --> FIXED (ca3a630b7e)
- [NIT] tools/lib/release-freeze.sh:394 - kept folders accumulate --> DEFERRED: named in plan "Not built" and in docs
- [NIT] tools/lib/site-deploy.sh:337 - long header line --> FIXED (b57228048c rewrap, then 312a8b5614)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the 8562 grep broke on review 1's own hook line)
**Duplicates of prior findings (confirmed resolved):** 0
- [BLOCKER] tools/test-release-leftovers-8562.sh:222 - wiring grep still matches the old hook line, suite red --> FIXED (e2168ae79e)
- [WARNING] tools/release.sh:2103 - one unreadable Kosmos.pkg read ends the cut --> FIXED (e2168ae79e: 3 reads for unreadable, a different sha refuses at once)
- [WARNING] tools/test-vercel-refusal-7711.sh - release.sh side of the landed break only grep-tested --> DEFERRED: reasoned correct by the reviewer; pinned by exact-line greps (c3cdb20329)
- [NIT] tools/lib/release-freeze.sh:352 - same-second stamp collision theory --> DEFERRED: one restore per cut, folder name carries the version
- [NIT] docs/releasing.md:264 - order of checks not described --> FIXED (e2168ae79e)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION(plan drift), 3 NITs
**Self-generated:** 2 of the above (review 1 and 2 additions)
- [WARNING] tools/release.sh:2108 - a hook refusal before a retry skips the #5471 landed check --> FIXED (c3cdb20329: hook in a subshell, refusal ends the retries, landed check decides)
- [WARNING] tools/release.sh:2048 - installer reread untested --> FIXED (c3cdb20329: heal / stay-unreadable / different-sha arms, counted sleeps)
- [WARNING] tools/release.sh:2109 - _vdep_landed_now body untested --> FIXED (c3cdb20329: exact-line pin)
- [CONVENTION] .claude/plans/step8-9685.md - plan out of date --> FIXED (c3cdb20329)
- [NIT] docs/releasing.md:264 - "each try" should be "each retry" --> FIXED (c3cdb20329)
- [NIT] docs/releasing.md:266 - long line --> FIXED (545f6f17f7)
- [NIT] kept folders accumulate --> DEFERRED (duplicate of iteration 1)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] tools/release.sh:2111 - after a refusal the hook's "nothing was deployed" can be false if the failed try lands --> FIXED (312a8b5614)
- [NIT] tools/release.sh:2112 - _vdep_landed_now grep-pinned only --> DEFERRED: duplicate of iteration 3, accepted
- [NIT] kept folders --> DEFERRED (duplicate)
- [NIT] tools/lib/site-deploy.sh:337 - long comment --> FIXED (312a8b5614)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (review 1 Linux arms)
- [WARNING] tools/test-release-linux-7281.sh:146 - cmp outside chk, never counted --> FIXED (545f6f17f7; it then went red and was pointed at the real build file kosmos-linux-x64.tar.gz)
- [WARNING] tools/test-release-linux-7281.sh:147 - manifest check outside chk --> FIXED (545f6f17f7)
- [WARNING] docs/releasing.md - "remove once <V> serves" never true for a version re-cut as a bump --> FIXED (545f6f17f7)
- [NIT] tools/lib/site-deploy.sh:361 - fetch failed matched anywhere in the capture --> DEFERRED: guarded by landed/freeze/served checks; cost is time only
- [NIT] header omits KOSMOS_VERCEL_LANDED_IF --> FIXED (545f6f17f7)
- [NIT] mv-fails-after-mkdir branch untested --> FIXED (545f6f17f7)
- [NIT] long doc line --> FIXED (545f6f17f7)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] tools/release.sh:2111 - failure text does not point at the refusal as the cause --> FIXED (91efd14a61: SITE_VERCEL_RETRY_REFUSED, tested with a clearing control)
- [WARNING] tools/lib/site-deploy.sh:204 - a polling-time fetch failed can upload twice --> DEFERRED: the plan's stated weakest premise (identical bytes)
- [NIT] kept folders --> DEFERRED (duplicate)
- [NIT] cross-filesystem mv --> DEFERRED: sibling folder, same volume; partial copy already cleaned

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [NIT] tools/test-vercel-refusal-7711.sh:61 - comment says the hook may stop the cut --> FIXED (010be00936)
- [NIT] tools/release.sh:2111 - reused refusal texts say "Re-run the cut" before a late landing --> DEFERRED: the helper's next line says the landed check decides
- [NIT] late landing past a freeze not stated --> FIXED (010be00936, docs)
- [NIT] kept folders --> DEFERRED (duplicate)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | site-deploy.sh:358 | BRANCH | retry skips pkg check, redeploys late landing | FIXED | ca3a630b7e |
| 2 | 1 | WARNING | releasing.md:295 | BRANCH | doc says deleted | FIXED | ca3a630b7e |
| 3 | 1 | WARNING | releasing.md:315 | BRANCH | doc says deleted | FIXED | ca3a630b7e |
| 4 | 1 | WARNING | test-release-linux-7281.sh:141 | BRANCH | Linux arm untested | FIXED | ca3a630b7e |
| 5 | 1 | WARNING | test-release-detached.sh:305 | BRANCH | vacuous outside check | FIXED | ca3a630b7e |
| 6 | 1 | CONVENTION | release.sh:1032 | BRANCH | stale "removes" comments | FIXED | ca3a630b7e |
| 7 | 2 | BLOCKER | test-release-leftovers-8562.sh:222 | SELF | stale wiring grep | FIXED | e2168ae79e |
| 8 | 2 | WARNING | release.sh:2103 | SELF | single read ends cut | FIXED | e2168ae79e |
| 9 | 2 | WARNING | test-vercel-refusal-7711.sh | BRANCH | release.sh landed break grep-only | DEFERRED | pinned lines |
| 10 | 3 | WARNING | release.sh:2108 | SELF | refusal skips landed check | FIXED | c3cdb20329 |
| 11 | 3 | WARNING | release.sh:2048 | SELF | reread untested | FIXED | c3cdb20329 |
| 12 | 3 | WARNING | release.sh:2109 | SELF | landed fn untested | FIXED | c3cdb20329 |
| 13 | 3 | CONVENTION | plan | SELF | plan drift | FIXED | c3cdb20329 |
| 14 | 4 | WARNING | release.sh:2111 | SELF | "nothing was deployed" can be false | FIXED | 312a8b5614 |
| 15 | 5 | WARNING | test-release-linux-7281.sh:146 | SELF | cmp not counted | FIXED | 545f6f17f7 |
| 16 | 5 | WARNING | test-release-linux-7281.sh:147 | SELF | manifest not counted | FIXED | 545f6f17f7 |
| 17 | 5 | WARNING | releasing.md | BRANCH | cleanup wording | FIXED | 545f6f17f7 |
| 18 | 6 | WARNING | release.sh:2111 | SELF | failure text cause | FIXED | 91efd14a61 |
| 19 | 6 | WARNING | site-deploy.sh:204 | BRANCH | double upload on polling error | DEFERRED | weakest premise |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] release-freeze.sh:394 - kept folders accumulate beside the site (iterations 1, 3, 4, 6, 7); follow-up, named in plan and docs
- [NIT] release-freeze.sh:352 - same-second collision theory (iteration 2)
- [NIT] site-deploy.sh:361 - fetch failed matched anywhere (iteration 5)
- [NIT] release-freeze.sh:103 - cross-filesystem mv (iteration 6)
- [NIT] release.sh:2111 - reused refusal texts before a late landing (iteration 7)

### Strengths (across all iterations)
- The retry needs exit 1 plus a known message; signals and exit 137 are tested as not retried (iterations 1, 5, 7)
- Running the hook in a subshell does not fire the parent EXIT trap, measured on bash 3.2 (iteration 5)
- Keep-aside is limited to this cut's untracked version-named files, lands outside the site, and falls back to the old delete with no short copy left (iterations 1, 4, 7)
- New assertions fail on a reverted change, confirmed by mutants (Linux arm, landed stop) and counted sleep stubs (iterations 3, 6, 7)
