---
pre_challenge: true
method: challenge-loop
branch: step8rerun-9686
diff_hash: 2471e8c11a6aa034867ff70e0e8dd03511f5e4a5dfe99180a5e3f35fa2caa950
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T13:30:15Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No (stopped after iteration 8 by the PM's standing usage rule: stop at 8 rounds unless a BLOCKER is open; none was open after iteration 8's fixes)
**Total findings:** 55 (2 BLOCKERs, 26 WARNINGs, 1 CONVENTION, 26 NITs)
**Fixed:** 37 | **Deferred:** 10 (nits and one duplicate, reasons below) | **Asked (awaiting user):** 0

Branch is stacked on step8-9685 (#9685); every reviewer was given origin/step8-9685 as its diff base. Iteration 6 found the base had moved 8 commits; the branch was rebased onto origin/step8-9685 at b2b96f2165 and step 8 brought in line with it. Commit shas below are the post-rebase ones.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/test-release-step8-rerun.sh: no Linux-pair arms --> FIXED (ee7713d24c)
- [WARNING] tools/release-step8-rerun.sh: steps 9-11 could run with a value they read unset --> FIXED (ee7713d24c, needs guard plus a test that derives the names from the block)
- [WARNING] tools/release-step8-rerun.sh: the Download pkg was not re-read before a retry --> FIXED (ee7713d24c)
- [WARNING] tools/lib/release-step8-rerun.sh: Linux half's binding to the log was worded as stronger than it is --> FIXED (ee7713d24c)
- [CONVENTION] docs/releasing.md: still said a rerun "is not a tool yet" --> FIXED (ee7713d24c)
- [NIT] cutlive refusal text, seam comment, exit message, plan order, symlinked kept folder --> FIXED (ee7713d24c)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] tools/test-release-step8-rerun.sh: `sed -i ''` is macOS only and test:shell runs on Linux --> FIXED (f79b331760)
- [WARNING] tools/release-step8-rerun.sh: the rerun did not mark itself as a cut --> FIXED (f79b331760)
- [WARNING] tools/test-release-step8-rerun.sh: nothing checked steps 9-11's called functions exist --> FIXED (f79b331760)
- [WARNING] tools/release-step8-rerun.sh: on a late landing a refusal said "nothing was deployed" --> FIXED (f79b331760)
- [NIT] working-tree wording, seam exit text, pkg fix hint, plan numbers --> FIXED (f79b331760)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/release-step8-rerun.sh: the needs check ran after the test seam, so no test ran it --> FIXED (4a06ce8a0a)
- [WARNING] tools/lib/release-step8-rerun.sh: record-line pattern held a `\'` that bash 5 may read differently --> FIXED (4a06ce8a0a)
- [WARNING] tools/release-step8-rerun.sh: other versions' leftover tarballs in the site's dist/ would deploy --> FIXED (4a06ce8a0a)
- [WARNING] docs/releasing.md: did not say to run from an up-to-date main checkout --> FIXED (4a06ce8a0a)
- [NIT] seam needs a second variable --> FIXED (4a06ce8a0a); docs line wrap --> FIXED; header wording, guard delay --> DEFERRED (already stated below the header; the test shortens it)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the exit-text nit concerned a line iteration 2 wrote)
- [WARNING] tools/release-step8-rerun.sh: the staging pkg's bytes were not held to the pointer's pkg_sha256 before the deploy --> FIXED (e219467f06)
- [WARNING] tools/release-step8-rerun.sh: the exit trap called a late landing "nothing served" --> FIXED (e219467f06)
- [NIT] export's tarball not re-hashed after the copy; landed check read the kept .sha256 --> FIXED (e219467f06)
- [NIT] needs derivation counted NAME="$NAME" prefixes as sets --> FIXED (e219467f06)
- [NIT] no arm for "not beside the site" --> FIXED (e219467f06); comment wrap --> FIXED

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/lib/release-step8-rerun.sh: a tarball of V the kept folder does not hold would deploy unchecked --> FIXED (a4690e2c6e)
- [WARNING] tools/release-step8-rerun.sh: deploys origin/main's tip --> FIXED (a4690e2c6e: lists the later site commits before the deploy; docs say so; plan's weakest premise)
- [WARNING] tools/release-step8-rerun.sh: pkg_sha256 checked only when the pointer names one --> FIXED (a4690e2c6e, plan wording; step 9c checks it after)
- [NIT] `rm -rf` without `:?` --> FIXED; plan's parity marker --> FIXED; inherited pipefail baseline line --> DEFERRED (copied byte for byte from release.sh, already in its baseline)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the exit-text nit concerned iteration 4's wording)
- [BLOCKER] tools/release-step8-rerun.sh: no kosmos#6831 finished flag, so on bash 3.2 a death after the deploy exited 0 --> FIXED (8a669440f2, with an arm that reds when the flag is removed)
- [WARNING] tools/release-step8-rerun.sh: stale against step8-9685 (LANDED_IF, 3-read pkg check, refused-retry text) --> FIXED (rebased; 8a669440f2)
- [WARNING] tools/lib/release-step8-rerun.sh: an orphan .sha256 of another version deployed unchecked --> FIXED (8a669440f2)
- [WARNING] tools/test-release-step8-rerun.sh: no arms for a kept manifest, vercel 0 with nothing served, the trap death --> FIXED (8a669440f2); export re-hash race --> DEFERRED (cannot be staged between two lines; named in the plan)
- [NIT] "nothing was served" wording, copy from the export, failed cp silent --> FIXED (8a669440f2); plan's test time --> FIXED

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the comment nit concerned iteration 3's comment)
**Duplicates of prior findings (confirmed resolved):** 1 (site tip deploy, iteration 5)
- [WARNING] package.json: no `bash -n` entries for the rerun and its lib --> FIXED (93eb908332)
- [NIT] record-line comment said the opposite of the code --> FIXED (93eb908332)
- [NIT] stale cut marker after an early refusal; arithmetic on a mistyped override --> DEFERRED (same as release.sh)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/release-step8-rerun.sh: no install-harness refusal, though steps 10-11 restart the board and rewrite the CLI --> FIXED (2074804da4)
- [WARNING] tools/release-step8-rerun.sh: a retry could deploy the older site over a newer site push --> FIXED (2074804da4)
- [NIT] cut-live text names release.sh's override; served-check text mentions step 7b; late-landing refuses on deploy-only checks; no retry on another version's unreadable .sha256; death arm discriminates only on bash 3.2 --> DEFERRED (each named in the plan's Not covered; all refuse in the safe direction or are cosmetic)

#### After the loop: base moved again (Baron, m8502, 04:13 CST)
#9687's head 8fc202c45a made vercel's fetch-failed retry opt-in (KOSMOS_VERCEL_RETRY_FETCH_FAILED=1). On that base three retry arms went red, each with one try: the rerun would not have retried the network error it exists for. Rebased onto 8fc202c45a (clean), added the variable to the rerun's site_vercel_deploy call, and added an arm (fetch failed once, the retry deploys). 49/49 pass; pre-pr green on the new base (734 tests, 0 fail, END rc=0 04:19 CST). A one-line wiring change found by the base's owner, not a reviewer, so no review round was spent on it.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 2 | BLOCKER | tools/test-release-step8-rerun.sh | BRANCH | sed -i '' on Linux shards | FIXED | f79b331760 |
| 2 | 6 | BLOCKER | tools/release-step8-rerun.sh | BRANCH | no finished flag; bash 3.2 death exits 0 | FIXED | 8a669440f2 |
| 3 | 6 | WARNING | tools/release-step8-rerun.sh | BRANCH | stale against step8-9685's step 8 | FIXED | rebase, 8a669440f2 |
| 4 | 8 | WARNING | tools/release-step8-rerun.sh | BRANCH | no harness refusal | FIXED | 2074804da4 |
| 5 | 8 | WARNING | tools/release-step8-rerun.sh | BRANCH | retry over a newer site push | FIXED | 2074804da4 |
| 6 | 7 | WARNING | tools/release-step8-rerun.sh | BRANCH | deploys origin/main tip (duplicate of it5) | FIXED | a4690e2c6e |

(The other WARNINGs are listed per iteration above, each FIXED at the named commit.)

### Mutations measured red

The log check, the pair check, the staging-pkg check, the served check, the pkg re-read on retry, the Linux sha compare, a needs-list name, a sourced lib, the other-tarballs check, the pointer pkg_sha256, the not-beside check, the stray-V check, the finished flag, LANDED_IF, the three pkg reads, the orphan check, the refused-retry text, the harness check, the site-moved check. Each reddened exactly its arm.

### Strengths (across all iterations)
- Steps 9-11 pinned byte for byte to release.sh, with names and functions derived from the block, each check with a control (iterations 1-8)
- The build is bound by its .sha256, the cut log's record line, the staging pointer and the committed manifest, and the export's copy is re-hashed (iterations 4-8)
- The Download pkg cannot move: held to the served sha before the deploy and before every retry (iterations 1-8)
- Every refusal arm runs on a fresh fixture whose untouched twin is the passing happy arm (iterations 3-8)

#### After the loop: #9687 merged, rebased onto main 5a51584bd6 (Baron, 07:28 CST)
#9687 was squash-merged, so its commits were dropped with `git rebase --onto origin/main 8fc202c45a`: the 15 commits of this branch replayed cleanly. The code is unchanged: the diff of this branch against main now hashes to 2471e8c1..., the same as the diff 8fc202c45a..(the pre-rebase head) did. The earlier 268b7fd3... was the stacked diff, #9687's changes included. `tools/test-release-step8-rerun.sh` on the rebased tree: 49 PASS, rc 0.
