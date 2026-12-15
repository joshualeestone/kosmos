---
pre_challenge: true
method: challenge-loop
branch: dmpinrace-11146
diff_hash: 2d3cae8a5a559c230ae1a073a6725c5e6121090dc2f14573848840862594576d
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T11:01:54Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. The loop stopped at the fleet's 8-round limit. Round 8, a whole-branch read, found no BLOCKER; its two WARNINGs stay on kosmos#11146, which stays open after merge for the VoiceOver check.
**Total findings:** 0 BLOCKERs, 13 WARNINGs, 2 CONVENTIONs (plus 2 notes that found no fault), 28 NITs
**Fixed:** 11 WARNINGs, 2 CONVENTIONs | **Deferred:** 2 WARNINGs, kept on kosmos#11146 (comment of 2026-12-15) | **Asked (awaiting user):** 0

Reviewed stacked on dmpin-ios-11129 (`dmpin-ios-11129...HEAD`). After #11160 merged (19caf0a50a) it was rebased onto main with `--onto`; its own 12 commits carry the same added and removed lines, so no line needs a new round. On main: typecheck of all 97 app sources rc 0, logic suite 3,366/3,366, room suite 1,446/1,446, and validation passed at diff hash 2d3cae8a5a55. The card came from #11129's last review rounds: its round 8 left the two warnings this branch was made for, and its round 9 added the third (the ETag rule, 9782e794a2).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] the strip's swap between plain lines and a scroll view rebuilds the button, so a single drawn flag is wrong --> FIXED: copies are counted (f824a414bb)
- [WARNING] a focus request that is never used waits forever --> FIXED: it stands for `Board.dmPinFocusWindow` (f824a414bb)
- [WARNING] the wiring check pinned only applyPin's first line, not the order of its two lines --> FIXED (f824a414bb)
- [WARNING] no case for an unchanged pin ending a waiting Undo --> FIXED, behaviour case added (f824a414bb)
- [NIT] a local named `shown` hid the view's own --> FIXED, renamed `now`; a comment claimed more than the code --> FIXED; word-for-word check of a one-line function --> FIXED in later rounds by embedding whole bodies

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] a used request stands for its whole window --> FIXED as a documented trade-off (the person moved away is brought back inside 1 s) (c75c058922)
- [WARNING] setting focus to a value it already holds moves nothing, and resetPin never cleared it --> FIXED: cleared before it is set, and in resetPin (c75c058922)
- [CONVENTION] the plan's Measured counts were not the head's --> FIXED (c75c058922)
- [NIT] a misplaced comment --> FIXED; a second queued set, one large check --> kept

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] pinShown set focus without clearing it first --> FIXED (bf3886ceb3)
- [WARNING] (measured) nothing checked the focus bindings --> FIXED: both buttons' modifiers asserted (bf3886ceb3)
- [NIT] applyPin pinned only in part --> FIXED, whole body (bf3886ceb3); the plan's mutant list --> FIXED; @State redraws and the window comment --> kept

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs (and 1 note that found no fault)
- [WARNING] a clear and a set in one main-queue turn may reach SwiftUI as one unchanged value --> FIXED: set `Board.dmPinFocusSet` (0.05 s) after the clear (4f1131850c)
- [WARNING] the focus check's loose substrings could not fail on order --> FIXED: whole function bodies and both buttons' modifier chains embedded (4f1131850c)
- [NIT] @State redraws, a missed onDisappear, the window timer --> kept

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] the field comment and the plan still said focus moves "on the next turn", which a reader could restore --> FIXED (0533160005)
- [NIT] the plan's "decides nothing itself" --> FIXED; each set tied to its request's token --> FIXED; the timing check could not fail on "well inside" --> FIXED; a possible double announcement --> recorded as unmeasured

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
- [NIT] @State redraws, a rebuild inside the window reclaims focus, the constants check, redundant state in DMPinApply --> kept

#### Iteration 7 (whole branch, after the ETag rule)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 4 NITs
- [CONVENTION] the plan did not describe `dmPinReadTag` and quoted an old count --> FIXED (d240979944, plan prose)
- [NIT] a duplicated wiring check, the constants check's wording --> kept; focus for a request of the same kind on a different pin, and the clear before a set releasing focus for a future caller --> recorded in the plan

#### Iteration 8 (whole branch, the last, after Mona Lisa's 4 pt ruling)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs (1 note that found no fault), 3 NITs
- The commit it read: open, the strip's wrapped words get 4 pt above and below, inside the line's 44 pt minimum (9a55acff5a); a mutant with the padding after the frame fails its check.
- [WARNING] (reasoned) no test runs the focus code, so nothing can fail on focus that never lands --> DEFERRED: kept on the card for the VoiceOver check on CI's hosted Macs
- [WARNING] (reasoned) `wantPinFocus` trusts the drawn count while a removed copy's onDisappear has not fired --> DEFERRED: kept on the card; bounded, since `pinShown` retries on the next copy
- [NIT] large accessibility text moves one line too (recorded in the plan), endsUndo with changed false, the plan's count of functions --> kept

### Measured
- Typecheck of all 97 app sources, 0 errors. Logic suite 3,361/3,361 and room suite 1,446/1,446 at 9782e794a2.
- Every mutant failed exactly its own check: the Undo-busy exception, the Undo offered on a same-message pin, the deadline never waiting, the generation not compared, an unchanged pin not ending a waiting Undo, `changed` tested first, a focus binding deleted, `expireUndo`'s arms swapped, pinShown's guard dropped, its clear moved below the set, its appear hook moved, and every read keeping its tag.

### Unmeasured
Whether focus lands under VoiceOver, and whether its announcement is cut short, needs VoiceOver on a device or on CI's hosted Macs. The card keeps that part.
