# walkyield-8738: the hand-over's folder count yields to the event loop

Card: kosmos#8738, item "`folderBytes` walks up to 200,000 entries synchronously on the board's event loop; yield
every few thousand."

Stacked on sessionwhole-8738 (PR #11724), which changes the same part of handoversend.js; rebased onto main after
it merges.

## Decision

- `folderBytes(dir, every)` stays a depth-first walk with sync reads, and awaits a `setImmediate` turn every
  `WALK_YIELD` (2,000) entries. `every` is for tests only; a missing or bad value uses the default.
- The async reaches up the one path that calls it: `rootsFor`, `packAfterTie`, `packInput` are async, and `tick`
  (already async) awaits `packInput`. Tests that call `packInput` await it.
- Rejected: `fs.promises` readdir per folder (a turn per folder is far more than needed, and a folder of 100,000
  files is still one sync-sized read); a worker thread (a new moving part for a count).

## Tests

- New: a folder of 37 entries counted with a turn every 10 gives other work at least 3 turns, and the byte count is
  the same with the default step and with a bad one. Red with the yield removed (0 turns).
- Existing `packInput` tests, now awaited: handoversend-8710, handoverrecv-8710 (the end-to-end both-halves test).

## Weakest premise

That a turn every 2,000 entries is short enough. Measured once on this Mac (load 9 on 12 cores): 10,020 entries
counted in 25 ms, longest stall between turns 7.4 ms. One readdir of a single very large folder is still one call
(no turn inside it). Would change it: a board that still stalls while a large folder is counted.
