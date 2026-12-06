# midnight-10195: the #8979 restart check no longer depends on the hour (kosmos#10195)

## Finished looks like
docs/browser-checks/render-restarted-8979.js passes at any hour, including 00:00 to 00:07, and that window is exercised
on every run, not only when someone happens to run it then.

## Cause (Baron's, confirmed from the source)
The check set the restart to "now minus 7 minutes" and expected the time with no weekday. Between 00:00 and 00:07 that
restart is yesterday, and the page (correctly) adds the weekday. The 0.8.49 cut ran the check at 00:03 and stopped.

## Change
- The today arm's restart is max(now - 7 min, today's midnight), so it is always today.
- New arms: a restart yesterday at 23:00 must say its weekday; one eight days ago at 09:00 must say weekday, month, day.
  Both were untested.
- Every engine and width also runs with the page clock pinned to 00:03 (page.clock.setFixedTime, as other checks do),
  so the midnight window is tested on every run.

## Rejected
- Calling the page's own formatter for the expected words: the check would then agree with any formatter bug.
- Pinning only: the real-clock pass is kept so a live run still sees today's actual time.

## Weakest premise
The pinned pass relies on page.clock.setFixedTime covering both Date.now() and new Date() in the page, as the other
checks using it assume. The control (the old "now minus 7 min" line, run at the pinned 00:03) must go red to show it.
