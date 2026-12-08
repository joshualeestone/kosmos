---
pre_challenge: true
method: challenge-loop
branch: photomark-10471
diff_hash: dd096bbb6111ad65d4a2aa0b9c10e2a93f9a7bf958ca76f4424fbea379666515
validation: local only (every engine/attach*.test.js and server.attachment*.test.js, 214/214; all 30 ios/LogicTests runners green, run.sh 3117/3117; simulator Debug build green); the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-08T11:03:39Z
iterations: 8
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

## Untested (needs an iPhone)
Each stroke is one Undo; draw, Clear, Undo restores; turning the phone mid-drawing keeps the marks on the photo; a
shake, a three-finger undo or Cmd-Z changes nothing; VoiceOver speaks the failure on Done and on a retry; no state
warning in the console.
