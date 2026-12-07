# forgettiming-10401: say which wait it was when Forget's hung-device test fails (kosmos#10401)

## Why
"#3827: a device verb hanging on a dead network cannot hang Forget" failed once on Windows (run 47902074465, 4887 ms
against 3000). It did not recur in a week of Windows runs on any branch (counted on the card). One sighting cannot tell
a real wait on the hung call from a held event loop, and a second sighting with today's message could not either.

## What
Test only, engine/remote.test.js, that one test. On a failure the message also says:
- when the device call settled, relative to Forget's start, and its reason (its own retire-bound timer, or the hang);
- the longest wait between 50 ms ticks beyond their 50 ms while Forget ran (an event loop held makes every timer fire
  late; no threshold is claimed, review 3);
- which other tunnel calls Forget made and by when each was seen (the fake tunnel's record, read on the same tick),
  so a call that settled on time still names what else took the time (review 1). The device call's own line is left
  out: its child may write it after Forget starts, and listing it would point at the wrong wait (review 2).
No engine change, no change to the bound or to what passes.

## Measured
- Passes on this Mac: 1 test, about 1.1 s.
- With the bound forced to 1 ms, the message read: "841ms; the device call settled at 801ms (the tunnel program did
  not answer in time); the longest wait between ticks beyond their 50 ms: 3ms; other tunnel calls, seen by: retire
  --coordinator by 841ms". With a half line planted in the record as well: "... seen by: the record could not be
  read" (review 3: never "none"). Both restored after.

Weakest premise: that the 50 ms ticker itself adds nothing the test can feel; it is cleared in a finally.
