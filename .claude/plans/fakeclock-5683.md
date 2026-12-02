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

**Converted:** 24 `enrolled(..., { backMs })` uses (one by hand, 24 mechanically; two of those failed and were restored
to real time): 23 fully, and 'unguard' partly (its first tick backdated, its second turn-on on real time, review 1).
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

**A second axis the backdate changes (review 3), named so this premise is not read as discharged.** Inside the turn-on
tick itself, a transcript created BEFORE that tick is now born AFTER `manipSince` (the turn-on is in the past, the file's
birth is real), so engine/agentevents.js takes "born after the turn-on: read from 0" instead of "existed at the turn-on:
start at its end" (`turnedOnNow && !(born > st.manipSince)`). In every converted test that file is EMPTY at the turn-on,
so offset 0 equals size 0 and nothing read differs. It would differ the moment a test writes into such a file before
its first tick: that test would read the line on the fake clock and skip it on main. The skip-to-end branch stays
covered: with it disabled (`turnedOnNow && !(born > st.manipSince)` made false), manipcheck "review 30: a check-only
file idle past the window" (kept on real time) went red 8 of 8 run alone and 4 of 4 in the full file, on main AND on
this branch alike. One earlier full-file run of this branch went green under the same mutant; resampled, that was a
single bad sample, not lost coverage. Kept as a rule in both `enrolled()` comments, rather than moving file creation in
eleven tests whose outcome is identical today.

**Next:** engine/agentevents-5683.test.js the same way.

## engine/agentevents-5683.test.js (the same method)

**Converted:** 13 tests whose wait directly followed a tick with a plain `now: Date.now()`, with `enrolled(t, { backMs })`.
**Kept on real time:** the 17 tests whose waits sit between several turn-ons, stops or word changes (cl-rebase, r1, r3
twice, r4 twice, r8, r12, r17, r24, r26, r36, r40, r44, r45, #5791, #7404), 33 real waits; not converted by rule, so
the real wait stays covered.
**Measured.** 62.2 s to 48.6 s (46.9 s on a quieter run), 129/129, three full runs clean.

**Mutants, the converted file against the original:**

| mutant | converted red | original red |
|---|---|---|
| turn-on moved 5 s later | 0 | 0 |
| turn-on never set | 0 | 0 |
| listing bound ignored | 2 or 3 | 1 |
| "counting began in the last second" guard narrowed | 0 | 0 |
| future events let through | 1 | 1 |

No mutant is caught by the original and missed by the converted file. Under "listing bound ignored" the converted file
catches MORE: **r2 ("an agent made token-only after joining sends nothing from before it was listed") is red on the
converted file in every run and green on the original**, because the original's event fell before the real enrollment
and was left out for that reason, so the listing rule was never what that test checked. Moving the enrollment back
fixes exactly that. r45 (real time, not converted) went red once in a full mutant run and not in two reruns: a timing
flake under the mutant, not a lost check.

## Review 1 (blind, 2026-12-01): one tick back on real time
"an agent whose guard is not in force sends no refusal" has TWO guard transitions. Backdating the second turn-on put it
2 s BEFORE ugr's line, so "the old one never" was held by the byte offset alone, not by the offset and the listing bound
as on main. That tick is back on a real 2.1 s sleep, as on main. Mutant: on the guard coming into force, every offset
set to 0 (a re-read from the start; clearing `offsets` instead is NOT a re-read, since an unknown file starts at its end):

| test version | under the re-read mutant |
|---|---|
| main | passes (the listing bound holds it) |
| this branch before the fix (backdated) | FAILS (only the offset held it) |
| this branch after the fix | passes, as main |

So the fix restores main's two-rule hold. The weakest premise above ("ticks after the turn-on do not compare against
the backdated turn-on") is false for any test with a second transition; this was the only converted test with one.

## Review 2 (blind, different model)
- The `backMs` helpers now assert, through `oe.readEnrollment`, that the moved `enrolledAt` is what the product reads,
  and name the file by `oe.ENROLLMENT_FILE`.
- Kept on real time, deliberately (so nobody reads them as missed conversions): manipcheck "an agent whose guard is
  not in force sends no refusal" (its second turn-on; see review 1), plus those named earlier in this plan.
- Not taken: one shared helper for the two `enrolled()` functions (their signatures differ, and each file is
  self-contained by convention), and one comment in place of the per-line ones (each line says what it replaced).

## Review 4 (blind, different model): two deferrals, with why
- "Enforce the empty-transcript rule" (assert size 0 at the first backdated tick): deferred. The helpers cannot see a
  test's transcripts; enforcing it means wrapping the first tick in all 24 converted tests, to guard a shape none of them
  uses. The rule sits on both `enrolled()` helpers, where a new test is written.
- "Second-granularity timing (file birth against the turn-on) is no longer exercised by the converted tests": a gap that
  predates this branch. The "counting began in the last second" mutant is red in 0 tests on main and here alike, so this
  change neither opens nor widens it. Worth its own card if anyone wants it covered.
