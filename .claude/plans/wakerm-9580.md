# wakerm-9580: server.task-wake-8669.test.js removes its sandbox with retries (kosmos#9580)

**Done means:** the file's after hook cannot go red on ENOTEMPTY when a board timer writes into the sandbox during the
remove, as it did once in CI on #9524 (run 46585509344).

**Measured:** not reproduced in place: 120 runs on main, four lanes under load, 0 reds. The mechanism, alone: a folder
whose root entry is recreated while it is removed fails ENOTEMPTY in 68 of 100 trials with main's plain rmSync, and in
0 of 100 with maxRetries 10, retryDelay 100.

**Decided:** retry the remove (Node retries ENOTEMPTY with maxRetries), the form two other board tests already use;
tmpscope removes anything left when the file exits.

**Rejected:** stopping the board's timers before the remove (server.js has no seam to stop them: 75 unref'd intervals;
adding one is a board change for a test's cleanup).

**Weakest premise:** which writer it was. The error names the sandbox root, so an entry there was recreated after the
remove emptied it (a timer making the data folder again would do it); not seen directly.
