---
pre_challenge: true
method: challenge-loop
branch: rotaterig-5744
diff_hash: 7126f7fe0cbee0daba184c861e57e5eab391fdb1b8241cff8cc75fa059bc155a
validation: local (the rig itself: FEDPROOF_ROTATE=1 42/42 and default 30/30 on the review 2 fixes, 42/42 again on d78b7d59c3 after the rebase onto main; yarn test:pre-pr exit 0 before the rebase); the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-05T07:18:44Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 (one blind reviewer at a time, each a fresh agent given the diff and what to hunt for, not my conclusions)
**Converged:** Yes. Round 3 raised no BLOCKER and no SHOULD-FIX.
**Findings by round:** round 1: 3 SHOULD-FIX; round 2: 1 SHOULD-FIX, 7 NIT; round 3: 3 NIT. No BLOCKER in any round.

### Per-Iteration Breakdown

#### Iteration 1 (3 SHOULD-FIX)
The refusal in R2 was recognised by its sentence, which other refusals share; "a day passes" could pass with no wait moved; the key folder was deleted without checking it was inside the sandbox; R3 allowed up to three runs. Fixed: the refusal is read from the run's own flags (waiting with epoch 2 pending), the wait must really have been kept and moved, the delete is refused outside the sandbox, and R3 is one run.

#### Between rounds: control B found a defect the review had not
With the write of K's wait switched off, the run failed (38 of 42) but the check "a day is made to pass" stayed green: it matched a line printed whether or not the write happened. Fixed: the child reads the state back. With the fix the same control is 37 of 42, that check red.

#### Iteration 2 (1 SHOULD-FIX, 7 NIT)
The plan's Change section still said "up to three backup runs". Fixed, with four nits: the sandbox check follows links, the two read-only database reads wait on a busy coordinator, a comment no longer calls the staged loss a new install, the watchdog note counts the new mode. Two nits became lines under Not proven. One (a copied block of seven lines) was left.

#### Iteration 3 (3 NIT)
One check cannot go red against this fake bucket while the client keeps its no-overwrite header; a refused delete would not stop R2 and R3; a kept rotate run leaves a reader handoff that no longer opens. All three are written in the plan as known limits; none can make a failure read as a pass.
