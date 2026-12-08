---
pre_challenge: true
method: challenge-loop
branch: guestwalktests-10515
diff_hash: 12cba258d3a24aa1fc75ca8702970907485ab51f016a887249fc7cf114cdec99
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T19:19:13Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Iteration 4 raised no new BLOCKER, WARNING or CONVENTION.
**Total findings:** 0 BLOCKERs, 2 WARNINGs, 2 CONVENTIONs, 9 NITs
**Fixed:** 4 | **Deferred:** 0 | **Asked (awaiting user):** 0

**Validation (focused, per Splinter 11-30: no whole-suite local run; CI runs the suite):**
- `render-msgref-4631.js` ran through queued-heavy at 13:16 on 17c9cff2cd (the round 1 code; later commits changed only the README and a test comment). Every check passed, C7 included on both the Win32 and the MacIntel arm.
- 23 focused files: web.invitedas-guestwalk, fixture-discipline, tmpscope-first, and every browser-checks-* and surface/em-dash/no-name-refs meta test. 172 of 172 pass when run directly. tools.browser-checks-wired (11 tests) reads relative paths, so it went through tools/run-tests.sh --only: 11 of 11 pass.
- Mutant: changing server.js's fallback turns the coupling test red. That was measured by me and by two reviewers independently. That C7 goes red if `.msg-ext-as` leaves msgCopyText's removal list was reasoned from the page source by three reviewers, not run.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 0
- [WARNING] docs/browser-checks/render-msgref-4631.js:321 - the fallback row hardcoded the string, and the control passed whatever the label did. Now it uses X_JOINED_FALLBACK and checks per shape where the label is drawn. FIXED (17c9cff2cd)
- [CONVENTION] docs/browser-checks/render-msgref-4631.js:1 - surface line did not name msg-ext-as. FIXED (17c9cff2cd)
- [NIT] plan: "only when selected" was imprecise. FIXED (17c9cff2cd)
- [NIT] C7 checks the explanation line directly. FIXED with the per-shape control (17c9cff2cd)
- [NIT] C7 calls msgCopyText, not the menu click. Kept: every Copy caller uses msgCopyText.

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] web.invitedas-guestwalk.test.js:152 - the server regex depends on one line's shape. This is the plan's weakest premise, and the test fails loudly. The not-found message now says what the line is and what to do. FIXED (2b02601cc7)
- [NIT] C7 placement beside C4, and the failure message shows only JSON. Kept as is.

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 (the comment line from round 0's test)
- [CONVENTION] docs/browser-checks/README.md:557 - the row did not name C7. FIXED (913bb4ef03)
- [NIT] web.invitedas-guestwalk.test.js:148 - the comment omitted the no-name case. FIXED (913bb4ef03)
- [NIT] regex shape, a duplicate of iteration 2.

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Converged**: no new actionable findings.
- [NIT] the regex captures the first match. That is the only code line; the other hit is a comment.
- [NIT] the no-name branch is not exercised here. It is out of this card's scope.
- [NIT] "copied in neither shape" wording.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | docs/browser-checks/render-msgref-4631.js:321 | BRANCH | Hardcoded fallback; weak control | FIXED | 17c9cff2cd |
| 2 | 1 | CONVENTION | docs/browser-checks/render-msgref-4631.js:1 | BRANCH | Surface line missing msg-ext-as | FIXED | 17c9cff2cd |
| 3 | 2 | WARNING | web.invitedas-guestwalk.test.js:152 | BRANCH | Server regex shape-bound | FIXED | 2b02601cc7 |
| 4 | 3 | CONVENTION | docs/browser-checks/README.md:557 | BRANCH | README row missing C7 | FIXED | 913bb4ef03 |

### Outstanding questions
None.

### Strengths (across all iterations)
- C7 draws the rows with the page's own pjRoomRow and reads the page's own X_JOINED_FALLBACK, so the fixture cannot drift from the renderer.
- The control is aimed at the arm under test: a copy that is clean only because no label was drawn cannot pass.
- The coupling test's xWho control shows the match is exact, not a prefix.
