---
pre_challenge: true
method: challenge-loop
branch: runmark-10010
diff_hash: 0657820c1c4f7e034871fc36a213a2be365e38d58332efafd22c7210b3f01ab3
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by the gated browser check run on this box through a Playwright stand-in driving headless Edge, and the theme, browser-check registry and policy test files with the no-schtasks preload, listed below)
subdir_audit: passed
timestamp: 2026-12-05T10:41:15Z
iterations: 4
converged: true
---

**Re-stamped 2026-12-11 (Homer, at Splinter's 23:43 CST ask): rebase only, no code change since review.** The branch was
rebased onto main (merge base 4c414f56f0) on 2026-12-10. The old diff_hash 616d8e9f90... was against the pre-rebase base;
the new one is `git diff origin/main...HEAD` excluding this file, which the merge pool also computes (0657820c1c).
Evidence that no reviewed line changed: the branch's own diff in web/index.html, docs/browser-checks/render-runmark-10010.js
and docs/browser-checks/gated.txt hashes the same before and after the rebase; the only rebase conflicts were rows of
docs/browser-checks/README.md, where main's 10009 row was kept and the final 10010 row is byte-identical to the reviewed
head's. Re-run on the rebased page: render-runmark-10010.js ALL PASS with its five controls (same 3.54:1 and 5.30:1 as
review), and both browser-check gates rc 0.

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (a fresh blind reviewer each round, given the diff and the card)
**Converged:** Yes. Round 4 found nothing above NIT; its two wording NITs are fixed.

#### Iteration 1
- [BLOCKER] the check composited the taskbar's colour and never saw the tile's drop shadow, which sits under the mark: it reported 3.52:1 for a mark painted at about 2.5:1. FIXED: the check reads painted pixels (the mark's own, then every pixel under it with the mark hidden, worst ratio), and the tile's shadow is softened.
- [WARNING] every control ran through the same computed ground, so none could catch a wrong ground. FIXED: a control with only the old tile shadow put back must fail, and the reader must see the shadow.
- [NIT] the Mac dock drawing has the same icon bug. Filed as #10040 (out of scope here).

#### Iteration 2
- [WARNING] the pixels just above the mark were still in the tile's shadow (2.68 to 2.99:1); the check read only the mark's own box. FIXED: a one-pixel ring is read too; the shadow is no longer cast downward (0 0 2px .18) and the mark sits 7px under the tile.
- [WARNING] the old-drawing control failed mostly because of the 42px icon, not the colour. FIXED: the icon is left out of that control.
- [NIT] inward rounding skipped a 97%-covered row and a column. FIXED: rounded edges, every pixel.
- [NIT] thin light margin. Kept (the gold is brand; the check holds it).

#### Iteration 3
- [WARNING] no case covered dark chosen in Settings on a light system, so the generated forced-dark rule was never exercised alone. FIXED: added.
- [NIT] the icon arm had no failing control. FIXED: the old 42px icon alone must fail it.
- [NIT] one screenshot per pixel is slow (about four minutes). Kept: correctness first; noted.

#### Iteration 4
- [NIT] the header quoted 2.25:1 for the old dark mark, which included the icon overlap. FIXED: quotes the control's 1.87 / 2.47.
- [NIT] the README row listed two controls, not three. FIXED.
- [NIT] the check forces hidden ancestors to display:block, so the real layout may differ. Kept: contrast does not depend on position.

## Validation (this box)
- docs/browser-checks/render-runmark-10010.js: ALL PASS on the rebased tree (light 3.54:1, dark 5.30:1 worst, six theme cases); every control fails as stated. Against main's page it fails.
- web.theme.test.js, browser-checks-indexed, tools.browser-checks-wired, browser-checks-selectors, fixture-discipline, no-name-refs-3071: 53/53.
- tools/bc-pr-select.js selects render-runmark-10010 by file, surface and selectors.
