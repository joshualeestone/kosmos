# forgettiming-10401: say which wait it was when Forget's hung-device test fails (kosmos#10401)

## Why
"#3827: a device verb hanging on a dead network cannot hang Forget" failed once on Windows (run 47902074465, 4887 ms
against 3000). It did not recur in a week of Windows runs on any branch (counted on the card). One sighting cannot tell
a real wait on the hung call from a held event loop, and a second sighting with today's message could not either.

## What
Test only, engine/remote.test.js, that one test. On a failure the message also says:
- when the device call settled, relative to Forget's start, and its reason (its own retire-bound timer, or the hang);
- how late, at most, a 50 ms tick fired while Forget ran (an event loop held makes every timer fire late);
- which tunnel calls Forget made (from the fake tunnel's record), so a call that settled on time still names what
  else took the time (review 1).
No engine change, no change to the bound or to what passes.

## Measured
- Passes on this Mac: 1 test, about 1.1 s.
- With the bound forced to 1 ms, the message read: "848ms; the device call settled at 803ms (the tunnel program did
  not answer in time); a 50 ms tick at most 3ms late; tunnel calls during Forget: devices allow, retire --coordinator".
  Restored after.

Weakest premise: that the 50 ms ticker itself adds nothing the test can feel; it is cleared in a finally.
