---
pre_challenge: true
method: challenge-loop
branch: cutrenew-12042
diff_hash: 0e0dbfddb2ce292b0e3e5fce505254acc35141677d3e20d0011594655d25b210
validation: passed (yarn test:pre-pr PREPR_RC=0, 903 tests, 901 pass, 0 fail, on 9820579438)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T12:37:37Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (round 4: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs, all fixed)
**Total findings:** 26 (1 BLOCKER, 9 WARNINGs, 2 CONVENTIONs, 14 NITs)
**Fixed:** every BLOCKER, WARNING and CONVENTION, and every NIT but those stated below | **Accepted residuals:** listed below | **Asked (awaiting user):** 0

Scope: kosmos#12042. release.sh's step renewer gives a step 18 renewals (was 12), so step 3+3b (9,311 to 9,643 s on
0.8.78 to 0.8.83) no longer outruns its claim. And the queue (queued-heavy.sh _qh_clear) waits out a live cut that has
no claim, while the cut's marker was touched within its claim length plus a 60 minute margin; release.sh touches it at
each step, renewal and prepush poll, and release-step8-rerun.sh at each of its steps.

Validation: yarn test:pre-pr PREPR_RC=0, 903 tests, 901 pass, 0 fail, run on 9820579438.

### Accepted residuals
- Only the first other live cut marker is read; two live cuts need an override (each refuses a second).
- An unreadable marker mtime reads as fresh, so it holds (the safe side), with no time bound.
- A reasoned corner (named in the plan): a cut with no claim when its own suite starts can make that suite and an
  earlier queued waiter wait on each other until the marker ages out; it clears inside the suite's wait bound.

### Per-Iteration Breakdown (odd rounds opus, even rounds sonnet)
#### Iteration 1
- (0B 4W 2C 3N, 1be8bcd72a): the first check (kosmos_refuse_if_cut_live) had no bound, so a hung cut held the queue until killed: replaced by marker freshness; the refusal named an override the queue ignored; arm 11 timed renewals and passed with 12 on a loaded box (now counted); the test needed KOSMOS_DISK_MIN_GB=0; comments overstated the own-cut exception; _qh_own_cut skipped line 2 (gone).

#### Iteration 2
- (0B 3W 3N, 21e9e5e523): a window equal to the claim went stale with it, so the card's case was not covered (margin added); KOSMOS_IGNORE_MACHINE_CLAIM now passes; arm 12 polls; the waiter's claim length replaced by the cut's; the prepush wait touches the marker; an arm that could not fail removed.

#### Iteration 3
- (1B 2W 3N, e0ecbada6f): BSD-first stat in two test lines would break the Linux shards (perl now); 11b counted the step renewer too (separator); the step-8 rerun marks a cut but never renewed (its step() touches now, arm 8); comments give both figures and the limits.

#### Iteration 4
- (0B 0W 0C 4N, 9820579438): the poll reads markers with keep; 11b stops the old renewer before its separator; a stale plan bullet; the corner above named in the plan.
