---
pre_challenge: true
method: challenge-loop
branch: photomark-10471
diff_hash: 827470b0acebd3d3459035e7bb6fe25165fee51610a580c14843dc896009b602
validation: local only (after the 12-11 rebase: the seven attachment test files 147/147; all 30 ios/LogicTests runners exit 0; the simulator build is CI's)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-11T06:52:46Z
iterations: 10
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

## Untested (needs an iPhone)
Each stroke is one Undo; draw, Clear, Undo restores; turning the phone mid-drawing keeps the marks on the photo; a
shake, a three-finger undo or Cmd-Z changes nothing; VoiceOver speaks the failure on Done and on a retry; no state
warning in the console.
