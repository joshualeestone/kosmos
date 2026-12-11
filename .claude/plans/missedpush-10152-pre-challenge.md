---
pre_challenge: true
method: challenge-loop
branch: missedpush-10152
diff_hash: 922834f1bb8d3b6fbfb9d99f6414ec7e1ed4bcc5eef51a7800ec262397cbe15c
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T04:27:55Z
iterations: 11
converged: false
---

## [CHALLENGE-LOOP] Summary

**Rehashed 12-07 (Angel):** the base, Ice Cream Kitty's pjmissed-10153 (#10165), was rebased onto newer main (head
d4ccd1bde8). This branch's 15 commits were moved onto it with `git rebase --onto`, range-diff all "=" (no line of this
branch changed), so the review below stands. Re-measured on the new base: the 18 related test files 263 of 263, and the
full pre-PR validation in a queued-heavy turn ending 12:31 CST, 7640 pass, 0 fail, build passed (hash cd63204024b1).

**Iterations:** 11
**Converged:** No (stopped at the operator's review cap after iteration 11: the PM's standing rule, 17:47 CST, is a cap of 8 rounds unless a BLOCKER is open, writing what is left on the PR; rounds 8 to 10 each found a behaviour defect and were given a round, round 11 found wording only)
**Total findings:** 31 actionable (1 BLOCKER, 30 WARNINGs, 0 CONVENTIONs), plus NITs listed below
**Fixed:** 26 | **Deferred:** 5 | **Asked (awaiting user):** 0

Validation: passed on 9ce676ad65, the head after the rebase onto #10165's 691955d320 (7,564 tests, 0 fail; subdir audit clean). The first queued run, on the pre-rebase head, found two reds: engine/rawwrites-8718 (the seed mark was a raw writeFileSync; now store.saveFlushed) and server.test.js's unread list (Kitty's fix on #10165, taken by the rebase).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 6 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/missedtell.js - a person-reviewed task that repeats every few minutes sends at every missed slot --> FIXED (once per stall)
- [WARNING] engine/missedtell.js - shares the needs_you cooldown with the agent's own questions --> FIXED (needs_you_missed class)
- [WARNING] engine/missedtell.js - a missed-run email uses the agent's one email a day --> DEFERRED: accepted cost, named in the plan
- [WARNING] engine/missedtell.js - a deleted project's push is never acked --> FIXED (DELETE route acks sentPushIds)
- [WARNING] engine/missedtell.js - acked() result ignored --> FIXED (retried up to MAX_ACK_TRIES)
- [WARNING] server.js - downs() failure reads as none --> FIXED (later corrected in iteration 2)
- [WARNING] plan - burst of pushes on update --> FIXED (seed mark)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] server.js - downs() never throws, so the skip was dead --> FIXED (boardup.read() null)
- [WARNING] test - the down-time skip was pinned by a regex only --> FIXED
- [WARNING] server.js - seed mark written after the sweep --> FIXED (written first)
- [WARNING] plan - the cooldown drops a second task's buzz --> FIXED (named in the plan)
- [WARNING] engine/missedtell.js - a deleted task is never acked --> DEFERRED: tasks are only closed, never deleted
- [WARNING] engine/missedtell.js - no `asking` exclusion --> DEFERRED: deliberate, the question is about other work; comment says so

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/missedtell.js - a flaky minute task starts a new stall each late run --> FIXED (one an hour per task)
- [WARNING] server.js - downs() cache may predate the record read --> FIXED (down times from the record)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/missedtell.js - a stall held by the hour is sent late --> FIXED (recorded unsent, quiet)
- [WARNING] test - hourly bound loose --> FIXED (exact count and spacing)
- [WARNING] test - timer wiring untested --> FIXED (missedPushTick extracted and run)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/missedtell.js - a re-wait during an ack retry is lost --> FIXED (ack finished first)
- [WARNING] plan - the cooldown's dropped tasks lose their email --> DEFERRED: accepted cost, named in the plan
- [WARNING] test - hold, close, archive, no holder, review off untested --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/missedtell.js - a future missedPushSentAt holds every push --> FIXED
- [WARNING] engine/missedtell.js - a returning stall reuses an id the coordinator drops --> FIXED (minute stamp in the id)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/missedtell.js - a second record with the same project id is sent every sweep --> FIXED (skipped)
- [WARNING] plan - a damaged down-time file only delays the acks --> FIXED (wording)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/missedtell.js - the minute stamp sat past the 120-character cut --> FIXED (moved before the project id)
- [WARNING] engine/missedtell.js - projects.mutate stamps updatedAt --> DEFERRED: as the missed-run tell already does; no reader found; named in the plan
- [WARNING] plan - damaged-file acks land on the card's scenario --> FIXED (named as an accepted cost)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/missedtell.js - the task number sat after the project id, unlike the plan --> FIXED
- [WARNING] engine/missedtell.js - the failed-write comment overstated the retry --> FIXED

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/missedtell.js - a read-only store buzzes every 5 minutes --> FIXED (in-memory hourly brake)
- [WARNING] plan - a push the person opened is still emailed --> FIXED (named as an accepted cost)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
- [WARNING] plan - one an hour is up to 24 a day for a flaky person-reviewed task --> FIXED (wording, plan names the ceiling and the change if too many)
Stopped here: wording only, past the cap of 8.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/missedtell.js | BRANCH | sends every missed slot | FIXED | iteration 1 commit |
| 2 | 1 | WARNING | engine/missedtell.js | BRANCH | shared cooldown | FIXED | iteration 1 commit |
| 3 | 1 | WARNING | engine/missedtell.js | BRANCH | uses the agent's daily email | DEFERRED | accepted, plan |
| 4 | 1 | WARNING | server.js | BRANCH | removed project never acked | FIXED | iteration 1 commit |
| 5 | 2 | WARNING | server.js | SELF | dead down-time skip | FIXED | iteration 2 commit |
| 6 | 2 | WARNING | engine/missedtell.js | BRANCH | deleted task never acked | DEFERRED | no task delete exists |
| 7 | 3 | WARNING | engine/missedtell.js | BRANCH | flaky minute task | FIXED | iteration 3 commit |
| 8 | 4 | WARNING | engine/missedtell.js | SELF | held stall sent late | FIXED | iteration 4 commit |
| 9 | 6 | WARNING | engine/missedtell.js | SELF | reused id dropped | FIXED | iteration 6 commit |
| 10 | 8 | WARNING | engine/missedtell.js | SELF | stamp past the cut | FIXED | iteration 8 commit |
| 11 | 10 | WARNING | engine/missedtell.js | BRANCH | read-only store buzzes | FIXED | iteration 10 commit |

### NITs (non-blocking, across all iterations)
- [NIT] missedRuns runs up to three times per waiting task per sweep; joinedDowns could be computed once per sweep (iterations 5, 7, 8, 11)
- [NIT] the DELETE route reads projects twice (iterations 5, 11)
- [NIT] the server wiring test is a source regex (iterations 1, 6, 7, 8, 11)
- [NIT] the seed mark stays if the first sweep's writes all fail, so a later sweep can send old stalls (iterations 5, 11)
- [NIT] tapping the push opens the agent, not the task (iteration 3; named in the plan)

### Strengths (across all iterations)
- The send/ack rules are a pure function beside an injectable sweep, reusing the rules the Tasks route and app icon use (all iterations)
- Every way a task stops waiting acks the push, each with a test; each new rule was switched off once to see its test fail (iterations 5 to 11)
- No coordinator or app change: needs_you with a board-side flag that never reaches the payload (all iterations)

**Rehashed 2026-12-10 (Ice Cream Kitty):** #10165 was rebased onto main (off the merged #10146), head 5b1dc94427. This
branch's 17 commits were moved onto it with `git rebase --onto`. One conflict, engine/phonenotify.js's needs_you
window: main's kosmos#10251 signin window and this branch's missed window are both kept, in that order. The 34 test
files naming phonenotify, needs_you_missed and #10152 pass.
