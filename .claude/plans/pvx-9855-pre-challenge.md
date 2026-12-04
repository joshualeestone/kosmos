---
pre_challenge: true
method: challenge-loop
branch: pvx-9855
diff_hash: 578d23931364e976d68a1b6e28a61356c2088d332005d760c32fd7268f123b65
validation: passed (focused, per Splinter 2026-11-30: guards and focused tests, no whole-suite local run; CI runs the suite)
subdir_audit: passed
timestamp: 2026-12-04T04:01:21Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#9855: the file viewer's X and page arrows are the board's Lucide icons centred by a grid; the X is 44px on
touch (Mona, m9380); the in-page message pop plays at 0.12 (its own commit). Mona passed the design at m9380.

**Iterations:** 4
**Converged:** Yes
**Total findings:** 6 actionable (2 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 5 | **Deferred:** 1 | **Asked (awaiting user):** 0

Final validation: render-viewer-buttons-9855 56 of 56 in Chromium and WebKit, desktop and phone, light and dark
(the font-free control reads dy 2.00 on every arm; the old typed X, printed only, reads dy 2.50 Chromium and 2.00
WebKit); 10 named unit and meta test files, 118 of 118; subdir audit rc=0; no em dash in added lines; worktree
clean; merges clean onto origin/main.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-viewer-buttons-9855.js:130 — the control did not rebuild the old button (display block, padding 0) --> FIXED (bae7669893): display and padding revert, 40px at 14px
- [WARNING] docs/browser-checks/render-viewer-buttons-9855.js:71 — the clip may snap on the centred pager's fractional position --> FIXED (bae7669893): whole-pixel clip with a margin, centre from the button's own rect
- [NIT->fixed] the 44px coarse arrows may go unmeasured in WebKit --> B4 asserts the context is coarse (bae7669893; it is, in both engines)
- [NIT->fixed] Browser-check-functions header for pvPdfPager and icon (bae7669893)
- [NIT->fixed] re-enable the arrows once, before the loop (bae7669893)
- [NIT->fixed] the pager unit test asserts each arrow holds its icon (bae7669893)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-viewer-buttons-9855.js:145 — the control depends on how a font places × --> FIXED in iteration 3 (192353145e) together with finding 6
- [NIT->fixed] plan did not name the 44px X (ad0fa92627)
- [NIT->fixed] the two coarse-pointer rules merged into one (ad0fa92627)
- [NIT] background threshold assumes the dark stage (the viewer is always dark)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 2 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (the check was added on this branch without wiring)
- [BLOCKER] docs/browser-checks/render-viewer-buttons-9855.js:1 — not run by tools/browser-checks.sh --> FIXED (192353145e): run_one with ENGINES=chromium,webkit, as 9470
- [BLOCKER] docs/browser-checks/README.md — no index row --> FIXED (192353145e)
- [WARNING] docs/browser-checks/render-viewer-buttons-9855.js:144 — control font-dependent (same as iteration 2) --> FIXED (192353145e): the control pushes the icon 2px low; the old X is printed, not asserted
- [NIT] header order B3/B4 differs from run order
- [NIT->fixed] light/dark do not vary this check: the header says why both are shot (192353145e)
- [NIT] pvOpen in Browser-check-functions

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] zoomed and hovered states not measured (background only)
- [NIT] B4 compares sizes exactly
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | render-viewer-buttons-9855.js:130 | SELF | control not the old button | FIXED | bae7669893, then superseded by #5 |
| 2 | 1 | WARNING | render-viewer-buttons-9855.js:71 | SELF | clip snapping | FIXED | bae7669893 |
| 3 | 3 | BLOCKER | render-viewer-buttons-9855.js:1 | SELF | not run by the runner | FIXED | 192353145e |
| 4 | 3 | BLOCKER | docs/browser-checks/README.md | SELF | not indexed | FIXED | 192353145e |
| 5 | 2,3 | WARNING | render-viewer-buttons-9855.js:145 | SELF | control font-dependent | FIXED | 192353145e |
| 6 | 2 | NIT | .claude/plans/pvx-9855.md | SELF | 44px X not in plan | FIXED | ad0fa92627 |

### NITs (non-blocking, across all iterations)
- [NIT] background threshold assumes the dark stage (iteration 2)
- [NIT] header lists B3 before B4, the code runs B4 first (iteration 3)
- [NIT] pvOpen could join Browser-check-functions (iteration 3)
- [NIT] zoomed and hovered states not measured; they change only the background (iteration 4)
- [NIT] B4 compares sizes exactly (iteration 4)

### Strengths (across all iterations)
- The cause is removed rather than nudged: drawn icons, grid-centred, no font in the button (iterations 1-4)
- The check measures ink in pixels, in two engines, two sizes, two schemes, with a control that can fail (iterations 1-4)
- The touch arm is proven measured: B4 requires (pointer: coarse) on the phone context (iterations 3, 4)
- The sound change is one literal; the iOS generator's comment updated, its output untouched (iterations 1, 3, 4)
