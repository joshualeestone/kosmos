# pageword-10327: the cut says a red page check when the runner knows it

Card: kosmos#10327. Asked by the PM on 2026-12-07 after the first 0.8.51 cut ran 2 h 19 min and then stopped on two page checks that were red from its first minutes.

## Problem

`tools/release.sh` runs the node suite in the background and the page layer in the foreground (`KOSMOS_CUT_PARALLEL=1`). When the page layer returns it waits for the suite, reads the suite's verdict, and only then the page layer's exit. A page check that fails for good early is known to the runner, sits in a log on the gate machine, and is said about two hours later.

## Decision

Say it at once; stop nothing; change no verdict.

1. `tools/browser-checks.sh`: `bc_say_new_failures` prints `FAILED-NOW:  <entry>` for each entry of `FAILED` not yet said. Called at the start of `run_one` and once before the summary.
2. `tools/lib/page-failed-list.sh`: `kosmos_page_red_watch <log> <version> <stop file> [seconds] [record]` prints one line per such entry, once, and appends one line to the record of cuts. It ends after the stop file appears, with a last read.
3. `tools/release.sh`, overlapped branch only: start the watch beside the page layer, write the stop file when the page layer returns, reap it.

## Rejected

- Routing all 24 `FAILED+=` sites through one helper: a larger edit to a file every cut depends on, and it would not cover entries added from `tools/lib/bc-quarantine.sh`.
- Stopping the cut at the first final red: needs a safe way to end the suite's process tree from inside the cut. Its own change (the card's choice 2).
- Running the whole page layer before the suite: it takes hours itself, so it only moves the wait.

## Tests

- `tools/test-page-red-watch-10327.sh` (new, in `test:shell`).
- Seven arms in `tools/test-cut-parallel-region.sh`.
- Mutations on copies, each red: the cut does not start the watch; the watch reads first-attempt FAIL lines; `run_one` does not call the function; the watch forgets what it said; no last read; the runner repeats entries; the early word turns the cut red by itself; the record line is not written.

## Not measured

A real page run printing the line: no browser was started for this work. The pull request's own page job is the first real run.

## Weakest premise

That somebody reads the cut's output while it runs. The line goes to the cut's output and the record file, not to a room.
