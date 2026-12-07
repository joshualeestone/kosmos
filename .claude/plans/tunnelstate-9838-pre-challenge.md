---
pre_challenge: true
method: challenge-loop
branch: tunnelstate-9838
diff_hash: 9f05edccf5816907ecb3f817a4271601bc2219a36de7e84a6001a8353e9046b6
validation: local (tools/pre-pr.sh through the queue on the fleet Mac, ended 2026-12-07 11:58:11 CST with rc 0 at fe2dcec3d6, the head before a clean rebase onto main (every changed line identical, compared); 143 test files and the gates, 2702 tests, 2685 pass, 0 fail, 17 skipped; CI runs the whole suite)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-07T18:12:32Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 (8, then 2 on a test change found by the pre-PR run; see the note below)
**Converged:** Yes. Round 8 found nothing; rounds 9 and 10 read only the later test commits, and round 10 found no BLOCKER or MAJOR.
**Total actionable findings:** 1 BLOCKER, 3 MAJORs, about 25 MINORs (plus NITs)
**Fixed:** all but two NITs, left on purpose: a long comment line (round 8, cosmetic, and changing it would be a line after the last read) and a temp-folder cleanup in the #6411 test that test-support/tmpscope already does (round 10).

Each reviewer was a blind subagent given the branch and its diff against origin/main, not my conclusions; Opus and Sonnet alternated. Every fix has a test whose mutation went red, run after the fix.

**Past the 8-round line, why:** after round 8 converged, the pre-PR run found native-app.cmdcomma-6411.test.js red: it pinned remote.js's old STATE_DIR line. The fix is a test change only, and an unread line after the proof needs a round (Splinter, 12-07), so it got one (round 9, which found a MAJOR in the new test) and one more for that fix (round 10). The product code was not changed after round 8.

### What was measured, and what was not

- engine/tunnelstate-9838.test.js, install.cloud-join-state-9838.test.js, install.retire-cloudstate-9838.test.js (the new files), and a sweep of 99 related test files (last: 2459 tests, 0 fail, 18 skipped), plus the pre-PR run above.
- The relay side (coordinator cloud-init makes /var/lib/kosmos-tunnel for kosmos, mode 700, and runs the installer as sudo -u kosmos) is relay branch tunneldir-9838, read for the owner rule.
- NOT measured: a real Kosmos Cloud box (none in reach); Windows (the rule is Linux only; elsewhere every answer is the old one, pinned).

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 1 BLOCKER
- [BLOCKER] the folder came from an environment variable that setup.sh exported into the units; any later setup.sh run not started from the board unit loses it, starts a second identity, and installBoard deletes the nightly units --> FIXED (redesigned: a rule read from the disk, engine/tunnelstate.js, that every process asks)

#### Iteration 2
**New findings:** 0 BLOCKERs, 2 MAJORs
- [MAJOR] a folder whose mode or owner later reads wrong sent the board back to an empty home and a second identity --> FIXED (a folder holding an identity is the answer whatever its mode, kept for the process)
- [MAJOR] any file in either folder decided --> FIXED (identity files only)
- [MINOR] the join could put the identity in the home silently --> FIXED (it stops with the reason); the uninstall's retire now asks the engine, bounded and tagged; STATE_DIR taken once per clear

#### Iteration 3
**New findings:** 0 BLOCKERs, 1 MAJOR, 3 MINORs
- [MAJOR] a folder this user cannot read counted as empty --> FIXED (only ENOENT/ENOTDIR is absent; unknown keeps the answer outside, not cached)
- [MINOR] the trust floor and coordinator pin did not pin their folder --> FIXED (trustkeys.KEEP and coordinator_pubkey count as state)
- [MINOR] the uninstall was silent when it could not ask --> FIXED (it says so)
- [MINOR] the join failed open when its check threw or said nothing --> FIXED (fails closed)

#### Iteration 4
**New findings:** 0 BLOCKERs, 0 MAJORs, 4 MINORs
- [MINOR] the join did not refuse an unreadable folder --> FIXED; [MINOR] a stray latch outside outranked an identity in the home --> FIXED (identity decides first); [MINOR] the uninstall note fired on a Mac --> FIXED (Linux only); [MINOR] a link holding state was unpinned --> FIXED (test)

#### Iteration 5
**New findings:** 0 BLOCKERs, 0 MAJORs, 4 MINORs
- [MINOR] another user, or root, was sent to the kosmos user's folder --> FIXED (the folder is its owner's alone); [MINOR] an unreadable home counted as empty --> FIXED; [MINOR] an older engine's uninstall was warned for nothing --> FIXED; [NIT] the rule-4 answer's not-kept choice had no test --> FIXED

#### Iteration 6
**New findings:** 0 BLOCKERs, 0 MAJORs, 1 MINOR
- [MINOR] the owner check read a link's owner, not its folder's --> FIXED (stat through the link); the uninstall asks the engine on Linux only; a comment claimed a write check that is not made --> FIXED

#### Iteration 7
**New findings:** 0 BLOCKERs, 0 MAJORs, 4 MINORs
- [MINOR] after a retire, rm -rf took only a link and left the retired key in the folder it named --> FIXED (the folder is emptied); [MINOR] the "could not check" note fired with no folder outside --> FIXED (its path read from tunnelstate.js's own line); [MINOR] the join blamed the folder outside when the home was unreadable --> FIXED; [MINOR] realInputs was unpinned --> FIXED

#### Iteration 8
**New findings:** none

#### Iteration 9 (the #6411 pin, a test change found by the pre-PR run)
**New findings:** 0 BLOCKERs, 1 MAJOR, 1 MINOR
- [MAJOR] the new pin checked pick() with made-up inputs, so a renamed variable or folder would have passed while the Mac app read another file --> FIXED (realInputs and stateDir checked against the real environment)
- [MINOR] AGENT_WORKFORCE_DATA with the override was unpinned --> FIXED

#### Iteration 10
**New findings:** 0 BLOCKERs, 0 MAJORs, 2 MINORs
- [MINOR] the rule's cache was cleared only when an assertion passed --> FIXED (finally)
- [MINOR] the temp folder is not removed --> NOT A DEFECT (the file requires test-support/tmpscope, which removes it)

#### Iteration 11 (a line after the proof: the Windows run at 713238859e, shard 4, job 146930523785)
- [WARNING] CI: NEW RED, install.cloud-join-state-9838.test.js (added here) skips all 3 tests on Windows and was not in ALL_SKIP_OK --> FIXED (one entry in tools/windows-tests.js, carrying its skipOnWin32 reason; the runner's tests 74 of 74)
- [NIT] the entry's last clause (the Windows installer has no cloud-join block) was unverified --> checked: none of the repo's 6 .ps1 files names a cloud join; the same search finds install/setup.sh (control). Kept.
- Blind re-review (Sonnet) of that commit alone: no other finding; the list (ALL_SKIP_OK, not an exclusion or KNOWN_RED), the key's spelling and the wording match the siblings; install.retire-cloudstate-9838.test.js has tests that run on Windows, so it is not all-skip.
