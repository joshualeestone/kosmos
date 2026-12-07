# wintokenrm-10269: the Windows token test's sandbox removal survives a brief lock

**Finished looks like:** `engine.boardauth.win32-928.test.js` cannot go red because a file in its sandbox stays locked for a moment after the board stops, and a boot failure reports the boot's own error.

**Why:** run 47708886819 (PR #10236, macOS-only change) went red on `rmSync` EPERM after every assertion passed.

**Change:** the two `finally` removals use `removeTree` (test-support/remove-tree.js: about 7 s of retries on EPERM, EBUSY, ENOTEMPTY, EACCES, then a named throw). The two boot-failure removals go through `cleanupAfterBootFailed`, which drops the cleanup's own error so the boot error is thrown; tmpscope sweeps a leftover at exit.

**Rejected:** rmSync's own `maxRetries` (my first version): remove-tree.js records that it does not retry this hold on every Node 26, so the retry may not have been real. Swallowing every cleanup failure: it reverses remove-tree's rule that a leftover stays red.

**Proven (macOS):** a bare rmSync throws on a locked folder; removeTree removes the same kind of folder on its 4th try once the lock clears. The Windows cases skip here; CI's Windows job runs them.

**Not covered:** waiting for the board's whole process tree before removal (a follow-up idea from review: it would remove the cause, and board-child has no tree wait today).

**Weakest premise:** that the lock clears within removeTree's 7 s. If something holds it longer, the test stays red, as remove-tree intends.
