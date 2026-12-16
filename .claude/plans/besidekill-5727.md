# besidekill-5727: the SIGKILLed-beside arms kill the wrapper only once its watcher exists

Card: kosmos#5727 (flaky wall-clock tests), comment of 2026-12-14 01:50 UTC. Test only; `tools/queued-heavy.sh` is unchanged.

## What was wrong
The two #9139 arms in `tools/test-queued-heavy-4977.sh` about a SIGKILLed beside wrapper went red on two unrelated PRs
(#11049, job 151311299964; #11055, job 151326322156), after #11007 had already changed how long they wait. Both logs show
the second capped run starting within 1 s of the first (id stamp ...963, next start ...964; ...358 and ...359), so the
killed wrapper's slot already read as dead.

The arm sent its KILL as soon as "RUNNING BESIDE" was printed. The wrapper prints that before it starts the command and
the watcher. A KILL in that gap leaves no watcher, so the end note never comes, and no wait is long enough.

A second race sat in the same arms (review 1). The second capped run was started after the KILL and had to meet the held
slot before the watcher stopped the command, a few seconds at most. With that run held back 8 s the arm failed.

## What finished looks like
- The KILL goes only after the wrapper's watcher is running and the second run has said it is waiting; a red names which
  of these was missing.
- Both arms pass with a 2 s gap forced into the wrapper, before the command or between the command and the watcher, and
  with the second run held back 8 s.
- With the watcher's end note removed, or the command's group left out of the slot, an arm fails.

## Calls made
- The watcher is found by its own `sleep 5`, not by counting group leaders as the #9118 arm's `wl9118` does. First try
  was that count; it failed with the gap forced between the command and the watcher. Job control is on there, and a
  beside run records its slot at that point with a `ps` pipeline, which leads a group too.
- The killed run's command ignores TERM and its grace is 6 s (was 2). The second run is seen waiting before the KILL, so
  only its start time still shows that it waited afterwards too; the command living through the grace puts seconds
  between a run that waited and one that did not. It costs about 5 s of test time.
- `wl9118` itself is left alone: a main turn has no slot to record, so no such pipeline runs there.
- The wrapper's own gap is not closed: a real SIGKILL in that instant leaves a command with no watcher. It is a moment
  long, and closing it means starting the watcher before the command it watches.
  Weakest part: that is a judgement on size, not a measurement.
- Not included: the `EPERM` in `engine/remote.win32-connector-4597.test.js`'s cleanup (card comment of 12-12). Seen once,
  and the card says to act if it comes back.

## Validation
An excerpt of the file (its setup and these two arms) against copies of the wrapper, on this Mac:

| Change to the wrapper | main | this branch |
|---|---|---|
| none | pass | pass |
| 2 s gap before the command | both fail | pass |
| 2 s gap before the watcher | both fail | pass |
| second run held back 8 s | not run (this branch's first version: second arm fails) | pass |
| watcher's end note removed | not run | both fail |
| command's group left out of the slot | not run | second arm fails (it starts 8 s before the note) |
