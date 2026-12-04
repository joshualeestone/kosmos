---
pre_challenge: true
method: challenge-loop
branch: markerseed-9884
diff_hash: a0a955bf52edf56ed1be6f3fad8bd6bf7fa04fc28b61d8275f24d69c319dcbdc
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T18:25:27Z
iterations: 3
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

#### Iteration 3 (blind, general-purpose, after the fresh-marker change asked for by Splinter 12:14)
The change: a marker younger than AUTO_STILL_RUNNING_MS with no status for its start is served with endedAt null (still finishing), so the OLD page that pressed Update (0.8.46, whose verdict is copied verbatim into the test from 14b09f3a94) says done on today's exact record instead of failed.
- No BLOCKER. Every reader of lastAttempt / updateAttempt checked (single-flight, externalInstallUnderWay, the nightly's identity check, startedStamp, server status, the page, iOS UpdatesLogic.swift): none misreads endedAt null on this record.
- [WARNING] accepted: a genuinely interrupted install with the board back within 30 min on the same version now reads did-not-take ("did not take ... still on X") instead of failed ("could not be started"); truer, and the same on every POSIX platform.
- [NIT] kept: an old interrupted record stays tagged and is re-read per status call (about three stats); cheap.
- [NIT] fixed: rebased onto current main (#9886's page); both verdicts pass.
- Mutations by the reviewer: origin/main's update.js fails 6 of 8; removing the re-read 6; removing the 30-minute bound 3; removing the -60 s bound 1; removing the tag strip 1.
- Red-first by me: the previous update.js fails 3 of the new tests.
- Windows: unchanged (no marker is written there).

Validation: pre-PR selection on bbe92c0dd7, 1524 tests, 1488 pass, 0 fail, 36 skipped; exit 0.
Converged: iteration 3 raised no blocker and its findings are fixed or accepted with a reason.
