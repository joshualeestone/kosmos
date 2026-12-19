---
pre_challenge: true
method: challenge-loop
branch: giphylogo-11505
diff_hash: 9cc29709b506c93a089f90fd82bc4f42cbe3460f7dd50e4cf7677f7e2f60208f
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T11:54:20Z
iterations: 9
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** Yes
**Total findings:** 9 actionable (2 BLOCKERs, 7 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 7 | **Deferred:** 2 (one concern raised in three rounds, settled by measurement) | **Asked (awaiting user):** 0

Design review by Mona Lisa ran alongside (m16739, m16800, m16813). Her changes for the largest text sizes landed between iterations 2 and 3 and between 5 and 6, and each was reviewed by the rounds after it. Validation passed at 63627c9d6a. The SE design-shot runs are on a scratch branch that is never merged.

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

### Strengths
- Giphy.user accepts exactly what the board's userOf accepts, newline cases included
- The two PNGs are byte-identical to the computer's marks
- Announcements come once per new line from the card, whichever layout draws it
- Every source-reading check matches the code, whitespace included

ITER_COMMITS: 63627c9d6a998ea40dc815e63fd7bcdf4d79251a adeca52d76b2bd44fa114c472df6c559c70e48fc 9a670c024b0882cba2d535068b20d864c33b5923 6fb572ba7c6efdff3587a8b790554722423fdf87 5a4fdfe1a8c93f0a4a6ed44fdfbd2277c24a9ced c214ea69769bf47d2f6bb84578caea7c78456da1 62cdb8e281e66da9a36057095250888d715c7b1f aed1f629f6b9c917236f3d685f37c4ba75c3dce8 dbc917fe3fab7d8744cf2b4665e0e57dfa328768 1cd3ab5f5a3312de2bd81b16b08d55d51b1bf9e9 a58c5e33bf97b6fa55ffe40986d843768eb07282
