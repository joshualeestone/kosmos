# clockpin-10726: pin the clock in the #10696 review 7 nudge test (kosmos#10726)

## The flake
engine/repeatfix-10696.test.js "review 7: with the Prompter on ..." built its times from the real clock: the slot 2 hours
back, the post 5 minutes after it. A run starting at minute 55 to 59 put the post exactly on the hour, which reads
"today at 1am" (no minutes), and the assertion's regex required minutes. About 1 run in 12, on any branch.

## The change (test only)
The test runs twice at set times under `t.mock.timers.enable({ apis: ['Date'], now })`: the post on the hour (now 14:55,
post 1pm) and off it (now 14:20, post 12:25pm), each asserting its exact words. Date itself is pinned, not only the
`now` passed to openParts, because dueSlot and latestAtOrBefore inside openParts read Date.now() themselves (a mixed
clock in the product code: noted on the card, not changed here).

## Evidence
- Control: with the old minutes-required regex, the on-hour arm fails and the off-hour arm passes, so the on-hour arm
  is the flake reproduced on purpose.
- The file passes under TZ=UTC, America/Chicago and Asia/Kolkata: 26/26 each.
- Same shape elsewhere: a fixed-string search for the minutes pattern finds only this file on main (control: it finds
  this file), and a wider search over tests changed since 12-01 that read the real clock beside any minutes pattern
  finds none (control: main's copy of this file hits).
