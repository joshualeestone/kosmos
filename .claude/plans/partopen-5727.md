# partopen-5727: the part-file cancel test stops depending on how fast the event loop is

Card: kosmos#5727 (wall-clock tests). One test, test file only:
`cancel while the part-file open is still queued leaves nothing behind (#458)` in `engine/connect.test.js`.

## Sightings

Red on pull requests that do not touch it, with the same message each time
(`the .part open was expected to still be queued behind the saturated pool`, actual one `.part` file):
PigeonPete locally on 2026-11-30 beside another suite, and twice on CI on 2026-12-04 (pull request #9861, one shard,
its first run and its rerun).

## Cause, measured

The test pins the engine's `.part` open behind a busy thread pool: eight `pbkdf2` jobs of a fixed size, started
before the download. It then waits for the first bytes and asserts the file does not exist yet.

How long the pool stays busy is a fixed amount of work. When the first bytes arrive depends on this process's event
loop. Measured on this computer, three runs: bytes at 64, 74 and 65 ms; the pool busy for 341, 315 and 310 ms. So
the margin is about a quarter of a second. On a runner where the loop is held longer than that, the open has already
run when the test looks.

**Control:** with the pool's jobs made small (20,000 iterations, so the pool frees before the bytes arrive), the test
as it was is red 2 of 2 with exactly the CI message.

## The change

A missed window is the harness failing to set up its race, not the engine failing. So the test now tries again with
the pool held four times longer (800,000, then 3,200,000, then 12,800,000 iterations). Between tries it cancels,
waits for that try's pool work, and starts the engine's state afresh (the stored record of the cancelled try and the
Claude config are not put back; the reviewer found no effect from either). Only a window that cannot be opened in three tries is a failure, with the old
message plus how many holds were tried.

Nothing after the precondition changes: the cancel, the wait for the pool, and the check that nothing is left.

## Measured after the change

| arm | result |
|---|---|
| as changed, three runs | green, the first hold used each time, 0.4 to 0.5 s |
| the first hold too short (20,000) | green 2 of 2: window missed once, opened on the second hold, 1.4 to 1.5 s |
| every hold too short | red, with the precondition's message |
| the engine's guarded sweep removed (`connect.js`, the #458 arm), first try | red: `the posthumously created file survived` |
| the same, with the window opened on the second try | red, same message |
| the whole file | 115 pass, 0 fail |

So the retry path runs, a window that cannot be opened still fails, and the test still catches the engine bug it
exists for, on the first try and after a retry.

## Calls I made

1. **Retry with a longer hold, not one long hold for every run.** A hold long enough for the slowest runner would
   cost every run seconds of four busy threads. The retry costs nothing unless the window was missed.
   *Weakest premise:* three holds are enough. The longest is sixteen times the first, about five seconds of pool
   time here; a runner whose loop is held longer than that would still go red, with a message that says so (a try whose
   first bytes take over ten seconds fails on the wait's own bare message instead).
2. **Not a pool blocker that is released on demand.** That would remove the guess entirely, but the pool hands out
   work in order, so jobs added later cannot hold an open already queued, and I found no portable job that blocks a
   pool thread until told to stop.
3. **Not a seam in the engine** to delay the open. The test's value is that the real open is what is late.

## Review

One round, nothing above minor. The reviewer read the engine for what a first try can leave behind and found the
second try safe: a stale flow's sweep and progress are gated on the driver, a missed try's file is unlinked by the
cancel, and each try's pool work is awaited before the next. Taken: the teardown now waits for the pool work, so a
failure mid-loop does not leave the pool busy into the next test; a missed hold says so in the test's output; two
sentences here that claimed more than the code does. Left: the wait after a missed try is mostly empty on a Mac (it
does real work only on Windows, where a removed open file's name can linger).

## Not measured

- The third hold opening a window (the arms cover the second hold, and every hold missing).

- What the CI runner was doing when it went red. The control reproduces the message; it does not show the runner.
- Windows. The test runs there too; the change uses nothing the old test did not.
- The second sighting's neighbour ("a fresh download sweeps other versions' leftovers", red right after this test in
  the same run). I take it as a consequence of this test's red leaving state behind, and have not shown that.

## Not in this change

The other `engine/connect.test.js` timing tests noted on the card, and the Windows lock time-limit test.
