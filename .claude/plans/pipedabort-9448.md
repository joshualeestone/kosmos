# #9448: which child of `kosmos community` aborts in libuv uv__close, and why

Card: https://github.com/joshualeestone/kosmos/issues/9448. TEST-ONLY. This does not fix the abort; it makes the next one say its cause.

## Measured (this Mac, node v26.8.1, not under load)
- Node started with fd 0, 1 or 2 closed: 12 runs, 0 aborts. The card's lead is ruled out.
- `input.destroy()` in `_read_stdin_quiet`'s reader (#5576's cause on Linux): fd 0 keeps its type and inode for a file,
  a FIFO and a socket. 150 runs of the reader: 0 aborts. Not reproduced.

## Change
- `test-support/fd-trace.js`: a preload that records, in a file of its own, each node child's argv head and fds 0 to 2 at
  start, around a destroy of fd 0 to 2, at process.exit and at exit. A test's output gains it only after the abort.
- Wired into cli.community-words-and-piped-9238 and cli.community-comment-4373, where the abort was seen.
- `test-support.fd-trace-9448.test.js`: the trace sees a moved fd (control: an ordinary child has none) and adds nothing otherwise.

## Decided
- The reader keeps its `destroy()` for now: removing it would hide the step this watches. Hardening (no destroy; a crash
  named as a crash) waits for one traced abort.
- Weakest premise: that a traced CI run still aborts; the trace's file writes shift timing a little.

## Review round 1 (23:06 CST): 0 BLOCKER, 0 MAJOR (converged); 5 MINOR, 3 NIT
- Fixed: full inodes with dev (a pipe's is past 2^53); the trace file is opened once above fd 2; the second heredoc run and
  the reject paths carry the trace; ppid on each line; a throwing fd getter.
- Corrected claim: an abort in teardown comes after every `exit` line, so the trace does not always name the dead child.
- Limits kept: the words-and-piped peek runs with its stderr dropped, so an abort there is not seen. No abort has been traced.
