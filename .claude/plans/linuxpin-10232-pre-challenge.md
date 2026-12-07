---
pre_challenge: true
method: challenge-loop
branch: linuxpin-10232
diff_hash: d6e9522ee7135a70955dc6a2599967e8463c929fc8fac33ffcba3bc60b2748f5
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T16:00:55Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No (stopped at the 8-round cap of Splinter's standing review-loop rule, 2026-10-22, restated 2026-10-26 16:07: "a review loop stops at 8 rounds unless a BLOCKER is still open"; no BLOCKER was ever raised)
**Total findings:** 42 (0 BLOCKERs, 11 WARNINGs, 0 CONVENTIONs, 31 NITs)
**Fixed:** 33 | **Deferred:** 9 | **Asked (awaiting user):** 0

Final validation (6j) on f83b9b9e0f with a clean tree: PASSED, 555 tests, 554 pass, 0 fail (typescript stack,
hash d6e9522ee713). The branch's own test, tools/test-linux-check-runs-7942.sh: 82 passed, 0 failed. Every
refusal added from round 1 on was checked with a mutant that turns at least one check red. Reviewers alternated
Opus (odd rounds) and Sonnet (even rounds).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] docs/staging-channel.md, tools/linux-check-runs.sh: a dispatch at a tag records only when the pin carries this change (run 47676916122 recorded nothing) --> FIXED, doc and hint say so and name --skip-linux-check (d14e117098)
- [WARNING] tools/linux-check-runs.sh: the -<12 hex> suffix was not bound to the commit --> FIXED, must be the start of its sha (d14e117098)
- [WARNING] tools/test-linux-check-runs-7942.sh: no test for a suffix mismatch or a record with no patch --> FIXED (d14e117098)
- [NIT] tools/linux-check-runs.sh: header still said "record only from main" --> FIXED (d14e117098)
- [NIT] .github/workflows/linux-promote-check-7933.yml: header comment --> FIXED (d14e117098)
- [NIT] workflows: say the condition is looser and the checker is the gate --> FIXED (d14e117098)
- [NIT] tools/linux-check-runs.sh: the pinned-cut hint prints on every refusal --> DEFERRED: it names the pinned case, and an operator reading a refusal is the one who needs it

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] tools/linux-check-runs.sh: `why` kept only the last refused tag run --> FIXED, appends (a759988ceb)
- [NIT] tools/linux-check-runs.sh: a nested "version" key passed --> FIXED, top-level two-space lines only (a759988ceb)
- [NIT] tools/linux-check-runs.sh: ok line said refs/tags for a branch of the same name --> FIXED, names the ref as reported (a759988ceb)
- [NIT] workflows: `contains(github.ref, '-app-commit')` is loose --> DEFERRED: expressions have no regex; the checker is the gate, as the comment says
- [NIT] linux-promote-check-7933.yml:9: long line --> FIXED (d0e8328a89)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] tools/linux-check-runs.sh: a tag run whose parent is not on main gave no reason --> FIXED (73329569e0)
- [NIT] tools/linux-check-runs.sh: a tag on a commit already on main was refused --> FIXED by a shortcut (73329569e0), then REMOVED in round 5 as unreachable
- [NIT] tools/promote-channel.sh: header gave only main-ref commands --> FIXED, names --ref for a pinned cut (73329569e0)
- [NIT] tools/test-linux-check-runs-7942.sh: status/additions checks had no lone test --> FIXED in round 5 (e6734ef9c5)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] tools/linux-check-runs.sh: the suffix check skipped on the on-main path --> FIXED, moved first (4c37215771)
- [WARNING] docs: "main's code" could read as current main --> FIXED, "a main commit's code" (4c37215771)
- [NIT] tools/linux-check-runs.sh: split header line --> FIXED (f83b9b9e0f)
- [NIT] tools/linux-check-runs.sh: main-arm compare failure adds no reason --> DEFERRED: unchanged main-arm behaviour, out of this slice

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] tools/linux-check-runs.sh: the on-main shortcut is unreachable (release.sh pushes an archive tag only with a version commit) and its comment described a path that does not exist --> FIXED, shortcut removed (e6734ef9c5)
- [NIT] docs and workflow comments omitted the shortcut case --> FIXED by its removal (e6734ef9c5)
- [NIT] tests: `modified` and +1/-1 checks had no lone test --> FIXED, renamed and disagreeing-count fixtures (e6734ef9c5)
- [NIT] tests: the escaped dot had no test --> FIXED, 9x9x9 fixture (e6734ef9c5)
- [NIT] tools/linux-check-runs.sh:25: long line --> FIXED (e6734ef9c5)
- [NIT] tools/linux-check-runs.sh: a branch named like the tag --> FIXED, comment says why it cannot count (e6734ef9c5)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] tools/linux-check-runs.sh: the tag's parent is any main commit, not the release's pin --> DEFERRED: same trust as the main arm and documented; binding it needs the signed manifest; card kosmos#10371
- [NIT] tools/linux-check-runs.sh: comma could change with the version --> FIXED, lines must end alike (d0e8328a89)
- [NIT] tools/linux-check-runs.sh: long header lines --> FIXED (d0e8328a89)
- [NIT] plan: "70 pass" stale --> FIXED (d0e8328a89)
- [NIT] tests: no fixture for a branch named like the tag --> DEFERRED: GitHub reports both the same, so no fixture can tell them apart; noted in the test
- [NIT] linux-promote-check-7933.yml:9: long line --> FIXED (d0e8328a89)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] tests: the 12-hex regex had no test that failed without it --> FIXED, "-0-<12 hex>" fixture, mutant red (7ebd7a3a82)
- [NIT] workflows: "its commit one version line on main" --> FIXED, "on a main commit" (7ebd7a3a82)
- [NIT] tools/linux-check-runs.sh: first header sentence named only main --> FIXED (7ebd7a3a82)
- [NIT] long comment lines --> FIXED (7ebd7a3a82)
- [NIT] hint on every refusal --> DEFERRED: as round 1

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] tag parent not bound to the pin --> DEFERRED: round 6's item, kosmos#10371
- [NIT] tools/linux-check-runs.sh:15,28: wrap --> FIXED (f83b9b9e0f)
- [NIT] docs/staging-channel.md:114: wrap --> FIXED (f83b9b9e0f)
- [NIT] a non-hex suffix is dropped with no message --> DEFERRED: it can never count, and such a tag is never made by release.sh
- [NIT] workflow `contains` loose --> DEFERRED: as round 2

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1-7 | 1 | 3 WARNING, 4 NIT | checker, docs, workflows, test | BRANCH | see iteration 1 | 6 FIXED, 1 DEFERRED | d14e117098 |
| 8-12 | 2 | 1 WARNING, 4 NIT | checker, workflows | BRANCH | see iteration 2 | 4 FIXED, 1 DEFERRED | a759988ceb |
| 13-16 | 3 | 1 WARNING, 3 NIT | checker, promote-channel, test | BRANCH | see iteration 3 | FIXED | 73329569e0, e6734ef9c5 |
| 17-20 | 4 | 2 WARNING, 2 NIT | checker, docs | SELF (round 3 shortcut) | see iteration 4 | 3 FIXED, 1 DEFERRED | 4c37215771 |
| 21-26 | 5 | 1 WARNING, 5 NIT | checker, test | SELF (round 3 shortcut) | see iteration 5 | FIXED | e6734ef9c5 |
| 27-32 | 6 | 1 WARNING, 5 NIT | checker, test, plan, workflow | BRANCH | see iteration 6 | 4 FIXED, 2 DEFERRED | d0e8328a89, #10371 |
| 33-37 | 7 | 1 WARNING, 4 NIT | test, workflows, checker | BRANCH | see iteration 7 | 4 FIXED, 1 DEFERRED | 7ebd7a3a82 |
| 38-42 | 8 | 1 WARNING, 4 NIT | checker, docs, workflows | BRANCH | see iteration 8 | 2 FIXED, 3 DEFERRED | f83b9b9e0f, #10371 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.
