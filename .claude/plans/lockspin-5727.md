# lockspin-5727: the leftover-lock test counts the spin instead of timing it

Card: kosmos#5727 (wall-clock tests). One test, test file only:
`a leftover lock that cannot be REMOVED does not spin forever` in `engine/chat.test.js`.

## Sighting

One, on Windows: pull request #9870, windows shard 2, 2026-12-04: `it spun for 7663ms rather than answering`.
#9870 changes one Swift test file and its plan files, nothing the Windows job compiles or runs.

## Why it could fail

The test puts a stale lock folder with a file inside it in the way, writes a message, and asserted only that the
write took under 5000 ms. The bug it exists for is a spin: before the fix the loop retried a failing removal every
20 ms for good (15 seconds measured, stopped by hand).

A clock cannot tell a spin from slow file calls. The lock's own wait is at most 2 seconds
(`filelock.js` `LOCK_WAIT_MS`), so 7663 ms was not the lock loop running long: by reading, the only way past 2
seconds there is the file calls themselves being slow (the steal, the removal of the stolen folder, the write).
That is a busy Windows runner, not a spin.

**Not shown:** that the Windows runner's file calls were slow in that run. I have its message only, and no Windows
computer. This is the reading that fits the code.

## The change

The test now counts what a spin is. Every turn of the lock loop begins with a `mkdir` of the lock, so the test counts
those. With the steal by rename it is two turns (refused once, then taken). The assertions, in order:

1. the counter saw at least one attempt (or it could count no spin either);
2. at most 5 turns;
3. under 15 seconds, as a ceiling for a real hang;
4. the message was recorded, as before.

## Measured

| arm | result |
|---|---|
| as changed, three runs | green; a probe printed 2 turns, 23 ms |
| the engine's steal turned back into a removal that fails on a non-empty folder (the old bug) | red: `it took 15 turns at the lock (2154ms) rather than stealing it` |
| the whole file | 149 pass, 0 fail |

## Calls I made

1. **Count turns, keep a loose clock.** Rejected: scaling the 5000 ms by the suite's time scale. The scale is
   measured once for a run, and a burst of slow file calls inside one test is not what it measures.
2. **At most 5 turns.** The fixed engine takes 2; the broken one took 15 here in its 2-second wait.
   *Weakest premise:* on a runner slow enough that the broken engine fits 5 or fewer turns into its 2 seconds, the
   count would pass. The fourth assertion still catches that case: the broken engine gives up as busy, and the
   message is not recorded.
3. **The ceiling is 15 seconds, the hang that was measured,** not 5. It no longer carries the test.

## Not measured

- Windows, at all. The count is of calls the code makes on every platform; I have not run it there.
- Whether 15 seconds is loose enough for the slowest Windows runner. The one sighting was 7.7 seconds.
