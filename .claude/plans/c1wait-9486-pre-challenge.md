---
pre_challenge: true
method: challenge-loop
branch: c1wait-9486
diff_hash: 5689289dc5a4a73ad14762add6b2f80e16a314bc8f1a75f3fb60c76c4ce1fb91
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T11:24:46Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 10: the class-1 auto-handle plans on the shared reading and confirms afresh before acting.
Three blind rounds; round 3 found no bug.

#### Iteration 1: 1 SHOULD, 2 NIT, fixed in 086235d142
- [SHOULD] the operator brake was not asked again after the wait: it is now, beside the live-execution gate.
- [NIT] an escalation could log "left red" on a dialog answered in the last 20 s: escalations are confirmed too.
- [NIT] the never-asked confirm test could pass without the change: a positive arm added.

#### Iteration 2: 1 SHOULD, 1 NIT, fixed in 5a15d24830
- [SHOULD] nothing pinned the gate and brake AFTER the wait: pinned, with a control.
- [NIT] a test title named only restarts.

#### Iteration 3: no bug; 3 NIT, fixed
- [NIT] the log took arm/prompt from the old reading: now from the confirming card.
- [NIT] the server comment and the sweepOnce docblock did not name confirm or escalations.

#### Checked and found sound
- The held-by-move wait comes before confirm; no attempt is recorded on a wait; pruneAttempts is unchanged.
- One safeRoster per tick at most; class1Busy is cleared in finally; the reading's wait is bounded by its ceiling.

#### Controls run by the author
- confirm switched off: the fresh-card test fails. Escalation confirm removed: its test fails.
- The re-asked brake removed: the server pin fails.
