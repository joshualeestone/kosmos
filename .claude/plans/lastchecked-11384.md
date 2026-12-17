# kosmos#11384: show when an agent last checked a wait on something outside Kosmos

## What exists (measured on main ff3be0d02e)

kosmos#8271: any hold call that says the hold still stands, including the same `kosmos task hold` command again,
stamps `onHoldConfirmedAt` (engine/tasks.js setOnHold). The board shows "Last confirmed today / yesterday / N days
ago" (web/index.html `tskHoldConfirmedWords`); `kosmos task show` and the list say ", last confirmed ..."
(engine/tasklist.js `confirmedWords`, which the Windows CLI's output also comes from).

## What this changes

1. **The agents' instructions** (engine/projects.js, the hold paragraph after `--until-event`): each time an agent
   checks such a wait and it should go on, run the same hold command again, with the same `--until-event` and
   `--until`, and the board shows when it was last confirmed.
2. **Today says the time**: "Last confirmed today at 9:41 AM" on the board and in the CLI, on this computer's clock,
   in the board's usual time-of-day format (`toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })`).
   Yesterday and older stay as they are.

## Decided

- **No new command.** Re-holding already is the "I checked" action and stores the time; a second way would split the
  record.
- **"The same command"** in the words, because a hold call with no condition replaces the condition (tested as the
  control in engine/lastchecked-11384.test.js).
- **The task page says it with no reason too.** Its "Last confirmed" rode on the reason's line, so an agent's wait with
  no `--because` (the usual one) showed no time there; it now follows an unmet wait's line, with the same words as the
  row (today with the time, yesterday, N days ago).
- **The iPhone app is left as it is** (ios/Kosmos/TaskPageLogic.swift still says "Last confirmed today."): any ios/
  change runs the iPhone UI jobs on hosted Macs for over an hour, and the waits this card is about are read on the
  board and in the CLI. Follow-up card: kosmos#11386.
- **Holds on the person (`--for-you`) unchanged**: they show when the agent asked the person, which is the useful time
  there.

## Tests

- engine/lastchecked-11384.test.js: the same command keeps the wait and moves the time (control: a bare hold drops
  the wait); the CLI state line has today's time and older ones do not; the instructions carry the line, after the one
  it refers to.
- cli.task-show-8202.test.js and docs/browser-checks/render-holduntil-7184.js: expected words now include the time.
