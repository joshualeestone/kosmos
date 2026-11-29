# kosmos#9373: a failed sync taskkill keeps both streams (follow-up to #7451)

Stacked on 7451-orphan. win32stop's run() kept `e.stdout || e.message` for a failed taskkill, so with /T (SUCCESS lines
on stdout, ERROR lines on stderr) our own pid's ERROR line was lost behind a child's SUCCESS, and the board-log note said
"failed" where the async path says "no such process" (the stale-pid sign #7451 hunts).

## The call
The failed-output step is a pure function, failedOutput(e): stderr first, then stdout, else the message. run() calls it.
Stderr first so the first line, which finishKill quotes as the reason, is the error rather than a child's SUCCESS.
With stderr kept, finishKill's "already gone" check would have matched a child's "no running instance" too, so it
is anchored to our pid, through the same taskkillSaid the note uses (review round 1): any answer but "failed"
(ours ended, or ours was not there) lets the look-again decide, on both paths, which read the same two streams
(review round 2: an exit-1 reply with our SUCCESS was first read as a failure). taskkill's whole-command "INFO: No running
instance" (no pid; #6243 pins it as gone) is kept. A message of another shape now reads as "could not close", the
under-claiming direction; the look-again still decides when it is read as gone.

## Tests
- failedOutput: both streams, stdout only, a Buffer stderr with a blank stdout, neither, and null.
- The sync path with that output notes "no such process", as the async path does.
- Ours ended while a child had left (exit 1): both paths read it as gone.
- A child gone while ours was denied: not read as ours gone. With the look-again answering "alive", the old code also
  failed the stop; what tells them apart is the reason it gives (ours, not "still running").
- A mutant keeping stdout only fails both.

## Not covered
run()'s one call to failedOutput: run() calls the real taskkill.exe, which no test reaches. The call is one line.

## Weakest premise
That execFileSync's error carries stderr as text or a Buffer (it does with encoding utf8, as run() sets it).
