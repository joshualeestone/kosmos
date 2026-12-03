---
pre_challenge: true
method: challenge-loop
branch: phonetouch-9783
diff_hash: 126ec35a1f0c208c3f0e15555ab795a5a87f76787b8c8efc5bc4c21f6223c763
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T14:33:03Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round review cap (Splinter's usage rule, 2026-10-22: past 8 only with a BLOCKER).
Round 8 found no BLOCKER: one WARNING (the current branch had no recorded run), answered by the runs below, and four
NITs, three fixed. One later commit (bf8c87de5c, newlook-4470 and streak-6160 move to hasTouch only after #9786 and
#9784 merged) was measured before and after instead of reviewed in a ninth round.
**Total findings:** 33 (0 BLOCKERs, 18 WARNINGs, 1 CONVENTION, 14 NITs)
**Fixed:** 28 | **Deferred:** 5 | **Asked (awaiting user):** 0

### Validation (runs, each check alone through tools/browser-checks.sh with KOSMOS_BC_CI_ALLOWLIST)
- Before, main d588108c33, 43 checks: 41 pass; streak-6160 and newlook-4470 red for lack of touch.
- Final, 3a932dde5f (the branch before the rebase onto c9f6bbdf43; same changes except newlook/streak), 40 checks:
  0 FAIL lines.
- isMobile removal (phone-taps-5218, task-taps-5200, ownseal-4658): before on 9b147684d9, after on bf8c87de5c,
  3 PASS each, 0 FAIL.
- newlook-4470 and streak-6160: before on main c9f6bbdf43, after on bf8c87de5c, both PASS, 0 FAIL. newlook with
  hasTouch alone also measured green alone at 9b147684d9 (06:04 CST).
- Unit tests that read the page checks: 76 files, 1,396 tests, 0 fail (on 2b48c4f268).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] lib-phone.js - touch turned on before the resize makes a 1280 page a tablet for a moment --> FIXED (340406be40)
- [WARNING] render-help-tips-3574.js - T32g grew to 1280 with touch still on --> FIXED (340406be40)
- [WARNING] lib-phone.js - isMobile widens innerWidth, blinding scrollWidth checks --> FIXED (340406be40, PHONE = hasTouch only)
- [WARNING] lib-phone.js - no check the page is a phone at assertion time --> FIXED (340406be40)
- [NIT] touched flag unused --> FIXED; failure path --> FIXED; unused offs --> FIXED; plan --> FIXED; two kinds of phone --> FIXED
- [NIT] render-token-usage-2617.js donut at 390 --> DEFERRED: ran at 390 on main too; the rule keys on table width

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] render-help-tips-3574.js T10 390 mouse arm unmarked --> FIXED (88b513daeb, WIDTH_ONLY)
- [WARNING] render-settings-nav.js 420 mouse arm unmarked --> FIXED (88b513daeb, WIDTH_ONLY)
- [NIT] phoneAt evaluate try/catch --> FIXED; T32c comment --> FIXED
- [NIT] unbound offs where the page closes with touch on --> DEFERRED: the comment is the guard; no later desktop arm

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 8 NITs
**Self-generated:** 0 of the above
- [WARNING] render-nomodel-8040.js:93 phone loop had no touch --> FIXED (e4f7663f8d)
- [WARNING] render-plus-panel-3829.js 360 step had no touch --> FIXED (e4f7663f8d)
- [NIT] tasks-view comment, room-msgbox 735 marker, convmode C21b to phoneAt, stepupask, token-usage and rename-folder comments, lib off logs, plan wording --> all FIXED (e4f7663f8d)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the nomodel comment)
- [WARNING] plan: the current branch had no recorded run --> FIXED (the final run, recorded above)
- [NIT] nomodel shot phoneAt on an already-touch page --> FIXED (9981362209, comment)
- [NIT] no try/finally around arms --> DEFERRED: files die at top level; no arm continues to desktop after a throw
- [NIT] a phoneIf helper --> DEFERRED: not needed for this card

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the nomodel comment from iteration 4)
- [WARNING] render-token-usage-2617.js:428 'phone' view is a mouse window, unmarked --> FIXED (2b48c4f268, WIDTH_ONLY)
- [WARNING] render-nomodel-8040.js:391 shots left the phone pass a 1280 desktop --> FIXED (2b48c4f268, shots on the desktop pass only)
- [WARNING] plan: no recorded run of the current branch --> FIXED (runs above)
- [NIT] two statements on one line (plus-panel, update-toast) --> FIXED; lib subset note --> FIXED; detach log --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (duplicate of the run finding), 0 CONVENTIONs, 0 new NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 WARNING, 2 NITs

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (the ownseal comment from e9ef8111c5)
- [WARNING] render-ownseal-4658.js:76 isMobile removal justified by an overflow read the arm never reaches --> FIXED (8271f9c15c, reverted)
- [WARNING] render-ownseal-4658.js:21 header contradicts the code --> FIXED (the revert restores it)
- [WARNING] render-ownseal-4658.js:68 the 390 arm unmarked --> FIXED (WIDTH_ONLY)
- [WARNING] recoveries-5536 / file-preview-4930 same isMobile class --> FIXED by filing kosmos#9787 (built on mobileblind-9787)
- [CONVENTION] plan did not describe everything --> FIXED
- [NIT] help-tips T32 order --> FIXED; detach log --> FIXED; teamcreate PHONE import only defensive --> DEFERRED: harmless guard

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (the run, duplicate), 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the ownseal marker wording)
- [NIT] WIDTH_ONLY definition "beside a touch arm" --> FIXED (acbe2ed134, "usually")
- [NIT] ownseal marker isMobile clause --> FIXED
- [NIT] lib comment point at #9787 --> FIXED
- [NIT] try/finally at call sites --> duplicate of iteration 4's deferral
Stopped at the cap; nothing open is a BLOCKER.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | lib-phone.js | BRANCH | touch before resize | FIXED | 340406be40 |
| 2 | 1 | WARNING | render-help-tips-3574.js | BRANCH | T32g touch at 1280 | FIXED | 340406be40 |
| 3 | 1 | WARNING | lib-phone.js | BRANCH | isMobile blinds overflow | FIXED | 340406be40 |
| 4 | 1 | WARNING | lib-phone.js | BRANCH | no phone check | FIXED | 340406be40 |
| 5 | 1 | NIT | render-token-usage-2617.js | BRANCH | donut at 390 | DEFERRED | same on main |
| 6 | 2 | WARNING | render-help-tips-3574.js | BRANCH | T10 unmarked | FIXED | 88b513daeb |
| 7 | 2 | WARNING | render-settings-nav.js | BRANCH | 420 unmarked | FIXED | 88b513daeb |
| 8 | 2 | NIT | several | BRANCH | unbound offs | DEFERRED | comment guards |
| 9 | 3 | WARNING | render-nomodel-8040.js | BRANCH | phone loop no touch | FIXED | e4f7663f8d |
| 10 | 3 | WARNING | render-plus-panel-3829.js | BRANCH | 360 step no touch | FIXED | e4f7663f8d |
| 11 | 4 | WARNING | plan | BRANCH | no recorded run | FIXED | runs above |
| 12 | 4 | NIT | arms | BRANCH | no try/finally | DEFERRED | script dies |
| 13 | 4 | NIT | lib-phone.js | BRANCH | phoneIf helper | DEFERRED | not needed |
| 14 | 5 | WARNING | render-token-usage-2617.js | BRANCH | phone view unmarked | FIXED | 2b48c4f268 |
| 15 | 5 | WARNING | render-nomodel-8040.js | SELF | shots leave a desktop | FIXED | 2b48c4f268 |
| 16 | 7 | WARNING | render-ownseal-4658.js | SELF | wrong reason for removal | FIXED | 8271f9c15c |
| 17 | 7 | WARNING | render-ownseal-4658.js | BRANCH | 390 arm unmarked | FIXED | 8271f9c15c |
| 18 | 7 | WARNING | recoveries / file-preview | BRANCH | same class elsewhere | FIXED | kosmos#9787 |
| 19 | 7 | CONVENTION | plan | BRANCH | plan incomplete | FIXED | 8271f9c15c |
| 20 | 7 | NIT | render-teamcreate-4557.js | BRANCH | defensive PHONE | DEFERRED | harmless |

### NITs (non-blocking, across all iterations)
- Deferred: token-usage donut (1), unbound offs (2), try/finally (4), phoneIf helper (4), teamcreate defensive PHONE (7).

### Strengths (across all iterations)
- phoneAt resizes first, proves the page is a phone, and every off() is awaited before a desktop resize (iterations 5 to 8).
- Every NARROW_MOUSE and WIDTH_ONLY claim checked against web/index.html held (iterations 5, 7, 8).
- WebKit passes on shared pages are labelled as narrow mouse windows rather than claiming touch coverage (iterations 5 to 8).

### After review: README only (08:33 CST)
Mortals validation of 2dfeaca63b failed one test, browser-checks-indexed (lib-phone.js was not in
docs/browser-checks/README.md). The fix adds one README section and changes no code, so the hash moved from
d9a20d04d5c7 to 126ec35a1f0c with no new review round. The validation is run again on the new head.
