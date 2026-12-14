# kosmos#11034: runs missed in a row show where the person looks

## The card

From an agent's daily feedback (0.8.59 Mac): a weekly repeating task silently missed two runs, and nothing the person
looks at said so until they asked. #9655 made `kosmos task show` say it, which nobody reads on a task they do not open.

## What already existed (measured before building)

- **The row already says it.** `tskRepeatMissed` leads the repeat line with "Missed 2 runs, the latest due ..." in the
  missed colour (#4787 slice 2). That shows only in the task list and only while the row is open to view.
- **One pipeline already puts a missed run on the person:** the Needs Your Decision row (server.js Tasks route), the app
  icon's count (`missedForPersonCount`), the project's summary (`missedForYou`), one phone notification per stall
  (`missedPushOwed`, #10152) and Leave it (`leaveMissed`, #10153). It is driven by two rules in engine/missedtell.js:
  `personReviewMissed` (the person chose to be told) and `unreviewedMissedDown` (no reviewer named, and the run was due
  while Kosmos was not running, #10146).
- **The gap:** with no reviewer named and Kosmos RUNNING, a miss is left to the owner's nudge however many runs it
  misses. When that nudge fails (Splinter's 0.8.59 sighting on #10939: an idle agent got no due-run nudge at all),
  nothing reaches the person. That is the reporter's case.

## The call

A third rule, `unreviewedMissedRepeat`: no reviewer named, and the last `MISSED_IN_A_ROW` (2) or more scheduled runs
all missed. `unreviewedMissed` = the sleep rule OR this one, and every reader of the wait asks it, so the route, the
icon, the project summary, the push and Leave it cannot disagree.

- **Two, not one.** One miss is the owner's to answer (the nudge exists for it). A second miss in a row means that answer
  did not come. That is the card's own threshold ("missed two or more runs in a row").
- **In a row** is already what `taskrepeat.missedRuns` counts: it walks from the first unanswered slot, so any run resets
  it, and a run the person left (`repeatMissedLeftAt`) is not counted.
- **Not for tasks every few minutes**, a held task, or a paused or archived project, as the sleep rule.
- **The owner:** unchanged. The card asks for one notice to the owner; the owner's due-run nudge (agentnudge,
  repeatdue) already is that, once per run. If that path is broken, that is #10939, not a second owner notice here.
- **The person:** the row moves to Needs Your Decision with its own reason: "Nobody is set to be told about missed runs,
  so it waits on you. Ask its agent to run it now, or leave it for the next run." with the Leave it button, and one
  phone notification for the stall (the existing push, at most one an hour per task, acked when it stops waiting).
- **Route flag:** `repeatMissedRow` (set only when the sleep rule did not already explain it), beside `repeatMissedDown`.

Rejected:
- **A new mark on the task list instead of the decision group.** The row already carries the count in red; what was
  missing was reaching a person who does not open the list. The decision group, the icon and the push do that.
- **A count of three, or "more than one cycle in time".** The card names two runs, and a time span would treat an hourly
  and a weekly task alike in hours, which is wrong for both.
- **A new owner notice.** Duplicates the nudge; the right fix for a nudge that does not fire is in the nudge.

**Weakest premise:** that two hourly runs missed in a row also belong on the person. An hourly task whose owner is busy
for about three hours will now buzz the person once (each counted miss must also be past its grace and the wake window,
so the second one counts roughly three hours after the first was due) (the push is limited to one an hour per task). I kept it because the nudge
should have answered within the first hour; if it proves noisy, raising the threshold for hourly rules is a one-line
change. **What would change my mind:** a report of hourly tasks putting people in Needs Your Decision for routine delays.

**At update:** every open repeating task with no reviewer whose last two runs went unrecorded is in Needs Your Decision
the moment this ships, all at once (an agent that does the work without `kosmos task ran` leaves every run looking
missed). That is the card's point, so it is not held back, but the phone notification is: the new seed mark records those
stalls at the first sweep instead of sending each. The release note says that missed runs now come to the person: Baron
adds that line to release/whats-new-pool.json at the first cut that carries this change (the duty and the line's
words are on kosmos#11034, which stays open until a served release carries them). A time floor (ignore runs due
before the update) was rejected: the card's own case is a task that had already missed two runs, and a floor would hide it.

## Reviews

- Review 1 (opus): a sleeping Mac woke to red rows and a push; the rule kind decided the exclusion; the push would fire
  for every stall at update; the #10146 server test's control had two misses. All four fixed.
- Review 2 (sonnet): a stale comment, the 60-minute boundary, a down between two misses. Fixed. Deferred: the hourly
  push (the weakest premise above); a lag between the last beat and a down's start (none: boardup.js:71 starts a down at
  the last beat).
- Review 3 (opus): a short nap hid a missed run, and a run whose grace ran into a sleep alarmed at the wake. Down times
  are now read as unreviewedMissedDown reads them (an hour or more, held for the hour after the wake, the grace
  included). The iPhone app now says the reason as the page does. A server test covers two misses through /api/tasks and
  /api/status, and both reasons never together. Not changed: per-task cost of joining the down list (a NIT; the same
  join runs in unreviewedMissedDown today).
- Review 4 (sonnet): the iPhone row stated a reason while the page asks whether a post was the run; it now holds both
  reasons back on a run post, as the page does. Deferred: hiding Leave it on a run-post row (that row asks "Was that the
  run?" with no buttons of its own, so Leave it is the person's one action there); the iPhone Leave it button itself is
  kosmos#10161 (commented there that it must read repeatMissedRow too). Repeats of the update-day and hourly points above.
- Review 5 (opus): a run its agent was doing could be counted 15 minutes after its time, buzzing the person about work
  in progress. The latest run now counts only an hour after its grace (the owner's hour, the same length as the wake
  window). Kept: the row stays the person's while a room post may have been the run, push included, because the row
  then asks a question only the person can answer (was that the run?); the not-running reason already behaves the same.
  Fixed two test NITs (a fixture recorded a run while Kosmos was off; a 40-hour set time keeps a clock change from adding
  a run). Not changed: the iPhone sentence offers "leave it" with no button there yet (kosmos#10161, as for the other
  reason); the per-task slot walk (a NIT).

## Files

- `engine/missedtell.js`: `unreviewedMissedRepeat`, `unreviewedMissed`, `MISSED_IN_A_ROW`; the icon count, the push
  and Leave it ask `unreviewedMissed`.
- `server.js`: the Tasks route counts the new rule into `waitingOnPerson` and sets `repeatMissedRow`.
- `web/index.html`: the reason sentence, Leave it for the new flag, and the decision group's explanation names the case.
- Tests:
  - `engine/missedrow-11034.test.js` (new): the card's weekly case (2 and 3 missed, 1 missed as control, a run clears
    it), the exclusions, the icon, one push and none for one miss, Leave it and two later misses bringing it back.
    Mutants: one miss counting, and the combined rule without the new one, each turn 4 cases red.
  - `engine/missedtell-10146.test.js`, `engine/missedpush-10152.test.js`, `engine/pjmissed-10153.test.js`: their
    "missed while awake is not the person's" controls used tasks three days or two days without a run, i.e. two missed
    runs. Their fixtures now miss ONE run, which is what those controls mean; the icon-count case asserts both sides.
  - `docs/browser-checks/render-tasks-view-3559.js`: the #4787 and #5444 steps now miss one run (they assert the exact
    line), and a new #11034 step checks the row is the person's, says why and offers Leave it, with those two steps'
    states (`assigned`) as its controls.

## Re-review after the rebase onto #10161 (12-14)

- Hand resolution: Tasks.offersLeaveMissed reads repeatMissedDown || repeatMissedRow, as the page's leaveBtn. Rejected:
  gating it on !repeatRunPost (the page does not, and a row whose run may have happened would have no way off it).
- Iteration 1 (sonnet): two "a later miss brings it back" comments made one miss sound enough for this card's reason
  (fixed); the plan understated the hourly lag (fixed). Deferred: the route, the icon count and the push read the down
  list separately; all go through unreviewedMissed, so they differ only if a down time is recorded between two reads.
- Iteration 2 (opus): the What's New promise had no durable home (now on kosmos#11034); a server.js comment overstated
  the rule (reworded). NITs kept as they are: comment width, the two rules' different down-overlap tests (deliberate,
  review 3), the extra slot walk per read, and the seed rename recording same-minute stalls of the old rules.
