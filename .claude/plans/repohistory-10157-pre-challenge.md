---
pre_challenge: true
method: challenge-loop
branch: repohistory-10157
diff_hash: 7ddd479bab68e7f1fee8f03bfb1670eff4192e78388df82ac97cdb30c1834193
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T02:26:01Z
iterations: 21
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 21 (iteration 1 is the 6.0 validation pass; blind reviewers ran iterations 2 to 21; iterations 20 and 21 ran after the PR's Windows CI went red). After iteration 17 converged, the design review (Mona Lisa) changed the page and zip wording (21a2058d35), so the loop resumed for iterations 18 and 19.
**Converged:** Yes
**Total findings:** 43 (4 BLOCKERs, 30 WARNINGs, 2 CONVENTIONs, 7 NITs recorded in the ledger)
**Fixed:** 36 | **Deferred:** 7 | **Asked (awaiting user):** 0

Before the loop, 14 informal blind rounds (my own prompt) ran on this branch; they are recorded in the commit messages and not counted here.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** none (6.0 validation pass)
**New findings:** 1 BLOCKER, 0 WARNINGs, 1 CONVENTION, 0 NITs
**Self-generated:** 0
- [BLOCKER] initial-validation: engine.runnable-not-directory, defaultWhichGit used an unaudited runnable test --> FIXED (fa6e268031)
- [CONVENTION] .claude/plans/ no plan file --> FIXED (03011c895a)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs
**Self-generated:** 1
- [WARNING] repohistory.js:93 --git-dir skips git's safe.directory check; another account's checkout was opened --> FIXED (46e62dbe59)
- [WARNING] repohistory.js:339 wording "perhaps belongs to another account" was wrong --> FIXED (46e62dbe59)
- [WARNING] server.js:9583 a look then a summary walked the folders twice at once --> FIXED (46e62dbe59)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs
**Self-generated:** 1
- [WARNING] server.js:9639 a click's look waited for the summary's git check --> FIXED (f46ff37c61)
- [WARNING] dataexport.js:350 a failed download left its history check running --> FIXED (f46ff37c61)
- [WARNING] repohistory.js:85 Windows /dev/null and home stand-in unmeasured --> DEFERRED: stated in code; the only failure is "could not be checked"

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 NIT (behaviour)
**Self-generated:** 1
- [WARNING] repohistory.js:226 ownership checked on the .git entry only, not the gitdir and common folders --> FIXED (9142826c29)
- [NIT] repohistory.js:376 a no-remote repository over 200 branches said "cut" --> FIXED (9142826c29)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** 1
- [WARNING] repohistory.js:276 one large .git walk could spend the whole budget --> FIXED (3c6a17c289)
- [WARNING] repohistory.js:260 partial-clone pattern matched the word anywhere --> FIXED (3c6a17c289)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs
**Self-generated:** 2
- [BLOCKER] repohistory.js:283 a .git folder that could not be listed was passed as safe (reproduced) --> FIXED (a89f768ffe)
- [WARNING] repohistory.js:422 fair share fell to 40 ms; each worktree of a timed-out repo re-walked --> FIXED (a89f768ffe)
- [WARNING] repohistory.js:101 the git judged and the git run were two PATH searches --> FIXED (a89f768ffe)
- [WARNING] repohistory.js:227 Windows ownership gap presented as covered --> FIXED (a89f768ffe)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION
**Self-generated:** 0
- [WARNING] repohistory.js:476 page summary carried branch names LEFT-OUT.txt masks --> FIXED (88770578a1)
- [WARNING] dataexport.js:282 page summary's git check has no abort hook --> DEFERRED: bounded at 4 s and shared by every ask in that window
- [CONVENTION] plan not read by the reviewer --> DEFERRED: the plan exists

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 NIT
**Self-generated:** 0
- [WARNING] dataexport-10088.test.js:428 a fixed 50 ms sleep could let a broken abort pass --> FIXED (5338dfb8a6)
- [NIT] repohistory.js:280 parameter shadowed the outer lstat --> FIXED (5338dfb8a6)

#### Iteration 9
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 NIT
**Self-generated:** 0
**Duplicates of prior findings:** 1 (Windows ownership, #8/#16)
- [WARNING] repohistory.js:25 the check and git's reads are separate steps --> DEFERRED: by design, stated in the plan and the header
- [NIT] repohistory.js:331 a relative PATH entry was used to find git --> FIXED (fba4f86bfe)

#### Iteration 10
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs
**Self-generated:** 3
- [WARNING] dataexport.js:283 the page runs the repositories check on every visit --> DEFERRED: the plan's 4 s page bound; a cache needs its own staleness rule
- [NIT] repohistory.js:384 dead no-remote branch --> FIXED (16f43453c1)
- [NIT] mobile-shots.js:2903 stub shape differed from the route --> FIXED (16f43453c1)
- [NIT] repohistory-10157.test.js:33 pushedTo ran git without the clean environment --> FIXED (16f43453c1)

#### Iteration 11
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** 1
- [WARNING] repohistory.js:264 partialclonefilter and promisor packs were not refused --> FIXED (b956ecb6bf)
- [WARNING] repohistory.js:94 no test pinned git to its four read-only commands --> FIXED (b956ecb6bf)

#### Iteration 12
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** 1
- [WARNING] repohistory.js:305 a refused shared .git was said once per worktree --> FIXED (cbeed9327a)
- [WARNING] repohistory.js:106 a git timeout was said as unreadable --> FIXED (cbeed9327a)

#### Iteration 13
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING
**Self-generated:** 1
**Duplicates of prior findings:** 1 (abort hook, #18)
- [WARNING] repohistory.js:324 Linux and Windows ran a bare git found by a second PATH search --> FIXED (434357c082)

#### Iteration 14
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING
**Self-generated:** 0
- [BLOCKER] repohistory.js:197 a reftable repository's tables.list can name files outside .git (reproduced with git 2.53) --> FIXED (f2242d70aa)
- [WARNING] repohistory.js:13 no list of the files git reads as paths --> FIXED (f2242d70aa)

#### Iteration 15
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** 0
**Duplicates of prior findings:** 2 (Windows #8, check-vs-read #22)
- [WARNING] repohistory.js:348 git is taken from the board's PATH --> DEFERRED: that PATH is trusted (plan Decisions)
- [WARNING] repohistory-10157.test.js tests need real git --> DEFERRED: repo convention, 33 test files (plan Decisions)

#### Iteration 16
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING
**Self-generated:** 1
- [WARNING] server.js:9651 a look preferred a queued summary's walk over the running look --> FIXED (0bb43e3ce0)

#### Iteration 17
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs
**Self-generated:** 0
**Duplicates of prior findings:** 1 (Windows unmeasured, #8); the CONVENTION line only confirmed the plan exists
**Converged at this point; then the design review changed the wording and the loop resumed.**

#### Design review (not a loop iteration)
Mona Lisa: two must-fix items on the page line (each folder on its own line; plain words instead of push, remote, saved history) --> FIXED (21a2058d35), the same words in LEFT-OUT.txt; approved from design.

#### Iteration 18
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 NIT (test reliability)
**Self-generated:** 2
- [WARNING] web/index.html:54219 with nothing named and the check incomplete, the page said "could not check" even when some folders were checked --> FIXED (339eca35d8)
- [NIT] server.export-10088.test.js:143 the cl-16 test could fail by chance on a slow runner --> FIXED (339eca35d8)

#### Iteration 19
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs
**Self-generated:** 0
**Duplicates of prior findings:** 2 (Windows unmeasured #8; summary has no abort hook and runs on each visit #18/#24)
**Converged** -- no new actionable findings.

#### After iteration 19: Windows CI (run 48208383194, shard 3)
- [WARNING] engine/repohistory-10157.test.js four tests assumed Mac behaviour (/net, git's ".." after a link, a folder name ending in a space) --> FIXED (d38b6c676a)

#### Iteration 20
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1
- [BLOCKER] engine/repohistory.js:166 safeReal read ".." after a link as Mac git does; git for Windows reads it as text, so on Windows the check could approve one folder while git opened another, never checked --> FIXED (154f775d50): a ".." after a link is refused on every platform; control measured (the reviewer's case fails with the rule removed)
- [WARNING] engine/repohistory-10157.test.js:386 review 8 was skipped whole on Windows --> FIXED (154f775d50): only git's own measurement is limited to Mac and Linux
- [WARNING] engine/repohistory.js:159 the comment said ".." follows links "as git does" --> FIXED (154f775d50)
- [NIT] the test names which Windows form was measured for /net --> FIXED (154f775d50)
- [NIT] a linked worktree whose shared .git is on another drive inside the export is refused (safe side), kept

#### Iteration 21
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [NIT] FAR_RESOLVED is case-insensitive, so a local /network folder is refused (safe side), kept
- [NIT] the page line does not repeat the zip's note about a branch GitHub took in as one combined change, kept
- [NIT] the Windows git environment in defaultRun is unmeasured (see #8), kept
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | initial-validation | BRANCH | runnable-not-directory lint | FIXED | fa6e268031 |
| 2 | 1 | CONVENTION | .claude/plans | BRANCH | no plan file | FIXED | 03011c895a |
| 3 | 2 | WARNING | repohistory.js:93 | BRANCH | --git-dir skips safe.directory | FIXED | 46e62dbe59 |
| 4 | 2 | WARNING | repohistory.js:339 | SELF | other-account wording | FIXED | 46e62dbe59 |
| 5 | 2 | WARNING | server.js:9583 | BRANCH | two walks at once | FIXED | 46e62dbe59 |
| 6 | 3 | WARNING | server.js:9639 | SELF | look waits for git | FIXED | f46ff37c61 |
| 7 | 3 | WARNING | dataexport.js:350 | BRANCH | failed download keeps checking | FIXED | f46ff37c61 |
| 8 | 3 | WARNING | repohistory.js:85 | BRANCH | Windows unmeasured | DEFERRED | stated; fails as could not be checked |
| 9 | 4 | WARNING | repohistory.js:226 | SELF | ownership of dir/common | FIXED | 9142826c29 |
| 10 | 4 | NIT | repohistory.js:376 | BRANCH | no-remote cut | FIXED | 9142826c29 |
| 11 | 5 | WARNING | repohistory.js:276 | BRANCH | one walk spends the budget | FIXED | 3c6a17c289 |
| 12 | 5 | WARNING | repohistory.js:260 | SELF | promisor pattern too broad | FIXED | 3c6a17c289 |
| 13 | 6 | BLOCKER | repohistory.js:283 | BRANCH | unlistable folder passed | FIXED | a89f768ffe |
| 14 | 6 | WARNING | repohistory.js:422 | SELF | fair share; re-walks | FIXED | a89f768ffe |
| 15 | 6 | WARNING | repohistory.js:101 | BRANCH | judged vs run git | FIXED | a89f768ffe |
| 16 | 6 | WARNING | repohistory.js:227 | SELF | Windows ownership unstated | FIXED | a89f768ffe |
| 17 | 7 | WARNING | repohistory.js:476 | BRANCH | branch names in summary | FIXED | 88770578a1 |
| 18 | 7 | WARNING | dataexport.js:282 | BRANCH | no abort hook on summary | DEFERRED | 4 s bound, shared |
| 19 | 7 | CONVENTION | plan | BRANCH | plan not read | DEFERRED | plan exists |
| 20 | 8 | WARNING | dataexport-10088.test.js:428 | BRANCH | fixed sleep | FIXED | 5338dfb8a6 |
| 21 | 8 | NIT | repohistory.js:280 | BRANCH | shadowed name | FIXED | 5338dfb8a6 |
| 22 | 9 | WARNING | repohistory.js:25 | BRANCH | check vs read race | DEFERRED | by design, stated |
| 23 | 9 | NIT | repohistory.js:331 | BRANCH | relative PATH entry | FIXED | fba4f86bfe |
| 24 | 10 | WARNING | dataexport.js:283 | BRANCH | check on every visit | DEFERRED | plan's 4 s bound |
| 25 | 10 | NIT | repohistory.js:384 | SELF | dead branch | FIXED | 16f43453c1 |
| 26 | 10 | NIT | mobile-shots.js:2903 | SELF | stub shape | FIXED | 16f43453c1 |
| 27 | 10 | NIT | repohistory-10157.test.js:33 | SELF | pushedTo env | FIXED | 16f43453c1 |
| 28 | 11 | WARNING | repohistory.js:264 | SELF | filter/promisor pack | FIXED | b956ecb6bf |
| 29 | 11 | WARNING | repohistory.js:94 | BRANCH | four commands unpinned | FIXED | b956ecb6bf |
| 30 | 12 | WARNING | repohistory.js:305 | SELF | refusal said per worktree | FIXED | cbeed9327a |
| 31 | 12 | WARNING | repohistory.js:106 | BRANCH | timeout said as unreadable | FIXED | cbeed9327a |
| 32 | 13 | WARNING | repohistory.js:324 | SELF | bare git on Linux/Windows | FIXED | 434357c082 |
| 33 | 14 | BLOCKER | repohistory.js:197 | BRANCH | reftable tables.list | FIXED | f2242d70aa |
| 34 | 14 | WARNING | repohistory.js:13 | BRANCH | files git reads as paths | FIXED | f2242d70aa |
| 35 | 15 | WARNING | repohistory.js:348 | BRANCH | board PATH trusted | DEFERRED | plan Decisions |
| 36 | 15 | WARNING | repohistory-10157.test.js | BRANCH | tests need git | DEFERRED | repo convention |
| 37 | 16 | WARNING | server.js:9651 | SELF | look joins queued walk | FIXED | 0bb43e3ce0 |
| 38 | 18 | WARNING | web/index.html:54219 | SELF | could-not-check said when some were checked | FIXED | 339eca35d8 |
| 39 | 18 | NIT | server.export-10088.test.js:143 | SELF | cl-16 test timing | FIXED | 339eca35d8 |
| 40 | 20 | WARNING | engine/repohistory-10157.test.js | BRANCH | Windows CI: four tests assumed Mac behaviour | FIXED | d38b6c676a |
| 41 | 20 | BLOCKER | engine/repohistory.js:166 | BRANCH | ".." after a link: Windows git opens another folder | FIXED | 154f775d50 |
| 42 | 20 | WARNING | engine/repohistory-10157.test.js:386 | SELF | review 8 skipped whole on Windows | FIXED | 154f775d50 |
| 43 | 20 | WARNING | engine/repohistory.js:159 | BRANCH | comment "as git does" false on Windows | FIXED | 154f775d50 |

### Outstanding questions
None.

### NITs (non-blocking, kept)
- [NIT] detached-HEAD and stash commits are not counted (stated in the header) (iterations 3, 5, 8, 13)
- [NIT] noneChecked matches wording produced in dataexport.historyOf (iteration 5)
- [NIT] the zip's 20 s check can name more than the page's 4 s one (iteration 6)
- [NIT] case-sensitive path comparison over-refuses on case-insensitive disks; fails closed (iterations 10, 12)
- [NIT] a common folder on another volume inside the export is refused as another drive; fails closed (iteration 14)
- [NIT] repos.why and branchCount reach the page, which reads neither (iteration 16)
- [NIT] for-each-ref output over 1 MB reads as could not be checked (iteration 16)
- [NIT] synchronous lstat/read in unsafeToOpen on a slow mount inside the export (iteration 17)
- [NIT] refusal reasons in LEFT-OUT.txt keep some technical words; long branch lines in the zip; the zip's own check can differ from the page's (iteration 18)
- [NIT] a folder whose remote is a local folder is not reported (plan Decisions); inline require (iteration 19)
- [NIT] optional (design): a wrapped folder line on the iPhone has no hanging indent

### Strengths (across all iterations)
- git runs with GIT_* stripped, no system or personal config, a transport name no transport has, no lazy fetch, a fixed working folder and the exact binary that was judged (iterations 5 to 17)
- unsafeToOpen refuses rather than parses: links, other drives, includes, alternates, partial clones, reftable, other accounts, network paths (iterations 6, 14, 16)
- an incomplete check is always said, never shown as an empty all-clear, on the page and in LEFT-OUT.txt (iterations 7 to 17)
- tests use real git with controls aimed at each arm; every fix in the loop was shown to fail with the fix removed
