# kosmos#10380: the board reports its own memory

## Finished looks like
The board's status answer carries its own memory (rss, heapUsed, heapTotal, external, arrayBuffers, in whole MiB), and its log gets the same five numbers as one sentence at start and every hour after, so the split #10379 needed `vmmap` for is one read away on any computer, and a series exists after the fact.

## Decided
- `engine/selfmemory.js`: `read()` is `process.memoryUsage()` in MiB (cheap: no snapshot, nothing that pauses the board), `line()` the log sentence, `startHourly()` an unref'd hourly timer that survives a failed write.
- `/api/status` (`buildStatusBody`) carries `boardMemory`. Not in `statusForSibling`'s answer, which names its fields: another computer has no use for this computer's memory.
- The hourly line starts where the board announces its port (the real boot path), not in `start()`, so routing tests that call `start()` do not start a timer.

## Rejected
- `v8.getHeapStatistics()` or a heap snapshot: more detail, but a snapshot stalls the board and can double its memory while written (#10379's reason for not taking one).
- The diagnostics file as the only place: it is made only when a person downloads it; the hourly log lines reach it anyway through the board log it already includes.
- The daily report's words when the board is large: left as a later slice. It needs a threshold and wording for a person; the numbers come first.

## Weakest premise
That `rss` is the right headline. On macOS it leaves out compressed pages, so a board like 12-07's (5.4 GiB footprint, 0.4 GiB resident) reads small by rss. `external` and `arrayBuffers` still show retained Buffers whatever is compressed, which is the question #10379 asks; a footprint number would need a platform call.

## Tests
- `engine/selfmemory-10380.test.js`: MiB rounding, real values on this process, never throws, the log sentence, the hourly series and its stop, a failing write, and source pins for the two wirings (and not the sibling answer).
- `server.status-boardmemory-10380.test.js`: a real sandboxed board's `/api/status` carries the five numbers. Mutant (the field renamed): red.
- `engine.reachable`: `setUsageForTests` listed in SEAMS_5548.

## Review round 1 (Sonnet): no blockers; fixed
- The timer tests waited a fixed 50 to 75 ms: on a loaded runner that can flake. They now wait for the ticks with a 10 s bound.
- The wiring test pinned source text only, which passes on dead code. New `server.boardmemory-boot-10380.test.js` boots `server.js` as the program (PORT=0, sandboxed, fake tmux) and finds the memory line on stdout after the start line. Mutant (the startHourly call emptied): red. Stdout is the board's log on both platforms (launchd's board.log; win32boardlog's file on a task-started Windows board, as /api/diagnostics already reads it).
- "MiB in memory" overstated rss on macOS: the line now says "resident", and the module comment names the 12-07 case.

## Review round 2 (Opus, whole branch): no blockers, no should-fix
- Taken: the log line now says "resident (compressed pages not counted)", so a reader after an incident like 12-07's does not read 0.4 GiB as a small board.
- Deferred: a behavioural test that statusForSibling drops boardMemory. statusForSibling is not exported, and it copies named fields only, so a new field cannot pass through by accident; the source pin stays.
- Noted, no change: memoryUsage() per status build is cheap; the boot test's sandbox is swept by tmpscope after the board is confirmed dead.
