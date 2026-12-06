---
pre_challenge: true
method: challenge-loop
branch: typelock-9486
diff_hash: 94eb0e21ec66efc79109f295c088b5a040be251552485387c81c4db9e0397c64
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T13:19:14Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 15: deliverAsync's line pastes into the agent's pane off the board's thread.
Two blind rounds; round 2 found no bug.

#### Iteration 1: 1 SHOULD + 1 NIT, fixed in dbfe70107b
- [SHOULD] execFile throws synchronously on some arguments (a NUL byte): it rejected where tmux() reads never-started.
  Caught; a NUL test arm added.
- [NIT] the timeout outcome (ran, no answer: UNCONFIRMED) was unpinned: pinned with a 7 s fake tmux.

#### Iteration 2: no bug

#### Controls run by the author (each turned a test red)
- pasteWireAsync throwing: 23 existing deliver tests red · the async path pasting synchronously · an exit read as
  never-started · the buffer clean-up dropped from the shared steps (needed its own pin) · the throw not caught

#### After CI (12-05): engine.reachable.test.js (#265) refused a test-only export on Windows shard 3; excused by name with its reason, the sibling pattern. The guard passes locally (8/8); the CI red was its control.
