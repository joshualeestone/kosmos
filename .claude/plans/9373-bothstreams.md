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
fail-closed direction (chosen because it is closed, not because it is free: a false failure makes a removal PARTIAL
and refuses a restart that happened); the look-again still decides when it is read as gone.

## Review round 4
- A "could not be terminated" whose Reason is not "no running instance" (a child still alive, say access denied) is a
  failure even when ours ended: /T did not do its job. Before this branch both paths also read that reply as a failure.
- The reason quoted is our pid's ERROR line with its Reason line, else the first "could not be terminated" with its
  reason, else the first line; lines split on CRLF too.

- The 128 reading moved into taskkillSaid only (review round 5), after the live-child rule, so a 128 that also shows a
  child still alive is a failure too.

- Review round 6: the reason quoted is the line that made it a failure first; and a reply with children of ours ended
  and nothing failed reads as "ended it", because the async runner cuts each stream at 2000 characters and /T lists
  the children first, so our own SUCCESS line can be cut off.

- Review round 7: a lone SUCCESS for a child of ours (exit 1), which #7451 read as a failure, now lets the look-again
  decide (pinned in both directions); a stream cut right after a child's "could not be terminated" is a failure.

## Tests
- failedOutput: both streams, stdout only, a Buffer stderr with a blank stdout, neither, and null.
- The sync path with that output notes "no such process", as the async path does.
- Ours ended while a child had left (exit 1): both paths read it as gone (the async half also passed before this
  branch; the sync half is the one that tells them apart).
- Ours ended but a child could not be (access denied): a failure on both paths, quoting the child's reason.
- A child's line first: the reason quoted is ours with its Reason line.
- A child gone while ours was denied: a failure, quoting ours.
- Checked by hand, not a test: a mutant of failedOutput keeping stdout only fails the first two.

## Not covered
- A stream cut in the MIDDLE of a child's ERROR line (the async runner's 2000-character cut) leaves nothing to match, so
  the reply can still read as gone; only a cut between an ERROR line and its Reason is caught. No worse than before.
- The children-ended rule needs a real exit code, so a timeout stays a failure (review round 8; not re-reviewed).
- run(): nothing now: one test opens the live gate for itself and stubs execFileSync, so the real run() and
its call to failedOutput are exercised. A real taskkill.exe is still reached by no test.

## Weakest premise
That execFileSync's error carries stderr as text or a Buffer (it does with encoding utf8, as run() sets it).
