---
pre_challenge: true
method: challenge-loop
branch: photomark-10471
diff_hash: 30be5ee332902f61ce0f673eb3080017efb584305294488fec221df38796c579
validation: local only (12-11 07:4x after rounds 11-12: ios/LogicTests run.sh 3171/3171, ChatFiles.swift parses; the simulator build is CI's)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-11T13:39:06Z
iterations: 12
converged: true
---

## [CHALLENGE-LOOP] Summary
Eight blind rounds, alternating Opus and Sonnet. Round 8 found no BLOCKER or MAJOR. Each round's decisions are in
`.claude/plans/photomark-10471.md` ("Decided in review N").

#### Iteration 1 (Opus)
BLOCKER: a copy of a marked copy hid the real photo from the agent's note. Fixed (marksFor links to the photo itself;
wireNote never takes a copy as an original). Five MINORs fixed (two copies name the photo once; marks follow a resized
canvas; one dismissal; VoiceOver can draw; tests for agent scope, scope mismatch, the chain, the row).

#### Iteration 2 (Sonnet)
MAJOR: the canvas could scroll under the marks. Fixed. MINORs fixed (one scale per resize, Done once, only a picture is
a marked copy, a literal control). Its probe: 3000 plain lists, old and new wireNote byte-identical.

#### Iteration 3 (Opus)
MAJOR: the canvas shared the window's undo manager with the composer's typing. Fixed (its own manager). Undo after
Clear, a fixed-height failure line, wording.

#### Iteration 4 (Sonnet)
MAJOR (unsettled without a device): whether PencilKit's strokes reach that manager. Made Undo independent of it.

#### Iteration 5 (Opus)
MAJOR: the mixed Undo of round 4 could lose a mark. Fixed with the sheet's own tested history (Board.MarkHistory).

#### Iteration 6 (Sonnet)
MAJOR: a stroke not yet reported was lost on a resize, Clear or Undo. Fixed (catchUp, one step per stroke, tested).

#### Iteration 7 (Opus)
No BLOCKER or MAJOR; ready. Four MINORs fixed (bounded catch-up, a held-history test, PencilKit keeps no undo steps,
announcement after the tap).

#### Iteration 8 (Sonnet)
No BLOCKER or MAJOR; ready. Three NITs recorded in the plan.


### After the rebase onto main (12-11), which brought in #10470's captions

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 5 NITs
- [WARNING] in the pair bracket the copy's caption read as the original's --> FIXED: each caption beside its own file, saying whose
- [WARNING] no arm where captions and marks meet --> FIXED: both, one, a second copy, a copy alone, a plain file; mutant red
- [CONVENTION] the plan did not record the rebase --> FIXED
- [NIT] x5 (Mark at the file limit, the epoch read at Done, a marked copy not via namedFile, old copy-to-copy records, MarkHistory.forget) --> DEFERRED: recorded in the plan

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] "Adding a marked copy" is said before a refusal --> DEFERRED: every refusal sets the attach line (BoardClient.swift 1208 for the cap, 1282 for an upload failure); the only silent returns are a stale account or a newer attempt
- [NIT] x3 (namedFile for a desktop copy, a ] in a name, the preview's resolution) --> DEFERRED: as designed or not new

#### Iteration 11
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- Scope: the port of the markphoto-10471 findings (Mark not at the file limit, not on a marked copy).
- [WARNING] the marked copy can fill the last place, which hid Mark and took its full-screen sheet, so the preview did not close --> FIXED: the button stays while marking and after Done
- [WARNING] hiding Mark under VoiceOver contradicted the sheet's own VoiceOver design (review 1) --> FIXED: VoiceOver keeps Mark
- [NIT] x2 (the VoiceOver comment, a user's own " (marked).jpg") --> FIXED with the above / DEFERRED: as intended, now written down

#### Iteration 12
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] a copy whose name the Mac cut past 160 characters loses " (marked)" and offers Mark again --> DEFERRED: a copy of a copy, as every copy could before this port; the limit is written beside isMarkedName
- [NIT] the keep-while-marking comment overstated the Cancel path --> FIXED: reworded
- [NIT] x2 (offerMark defaults to true; no test for the view condition) --> DEFERRED: both callers pass it; view code, review only

## Untested (needs an iPhone)
Each stroke is one Undo; draw, Clear, Undo restores; turning the phone mid-drawing keeps the marks on the photo; a
shake, a three-finger undo or Cmd-Z changes nothing; VoiceOver speaks the failure on Done and on a retry; no state
warning in the console.
