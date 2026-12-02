# undoflake-9506: the Gemini undo test counts its own timeout, not every step's (kosmos#9506)

Seen 2026-11-30 on PR #9503 (run 46508134647, the old CI mini, out of memory, #9494): install.uninstall-gemini-8362.test.js
bounds each uninstall step at 1 s and counted "did not finish in 1s" anywhere. The Claude-hooks step also passed its 1 s, so the
count was 2 with nothing wrong.

## Change
One assertion counts "putting back the Gemini settings Kosmos filled in did not finish in 1s", the sentence this test is about.

## Measured here
- The file: 13 pass, 0 fail.
- setup.sh never marking the stop (`_gw_stopped`): this test red.
- The Claude sentence said as well: the new test green, the old test red (the CI failure).

## Review 1 (sonnet): no blocker
Its SHOULD-FIX: the elapsed guards (6 s) in this file (two) and install.uninstall-geminihooks-8364.test.js (one) can go red on a
slow Mac the same way. They guard a hang: the stalled node runs 20 s and the spawn is killed at 15 or 20 s, so 12 s still
catches one. The mutant above takes about 6.2 s, so it is now the sentence count, not the clock, that catches it (rerun: red).

## Review 2 (opus): no blocker
Its SHOULD-FIX: install.uninstall-unwire-5998.test.js has the same 6 s guard (its node sleeps 60 s): 12 s too. No other
install.uninstall-*.test.js compares an elapsed time under 12 s to a hang. Its mutants (no bound, a bound ten times too long, the
env limit ignored) are each red at 12 s.

## Weakest premise
That 12 s is room enough on that Mac. One sighting of the first failure, none of this one.
