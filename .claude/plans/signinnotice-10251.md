# signinnotice-10251: one phone notice a few days before an agent's Claude sign-in ends (kosmos#10251)

Split from #9977 item 2. Served 0.8.50: `kosmos agent list` and the board's login notice name the end date; nothing
reaches the phone before a sign-in lapses.

## Finished looks like
With a Claude sign-in that has 3 whole days or fewer left on an agent, the phone gets ONE needs-you notice under that
agent, once per sign-in and end date (a board restart does not repeat it; a new sign-in that moves the date is told
again when it comes near). A sign-in with more time left, an ended one, or no reading at all sends nothing. On an
iPhone that asks, the notice's words name the date.

## Change
- engine/signinnotice.js (new): `sweepOnce` over the board's login notices (status loginAdvisories, #3532). Due when
  not ended and `daysLeftOf <= loginexpiry.WARN_DAYS` (3), the point where the board's notice turns to a warning. Book
  `signin-notices.json` under the data root: per keychain service, the end date told. Recorded only when
  phonenotify.happened handed it on. Told dates a week gone are dropped. `words(endsAt)` makes the phone's text.
- engine/phonenotify.js routeFor: board-side flag `signin` gets its own needs-you window class (as stall and stopped).
- engine/phonenotice.js: answers `signin:<end ISO>:<session>` ids with words made from the date alone.
- engine/status.js: `loginAdvisoriesKept(now)`, the last read advisories (null when none within two TTLs).
- server.js: a minute timer beside the account notice, same gating, brake AGENT_WORKFORCE_SIGNIN_NOTICE_OFF=1; awaits
  the shared roster reading (which refreshes the advisory cache), then sweeps; remembers the id for needsyouack as the
  stop notice does.
- ios/KosmosNotice/NoticeLogic.swift isAskable: asks about `signin:` ids too (rides the next iPhone build; until then
  the phone shows the plain "<Agent> needs you").
- docs/phone-notifications.md and its catalog test: the new Sent today row and iPhone row.

## Rejected
- A new push kind: the coordinator (kosmos-relay push.rs) words only the four kinds it knows; a needs_you with a
  board-side flag needs no relay change (stopnotice #9705 and deliverystreak #7212 do the same).
- Telling at the board's 5-day window: the board shows that as a notice, not a warning; the phone should not buzz
  earlier than the board warns.
- Recording an unsent notice: phone notices off would then lose the one notice for good if turned on inside the window.

## Tests
engine/signinnotice-10251.test.js: told once naming agent and date, fresh account not; the 3-day edge; a new
sign-in told again; not recorded until handed on; ended / unread / no agent send nothing; a week-old date dropped;
phone words and a broken date; own phone window and no flag in the payload; status keeps advisories for two TTLs and
drops them after a sign-in; an unwritable book tells once per run; the board tick's order, brake, gate and remember.
Perturbed red: the book check removed, the own window removed, the 5-day window, recording an unsent notice, and
(review 1) the in-memory record, the sign-in check, the brake, and remembering an unsent notice.

## Review rounds
- 1 (opus): an unwritable book repeated the notice every 5 minutes (now also kept in memory); the kept advisories
  ignored a sign-in since the read (now null); the server wiring was untested (moved into signinnotice.tick, tested);
  a doc sentence gave the stuck row's once-a-day rule to the sign-in row. Fixed, each new test perturbed red.
- 2 (sonnet): no defects; one warning it did not ask to change (a held notice is retried each minute, and only
  another sign-in notice for the same agent can hold it). Converged.

## Not covered
- A real phone receiving it: needs a release and an iPhone build. The card stays open for that look.
- An agent's sign-in that no running agent uses (the advisories cover running Claude agents only, as the page's notice).

## Weakest premise
That loginAdvisoriesKept is fresh after sweepRosterWait: the roster round builds a snapshot, which computes the
advisories through their 5-minute TTL cache, so the kept list can be up to 5 minutes old. A notice 5 minutes late is
fine at a 3-day lead.
