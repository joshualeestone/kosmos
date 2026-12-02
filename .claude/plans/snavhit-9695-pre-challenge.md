---
pre_challenge: true
method: challenge-loop
branch: snavhit-9695
diff_hash: 1cc81418e89835bafc8bd35239b48190d64956fa73aa86ec486a63748b57c022
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T16:01:18Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 11 (4 on step 1, the diagnostics; 7 on step 2, the boot-cover wait)
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 10 WARNINGs, 1 CONVENTION, and NITs (per iteration below)
**Fixed:** 10 WARNINGs, 1 CONVENTION, and most NITs | **Deferred:** 0 actionable | **Asked (awaiting user):** 0

Order note: step 1 converged at a80c3929be. Step 2 (the boot-cover wait, b527e0476b, which Baron and Splinter
asked for once the hosted red named div#boot-cover) reopened the loop as iterations 5 to 11. Validation and the
browser check ran through the machine queue on the final head 0327d031c6: pre-pr 520 tests, 0 fail; validation-log PASSED (hash 5cc46220f5eb); subdir audit rc 0; browser check
(KOSMOS_BC_CI_ALLOWLIST=render-snav-head-4979) 158 PASS, 0 FAIL, 42 COVER lines, none SLOW.
Rebased onto main afterwards (77 commits), at Splinter's ask, for a fresh merge ref after an unrelated CI red
(engine/heavyjobs-9217.test.js). The added and removed lines are identical in all three files (compared per
file); the diff hash moved only because main added a README row beside this branch's row, which changes the
diff's context. Validation (hash 5cc46220f5eb) ran before the rebase; CI on the rebased head is the check of it
against current main.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [NIT] docs/browser-checks/render-snav-head-4979.js:323 - `el.id` can be a named form control, not a string --> FIXED (db6a829058), guarded with typeof
- [NIT] docs/browser-checks/render-snav-head-4979.js:320 - comment said a null hit means outside the viewport; null also means nothing hit-testable --> FIXED (db6a829058), claim removed from the comment
- [NIT] .claude/plans/snavhit-9695.md - "byte for byte" overstated --> FIXED (db6a829058), reworded

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-snav-head-4979.js:319 - the top element alone cannot separate an overlay from an offset point --> FIXED (fb9d92f629): pillInStack and stackTop from elementsFromPoint, and vv (visual viewport); the reading guide went into the plan, not a comment
- [NIT] docs/browser-checks/render-snav-head-4979.js:322 - a third element formatter in the file; the two older ones lack the new guards --> not acted on: aligning them touches two other arms for text-only differences
- [NIT] docs/browser-checks/render-snav-head-4979.js:323 - four-name chain may cut off the covering component --> FIXED (fb9d92f629): stops at the first ancestor with an id, six names at most

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (the cited plan line predates the loop commits that made it stale)
- [WARNING] .claude/plans/snavhit-9695.md:13 - plan still said "up to three parents" after the chain changed --> FIXED (a80c3929be)
- [NIT] docs/browser-checks/render-snav-head-4979.js:326 - confirms the null-hit path is safe (no change asked)
- [NIT] .claude/plans/snavhit-9695.md:30 - give each array's order --> FIXED (a80c3929be)
- [NIT] docs/browser-checks/README.md:764 - row could mention the diagnostic --> not acted on: the row lists no result fields

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] commit b8cfe6e4e9 message says "up to three parents" --> not acted on (a code change would reopen the loop); stated in the PR body
- [NIT] .claude/plans/snavhit-9695.md:34 - chk prints the fields on green runs too, a baseline for a red --> not acted on; stated in the PR body
- [NIT] docs/browser-checks/render-snav-head-4979.js:330 - scrollX not recorded --> not acted on: vv covers the visual offset and a 375px page should not scroll sideways
**Converged** (step 1, head a80c3929be) - no new actionable findings.

#### Iteration 5
**Reviewer model:** sonnet
- [WARNING] docs/browser-checks/render-snav-head-4979.js:383 - the consolidated arm's load did not wait for the cover --> FIXED (dc73c6f1cd); revealBoot waits on /api/first-run only, not the held /api/projects route
- [WARNING] .claude/plans/snavhit-9695.md - plan still described step 1 only --> FIXED (dc73c6f1cd): step 2 recorded
- [NIT] the logged time was a detection time --> FIXED (dc73c6f1cd): taken from the page's own poll
- [NIT] a stuck cover leaves later checks red too --> not acted on: the named red comes first
- [NIT] the first-run overlay is outside the wait --> not acted on: already outside this arm

#### Iteration 6
**Reviewer model:** opus
- [WARNING] docs/browser-checks/render-snav-head-4979.js:74 - the time could be the poll start, not the clear --> FIXED (b2c4336cd3): both times logged, "already gone" when equal
- [NIT] every error worded "never cleared" --> FIXED (b2c4336cd3): only a TimeoutError
- [NIT] secondary reds under a stuck cover --> FIXED (b2c4336cd3): stated in the comment
- [CONVENTION] docs/browser-checks/README.md:764 - row did not describe the wait --> FIXED (b2c4336cd3)

#### Iteration 7
**Reviewer model:** sonnet
- [WARNING] docs/browser-checks/render-snav-head-4979.js:76 - a slow cover passes silently --> FIXED (9ff802b4fb): marked SLOW on its COVER line, trade-off stated in the plan and README
- [NIT] two now() calls could straddle a millisecond --> FIXED (9ff802b4fb)
- [NIT] stale diagnostic comment --> FIXED (9ff802b4fb)
- [NIT] README row could list the diagnostic fields --> not acted on: the row lists no result fields

#### Iteration 8
**Reviewer model:** opus
- [WARNING] docs/browser-checks/render-snav-head-4979.js:139 - the label did not name the arm --> FIXED (c011a7df3a): each wait names its arm
- [WARNING] docs/browser-checks/render-snav-head-4979.js:103 - SLOW measured from navigation, the fallback from script run --> FIXED (c011a7df3a): reworded, domInteractive logged
- [NIT] no line when times cannot be read --> FIXED (c011a7df3a)
- [NIT] file header did not name the wait --> FIXED (c011a7df3a)
- [NIT] no shared cover helper across checks --> not acted on: a follow-up, not this card

#### Iteration 9
**Reviewer model:** sonnet
- [WARNING] docs/browser-checks/render-snav-head-4979.js - a late poll could be marked SLOW --> FIXED (4871ec5a25): SLOW only on a measured clear
- [NIT] README said 3s, code 3.5s --> FIXED (4871ec5a25)
- [NIT] NaN times --> FIXED (4871ec5a25): Number.isFinite guard

#### Iteration 10
**Reviewer model:** opus
- [WARNING] docs/browser-checks/render-snav-head-4979.js:108 - "not a slow clear" overclaimed for a late poll --> FIXED (0327d031c6): "cannot say whether the clear was slow"
- [NIT] domInteractive -1 printed as a time --> FIXED (0327d031c6): "unknown"
- [NIT] equality on rounded values --> FIXED (0327d031c6): raw values
- [NIT] "also fail" overstated --> FIXED (0327d031c6): "may also fail"
- [NIT] two cover labels differed from their checks' labels --> FIXED (0327d031c6)

#### Iteration 11
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
- [NIT] SLOW lines need a reader --> not acted on: stated in the plan
- [NIT] #firstrun is not waited for --> not acted on: not shown in the sandbox; the diagnostics would name it
- [NIT] the consolidated arm's held route cannot deadlock the wait --> no change asked
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | render-snav-head-4979.js | BRANCH | top element cannot tell overlay from offset | FIXED | fb9d92f629 |
| 2 | 3 | WARNING | snavhit-9695.md | BRANCH | plan's hit-chain description stale | FIXED | a80c3929be |
| 3 | 5 | WARNING | render-snav-head-4979.js | BRANCH | consolidated load unwaited | FIXED | dc73c6f1cd |
| 4 | 5 | WARNING | snavhit-9695.md | BRANCH | plan lacked step 2 | FIXED | dc73c6f1cd |
| 5 | 6 | WARNING | render-snav-head-4979.js | BRANCH | poll start read as clear time | FIXED | b2c4336cd3 |
| 6 | 7 | WARNING | render-snav-head-4979.js | BRANCH | slow cover silent | FIXED | 9ff802b4fb |
| 7 | 8 | WARNING | render-snav-head-4979.js | BRANCH | labels did not name arms | FIXED | c011a7df3a |
| 8 | 8 | WARNING | render-snav-head-4979.js | BRANCH | SLOW wording vs fallback | FIXED | c011a7df3a |
| 9 | 9 | WARNING | render-snav-head-4979.js | BRANCH | late poll marked SLOW | FIXED | 4871ec5a25 |
| 10 | 10 | WARNING | render-snav-head-4979.js | BRANCH | late-poll wording overclaimed | FIXED | 0327d031c6 |

### Strengths (across all iterations)
- The wait uses the condition revealBoot sets, covers all eight page loads, and a cover that never clears is its own named red
- The pass conditions are unchanged; the diagnostic fields are added only
- Every COVER line names its arm and says only what its two times can show
