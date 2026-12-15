# stubrace-11147: the report-hook tests' stub CLI rewrites its failure count atomically (kosmos#11147)

## Why
PR #11135 went red on 12-15 in "suite (node linux 2/3)". The failing test was report-hook-turnend-7977's "two Stops in a row: the second takes over the token, so only its retry runs", with AssertionError 2 !== 3. The runner was idle (load 1.26 on 4 cores).

The test's stub `kosmos` counts failures down in MODE with `echo ... > MODE`. That empties the file before it writes it. The two Stops' sends start within microseconds of each other. A send that reads MODE in the gap finds no count, exits 0 and gets no retry, so the test sees 2 sends where it counts 3.

## Change
In both test files that use this stub (report-hook-turnend-7977.test.js and report-hook-lost-9422.test.js), the stub writes the new count to `MODE.$$` and then renames it over MODE. A rename is atomic, so a reader sees either the old count or the new one. The decrement still happens after the stub's `sleep "$wait"`, so the timing those tests depend on is unchanged. No product file changes.

## Measured
- Both files pass: 15/15 and 10/10.
- Control, run in scratch copies and then removed. The second send's read was staggered 0.5 s behind the first, and the write paused 2 s:
  - the old in-place write gave exactly CI's failure, 2 !== 3;
  - the rename stayed green.
- A first control without the stagger stayed green on both writes. Both sends read the count before either wrote, which is how the race was found to need the second read inside the gap.

## Not done
Two sends that both read the same count before either writes still each write the same next value, so the count can drift by one. No test today depends on that, and it is not this card's failure. Serialising the read and the write would mean holding a lock across the stub's sleep, which changes those tests' timing.
