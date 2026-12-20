# remindzone-11608: kosmos remind takes a time with no zone

Card: kosmos#11608 (agent feedback 2026-12-20, Mac 0.8.68). Assigned by Splinter 17:05: first settle whether #11037
refused zoneless times on purpose, then build if the reason no longer holds. Not for the 0.8.69 freeze.

## The call
#11037 refused a zoneless time on purpose, "because the agent and the board may not share a zone". The board already
reads a zoneless `task wake --at "YYYY-MM-DD HH:MM"` in its own zone (taskwake.parseAt). The risk #11037 named is a
SILENT wrong zone, and naming the zone in the reply answers it better than refusing.

- engine/reminders.js dueOf: `YYYY-MM-DDTHH:MM` or `YYYY-MM-DD HH:MM` with no zone is read with `new Date(y, m, d, h, mi)`
  on the board. A rolled date (02-30, 24:00) is refused. Past, and more than 30 days, are refused as before.
  The answer carries `zoneAssumed`, the IANA name and the offset at that moment (zoneOf).
- add() passes zoneAssumed through. The route already returns add()'s result whole.
- install/kosmos and tools/windows/kosmos-cli.js print "The time had no zone, so Kosmos read it in <zone>." and say so
  in the usage.
- A zoned time and `in 20m` are unchanged, with no zoneAssumed (tested as the control).
- A notes-only pool item for kosmos whats-new, since 0.8.70. It is agent-only, so it is not in the window.

## Rejected
- Keep the refusal and only name the zone in the error. It is safe, but an agent must still retype, and task wake
  already accepts the same input.
- Reading the zone on the agent's side (the CLI). The board decides every other time, and remind is due by the board's
  clock, so the board's zone is the one that is true for when it fires.

## Weakest premise
That the board's zone is the zone the agent meant. The route refuses a remote request ("a reminder is set only from
this computer"), so the agent and the board share a computer by construction; an agent whose own shell sets another TZ
still gets the board's zone, named in the reply, and can cancel. A time the clock skips is refused in words; a time it
passes twice is the first of the two, and the reply names that offset. The board reads its zone as it started, so after a
zone change it reads the old one until it restarts, as task wake --at does; the reply names the zone it used.

## Tests
engine/reminders-11608.test.js (new), with changes to engine/reminders-11037.test.js, server.remind-11037.test.js,
cli.remind-11037.test.js and tools.windows-kosmos-cli-remind-11037.test.js. Run in UTC, Asia/Kolkata and
America/St_Johns. Control: against main's reminders.js, 4 of the 5 new engine tests fail (the one that passes is the
zoned control).
