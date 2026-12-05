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
