---
pre_challenge: true
method: challenge-loop
branch: gatefirst-9384
diff_hash: 87dfde91ca89724003f394f74025738170dd93d40f626a7199d0678f8a08f9b2
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T15:57:15Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Round 4 found no correctness bug; its four nits are recorded below.
**Total findings:** 18 (0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 13 NITs)
**Fixed:** 13 | **Deferred:** 5 | **Asked (awaiting user):** 0

**Validation:** tools/test-staging-agent-online-check.sh at the reviewed content: all arms passed, 94 PASS lines, exit 0 (the seven #9384 cases among them). This is a tools-only change to two shell files run by test:shell; CI's shell shards run that file. The full node suite was not run: nothing it covers changed.

**Measurements:** card comment 7258080916 (55 gate first messages on Mortals, 6 placed and never taken).

#### Iteration 1
- [WARNING] The caller-exports control could not see a leak of the new variable. Fixed (the waiting line names the setting; superseded in round 3).
- [WARNING] The WARNING and the "sent once more" line claimed a second send when its own verdict was could_not or held. Fixed: WARNING only on a placed second send; other verdicts say it did not go.
- [NIT] An empty verdict would re-arm the second send on every poll. Fixed ('?' when empty).
- [NIT] 0 meant "at once", not "off". Fixed: 0 turns it off, with a case.

#### Iteration 2
- [WARNING] The second send ran before the thread read, so an answer to the first message could read as an answer to the second and print a false WARNING. Fixed: read first.
- [WARNING] The held-second-send case could not fail its own reject (no answer ever came). Fixed: it now gets an answer and expects 0 with no WARNING.
- [NIT] UNCONFIRMED case rejected a phrase a wrong resend would not print. Fixed (rejects "once more").
- [NIT] Waiting line promised a second send that could not happen. Fixed (only after placed, and only inside the wait).
- [NIT] Leading zeros read as octal. Fixed (10#).
- [NIT] No case counts that at most one second send goes. Deferred: one guard variable, never empty again; run_case cannot count sends. Stated in the plan.

#### Iteration 3
- [WARNING] The two pass-after-second-send cases could run out of the forced 3 s wait on timing alone. Fixed: run_case sets its wait before the case's own values; those cases wait 8 s.
- [NIT] The caller-exports reject could not fail once run_case sets the value itself. Fixed by removing it.
- [NIT] run_case comment overstated. Fixed. (My first edit of that comment broke the env line continuation; caught by reading, fixed before any run.)
- [NIT] WARNING blamed #9398 for what could be a slow first answer. Fixed wording.
- [NIT] Plan file counts out of date. Fixed.

#### Iteration 4
- No correctness bugs.
- [NIT] The caller-exports control cannot see a missing -u for the two wait variables, because run_case sets both. Deferred: older than this change for the reply wait; nothing breaks.
- [NIT] No case pins read-before-second-send order. Deferred, stated in the plan.
- [NIT] The RESEND_AFTER=0 case's reject checks the announcement, the exit code checks the loop. Deferred: the exit code already catches it.
- [NIT] The older direct env calls do not clear the new variable. Deferred: they answer on the first read.
