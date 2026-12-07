---
pre_challenge: true
method: challenge-loop
branch: forgettiming-10401
diff_hash: 6de6f6e8fdedfdd147c68d50ea954747c6c97d41b781b91fdcd9ba8c7b3a54c0
validation: local (tools/pre-pr.sh through the queue on the fleet Mac, ended 2026-12-07 15:03:10 CST with rc 0 at d4e61eaa98: 65 test files including engine/remote.test.js, 739 tests, 738 pass, 0 fail, 1 skipped)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-07T15:05:40-06:00
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 blind reviews (Opus, Sonnet, Opus, Sonnet), one at a time
**Converged:** Yes: round 4 found nits only and said nothing of substance remains
**Total findings:** 0 BLOCKER; 1 MAJOR (round 2, fixed); MINORs fixed; NITs recorded below
**Fixed:** all MAJOR and MINOR | **Asked (awaiting user):** 0

Test only: engine/remote.test.js, the one test "#3827: a device verb hanging on a dead network cannot hang Forget"
(kosmos#10401). The pass and fail condition is unchanged; only the failure message says more.

#### Iteration 1
- [MINOR] the event-loop figure included the 50 ms tick itself --> FIXED (the wait beyond the tick)
- [MINOR] no reason was printed when the call settled by the hang or threw --> FIXED (a reason on every settle)
- [MINOR] it could not say what else Forget waited on --> FIXED (the fake tunnel's calls during Forget)
- [NIT] the reject handler moves where a rejection is reported; pass or fail unchanged --> kept

#### Iteration 2
- [MAJOR] the device call's own record line could land after the snapshot and read as a call made by Forget, the
  wrong conclusion the message exists to rule out --> FIXED (that line excluded wherever it lands)
- [MINOR] no timing on the calls --> FIXED (each call stamped with when it was seen, on the same tick)
- [MINOR] Windows timer granularity --> FIXED in round 2, then the threshold removed in round 3 (unmeasured)

#### Iteration 3
- [MINOR] an unreadable record printed "none", reading as "no calls" --> FIXED ("the record could not be read")
- [MINOR] "under about 30 is normal on Windows" was not measured --> FIXED (removed; the number is labelled only)
- [NIT] the tail gap after the last tick is loose in the label --> kept (it cannot mislead in a failing run)

#### Iteration 4
- [NIT] the lateness figure can be negative if no tick ran --> kept (not reachable on the failure path)
- [NIT] "never none" is a little stronger than the code when the record is unreadable and held nothing before --> kept (callsBefore is above 0 here: registration writes first)
- [NIT] "retire --coordinator" in the plan unconfirmed by the reviewer --> confirmed: it is what the forced run printed
- No BLOCKER or MAJOR; nothing else of substance.

#### Forced failures (each reverted)
With the bound set to 1 ms: "841ms; the device call settled at 801ms (the tunnel program did not answer in time); the
longest wait between ticks beyond their 50 ms: 3ms; other tunnel calls, seen by: retire --coordinator by 841ms". With
a half line also planted in the record: "... seen by: the record could not be read".
