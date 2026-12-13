# besidenote-wait: the SIGKILLed beside arms read the killed run's own notes (kosmos#5727)

## Finished looks like
In tools/test-queued-heavy-4977.sh, "#9139: a SIGKILLed beside wrapper's watcher writes ITS end note" passes only when
the watcher wrote the killed run's own end line, and does not go red because the note came a few seconds late; the next
arm ("the next capped run waits for its command to stop") reads the same run's end and the next run's start from every
file the reader reads. Whole file green; with the watcher's note removed, exactly these two arms red.

## Cause
Run 48761259977 (PR #10777): the old arm waited 30 s of wall clock from the KILL for ANY `E queued-heavy-` line; the
note came the second that ran out. It was also vacuous: the second capped run writes its own E (measured on 12-11: a
35 s delay before the watcher's note left the old arm green).

## Change (test file only)
- The killed run's id from its S line (label cap-killed), read with a retry; its E line looked for after the second run
  ends, then up to 30 s; the second run's end is only where the wait starts (review 1: the slot reads free once the
  command's leader is gone, before the watcher's KILL and note).
- bl14: pending-tmp, pending, folding, then the log, each glob after the one before (kosmos_beside_runs_since's order,
  review 2), so a line folded in during a read is still met.
- The next arm: ea14 is the killed run's own E (not the first E in the log), sb14 from every file, both with a retry.
- 2 s of slack in sb14 >= ea14 (review 3: the next run can start between the leader's exit and the note, across a second
  boundary). Accepted weakening (review 4): a next run that broke the slot up to 2 s early passes that one comparison;
  the other conditions of the arm do not depend on it.
- Pipelines in small functions so every `$?` line reads its own command (.githooks/pre-commit #632).

## Weakest premise
That 2 s covers the gap between the slot reading free and the note's timestamp: the watcher's 0.5 s grace poll and its
KILL, for a command that dies on TERM (as here). A member that ignores TERM would stretch it to STOP_GRACE_S (2 s).

## Verify (through queued-heavy, on frozen copies of each commit, against current main)
- Final code: 279 of 279. Control (the watcher's `kosmos_note_beside_run end` removed from queued-heavy.sh): 277 of
  279, exactly these two arms red ("end ?" in the second).
- Same pair after each review round's fixes (rounds 1 to 3); the round 4 commit changes comments only.

## Ownership
#5727 is claimed:kano (an umbrella class card). Kano is on Mortals, unreachable since 12-12 18:00; Splinter's call
(12-13 09:57) is that I open this PR and say on the card that Kano can take it over when Mortals is back.
