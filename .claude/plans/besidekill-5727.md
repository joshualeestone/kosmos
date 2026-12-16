# besidekill-5727: the SIGKILLed-beside arms kill the wrapper only once its watcher exists

Card: kosmos#5727 (flaky wall-clock tests), comment of 2026-12-14 01:50 UTC. Test only; `tools/queued-heavy.sh` is unchanged.

## What was wrong
The two #9139 arms in `tools/test-queued-heavy-4977.sh` about a SIGKILLed beside wrapper went red on two unrelated PRs
(#11049, job 151311299964; #11055, job 151326322156), after #11007 had already changed how long they wait. Both logs show
the second capped run starting within 1 s of the first (id stamp ...963, next start ...964; ...358 and ...359), so the
killed wrapper's slot already read as dead.

The arm sent its KILL as soon as "RUNNING BESIDE" was printed. The wrapper prints that before it starts the command and
the watcher. A KILL in that gap leaves no watcher, so the end note never comes, and no wait is long enough.

## What finished looks like
- The arm sends its KILL only after the wrapper's watcher is running, and says so in its result (`s14`).
- With a 2 s gap forced into the wrapper, before the command or between the command and the watcher, both arms pass.
- With the watcher's end note removed, both arms still fail.

## Calls made
- The watcher is found by its own `sleep 5`, not by counting group leaders as the #9118 arm's `wl9118` does. First try
  was that count; it failed with the gap forced between the command and the watcher. Job control is on there, and a
  beside run records its slot at that point with a `ps` pipeline, which leads a group too.
- `wl9118` itself is left alone: a main turn has no slot to record, so no such pipeline runs there.
- The wrapper's own gap is not closed: a real SIGKILL in that instant leaves a command with no watcher. It is a moment
  long, and closing it means starting the watcher before the command it watches.
  Weakest part: that is a judgement on size, not a measurement.
- Not included: the `EPERM` in `engine/remote.win32-connector-4597.test.js`'s cleanup (card comment of 12-12). Seen once,
  and the card says to act if it comes back.

## Validation
An excerpt of the file (its setup and these two arms) against copies of the wrapper, on this Mac:

| Arms | No gap | Gap before the command | Gap before the watcher | End note removed |
|---|---|---|---|---|
| main | pass | both fail | both fail | not run |
| this branch | pass | pass | pass | both fail |
