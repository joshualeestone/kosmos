# poolcap-10544: slice a3 of the poolup Mac upload work (kosmos#10544)

The design is `.claude/plans/poolup-10544.md`. Slice a1 (`poolstate-10544`, PR #12036) built the state file's pool block;
slice a2 (`pooltable-10544`, PR #12040) built the name table file. This branch, stacked on a2, finishes "Order of work"
item a: the table's CAPS from plan section 1.

## In this slice
- engine/backuppooltable.js:
  - `compact({ evict: { indexCap, keepNames? } })` applies the PROVED cap: indexCap plus the distinct names the kept stat
    entries use. Past it, PROVED entries with the OLDEST lock (then name) lose their proof and keep their seal as a
    CANDIDATE, written in the same atomic rename. Never a name of the last completed manifest, of the pending manifest
    (`pending.names`), or of keepNames (this run's predictions). Answers `{ evicted }`.
  - `counts()` and `sealCapFor(indexCap)` (four times indexCap): the seal cap the run compares with.
  - `oldestSealNames(n)`: names with no proof, oldest seal period first, for the HEAD pass at the seal cap. An
    `unknown` answer is the existing `drop`.
  - Every new walk yields every LINES_PER_TURN entries.
- engine.reachable.test.js: sealCapFor excused until slice d wires it.
- Tests: engine/backuppoolcap-10544.test.js (new).

## Not in this slice (next)
- b: the HEAD request itself, grants and PUTs (backupupload).
- d: the run choosing indexCapFor, running the HEAD pass at the seal cap, and setting ROTATION OWED when still at it.
  oldestSealNames(n) has no cursor: names HEAD answers `present` (an evicted entry's object still exists) stay at the
  front, so the pass must ask for a large n and page through it itself, or it never reaches droppable names (review a3
  round 4).

## Decided
- Eviction lives in compaction, not as journaled demotions: one atomic write instead of thousands of flushed lines,
  and a crash leaves either the old file or the new one. Rejected: a 'd' line per evicted entry.
- When protected names leave fewer evictable entries than the excess, fewer are evicted: the cap never evicts a
  protected name. The run sees it in counts() and the seal cap's HEAD pass is what bounds the file.

## Weakest premise
That a proof's `lock` is a fair age to evict by. A proof extended last week reads as young even if its file is long
gone from the tree; the stat cache, not the lock, is what knows that, and its names enlarge the cap.

## Accepted residuals (reviewed)
- counts() and oldestSealNames() check no wall-clock deadline: both are in-memory walks that yield every LINES_PER_TURN
  entries and do no I/O (review a3 round 2).
- No test can tell leastK's bounded selection from a full sort at the sizes a test builds (the walk around it yields
  either way); leastK's ORDER is tested through eviction, where its mutants are red (review a3 round 2).
- The protection recheck and the in-memory demotions after the write run in one turn (about 20 ms and 36 ms measured at
  500,000 names), next to the accepted synchronous join and write.
- The first protected-name set in victims() is built in one turn (it is the size of the manifest plus predictions).
