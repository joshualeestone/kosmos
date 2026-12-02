---
pre_challenge: true
method: challenge-loop
branch: stepupdialog-8728
diff_hash: e64644ddb0c08c367dae0be680f5790b5ec5c051360f001fbb2935c1be24909e
validation: full run on 8b8b1446b8, node 32445 tests 0 failed; shell shards 1, 2 and 4 passed, shard 3 stopped at tools/test-connector-verbs.sh (its pinned list of mac-request callers; updated, 27 of 27 alone) with its last 41 commands not run locally; CI on the PR runs them
subdir_audit: passed
timestamp: 2026-11-30T18:26:03Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (rounds 2 to 4 read the relay half, stepup-8728, beside this one)
**Converged:** Round 4 found no BLOCKER or SHOULD. Round 5 reviewed the change after the first full run (the dialog made on demand) and found one SHOULD, fixed with a browser-check arm; no round has read that last fix.
**Departures from the skill:** reviewers were general-purpose subagents briefed blind, one at a time. Baron Draxum's six conditions and Mona Lisa's design review are on kosmos#8728. The first full run was red on five repo guards, fixed.

### Per-Iteration Breakdown

#### Iteration 1 (relay 1, board 1)
**New findings:** 0 BLOCKERs, 9 SHOULDs, NITs
- [SHOULD] step-up texts and checks could use up a text account's sign-in allowance --> FIXED: 2 texts in two hours, 2 tries each; tested under the real cap
- [SHOULD] a test's comment claimed hosted, sign-in and one-code-once it did not test --> FIXED (rounds 1 and 2)
- [SHOULD] no test isolated whose challenge it is --> FIXED: a second allowed computer of the same account
- [SHOULD] text refusals came as 400 and read as unreachable --> FIXED: the words are shown; an unsent text gives its slot back
- [SHOULD] a repeat lost on the network was answered with the refusal that never acted --> FIXED: thrown to the caller
- [SHOULD] Kosmos+'s words arrived as raw connector text --> FIXED
- [SHOULD] the browser's 5 s activation ended before a slow first read --> FIXED: the page's own last press, one minute
- [SHOULD] a caller's deadline killed the repeat --> FIXED
- [SHOULD] the page's repeat and the cookie route were untested --> FIXED
#### Iteration 2
**New findings:** 0 BLOCKERs, 6 SHOULDs, 4 NITs
- [SHOULD] a refused new code disabled the good one; a half-spent deadline; an alert inside display none --> FIXED
- [SHOULD] no test that the cookie survives the gate --> in ticketsid-8728 (Baron Draxum)
- [SHOULD] hosted, replay and deletion arms that could not fail; a false text-budget sentence --> FIXED
- [NIT] 1 tries; a service fault read as a wrong code; three dots; the plan's premise --> FIXED
#### Iteration 3
**New findings:** 0 BLOCKERs, 3 SHOULDs, 3 NITs
- [SHOULD] Escape while asking also closed the dialog under it; Not now re-asked per item; a cloud machine was offered it --> FIXED
- [NIT] a repeat with no deadline; words for a choice not there; the abuse monitor's count --> FIXED or written down
#### Iteration 4
**New findings:** 0 BLOCKERs, 0 SHOULDs, 1 NIT
- [NIT] a wrong code did not focus the field in WebKit --> FIXED
#### Iteration 5 (board only)
**New findings:** 0 BLOCKERs, 1 SHOULD, 3 NITs
- [SHOULD] a showModal that throws left the dialog dead until a reload --> FIXED, checked in the browser check
- [NIT] focus under a restart screen; opening over the update screen; a lenient cookie read --> FIXED
