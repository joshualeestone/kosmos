---
pre_challenge: true
method: challenge-loop
branch: stalenudge-9486
diff_hash: de216e72514308b9ed9abc23d40a693c25557cf0ea513aaf325dfdac379361d2
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T11:26:41Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 11: the stale-report nudge and the daily feedback ask decide on the shared reading and read
fresh once per tick only when a send is due. Three blind rounds; round 3 found no bug.

#### Iteration 1: 1 SHOULD, 2 NIT, fixed in 5c3be5aa59
- [SHOULD] no test proved makeTick passes `fresh` through: the tick tests now give a separate fresh array and check it.
- [NIT] the comment said the line uses the fresh card: it says delivery, and why the words are the decision's.
- [NIT] a failed fresh read uses the existing once-per-report / once-a-day log markers: accepted (holds always shared them).

#### Iteration 2: 1 SHOULD, 2 NIT, fixed in 01526137d2
- [SHOULD] a busy guard never cleared still passed (proved on a copy): the tick tests now run a next tick.
- [NIT] x2: the shared log markers again, accepted as above.

#### Iteration 3: no bug; 1 NIT, fixed in adb6923b56
- [NIT] the reminded record's live set had no test: pinned to the fresh roster.

#### Checked and found sound
- The decision runs on sweepRosterWait; the re-check, screen check, delivery and record use the fresh roster.
- The fresh read is taken only after a send is due, at most once per tick, and a failed one spends no try.
- busy clears on every path; the server catches each tick's promise; a null shared reading skips the tick.

#### Controls run by the author
- Ignoring the fresh read: 3 tests fail in each suite.
- Skipping the fresh re-check: 1 fails in each.
- No busy guard: the not-joined tests fail in 300 ms. A guard never cleared: 2 fail.
- Not passing fresh through makeTick: 2 fail. The record's live set from the old roster: 1 fails.

### CI fix, 05:26 CST 12-08
- Rebased onto main (clean). CI was red on fixture-discipline.test.js (hand-built cards in this slice's tests). Fixed in the tests only, with real cards from test-support/fleet; no product line changed.
- Reviewed blind (Sonnet), 1 round: no blocker. Nits only.
- pre-pr passed after the fix (see the gate log for this branch).
