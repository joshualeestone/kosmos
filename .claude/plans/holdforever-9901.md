# holdforever-9901: a plain hold on a Mac nobody is at no longer waits for ever (kosmos#9901)

**Finished looks like:** once the Mac has had no input for two hours and the new app has been on disk for two hours, a
restart onto an installed update that the page holds with a plain `hold` becomes the window's one Restart question,
instead of waiting for ever with no question. And while the window
keeps waiting, its relaunch line is written again once an hour, so a loop that is still asking can be told from one
that stopped.

## Why (measured 12-07 on a fleet Mac, read only; card comments 7488677501 and 7488877191)
- The board updated itself to 0.8.51 at 06:46 CST; What's New opened in the window at 06:46:34; /Applications/Kosmos.app
  was 0.8.51 from 06:46:28. Four hours later the window was still the 0.8.50 app.
- The screen was locked (loginwindow in front), no input for about 4 days, no dialog of the app's own on screen.
- The app wrote exactly one relaunch line (06:46:33, `<private>` until #10248) and none after. The loop asks every
  15 s and logs only when the answer changes, so the answer never changed. The app restarts on `holdWhatsNew` when
  nobody is at the Mac, so the answer was a plain `hold`, which `relaunchStep` mapped to `.wait` with no bound and no
  question, or the loop had stopped. The capture cannot tell those two apart; the hourly line makes the next one tell.
- The page answers a plain `hold` (restartHoldWhy 'other') when What's New is open but `updateNothingToLose()` is false
  (unsaved words in a box, an attachment, a team being made, and so on), or while What's New is still deciding (65-minute
  bound), or within 30 s of the person's last input in the window.

## Call
- `.hold` stays `.wait` while someone could be at the Mac. With no input on the whole Mac for
  `relaunchHoldUnattendedLimit` (2 hours, `systemIdleSeconds`, so the absence itself is measured, not the time since the
  update), the new app on disk for that long too (`freshFor`), and no Not Now yet, a hold becomes `.askPerson`:
  the existing askToRestart question, with its "anything unfinished in this window will be lost" wording, since a hold
  can hide unsaved words. After Not Now, the hold is not asked about again (the existing at-most-once rule).
- Two hours of no input: a person who stepped away for lunch does not come back to a question, and someone who was at
  the Mac a minute ago is never asked (review 1: the first version timed the update, not the absence).
- Accepted: a message read aloud, or hands-free conversation, also answers a plain hold and produces no input. A
  two-hour hands-free exchange with no key or mouse at all would see the question; judged rare enough, and Not Now ends it.
- `freshFor` is `systemUptime`, which stops while the Mac sleeps, so "two hours on disk" means two awake hours; a Mac that
  sleeps when idle is asked later, never sooner.
- After Not Now, a plain hold waits as it did before this change (no second question, no restart until the page says
  safe): the person was asked and chose.
- `idleFor` has no default, so a caller cannot leave it out; the decision reads `systemIdleSeconds()` once and derives
  `attended` from the same value (review 2). `attended` is not part of the hold rule: two hours idle already rules it out.
- Accepted: the question is a blocking modal, so while it waits on a locked Mac the loop and its hourly line stop. The
  last line then reads "next: ask the person", which tells this apart from a loop that stopped for another reason.
- `relaunchLogDue`: the relaunch line is logged when it changes and again once an hour while it stays the same.

## Rejected
- Restarting silently after the bound: a plain hold may mean words would be lost; restarting would lose them unasked.
- Changing the page to answer `wouldLose` when What's New is open with unsaved words: it only covers one of the two
  readings (not a loop that stopped, nor a What's New still pending), and the old page on a Mac mid-update is the one
  answering, so a page change reaches the next update, not this one. The app change covers any page.
- A shorter bound (the 10-minute relaunchAskAfter used for words): a person at lunch with the screen locked would come
  back to a question for a plain hold, which the #4347 design ruled out.

## Weakest premise
That the answer was a plain `hold` and not a stopped loop. If it was a stopped loop, the hourly line shows that on the
next such Mac (one line and then nothing, instead of one line an hour), and this change does not fix it.
Also: that a modal question on a locked screen is shown when the person unlocks (runModal on a locked session waits; not
measured here, no second Mac).

## Checks
- `--kosmos-app-stale-selftest`: 119 PASS, 0 FAIL. New rows: ask once at two hours on disk and two hours idle; controls
  for just under two hours on disk, input just under two hours ago, input a minute ago, and after a Not
  Now; the hourly repeat and its control.
- Negative control: the same selftest built with the old `case .hold: return .wait` fails the "ask once" row.
- native-app.whatsnew-hold-9901, stale-silences, quiet-relaunch-6158, applog-5481: 18 of 18.
- No simulator, no new app run against a board: the AppKit wiring (askToRestart on a locked screen) is not exercised here.
