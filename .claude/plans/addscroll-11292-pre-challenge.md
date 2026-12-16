---
pre_challenge: true
method: challenge-loop
branch: addscroll-11292
diff_hash: 55c727c5637bca5d2f76ca234a6b79ccd25a9f3bb0841e3a2863f1ffe08ea3e9
validation: focused, local (tools/pre-pr.sh PASSED on 4569fb8310: 4900 tests, 0 fail, surface gate overridden for render-dialog-gutter-4506.js; render-dialog-scroll-11292.js 124/124 on the branch in Chromium and WebKit, 58 failures on main's page; render-dialog-gutter-4506.js 52/52); the full suite runs on the PR's CI. 69adce93aa only adds the plan's round-4 note.
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-16T23:09:18Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes. Round 4 raised nothing that needed a change; round 5 read the one later change (below) and raised only a NIT.
**Rebase:** rebased clean onto main 2387464098, no line changed (the diff matches the reviewed one apart from hunk offsets and index lines); the hash is updated for that.
**Total actionable findings:** 1 MAJOR, 5 MINORs (plus NITs)
**Fixed:** 1 MAJOR, 4 MINORs | **Checked and closed with no change:** 1 MINOR | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [MAJOR] "Kosmos has been updated" and the invite step put a .wn-box on the dim, so .rm-back > .rm-box left them stuck to the top --> FIXED (.rm-back:not(.pv-back) > *), the check asserts #whatsnew is centred
- [MINOR] the provider-list arm never asserted the list hangs past the dialog --> FIXED (718 against 571)
- [MINOR] dims without a .rm-box were skipped silently --> FIXED (named on note lines; any box taken)
- [NIT] page errors asserted in one section only --> FIXED (every section)
- [NIT] sideways scrollbar possible on the dim --> FIXED (overflow: hidden auto)

#### Iteration 2
**Reviewer model:** sonnet
- [MINOR] rows whose box scrolls itself cannot go red from the dim change, label claimed more --> FIXED (labelled "it scrolls inside its own box")
- [NIT] WebKit bottom padding in an overflowing flex box --> no change, WebKit passes every reach test

#### Iteration 3
**Reviewer model:** opus
- [MINOR] a dim is hidden, not rebuilt, and kept its scroll offset; a tall dialog reopened part-way --> FIXED (dimsOpenAtTop observer); new reopen arm, which alone fails with the observer removed (468 / 499)
- [NIT] focus on open can scroll the title away --> covered by the same code

#### Iteration 4
**Reviewer model:** sonnet
- [MINOR] dims opened other than by hidden would miss the reset --> CHECKED: all 25 static dims open by hidden; the three JS-built ones are removed and rebuilt
- [MINOR] a re-render hiding and showing an open dim in one task would snap it to the top --> no such path found, left
- [NIT] two harmless (preview dim matched; scrollIntoView reaching ancestors)

#### Iteration 5
**Reviewer model:** sonnet
CI (node linux 1/3) refused the check's one-time first-run dismissal (tools.browser-checks-firstrun-9519.test.js); it now uses the shared pastFirstRun. All 18 browser-check guard test files pass locally (145/145); the check still fails 58 on main's page and passes 124/124 here.
- [NIT] a 400 ms wait before pastFirstRun is now redundant --> left, harmless
