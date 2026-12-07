# leftoverstime-10253: the 30-agent delete-leftovers test has room on a busy runner

**Finished looks like:** the "#8547: with more than 25 removed agents" test cannot be killed by its exec limit on a CI runner 13 to 20 times slower than a loaded Mac, and every other call in the file keeps its 30 s limit.

**Change:** `cli()` takes an optional limit (default 30000); the 30-agent Mac call passes 90000. Assertions unchanged.

**Measured:** about 100 ms an agent for the Mac CLI here (node and curl per agent); small Mac siblings 0.9 s here, 12 to 20 s on CI; 30070 ms at failure. Suite per-test ceiling 10 minutes.

**Rejected:** 26 agents (about 11% less work, no real headroom); a cheaper CLI loop (product change, its own card if wanted); scaleBudget (scale is 1 on CI).

**Proven:** perturbed red at a 1 s limit; file 23 of 23; pre-pr passed.

**Weakest premise:** a runner is never more than about 30 times slower than this Mac.
