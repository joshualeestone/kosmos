---
pre_challenge: true
method: challenge-loop
branch: giphy-10648b
diff_hash: aaa20d18177adfbb63b53d67e36f05388819c0d70af55b3f3875924f8c0702a6
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T13:53:47Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (round 4, Opus: no blocker, no should-fix)
**Total findings:** 9 actionable (0 BLOCKERs, 9 WARNINGs, 0 CONVENTIONs), 15 NITs
**Fixed:** 8 | **Deferred:** 1 | **Asked (awaiting user):** 0

Final gate: server.gifs-10648.test.js + web.theme.test.js 35/35, browser-check index tests 60/60, both browser-check
gates rc 0, and the queued browser checks render-composer-giphy-10648, render-plus-blue-1615 and
render-plus-gutter-4542 all passed (12-11 07:38 CST). Each new unit test fails on the code before it (controls run).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] render-composer-giphy-10648.js: the attribution and contrast checks passed on hidden text alone, and nothing exercised the creator line --> FIXED (450715fcd6: one mark drawn and loaded; right mark per theme; creator shown, cleared on Shuffle; contrast includes it)
- [WARNING] server test: the Send route was tried with only three names --> FIXED (450715fcd6: every bad name through /gif)
- [WARNING] userOf allowed "." and a leading "-" (a web address, an instruction-like name) --> FIXED (450715fcd6: letter or digit first, no dot); the accepted risk is written beside it
- [NIT] alt="" with aria-hidden is redundant --> kept (harmless)
- [NIT] .vh inside an unpositioned paragraph --> taken (position: relative)
- [NIT] dark rules, stale state, old text format --> confirmations, no change

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] the creator credit is board-side only; the coordinator sends none --> DEFERRED (by design: relay change after the relay line reopens; PR body says Addresses, card stays open)
- [WARNING] the check never proved what Send carries --> FIXED (b976f1bb1d: no creator for a GIF without one, the shown GIF's creator otherwise)
- [WARNING] contrast measured on visually hidden words --> FIXED (b976f1bb1d: only the visible lines)
- [WARNING] the opaque light-ground mark on Kosmos+ navy --> FIXED (b976f1bb1d: body.plus-active shows the dark-ground mark)
- [NIT] "GIF: cat by josh by name" ambiguity --> taken ("(by name, Powered by GIPHY)")
- [NIT] a name can still spell an instruction --> taken (noted in the comment)
- [NIT] theme restore, marks while loading --> no change needed

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] the plus-active rules had no check --> FIXED (565d44d6b4: three plus-active arms)
- [WARNING] a failed picture's credit had no check --> FIXED (565d44d6b4: b0 names a creator; the credit must hide)
- [NIT] decode before reading the marks --> taken (565d44d6b4)
- [NIT] Send trusts body.user --> accepted, written beside userOf
- [NIT] CSS specificity --> confirmation

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] "__" in a name renders bold in the room --> taken (808c8bedc2: refused, test added)
- [NIT] markIn resets to light --> taken (comment: the check runs light throughout)
- [NIT] the opaque light mark on the card surface --> left to the design shots

### Converged
Round 4 found no blocker and no should-fix. The later commits after round 4 are the gate trailers (an empty commit), the
design-shots screen entry (docs/browser-checks/mobile-shots.js: a creator in the stub and a Kosmos+ screen) and this
plan; none changes product code.

Restamped after Mona Lisa's design approval: one CSS line (margin-left: -5px on .gif-mark-dark, her optional nit), theme and gif tests 35/35, both gates rc 0.
