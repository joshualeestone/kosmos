---
pre_challenge: true
method: challenge-loop
branch: maconly-9889
diff_hash: 31fbbc5929f5ce59ad84adf012d221c2012ca3e3790aeced857b6673265eebda
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T16:27:58Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Ended at the usage rule's cap after iteration 8 (Splinter 10-22, restated 10-26: "past round 8 only an open BLOCKER continues"). No BLOCKER was raised in any iteration and none is open.
**Total findings:** 29 actionable (0 BLOCKERs, 17 WARNINGs, 1 CONVENTION, 11 NITs acted on or deferred)
**Fixed:** 25 | **Deferred:** 4 | **Asked (awaiting user):** 0

**Validation:** focused, per Splinter 11-30 (no whole-suite local run; CI runs the suite):
`node --test tools.browser-checks-mac-only.test.js` (5 pass, 0 fail), `CI=1 bash tools/test-browser-checks-workflow.sh`
("all browser-checks-workflow invariants hold"), `node --check tools/bc-mac-only.js`. Mutants caught by the invariants:
Mac job on ubuntu, no `if` skip, no pipefail, no `!cancelled()`, no tee to GITHUB_OUTPUT, no empty-list refusal, a stale
name in mac-only.txt, CRLF parsing.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/browser-checks.yml — a select failure skipped browser-checks (a skip reads as a pass) --> FIXED (833cb4ea70: `if: !cancelled()` plus a first-step guard on needs.select.result)
- [WARNING] .github/workflows/browser-checks.yml — prose said the Mac job is skipped, though today it runs on every page PR --> FIXED (833cb4ea70)
- [WARNING] .claude/plans/maconly-9889.md — the Mac job name must be announced before merge, not after --> FIXED (833cb4ea70: announce at PR open and at merge)
- [WARNING] .github/workflows/browser-checks.yml — install-deps pinned a second Playwright version --> FIXED (833cb4ea70: the provisioned binary)
- [CONVENTION] tools/test-browser-checks-workflow.sh — the paths invariant missed the two new tools --> FIXED (833cb4ea70)
- [NIT] docs/browser-checks/README.md — example command wording --> FIXED (833cb4ea70)
- [NIT] .github/workflows/browser-checks.yml — unquoted names could glob --> FIXED (833cb4ea70)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/test-browser-checks-workflow.sh — nothing pinned the tee to GITHUB_OUTPUT; without it both lists are empty and an empty allowlist runs every check --> FIXED (a31e7582a8)
- [WARNING] .github/workflows/browser-checks.yml — a successful select with an empty Linux list would run every check --> FIXED (a31e7582a8: first step refuses an empty list)
- [NIT] .github/workflows/browser-checks.yml — dead KOSMOS_BC_PR_SELECT_FAILED env line --> FIXED (a31e7582a8)
- [NIT] tools/bc-mac-only.js — split() did not validate input names --> FIXED (a31e7582a8: NAME regex, injection test)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the set -f point)
- [WARNING] .github/workflows/browser-checks.yml — the #2085 keystone pair runs only in browser-checks-macos; a watcher reading only browser-checks merges blind --> FIXED in the header (e8daa7f245); the out-of-repo half DEFERRED (see ledger 20)
- [WARNING] .github/workflows/browser-checks.yml — the Mac job is never skipped today, so condition 3 should count Mac queue wait too --> FIXED (e8daa7f245, plan)
- [NIT] browser-checks.yml:46 "note above" points below --> FIXED (e8daa7f245)
- [NIT] browser-checks.yml run-step comment still says macos-latest --> FIXED (e8daa7f245)
- [NIT] set -f unneeded if the selection is quoted --> FIXED (e8daa7f245)
- [NIT] mac-only.txt 4930 row should name its chromium timing reds --> FIXED (e8daa7f245)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved):** 4
- [WARNING] .github/workflows/browser-checks.yml — a skipped browser-checks-macos beside a red select means the keystone did not run --> FIXED (f9438dbf32)
- [NIT] browser-checks.yml:213 the selection note said "this job" goes red --> FIXED (f9438dbf32)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved):** 1
- [WARNING] mac-only.txt render-file-preview-4930 should be untraced, not webkit --> DEFERRED: its WebKit arm (P8122) is red on both Linux attempts, which alone routes the check to the Mac; the chromium timing reds are named on the row
- [WARNING] mac-only.txt font rows "inferred from its sizes" escape the untraced rule --> FIXED (be64768263: the header defines "inferred" as a measured px assertion with no other cause, and names the after-merge 20-run read as the run that reads it)
- [NIT] select error text names the wrong job --> FIXED (be64768263)
- [NIT] render-talk named for the Mac tmux step --> FIXED (be64768263)
- [NIT] install-deps ignores KOSMOS_PW_RUNTIME_DIR --> FIXED (be64768263)
- [NIT] parse splits on \n only --> FIXED (be64768263, CRLF test, mutant caught)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (install-deps proof is the first PR run, already the plan's weakest premise)
- [WARNING] browser-checks.yml check jobs use a shallow checkout --> DEFERRED: no check, test-support file or browser-checks.sh path reads history (iterations 4 and 5 read it the same way); select keeps fetch-depth 0; the PR's own run is the proof
- [WARNING] "4 fixed-allowlist checks" stated as standing with nothing pinning it --> FIXED (ea2047e163: dated as measured 2026-12-04)
- [NIT] test comment "All six entries" --> FIXED (ea2047e163)
- [NIT] runner grep pass line overstated --> FIXED (ea2047e163)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved or deferred):** 1 (keystone gate weight)
- [WARNING] "what a green covers" must say a PR green now covers the Linux board for unlisted checks --> FIXED (a36b1b82b8)
- [NIT] header says the allowlist is set on the run step --> FIXED (a36b1b82b8)
- [NIT] header says the checks step adds the selection --> FIXED (a36b1b82b8)
- [NIT] "exactly as the cut runs it" --> FIXED (a36b1b82b8)
- [NIT] README "comes off the list" is unenforced --> FIXED (a36b1b82b8: says so)
Also in a36b1b82b8, from the fixture probe (run 47374203373): render-update-toast re-sorted to linux-board (#7938), render-start-agent-3410's cause rewritten.

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 0 NITs acted on
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved or deferred):** 3 (keystone aggregate job, stale macos tone, unpinned surface-map paths)
- [WARNING] browser-checks.yml:359 `apt-get update && apt-get install` under bash -e does not stop on a failed update --> FIXED (2fadfed30f; proved: `bash -e -c 'false && true'` continues, separate lines exit 1)

### After the loop: one change asked for by the PM (Splinter m9667, 10:29)
Not reviewed by a blind round (the 8-round cap had been reached; no BLOCKER open). Commit 03721eaedf: browser-checks-macos
now also runs when select did not succeed and fails at its first step, so its only skip is a select that succeeded and
chose no Mac-only check. Focused validation: the workflow invariants hold; two mutants are red (the old `if`, a guard
that does not exit 1); the guard script run with SELECT_RESULT success/failure/skipped exits 0/1/1. The diff_hash
above covers this commit.
Then CI (run 47376736716) found the new test file did not require test-support/tmpscope first (#9104): fixed in the
next commit, and the three meta tests (tmpscope-first, fixture-discipline, all-node-tests-considered) pass with it.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | browser-checks.yml | BRANCH | select failure read as a skip | FIXED | 833cb4ea70 |
| 2 | 1 | WARNING | browser-checks.yml | BRANCH | prose said Mac job skipped | FIXED | 833cb4ea70 |
| 3 | 1 | WARNING | maconly-9889.md | BRANCH | announce job names at PR open | FIXED | 833cb4ea70 |
| 4 | 1 | WARNING | browser-checks.yml | BRANCH | second Playwright pin | FIXED | 833cb4ea70 |
| 5 | 1 | CONVENTION | test-browser-checks-workflow.sh | BRANCH | paths invariant missed tools | FIXED | 833cb4ea70 |
| 6 | 2 | WARNING | test-browser-checks-workflow.sh | BRANCH | tee to GITHUB_OUTPUT unpinned | FIXED | a31e7582a8 |
| 7 | 2 | WARNING | browser-checks.yml | BRANCH | empty Linux list runs everything | FIXED | a31e7582a8 |
| 8 | 2 | NIT | bc-mac-only.js | BRANCH | split() accepts any string | FIXED | a31e7582a8 |
| 9 | 3 | WARNING | browser-checks.yml | BRANCH | keystone runs only in the Mac job (in-repo prose) | FIXED | e8daa7f245 |
| 10 | 3 | WARNING | maconly-9889.md | BRANCH | condition 3 must count queue wait | FIXED | e8daa7f245 |
| 11 | 3 | NIT | browser-checks.yml | SELF | set -f replaced by quoting | FIXED | e8daa7f245 |
| 12 | 4 | WARNING | browser-checks.yml | SELF | skipped Mac job beside red select | FIXED | f9438dbf32 |
| 13 | 5 | WARNING | mac-only.txt | BRANCH | 4930 class webkit vs untraced | DEFERRED | WebKit arm red both attempts |
| 14 | 5 | WARNING | mac-only.txt | BRANCH | "inferred" font rows | FIXED | be64768263 |
| 15 | 5 | NIT | bc-mac-only.js | BRANCH | CRLF | FIXED | be64768263 |
| 16 | 6 | WARNING | browser-checks.yml | BRANCH | shallow checkout in check jobs | DEFERRED | nothing reads history; PR run is the proof |
| 17 | 6 | WARNING | browser-checks.yml | SELF | allowlist count stated as standing | FIXED | ea2047e163 |
| 18 | 7 | WARNING | browser-checks.yml | BRANCH | green now covers the Linux board | FIXED | a36b1b82b8 |
| 19 | 8 | WARNING | browser-checks.yml:359 | BRANCH | && list under bash -e | FIXED | 2fadfed30f |
| 20 | 3,5,7,8 | WARNING | (outside the repo) | BRANCH | merge watchers must read browser-checks-macos | DEFERRED | process step: told to Baron and Fleet Builders at PR open and at merge; an aggregate job would hide which OS failed |
| 21 | 6,8 | NIT | test-browser-checks-workflow.sh | PRE-EXISTING | bc-surface-map paths not pinned | DEFERRED | pre-existing; the comment now says so |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] header caveat 2 still describes the macos-latest SwiftShader runner in tone (iterations 4, 8); a #9889 note flags it
- [NIT] MEASURED hard-coded as #9889 in the test (iteration 8)
- [NIT] the KOSMOS_BC_PR_SELECTED env hop inside select could be a step output (iteration 4)

### Strengths (across all iterations)
- Failure routing: browser-checks runs on !cancelled() and refuses a failed select and an empty Linux list, so a broken selection is red, never a skip (iterations 2-8)
- No output injection: names are validated before GITHUB_OUTPUT, PR-derived values reach scripts only through env (iterations 3, 5, 7)
- mac-only.txt cannot rot silently: sorted, unique, runnable, class and card per line, controls for every rule (all iterations)
- Nothing dropped: routed checks run on the Mac, and the nightly full run still runs all of them on macOS (iterations 5, 8)
