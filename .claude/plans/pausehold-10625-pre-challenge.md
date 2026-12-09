---
pre_challenge: true
method: challenge-loop
branch: pausehold-10625
diff_hash: 6cc82309da4d7085558fbe411b32e4489d55e83b0a7455ed8b008352282692c9
validation: cli.unhold-owner-7407 16/16 (the new #10625 test fails on main: main answers 'It stays with otto.'), cli.task-hold-4771 15, tools.windows-kosmos-cli-570 69, cli.task-list-state-5705 7, cli.task-show-8202 9, engine.reachable 8; all 128 test files reading the hold or pause wording pass
subdir_audit: passed
timestamp: 2026-12-09T23:32:58Z
iterations: 2
converged: true
---

#### Iteration 1 (Opus, blind, whole branch)
- Cause confirmed: only tasks.setOnHold sets onHold true (engine/tasks.js:2020); nothing in pause or resume
  (engine/projects.js), holdstale, the Assigner or holduntil re-applies a hold.
- [IMPORTANT, fixed] "nothing moves on it until the project is resumed" overclaimed: a pause stops nudges and hand-outs
  only (as iOS TaskPageLogic.swift:281 says), and beside "It stays with otto" it told the agent it could not work the
  task. Now: "Its project is paused, so Kosmos will not nudge anyone about it or hand it out until the project is
  resumed." The list sentence reads "Task lists mark it [project paused], not [on hold]."
- [NIT, fixed] task show's "project paused: it waits for its project to be resumed" had two colons and two "project"s:
  now "waiting for its project to be resumed (not on hold itself)".
- [NIT, accepted] A built task in a paused project prints [built] before [project paused]; the sentence names the
  paused mark, which that row also carries.
- Checked fine: every unholdNextWords branch (no doubled pause, the assign line kept in both CLIs, no quote or
  backslash for install/kosmos's sed, the person's hold refused before this runs); the list mark has no other reader
  (page, iOS, agent guides, markwords).
- Follow-on: the five affected test files pass (16, 9, 15, 69, 7).

#### Iteration 2 (Sonnet, blind, whole branch)
- CLEAN. Every changed sentence states only what is true; no em dash in the added lines.
- unholdNext: a closed, missing or unpaused project returns the board's sentence unchanged; the ASSIGN ending is kept
  so both CLIs still print the assign command; an empty sentence becomes the two pause sentences; any error returns the
  sentence, so a done unhold never becomes a refusal.
- The #10625 test fails on main (main answers "It stays with otto."); its CONTROL resumes the project and checks the
  stored hold is off. No test or code still expects the old phrases.
- Windows parity: both CLIs print [project paused] for an unbuilt task held only by its paused project; task show
  reads the shared engine/tasklist.js.
- Seven affected files pass: 16, 15, 7, 9, 69, 4, 9.
