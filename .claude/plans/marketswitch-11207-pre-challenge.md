---
pre_challenge: true
method: challenge-loop
branch: marketswitch-11207
diff_hash: 9ee3d2bfaabea88d791f7f7943b534280af713f66b8229b951767e7a32d1a103
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T05:49:56Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7 blind reviews (4 before a rebase onto main on 12-16, 3 after it)
**Converged:** Yes
**Total findings:** 1 from validation (1 BLOCKER), and from the reviews 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 24 NITs
**Fixed:** the validation BLOCKER, both WARNINGs and 6 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

The full validation was run after the reviews, not before the first one (the queue rule on this Mac). The static gates and the affected tests ran first.

The shas named in iterations 1 to 4 are from before the rebase. Same commits after it: c3b818d001 is b71748646c, 04df781e4c is 17d7bd7005, cb11913888 is 46966ebb4d, 4675a3ab68 is 9b7228fd8b.


**Rebased 2026-12-20 onto main efa3c2e560** (160 commits on), every commit unchanged (git range-diff: only one hunk header in docs/browser-checks/README.md moved). Validation on d13ba497b0: 5,856 tests, 5,842 pass, 0 fail. Earlier validation runs were on the older base.

**Rebased again 2026-12-20 19:05 onto #11117's head 49c2cbe894**, the switch's three commits unchanged (git range-diff). The only file that differs from the validated tree is #11117's own proof (.claude/plans/marketon-11111-pre-challenge.md, a document no test reads), so the validation above stands and this hash is the new tree's.

**Rebased 2026-12-20 23:48 onto main 62e954f0dc**, which carries #11117 (merged 20:16): #11117's commits drop out, and this branch's four commits are unchanged (git range-diff). Validation on it: 5,075 tests, 5,069 pass, 0 fail. The hash above is taken as the PR hook takes it, leaving this file out by the PR branch's name, on the committed head.

### Per-Iteration Breakdown

#### Iteration 1 (c3b818d001)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] engine/marketplaceswitch.js:5 - the header named only the terminal command as the writer --> FIXED (04df781e4c)
- [NIT] web/index.html:42805 - a refused save that a read overtook said nothing --> FIXED (04df781e4c), with a test
- [NIT] web/index.html:42806 - the page's own sentence is shown, not the board's reason; kept: the board's reasons are written for a caller, not a person
- [NIT] render-marketplace-10403.js - conflicts with PR #11117 in this file and the README; whichever lands second rebases

#### Iteration 2 (04df781e4c, whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (1 a repeat)
**Self-generated:** 0 of the above
- [NIT] web.marketplace-switch-11207.test.js:84 - only off to on was pressed --> FIXED (cb11913888)
- [NIT] web/index.html:42783 - "It stays as it was" is vague while no switch is drawn; kept: the Undo switch's words

#### Validation of 04df781e4c
- [BLOCKER] final-validation: test-support.tmpscope-first-9104.test.js refused the new test file, which did not load tmpscope first --> FIXED (cb11913888)

#### Iteration 3 (cb11913888, whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs (1 a repeat)
**Self-generated:** not classified: NITs do not enter the ledger
**Converged**: no new actionable findings.
- [NIT] web/index.html:22465 - with the switch off, single ready-made agents (modules) are not offered either, and the words do not say so --> FIXED (4675a3ab68), on Splinter's word
- [NIT] web/index.html:42805 - the overtaken-save branch is not reachable from today's callers; kept as defence
- [NIT] web/index.html:42806 - a 200 whose body cannot be parsed reads as unread although the save landed
- [NIT] web.switch-markup.test.js:46 - mkt-toggle is not in the shared list; the new test file pins the same markup

#### Validation of cb11913888
4,976 tests, 4,970 pass, 0 fail, 6 skipped.

#### Iteration 4 (4675a3ab68, whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (2 repeats)
**Self-generated:** not classified: NITs do not enter the ledger
**Converged**: no new actionable findings.
- [NIT] web/index.html:22464 - the Team step shows its org chart choice only once the roles have loaded, so the sentence is not true in that moment or if they fail; kept

#### Validation of 4675a3ab68
4,976 tests, 4,970 pass, 0 fail, 6 skipped.

#### Rebase onto main (cc6e3759e5)
One conflict, a comment list in render-marketplace-10403.js; both lines kept.

#### Iteration 5 (cc6e3759e5, whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs (1 a repeat)
**Self-generated:** 1 of the above
- [WARNING] web/index.html:22471 - "ready-made single agents are not offered" is untrue of the built-in ready-made jobs, which stay --> FIXED (732522f287): they are named as the marketplace's
- [NIT] web/index.html:22471 - the sentence carried no condition of its own --> FIXED (732522f287)
- [NIT] web.marketplace-switch-11207.test.js:37 - no test let a request get no answer --> FIXED (732522f287)
- [NIT] web/index.html:42816 - a save that landed but whose answer was lost reads as not saved; kept: the Undo switch does the same

#### Iteration 6 (732522f287, whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs (1 a repeat)
**Self-generated:** 0 of the above
- [WARNING] web/index.html:42810 - a save that answers 200 with a body the page cannot read hid the switch and said nothing changed --> FIXED (6c9ab5f6e9): the page asks the board again, with a test
- [NIT] render-marketplace-10403.js:943 - the damaged saved choice is covered by the unit test only

#### Iteration 7 (6c9ab5f6e9, whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (1 a repeat)
**Self-generated:** not classified: NITs do not enter the ledger
**Converged**: no new actionable findings.
- [NIT] web.marketplace-switch-11207.test.js:92 - no test for a save that landed and whose answer was lost
- [NIT] .claude/plans/marketswitch-11207.md:20 - the plan's test list omits two of the cases

#### Final validation (6c9ab5f6e9)
4,978 tests, 4,972 pass, 0 fail, 6 skipped. render-marketplace-10403.js on the same commit: 467 checks, 0 failed.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | after 2 | BLOCKER | web.marketplace-switch-11207.test.js:1 | BRANCH | does not load tmpscope first | FIXED | cb11913888 |
| 2 | 5 | WARNING | web/index.html:22471 | SELF | the off sentence is untrue of the built-in jobs | FIXED | 732522f287 |
| 3 | 6 | WARNING | web/index.html:42810 | BRANCH | an unreadable answer to a save hides the switch | FIXED | 6c9ab5f6e9 |

### Strengths (across all iterations)
- No new route, file or default; the route already refuses an agent's token
- The words are true in both positions and name no default
- An unread setting draws no switch; a damaged saved choice draws a true Off with a repair that works
