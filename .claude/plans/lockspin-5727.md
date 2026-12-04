# lockspin-5727: the leftover-lock test asserts the answer, and the clock only as a ceiling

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
(`filelock.js` `LOCK_WAIT_MS`; no override is set for this file or in the suite's runners), so 7663 ms was not the
lock loop running long: by reading, the only way past 2 seconds there is the file calls themselves being slow (the
steal, the write, and two removals that sit outside the deadline and retry with sleeps on Windows by design: the
stolen folder's, and the lock's own at release). That is a busy Windows runner, not a spin.

**Not shown:** that the Windows runner's file calls were slow in that run. I have its message only, and no Windows
computer. This is the reading that fits the code.

## The change

The test now asserts the answer first, and the clock only as a ceiling:

1. the message was recorded. This is what tells a working steal from a broken one: with a steal that fails on a
   non-empty folder the loop turns until its 2-second wait runs out and answers "busy", so nothing is recorded;
2. under 15 seconds, as a ceiling for a real hang (the 15 seconds measured before the fix).

It also counts the turns at the lock (every turn of the loop begins with a `mkdir` of the lock) and puts the count
and the time in both messages, so the next red says which it was. The count is not a bound.

## Measured

| arm | result |
|---|---|
| as changed, three runs | green; a probe printed 2 turns, 23 ms |
| the engine's steal turned back into a removal that fails on a non-empty folder (the old bug) | red: `a lock with a file in it wedged the conversation for good (14 turns at the lock, 2053ms): this conversation is locked by another window...` |
| the whole file | 149 pass, 0 fail |

## Calls I made

1. **The answer carries the test, not the clock.** The old test had the same `recorded` check, but after the clock,
   so the Windows red never showed whether the write had in fact worked.
   Rejected: scaling the 5000 ms by the suite's time scale (the scale is measured once for a run; a burst of slow
   file calls inside one test is not what it measures).
2. **The turn count is a diagnostic, not a bound (review 1).** My first version asserted at most 5 turns. The
   reviewer read `filelock.js` and found two honest ways past 5 on Windows: a rename refused for a moment (a
   scanner holding the file inside the folder) is one turn every 20 ms, and a refused mkdir after the steal allows
   up to 25 turns inside its own 500 ms limit. A bound loose enough for that no longer separates the broken engine
   (14 or 15 turns here), and the recorded answer already does.
   *Weakest premise:* an engine broken so that it spins and still records in the end would pass, up to 15 seconds.
   I know of no such path; the loop either takes the lock or gives up as busy.
3. **The ceiling is 15 seconds, the hang that was measured,** not 5.

## Review

One round, nothing above minor on the counter; one finding leaning major, taken: the 5-turn bound could go red on
a correct engine on Windows (call 2). Also taken: the test comment said a spin is "about a hundred" turns while I
measured 15; the comment now says what was measured. Read by the reviewer and found fine: the counted path is
exactly the lock's path on every platform, `filelock.js` calls `mkdir` through the module object the test wraps,
`appendMessage` takes one lock, no wait override is set for this file, and the wrap is undone before any assertion.
The reviewer also notes two removals outside the lock's deadline that retry with sleeps on Windows by design: slow,
not a spin.

Round 2: nothing above minor. The reviewer traced a steal that always fails to `recorded: false` with no fallback
write and no throw, and found old and new tests alike on a loop with no deadline (both hang; neither asserts).
Taken: the comment's turn count (14 or 15, as measured), and the two removals and the no-override condition above.
Named by the reviewer as the one thing lost: an engine that records but holds the board's thread for 5 to 15
seconds would now pass. None exists today.

## Not measured

- Windows, at all. I have not run it there.
- What took 7663 ms in the one red run. The old clock assertion fired first, so that run never showed whether the
  message was recorded. If the next red says "wedged ... N turns", it is the engine; if it says "hung", it is time.
- Whether 15 seconds is loose enough for the slowest Windows runner. The one sighting was 7.7 seconds.
