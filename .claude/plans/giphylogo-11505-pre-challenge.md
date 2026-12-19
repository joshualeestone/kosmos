---
pre_challenge: true
method: challenge-loop
branch: giphylogo-11505
diff_hash: 63ea1df23cf2e5dbe66e94bb7b58bac3a007e2edcc9d08ff2316cf201efb2dd3
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T23:31:22Z
iterations: 20
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 20
**Converged:** Yes
**Total findings:** 26 actionable (2 BLOCKERs, 24 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 19 | **Listed on the PR (round 20, past the 8-round rule, no blocker open):** 3 | **Deferred:** 3 (the bounded-height concern, raised in several rounds and settled by measurement; the ScrollView height; the creator-label wait; the SE keyboard-back scroll premise) | **Asked (awaiting user):** 0

Design review by Mona Lisa ran alongside (m16739, m16800, m16813). Her changes for the largest text sizes landed between iterations 2 and 3 and between 5 and 6, and each was reviewed by the rounds after it. Validation passed at 93f9e2844a. The SE design-shot runs are on a scratch branch that is never merged.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/ComposerLogic.swift Giphy.user: the regex's $ matches before a final newline, so "dana\n" passed --> FIXED (dbc917fe3f): whole-string range match, tests for "dana\n", "a\nb" and a non-ASCII letter

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] the view's wiring of the credit and the mark was unguarded --> a composer check added (aed1f629f6)
- [NIT] the mark is drawn about 1.8x its file's width, as on the computer
- [NIT] plan wording --> fixed

Then Mona Lisa's review of the SE pictures (m16800): keyboard away at the accessibility sizes, a scrolling layout above whole buttons, buttons that grow, a wrapping credit, and the repeat of the buttons left to VoiceOver (62cdb8e281).

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 1 of the above (the BLOCKER: a check made stale by 62cdb8e281's move)
- [BLOCKER] ios/LogicTests/composer/main.swift: the button-row check expected 16 spaces; the row moved into a helper with 12 --> FIXED (c214ea6976); all 20 view literals in the suite then checked against the code
- [WARNING] GiphyPreview.swift: the vertical ViewThatFits may get no bounded height, so its fallback may never be used --> DEFERRED to measurement; the SE run showed the scrolling layout with the keyboard back, and an SE-only assertion now requires it (adeca52d76)
- [WARNING] GiphyPreview.swift: the ScrollView fills the room offered --> DEFERRED: the scrolling layout is chosen only when the content is taller than that room
- [WARNING] DesignShotsUITests.swift: a fixed 64 pt header guess --> FIXED (c214ea6976): measured from the navigation bar and the title
- [WARNING] plan: "photographed, not asserted" contradicted the test --> FIXED (c214ea6976)
- [NIT] the one-point VoiceOver element took 9 pt in the layout --> moved to an overlay (5a4fdfe1a8)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [NIT] the sample's sent text lacked the credit --> fixed (5a4fdfe1a8)
- [NIT] the emoji panel or photo tray stays open at the accessibility sizes; edge case, left

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs (the iteration-3 height concern again, deduplicated), 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above

Then Mona Lisa's ruling on the largest-size pictures (m16813): a middle layout with the heading capped only when the card is too tall, 12 pt clear of Send when scrolling, and a test that the credit and the mark open in view (6fb572ba7c).

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the plan's two-layout wording left by the iteration-5 change)
- [WARNING] DesignShotsUITests.swift: nothing proved VoiceOver still finds the undrawn line --> FIXED (9a670c024b): an any-element assertion beside the not-a-static-text one
- [WARNING] plan: two places still described two layouts --> FIXED (9a670c024b)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (plus the iteration-3 height concern again, deduplicated), 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] DesignShotsUITests.swift: "not drawn" at the largest size had no control showing the line is drawn at the ordinary size --> FIXED (adeca52d76), with an SE-only check that the card scrolls with the keyboard back

#### Iteration 8 (whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [NIT] the marks are single-scale PNGs, as on the computer
- [NIT] in the scrolling layout a later status line can sit below the visible part; VoiceOver announces it
- [NIT] the buttons likely grow from xLarge, not xxLarge ("about" in the plan)
- [NIT] a loop comment in the design shot is slightly out of date
- [NIT] the emoji panel or photo tray edge case, as in iteration 4

#### After iteration 8: a compile error found by CI
The PR's ui build and the SE run failed: 6fb572ba7c added a second `let send` in the design shot's loop body. No review round caught it, and Swift is never compiled on this machine.
- [BLOCKER] ios/KosmosUITests/DesignShotsUITests.swift: invalid redeclaration of `send` --> FIXED (63627c9d6a): the second is `sendTop`; no other name in the test is declared twice

#### Iteration 9
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
Asked to read every changed Swift file as a compiler would: no other compile error in the app or the UI test target.
- [NIT] the vertical ViewThatFits's proposal, covered by the SE-only scroll assertion
- [NIT] the one-parameter onChange is deprecated from the iOS 17 SDK, as elsewhere in the app
- [NIT] the nested literal in the sample's sent text could be a local

#### After iteration 9: the SE run, and Mona Lisa's compact layout
The SE design shot failed at the largest size: with the heading capped the card still opened scrolling (the credit ended 9 pt below Send's top). A 40 pt GIF layout was built (9d6b0a6753) and never run: Mona Lisa ruled it too small (m16827) and laid out the compact layout instead, built at 5e05447c46 (the mark beside a 76 pt GIF, 6 pt between stacked buttons, scrolling at 72 pt).

#### Iteration 10
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] GiphyPreview.swift gifView: the 4/3 width cap held a 16:9 GIF to about 57 pt in the compact layout, under Mona's 72 --> FIXED (371f7d9dd5): up to 180 pt wide beside the mark, and a composer check by the constants
- [WARNING] DesignShotsUITests.swift: the scrolling card's GIF height was never measured --> FIXED (371f7d9dd5): measured on the SE with the keyboard back

#### Iteration 11
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (from 371f7d9dd5)
- [WARNING] GiphyPreview.swift gifView: a 180x76 frame drew a 4:3 picture centred, apart from the mark, and the height check measured the frame --> FIXED (b51dbc1d2d): beside the mark the frame takes the picture's own shape

#### Iteration 12
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] ComposerLogic.swift / GiphyPreview.swift comments: "never under 72 pt" holds only up to 2.5:1 --> FIXED (f4f90d6b00): comments name the limit, as Mona's rule allows

#### Iteration 13
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] plan: a pointer to the assertion list named the wrong place --> FIXED (edcff9ffa1), with where the width cap binds (about 2.4:1 compact)

#### Iteration 14
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 of the above
- [WARNING] plan: the pointer called one list "full" while two checks were listed later --> FIXED (177ebbdcfb): the pointer names both sections; no single list is claimed full

#### Iteration 15 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] DesignShotsUITests.swift: the creator label is read without a wait --> DEFERRED: that assert predates the layout work and passed on CI and on the SE (runs 50466141926, 50474381571); the sample path sets the GIF in the preview's first task
- [NIT] the 1 pt VoiceOver element's visibility to XCUITest is unmeasured; the SE run will show it
- [NIT] a long comment line; the xLarge figure is reasoned, the 44 pt outcome is asserted

#### After iteration 15: the SE run of the compact layout
Every in-view check passed on the SE (the GIF at 72 pt or more, the credit and the mark below the header and above Send), and the card opened in its scrolling layout, which Mona Lisa ruled fine to ship (m16827). The test stopped on its own "opened whole" check, so that check now runs only on a phone 700 pt or taller (6c20468b4d).

#### Iteration 16
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the plan lines)
- [WARNING] DesignShotsUITests.swift: with the card scrolling, the in-view checks stopped at Send's top, 12 pt below the scroll area's bottom (XCUITest does not clip frames) --> FIXED (7a097bdf74): bounded by the scroll area's bottom; local renamed visibleBottom apart from the inView helper (93f9e2844a)
- [WARNING] plan: two lines said "not scrolling" unconditionally --> FIXED (7a097bdf74): they name the 700 pt condition

#### Iteration 17
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] DesignShotsUITests.swift: "scrolling with the keyboard back on an SE" rests on an unmeasured premise --> DEFERRED: measured; the SE run on the compact layout opened scrolling with the keyboard away, and the keyboard only takes room

#### Iteration 18 (whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged**: no new actionable findings.
- [NIT] the creator label could be read after the Send-enabled wait; [NIT] the 200 px marks are the computer's own bytes, may look soft at 3x

#### Iteration 19 (after the CI red on 9f41726519, run 50497783760: bf5439f855 and 2229409e16)
The run's only finished iOS run failed DesignShotsUITests.testGiphyPreviewAboveTheBox at "the card opened scrolled, not whole" on the CI phone (taller than an SE) at the largest size; every in-view check before it passed (continueAfterFailure = false). Mona Lisa's m16827 ruling (scrolling ships with the GIF at 72 pt or more, the credit and the mark in view above Send) is the standard; "opened whole" was this branch's stand-in and is no longer asserted.
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 3 of the above
- [WARNING] .claude/plans/giphylogo-11505.md:20 - the asserted list still named "not scrolling on a phone 700 pt or taller" --> FIXED (ab5b7a6e69)
- [WARNING] .claude/plans/giphylogo-11505.md:34 - history read as current assertions --> FIXED (ab5b7a6e69)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:186 - nothing on CI proved the giphy-scroll identifier, the in-view bound's anchor --> FIXED (ab5b7a6e69): scrolling with the keyboard back is asserted on every phone the test runs on
- [NIT] the SE-only comment (gone with the gate)

#### Iteration 20 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 3 of the above
- [WARNING] DesignShotsUITests.swift:186 - "scrolls with the keyboard back on every phone" is proven for the phones the test runs on (CI's and the SE), not any phone; a new device taking the compact layout would fail loudly --> LISTED on the PR (past the 8-round rule, no blocker)
- [WARNING] the typing pass does not re-check the credit and mark in view (the ruling is about the card as it opens) --> LISTED, reviewer judged acceptable
- [WARNING] scroll.exists is read at one instant as the card opens; a bound read mid-animation would be stricter, not looser --> LISTED, reviewer judged acceptable
- [NIT] the compact-only 72 pt floor; the tuple array compiles
**Converged** (past the 8-round rule with no blocker open; the warnings are listed on the PR).

### Strengths
- Giphy.user accepts exactly what the board's userOf accepts, newline cases included
- The two PNGs are byte-identical to the computer's marks
- Announcements come once per new line from the card, whichever layout draws it
- Every source-reading check matches the code, whitespace included

ITER_COMMITS: 93f9e2844abe0f95ffda455ae22135f27090b03b 7a097bdf74d349515371aaf8b3cf9babdb03d6f8 6c20468b4df7de907a9b894b7d7ee1b2411041a4 177ebbdcfb59e5fa4a7ad1abfa511a717cd52444 edcff9ffa1e4a2a1ce9b1f0d78d5ce389a4fa809 f4f90d6b004ee91de1273f7e42535025a02641ac b51dbc1d2d4df794427dd465d42cdadb805fbeac 371f7d9dd5b34be5d4a2cf5b39f1ce348f4d85b8 5e05447c46e3c151fad9564f7612354e67c1ff35 9d6b0a67533a176439cfda146ccba040450c6af1 63627c9d6a998ea40dc815e63fd7bcdf4d79251a adeca52d76b2bd44fa114c472df6c559c70e48fc 9a670c024b0882cba2d535068b20d864c33b5923 6fb572ba7c6efdff3587a8b790554722423fdf87 5a4fdfe1a8c93f0a4a6ed44fdfbd2277c24a9ced c214ea69769bf47d2f6bb84578caea7c78456da1 62cdb8e281e66da9a36057095250888d715c7b1f aed1f629f6b9c917236f3d685f37c4ba75c3dce8 dbc917fe3fab7d8744cf2b4665e0e57dfa328768 1cd3ab5f5a3312de2bd81b16b08d55d51b1bf9e9 a58c5e33bf97b6fa55ffe40986d843768eb07282 bf5439f85575e5f12949e9a8958db86e500e5aba 2229409e1625358af4e0afa7d911467d6316b7e1 ab5b7a6e69f4439ed38048605aa23c6abbff9d4d
