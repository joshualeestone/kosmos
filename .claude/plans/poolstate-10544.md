# poolstate-10544: slice a1 of the poolup Mac upload work (kosmos#10544)

The design is `.claude/plans/poolup-10544.md` (5.23, design review 32 converged). This branch builds the first half of
its "Order of work" item a: the STATE FILE pool block of section 1, and the poolLeftOut sentence of section 2.

## In this slice
- engine/backupstate.js: the block's fields (POOL_FIELDS), each cleaned on its own on read and write; a block never fails
  a write (a bad key field leaves it out, and writeState returns { poolLeftOut }); legacy in memory only; forEpoch and
  withPool keep a block whole, and a new epoch carries all but the key and the bucket.
- Tests: engine/backuppool-state-10544.test.js (new), engine/backuppool-10544.test.js (two cases changed: a bad block is
  left out instead of throwing, and every field is written).

## Not in this slice (next)
- a2: the name table file (header, journal, compaction, caps, stat cache, pending) and the UNKNOWN reading at parse.
- d: backuprun acting on poolLeftOut, and a setMark helper (review a1 round 1 NIT 2) when marks are first written.

## Weakest premise
No caller relies on writeState throwing for a bad pool block (all five in backuprun.js and the companybackup e2e tool
ignore its result and catch its throws). If one did, a bad block would now pass silently; the plan requires that
(review 25), and poolLeftOut is how a caller sees it.
