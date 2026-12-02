# missedruns-9655: a repeating task says its missed runs (kosmos#9655)

Branch only, not for 0.8.41. PR when merges open for 0.8.42.

## Done when
A repeating task whose last run is older than one interval plus grace says so in `kosmos task show`:
"Missed: The last run was Nov 28 at 9am; 3 scheduled runs since then did not happen." Tests cover a
missed day, a missed week, a hold, an unchanged run, and Kosmos not running at the due time.
Nothing on hold, just made, or closed says it. When the next run is due never changes.

## Slice A: the sentence
- `engine/taskrepeat.js` `missedLine` builds it; `taskrepeat.fieldsOf` sends it as
  `repeatMissedLine`, `server.js` passes it on, and `kosmos task show` (`engine/tasklist.js`) prints it.
- A task on hold sends no missed fields at all (review round 2), so the page row and `task show` agree.
- So does a task in a paused or archived project (review rounds 6 and 8), as repeatdue and missedtell already skip
  them: `projectPaused` from tasks.allTasks, and the projects list now sets it too.
- Rejected: the same sentence on the page. The row already says "Missed 3 runs, the latest due
  today at 9am" and the last run in the same row, so it would repeat. Tried at 4e527a8456, reverted.
- Left as they are: the once-per-slot due tell (repeatdue.js, #8581) and the reviewer miss tell
  (missedtell.js, #4787).

## Slice B: "due while Kosmos was not running"
- Each down time is sought (nextAfter from its start), newest first, so a recent one is seen even
  past the miss count's cap; at most 99 slots are looked at, then "at least" (review round 6).
- The clause names the due time, not a cause (review round 4): the down time is looked up at the
  slot itself, so Kosmos may have come back inside the grace, or stopped just after the slot.
- `engine/boardup.js` keeps board-up.json: a beat once a minute; at a start or a beat, a gap of
  more than 3 minutes since the last beat is kept as a down time (90 days, at most 200). So a
  sleep the board process survives counts too (review round 1).
- A damaged board-up.json: the next beat or start replaces it with a fresh record. One it cannot
  open (permissions, a disk error) is left alone (review round 5).
  Losing its down times only drops the clause (review round 1: it used to stay off for good).
- Not restartnote's board-alive.json: `kosmos stop` deletes it, and a deliberate stop is still
  time Kosmos was not running.
- Uninstall removes the file (setup.sh), storecheck names it, tools/test-install.sh
  EXPECTED_ADDS lists it.
- It says the board was not running, never that the computer was off.

## Weakest premise
A down time can start up to a minute late (at the last beat); a forward clock step of more than
3 minutes reads as a down time, and so does an event loop blocked that long (the board did
nothing then either, so the words hold); a board never started before on this computer has no down times,
so its first misses get no clause; two boards sharing one data folder can each overwrite a down
time the other just kept (only the clause is lost).

## Known gap, left for a later slice (review round 2)
Time on hold still counts once the hold comes off: `missedRuns` counts from the last run, and a
task keeps no hold-ended time of its own (only its activity does). Fixing it changes `missedRuns`,
which the page count, repeatdue's nudges, missedtell and skippedBefore all share, so it is its own
reviewed change, not a rider on this one. What would change this: Josh or Splinter saying it
belongs in #9655.
