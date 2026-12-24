# remotewait-11821: the #648 connector-spawn wait gets 15 s

## Why

`engine/remote.test.js`, "#648: enrolled with nothing set dials the REAL relay and coordinator, with no CA flag", timed out at its 5 s wait three times on 12-23 and 12-24, on PRs that do not touch it (a JSON-only change on Windows CI, the merge pool's probe beside other work, and a Windows shard at 5288 ms). Each time the machine was loaded.

## Reading (corrected in review round 1)

The red is a race, not only a slow machine. `setupComplete` calls `ensure(localPort)` itself (engine/remote.js, after a successful register), and `resetForTests` does not reset `localPort`, so in a full-file run it still holds the previous test's port (4380) and a connector is spawned during setup. The test then removes the record file and calls `ensure(4400)`, which finds that live child and spawns nothing. When the setup child is slow enough to write its record before the `rmSync` (a loaded machine), that record is deleted and no new `run` ever arrives: the wait times out however long it is. Alone, the test passes because `localPort` is unset and setup spawns nothing.

## The change

In the test only:
- `remote.resetForTests()` right after `setupComplete`, as the neighbouring tests do, so the setup connector is stopped and `ensure(4400)` is the one that spawns.
- The wait matches only a `run` call carrying `127.0.0.1:4400`, so a late line from the stopped connector cannot satisfy it.
- 15 s for the wait, as the #4277 test's wait just above it, since the fake connector is a fresh process.

No engine code changes.

## Rejected

- Only raising the wait to 15 s (my first cut): it cannot fix the race, because the spawn it waits for never happens.
- Resetting `localPort` in `resetForTests`: a product test seam change for one test, and other tests may rely on the port carrying over.

## Weakest premise

That all three sightings were this race. The forced-order control below reproduces the exact error text, but the CI logs cannot show which order happened there.

## Measured

- Control, forcing the bad order (a wait for the setup connector's record inserted right after `setupComplete`): main's test fails with "condition not met within 5000ms ... the connector to be spawned against the default relay" (274 pass, 1 fail); the fixed test passes (275 of 275).
- Without the control, `node --test engine/remote.test.js`: 275 of 275 pass.
