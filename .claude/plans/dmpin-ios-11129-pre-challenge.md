---
pre_challenge: true
method: challenge-loop
branch: dmpin-ios-11129
diff_hash: 31653ae3a378b23b2b5a086e8f1efe66ca775f1f77a1ee2f36f939850c4fde6f
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T08:17:36Z
iterations: 14
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 14
**Converged:** No. The loop stopped at the fleet's standing 8-round limit for one branch, plus the whole-branch reads that the same rule requires after each later change (rounds 9 to 14). No round from 8 on found a BLOCKER, and round 10 found no WARNING. Its two WARNINGs (the pin race rules have no executable test, and VoiceOver focus assumes the button is drawn one turn later) were filed as kosmos#11146 and are built on branch dmpinrace-11146, which is stacked on this one and goes in next.
**Total findings:** 2 BLOCKERs, 25 WARNINGs, 7 CONVENTIONs (3 of them checks that found no fault), 61 NITs
**Fixed:** 2 BLOCKERs, 16 WARNINGs (one of them in part), 2 CONVENTIONs in the plan | **Deferred:** 4 WARNINGs and 1 CONVENTION to kosmos#11146; 5 WARNINGs judged not an issue, each with its reason below; NITs kept are named in the plan | **Asked (awaiting user):** 0

Reviewed stacked on Renet Tilley's iospins-11129 (PR #11137, the room half of kosmos#11129). After #11137 merged at 7666789fcc, this branch was rebased onto main with `--onto`, so only its own 9 commits moved. Every added and removed line is the same as before the rebase (diff of the two diffs' changed lines: identical), so no line needs a new round. After the rebase, validation found one guard this branch had not met: server.ios-routes-6838.test.js refused BoardLogic's dmPinPost, whose URL is built away from the request. A SITES entry now declares both routes and checks dmPinPost's two callers (bb9c4daf58). A mutant that changes the unpin route fails it, and round 9 read the whole branch after that commit. Re-checked on main: typecheck of all 97 app sources rc 0, logic suite 3,349/3,349, room suite 1,446/1,446, and the validation below.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [BLOCKER] ios/LogicTests/main.swift: the logic section reads the board's pin words from this tree's web/index.html, which carries them only once #11128 merges --> FIXED in the plan's merge order (#11137, #11128, then this), and run against main's page, which now has them (261c98ab8f)
- [WARNING] ios/Kosmos/ChatView.swift: a Mac without #11128's routes is still offered Pin --> FIXED: Pin waits for a fresh read that carried the pinned key, Thread.pinKnown (261c98ab8f)
- [NIT] files bubble VoiceOver list lacks Pin --> FIXED (261c98ab8f); design-shot query too broad --> FIXED, found by identifier (261c98ab8f); earlier names shown raw and Debug goTo sharing --> kept, reasons in the plan; sampleDMPin comment --> FIXED in iteration 2

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION (a check that found no fault), 3 NITs
- [WARNING] togglePin rings a row a search hides --> FIXED: only among the rows drawn (d5084ccd32)
- [WARNING] pinGoTo not reset on another account or computer --> FIXED (d5084ccd32)
- [WARNING] a refusal overwrites the composer line --> FIXED IN PART: a later pin that works takes away only a line the pin put there. A refusal still replaces a line already showing (round 8 raised it again as a NIT; kept)
- [NIT] sampleDMPin used in release --> FIXED, renamed localDMPin (d5084ccd32); the long-`at` status and exact-text wiring checks --> kept

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] pin state survives an in-place change of agent --> FIXED: resetPin on agent change, and answers for another agent dropped (c4102f1c89, 2120c807cb)
- [WARNING] VoiceOver focus lost when Unpin or Undo goes away --> FIXED: focus moves to Undo and back to Unpin (c4102f1c89)
- [NIT] Unpin before a fresh read, a second pin in flight, an Unpin answered after a newer pin --> FIXED (c4102f1c89); sample unpin compares only `at`, cleared:false wording --> kept

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION (a check that found no fault), 4 NITs
- [WARNING] the strip sizes itself from a height not yet measured --> FIXED: lines at their own height, a capped scroll only once they measure taller (0ea04dcf94)
- [NIT] ui-sample.sh count, exact-text checks, device-clock setAt fallback, goTo shadowing --> kept (the count is resolved with the stack, see the plan)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] the hide reset on a Group runs on every swap of the strip's two forms --> FIXED: on a VStack that exists only while the strip is shown (6d58ea9f80)
- [NIT] FIRSTPAGE sample read drops the pin --> FIXED (6d58ea9f80); the plan's kept-copy reason --> FIXED (6d58ea9f80); strip line order --> left to the design review (Mona Lisa); files-only excerpt, strip above a refusal --> kept

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] busy flags cleared before the answer is known to be for this conversation --> FIXED (9a20c8cd91)
- [WARNING] an Unpin whose strip a read already emptied offers no Undo --> FIXED (9a20c8cd91)
- [NIT] silent second Pin, strip above a refusal, exact-text checks, plan line order --> kept

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] (measured) `asked.session == agent.session` can never fail, since a task's copy of the view keeps its agent --> FIXED: a generation, dmPinGen, that resetPin bumps (b89d1cac9c)
- [WARNING] (measured) the check for it only counted the text --> FIXED: the check names the generation and refuses the old comparison; a mutant with the bump removed fails exactly that check (b89d1cac9c)
- [NIT] refused Undo waits for the next poll, strip above a refusal, silent second Pin --> kept

#### Iteration 8 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 6 NITs
- [WARNING] the race rules for applyPin, unpinShown, undoUnpin, pinChanged and expireUndo have no executable test --> DEFERRED to kosmos#11146, which moves them into BoardLogic as pure functions with behaviour tests (branch dmpinrace-11146)
- [WARNING] VoiceOver focus is set one turn later whether or not the button is drawn --> DEFERRED to kosmos#11146 (focus waits for a drawn copy of its button)
- [CONVENTION] the view-wiring checks match single lines --> DEFERRED to kosmos#11146, whose checks embed whole function bodies for the race code
- [NIT] silent second Pin, composer line overwrite, strip above a refusal, pinned-by contrast, FlashRing clipping, plan test wording --> kept; contrast and the ring are for the CI design shots

#### Iteration 9 (whole branch, after the routes-guard fix)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
- [WARNING] (reasoned) a read whose pin is turned away still keeps its ETag, so the follow-up read can get 304 and the strip keeps the phone's own pin until the conversation changes --> DEFERRED to kosmos#11146 by the 8-round rule (recorded on the card)
- [CONVENTION] the plan's merge-order note still said the words check fails as stacked --> FIXED (25d8e9c8f2, plan prose)
- [NIT] `at` counted in graphemes where the server counts UTF-16 (equal for ISO times), `UIScreen.main` as the first-pass fallback, a refused Undo left live as the board leaves it --> kept

#### Iteration 10 (whole branch, after the design ruling's gap)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
- The commit it read: Mona Lisa's ruling on PR #11160 asked for 8 pt of plain chat background above the strip, after its card, only under the banner or the diagnostics line (81a918b4a6). The logic suite checks the order and the condition, and two mutants (the gap inside the card, the search-bar exception dropped) each fail that check. Mona said yes to the gap at 02:13.
- [NIT] a files-only fallback pin shows no words until the next read, `UIScreen.main` fallback, Debug goTo shadowing, an Unpin answered under a re-pin of the same message waits for the next read, exact-text wiring checks --> kept (the plan records them)

#### Iteration 11 (whole branch, after CI's red UI jobs on 3308d39066)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
- The commits it read: CI run 49495936069 failed SendMovesOnce (a settling send moved 4 pt, 363 to 359) in both shards, plus EndPull, LongPressKeyboard and TableBubble in one. The first suspect, the chat's height kept in @State, moved to a reference box (6d5b3de5cb).
- [WARNING] (reasoned, matched to the measured 4 pt) the FlashRing overlay, a stroke padded 4 pt outside, sat on every bubble even with no pin --> FIXED: the ring exists only while on (be30c8ea7d)
- [WARNING] (reasoned) every sample read set pinKnown, so every sample long-press sheet gained a Pin row (fits LongPressKeyboard) --> FIXED: only KOSMOS_SAMPLE_DMPIN=1 takes pins; a mutant restoring it fails its check (be30c8ea7d)
- [WARNING] the first read from an updated Mac redraws the chat once --> NOT AN ISSUE: once per open, not per send
- [NIT] the cap lags a height change (comment now says so), the ring's shape, goTo shadowing, kept whole words, the wiring check is source text --> kept

#### Iteration 12 (whole branch)
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 3 WARNINGs, 2 CONVENTIONs, 3 NITs
- [BLOCKER] round 11's gate left testADirectMessageSheetWithPin looking for a Pin row its launch no longer offers --> FIXED: it launches KOSMOS_SAMPLE_DMPIN=1, and a logic check refuses any shot that looks for Pin or the strip without it; a mutant dropping the variable fails it (c628a6fec6)
- [WARNING] the ring's empty ZStack is still on every bubble --> NOT AN ISSUE: an overlay cannot change its view's frame, it draws nothing while off, and main's room bubble carries an always-present overlay of the same shape; a conditional modifier would change the bubble's identity on each flash
- [WARNING] the once-per-open redraw --> NOT AN ISSUE, as in round 11
- [WARNING] the strip's height in @State redraws the chat --> NOT AN ISSUE: only while a pin or Undo is shown
- [CONVENTION] the plan did not name the sheet shot --> FIXED (c628a6fec6); [CONVENTION] the sample's pin is not written back to the kept copy --> NOT AN ISSUE: sample reads are never kept
- [NIT] a weak "file was read" check --> FIXED; others kept

#### Iteration 13 (whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] two comments each named the cause of CI's 4 pt move, which no run has told apart --> FIXED: both claims deleted, the reasoning kept in the plan (0df95a7aaa)
- [WARNING] a long decision opened in the strip draws uncapped for a frame before the scroll takes over (a chat with a pin only) --> DEFERRED past round 8 to kosmos#11146 (comment of 2026-12-15)
- [NIT] the cap and the keyboard, Debug goTo, Thread's Equatable, a counted check --> kept

#### Iteration 14 (whole branch, the last)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION (a check that found no fault), 4 NITs
- [WARNING] the sample-sheet shot would miss Pin if a kept copy of the chat drew first --> NOT AN ISSUE: a kept copy is written only by a real read (BoardClient.swift, the threadRead writer), and the sample read returns before it, so a sample run never has one
- [CONVENTION] the proof file is in the diff --> as the gate requires
- [NIT] a comment says "session" where the code checks the generation, a redundant Undo guard, grapheme count, whitespace-exact checks --> kept

### Measured at this head
Typecheck of all 97 app sources rc 0, logic suite 3,354/3,354, room suite 1,446/1,446, and validation passed at diff hash 31653ae3a378.

### Unmeasured
The strip's look, the jump to the message and VoiceOver focus are judged on CI's hosted Macs (design shots and UI tests). No simulator runs on the fleet Mac while Josh uses Kosmos.
