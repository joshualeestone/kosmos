# repeatstep-9485: a flaky Windows test waits past a folder-time step (kosmos#9485)

**Done means:** the test waits 50 ms before it removes the request it has just had read, and passes repeatedly on hosted Windows, with the unfixed one seen red there.

**Cause:** communitysend caches pending retirements by the folder's modified time; on Windows the creation and the removal can share one step. The board resets the cache for its own changes, so the product is left alone.

**Rejected:** a product change (re-reading the folder on every lookup, for a case nothing here makes).

**Weakest premise:** 50 ms is past any step; files moved in about 2 ms, with a 15.6 ms clock tick as the coarse case.

**Measured on hosted Windows** (run 46463606051, three machines, the two arms alternating): main red 65 of 180, this branch 0 of 180.
