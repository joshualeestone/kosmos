# pooltable-10544: slice a2 of the poolup Mac upload work (kosmos#10544)

The design is `.claude/plans/poolup-10544.md`. Slice a1 (`poolstate-10544`, PR #12036) built the state file's pool block.
This branch builds the second half of its "Order of work" item a, minus caps and eviction: the NAME TABLE file of
section 1 and the UNKNOWN reading at parse.

## In this slice
- engine/backuppooltable.js (new): the name table beside the state file (header line naming the block it belongs to,
  then a journal of seal, proof and stat-cache lines). One job queue per path, shared by every table on it, and a per-path write count (a table another table has written past refuses to write); every append, flush and close under a
  deadline; an abandoned write is fenced (its path stays unsettled until it settles, and nothing after it is trusted);
  a NUL byte or a cut line is a lost record, never a parsed one; compaction writes a whole new file and renames it.
- engine/backupstate.js: tableFileFor, and the UNKNOWN reading taken at parse: no block (or a legacy one) with a name
  table at the path means no recorded key owns that table, so a rotation is owed (on the block, or through forEpoch).
- Tests: engine/backuppooltable-10544.test.js (new).

## Not in this slice (next)
- Rest of a: caps and eviction (indexCapFor and stat names, the seal cap of 4x), the HEAD pass.
- b, c, d of the design's order of work: scan keys, the run acting on the table, rotation, and backuprun acting on
  poolLeftOut.

## Accepted residuals (stated, reviewed)
- The final synchronous write in compaction and startTable has no deadline (a hung disk there hangs that call).
- No test for the 'toolarge' read path: it needs a string over 512 MiB.
- appendLine's lstat-on-append adds value only on Windows (O_NOFOLLOW covers macOS); its mutant survives here.

## Weakest premise
That an lstat error other than ENOENT means a table is there. It costs a rotation when wrong, never a lost seal, which
is the direction the design asks for (review a2 round 2).
