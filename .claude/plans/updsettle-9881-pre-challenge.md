---
pre_challenge: true
method: challenge-loop
branch: updsettle-9881
diff_hash: e717e43fee0570451f68203e17eef9403812c9bd8be62678e38a7a9d4f88e987
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T12:12:23Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9881. Four blind rounds, alternating Opus and Sonnet, each over the whole branch against origin/main. Round 4's one WARNING is round 1's concern (a failure after the new board starts is hidden), deferred to #9884; no new finding: converged. 7 findings: 3 fixed, 1 fix reverted by a later round's BLOCKER (fixed), 3 deferred or dropped with reasons.

The branch: updateVerdict lets a board back on another version read done when this press's attempt record ended with no exit code. The only record that can make that pair is the install-started marker, which the new board reads while setup.sh is still finishing. A real non-zero exit still outranks a changed version (#553 pin unchanged).

Validation: pre-PR selection on the final head c2fc535d04, 536 files, 4354 tests, 4353 pass, 0 fail, 1 skipped; no shell guards selected. Mutation check: putting back the old failed line turns the #9881 test red (6 pass, 1 fail).

#### Iteration 1 (Opus): 1 WARNING, 1 NIT
- [WARNING] Plain done can hide an installer really stopped after it started the new board (setup's later steps never run). Fixed in round 1 with a cut-off verdict; that fix was reverted in round 3 (below). Deferred to #9884: the record cannot tell a stopped installer from a finishing one.
- [NIT] The other-press assertion could not fail on this change. Fixed: aimed at a no-code record of another press with the version unchanged (waiting).

#### Iteration 2 (Sonnet): 2 WARNING, 1 NIT
- [WARNING] The cut-off sentence would show on every healthy Linux update if the shell is always killed. Superseded by round 3's BLOCKER; the sentence is gone.
- [WARNING] The cut-off arm ignored rollback and Windows. Fixed then (guard and controls), and removed with the sentence in round 3.
- [NIT] No rollback or win32 control for the new sentence. Fixed then, removed with it.

#### Iteration 3 (Opus): 1 BLOCKER, 1 WARNING
- [BLOCKER] "the update stopped before it finished" is false on the ordinary path: the new board reads the marker as interrupted while setup.sh is still on its last steps, and caches it (seedFromDisk runs once). Fixed: cut-off removed; the pair reads done, as the card asked. #9881 comment retracts the earlier decision; #9884 retitled to the caching.
- [WARNING] The verdict test builds the record by hand, not through readStartedRecord. Kept: the test now documents the record as readStartedRecord makes it (its because text); an engine-level test belongs with the engine change in #9884.

#### Iteration 4 (Sonnet): 1 WARNING
- [WARNING] setup.sh failing after the new board is up still serves the cached no-code record, so the overlay reloads as done and the failure is hidden. Duplicate of round 1's concern; deferred to #9884 (comment added there: re-read install.status while the cached record has no code).

## Deferred
- Engine caching of the marker record and the hidden late failure: #9884, claimed by Ice Cream Kitty.
