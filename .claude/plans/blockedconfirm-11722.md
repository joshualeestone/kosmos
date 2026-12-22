# kosmos#11722: blocked reports say when they were last confirmed

## Finished looks like

An agent that re-reports the same block (same words, same `--on`) is shown, in the places a blocked report
shows, when it last confirmed it, as a task hold shows "last confirmed". The over-a-day reminder still counts
from the run's start (#11383). A block reported once shows no confirmation.

## Why

#11383 keeps a same-words refresh in the original run, by design, so a stale wait cannot hide behind a refresh.
But nothing showed the refresh happened: a block re-checked an hour ago read exactly like one nobody had looked
at for three days.

## Change

- `engine/selfreport.js` `read()`: counts the lines in the trailing run (`runLines`) and returns `confirmedAt`,
  the latest line's time, when the latest report is the agent's own `blocked` (by 'agent') and the run holds
  two lines or more. Null otherwise. `askedAt` is untouched.
- `engine/stalereport-nudge.js` `nudgeText()`: a blocked reminder whose report has `confirmedAt` adds
  "You last confirmed it <local time>." after the age. The age, the once-per-run rule and the plan are unchanged.
- `server.js` `GET /api/report?as=text` (`kosmos report show`): "Last confirmed <time>." in place of
  "Set <time>." when the report has `confirmedAt` (it is the same time: the latest line). The JSON arm carries
  the field through `report`.

## Tests

- `engine/blockedconfirm-11722.test.js` (new): refreshed block carries `confirmedAt`, keeps `askedAt`, is still
  reminded from the run start, and the reminder says the confirmation; CONTROL a block reported once (exact
  reminder text, as before); a block re-set on something else; another state between two blocks; an automatic
  block and a repeated question carry none; a block written by a person or with no writer recorded carries none.
  All 6 fail with main's `selfreport.js` (measured). For the null checks that failure is only the field being
  absent; the ones that test the run logic itself are the re-set and the state-between cases.
- `server.report-readback-2709.test.js`: the route, reported once reads "Set" and no confirmation; reported
  twice reads "Last confirmed", and the JSON `confirmedAt` equals `at`.

## Decided / rejected

- **Blocked only, not needs_you.** The card is about blocks; a question asked again is the same ask (#5943), not a
  check on something outside. Reversible: the condition is one line.
- **Not Kosmos's automatic block** (by 'auto', a provider failure): nobody checked anything; the hook re-writes
  it while the provider fails.
- **No line on the person's screen in this change.** The board shows a blocked agent as "Waiting" with no report
  text or age (the reported reason was taken off cards in #3271), and the Tasks list's "waiting since" is for
  questions only. So there is no place on the page where a block's report shows for a "last confirmed" to sit
  beside. Adding a blocked-wait line to the agent page is a design change of its own; the field is on the report
  (and so reachable by any reader) for when it is wanted.
- **"Last confirmed" replaces "Set" in report show** rather than adding a second time: both would be the same
  latest-line time.

## Weakest premise

That "where the report shows" means the agent's own surfaces (report show and the reminder). The card's
"the way a task hold does" could be read as wanting a line on the person's board too. If so, that is a follow-up
on the agent page, using `confirmedAt`, with a design review.

## Known limits

- The reminder fires once per run (the reminded book), so an agent that refreshes after being reminded is not
  reminded again; the confirmation shows in report show from then on.
- A run whose first line was cut from the tail still counts its visible lines, so two visible lines say
  confirmed (true: the latest line is a refresh of an earlier one).
