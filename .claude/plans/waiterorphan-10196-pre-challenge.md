---
pre_challenge: true
method: challenge-loop
branch: waiterorphan-10196
diff_hash: 6713c7e8732d562f8007bb675fbc816161b15792a629679f0ee8624de44eb922
validation: passed (tools/test-queued-heavy-4977.sh on the final script and tests: 244 OK, 0 BAD; the repo's pre-PR check on 71ffffd532: 67 test files and the gates, 559 tests, 0 fail; the whole suite is CI's)
subdir_audit: passed
timestamp: 2026-12-06T10:18:33Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the fleet's cap)
**Converged:** No clean round. Round 8 read the whole branch with nothing treated as settled and found 2 WARNINGs, neither in the script's logic (the plan's stale top sections, one test arm's claim); both fixed after it, with no reviewer round after that fix. Rounds 4 to 8 each said they found no path that lets an orphan claim, run or keep a place, and none that drops an honest waiter.
**Total findings:** 23 WARNINGs, 0 BLOCKERs, 0 CONVENTIONs, 35 NITs
**Fixed:** 20 WARNINGs | **Deferred:** 3 WARNINGs (each in the plan) | **Asked (awaiting user):** 0

Each reviewer read the branch blind, one at a time, models alternated (opus on odd rounds, sonnet on even).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 7 NITs
- [WARNING] the clear check dropped the orphan's answer --> FIXED, then removed with the redesign in round 2
- [WARNING] the "took no claim" arm could not fail --> FIXED: a box freed as the caller dies
- [WARNING] only the poll's look was tested --> FIXED: take and after, each alone
- [WARNING] the withdraw list could show a dead run under a reused pid --> FIXED: only a run proven live
- [WARNING] another test lifted the clear check without the new function --> FIXED, then moot (round 2)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] the take arm passed with the take's look deleted --> FIXED: it blinds the other looks
- [WARNING] a TERM the starter had ignored defeated the self-signal --> FIXED by redesign: a plain exit from the script's own shell, the look riding the wait's sleep
- [WARNING] the watch follows the direct parent only --> DEFERRED: said in the script; the relay's wrapper can set the knob (follow-up on the card)
- [WARNING] the kept descriptor could take a starter's own --> FIXED: no descriptor any more

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] a capped run past its cap behind a cut (the card's own run) never reached the look --> FIXED, with an arm
- [WARNING] the caller was noted after minutes of start-up --> FIXED: noted at the top; a new parent proves it gone
- [WARNING] the list mangled non-ASCII labels --> FIXED: printed whole

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] two looks had no arm that could fail alone --> FIXED for the capped wait's sleep; DEFERRED for the side lane's (in the plan)
- [WARNING] default-on under GitHub Actions rests on the relay's call shape --> DEFERRED: in the plan and on the card

#### Iteration 5
**Reviewer model:** opus (whole branch)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] three of the four proofs of "gone" were never tested alone --> FIXED: an arm each, and a control with all four blind

#### Iteration 6
**Reviewer model:** sonnet (whole branch)
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] a test could kill pid 0 on an empty pid file --> FIXED
- [WARNING] one arm burned a 30 s timeout every run --> FIXED
- [WARNING] the wrapped sleep stayed exported --> FIXED
- [WARNING] a Linux subreaper, and a library older than the sleep seam --> limits, said in the script and the plan

#### Iteration 7
**Reviewer model:** opus (whole branch)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 7 NITs
- [WARNING] test cleanup signalled pids that had ended (twice) --> FIXED: only a pid whose command line is still this test's
- [NIT] one own sleep without a look; unquoted labels; "No other run is live" --> FIXED

#### Iteration 8
**Reviewer model:** sonnet (whole branch, nothing marked settled)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] the plan's top sections described round 1's design --> FIXED (rewritten)
- [WARNING] the box-just-freed arm could be ended by an ordinary poll --> FIXED: it blinds the poll's look

### After the last round
- 71ffffd532 holds round 8's two fixes (the plan and one test arm; the script is unchanged from round 7's). The script's test file passed on it: 244 OK, 0 BAD.
- Not measured: a real cancelled GitHub Actions job on Mortals. Whether that runner hands GITHUB_ACTIONS=true to the step was not read from a run.
- The change does nothing on a machine until its installed copy of the script is replaced by hand.
