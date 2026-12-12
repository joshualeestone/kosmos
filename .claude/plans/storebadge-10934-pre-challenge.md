---
pre_challenge: true
method: challenge-loop
branch: storebadge-10934
diff_hash: b43176aa75d15e75c461d2faa1f6d7b1be00ceae60151181a9fdb75a90205886
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T23:58:26Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes. Round 2 (whole branch, a different model from round 1) found no BLOCKER and no WARNING.
**Total findings:** 4 WARNINGs and 8 NITs in round 1; 3 NITs in round 2
**Fixed:** 4 WARNINGs and 2 NITs | **Kept, with reasons:** the rest (below)

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 8 NITs
- [WARNING] Inside the iPhone app, Settings > Kosmos+ would show Google's badge and a Play link (App Review 2.3.10), and an App Store badge leading to the app the person is in --> FIXED: html.kapptabs hides .plus-apps; render-plus-panel-3829 arm with the unmarked pane as control.
- [WARNING] The fixed badge sits over fixed controls where My Agents is not shown (an agent's composer below 1160 px; the folded 60 px column) --> FIXED: the badge shows only at 1160 px and wider (MY_AGENTS_MIN_WIDTH), and not with My Agents folded; browser check arms at 1100 and folded. Scrolling content clears it at the end of its scroll (the body's 64 px bottom padding; My Agents' list gets its own).
- [WARNING] Toasts and the assistant nudge can draw over the badge on narrow windows --> FIXED by the 1160 px floor (the centred toast is at most 520 px wide).
- [WARNING] The phone arm never tested the (hover: none) half alone --> FIXED: a 1280 touch screen with no hover arm.
- [NIT] The X is 20 px, under the 24 px target size --> FIXED: 24 px.
- [NIT] The X overlaps the artwork's corner while shown --> KEPT: Josh asked for an X on its top right; it shows only on hover or focus.
- [NIT] Focus after a keyboard close goes to the body --> KEPT: the badge leaves the page; nothing else in that corner can take it.
- [NIT] Explicit-theme arms only as CSS strings --> KEPT: the unit test pins all four rules, and the same pattern is browser-checked for the What's New badge.
- [NIT] The server test's PNG check has a text fallback --> KEPT: it still requires the PNG marker; the file's bytes are pinned by sha256 in web.storebadge-10934.
- [NIT] Google's attribution line --> KEPT: not required where impractical; the pane is a settings panel.
- [NIT] A desktop browser over Kosmos+ also shows the badge --> KEPT: it is the desktop app's page, in a desktop window.
- [NIT] Trailer wording --> FIXED in later trailers (pass counts).

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 3 NITs
- [NIT] server.test.js PNG check fallback --> KEPT (as above).
- [NIT] The store links have no href until plusStoresPaint runs --> KEPT: the guards forbid an address in the pane's markup; the script runs as the page loads.
- [NIT] Google's clear space depends on the 12 px gap --> KEPT: the CSS comment states the trim; the gap is fixed.

### Validation
- tools/pre-pr.sh: rc 0 (guards, changed tests, browser-check gates).
- web.storebadge-10934.test.js 8/8 (all fail against main's page); web.plus-connect-5787, web.plus-route, web.plus-tab, web.plus-stale pass.
- Browser checks on this branch: render-storebadge-10934 (Chromium and WebKit), render-plus-panel-3829, and each surface-matched check (see the commit trailers).
