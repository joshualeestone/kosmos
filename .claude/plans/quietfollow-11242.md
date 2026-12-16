# kosmos#11242: quiet hours follow-ups

Follows kosmos#11233 slice 2 (PR #11243), which holds an agent's answer push during the person's quiet hours. Based on that
branch, so it merges after it.

## What changes

1. **A push already waiting when quiet hours start joins them** (item 5, the one a person would notice). An answer gathered
   in the 10847 window, or waiting for a Mac in use, could buzz up to two minutes (or 12 seconds) after quiet hours began.
   Both timers now ask the quiet hours when they fire, and keep the push until the end.
   - It joins with the time its answer was made. An answer made during quiet hours is newer, so a late joiner never goes
     instead of it, whether from the same agent or another. Both are still counted in the log.
   - The order is kept when a push joins, not worked out when one is sent: a time from the future (a clock moved back)
     counts as not newer, as in `replyTurn`.
   - One whose agent already sent a newer answer is dropped instead of joining, by the check `replyTurn` makes (now
     `replyPassed`). Held, it could be picked at the end, dropped there, and take another agent's answer with it (review 1).
2. **The end of quiet hours and the gathering window** (item 2). The push at the end goes through `replyTurn` like any other.
   The two meet only when quiet hours are switched on and off again within two minutes of that agent's last push; then it is
   gathered to the window's end and goes once. Written in the comment and held by a test.
3. **The icon number** (item 3) is counted again when an answer is dropped at the end, also when another one still goes: that
   one may yet wait for a Mac in use.
4. **The two command lines** (item 4) refuse the same sentences: control characters, quotes and backslashes.
5. **The logged count** (item 1) has a name of its own, `quietHeldCount`. `quietHeldForTests` stays as the exported name.

## Known limit

A push waits up to BADGE_WAIT_MS for its icon number just before it is sent. One caught in that moment as quiet hours start
still goes. Closing that would mean taking a push back after it was handed over, for a few seconds once a night.

## Tests

`server.quiethours-11233.test.js` (seven added, through the board's own routes) and the two command line tests. Each change was
removed in turn and its test went red.
