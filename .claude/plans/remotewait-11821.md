# remotewait-11821: the #648 connector-spawn wait gets 15 s

## Why

`engine/remote.test.js`, "#648: enrolled with nothing set dials the REAL relay and coordinator, with no CA flag", timed out at its 5 s wait three times on 12-23 and 12-24, on PRs that do not touch it (a JSON-only change on Windows CI, the merge pool's probe beside other work, and a Windows shard at 5288 ms). Each time the machine was loaded.

## Reading

`ensure()` spawns the connector at once: a fresh setup leaves no restart timer and no register in flight, so nothing between `ensure(4400)` and `spawn()` waits on a timer. What the test waits for is the fake connector to start and write its first record line. On a loaded shard that is a process start plus a file write, and it can take past 5 s. The file's other waits on the fake connector (the tunnel coming up, a restart, a register) already use 15 s.

## The change

One wait, in the test only: `until(..., 15000)` with a comment naming the card. No engine code changes.

## Rejected

- Finding what delays the spawn under load: the delay is the fake's own process start, which the product does not control and the test does not measure.
- Raising eventually.js's default for every wait: it would hide real slowness in waits that are not process starts.

## Weakest premise

That every red was load. If the spawn were genuinely skipped (an early return in `ensure()`), 15 s would fail the same way, so a red after this change is still a real signal.

## Measured

`node --test engine/remote.test.js`: 275 of 275 pass on this Mac, #648 in 109 ms unloaded. Not reproduced under load.
