---
pre_challenge: true
method: challenge-loop
branch: markerseed-9884
diff_hash: b0215f97fd5f0ae137a9db3a6ebe131643c80ef1c1a338d71b1a6bd53d1a32d2
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T12:47:26Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9884. Two blind rounds (Opus, then Sonnet), each over the whole branch against origin/main. Round 2 found no BLOCKER, WARNING or CONVENTION: converged. 3 findings, all NITs: 2 fixed, 1 kept.

The branch: a record readStartedRecord builds from the in-flight marker is tagged, and lastAttemptView re-reads the disk on every view while it holds that record, so the install.status for that start replaces it (a failure shows, a success clears it). The tag is stripped from the served view. Every other record is unchanged.

Validation: pre-PR selection on the final head 704d1c0462, 116 files, 1519 tests, 1483 pass, 0 fail, 36 skipped (platform skips); no shell guards selected. Mutation: removing the re-read turns 3 of the 4 tests in engine/update-markerseed-9884.test.js red.

#### Iteration 1 (Opus): 2 NIT
- [NIT] Test 1 passed without the change (the cached record gave the same answer). Fixed: a later marker written between views must be seen on the next view.
- [NIT] The comment did not say what happens when the marker goes with no status for its start. Fixed: it falls back to an older record, another start stamp the overlay does not count.
- Outside the diff: the overlay's failed-before-done order, which is #9881, PR #9886.

#### Iteration 2 (Sonnet): 1 NIT
- [NIT] While a marker has no status, each status poll reads install.status twice and the marker once. Kept: negligible, and a board holding no record already reads the disk each poll; the reviewer asked for no change.

Checked by both rounds and clean: every assignment of lastAttempt replaces it with an untagged object (presses, refusals, rollback, attempt end, resetCache); identity checks never meet a tagged record; startedStamp reads only a press's own record; Windows still falls through to windowsStatusRecord; setup.sh and install/kosmos write the status before removing the marker.
