# fakeclock-5683: the #5683 tests on a fake clock instead of real sleeps (kosmos#5683, kosmos#9574)

**Why the sleeps were there.** engine/manipcheck-5683.test.js waited 1.1 s or 2.1 s, 38 times, so that REAL file and line
times would land a whole second after a turn-on taken at real time. ae.tick takes its whole clock from o.now (the
turn-on time is manipSince = now; no Date.now() inside the tick), so no product seam is needed (Splinter's limit:
stop if it needed more than one injected now).

**The change (test file only).**
- A turn-on whose next step was a sleep now passes `now: Date.now() - <the sleep>` and the sleep is gone. The turn-on
  sits exactly as far before the next step as the sleep put it, so each timeline is unchanged.
- The direction is the past, never the future: a file's real birth time can be moved back, not forward.
- `enrolled(t, tag, { backMs })` moves the stored enrollment back 10 s for those tests (enroll stamps it with the real
  clock), so an event placed in the past is never left out for being before the enrollment instead of by the rule
  under test.

**Converted:** 23 tests (one by hand, 24 mechanically; two of those failed and were restored to real time).
**Kept on real time, by name:** 9 tests with 13 real waits, so the real wait itself stays covered: review 1 (a
token-only transcript first seen after turn-on; turned off and on again), review 3 (the board's own path), review 8,
review 11 (a shed flag), review 16 (a flag purged at a turn-off), review 30, review 31, review 44.

**Measured.** The file: 67.7 s to 24.5 s, 85/85.

**Mutants (product timing rules in engine/agentevents.js), the converted file against the original on each:**

| mutant | converted red | original red | same tests |
|---|---|---|---|
| turn-on moved 5 s later | 27 | 27 | yes |
| turn-on never set | 28 | 28 | yes |
| listing bound ignored | 1 | 1 | yes |
| "counting began in the last second" guard narrowed | 0 | 0 | yes (a gap in both, not this change's) |

**Weakest premise.** That a test's other ticks after the turn-on do not compare against the backdated turn-on in a
way the sleep never exercised. The equal red sets under four timing mutants say the detection is unchanged, and the
two tests where it was not true (several turn-ons) went back to real time.

**Next:** engine/agentevents-5683.test.js the same way.
