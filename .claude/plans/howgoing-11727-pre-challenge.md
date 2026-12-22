---
pre_challenge: true
method: challenge-loop
branch: howgoing-11727
diff_hash: 82d4d893e1df12d7c2c08f6cfc7c41be8dc55a798f829d3cc62434a95a8d17c2
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T21:59:47Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (blind, alternating Opus and Sonnet)
**Converged:** Yes. Rounds 3 and 4 found no code defect above MINOR; every finding of rounds 1 to 4 is fixed.
**Total findings:** 1 BLOCKER, 3 MAJOR, 5 MINOR (rounds 1 to 3); round 4 found no code defect and tightened two test arms.
**Fixed:** all | **Deferred:** 0 | **Asked (awaiting user):** 0

**Validation (focused, as Splinter asked on 11-30; CI runs the whole suite), on the rebased head be31eaad4f:**
- The rebase onto origin/main (after #11701 merged) left all 6 commits patch-identical (`git range-diff`: 6 `=`).
- web.howgoing-11727.test.js and web.talkmac-11651.test.js: 15 pass, 0 fail.
- Meta tests (browser-checks-reason-grep, fixture-discipline, one-derivation, test-support.skip-on-win32, test-support.tmpscope-first-9104, tools.all-node-tests-considered-1934): 41 tests, 41 pass after adding the new check's SITE_COUNTS line that main now requires.
- tools.browser-checks-wired (#1387): CI found the new check unwired; added to gated.txt. 101 test files that read the browser-check lists: 1932 pass, 0 fail.
- Browser checks with NODE_PATH set, through queued-heavy: render-howgoing-11727 15 pass; render-talkmode-11651 42 pass; render-signin-visible-3892 143; render-busy-anim-3421 7; render-assistant-bubble-3034 177; render-rename-4421 21; render-busy-line rc 0; no FAIL, no SKIPPED.
- Mutants, each restored by cp and checked with cmp, each turned a browser case red: the round-1 guards removed (G8, G9 red); voiceCancel removed (G2 red).
- Design: approved by Mona Lisa as shot at 702bb03e02 (m17979); the shots are in ~/work/design-shots/kosmos-11727/.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 MAJOR. A card or typing during the ask could send typed words automatically; a hung fetch had no limit; a failure was silent. All fixed (95067700b0).

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 4 MINOR. The conversation could be left during the ask; the button over dictated words; focus fell to End when the button hid; doc drift. All fixed (c28298d50e).

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 MINOR. Talk could stay in the asking state when the conversation was left; now it ends (G13). Fixed (9e6b998b07).

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** no code defect. Two test arms tightened (G2 holds the answer; G8 and G9 wait 2.8 s), plus nowrap for the label at phone width. Fixed (702bb03e02).
