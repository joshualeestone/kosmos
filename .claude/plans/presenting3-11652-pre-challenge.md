---
pre_challenge: true
method: challenge-loop
branch: presenting3-11652
diff_hash: cdc388fe67a823a1a084f23e137cf17bdc06c5d519934079b0e9007a6d7fd4e8
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T22:32:55Z
iterations: 8
converged: false
---

**Rebased 2026-12-22 onto current main** (the stacked branch below it merged); hash regenerated. Validation after the rebase: passed, hash cdc388fe67a8 (validation-presenting3-11652-1614b.log).

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the fleet's cap; Splinter's 10-22 rule: past 8 only with a BLOCKER, leftovers to a follow-up card)
**Converged:** No. Round 8 found 2 WARNINGs and no BLOCKER; one was a duplicate deferral, the other and two notes went to kosmos#11655 instead of a 9th round.
**Total findings:** 44 (0 BLOCKERs, 12 WARNINGs, 4 CONVENTIONs, 28 NITs)
**Fixed:** 30 | **Deferred or not a finding:** 11 | **To #11655:** 3 | **Asked:** 0

Stacked on presenting2-11649 (kosmos#11649, itself on presenting-11643, PR #11653); reviewed as
`git diff presenting2-11649...HEAD`. Every round compared this branch's mask with presenting2-11649's on the same
inputs: no round found an input where the new mask shows more.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] web/index.html presentingMask: the "one list" of shapes not caught left shapes out --> FIXED (list completed)
- [NIT] comment rewrap stub ; plan qualifier for hex-only brackets ; two test titles named only #11649 --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
- [WARNING] web/index.html: `#fedinv-whole` (the whole invitation, holding the single-use code) not blurred --> FIXED (bf3a12924b, browser arm, control C37)
- [WARNING] web.presenting-11643.test.js: the refactor dropped the per-input mask-twice assert --> FIXED (bf3a12924b)
- [CONVENTION] plan exists and matches --> not a finding
- [NIT] bracket-plus-suffix not listed ; mixed-case Xn-- untested ; test title --> FIXED ; Gemini arm pattern is a prefix match --> DEFERRED: it needs two blur values, so a missing field fails it

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] .claude/plans/presenting2-11649.md: still said a bracketed IPv6 host is left whole --> FIXED (cf5bf5eef8: points at the one list)
- [NIT] punycode "either case" ; comment wrap ; run-on text after a bracket not listed ; plan named one browser arm --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] web/index.html: free-text fields a person types into (#acct-qwen-url, #pol-url, #import-text, #d-skill-body) not blurred --> DEFERRED: decided not built, reasons in the plan (they hold what the presenter types; checked in round 6 that the board fills neither URL field)
- [WARNING] web.presenting-11643.test.js: bracket shapes and the not-caught shapes untested --> FIXED (2a0ef7d29d)
- [CONVENTION] plan exists --> not a finding
- [NIT] run-on text after a bracket stays --> FIXED in code (2a0ef7d29d, control C38) ; fedinv arm message overstated --> FIXED ; HTTPS case pin passes on the parent too --> DEFERRED: harmless pin

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] web/index.html: the first-run scan preview, filled by the board from a found CLAUDE.md, not blurred --> FIXED (10bc10f715, probe arm, control C39)
- [NIT] comment silent on run-on ; known-gap assertion messages ; missing null guard --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] web/index.html: the not-caught list omitted the 45-character bracket limit --> FIXED (8373aca47d)
- [WARNING] docs/browser-checks: the scan preview is checked through a probe, not the built element --> DEFERRED: recorded in the plan's weakest premise; round 7 added a source assertion on the builder's class
- [NIT] mask-twice missing the #11652 shapes ; known-gap message ; qwen/pol prefill unchecked --> FIXED (checked: neither is filled by the board) ; controls have no artefact ; Gemini pattern again --> DEFERRED

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
- [WARNING] web/index.html: `#plus-restore-code`, filled by the board, not blurred --> FIXED (b06d5d0101, browser arm, control C40)
- [CONVENTION] scan preview builder could be renamed unseen --> FIXED (unit source assertion)
- [NIT] address on a bracketed IP not listed ; ragged wrap ; 45/46 bound untested --> FIXED

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] docs/browser-checks: probe-based scan arm --> DEFERRED (duplicate of round 6)
- [WARNING] web/index.html: an address on a bracketed IP literal shows whole (as before #11652) --> TO #11655
- [CONVENTION] plan exists --> not a finding
- [NIT] comment wrap uneven ; plan "six tests" wording --> TO #11655 ; Gemini pattern --> DEFERRED (duplicate)

### Controls
C34 Gemini ids removed (browser red), C35 no IPv6 alternative (unit red), C36 lower-case xn-- only (unit red),
C37 #fedinv-whole removed (browser red), C38 run-on class removed (unit red), C39 .fr-scanpreview removed (browser
red), C40 #plus-restore-code removed (browser red). Each restored with git checkout and the tree read clean.

### Checks
`web.presenting-11643.test.js` 15/15; `render-presenting-11643.js` all passed (chromium and webkit, 1280 and 390);
surface-gate checks named on push (render-federation-invite-4649, render-firstrun-agy-4081, render-settings-agy-3874,
render-cloud-signin-4903) each run on the branch and passing, as the commit trailers say.

Validation on b06d5d0101: 5094 tests, 5088 pass, 0 fail, 6 skipped (pre-pr PASSED, 606 test files and the gates); subdir audit passed.
