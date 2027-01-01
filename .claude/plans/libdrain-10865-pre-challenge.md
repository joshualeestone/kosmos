---
pre_challenge: true
method: challenge-loop
branch: libdrain-10865
diff_hash: 76589826b581cc49ed01d8c0b981b170937abb06516f077eb932540f1a8b966c
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T03:29:06Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes. Round 7 (opus) found no BLOCKER or MAJOR; its two MINORs were a test tightening (applied, 026f39734d) and a capped note.
**Total findings:** 3 BLOCKERs, 8 MAJORs, about 30 MINORs
**Fixed:** all BLOCKERs and MAJORs; MINORs fixed or recorded as residuals in the plan and in the code's "NOT covered" note.

One blind reviewer per round, alternating opus and sonnet, each read-only. Validation (focused, per the fleet rule: the
queue's own test files, not the whole suite) on every round's head:
- tools/test-queued-heavy-libdrain-10865.sh: 28 OK, 0 BAD (new file, registered in package.json test:shell)
- tools/test-queued-heavy-4977.sh: 279 OK, 0 BAD, 663 s (under its 900 s watchdog; the drain arms were moved out of it for that reason)
- tools/test-relhold-10628.sh, tools/test-qh-cut-lapse-12042.sh, tools/test-queued-heavy-diskmin-10262.sh: 0 BAD
- tools.every-test-runs, tools.shell-shard-4317, install.local-board, install.reachable-1662 (node): 79 pass, 0 fail
- test-mktemp-template-4298, test-zsh-tied-names, test-gnu-only-forms-6808, test-precommit-pipe-lint-4911, test-sleep-control-guard-6710: rc 0

After the PR opened, CI's suite (shell 1/2) showed 3 BAD in the new file: the three double-forked parent arms left the
suite's process tree, so the wrapper's suite check waited on CI's own run-tests.sh. Test-only fix (a quiet suite probe for
those arms); reproduced and verified by running the file as a child of a run-tests.sh: 28 OK, 0 BAD. No product line changed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 2 MAJOR, 5 MINOR
- [MAJOR] a move refused for a non-busy reason after a drain re-armed the drain forever --> FIXED (2ea4a2f1a3: busy decided last, other refusals restart the clock)
- [MAJOR] joins that never drain keep the queue busy --> FIXED (cap 90 min) and recorded
- [MINOR] unverified registration; poll 0 busy loop; cap arm could not fail; missing TERM and refused-after-quiet arms --> FIXED
- [MINOR] drain waiter invisible to --where / --withdraw, caller not watched --> residual, in code and plan
- Found by the test run, not the reviewer: the poll's sleep held a caller's output open after a TERM --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 2 BLOCKER, 3 MAJOR, 2 MINOR
- [BLOCKER] a nested run (tools/pre-pr.sh inside a turn) drained waiting on its own parent --> FIXED (15abaf5530: inherited cookie, parent queued-heavy.sh, announced, no-wait, ignore-claim never drain)
- [BLOCKER] a stale claim file stalled an idle Mac to the cap --> FIXED (claims the lib reads as none do not block)
- [MAJOR] a test helper used before its definition, so an arm could not fail --> FIXED
- [MAJOR] one failed probe restarted the shared clock --> FIXED (only lasting reasons restart it)
- [MAJOR] light runs could starve heavy ones --> FIXED (light runs drain too)
- [MINOR] lock load; caller clocks --> residual / fixed in round 4
- Found by the test run: the test file passed its 900 s watchdog --> FIXED (drain arms in their own file)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 1 MAJOR, 8 MINOR
- [MAJOR] drain tests failed when the suite ran inside a queue turn --> FIXED (d418627663: QH_TEST_NO_ANCESTOR seam; parent arms double-forked)
- [MINOR] claim holder probe as the lib reads it; stale qh-drain files; lock on signal; parent path with a space; claim arms; integer error --> FIXED
- [MINOR] reused-pid marker, cut marker, lock load --> residual
- Found by the test run: the #5467 control's copy held the re-exec flag text --> FIXED (spelled in two parts)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 MAJOR, 2 MINOR
- [BLOCKER] kosmos-relay's CI step (QUEUED_HEAVY_CAP_S=900 under a 60 min job) would drain past its job limit --> FIXED (a9250dd7b0: a caller that bounds its wait or is watched never drains)
- [MINOR] a failed probe while draining made the run join --> FIXED
- [MINOR] drain waits on runs holding no lib --> no action

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 1 MAJOR, 2 MINOR
- [MAJOR] a blocker that never goes away brought the drain back every 30 min after each cap --> FIXED (bc23754ee2: give-up kept per lib state)
- [MINOR] half-written marker of a dead writer blocked forever; here-string parse failure could skip a live claim --> FIXED
- [MINOR] "NOT covered" note incomplete --> FIXED
- Callers with their own clock swept here and in kosmos-relay: all exempt.

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 0 MAJOR, 3 MINOR
- [MINOR] a later merge did not clear a give-up --> FIXED (4da90d4cdc: origin/main's blobs recorded with it)
- [MINOR] a failed head read skipped a claim --> FIXED
- [MINOR] the cap is per waiter --> residual, in code and plan

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 0 MAJOR, 2 MINOR
- [MINOR] two arms checked only the reason text --> FIXED (026f39734d)
- [MINOR] a caller that moves into the lib checkout mid-drain polls to its cap --> noted, capped

### Final ledger
| # | Iter | Severity | Item | Status |
|---|---|---|---|---|
| 1 | 2 | BLOCKER | nested run drained on its own parent | FIXED 15abaf5530 |
| 2 | 2 | BLOCKER | stale claim stalled an idle Mac | FIXED 15abaf5530 |
| 3 | 4 | BLOCKER | relay CI drained past its job limit | FIXED a9250dd7b0 |
| 4 | 1 | MAJOR | refused move re-armed the drain | FIXED 2ea4a2f1a3 |
| 5 | 5 | MAJOR | drain returned every cycle against a lasting blocker | FIXED bc23754ee2 |
| 6 | 3 | MAJOR | tests depended on running outside a queue turn | FIXED d418627663 |
