# signinend-9977: `kosmos agent list` says when an agent's sign-in ends

Card: kosmos#9977. Written 2026-12-04 21:20 CST.

## Problem (measured 12-04 on the second fleet Mac)
An agent's pane read "Your login expires in 1 day". `kosmos agent list` in the same minute showed it idle with its model
and nothing else. The board's own login notice (#3532, status `loginAdvisories`) DID carry it: its board log reads
"expires in 5 days" on 11-29 and steps down to "expires today" on 12-04 11:47Z. So the gap is the list, not the board.

## Decision
The `/api/agents/list` route reads `loginAdvisories` from the status body it already parsed and maps each card by its
sessionName (the pane name the advisory holds). `clilists.rosterRow`, for our own cards only, copies `signinEndsAt`,
`signinEnded` (expired, or its end already past by the clock), `signinWorksUntil` (when an ended sign-in's agents stop)
and `signinAccount` (the email `kosmos accounts` already shows any agent). `stateLines` prints one indented line: the
end and that the person can sign in again in Settings, AI Models; or, once ended, when it stops, or that it cannot work.
No second keychain read: the same cached reading the page shows.

Rejected: reading the keychain again in the route (a second reader of a secret, and it could disagree with the page);
a phone notice in this PR (a new push kind needs the relay coordinator's wording, push.rs: its own slice).

## Weakest premise
That an advisory's `agents` holds the same string as the card's `sessionName`. Both come from the pane name
(status.js computeLoginAdvisories maps `p.name`; cards set `sessionName: pane.name`). The test pins it: a card whose display name differs
from its pane name still matches, and a card whose display name equals another agent's pane name does not.

## Review round 1 (Opus), applied
- WARNING: the `a.name` fallback could only match the wrong agent (a display name equal to another's pane name). Dropped.
- WARNING: an ended sign-in now says when it stops (`worksUntil`, as the page does, #5164), or that it cannot work.
- NIT: an end already past by the clock reads as ended even while the cached notice says not expired.
- NIT: the isNamedOurs check moved into rosterRow; NIT: the stranger arm asserts the row is present; NIT: one oneLine, at print.
- Mutants red: the name fallback restored, worksUntil dropped, the clock check dropped, the ours check dropped.

## Review round 2 (Sonnet), applied
- WARNING (the account email in list rows): deferred with evidence. `kosmos accounts`, run with an agent token on 12-04
  (21:00), printed every Claude account's email, so the list adds no address an agent could not already read.
- NIT: the lines read "ends at X; after that it stops unless the person signs in again in Settings, AI Models" (and the
  two ended forms the same way). NIT: the try/catch around the map fill could not throw; removed.
- Deferred NITs: the comment on what travels, and a ternary that could be an early return (readability only).

## Review round 3 (Opus), applied
- WARNING: an end passed by the clock before the notice was re-read has no stop time (worksUntil is set only once the
  notice says expired), and the line said "cannot work". It now says it stops when its current access runs out
  (`signinStopUnknown`); the test reads the line and refuses "cannot work". Mutant red.
- WARNING: the not-yet-ended line said it stops at the end; the agent stops when its access runs out after that. Reworded.
- The email WARNING repeats round 2's, deferred there. NITs taken: the stranger fixture says it is forced on purpose; the
  stale arm reads its line. NIT deferred: the account prints on each agent's line (noisy, correct).

## Out of scope (later slices of #9977)
- a phone notice ahead of the end (relay coordinator push kind)
- a client update waiting for a restart

## Proof
- server.agentlist-signin-9977.test.js through the real route: a named agent gets date and account, a control agent
  on another sign-in gets nothing, a stranger sharing a name gets nothing, an ended sign-in says ended, no notice gives
  no line. Four mutants red: the route passing null, the isNamedOurs check removed, the line removed, `signinEnded`
  removed.
- 20 related test files (clilists, agent CLI verbs, list-route and Windows CLI readers): 392/392 pass.
