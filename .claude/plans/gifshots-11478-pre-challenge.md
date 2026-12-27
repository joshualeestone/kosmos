---
pre_challenge: true
method: challenge-loop
branch: gifshots-11478
diff_hash: e5847cb0d59f568ac8f0b7f1325ee614c0b243e12b5212285d608ac564da13fe
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T06:49:57Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 19 (1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 14 NITs)
**Fixed:** 5 actionable (1 BLOCKER, 4 WARNINGs), plus 8 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:597 -- one differing crop passes (the still-to-decoded swap) --> FIXED (04f38fc27c): three distinct crops required
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:586 -- crops not evenly spaced, a 1.0 s loop can alias, frame re-read per crop --> FIXED (04f38fc27c): card.screenshot(), frame read once, five frames of 0.23 s
- [NIT] BoardClient.swift:2440 -- sample text not what gifs.js writes --> FIXED (04f38fc27c)
- [NIT] BoardClient.swift:2259 -- sampleGIFID inside the UIKit-only block --> FIXED (04f38fc27c)
- [NIT] BoardClient.swift:2257 -- comment said bar, code draws a square --> FIXED (04f38fc27c)
- [NIT] DesignShotsUITests.swift:578 -- the wait's comment unclear --> FIXED (04f38fc27c)
- [NIT] gifshots-11478.md:22 -- name row is about 54 pt, not 60 --> FIXED (04f38fc27c)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [BLOCKER] DesignShotsUITests.swift:576 -- KVC predicate "frame.size.height" on an XCUIElement likely throws --> FIXED (0b477782e5): a block predicate reading card.frame
- [NIT] DesignShotsUITests.swift:588 -- a card still moving would count as motion --> FIXED (0b477782e5): frame compared before and after

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (both on lines the iteration 1 and 2 fixes wrote; both were real code findings, fixed in code)
- [WARNING] DesignShotsUITests.swift:597 -- a moved card fails with "did not move", the wrong cause --> FIXED (e31551893d): stillness() says which check failed
- [WARNING] DesignShotsUITests.swift:592 -- a clipped element screenshot would misalign the crop --> FIXED (e31551893d): the card asserted hittable and inside the window first
- [NIT] BoardClient.swift:2439 -- size 6144 is not the drawn GIF's real size (left: cannot be measured without a Swift build)
- [NIT] DesignShotsUITests.swift:566 -- comment says bubble width, only height asserted --> FIXED (e31551893d)
- [NIT] gifshots-11478.md:27 -- the retry margin is several seconds, not one --> FIXED (e31551893d)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] DesignShotsUITests.swift:588 -- "wholly on screen" does not rule out the composer covering the card's bottom
- [NIT] DesignShotsUITests.swift:584 -- the width half does not separate inline from a file row (both fill the bubble); only the height does
Converged at iteration 4 on the pre-rebase branch.

#### Iteration 5 (after the rebase onto 102917fc4e, and the caption typing fix as its own commit d1c20567d6)
**Reviewer model:** sonnet (whole branch: the rebase join, the count 23, and the key-by-key caption typing)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] DesignShotsUITests.swift:788 -- the cause of the "S"-only flake is not established; per-key typing could hide a drop only at full speed (that is #10145's question, as ComposerSendUITests says)
- [NIT] AttachedPreviewUITests.swift:80 -- typeKeyByKey is copied into two classes and is near ComposerSendUITests.typeSteadily; one shared helper would stop them drifting
- [NIT] DesignShotsUITests.swift:769 -- stillness() returns nil on motion, so the name reads backwards at the call
**Converged** -- no new actionable findings. (The same typing change was reviewed in iterations 4 and 5 of the captionshots-10470 branch, where its two weaker forms were found and replaced.)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/KosmosUITests/DesignShotsUITests.swift:597 | BRANCH | One differing crop passes | FIXED | 04f38fc27c |
| 2 | 1 | WARNING | ios/KosmosUITests/DesignShotsUITests.swift:586 | BRANCH | Crops alias a 1.0 s loop | FIXED | 04f38fc27c |
| 3 | 2 | BLOCKER | ios/KosmosUITests/DesignShotsUITests.swift:576 | BRANCH | KVC frame predicate throws | FIXED | 0b477782e5 |
| 4 | 3 | WARNING | ios/KosmosUITests/DesignShotsUITests.swift:597 | SELF | Wrong cause on a moved card | FIXED | e31551893d |
| 5 | 3 | WARNING | ios/KosmosUITests/DesignShotsUITests.swift:592 | SELF | Clipped screenshot misaligns crop | FIXED | e31551893d |

### NITs (non-blocking, across all iterations)
- [NIT] BoardClient.swift:2439 -- sample size 6144 not measured (iteration 3, left)
- [NIT] DesignShotsUITests.swift:588 -- composer could cover the card's bottom (iteration 4)
- [NIT] DesignShotsUITests.swift:584 -- width half of the inline check does not discriminate (iteration 4)
- Eight more fixed in iterations 1 to 3, listed above

### Strengths (across all iterations)
- The sample GIF goes through the production path a downloaded GIF takes (keepsWholeGIF, keepGIFPicture, gifShape, drawsGIFInline, GIFFrames), so the shot tests real drawing code (iterations 1 to 4)
- Three distinct crops rule out a frozen card, which can show at most two images (iterations 2 to 4)
- Everything new is debug or sample-gated; release behaviour is unchanged; the class count 19 is right (iterations 1 to 4)
