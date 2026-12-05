# missedtell-10146: a run missed while Kosmos was not running is told to the person (kosmos#10146)

## The call
A repeating task with no reviewer named whose run was missed while Kosmos itself was not running (engine/boardup.js
down times) waits on the person in Needs Your Decision until it runs again, and the app icon counts it
(counts.missedForYou, added in status.waitingTotal). One item per task, however many runs the sleep missed: the card's
"one notice per missed run or one per wake" is answered by neither, it is one per task, cleared by the next run.

## Rejected
- A phone notification with words for a missed run: it needs a new kind at the coordinator (push.rs), and the relay is
  frozen for the 0.8.49 cut. Filed as kosmos#10152, after the freeze.
- Every missed run on a task with no reviewer: a miss while Kosmos ran is the owner agent's to answer (the nudge asks it),
  and putting each one on the person would fill Needs Your Decision with late agents.
- One notice per wake: there is no notice object to group; Needs Your Decision is per task already.

## Also counted now
The person-reviewed misses (#4787 slice 3) were in Needs Your Decision but not on the app icon; the icon now counts them
with the rest (missedForPersonCount), since no agent's needs-you carries them either.

## Not done (later slices)
- The card's second ask: a run that is late says so ("this is late") in the next run's words.
- A project's summary count (the project tile's red) for these tasks: kosmos#10153.

## Weakest premise
That a down time from boardup is the right test for "nobody could have covered it": a board that ran while the agent
was stopped also leaves the person untold, and stays with the owner's nudge here. What would change it: a report of a
miss with Kosmos running that the person never heard about.

## Review 1
- The icon counts only a task someone is on (tasks.taskState reads decision only then), and not one whose open holder
  the needs-you count already carries (as heldForPersonCount, kosmos#7788 review 6).
- Tasks that repeat every few minutes are left out: boardup keeps any gap over three minutes as a down time, so a short
  sleep would flash them red for a run the owner's nudge restarts within minutes.
- The down-time check runs first, so a board that has not been off answers at once on every status poll.

## Review 2
- Only a down time of an hour or more counts (LONG_DOWN_MS): a short nap put an hourly task on the person for a run its
  owner's nudge restarts in minutes. A night asleep still counts.
- The project tile not flagging these tasks (already true for person-reviewed misses) is kosmos#10153.
- Deliberate: such a task stays on the person until it runs once. boardup keeps down times for 90 days, so a task nobody
  runs again stays there that long; closing it, holding it or naming a reviewer also clears it.

## Review 3
- A down time counts only once it ended an hour or more ago (WAKE_WINDOW_MS): the owner is told on waking (repeatdue),
  so without it every daily task whose time fell in a night asleep went red each morning and cleared minutes later.
  A fixed hour, not recordBy, which for a daily rule can be most of a day.
- The kosmos#9655 comment is back above missedLine.

## Review 4
- Down times a brief wake split are joined (missedtell.joinedDowns: up for no more than boardup's gap plus one beat
  between them), so a sleep with a dark wake is measured whole for both the hour and the wake window.
- The every-few-minutes test now uses a sleep both other rules pass, so it fails without the exclusion.
- The status route reads one clock for the count, as the Tasks route does.

## Review 5
- The row carries repeatMissedDown when it is on the person for this reason, and the page's repeat line says why and
  what clears it: "Kosmos was not running then, so the run did not happen. Ask its agent to run it now, or leave it for the next run." (Mona Lisa, design, 12-05) Without it the red row had the same
  words as a miss the owner answers.
- Accepted limit: boardup keeps at most 200 down times as well as 90 days, so on a computer that stops very often the
  down time behind a rare (weekly or monthly) miss can be pruned first, and the task leaves Needs Your Decision without
  having run. Reasoned, not measured. Fix if seen: stamp the miss on the task at waking instead of re-deriving it.
- Accepted: kosmos task show's missed line reads the raw down times, so a slot inside the minute or two of a brief wake
  goes red while the line does not say "while Kosmos was not running". Rare and harmless.
- The redundant final missedRuns walk is gone.

## Review 6
- The iPhone app reads repeatMissedDown and draws the same sentence (ios/Kosmos/TasksLogic.swift, logic tests 173/173).
- Tests now fail without the closed-task skip in the icon count and without the decision check on the row's flag; the
  redundant person-reviewer guard in the route is gone (unreviewedMissedDown already refuses that task).
- Accepted: a decision row's age (waitingSince) is left out whenever a missed run is also waiting, as for the
  person-reviewed miss before.

## Review 7
- The LATEST missed run decides: it must have been due inside a long, aged down time. An earlier run missed in a sleep
  with later ones missed while Kosmos ran is the owner's, so the row never says "Kosmos was not running then" of a run
  that was due while it ran, and the reason does not outlive the sleep.
- The icon's count is skipped when the person has the icon count off.
- Accepted: the status route builds the needs-you map twice (once per count); the held-for-you block's shape is pinned
  by engine/holdforperson-7788.test.js.
