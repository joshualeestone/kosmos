# stallclock-10918: the #10083 diagnostics test reads its trace on the rig's own clock (kosmos#10918)

## Problem
engine/stalltrace-10083.test.js:151 makes its trace on a fixed 2026-12-05 clock and builds the diagnostics file with
`now: new Date()`. engine/diagnostics.js carries a trace older than STALL_TRACE_DAYS (7) as an "old" line, so from
2026-12-12 12:42Z the test reads a count where it expects a list, and every node suite on main and on every PR is red.

## Call
Pass the rig's own time (the fixture start plus the 10 minutes the test runs it) as `now`. Test-only; the product's
seven-day rule is right and stays.

## Rejected
- Making the rig run on the real clock: the other tests in the file assert exact 12-05 timestamps.
- Raising STALL_TRACE_DAYS: a product change to cover a test's date, and it would only move the day it breaks.

## Weakest premise
That line 159 is the only date-dependent read in the file. Lines 206, 278 and 317 also use `new Date()`, but test a
too-large trace (refused before the age check), an unreadable age (old by rule) and a trace made by `new Date()` itself,
so none changes with the date. Checked by running the file; a whole-suite sweep for other fixed-date fixtures read
against the wall clock is not part of this.
