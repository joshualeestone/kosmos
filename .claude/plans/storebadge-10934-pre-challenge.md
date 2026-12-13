---
pre_challenge: true
method: challenge-loop
branch: storebadge-10934
diff_hash: 5c050b142b189de6c2b846c2f68d9dfefd1b4c25f35461252b5360eb4bcb7b15
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T05:09:16Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Round 7 (whole branch, Sonnet, after round 6 on Opus) found no BLOCKER and no WARNING. Round 8 (whole branch, Opus, the last the 8-round rule allows) reviewed the two browser-check fixes made after CI's Linux browser-checks run and found no BLOCKER; its WARNINGs are deferred (below). Rounds 3 to 7 followed the design review (Mona Lisa: the X outside the clear space and to the badge's right, one black Apple badge, 44 px store links), which changed the code after round 2.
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

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 6 NITs
- [WARNING] :focus-within kept the X up and the gap live after a mouse click (Chromium focuses the link) --> FIXED: :has(:focus-visible); browser arm (click, pointer away) with the Chromium focus proven; the :focus-within mutant fails it.
- [WARNING] A comment said one screen never shows two Apple badges (What's New keeps its pair) --> FIXED.
- [NIT] The resting-gap probe had no control --> FIXED. Others (hybrid laptops, X always in the tab order, Play margin, listing id) --> KEPT with reasons in the round notes.

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 5 NITs
- [WARNING] README row described the first design --> FIXED. [WARNING] A comment said any focus --> FIXED.
- [NIT] :has in a selector list drops the :hover half without :has support --> FIXED (separate rules). [NIT] Click arm did not require the focus --> FIXED. [NIT] The unseen X's own spot unprobed --> FIXED. [NIT] An unreachable kapptabs rule --> removed (restored in round 5). [NIT] Focus after a keyboard close --> KEPT.

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 WARNINGs, 1 NIT
- [BLOCKER] web.plusnavy-9103 failed: the kapptabs focus-colour rule removed in round 4 is required by its sweep --> FIXED: restored with a note; all 4425 web.* tests pass; pre-pr passed at 677d546084.

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 5 NITs
- [WARNING] The badge covers the Tasks page's sticky Close them bar --> FIXED: hidden while #tsk-bulk shows; browser arm with the bar going away as control.
- [WARNING] In the one-screen layout the rails scroll inside themselves under the badge --> FIXED: hidden under body.consolidated; browser arm.
- [NIT] Stale header and Play hit area, Play art arm, tablet sizes, a dead plusnavy exemption --> header FIXED; the rest KEPT (harmless or opt-in).

#### Iteration 7 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 3 NITs
- It swept every fixed and sticky rule in the page: nothing else at the bottom left at 1160 px or wider. NITs (the "(opens in your browser)" wording shared with What's New, a body-wide :has, the PNG test fallback) --> KEPT: wording matches #10681's and changes together if at all; cost reasoned negligible; the bytes are pinned elsewhere.

#### Iteration 8 (whole branch, after CI's Linux browser-checks run)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 3 NITs
- Both check fixes keep their checks able to fail: x 200 is bare canvas at 1280x1200 on the gutter arm's page; removing the :has(:focus-visible) rule turns the WebKit arm red, and its new :focus-visible assertion makes a missed keyboard modality loud.
- [WARNING] neither fix has run on Linux yet --> DONE by pushing; the Linux browser-checks job on this head decides.
- [WARNING] the gutter comment says the badge is about 120 wide; in that harness its artwork 404s and it is alt text --> DEFERRED (8-round rule): follow-up task, the x taken from the badge's measured right edge and the comment corrected.
- [WARNING] the Shift-then-focus modality was measured on Mac WebKit only --> DEFERRED: if Linux disagrees the arm fails red (it cannot pass falsely); the follow-up then moves it to a real Tab onto the X.
- NITs (a kapptabs focus rule kept for the plusnavy sweep; focus after the X closes the badge; Settings' bottom left unchecked) --> DEFERRED to the same follow-up.

#### After round 8: Linux CI red, a fix, and two whole-branch reads
- Linux CI red at 9aa683145c: the WebKit arm "the X shows while it has the keyboard focus" failed twice. Linux WebKit
  does not count a modifier alone (Shift) as the key that makes a script's focus keyboard focus. ff1d7712e8 presses
  Tab instead (Tab itself does not reach the X in the Mac's WebKit: 80 Shift+Tabs never did).
- Final whole-branch read (opus): 0 BLOCKERs, 2 WARNINGs (the Linux proof was still to come from CI; two comments
  claimed keyboard reach in the Mac app, where Tab reaches neither the badge nor its X by default) --> FIXED at
  be93cea243 (both comments and the arm's label). 5 NITs --> DEFERRED: task 62.
- Read after that fix (sonnet), at be93cea243: 0 BLOCKERs, 0 WARNINGs, 2 NITs --> DEFERRED: task 62.
- CI at be93cea243: 19 of 19 green, browser-checks on Linux and macOS included.

### Validation
- tools/pre-pr.sh: rc 0 at 677d546084 (582 test files and the gates); every web.* test (4425) passes; later commits re-ran web.storebadge-10934 and render-storebadge-10934 in both engines.
- web.storebadge-10934.test.js 8/8 (all fail against main's page); web.plus-connect-5787, web.plus-route, web.plus-tab, web.plus-stale pass.
- Browser checks on this branch: render-storebadge-10934 (Chromium and WebKit), render-plus-panel-3829, and each surface-matched check (see the commit trailers).
