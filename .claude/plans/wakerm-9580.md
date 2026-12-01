# wakerm-9580: server.task-wake-8669.test.js removes its sandbox with retries (kosmos#9580)

**Done means:** the file's after hook cannot go red when a board timer writes into the sandbox during the
remove, as it did once in CI on #9524 (run 46585509344).

**Measured:** not reproduced in place: 120 runs on main, four lanes under load, 0 reds. The mechanism, alone: a folder
whose root entry is recreated while it is removed fails ENOTEMPTY in 68 of 100 trials with main's plain rmSync, and in
0 of 100 with maxRetries 10, retryDelay 100.

**Decided:** retry the remove (Node retries ENOTEMPTY with maxRetries) and make it best effort (try/catch), the form
server.world-boot-sandbox-2628 already uses; tmpscope removes anything left when the file exits, so a remove that still
loses cannot fail the file. (Review 1: retries alone make a red rarer, not impossible.)

**Rejected:** stopping the board's timers before the remove (server.js has no seam to stop them: dozens of setInterval/setTimeout calls, 75 .unref() calls;
adding one is a board change for a test's cleanup).

**Weakest premise:** which writer it was. The error names the sandbox root, so an entry there was recreated after the
remove emptied it (a timer making the data folder again would do it); not seen directly.
