---
pre_challenge: true
method: challenge-loop
branch: appbadge-10681
diff_hash: f2f927416d847c8106d0bc44132cb047e1818a59e149572b0dfbdd2300e74292
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T01:25:19Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 on Splinter's (PM) directive, 2026-12-10 19:10 CST: "You are at round 6 of 8: stop at 8 unless a blocker is open." No blocker was open; iteration 8's two WARNINGs were maintainability findings and both were fixed. Final validation (6j) passed on 65349cd835: 5532 pass, 0 fail, audit rc 0; gated checks render-whatsnew-badge-10681, render-whatsnew-phone-7839, render-whatsnew-title-6299 all rc 0.
**Total findings:** 30 (2 BLOCKERs, 17 WARNINGs, 2 CONVENTIONs, plus synthetic validation findings; NITs listed below)
**Fixed:** 20 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/whatsnew.js:156 - readFull dropped `badge`, so the served window had no badge --> FIXED (45a332e5f7)
- [WARNING] web/index.html:1608 - narrow-window badge link stretched the whole row --> FIXED (45a332e5f7)
- [WARNING] web.whatsnew-badge-10681.test.js:41 - route tested by source regex only --> FIXED (45a332e5f7, server.test.js asks the route)
- Synthetic (validation): forced-theme section out of sync; surface gate wanted a 7839 trailer --> FIXED (45a332e5f7, 0dabd92c84)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] web/index.html Tab handler - Tab never reached "See everything" with a badge present --> FIXED (0dabd92c84; window moves focus itself, WebKit too)
- [WARNING] web/index.html wnCarry + native-app/main.swift - restart carry dropped the badge --> FIXED (0dabd92c84)
- [WARNING] web/index.html - hand-written dark rules duplicated the generated twin --> FIXED (0dabd92c84)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1591 - layout correct only if the badged item is first --> FIXED (28c3ebea90; wnOpen draws it first, one badge a file)
- [WARNING] render-whatsnew-badge-10681.js - no dark-theme arm --> FIXED (28c3ebea90)
- [CONVENTION] docs/releasing.md - badge key undocumented --> FIXED (28c3ebea90)
- Synthetic (validation): surface gate, trailer named without .js and a comment word "grid" --> FIXED (28c3ebea90, 2ea0cc1c8e)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/whats-new.json - built for 0.8.57 while package.json is 0.8.56 --> DEFERRED: intended (feature PRs after a cut build for the next version); release tests passed in validation; merges only after the 0.8.56 hold lifts
- [WARNING] tools/whats-new-pool.js - one-badge rule caught only at the cut --> FIXED (a92b75296d; readPool refuses it)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] test, badge check, shots screen tied to today's built file; would go red after the item ships --> FIXED (51311bce6e; fixture from the pool's item)
- [WARNING] plan and README said "phone"; What's New never opens on a phone (#7839) --> FIXED (51311bce6e)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1575 - a one-tile file squeezed the words beside the badge --> FIXED (ddeff2e57b; wraps at every width, checked)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:53451 - nothing confirmed the App Store address --> FIXED (7219f41cfd; verified against Apple's lookup, id 6824041543 is io.kosmos.app = ios/Signing.xcconfig; recorded in the plan)
- [NIT] temp folders left behind; notesOnly counted toward the badge rule --> FIXED (7219f41cfd)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:1607 - 52px offset hard-coded --> FIXED (24f750366b, 65349cd835; --wn-ico + --wn-gap)
- [WARNING] web.whatsnew-badge-10681.test.js - order tested by source regex --> FIXED (24f750366b; wnLeadBadge lifted and run)
- Synthetic (final validation): surface gate read the .wn-ico line (it holds "display: grid") as a change to three checks --> FIXED (65349cd835; line restored, size set in its own rule)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/whatsnew.js:156 | BRANCH | readFull dropped badge | FIXED | 45a332e5f7 |
| 2 | 1 | WARNING | web/index.html:1608 | BRANCH | badge link full row width | FIXED | 45a332e5f7 |
| 3 | 1 | WARNING | web.whatsnew-badge-10681.test.js:41 | BRANCH | route tested by regex | FIXED | 45a332e5f7 |
| 4 | 1 | BLOCKER | initial-validation | BRANCH | forced theme / surface trailer | FIXED | 45a332e5f7, 0dabd92c84 |
| 5 | 2 | BLOCKER | web/index.html Tab handler | BRANCH | Tab skipped See everything | FIXED | 0dabd92c84 |
| 6 | 2 | WARNING | web/index.html wnCarry | BRANCH | carry dropped badge | FIXED | 0dabd92c84 |
| 7 | 2 | WARNING | web/index.html:1599 | BRANCH | duplicate dark rules | FIXED | 0dabd92c84 |
| 8 | 3 | WARNING | web/index.html:1591 | BRANCH | badge item must be first | FIXED | 28c3ebea90 |
| 9 | 3 | WARNING | render-whatsnew-badge-10681.js | BRANCH | no dark arm | FIXED | 28c3ebea90 |
| 10 | 3 | CONVENTION | docs/releasing.md | BRANCH | badge undocumented | FIXED | 28c3ebea90 |
| 11 | 3 | BLOCKER | validation surface gate | BRANCH | trailer name, "grid" word | FIXED | 28c3ebea90, 2ea0cc1c8e |
| 12 | 4 | WARNING | web/whats-new.json:2 | BRANCH | 0.8.57 vs package 0.8.56 | DEFERRED | intended; merges after the hold |
| 13 | 4 | WARNING | tools/whats-new-pool.js | BRANCH | one badge only at cut | FIXED | a92b75296d |
| 14 | 5 | WARNING | web.whatsnew-badge-10681.test.js:93 | BRANCH | tied to today's file | FIXED | 51311bce6e |
| 15 | 5 | WARNING | plan, README | BRANCH | phone vs narrow window | FIXED | 51311bce6e |
| 16 | 6 | WARNING | web/index.html:1575 | BRANCH | one-tile squeeze | FIXED | ddeff2e57b |
| 17 | 7 | WARNING | web/index.html:53451 | BRANCH | App Store address unverified | FIXED | 7219f41cfd |
| 18 | 8 | WARNING | web/index.html:1607 | BRANCH | hard-coded 52px | FIXED | 24f750366b, 65349cd835 |
| 19 | 8 | WARNING | web.whatsnew-badge-10681.test.js:66 | BRANCH | order by regex | FIXED | 24f750366b |
| 20 | 8 | BLOCKER | final-validation surface gate | BRANCH | .wn-ico line read as grid change | FIXED | 65349cd835 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] tools/whats-new-pool.js readPool did not check badge (iteration 1; fixed in iteration 4)
- [NIT] one-tile file width (iterations 1, 3; fixed in iteration 6)
- [NIT] "(opens in your browser)" wording in a phone browser (iteration 2)
- [NIT] two stacked comments on the narrow rule (iteration 2; merged)
- [NIT] mobile-shots comment placement and inline requires (iteration 3; fixed)
- [NIT] aria-describedby now includes the badge link text (iterations 3, 7)
- [NIT] wnBadge computed several times per item (iterations 4, 8; wnLeadBadge computes once)
- [NIT] target=_blank in the native app, same as #wn-more (iteration 4)
- [NIT] relay /icons passthrough for Kosmos+ (iteration 4)
- [NIT] /us/ storefront fixed in the address (iteration 5; kept as given, region-free form redirects to it)
- [NIT] README row omitted theme arms (iteration 5; fixed)
- [NIT] releasing.md phrasing (iteration 5; fixed)
- [NIT] Tab handler preventDefault on every window (iterations 6, 8; deliberate for WebKit)
- [NIT] badge rule enforced in three places (iteration 6)
- [NIT] both badge images download whatever the theme (iteration 7)

### Strengths (across all iterations)
- The file can only name a badge; the page owns the address, and an unknown badge fails the file closed (every iteration)
- The badge is carried through readFull, choose, the pending check, wnCarry and the Swift filter, each with a no-badge control (iterations 4 to 8)
- Strict two-name SVG route with a 404 arm (iterations 1, 7, 8)
- Accessible: alt text, one visible image, focus ring, Tab order tested in Chromium and WebKit (iterations 1 to 8)
