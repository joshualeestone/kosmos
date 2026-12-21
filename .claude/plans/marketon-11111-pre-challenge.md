---
pre_challenge: true
method: challenge-loop
branch: marketon-11111
diff_hash: f197e824375945d2e1d40ce34ed7d2fd6e63b42c3cab74228d831e121cd677f1
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T01:34:37Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

### After the rebase on main (2026-12-15): iterations 10 and 11

The branch was squashed onto its merge-base and rebased on main, which had meanwhile taken #11166, #11113 and #11131 in the same files. Four files conflicted and were resolved:
- web/index.html: one comment, which now keeps main's #11113 reads and this branch's default;
- render-marketplace-10403.js: main's checks and this branch's slow-first-answer arm, both kept;
- the README row for that check: both sides' additions;
- the Windows parity test: main's side, since #11131 gave Windows the verb.

Those lines were reviewed whole-branch, twice.

#### Iteration 10
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
- [WARNING] tools/windows/kosmos-cli.js:293 (measured) - the Windows usage and help did not say "the default" as the Mac's now do, and nothing compared them --> FIXED (0345987913): both strings, and the 11131 test compares the usage line with the Mac's KOSMOS_MKT_USAGE word for word (a mutant reverting the Windows line fails 1)
- [WARNING] .claude/plans/marketon-11111.md (measured) - three claims made untrue by main's #11113 and #11131 --> FIXED (0345987913)
- [NIT] fixed: the check's header; the fresh-page arm's page errors and block; two arms that passed with no write now start from off; the backup comment's reason. Noted: the page-only orgchart stubs leave the sandbox board listing workflow teams, which neither check reads (in the plan).

#### Iteration 11 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 2 CONVENTIONs (no change needed: the plan's merge gate, Josh's yes, stands; the What's New line goes in 0.8.62's notes, as the plan says), 4 NITs
**Converged.**

### Measured after the rebase
- render-marketplace-10403: 399 checks, 0 failures, Chromium and WebKit, both sides' arms present.
- The affected unit files pass: 11131, verbs parity, marketplace-setting, marketplaceswitch, backupboard, the catalogue files, teamseed.
- Not run here: orgchart-file-4559 and orgchart-import-1280, which need the shared board browser-checks.sh starts. CI's browser-checks job selects them.
- Validation passed at diff hash afad6d6d1d92.

### Before the rebase

**Iterations:** 9
**Converged:** Yes, at iteration 9 (no new BLOCKER, WARNING or CONVENTION; two NITs)
**Total findings:** 2 BLOCKERs, 18 WARNINGs, 0 CONVENTIONs, plus NITs listed below, plus 1 validation failure
**Fixed:** 15 | **Deferred:** 7 (each a recorded decision, a duplicate of one, or moved to a follow-up card) | **Asked (awaiting user):** 0

Past the 8-round cap: round 8 left no BLOCKER and its new WARNINGs went to follow-up card #11116, as Splinter's rule says. The final validation then went red on the round 7 fix (a #6206 test), which is a BLOCKER, so the fix got a round of its own (9), over the whole branch.

The merge gate is not part of the review: Splinter (16:22) ruled that #11111 merges only after Josh has seen it on and says yes, and after the 0.8.61 cut. The plan records it.


**Rebased 2026-12-20 onto main efa3c2e560** (160 commits on), every commit unchanged (git range-diff: only one hunk header in docs/browser-checks/README.md moved). Validation on 8bbf14cd28: 5,845 tests, 5,831 pass, 0 fail. Earlier validation runs were on the older base.

**Re-stamped 19:36:** the hash above is now taken as the PR's hook takes it, leaving out this file by the PR branch's name (marketon-11111). The earlier stamp was taken in a worktree on another branch name, so it counted this file; the code is unchanged.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 2 BLOCKERs, 3 WARNINGs
- [BLOCKER] engine/marketplaceswitch.test.js: still pinned "no file reads OFF" --> FIXED (a776f8fad0)
- [BLOCKER] engine/catalogue.workflowteams-10403.test.js: the OFF test relied on no file --> FIXED (a776f8fad0, switchTo(false); the ON test also checks no file)
- [WARNING] engine/catalogue.js marketplaceOn(): default ON also lists workflow teams and modules in the plain Team step --> DEFERRED: intended (the same as `kosmos marketplace on`); written in plan item 6 and told to Splinter for Josh's yes
- [WARNING] web/index.html MARKET_SEEN started false, so a first answer of on marked the list stale for nothing --> FIXED (a776f8fad0, starts true)
- [WARNING] install/kosmos usage line still described the old default --> FIXED (a776f8fad0)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
- [WARNING] docs/browser-checks/render-teamcreate-4557.js: a page-only stub left the board listing workflow teams --> FIXED (884af310aa, saves the switch off in the sandbox data root)
- [WARNING] MARKET_SEEN's new starting value had no test --> FIXED (884af310aa, new fresh-page arm in render-marketplace-10403.js; the old value fails it in chromium and webkit)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 2 NITs
- [WARNING] render-orgchart-file-4559 and render-orgchart-import-1280 passed under the new default only because ?tab=create never reads the setting --> FIXED (f73779d73c, the setting answered off) and filed #11113 for the path itself

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING
- [WARNING] install/kosmos help line still described the old default --> FIXED (8ae20dc814)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 NIT
- [WARNING] tools.windows-kosmos-cli-verbs-parity.test.js reason text: a Windows board cannot turn it off --> FIXED (86bed4022b, the reason says so) and recorded on #11111
- [WARNING] engine/backupboard.js: a restored board starts at the default, now on --> FIXED (86bed4022b, the comment says so) and recorded on #11111

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 NIT
- [WARNING] the orgchart checks' comment claimed the shared board lists no workflow team, unverified --> FIXED (575dfaf144, claim removed)
- Repeats of recorded decisions (merge gate, unreadable file reads off, Windows limit): DEFERRED as before

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs (and 1 repeat)
- [WARNING] docs/browser-checks/mobile-shots.js create-team and nl-create-team would open the marketplace under the new default --> FIXED (5213f51288, the setting answered off; shot and seen)
- Repeat of iteration 1's catalogue reach: DEFERRED as before

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs (and 2 repeats), 4 NITs
- [WARNING] mobile-shots' two Team-step shots answer off at the page only, while their board reads on --> DEFERRED to #11116 (8-round rule; nothing shows it today, that board lists no ready-made teams)
- [WARNING] the orgchart checks' stub is the same page-only shape --> DEFERRED to #11116
- Repeats (unreadable file reads off; the page reads off until the answer, #11113): DEFERRED as before

#### Final validation (6j), then iteration 9
- [BLOCKER] final-validation: tools.mobile-shots-serviceworker-6206.test.js, the two shots that now stub a route left the service worker on --> FIXED (d7555539ce, noServiceWorker: true); rerun 4,964 tests, 4,958 pass, 0 fail
**Iteration 9 reviewer model:** opus, whole branch
**New findings:** 0 BLOCKERs, 0 WARNINGs, 2 NITs --> converged

### NITs (not fixed)
- The orgchart checks' setting stub never runs until ?tab=create reads the setting (#11113)
- Josh's yes must cover the Windows board too (no off switch there; recorded on #11111)
- README row wording, test anchor `reads === 1`, comment wrap: fixed where cheap, the rest left

### STRENGTHs
- The default changes at the one source of truth; the server, catalogue, CLI and page all read it there
- An unreadable or malformed file still reads off, so a saved off is never silently turned on
- The fresh-page arm can fail on the defect it guards, in both engines

### Measured
- Unit tests around the switch: marketplaceswitch 6/6, catalogue.workflowteams 5/5, server.marketplace-setting 2/2, windows parity 12/12, backupboard 33/33
- Browser checks at the final head: render-orgchart-file-4559 and render-orgchart-import-1280 PASS (runner allowlist); marketplace-10403, teamcreate-4557, newagent-paths-4556 PASS after iteration 2
- mobile-shots create-team and nl-create-team: 2 shots, 0 errors; the plain Team step shown
