# kosmos#11874: limits on the compaction ceiling from #11873

Follow-up to kosmos#11873 (PR #11875). That review stopped at its 8-round cap, and this card carries what it left
open. Stacked on branch compactceil-11873; it is opened after #11875 merges.

## Why
- A compaction point had no lower bound: one odd `trigger: "auto"` row with a small `preTokens` became the ceiling,
  and readings between it and 1.25 times it showed full.
- Each transcript's first scan allocated up to 8 MB at once, then a string of the same size. Across 18 agents in the
  board's first snapshot that is about 150 MB of short-lived memory.
- An unfinished line longer than 4 MB was read again on every snapshot until its newline arrived. (An unfinished line
  of 4 MB or less still is; Claude Code writes whole lines, so that is a moment, not a pattern.)

## Change (`engine/status.js`)
- `COMPACT_FLOOR = 0.02`: an automatic row below 2% of its model's `limitFor` limit does not become the point,
  so it neither becomes the ceiling nor replaces a good point before it. On the fleet Mac 12-26 the smallest of 1976
  automatic rows was 200,074 against 1M, so no real one is near it.
- The scan reads `chunkBytes` (1 MB) at a time into one reused buffer. The pieces of a row that spans chunks are kept
  and joined once, at its newline.
- A line longer than `longLineBytes` (4 MB) is never parsed, finished or not. Unfinished, the scan moves past it and drops
  the rest of it when it is finished, so it is not read again on every snapshot. The limit used is the larger of
  `longLineBytes` and `chunkBytes`, so a line that long always spans chunks and is measured.

- A ceiling from the agent's own compaction is reported as watched (`ceilingAssumed: false`), so its `because` is
  "measured, against a limit we have watched it hit" and the memory panel's "assumed rather than watched" sentence is
  silent for it. A reading against the plain 1M assumption keeps the sentence, and so does a reading past the point
  (changed in review): that is when the point is in doubt, since Claude Code would have compacted there. Mona Lisa's ruling, 12-26 15:04
  (m19049): the sentence would be untrue, and a line a person does not need is cut.

## Decided and rejected (also on the card)
- Rejected for the lower bound: requiring the turn before the boundary to be near `preTokens`. It would need a JSON
  parse of every usage row in up to 8 MB.
- The floor is 2%, not 10% (changed in review): a person can set Claude Code to compact well below its window, and a
  point from that is real. 10% would have thrown such a window away and left auto-save silent, the failure #11873
  fixes. A point too low is corrected anyway: a reading 25% past it drops it.
  - Not measured: the smallest window Claude Code allows. Searching the installed binary for it failed its control.
  - Weakest premise: that nobody sets a window under 2% of their model's limit.
- Backlog restart, no code change. A transcript grown by more than 8 MB since its last scan keeps its old point and
  does not see a boundary in the skipped part.
  - A boundary in the new window with no known model does not replace a kept point whose model is known (changed in
    review). With nothing kept, it is stored but never used, so the reading falls back to 1M.
  - Skipping more than 8 MB needs the board to miss about two compaction cycles of one transcript.

## Checks
- `engine/status.test.js`, test `kosmos#11874`:
  - a point under the floor leaves 1M (with a reading the 25% rule would not drop), one at the floor is used, and a
    low row after a good point does not replace it;
  - after a backlog, a boundary with no known model does not replace the kept point;
  - with 64 KB chunks and 300 KB rows, a boundary is found and the scan reaches the end;
  - with 64-byte chunks every row spans chunks and is still read;
  - an unfinished line over the limit is skipped and marked so its rest is dropped, more of it is passed over without
    being read again, and what follows it is read;
  - a finished line over the limit is not read, both when dropped unfinished and when it ends in the crossing chunk;
  - with a chunk larger than the limit, a row that fits in one chunk is read;
  - (in the #11873 test) a ceiling from the agent's own compaction reads `ceilingAssumed: false` with the watched
    `because`, and (in this test) a reading past the point is assumed again.
- Mutants, one at a time in a separate worktree, each turned the test red: no floor at store time, no long-line drop,
  no length check on the first line, the leftover dropped after a newline, the rest of a dropped line read as a line,
  the rest of a dropped line kept and read again, an unknown-model row replacing a known point, and the limit allowed
  below the chunk size.
