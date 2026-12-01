# remotetime-9574: two slow node test files made faster with no check lost (kosmos#9574)

**Measured (each file alone on the mini):** engine/remote.test.js 255.5 s, engine.reachable.test.js 57.9 s.

**1. engine/remote.test.js.** Ten #3827 / kosmos#5422 tests needed a half identity (key and id, no certificate) on disk
before their real subject. They made it with a fake register that writes the files and hangs 15 s, killed by the
product's register bound KILL_BOUND_MS (5 s, chosen by #6140 after flakes; Mona Lisa chose not to shorten it, #9562).
Now the fake's 'partial-register-now' writes the same files and kills itself (SIGKILL). The bound is untouched and stays
set as a fallback. One test, whose subject is the kill itself, stays on the hanging fake and asserts timedOut === true
(Mona Lisa's point: otherwise the bound's kill of a hung register loses its only coverage). remote.js's register path
reads neither timedOut nor the exit code, so the nine tests do not depend on how the register died (two reviews traced it).

**2. engine.reachable.test.js.** Two tests each ran the 28 s orphan scan over the same inputs, differing only in skipping
triaged names. It runs once; the no-orphan test drops triaged entries from that result, which is exactly what its skip did.

**Rejected.** Shortening KILL_BOUND_MS (#6140 had to undo shorter bounds). A test-only wait knob in install/kosmos for
cli.sandbox and cli.busy-health (a design change in a hot file; a later slice). A cache of the iOS suites' builds (needs
its own review: a wrong key tests stale code).

**Weakest premise.** File time is not wall time: in the suite these files run beside others, so the run shortens only where
a slot would have waited on them.
