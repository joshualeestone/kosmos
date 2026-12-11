---
pre_challenge: true
method: challenge-loop
branch: aptcache-10732
diff_hash: 8f85d69cde96f740f69123005b175f5104cb77863becb41cf3f5f8efb426013b
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T07:22:29Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** No (round 9 ran past the limit only because CI found a BLOCKER after round 8: ci.main-runs-finish-4021.test.js rejected the unpinned seed workflow, fixed in 74c9cfa5b4. Before that: stopped at the standing 8-round limit, Splinter 10-22 and 10-26: past round 8 only an open BLOCKER continues. None is open; round 8's one actionable WARNING was fixed in 574b148557)
**Total findings:** 51 (3 BLOCKERs, 18 WARNINGs, 0 CONVENTIONs, 30 NITs)
**Fixed:** 13 actionable plus most NITs | **Deferred:** 6 | **Asked (awaiting user):** 0

Validation is focused (Splinter 11-30: no whole-suite local run; CI runs the suite):
- every tools/test-*.sh that reads .github/workflows (20 files): all pass;
- every node test that reads the workflow folder in any spelling (23 files, including ci.main-runs-finish-4021 which builds the path with path.join): 290 pass, 0 fail;
- each new assertion in tools/test-browser-checks-workflow.sh and tools/test-ci-ubuntu-sources-10658.sh has a mutant that fails it (21 mutants in all), and the restored files pass;
- the browser-check surface gate: rc 0;
- not measurable before merge (stated in the plan): that apt reuses the kept folder when playwright install-deps runs it. The seed stops on an empty set and warns on a small one; the card stays open until a seed run on main and a later pull request run are seen.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] .github/workflows/browser-checks.yml — a pull request cache is visible to that pull request alone, so every first run stayed cold --> FIXED (50e7cfc30b: seed workflow on main, pull requests restore only)
- [WARNING] browser-checks.yml — per-PR saves fill the 10 GB cache --> FIXED (50e7cfc30b)
- [WARNING] tools/test-browser-checks-workflow.sh — chown, save key, autoclean not asserted --> FIXED (50e7cfc30b)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [BLOCKER] tools/test-ci-ubuntu-sources-10658.sh — the apt-workflow count dropped below its floor --> FIXED (853f5d269a)
- [WARNING] seed save key not asserted --> FIXED (853f5d269a)
- [WARNING] seed could save an empty set --> FIXED (853f5d269a)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] tools/ci-browser-deps.sh — an unmeasured claim that apt re-checks kept files --> FIXED (cf0abdea79: claim deleted, trust boundary named)
- [WARNING] test — the two prefixes were not tied --> FIXED (cf0abdea79)
- [WARNING] seed — the empty-set check could not fail after the first run --> FIXED (cf0abdea79: lookup-only, build from empty)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] no sign whether the cache is used --> FIXED (28dfe81ea0: matched set and counts printed)
- [WARNING] a failed seed raises no alert --> DEFERRED: plan, the card stays open until a seed run is seen
- [WARNING] matched key invisible --> FIXED (28dfe81ea0)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] package indexes still come from the mirror --> FIXED (5362bb5927: closing the card needs the warm install time)
- [WARNING] a mid-week image change waits for Monday --> FIXED (5362bb5927: daily seed)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 new WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (eviction, deferred in round 5)
- [WARNING] the empty-set check passed on tmux alone --> FIXED (86a33f567a)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the named-package check from round 6)
- [WARNING] .github/workflows/apt-keep-seed.yml — a named-package check stops every seed if a later image ships or renames it --> FIXED (a4bf5def68: stop on empty, warn under 20)
- [WARNING] bytes fetched not printed --> FIXED (a4bf5def68: folder size printed)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 new WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (set -e comment, true as written)
- [WARNING] test — continue-on-error and KEPT_SET not asserted --> FIXED (574b148557)
- [WARNING] seed — lookup-only may not count as a use for eviction --> DEFERRED: plan; worst case a cold run under the 20-minute limit
**Stopped** at the 8-round limit with no BLOCKER open.

#### Iteration 9 (after CI)
**Reviewer model:** opus
**Trigger:** the PR run (node linux 1/3) failed ci.main-runs-finish-4021.test.js: 'a push-to-main workflow is not pinned here' (apt-keep-seed.yml). Fixed in 74c9cfa5b4 (group apt-keep-seed-${{ github.ref }}, no cancelling on main, pinned in the list); then this blind round.
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] .github/workflows/apt-keep-seed.yml:4 's header claimed the daily run follows package versions; the key changes only with the image and scripts --> FIXED (8aa2ba8485: claim deleted, plan closing check corrected)
- NITs (empty set on a future image, no bash -n, autoclean on pull requests): left, see NITs.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | .github/workflows/browser-checks.yml:400 | BRANCH | PR-scoped cache, first run cold | FIXED | 50e7cfc30b |
| 2 | 1 | WARNING | .github/workflows/browser-checks.yml:400 | BRANCH | per-PR saves fill the cache | FIXED | 50e7cfc30b |
| 3 | 1 | WARNING | tools/test-browser-checks-workflow.sh:159 | BRANCH | parts not asserted | FIXED | 50e7cfc30b |
| 4 | 2 | BLOCKER | tools/test-ci-ubuntu-sources-10658.sh:76 | BRANCH | apt-workflow floor broken | FIXED | 853f5d269a |
| 5 | 2 | WARNING | tools/test-browser-checks-workflow.sh:177 | SELF | seed save key unasserted | FIXED | 853f5d269a |
| 6 | 2 | WARNING | .github/workflows/apt-keep-seed.yml:51 | BRANCH | empty set could be saved | FIXED | 853f5d269a |
| 7 | 3 | WARNING | tools/ci-browser-deps.sh:7 | SELF | unmeasured apt hash claim | FIXED | cf0abdea79 |
| 8 | 3 | WARNING | tools/test-browser-checks-workflow.sh:165 | SELF | prefixes not tied | FIXED | cf0abdea79 |
| 9 | 3 | WARNING | .github/workflows/apt-keep-seed.yml:58 | BRANCH | empty check blind after run 1 | FIXED | cf0abdea79 |
| 10 | 4 | WARNING | tools/ci-browser-deps.sh:15 | BRANCH | cache use invisible | FIXED | 28dfe81ea0 |
| 11 | 4 | WARNING | .github/workflows/apt-keep-seed.yml:38 | BRANCH | failed seed unalerted | DEFERRED | plan; card stays open |
| 12 | 5 | WARNING | tools/ci-browser-deps.sh:22 | BRANCH | indexes still from mirror | FIXED | 5362bb5927 |
| 13 | 5 | WARNING | .github/workflows/apt-keep-seed.yml:10 | BRANCH | mid-week image waits | FIXED | 5362bb5927 |
| 14 | 6 | WARNING | tools/ci-browser-deps.sh:20 | BRANCH | check passed on tmux alone | FIXED | 86a33f567a |
| 15 | 7 | WARNING | .github/workflows/apt-keep-seed.yml:66 | SELF | named package brittle | FIXED | a4bf5def68 |
| 16 | 7 | WARNING | .claude/plans/aptcache-10732.md | BRANCH | bytes not printed | FIXED | a4bf5def68 |
| 17 | 8 | WARNING | tools/test-browser-checks-workflow.sh:174 | BRANCH | restore safety unasserted | FIXED | 574b148557 |
| 18 | 8 | WARNING | .github/workflows/apt-keep-seed.yml:39 | BRANCH | lookup-only and eviction | DEFERRED | plan; worst case cold under 20 min |
| 19 | 9 | BLOCKER | ci.main-runs-finish-4021.test.js:27 | BRANCH | seed not pinned as a push-to-main workflow (CI) | FIXED | 74c9cfa5b4 |
| 20 | 9 | WARNING | .github/workflows/apt-keep-seed.yml:4 | SELF | daily run claimed to follow package versions | FIXED | 8aa2ba8485 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] apt.conf.d file left on the runner; hosted runners are ephemeral (iteration 8)
- [NIT] package.json test:shell has no bash -n for the script, as its sibling (iteration 7)
- [NIT] set -e skips chown when install-deps fails; nothing is saved then (iteration 8)

### Strengths (across all iterations)
- only main saves; pull requests only restore, enforced for every job (rounds 1 to 8)
- one install script shared by the seed and the check (rounds 2 to 8)
- every new assertion shown able to fail by a mutant (rounds 1 to 8)
